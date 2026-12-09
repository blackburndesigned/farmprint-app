// Geometry and colors for the filament spool art (Filament shelf). Pure functions only, so the
// numbers can be checked without a browser. The SVG is drawn in a 100 × 100 box.
import { splitHexAlpha } from "../platform";
import type { FilamentTileModel } from "../filamentTile";

/** Radii in the 100-unit drawing box. */
export const SPOOL = {
  view: 100,
  center: 50,
  /** Outer edge of the flange (the clear side plate). */
  flangeR: 48,
  /** Outer radius of the winding on a full roll. */
  windMaxR: 44,
  /** Core the filament is wound on; the winding never goes below it. */
  hubR: 15.5,
  /** Bore through the core. */
  holeR: 6.8,
} as const;

/** Rack sizes and spacing for the two densities (px). h/w: the standing spool; cell: one slot on the shelf;
 *  head: room above the spool for chips and sealed spares; rail: the wire rails; lip: the front lip that
 *  carries the paper labels; pad: from the frame post to the first slot; maxCols: spools per shelf. */
export const RACK_DENSITY = {
  comfortable: { h: 120, w: 60, cell: 68, head: 34, rail: 9, lip: 60, pad: 24, maxCols: 12, title: 26 },
  compact: { h: 80, w: 40, cell: 43, head: 30, rail: 7, lip: 40, pad: 18, maxCols: 18, title: 22 },
} as const;
export type ShelfDensity = keyof typeof RACK_DENSITY;

/**
 * Outer radius of the winding for a fill fraction. The fraction is of filament volume, so the
 * annulus area follows it: r = sqrt(r_hub² + f · (r_out² − r_hub²)). null (roll size unknown)
 * draws a full roll; anything else is clamped to 0..1 (junk counts as empty).
 */
export function fillRadius(fraction: number | null, rHub: number = SPOOL.hubR, rOut: number = SPOOL.windMaxR): number {
  if (fraction === null) return rOut;
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return Math.sqrt(rHub * rHub + f * (rOut * rOut - rHub * rHub));
}

/** Spools per shelf for a rack this wide: as many as fit, never more than the density's cap, and no more
 *  than the biggest group needs (at least one). */
export function rackColumns(width: number, density: ShelfDensity, biggestGroup = Infinity): number {
  const d = RACK_DENSITY[density];
  const fit = width > 0 ? Math.floor((width - 2 * d.pad) / d.cell) : 1;
  return Math.max(1, Math.min(d.maxCols, fit, Math.max(1, Math.floor(biggestGroup))));
}

/** Total rack width for a number of slots per shelf. */
export function rackWidth(cols: number, density: ShelfDensity): number {
  const d = RACK_DENSITY[density];
  return Math.max(1, Math.floor(cols)) * d.cell + 2 * d.pad;
}

/** The standing (side-view) spool is drawn in a 50 × 100 box, so every density just scales it. */
export const SIDE = {
  w: 50,
  h: 100,
  /** Thickness of one flange. */
  flangeT: 3.6,
  /** Half the flange height (the flange stands a little taller than a full winding). */
  flangeHalf: 50,
  /** Half the band height on a full roll; same ratio to the flange as the face-on drawing. */
  windHalf: (50 * SPOOL.windMaxR) / SPOOL.flangeR,
  /** Half the hub height: what shows when the roll is empty. */
  hubHalf: (50 * SPOOL.hubR) / SPOOL.flangeR,
} as const;

/** Fill fraction the drawing uses: sealed is full, a ghost is empty, otherwise the model's (null = unknown). */
export function drawnFraction(tile: FilamentTileModel): number | null {
  return tile.front.kind === "sealed" ? 1 : tile.front.kind === "ghost" ? 0 : tile.front.fillFraction;
}

/**
 * The filament band of the standing spool: it is centered on the hub, and its height follows the
 * same volume rule as the face-on winding (a fraction of the filament, so half the roll stands more
 * than half way up). Empty = just the hub's height; unknown size (null) = a full band.
 */
