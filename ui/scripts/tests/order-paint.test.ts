// Order face paint: a line starts with a COPY of the product's paint, saves only to the
// order's own folder, and never reaches the product, its part_paint.json or the order edit.
import { check, done } from "./check";

// The dev HTTP path of invoke(): record every backend command instead of sending it.
const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
(globalThis as unknown as { window: unknown }).window = { location: { protocol: "http:", port: "1420" } };
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init: { body: string }) => {
  calls.push({ cmd: decodeURIComponent(String(url).split("/").pop() || ""), args: JSON.parse(init.body) });
  return { ok: true, json: async () => ({ ok: true }), text: async () => "" };
};

import type { PaintStroke } from "../../src/components/studio/faceRegions";
import {
  cloneLinePaint,
  linePaintFromJson,
  linePaintFromProduct,
  linePaintHasPaint,
  linePaintJson,
  linePaintKey,
} from "../../src/orderPaint";
import { peekOrderLineThumb, saveOrderLineThumb, savedLinePaint } from "../../src/orderLineThumbs";
import { orderEditPayload } from "../../src/views/orderEditDraft";
import type { Order, Product } from "../../src/types";
import type { OrderThumbnailCapture } from "../../src/components/OrderViewport3D";

// One flat square part (2 triangles) and a second part.
const square = { id: "base", meshPositions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0, 10, 10, 0, 0, 10, 0], meshIndices: [0, 1, 2, 3, 4, 5] };
const lid = { id: "lid", meshPositions: [0, 0, 5, 10, 0, 5, 10, 10, 5], meshIndices: [0, 1, 2] };
const productStroke = (): PaintStroke => ({ mode: "face", tolerance: 1, color: "#FF0000", seeds: [{ tri: 0, point: [5, 2, 0], normal: [0, 0, 1] }] });
const productParts = [{ ...square, paintStrokes: [productStroke()] }, { ...lid }];
const productBefore = JSON.stringify(productParts);

// A new line copies the product's paint; editing the copy never reaches the product.
const line = linePaintFromProduct(productParts);
check(Object.keys(line).join() === "base" && line.base[0].color === "#FF0000", "a new line starts with the product's paint");
check(line.base !== productParts[0].paintStrokes && line.base[0] !== productParts[0].paintStrokes[0], "the line's strokes are a copy");
line.base[0].color = "#00FF00";
line.base[0].seeds[0].point[0] = 99;
line.base.push({ mode: "triangle", tolerance: 0, color: "#0000FF", seeds: [{ tri: 1, point: [1, 1, 0], normal: [0, 0, 1] }] });
line.lid = [{ mode: "face", tolerance: 1, color: "#123456", seeds: [{ tri: 0, point: [5, 2, 5], normal: [0, 0, 1] }] }];
check(JSON.stringify(productParts) === productBefore, "painting the order leaves the product's strokes unchanged");
const again = cloneLinePaint(line);
again.base[0].color = "#FFFFFF";
check(line.base[0].color === "#00FF00", "cloneLinePaint is a deep copy");

// The line's file: same shape as part_paint.json, read back against the product meshes.
const json = linePaintJson([square, lid], line);
const parsed = JSON.parse(json);
check(parsed.version === 1 && parsed.parts.base.strokes.length === 2 && parsed.parts.lid.strokes.length === 1, "line paint file has both parts");
const back = linePaintFromJson(json, [square, lid]);
check(back.lost === 0 && back.paint.base[0].color === "#00FF00" && back.paint.lid[0].color === "#123456", "line paint reads back");
check(linePaintJson([square, lid], {}) === "" && !linePaintHasPaint({}, [square, lid]), "no paint, empty file text");
check(linePaintHasPaint(line, [square, lid]), "painted line reports paint");
check(linePaintKey(null) === "product" && linePaintKey({}) === "none" && linePaintKey(line) !== linePaintKey(cloneLinePaint({ base: line.base })), "paint keys");

void (async () => {
// Saving: one call, to the order's picture command only, with the paint file text.
const capture: OrderThumbnailCapture = {
  pngDataUrl: "data:image/png;base64,AAAA", layers: [], camera: { direction: [0, 0, 1], up: [0, 1, 0], zoom: 1, pan: [0, 0, 0], light: [1, 1, 1] } as never,
  partColors: { base: "#FF0000" }, size: 64, renderVersion: 1,
};
await saveOrderLineThumb("order-1", "line-1", "p1", capture, "new_order", json);
check(calls.length === 1 && calls[0].cmd === "save_order_line_thumbnail", "order paint is saved with the order picture only");
check(calls[0].args.paintJson === json && (calls[0].args.meta as { paintSaved?: boolean }).paintSaved === true, "paint file text and marker sent");
const sent = JSON.stringify(calls);
check(!/save_product|part_paint_json|partPaintJson|catalog/i.test(sent), "nothing is sent to the product or the catalog");
check(savedLinePaint(peekOrderLineThumb("order-1", "line-1")) === json, "the saved line uses its own paint");

// A recolor / re-pose save keeps the paint file (no paint text sent) and the marker.
calls.length = 0;
await saveOrderLineThumb("order-1", "line-1", "p1", capture, "recolor");
check(calls.length === 1 && !("paintJson" in calls[0].args) && (calls[0].args.meta as { paintSaved?: boolean }).paintSaved === true, "recolor keeps the line's paint");
check(savedLinePaint(peekOrderLineThumb("order-1", "line-1")) === json, "kept paint still used");

// Cleared paint: an empty file text removes the file; the line then has no paint (not the product's).
await saveOrderLineThumb("order-1", "line-1", "p1", capture, "recolor", "");
const cleared = savedLinePaint(peekOrderLineThumb("order-1", "line-1"));
check(!!cleared && typeof cleared === "object" && Object.keys(cleared).length === 0, "cleared line shows no paint");
check(savedLinePaint(null) === null, "a line without a saved picture uses the product's paint");
check(calls.every((c) => c.cmd === "save_order_line_thumbnail"), "only order picture commands were called");

// Paint is never part of the order itself (Edit Order's payload to the backend).
const product = { id: "p1", name: "W", parts: [{ id: "base", default_filament_id: "red", sort_order: 0 }] } as unknown as Product;
const order = { id: "order-1", order_code: "FP-1", customer_name: "Sam", customer_email: "", notes: "", is_rush: false, is_on_hold: false, shipping_charged_cents: 0, lines: [] } as unknown as Order;
const payload = orderEditPayload(order, [{ id: "n", product, quantityText: "1", partFilaments: { base: "red" }, previewHex: {}, customText: "", paint: line }],
  { customerName: "Sam", customerEmail: "", notes: "", isRush: false, isOnHold: false, shippingText: "" });
check(!/strokes|paint|#00FF00/i.test(JSON.stringify(payload)), "order edit payload carries no paint");

done();
})().catch((e) => { console.error(e); process.exit(1); });
