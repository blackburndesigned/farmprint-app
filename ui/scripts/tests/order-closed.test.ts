// The "every part finished" rule: the last step (stored as Ready) or shipped, picture-only parts skipped.
import {
  countedUnits,
  finishedBadge,
  isFinishedState,
  isOrderClosed,
  isOrderFinished,
  isOrderShipped,
  isShippedState,
  pictureOnlyFor,
  unfinishedUnits,
  orderDetailStatusLabel,
} from "../../src/orderClosed";
import type { CatalogPart, Order, PartUnit, Product } from "../../src/types";
import { setShopSettings, stepLabel } from "../../src/settingsStore";
import { check, done } from "./check";

const part = (id: string, name: string, is_tracked: boolean, is_color_only: boolean) =>
  ({ id, product_id: "prod-a", name, is_tracked, is_color_only }) as CatalogPart;
const product = { id: "prod-a", name: "A", parts: [part("p-body", "Body", true, false), part("p-lid", "Lid", true, false), part("p-glow", "Glow", true, true), part("p-pic", "Pic", false, false)] } as unknown as Product;
const pictureOnly = pictureOnlyFor(new Map([[product.id, product]]));

const unit = (id: string, partId: string, partName: string, state: string) =>
  ({ id, product_id: "prod-a", part_id: partId, part_name: partName, state }) as PartUnit;
const order = (overall: string, units: PartUnit[]) =>
  ({ id: "o1", overall_state: overall, lines: [{ id: "l1", units }] }) as unknown as Order;

// State helpers.
for (const s of ["Ready", "Processed", "Packed", "Shipped", "Closed"]) check(isFinishedState(s), `${s} is finished`, true);
for (const s of ["Queued", "Staged", "Printing", "Printed", "Post-Processing"]) check(!isFinishedState(s), `${s} is not finished`, true);
check(isShippedState("Shipped") && isShippedState("Closed"), "Shipped and the legacy Closed are shipped");
check(!isShippedState("Ready"), "the last step alone is not shipped");

// Every counted part in the last step: closed, not shipped.
const allReady = order("Ready", [unit("a", "p-body", "Body", "Ready"), unit("b", "p-lid", "Lid", "Ready")]);
check(isOrderFinished(allReady, pictureOnly) && isOrderClosed(allReady, pictureOnly) && !isOrderShipped(allReady, pictureOnly), "all in the last step is closed, not shipped");
check(finishedBadge(allReady, "Wrapped Up", pictureOnly) === "Wrapped Up", "badge uses the shop's own step name");
check(finishedBadge(allReady, "Closed", pictureOnly) !== "Ready", "badge never shows the stored word");

// Mixed Ready and Shipped parts: finished and closed (not everything shipped).
const mixed = order("Ready", [unit("a", "p-body", "Body", "Shipped"), unit("b", "p-lid", "Lid", "Ready")]);
check(isOrderClosed(mixed, pictureOnly) && !isOrderShipped(mixed, pictureOnly), "some shipped, rest in the last step is closed");

// All shipped.
const shipped = order("Shipped", [unit("a", "p-body", "Body", "Shipped"), unit("b", "p-lid", "Lid", "Closed")]);
check(isOrderShipped(shipped, pictureOnly) && !isOrderClosed(shipped, pictureOnly), "all shipped is shipped, not closed");
check(finishedBadge(shipped, "Closed", pictureOnly) === "Shipped", "shipped badge says Shipped");

// One part still printing: open.
const open = order("Printing", [unit("a", "p-body", "Body", "Ready"), unit("b", "p-lid", "Lid", "Printing")]);
check(!isOrderFinished(open, pictureOnly) && finishedBadge(open, "Closed", pictureOnly) === null, "a part still printing keeps it open");
check(unfinishedUnits(open, pictureOnly).map((u) => u.id).join() === "b", "unfinishedUnits lists the part still printing");

// Picture-only parts never hold an order open and never count.
const withPic = order("Printing", [
  unit("a", "p-body", "Body", "Ready"),
  unit("b", "p-lid", "Lid", "Ready"),
  unit("c", "p-glow", "Glow", "Queued"),
  unit("d", "p-pic", "Pic", "Printing"),
]);
check(isOrderClosed(withPic, pictureOnly), "leftover picture-only parts don't hold it open");
check(countedUnits(withPic, pictureOnly).length === 2, "picture-only parts are not counted");
check(unfinishedUnits(withPic, pictureOnly).length === 0, "picture-only parts are not 'unfinished'");
check(!isOrderClosed(withPic), "without the picture-only check they would hold it open");

// Only picture-only parts: nothing to finish, so not closed.
const picOnly = order("Queued", [unit("c", "p-glow", "Glow", "Queued")]);
check(!isOrderFinished(picOnly, pictureOnly), "an order of only picture-only parts is not finished");

// An order with no parts is not finished.
check(!isOrderFinished(order("Queued", []), pictureOnly), "an empty order is not finished");

// Unknown products or parts are counted (never hidden by guesswork).
check(!pictureOnly(unit("z", "nope", "Nope", "Queued")), "unknown part is counted");
check(!pictureOnlyFor(new Map())(unit("z", "p-pic", "Pic", "Queued")), "unknown product is counted");

done();

// Order detail header: follows the live state, with the shared finished rule.
const label = (o: Order) => orderDetailStatusLabel(o, stepLabel("Ready"), pictureOnly, stepLabel);
setShopSettings({});
const parts = (a: string, b: string, extra: PartUnit[] = []) =>
  order("Queued", [unit("a", "p-body", "Body", a), unit("b", "p-lid", "Lid", b), ...extra]);

check(label(allReady) === "Closed", "every part in the last step: the last step's name (Closed)");
check(orderDetailStatusLabel(allReady, "Wrapped Up", pictureOnly, stepLabel) === "Wrapped Up", "renamed last step: its own name");
check(label(order("Shipped", [unit("a", "p-body", "Body", "Shipped"), unit("b", "p-lid", "Lid", "Shipped")])) === "Shipped", "shipped order: Shipped");
check(label(parts("Ready", "Printed")) === "Printed", "a part moved back from the last step to Printed: Printed");
check(label(parts("Ready", "Queued")) === "Waiting", "a part moved back to Queued: Waiting");
check(label(parts("Ready", "Staged")) === "Staged", "a part moved back to Staged: Staged");
check(label(parts("Printed", "Printing")) === "Printing", "a part printing: Printing");
check(label(parts("Printed", "Post-Processing")) === stepLabel("Post-Processing"), `printed and post-processing: ${stepLabel("Post-Processing")}`);
check(label(parts("Queued", "Queued")) === "Waiting", "new order: Waiting");

// Picture-only parts never hold the label back or pull it down.
const glow = unit("g", "p-glow", "Glow", "Queued");
check(label(order("Ready", [unit("a", "p-body", "Body", "Ready"), unit("b", "p-lid", "Lid", "Ready"), glow])) === "Closed", "picture-only part still queued: finished");
const pic = unit("p", "p-pic", "Pic", "Printing");
check(label(order("Queued", [unit("a", "p-body", "Body", "Printed"), pic])) === "Printed", "picture-only part printing: ignored");
