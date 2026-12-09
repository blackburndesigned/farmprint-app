// `orders.source` values. "manual" = typed in New Order; "test_bench" = made by the Test bench
// burst in New Order; anything else came from the shop ("website" and future channels).
// A Test bench order behaves like a manual one everywhere except filament inventory, where it
// never deducts filament and never counts as demand (fp-core `inventory::order_skips_inventory`).

export const MANUAL_SOURCE = "manual";
export const TEST_BENCH_SOURCE = "test_bench";

function norm(source: string | null | undefined): string {
  return (source || "").trim().toLowerCase();
}

/** Made in FarmPrint (New Order or the Test bench), so its price and lines are FarmPrint's own. */
export function isLocalOrderSource(source: string | null | undefined): boolean {
  const s = norm(source);
  return s === MANUAL_SOURCE || s === TEST_BENCH_SOURCE;
}

/** Came from the shop: keeps the price the shop charged. Empty counts as the shop (old rows). */
export function isShopOrderSource(source: string | null | undefined): boolean {
  return !isLocalOrderSource(source);
}

export function isTestBenchSource(source: string | null | undefined): boolean {
  return norm(source) === TEST_BENCH_SOURCE;
}

/** Short label for the order's Source row. */
export function orderSourceLabel(source: string | null | undefined): string {
  const s = norm(source);
  if (s === TEST_BENCH_SOURCE) return "manual (Test bench)";
  return s || "website";
}
