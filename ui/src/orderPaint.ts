/**
 * Painted faces on one order line's picture (New Order / Edit Order Paint mode).
 *
 * A new line starts with a COPY of the product's paint (catalog parts/part_paint.json). From
 * then on the line's paint belongs to the order: it is saved next to the line's picture
 * (<data>/order_thumbs/<order>/<line>_paint.json, local only, never synced) and is never
 * written back to the product, its part_paint.json or its catalog picture.
 *
 * Pictures only: paint never changes the print file, filament assignments or cost.
 */
import {
  type PaintStroke,
  buildPartPaintJson,
  fitPaintToMesh,
  hasPaint,
  parsePartPaintFile,
} from "./components/studio/faceRegions";

/** part id → strokes, for one order line. */
export type LinePaint = Record<string, PaintStroke[]>;

export interface PaintMeshPart {
  id: string;
  meshPositions: ArrayLike<number>;
  meshIndices: ArrayLike<number>;
}

/** Deep copy, so a line's edits can never reach the product's (cached) strokes. */
export function cloneLinePaint(paint: LinePaint | null | undefined): LinePaint {
  const out: LinePaint = {};
  for (const [id, strokes] of Object.entries(paint || {})) {
    if (Array.isArray(strokes) && strokes.length) out[id] = JSON.parse(JSON.stringify(strokes)) as PaintStroke[];
  }
  return out;
}

/** A new line's paint: a copy of the product's (parts carry the product strokes). */
export function linePaintFromProduct(parts: Array<{ id: string; paintStrokes?: PaintStroke[] | null }>): LinePaint {
  const out: LinePaint = {};
  for (const p of parts) if (p.paintStrokes?.length) out[p.id] = p.paintStrokes;
  return cloneLinePaint(out);
}

/** True when any part of the line has a painted face. */
export function linePaintHasPaint(paint: LinePaint | null | undefined, parts: PaintMeshPart[]): boolean {
  if (!paint) return false;
  return parts.some((p) => hasPaint(p.meshPositions, p.meshIndices, paint[p.id]));
}

/** The line's <line>_paint.json text (same shape as part_paint.json); "" when nothing is painted. */
export function linePaintJson(parts: PaintMeshPart[], paint: LinePaint | null | undefined): string {
  if (!paint) return "";
  return buildPartPaintJson(parts.map((p) => ({ ...p, paintStrokes: paint[p.id] })));
}

/** Reads a saved <line>_paint.json against the product's current meshes (seeds snap after a re-import). */
export function linePaintFromJson(text: string, parts: PaintMeshPart[]): { paint: LinePaint; lost: number } {
  let raw: unknown = null;
  try { raw = JSON.parse(text); } catch { return { paint: {}, lost: 0 }; }
  const file = parsePartPaintFile(raw);
  const paint: LinePaint = {};
  let lost = 0;
  for (const p of parts) {
    const saved = file.parts[p.id];
    if (!saved) continue;
    const fit = fitPaintToMesh(p.meshPositions, p.meshIndices, saved);
    lost += fit.lost;
    if (fit.strokes.length) paint[p.id] = fit.strokes;
  }
  return { paint, lost };
}

/** Stable key for a line's paint (redraw triggers, cache keys). */
export function linePaintKey(paint: LinePaint | null | undefined): string {
  if (!paint) return "product";
  const ids = Object.keys(paint).filter((id) => paint[id]?.length).sort();
  return ids.length ? JSON.stringify(ids.map((id) => [id, paint[id]])) : "none";
}
