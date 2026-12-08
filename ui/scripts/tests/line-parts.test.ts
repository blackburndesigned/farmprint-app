// Choosing which parts go on an order line: ticks, the last-part rule, prices, the payloads.
import {
  NEEDS_ONE_PART,
  canChooseParts,
  excludedFromLine,
  includedPartIds,
  isPartial,
  linePriceCents,
  priceTextCents,
  printsParts,
  productForLine,
  productForOrderLine,
  toggleExcluded,
  typedPriceToSend,
} from "../../src/lineParts";
import { draftLinesFromOrder, orderEditPayload, partsChanged } from "../../src/views/orderEditDraft";
import type { FilamentSwatch, Order, OrderLine, Product } from "../../src/types";
import { check, done } from "./check";

const part = (id: string, sort: number, cost: number, extra: Record<string, unknown> = {}) =>
  ({ id, product_id: "p1", name: id[0].toUpperCase() + id.slice(1), is_tracked: true, is_color_only: false, default_filament_id: "red",
     grams: 1, print_minutes: 1, unit_cost: cost, mesh_file: "", sort_order: sort, ...extra });
const fixed: Product = {
  id: "p1", name: "Desk Tray", sku: "DT", price_cents: 2500, packed_weight_oz: 1, default_box_name: "", box_cost_cents: 0,
  supports_custom_text: false,
  parts: [part("lid", 2, 3), part("tray", 0, 4.5), part("dividers", 1, 1.25), part("trim", 3, 9, { is_color_only: true })],
} as unknown as Product;
const sum: Product = { ...fixed, price_mode: "sum" } as unknown as Product;
const single: Product = { ...fixed, parts: [part("tray", 0, 4.5), part("trim", 1, 9, { is_color_only: true })] } as unknown as Product;

// Ticks: Prints parts only, in part order; one Prints part shows no ticks.
check(printsParts(fixed).map((p) => p.id).join(",") === "tray,dividers,lid", "Prints parts in part order, color-only left out");
check(canChooseParts(fixed) && !canChooseParts(single), "ticks only with more than one Prints part");

// All ticked by default = null (all parts).
check(includedPartIds(fixed, undefined) === null && includedPartIds(fixed, []) === null, "nothing unticked sends null");
check(!isPartial(fixed, []), "a fresh line is not partial");

// Untick and tick back.
let ex = toggleExcluded(fixed, [], "lid").excluded;
check(ex.join(",") === "lid" && includedPartIds(fixed, ex)!.join(",") === "tray,dividers", "untick Lid keeps Tray + Dividers in part order");
ex = toggleExcluded(fixed, ex, "lid").excluded;
check(ex.length === 0 && includedPartIds(fixed, ex) === null, "tick back is all parts again");
check(toggleExcluded(fixed, [], "trim").excluded.length === 0, "a color-only part can't be unticked");

// Last part: refused with the message, list unchanged.
const two = ["tray", "lid"];
const r = toggleExcluded(fixed, two, "dividers");
check(r.refused === NEEDS_ONE_PART && r.excluded.join(",") === "tray,lid", "unticking the last part is refused");
check(NEEDS_ONE_PART === "An order line needs at least one part.", "last-part wording");

// Pictures: unticked parts are hidden; full lines keep the same product object.
check(productForLine(fixed, []) === fixed, "a full line keeps the product (no 3D reload)");
const shown = productForLine(fixed, ["lid"]);
check(shown.parts.map((p) => p.id).sort().join(",") === "dividers,tray,trim", "the picture leaves out Lid but keeps color-only parts");
check(fixed.parts.length === 4, "the catalog product is not changed");
const saved = { included_part_ids: ["dividers"] } as Pick<OrderLine, "included_part_ids">;
check(excludedFromLine(fixed, saved).join(",") === "tray,lid", "a saved line reads back its left-out parts");
check(productForOrderLine(fixed, { included_part_ids: null }) === fixed, "NULL = all parts");
check(excludedFromLine(fixed, { included_part_ids: ["gone"] }).length === 0, "a list naming no current part reads as all parts");

// Prices.
check(linePriceCents(fixed, [], null).cents === 2500, "full line: product price");
check(linePriceCents(sum, [], null).cents === 2500, "full Sum line: product price");
const sp = linePriceCents(sum, ["lid"], 999);
check(sp.cents === 575 && sp.source === "parts", "Sum partial: included part costs only (4.50 + 1.25)");
check(linePriceCents(fixed, ["lid"], null).cents === 2500, "Fixed partial: prefilled with the product price");
check(linePriceCents(fixed, ["lid"], 1800).cents === 1800, "Fixed partial: the typed price");
check(priceTextCents("") === null && priceTextCents("$18.5") === 1850 && Number.isNaN(priceTextCents("abc")!), "typed price parsing");
check(typedPriceToSend(fixed, ["lid"], "18.00") === 1800, "Fixed partial sends the typed price");
check(typedPriceToSend(fixed, [], "18.00") === null, "full line sends no typed price");
check(typedPriceToSend(sum, ["lid"], "18.00") === null, "Sum partial sends no typed price");
check(typedPriceToSend(fixed, ["lid"], "x") === null, "junk is not sent");

// Edit Order: the draft reads the saved parts and sends them back.
const filaments = [{ id: "red", name: "red", brand: "B", material: "PLA", hex: "#FF0000" }] as unknown as FilamentSwatch[];
const line: OrderLine = {
  id: "l1", order_id: "o1", product_id: "p1", product_name: "Desk Tray", item_label: "Desk Tray", quantity: 1, unit_price_cents: 1800,
  custom_text: null, included_part_ids: ["tray", "dividers"], units: [],
} as unknown as OrderLine;
const order = {
  id: "o1", order_code: "FP-1", customer_name: "Sam", customer_email: "", source: "manual", remote_id: null,
  is_rush: false, is_on_hold: false, notes: "", shipping_charged_cents: 0, lines: [line],
} as unknown as Order;
const [d] = draftLinesFromOrder(order, [fixed], filaments);
check(d.excludedPartIds!.join(",") === "lid" && d.linePriceText === "18.00", "draft loads the left-out parts and the line price");
check(!partsChanged(d), "untouched draft: parts not changed");
const details = { customerName: "Sam", customerEmail: "", notes: "", isRush: false, isOnHold: false, shippingText: "" };
const p1 = orderEditPayload(order, [d], details) as unknown as { lines: Array<{ included_part_ids: string[] | null; unit_price_cents: number | null }> };
check(p1.lines[0].included_part_ids!.join(",") === "tray,dividers" && p1.lines[0].unit_price_cents === 1800, "payload sends the parts and price");
const all = { ...d, excludedPartIds: [] };
check(partsChanged(all), "ticking all parts is a change");
const p2 = orderEditPayload(order, [all], details) as unknown as { lines: Array<{ included_part_ids: string[] | null; unit_price_cents: number | null }> };
check(p2.lines[0].included_part_ids === null && p2.lines[0].unit_price_cents === null, "all parts sends null and no typed price");

done();
