// Filament inventory, Phase 2: builds the FilamentTileModel for every color from the snapshot
// (colors, spools, stock figures, products, printers) and, later, the forecast command. The
// spool art takes only these models. Pure functions, so scripts/tests can check them.
//
// Never invent numbers: an unknown roll size has no fill, a color without spools is Not tracked
// and never warns, and a status needs a level the user set (or the shop default).
import type { FilamentTileModel, FilamentStockStatus, SpoolArtState, TileFrontSpool } from "./filamentTile";
import type { FilamentRackGroup } from "./filament/FilamentRack";
import type { ColorStock, FilamentSwatch, InventorySettings, Printer, Product, ShopSnapshot, Spool } from "./types";
import { brandLine } from "./filamentStock";

/** Optional figures from the forecast (Phase 3). Anything absent comes from the snapshot. */
export interface FilamentForecastInput {
  /** Queue demand per color, grams, when the forecast has a fresher figure. */
  neededGramsByColor?: Record<string, number>;
}

export type TileSnapshot = Pick<ShopSnapshot, "filaments" | "inventory" | "products" | "printers"> & Partial<Pick<ShopSnapshot, "orders">>;

export interface BuildOptions {
  /** "Now" for the trust line ("Weighed 3 days ago"); tests pass a fixed date. */
  now?: Date;
  forecast?: FilamentForecastInput;
}

const round = (g: number) => Math.round(g);
const fmt = (g: number) => round(g).toLocaleString("en-US");

/** "Desk Tray" → "Desk Trays", "Box" → "Boxes", "Battery" → "Batteries". */
export function pluralName(name: string): string {
  const n = name.trim();
  // "Planter with Drip Tray" → "Planters with Drip Tray": the noun before the joining word.
  const join = n.match(/^(.+?)(\s+(?:with|of|for|and)\s+.+)$/i);
  if (join) return pluralName(join[1]) + join[2];
  if (/[^aeiou]y$/i.test(n)) return n.slice(0, -1) + "ies";
  if (/(s|x|z|ch|sh)$/i.test(n)) return n + "es";
  return n + "s";
}

