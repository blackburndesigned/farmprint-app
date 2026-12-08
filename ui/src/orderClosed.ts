// The "every part finished" rule, in one place.
//
// An order is closed when every part that is actually printed has reached the last step
// (stored as "Ready", shown with the shop's own step name) or has shipped. Closed is not a
// stored state: it is worked out from the parts. Picture-only parts (not tracked, or color
// only) never count either way, the same as in the ledger.
import type { Order, PartUnit, Product } from "./types";
import { findProductPart, isPictureOnlyPart } from "./partRules";

/** States that mean "past the last step": the stored last step, its legacy names, and shipped. */
const FINISHED = new Set(["Ready", "Processed", "Packed", "Shipped", "Closed"]);
const SHIPPED = new Set(["Shipped", "Closed"]);

export type PictureOnlyCheck = (unit: PartUnit) => boolean;

export function isFinishedState(state: string): boolean {
  return FINISHED.has((state || "").trim());
}

export function isShippedState(state: string): boolean {
  return SHIPPED.has((state || "").trim());
}

/** A picture-only check built from the products in the snapshot (by part id, then name). */
export function pictureOnlyFor(productById: ReadonlyMap<string, Product>): PictureOnlyCheck {
  return (u) => {
    const product = productById.get(u.product_id);
    if (!product) return false;
    const part = findProductPart(product, u.part_id) ?? findProductPart(product, u.part_name);
    return !!part && isPictureOnlyPart(part);
  };
}

/** The order's parts that count: everything except picture-only parts. */
export function countedUnits(order: Order, pictureOnly: PictureOnlyCheck = () => false): PartUnit[] {
  return order.lines.flatMap((l) => l.units).filter((u) => !pictureOnly(u));
}

/** True when every counted part has shipped (an order with no counted parts is not shipped). */
export function isOrderShipped(order: Order, pictureOnly: PictureOnlyCheck = () => false): boolean {
  if (order.overall_state === "Shipped") return true;
  const units = countedUnits(order, pictureOnly);
  return units.length > 0 && units.every((u) => isShippedState(u.state));
}

/** True when every counted part is in the last step or shipped (shipped orders are finished too). */
export function isOrderFinished(order: Order, pictureOnly: PictureOnlyCheck = () => false): boolean {
  if (order.overall_state === "Shipped" || order.overall_state === "Ready") return true;
  const units = countedUnits(order, pictureOnly);
  return units.length > 0 && units.every((u) => isFinishedState(u.state));
}

/** Finished but not yet shipped: the "Closed" orders. */
export function isOrderClosed(order: Order, pictureOnly: PictureOnlyCheck = () => false): boolean {
  return isOrderFinished(order, pictureOnly) && !isOrderShipped(order, pictureOnly);
}

/** The parts that still need to reach the last step (counted parts that are not finished). */
export function unfinishedUnits(order: Order, pictureOnly: PictureOnlyCheck = () => false): PartUnit[] {
  return countedUnits(order, pictureOnly).filter((u) => !isFinishedState(u.state));
}

/**
 * What a finished order is called on a badge: "Shipped", or the shop's name for the last step
 * (pass `stepLabel("Ready")`). Never the stored word. Null when the order is not finished.
 */
export function finishedBadge(
  order: Order,
  closedName: string,
  pictureOnly: PictureOnlyCheck = () => false
): string | null {
  if (!isOrderFinished(order, pictureOnly)) return null;
  return isOrderShipped(order, pictureOnly) ? "Shipped" : closedName;
}

/**
 * The status word in the order detail header and its Order card's Status fact. It follows the
 * order's live state, using the same rules as the ledger's `overall_state` but only on the
 * parts that count (picture-only parts skipped, like the lists):
 * - every counted part finished: `finishedBadge`, so "Shipped" or the shop's name for the last step;
 * - otherwise the step of the least advanced counted part, in the ledger's order:
 *   Printing, Staged, Queued, Post-Processing, Printed. Queued keeps the detail's word "Waiting".
 */
export function orderDetailStatusLabel(
  order: Order,
  closedName: string,
  pictureOnly: PictureOnlyCheck = () => false,
  stepName: (state: string) => string = (s) => s
): string {
  const finished = finishedBadge(order, closedName, pictureOnly);
  if (finished) return finished;
  const states = countedUnits(order, pictureOnly).map((u) => (u.state || "").trim());
  const any = (...names: string[]) => states.some((s) => names.includes(s));
  if (any("Printing")) return stepName("Printing");
  if (any("Staged")) return stepName("Staged");
  if (!states.length || any("Queued", "Waiting", "")) return "Waiting";
  if (any("Post-Processing", "PostProcess", "Post-Process", "PostProcessing", "Assembled")) return stepName("Post-Processing");
  if (any("Printed")) return stepName("Printed");
  return "Waiting";
}
