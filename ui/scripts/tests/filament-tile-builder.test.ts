// Filament inventory, Phase 2: snapshot → FilamentTileModel (status, margin, front spool, trust
// line, products line, accessible name), the sidebar badge, rack groups, Weigh preview, history
// lines, and the page wiring (rack main view, list fallback, inspector, library link, icon).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  artStateFor,
  buildFilamentTiles,
  copiesText,
  daysAgo,
  filamentBadgeCount,
  frontSpool,
  groupTiles,
  marginGrams,
  pluralName,
  stockStatus,
  statusPillTitle,
  trustText,
} from "../../src/filamentTileBuilder";
import { ledgerRowText, parseGramsField, weighPreview } from "../../src/filamentStock";
import type { CatalogPart, ColorStock, FilamentSwatch, InventorySnapshot, Printer, Product, Spool } from "../../src/types";
import type { FilamentTileModel } from "../../src/filamentTile";
import { check, done } from "./check";

const NOW = new Date(2026, 11, 8, 21, 0);
const fil = (id: string, name: string, extra: Partial<FilamentSwatch> = {}): FilamentSwatch => ({
  id, name, brand: "Example Brand", material: "PLA", hex: "#336699", cost_per_kg: 0, grams_remaining: 0, ...extra,
});
const stock = (id: string, extra: Partial<ColorStock> = {}): ColorStock => ({
  filament_id: id, has_spools: true, on_hand_grams: 0, open_count: 0, sealed_count: 0, unverified: false,
  last_verified_at: null, shortfall_grams: 0, awaiting_pick_grams: 0, needs_spool_pick: false, needed_grams: 0,
  used_since_verified_grams: 0, low_stock_grams: null, spool_tare_grams: null, spool_net_grams: null, ...extra,
});
const spool = (id: string, fid: string, state: Spool["state"], remaining: number, extra: Partial<Spool> = {}): Spool => ({
  id, filament_id: fid, state, initial_grams: 1000, remaining_grams: remaining, tare_grams: null, price_cents: null,
  vendor: null, note: "", added_at: "2026-12-01T10:00:00Z", opened_at: state === "sealed" ? null : "2026-12-02T10:00:00Z",
  finished_at: null, verified_at: "2026-12-05T15:00:00Z", verified_how: "weighed", ...extra,
});
const part = (id: string, fid: string, grams: number, extra: Partial<CatalogPart> = {}): CatalogPart => ({
  id, product_id: "", name: id, is_tracked: true, is_color_only: false, default_filament_id: fid, grams,
  print_minutes: 0, unit_cost: 0, mesh_file: "", sort_order: 0, ...extra,
});
const product = (id: string, name: string, parts: CatalogPart[]): Product =>
  ({ id, name, sku: "", price_cents: 0, packed_weight_oz: 0, default_box_name: "", box_cost_cents: 0, supports_custom_text: false, parts } as Product);

const settings: InventorySnapshot["settings"] = {
  tracking_since: "2026-12-01T00:00:00Z", default_low_stock_grams: 200, failed_print_percent: 100, margin_pct: 0.1,
  margin_min_grams: 10, few_copies_n: 3, usage_window_days: 60, safety_days: 7, lead_time_days: null,
  vendor_lead_times: {}, include_on_hold_in_forecast: false, print_notices_enabled: true, muted_filament_ids: [], onboarding_done: false,
};

// ---- status rules (plan section 6) ----
const st = (onHand: number, needed = 0, threshold: number | null = 200, margin = 10, hasSpools = true) => stockStatus({ hasSpools, onHand, margin, needed, threshold });
check(st(0, 0, 0, 0, false).status === "untracked", "no spools: Not tracked, never warns");
check(st(0).status === "out", "nothing on hand: Out");
check(st(160, 300).status === "short" && st(160, 300).shortBy === 150, "needed > on hand − margin: Short 150 g (300 − (160 − 10))");
check(st(500, 400).status === "low", "on hand − needed below the level: Low");
check(st(150).status === "low", "on hand below the level: Low");
check(st(900, 100).status === "ok", "plenty: OK");
check(st(150, 0, null).status === "ok", "no level set anywhere: never Low (nothing invented)");
check(st(100, 95, null, 10).status === "short", "Short still works with no level (it only needs the queue)");
check(artStateFor("short", false) === "low" && artStateFor("out", false) === "empty" && artStateFor("ok", true) === "unverified" && artStateFor("low", true) === "low", "art state follows status, unverified only when OK");