/** Whole days between two instants on the local calendar (0 = same day). */
export function daysAgo(iso: string, now: Date): number | null {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const a = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function agoText(verb: string, iso: string, now: Date): string {
  const d = daysAgo(iso, now);
  if (d === null) return verb;
  if (d === 0) return `${verb} today`;
  if (d === 1) return `${verb} yesterday`;
  return `${verb} ${d} days ago`;
}

/** Trust line for the drawn spool: "Weighed 3 days ago", "Counted by hand", "Added today", or "Not weighed yet". */
export function trustText(spool: Spool | null, now: Date): string {
  if (!spool || !spool.verified_at) return "Not weighed yet";
  if (spool.verified_how === "counted") return "Counted by hand";
  if (spool.verified_how === "added") return agoText("Added", spool.verified_at, now);
  return agoText("Weighed", spool.verified_at, now);
}

/** Confidence margin, grams: max(min, pct × grams printed since the last weigh-in or count). */
export function marginGrams(stock: ColorStock, settings: Pick<InventorySettings, "margin_pct" | "margin_min_grams">): number {
  const used = Math.max(0, stock.used_since_verified_grams ?? 0);
  return Math.max(Math.max(0, settings.margin_min_grams || 0), Math.max(0, settings.margin_pct || 0) * used);
}

export interface StatusInput {
  hasSpools: boolean;
  onHand: number;
  margin: number;
  needed: number;
  threshold: number | null;
}

/** Status per plan section 6, most severe first. Short-by is rounded to whole grams (at least 1). */
export function stockStatus(i: StatusInput): { status: FilamentStockStatus; shortBy: number } {
  if (!i.hasSpools) return { status: "untracked", shortBy: 0 };
  if (i.onHand <= 0) return { status: "out", shortBy: 0 };
  const usable = i.onHand - i.margin;
  if (i.needed > 0 && i.needed > usable) return { status: "short", shortBy: Math.max(1, round(i.needed - usable)) };
  if (i.threshold !== null && (i.onHand - i.needed < i.threshold || i.onHand < i.threshold)) return { status: "low", shortBy: 0 };
  return { status: "ok", shortBy: 0 };
}

export function statusText(status: FilamentStockStatus, shortBy: number): string | null {
  if (status === "low") return "Low";
  if (status === "short") return `Short ${fmt(shortBy)} g`;
  if (status === "out") return "Out";
  return null;
}

export function artStateFor(status: FilamentStockStatus, unverified: boolean): SpoolArtState {
  if (status === "out") return "empty";
  if (status === "low" || status === "short") return "low";
  if (status === "ok" && unverified) return "unverified";
  return "ok";
}

function byOpened(a: Spool, b: Spool): number {
  return (a.opened_at || a.added_at).localeCompare(b.opened_at || b.added_at);
}

/** The spool drawn in front: the open spool prints draw from, else the oldest sealed one, else a ghost. */
export function frontSpool(live: Spool[]): { spool: Spool | null; front: TileFrontSpool } {
  const open = live.filter((s) => s.state === "open").sort(byOpened);
  const sealed = live.filter((s) => s.state === "sealed").sort((a, b) => a.added_at.localeCompare(b.added_at));
  const s = open[0] ?? sealed[0] ?? null;
  if (!s) return { spool: null, front: { spoolId: null, kind: "ghost", fillFraction: null, remainingGrams: null, sizeGrams: null } };
  const size = s.initial_grams && s.initial_grams > 0 ? s.initial_grams : null;
  const remaining = Math.max(0, s.remaining_grams);
  const kind = s.state === "open" ? "open" : "sealed";
  return {
    spool: s,
    front: {
      spoolId: s.id,
      kind,
      // Unknown size: no fill claim. A sealed roll is full by definition.
      fillFraction: kind === "sealed" ? 1 : size === null ? null : Math.min(1, remaining / size),
      remainingGrams: remaining,
      sizeGrams: size,
    },
  };
}

export interface ProductUse {
  product: Product;
  gramsPerCopy: number;
  copies: number;
}

/**
 * Products that use this color by default in a Prints part, with copies left from
 * (on hand − margin). Products with an unweighed part in this color are left out. Most used
 * first (part units of that product in this color in the snapshot's orders), then catalog order.
 */
export function productUses(filamentId: string, usable: number, products: Product[], useCount: Map<string, number>): { uses: ProductUse[]; skippedUnweighed: number } {
  const uses: ProductUse[] = [];
  let skippedUnweighed = 0;
  products.forEach((p) => {
    const parts = p.parts.filter((pt) => pt.is_tracked && !pt.is_color_only && pt.default_filament_id === filamentId);
    if (!parts.length) return;
    if (parts.some((pt) => !(pt.grams > 0))) {
      skippedUnweighed += 1;
      return;
    }
    const gramsPerCopy = parts.reduce((a, pt) => a + pt.grams, 0);
    uses.push({ product: p, gramsPerCopy, copies: Math.max(0, Math.floor(Math.max(0, usable) / gramsPerCopy)) });
  });
  const order = new Map(products.map((p, i) => [p.id, i]));
  uses.sort((a, b) => (useCount.get(`${b.product.id}|${filamentId}`) ?? 0) - (useCount.get(`${a.product.id}|${filamentId}`) ?? 0) || (order.get(a.product.id) ?? 0) - (order.get(b.product.id) ?? 0));
  return { uses, skippedUnweighed };
}

/** "about 6 more Desk Trays", "about 1 more Desk Tray", "less than 1 more Desk Tray". */
export function copiesText(u: Pick<ProductUse, "copies" | "product">): string {
  const name = u.product.name.trim();
  if (u.copies <= 0) return `less than 1 more ${name}`;
  return `about ${u.copies} more ${u.copies === 1 ? name : pluralName(name)}`;
}

function accessibleName(t: Omit<FilamentTileModel, "accessibleName">, topUse: ProductUse | null): string {
  const bits = [t.name];
  const line = [t.brand, t.material].filter(Boolean).join(" ");
  if (line) bits.push(line);
  if (t.status === "untracked") bits.push("not tracked");
  else if (t.status === "out") bits.push("out of stock");
  else {
    bits.push(`${round(t.onHandGrams)} grams`);
    if (topUse && topUse.copies > 0) bits.push(`about ${topUse.copies} ${topUse.copies === 1 ? topUse.product.name : pluralName(topUse.product.name)}`);
    if (t.status === "low") bits.push("low stock");
    if (t.status === "short") bits.push(`short by about ${round(t.shortByGrams)} grams`);
    if (t.unverified) bits.push("not weighed yet");
    if (t.sealedSpares > 0) bits.push(`${t.sealedSpares} sealed ${t.sealedSpares === 1 ? "spare" : "spares"}`);
  }
  return bits.join(", ");
}

function translucentHex(hex: string): boolean {
  const h = hex.trim();
  return /^#[0-9a-f]{8}$/i.test(h) && h.slice(7).toLowerCase() !== "ff";
}

function loadedIds(printers: Printer[]): Set<string> {
  const ids = new Set<string>();
  for (const p of printers) {
    for (const s of p.loaded_slots ?? []) if (s.filament_id) ids.add(s.filament_id);
    for (const f of p.feeders ?? []) if (!f.is_dry_box) for (const s of f.spools) if (s.filament_id) ids.add(s.filament_id);
  }
  return ids;
}

/** Part units per product and color in the orders, for ranking "about N more …". */
function countUsable(snapshot: TileSnapshot): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of snapshot.orders ?? []) {
    for (const line of o.lines ?? []) {
      for (const u of line.units ?? []) {
        const k = `${u.product_id}|${u.filament_id}`;
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    }
  }
  return m;
}

