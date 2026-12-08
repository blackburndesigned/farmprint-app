// Product labels for orders and parts. Always resolve a unit through its own
// order line (unit.line_id -> line -> product), never the order's first line.
import type { CatalogPart, Order, OrderLine, PartUnit } from "./types";

/** The order line this unit belongs to, or undefined when the line is missing. */
export function lineForUnit(order: Order | undefined, unit: PartUnit): OrderLine | undefined {
  if (!order) return undefined;
  return order.lines.find((l) => l.id === unit.line_id);
}

/** Visible / tooltip label: "Bag Clip · Lower Arm". Uses the unit's own product. */
export function partProductLabel(unit: Pick<PartUnit, "product_name" | "part_name">): string {
  const product = (unit.product_name || "").trim();
  const part = (unit.part_name || "").trim();
  if (product && part) return `${product} · ${part}`;
  return part || product || "Part";
}

/** Product names on an order or card heading, e.g. "Pen Cup · Bag Clip ×2". A line that leaves
 * out parts is named with its suffix, e.g. "Desk Tray · Dividers only". */
export function orderProductHeading(
  lines: (Pick<OrderLine, "product_name" | "quantity"> & Partial<Pick<OrderLine, "included_part_ids" | "units" | "product_id">>)[]
): string {
  const sums = new Map<string, number>();
  const names: string[] = [];
  for (const line of lines) {
    const product = (line.product_name || "").trim();
    if (!product) continue;
    const name = product + linePartsSuffix(line);
    if (!sums.has(name)) names.push(name);
    sums.set(name, (sums.get(name) || 0) + (line.quantity || 0));
  }
  return names
    .map((name) => {
      const qty = sums.get(name) || 0;
      return qty > 1 ? `${name} ×${qty}` : name;
    })
    .join(" · ");
}

/** Unique product names from units, in first-seen order. */
export function unitsProductHeading(units: Pick<PartUnit, "product_name">[]): string {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const unit of units) {
    const name = (unit.product_name || "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names.join(" · ");
}

/**
 * Suffix for a line that leaves out some parts, e.g. " · Dividers only", " · Tray + Dividers only"
 * or " · without Lid". Empty for a full line. Names come from the catalog parts when given;
 * without them the line's own units name what it includes. Falls back to " · some parts only"
 * when the saved list names a part the product no longer has.
 */
type LabelPart = Pick<CatalogPart, "id" | "name" | "is_tracked" | "is_color_only" | "sort_order">;

// The catalog's parts per product, so a label can name left-out parts on screens that only
// have the order. The app sets it from each snapshot before rendering.
let labelCatalog = new Map<string, LabelPart[]>();

/** Called by the app with the snapshot's products (during render, before any label is drawn). */
export function setLabelCatalog(products: { id: string; parts: LabelPart[] }[]): void {
  labelCatalog = new Map(products.map((p) => [p.id, p.parts]));
}

export function linePartsSuffix(
  line: Pick<OrderLine, "included_part_ids"> & { product_id?: string; units?: Pick<PartUnit, "part_id" | "part_name">[] },
  catalogParts?: LabelPart[]
): string {
  const inc = line.included_part_ids;
  if (!inc?.length) return "";
  if (!catalogParts && line.product_id) catalogParts = labelCatalog.get(line.product_id);
  if (catalogParts?.length) {
    const prints = [...catalogParts].filter((p) => p.is_tracked && !p.is_color_only).sort((a, b) => a.sort_order - b.sort_order);
    if (inc.some((id) => !prints.some((p) => p.id === id))) return " · some parts only";
    const kept = prints.filter((p) => inc.includes(p.id)).map((p) => p.name.trim());
    const left = prints.filter((p) => !inc.includes(p.id)).map((p) => p.name.trim());
    if (!left.length) return "";
    if (kept.length === 1) return ` · ${kept[0]} only`;
    if (kept.length <= left.length) return ` · ${kept.join(" + ")} only`;
    return ` · without ${left.join(" + ")}`;
  }
  const names: string[] = [];
  for (const u of line.units ?? []) {
    const n = (u.part_name || "").trim();
    if (inc.includes(u.part_id) && n && !names.includes(n)) names.push(n);
  }
  if (names.length && names.length <= 2) return ` · ${names.join(" + ")} only`;
  return " · some parts only";
}

/** A line's name with its partial suffix: "Desk Tray #1 · without Lid". */
export function lineLabel(
  line: Pick<OrderLine, "included_part_ids" | "product_name"> & { product_id?: string; item_label?: string | null; units?: Pick<PartUnit, "part_id" | "part_name">[] },
  catalogParts?: Parameters<typeof linePartsSuffix>[1],
  useItemLabel = false
): string {
  const base = ((useItemLabel && line.item_label) || line.product_name || "").trim() || "Product";
  return base + linePartsSuffix(line, catalogParts);
}
