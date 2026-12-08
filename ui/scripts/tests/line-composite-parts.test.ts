// Order-line composite thumbnails: which product parts are drawn, in which color, and which
// are left out (partial lines) or stage-hidden (ANDON).
import { draftCompositeParts, lineCompositeParts, registerLineCatalog, catalogProductById } from "../../src/lineParts";
import type { FilamentSwatch, OrderLine, PartUnit, Product } from "../../src/types";
import { check, done } from "./check";

const part = (id: string, sort: number, filament: string, extra: Record<string, unknown> = {}) =>
  ({ id, product_id: "p1", name: id[0].toUpperCase() + id.slice(1), is_tracked: true, is_color_only: false, default_filament_id: filament,
     grams: 1, print_minutes: 1, unit_cost: 1, mesh_file: "", sort_order: sort, ...extra });
const product = {
  id: "p1", name: "Desk Tray", sku: "DT", price_cents: 2000, packed_weight_oz: 1, default_box_name: "", box_cost_cents: 0,
  supports_custom_text: false,
  parts: [part("dividers", 1, "orange"), part("tray", 0, "white"), part("trim", 2, "black", { is_color_only: true })],
} as unknown as Product;
const filaments = [
  { id: "white", hex: "#F1EDE4" },
  { id: "orange", hex: "#F08A24" },
  { id: "black", hex: "#2B2B2E" },
] as unknown as FilamentSwatch[];
const unit = (id: string, partId: string, hex: string) =>
  ({ id, line_id: "l1", part_id: partId, part_name: partId[0].toUpperCase() + partId.slice(1), filament_hex: hex, state: "Queued" }) as unknown as PartUnit;
const line = (included: string[] | null, units: PartUnit[]) =>
  ({ id: "l1", order_id: "o1", product_id: "p1", product_name: "Desk Tray", included_part_ids: included, units }) as unknown as OrderLine;

// Full line: every part, line colors, nothing omitted.
const full = lineCompositeParts(product, line(null, [unit("u1", "tray", "#F08A24"), unit("u2", "dividers", "#2F6DB5")]), { filaments });
check(full.map((p) => p.partId).join(",") === "tray,dividers,trim", "parts in product part order");
check(full.every((p) => p.visible && !p.omitted), "full line: nothing hidden or omitted");
check(full[0].colorHex === "#F08A24" && full[1].colorHex === "#2F6DB5", "full line: colors from the line's units");
check(full[2].colorHex === "#2B2B2E", "part without a unit: default filament color");

// Partial line (only the tray): dividers omitted, tray in the order color.
const partial = lineCompositeParts(product, line(["tray"], [unit("u1", "tray", "#F08A24")]), { filaments });
const tray = partial.find((p) => p.partId === "tray")!;
const dividers = partial.find((p) => p.partId === "dividers")!;
const trim = partial.find((p) => p.partId === "trim")!;
check(tray.visible && !tray.omitted && tray.colorHex === "#F08A24", "partial line: included part shown in the order color");
check(dividers.omitted === true && dividers.visible === false, "partial line: left-out Prints part is omitted");
check(!trim.omitted, "partial line: color-only part is not left out");
check(partial.every((p) => p.partId), "every entry carries its product part id");

// ANDON: stage-hidden included parts are visible:false but not omitted (drawn as ghosts).
const stage = lineCompositeParts(product, line(null, [unit("u1", "tray", "#F08A24"), unit("u2", "dividers", "#F08A24")]), {
  filaments,
  stageVisible: [{ id: "u1" }],
});
const sTray = stage.find((p) => p.partId === "tray")!;
const sDiv = stage.find((p) => p.partId === "dividers")!;
check(sTray.visible && !sTray.omitted, "ANDON: part in this stage is shown");
check(!sDiv.visible && !sDiv.omitted, "ANDON: part in another stage is hidden (ghost), not omitted");

// ANDON on a partial line: left-out parts stay omitted.
const both = lineCompositeParts(product, line(["tray"], [unit("u1", "tray", "#F08A24")]), { filaments, stageVisible: [] });
check(both.find((p) => p.partId === "dividers")!.omitted === true, "ANDON partial: left-out part omitted");
check(!both.find((p) => p.partId === "tray")!.visible, "ANDON partial: included part outside the stage hidden");

// No product (deleted from the catalog): the line's units.
const noProd = lineCompositeParts(undefined, line(["tray"], [unit("u1", "tray", "#F08A24")]));
check(noProd.length === 1 && noProd[0].partId === "tray" && noProd[0].colorHex === "#F08A24", "no product: falls back to the line's units");

// Catalog registry used by cards that aren't handed the products.
registerLineCatalog([product], filaments);
check(catalogProductById("p1") === product, "registered catalog product found by id");
check(catalogProductById("nope") === undefined, "unknown product id gives undefined");

// New Order / Edit Order draft: unticked parts omitted, draft colors used.
const draftColors: Record<string, string> = { tray: "#F08A24", dividers: "#F1EDE4", trim: "#2B2B2E" };
const draftFull = draftCompositeParts(product, [], (pt) => draftColors[pt.id]);
check(draftFull.every((p) => p.visible && !p.omitted), "draft, all ticked: nothing omitted");
check(draftFull.map((p) => p.colorHex).join(",") === "#F08A24,#F1EDE4,#2B2B2E", "draft: colors from the draft");
const draftPartial = draftCompositeParts(product, ["dividers"], (pt) => draftColors[pt.id]);
check(draftPartial.find((p) => p.partId === "dividers")!.omitted === true, "draft, dividers unticked: dividers omitted");
check(!draftPartial.find((p) => p.partId === "tray")!.omitted && draftPartial.find((p) => p.partId === "tray")!.colorHex === "#F08A24", "draft partial: tray shown in the draft color");
check(!draftPartial.find((p) => p.partId === "trim")!.omitted, "draft partial: color-only part kept");

done();