const DEFAULT_SETTINGS: Pick<InventorySettings, "margin_pct" | "margin_min_grams" | "default_low_stock_grams"> = {
  // Only used when an older snapshot has no inventory block at all (every color is Not tracked then).
  margin_pct: 0,
  margin_min_grams: 0,
  default_low_stock_grams: null,
};

/** One tile per color, in the snapshot's color order. */
export function buildFilamentTiles(snapshot: TileSnapshot, opts: BuildOptions = {}): FilamentTileModel[] {
  const now = opts.now ?? new Date();
  const inv = snapshot.inventory;
  const settings = inv?.settings ?? DEFAULT_SETTINGS;
  const stockById = new Map((inv?.colors ?? []).map((c) => [c.filament_id, c]));
  const loaded = loadedIds(snapshot.printers ?? []);
  const counts = countUsable(snapshot);
  return snapshot.filaments.map((f) => buildTile(f, stockById.get(f.id) ?? null, (inv?.spools ?? []).filter((s) => s.filament_id === f.id && s.state !== "finished"), {
    settings,
    loaded: loaded.has(f.id),
    products: snapshot.products ?? [],
    counts,
    now,
    needed: opts.forecast?.neededGramsByColor?.[f.id],
  }));
}

export function buildTile(
  f: FilamentSwatch,
  stock: ColorStock | null,
  live: Spool[],
  ctx: {
    settings: Pick<InventorySettings, "margin_pct" | "margin_min_grams" | "default_low_stock_grams">;
    loaded: boolean;
    products: Product[];
    counts: Map<string, number>;
    now: Date;
    needed?: number;
  },
): FilamentTileModel {
  const hasSpools = !!stock?.has_spools;
  const { spool, front } = frontSpool(live);
  const onHand = hasSpools ? Math.max(0, stock!.on_hand_grams) : 0;
  const margin = hasSpools ? marginGrams(stock!, ctx.settings) : null;
  const needed = Math.max(0, ctx.needed ?? stock?.needed_grams ?? 0);
  const threshold = hasSpools ? stock!.low_stock_grams ?? ctx.settings.default_low_stock_grams ?? null : null;
  const { status, shortBy } = stockStatus({ hasSpools, onHand, margin: margin ?? 0, needed, threshold });
  const sealedCount = live.filter((s) => s.state === "sealed").length;
  const openCount = live.filter((s) => s.state === "open").length;
  const unverified = !!spool && !spool.verified_at;
  const known = hasSpools && status !== "out";
  const { uses } = known ? productUses(f.id, onHand - (margin ?? 0), ctx.products, ctx.counts) : { uses: [] as ProductUse[] };
  const top = uses.slice(0, 3);
  const name = f.name.trim();
  const base: Omit<FilamentTileModel, "accessibleName"> = {
    filamentId: f.id,
    name,
    brand: (f.brand || "").trim(),
    material: (f.material || "").trim(),
    labelBrandLine: brandLine(f),
    hex: f.hex,
    translucent: translucentHex(f.hex),
    front,
    sealedSpares: Math.max(0, sealedCount - (front.kind === "sealed" ? 1 : 0)),
    otherOpen: Math.max(0, openCount - (front.kind === "open" ? 1 : 0)),
    onHandGrams: onHand,
    marginGrams: margin,
    neededGrams: needed,
    thresholdGrams: threshold,
    shortByGrams: shortBy,
    status,
    unverified,
    loaded: ctx.loaded,
    artState: artStateFor(status, unverified),
    statusText: statusText(status, shortBy),
    trustText: trustText(spool, ctx.now),
    productsText: top.length ? top.map(copiesText).join(" · ") : null,
  };
  return { ...base, accessibleName: accessibleName(base, top[0] ?? null) };
}