// ---- margin ----
check(marginGrams(stock("a", { used_since_verified_grams: 0 }), settings) === 10, "just weighed: the 10 g floor");
check(marginGrams(stock("a", { used_since_verified_grams: 600 }), settings) === 60, "600 g printed since: about 60 g");
check(marginGrams(stock("a", {}), { margin_pct: 0.1, margin_min_grams: 10 }) === 10, "older snapshot without the figure: floor only");

// ---- front spool ----
{
  const unknown = frontSpool([spool("o", "a", "open", 640, { initial_grams: null, verified_at: null })]);
  check(unknown.front.kind === "open" && unknown.front.fillFraction === null && unknown.front.sizeGrams === null && unknown.front.remainingGrams === 640, "unknown roll size: no fill claim");
  const two = frontSpool([
    spool("newer", "a", "open", 900, { opened_at: "2026-12-06T00:00:00Z" }),
    spool("older", "a", "open", 300, { opened_at: "2026-12-03T00:00:00Z" }),
  ]);
  check(two.front.spoolId === "older" && two.front.fillFraction === 0.3, "drawn spool is the one prints draw from (oldest opened)");
  const sealed = frontSpool([spool("s1", "a", "sealed", 1000), spool("s2", "a", "sealed", 750, { initial_grams: 750, added_at: "2026-12-04T00:00:00Z" })]);
  check(sealed.front.kind === "sealed" && sealed.front.spoolId === "s1" && sealed.front.fillFraction === 1, "no open spool: oldest sealed, full");
  check(frontSpool([]).front.kind === "ghost" && frontSpool([]).front.spoolId === null, "no spool: ghost");
}

// ---- trust line ----
check(trustText(null, NOW) === "Not weighed yet" && trustText(spool("x", "a", "open", 1, { verified_at: null }), NOW) === "Not weighed yet", "never verified");
check(trustText(spool("x", "a", "open", 1), NOW) === "Weighed 3 days ago", "weighed 3 days ago (local calendar)");
check(trustText(spool("x", "a", "open", 1, { verified_how: "counted" }), NOW) === "Counted by hand", "a typed total");
check(trustText(spool("x", "a", "open", 1, { verified_how: "added", verified_at: new Date(2026, 11, 8, 9).toISOString() }), NOW) === "Added today", "added today");
check(daysAgo(new Date(2026, 11, 7, 23, 59).toISOString(), NOW) === 1, "yesterday by the calendar, not 24 hours");

// ---- products line ----
check(pluralName("Desk Tray") === "Desk Trays" && pluralName("Box") === "Boxes" && pluralName("Battery") === "Batteries", "plural names");
check(pluralName("Planter with Drip Tray") === "Planters with Drip Tray" && pluralName("Key Rack with Shelf") === "Key Racks with Shelf", "compound names pluralize the first noun");
check(copiesText({ copies: 6, product: product("p", "Desk Tray", []) }) === "about 6 more Desk Trays", "about N more");
check(copiesText({ copies: 1, product: product("p", "Desk Tray", []) }) === "about 1 more Desk Tray", "singular");
check(copiesText({ copies: 0, product: product("p", "Desk Tray", []) }) === "less than 1 more Desk Tray", "less than 1");

