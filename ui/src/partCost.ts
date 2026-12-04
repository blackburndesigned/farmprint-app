/**
 * Part cost and product pricing mode: the plain rules, with no UI in them so they can be
 * tested on their own. Mirrors `fp-core/src/part_cost.rs`: a Prints part (tracked, not
 * color-only) can carry a material weight and a cost; a product's price is either one
 * blanket price (Fixed) or the sum of its Prints parts' costs, rounded to cents (Sum).
 * Blank means not set (stored as 0). There are no built-in defaults.
 */

export type PriceMode = "fixed" | "sum";

export interface CostedPart {
  /** True for a Prints part. Color-only and picture-only parts never count. */
  prints: boolean;
  /** Cost in dollars; 0 or missing = not set. */
  unitCost?: number | null;
}

/** Reads a typed number. Blank is "not set" (0); anything not a non-negative number is
 *  null (invalid). `$` and thousands commas are ignored. Rounded to 4 decimals. */
export function parseAmount(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "").trim();
  if (cleaned === "") return 0;
  if (!/^\d*\.?\d*$/.test(cleaned) || cleaned === ".") return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 10000) / 10000;
}

/** The text for a stored amount: blank for "not set", else at least 2 and at most 4
 *  decimals (1.5 -> "1.50", 0.0734 -> "0.0734"). */
export function formatAmount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "";
  const four = (Math.round(n * 10000) / 10000).toFixed(4);
  return four.replace(/(\.\d\d)0+$/, "$1").replace(/(\.\d\d\d)0$/, "$1");
}

/** grams x cost per kg / 1000, in dollars (4 decimals). Null when either is not set. */
export function estimateCost(grams: number | null | undefined, costPerKg: number | null | undefined): number | null {
  if (!grams || !costPerKg || !(grams > 0) || !(costPerKg > 0)) return null;
  const v = Math.round(((grams * costPerKg) / 1000) * 10000) / 10000;
  return v > 0 ? v : null;
}

/** Sum of the Prints parts' costs as whole cents (nearest cent). */
export function sumCostCents(parts: CostedPart[]): number {
  let dollars = 0;
  for (const p of parts) {
    if (!p.prints) continue;
    const c = p.unitCost;
    if (typeof c === "number" && Number.isFinite(c) && c > 0) dollars += c;
  }
  return Math.round(dollars * 100);
}

/** How many Prints parts there are and how many of them have a cost. */
export function costCoverage(parts: CostedPart[]): { prints: number; costed: number } {
  const prints = parts.filter((p) => p.prints);
  return { prints: prints.length, costed: prints.filter((p) => (p.unitCost ?? 0) > 0).length };
}

/** The price in cents a product has in this mode. Fixed uses the typed price. */
export function effectivePriceCents(mode: PriceMode, typedCents: number, parts: CostedPart[]): number {
  return mode === "sum" ? sumCostCents(parts) : typedCents;
}

export type ModeSwitch =
  | { action: "apply"; typedCents: number }
  /** Switching to Sum would replace a price the user typed: ask first. */
  | { action: "confirm"; typedCents: number; replacedCents: number; sumCents: number };

/** What switching modes does. Fixed -> Sum asks when a typed price would be overwritten.
 *  Sum -> Fixed keeps the last computed price as the starting price. */
export function planModeSwitch(from: PriceMode, to: PriceMode, typedCents: number, parts: CostedPart[]): ModeSwitch {
  const sum = sumCostCents(parts);
  if (from === to) return { action: "apply", typedCents };
  if (to === "fixed") return { action: "apply", typedCents: sum };
  if (typedCents > 0 && typedCents !== sum) {
    return { action: "confirm", typedCents, replacedCents: typedCents, sumCents: sum };
  }
  return { action: "apply", typedCents };
}

/** Fills the cost with the filament estimate only when no cost is set: a typed cost is
 *  never overwritten. Returns the cost to keep. */
export function costWithEstimate(current: number | null | undefined, grams: number | null | undefined, costPerKg: number | null | undefined): number {
  if (current != null && current > 0) return current;
  return estimateCost(grams, costPerKg) ?? 0;
}

export function priceModeOf(product: { price_mode?: string | null } | null | undefined): PriceMode {
  return product?.price_mode === "sum" ? "sum" : "fixed";
}

/** The backend sends `price_modes` (product id -> "sum") beside the products. Copy each
 *  onto its product so editors read `product.price_mode`. Products not listed are Fixed. */
export function attachPriceModes<T>(reply: T): T {
  if (!reply || typeof reply !== "object") return reply;
  const r = reply as unknown as { products?: unknown; price_modes?: unknown };
  if (!Array.isArray(r.products)) return reply;
  const modes = (r.price_modes && typeof r.price_modes === "object" ? r.price_modes : {}) as Record<string, unknown>;
  const products = (r.products as Array<Record<string, unknown>>).map((p) =>
    p && typeof p === "object" ? { ...p, price_mode: modes[String(p.id)] === "sum" ? "sum" : "fixed" } : p
  );
  return { ...(reply as object), products } as T;
}

/** The question asked before Sum replaces a typed price. */
export function overwriteMessage(replacedCents: number, sumCents: number): string {
  const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
  const result = sumCents > 0
    ? `Sum of part costs sets the price to ${usd(sumCents)}`
    : "No Prints part has a cost yet, so Sum of part costs sets the price to $0.00 until you enter them";
  return `${result}, replacing the ${usd(replacedCents)} you typed. Nothing changes until you save, and you can switch back to One price.`;
}