/** Colors that count toward the sidebar badge: Low, Short and Out. */
export function needsAttention(t: Pick<FilamentTileModel, "status">): boolean {
  return t.status === "low" || t.status === "short" || t.status === "out";
}

export function filamentBadgeCount(tiles: Pick<FilamentTileModel, "status">[]): number {
  return tiles.filter(needsAttention).length;
}

export type RackGroupBy = "material" | "brand" | "vendor";

/** Groups for the rack: one per material (or brand / vendor) as typed, A–Z, blank last; tiles A–Z. */
export function groupTiles(tiles: FilamentTileModel[], by: RackGroupBy, filaments: FilamentSwatch[]): FilamentRackGroup[] {
  const vendor = new Map(filaments.map((f) => [f.id, (f.vendor || "").trim()]));
  const keyOf = (t: FilamentTileModel) => (by === "material" ? t.material : by === "brand" ? t.brand : vendor.get(t.filamentId) || "");
  const blank = by === "material" ? "No material" : by === "brand" ? "No brand" : "No vendor";
  const groups = new Map<string, FilamentTileModel[]>();
  for (const t of tiles) {
    const k = keyOf(t);
    const g = groups.get(k.toLowerCase());
    if (g) g.push(t);
    else groups.set(k.toLowerCase(), [t]);
  }
  return [...groups.entries()]
    .map(([k, ts]) => ({ id: `${by}:${k}`, title: keyOf(ts[0]) || blank, tiles: [...ts].sort((a, b) => a.name.localeCompare(b.name)), blank: !k }))
    .sort((a, b) => (a.blank !== b.blank ? (a.blank ? 1 : -1) : a.title.localeCompare(b.title)))
    .map(({ id, title, tiles }) => ({ id, title, tiles }));
}

/** Hover text for a status pill outside the Filament page (library sheet, Parts to Print). */
export function statusPillTitle(t: Pick<FilamentTileModel, "onHandGrams" | "neededGrams" | "thresholdGrams" | "status">): string {
  if (t.status === "out") return t.neededGrams > 0 ? `Out of stock. The queue needs about ${fmt(t.neededGrams)} g.` : "Out of stock.";
  const parts = [`About ${fmt(t.onHandGrams)} g on hand.`];
  if (t.neededGrams > 0) parts.push(`The queue needs about ${fmt(t.neededGrams)} g.`);
  if (t.status === "low" && t.thresholdGrams !== null) parts.push(`Low-stock level ${fmt(t.thresholdGrams)} g.`);
  return parts.join(" ");
}