// ---- whole snapshot ----
const inventory: InventorySnapshot = {
  settings,
  spools: [
    spool("s-orange", "orange", "open", 520),
    spool("s-orange-spare", "orange", "sealed", 1000),
    spool("s-orange-done", "orange", "finished", 0),
    spool("s-berry", "berry", "open", 160),
    spool("s-ivory", "ivory", "open", 640, { initial_grams: null, verified_at: null, verified_how: null }),
  ],
  colors: [
    stock("orange", { on_hand_grams: 1520, open_count: 1, sealed_count: 1, used_since_verified_grams: 0 }),
    stock("berry", { on_hand_grams: 160, open_count: 1, needed_grams: 300 }),
    stock("ivory", { on_hand_grams: 640, open_count: 1, unverified: true, used_since_verified_grams: 300, low_stock_grams: 700 }),
    stock("lemon", { on_hand_grams: 0 }),
    stock("slate", { has_spools: false }),
  ],
};
const filaments = [
  fil("orange", "Sunset Orange", { material: "PLA Matte", vendor: "Example Shop" }),
  fil("berry", "Berry Red", { material: "PLA Matte" }),
  fil("ivory", "Ivory", { material: "PETG", brand: "" }),
  fil("lemon", "Lemon", { material: "" }),
  fil("slate", "Slate Gray", { hex: "#5B6470CC" }),
];
const products = [
  product("tray", "Desk Tray", [part("tray-body", "orange", 80), part("tray-lid", "orange", 20)]),
  product("stand", "Phone Stand", [part("stand-body", "orange", 50)]),
  product("hook", "Wall Hook", [part("hook-body", "orange", 0)]),
  product("sign", "Sign", [part("sign-paint", "orange", 30, { is_color_only: true })]),
];
const printers = [{ id: "p1", loaded_slots: [{ slot_index: 1, filament_id: "berry", filament_name: "Berry Red", filament_hex: "#B4325A", material: "PLA" }], feeders: [] } as unknown as Printer];
const tiles = buildFilamentTiles({ filaments, inventory, products, printers, orders: [] }, { now: NOW });
const t = (id: string) => tiles.find((x) => x.filamentId === id) as FilamentTileModel;

{
  const o = t("orange");
  check(o.status === "ok" && o.statusText === null && o.artState === "ok", "orange OK");
  check(o.onHandGrams === 1520 && o.marginGrams === 10 && o.thresholdGrams === 200, "on hand, margin and the shop default level");
  check(o.front.spoolId === "s-orange" && o.front.fillFraction === 0.52 && o.sealedSpares === 1 && o.otherOpen === 0, "front spool and one sealed spare (finished not counted)");
  check(o.labelBrandLine === "Example Brand · PLA Matte", "label line is brand · material as typed");
  check(o.trustText === "Weighed 3 days ago", "trust line");
  check(o.productsText === "about 15 more Desk Trays · about 30 more Phone Stands", "copies from (on hand − margin): unweighed and color-only parts left out");
  check(o.accessibleName === "Sunset Orange, Example Brand PLA Matte, 1520 grams, about 15 Desk Trays, 1 sealed spare", "accessible name");
  check(!o.loaded && t("berry").loaded, "loaded on a printer");

  const b = t("berry");
  check(b.status === "short" && b.statusText === "Short 150 g" && b.shortByGrams === 150 && b.artState === "low", "berry short by 150 g");
  check(b.neededGrams === 300 && b.productsText === null, "needed from the queue; no products use it");

  const i = t("ivory");
  check(i.status === "low" && i.thresholdGrams === 700, "a color's own level wins over the shop default");
  check(i.unverified && i.trustText === "Not weighed yet" && i.marginGrams === 30 && i.front.fillFraction === null, "opening balance: unverified, unknown size, margin from what printed since tracking");
  check(i.labelBrandLine === "PETG", "blank brand left out of the label line");

  const l = t("lemon");
  check(l.status === "out" && l.front.kind === "ghost" && l.statusText === "Out" && l.artState === "empty", "lemon out");
  check(l.accessibleName === "Lemon, Example Brand, out of stock", "out: no grams in the name");

  const s = t("slate");
  check(s.status === "untracked" && s.marginGrams === null && s.thresholdGrams === null && s.statusText === null, "Not tracked: no margin, no level, no status");
  check(s.translucent, "#RRGGBBAA below FF is translucent");
  check(s.accessibleName.endsWith("not tracked"), "Not tracked in the name");

  check(filamentBadgeCount(tiles) === 3, "badge counts Low, Short and Out (ivory, berry, lemon)");
  const forecast = buildFilamentTiles({ filaments, inventory, products, printers }, { now: NOW, forecast: { neededGramsByColor: { orange: 1600 } } });
  check(forecast.find((x) => x.filamentId === "orange")!.status === "short", "a forecast figure for the queue overrides the snapshot's");
  const bare = buildFilamentTiles({ filaments, inventory: undefined, products: [], printers: [] }, { now: NOW });
  check(bare.every((x) => x.status === "untracked"), "an older snapshot without inventory: everything Not tracked");
}