export function sideBand(fraction: number | null): { top: number; height: number } {
  const half = (fillRadius(fraction) / SPOOL.flangeR) * SIDE.flangeHalf;
  return { top: SIDE.flangeHalf - half, height: 2 * half };
}

/** Splits tiles into boards of `cols` each. */
export function chunkRows<T>(items: readonly T[], cols: number): T[][] {
  const n = Math.max(1, Math.floor(cols));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

// ---- color helpers -------------------------------------------------------------------------

function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(splitHexAlpha(hex).rgb.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}

/** Mixes `hex` toward white (t > 0) or black (t < 0) by |t|. Alpha is dropped. */
export function shade(hex: string, t: number): string {
  const c = rgbOf(hex);
  const target = t >= 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(t));
  return toHex([c[0] + (target - c[0]) * k, c[1] + (target - c[1]) * k, c[2] + (target - c[2]) * k]);
}

/** WCAG relative luminance of a hex color (alpha ignored). */
export function relativeLuminance(hex: string): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio of two hex colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * A contrasting hairline for filament that would vanish against the clear flange: very light
 * filament gets a dark edge, very dark filament a light one, everything else none.
 */
export function edgeTone(hex: string): "dark" | "light" | null {
  const l = relativeLuminance(hex);
  if (l >= 0.62) return "dark";
  if (l <= 0.035) return "light";
  return null;
}

// ---- the drawing plan for one tile ---------------------------------------------------------

export interface SpoolDrawing {
  kind: "open" | "sealed" | "ghost";
  /** Winding outer radius in drawing units (hubR when empty). */
  rFill: number;
  /** Roll size unknown: full ring with a dotted outer edge, no fill claim. */
  dottedEdge: boolean;
  /** Winding colors, all opaque hex; `alpha` applies on top (translucent filament). */
  base: string;
  deep: string;
  lift: string;
  rim: string;
  alpha: number;
  translucent: boolean;
  /** Winding grooves: dark lines on light filament, light lines on dark filament. */
  groove: "dark" | "light";
  edge: "dark" | "light" | null;
  /** Amber ring (Low and Short). */
  lowRing: boolean;
  /** "?" badge: never weighed or counted. */
  unverified: boolean;
}

export function spoolDrawing(tile: FilamentTileModel): SpoolDrawing {
  const { rgb, alpha } = splitHexAlpha(tile.hex);
  const kind = tile.front.kind;
  const translucent = tile.translucent || alpha < 1;
  const fraction = drawnFraction(tile);
  const lum = relativeLuminance(rgb);
  return {
    kind,
    rFill: fillRadius(fraction),
    dottedEdge: kind === "open" && tile.front.fillFraction === null,
    base: rgb,
    deep: shade(rgb, -0.28),
    lift: shade(rgb, lum > 0.6 ? 0.35 : 0.16),
    rim: shade(rgb, -0.4),
    // Wound translucent filament reads denser than a single strand: lift the alpha a little.
    alpha: translucent ? Math.min(1, 0.3 + 0.62 * alpha) : 1,
    translucent,
    groove: lum < 0.06 ? "light" : "dark",
    edge: edgeTone(rgb),
    lowRing: tile.artState === "low",
    unverified: tile.unverified,
  };
}

/** Third line of the paper label. */
export function labelAmountText(tile: FilamentTileModel): string {
  if (tile.status === "untracked") return "Not tracked";
  if (tile.status === "out" || tile.front.kind === "ghost") return "Out of stock";
  return Math.round(Math.max(0, tile.onHandGrams)).toLocaleString("en-US") + " g";
}

/** Hover text (and the compact density's only label). */
export function tileTooltip(tile: FilamentTileModel): string {
  const lines = [tile.name, tile.labelBrandLine, labelAmountText(tile)];
  if (tile.statusText) lines.push(tile.statusText);
  if (tile.status !== "untracked") lines.push(tile.trustText);
  if (tile.productsText) lines.push(tile.productsText);
  return lines.filter(Boolean).join("\n");
}