// ---- rack groups ----
{
  const g = groupTiles(tiles, "material", filaments);
  check(g.map((x) => x.title).join("|") === "PETG|PLA|PLA Matte|No material", "groups A–Z by material as typed, blank last");
  check(g.find((x) => x.title === "PLA Matte")!.tiles.map((x) => x.name).join(",") === "Berry Red,Sunset Orange", "tiles A–Z");
  const v = groupTiles(tiles, "vendor", filaments);
  check(v[0].title === "Example Shop" && v[v.length - 1].title === "No vendor", "group by vendor");
}

// ---- pills ----
check(statusPillTitle(t("berry")) === "About 160 g on hand. The queue needs about 300 g.", "short pill tooltip");
check(statusPillTitle(t("ivory")) === "About 640 g on hand. Low-stock level 700 g.", "low pill tooltip");
check(statusPillTitle(t("lemon")) === "Out of stock.", "out pill tooltip");

// ---- weigh ----
check(parseGramsField("") === null && parseGramsField("1,250 g") === 1250 && Number.isNaN(parseGramsField("abc") as number) && Number.isNaN(parseGramsField("-4") as number), "grams field: blank, commas, refused");
{
  const p = weighPreview("950", "250", 740);
  check(p.ok && p.net === 700 && p.text === "About 700 g of filament. That's about 40 g less than FarmPrint expected (740 g).", "net and drift");
  check(weighPreview("950", "", 740).ok === false && /empty spool/.test(weighPreview("950", "", 740).text), "needs the empty spool weight once");
  check(weighPreview("", "250", 740).ok === false, "needs a reading");
  check(weighPreview("200", "250", 740).ok === false, "tare above the reading is refused");
  check(weighPreview("990", "250", 740).text.endsWith("That matches what FarmPrint expected."), "no drift");
}

// ---- history ----
check(ledgerRowText({ kind: "print", label: "Order FP-1 · Desk Tray · Lid", grams_delta: -20, reversed_at: null }).grams === "−20 g", "used grams");
check(ledgerRowText({ kind: "weigh", label: "Weighed", grams_delta: 12.4, reversed_at: null }).grams === "+12 g", "weigh drift");
check(ledgerRowText({ kind: "failed", label: "Order FP-1 · Desk Tray · Lid", grams_delta: -8, reversed_at: null }).what === "Failed print · Order FP-1 · Desk Tray · Lid", "failed rows say so");
check(ledgerRowText({ kind: "print", label: "Order FP-1", grams_delta: -5, reversed_at: "2026-12-08T00:00:00Z" }).what === "Order FP-1 (undone)", "undone rows");

// ---- wiring ----
const src = (() => {
  for (const c of [join(process.cwd(), "src"), join(process.cwd(), "ui", "src")]) {
    try {
      if (statSync(c).isDirectory()) return c;
    } catch {
      /* next */
    }
  }
  return join(process.cwd(), "src");
})();
const read = (...p: string[]) => readFileSync(join(src, ...p), "utf8");
const page = read("views", "filament", "FilamentView.tsx");
check(/<FilamentRack\b/.test(page) && /<Spool tile=\{tile\}/.test(page), "rack is the main view; the inspector draws the face-on Spool");
check(/usePersistentState<\(typeof VIEWS\)\[number\]>\("filament\.view", "rack"/.test(page) && /<ListView\b/.test(page), "list fallback, remembered");
check(/"weigh_spool"/.test(page) && /"add_spool"/.test(page) && /"set_filament_stock_levels"/.test(page), "Weigh, Add spool and levels wired");
check(!/askConfirm|fp-modal-window/.test(page), "inspector, weigh and the spool pick are inline, never a dialog");
check(/buildFilamentTiles\(snapshot\)/.test(page), "every number comes from the tile builder");
check(/icon: FilamentSpool/.test(read("components", "DockAndHeader.tsx")) && !/Disc3/.test(read("components", "DockAndHeader.tsx")), "sidebar uses the spool icon");
check(/filament: filamentAttention \|\| undefined/.test(read("App.tsx")), "sidebar badge for Low, Short and Out");
const lib = read("components", "FilamentLibrarySheet.tsx");
check(/Open Filament shelf/.test(lib) && /<FilamentStatusPill/.test(lib), "library sheet links to the Filament page and shows pills");
check(/<GroupStockPill/.test(read("views", "printers", "PartsToPrintView.tsx")), "Parts to Print group headers show the pill");

done();
