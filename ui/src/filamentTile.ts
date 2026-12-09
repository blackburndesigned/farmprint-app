/**
 * FilamentTileModel: everything the shelf (and the list view) needs to draw one tile.
 * One tile = one filament color (`filaments` row: brand + line + color name).
 *
 * Plan: docs/plans/filament-inventory.md, sections 6, 7, 9 and 10 (notes folder).
 * The Mac app owner computes every number and state in TypeScript from the snapshot (the color,
 * its spools) and the `inventory_forecast` command. The spool and shelf art takes only this model,
 * never the raw snapshot, so the art can be built and reviewed on the samples below.
 *
 * Units and conventions:
 * - Grams are filament grams (net, without the empty spool), as numbers. They may carry decimals
 *   from the ledger; display rounds to whole grams. Never negative (a shortfall shows as 0 on hand).
 * - "On hand" = the color's open and sealed spools' `remaining_grams` summed. Finished spools are
 *   not counted. This is the same total as the cached `filaments.grams_remaining`.
 * - A fraction is 0..1 (not a percent): remaining ÷ size of that roll.
 * - The confidence margin (grams) is how far the real stock may be below the ledger figure:
 *   max(margin_min_grams, margin_pct × grams deducted since the color was last weighed or counted).
 *   Defaults 10 g and 10%. The shelf shows the plain on-hand figure; warnings use on hand − margin.
 * - Money is not part of the tile.
 */

/** Stored spool state (`filament_spools.state`). */
export type SpoolState = "sealed" | "open" | "finished";

/**
 * Stock status of a color (plan section 6), most severe first:
 * - "out": nothing on hand.
 * - "short": the queue needs more than on hand − margin ("Short by about 140 g").
 * - "low": on hand − needed < threshold, or on hand < threshold.
 * - "ok": none of the above.
 * - "untracked": the color has no spools and no count; it never warns and shows no status.
 */
export type FilamentStockStatus = "out" | "short" | "low" | "ok" | "untracked";

/**
 * What the front spool drawing looks like:
 * - "open": an open spool, winding filled to `fillFraction` (unknown size: full ring, dotted edge).
 * - "sealed": no open spool, but a sealed one on the shelf: a full spool with the wrap sheen.
 * - "ghost": no spool at all: an outline with "Out of stock".
 */
export type TileSpoolKind = "open" | "sealed" | "ghost";

/**
 * Visual state passed to the `Spool` art (`state` prop, plan section 10). "low" covers Low and
 * Short (amber ring); the chip text says which. "unverified" only shows when the status is ok;
 * otherwise the "?" badge (`unverified`) is drawn beside the status chip.
 */
export type SpoolArtState = "ok" | "low" | "empty" | "unverified";

/** The spool drawn face-on in front of the tile. */
export interface TileFrontSpool {
  /** `filament_spools.id` of the drawn spool, or null for a ghost (no spool). */
  spoolId: string | null;
  kind: TileSpoolKind;
  /**
   * Fill of the drawn spool, 0..1: its `remaining_grams` ÷ its `initial_grams`.
   * null = the roll's size is unknown (opening balance, or never entered): draw a full ring with a
   * dotted outer edge and claim no fill. A sealed spool is 1. A ghost is null.
   */
  fillFraction: number | null;
  /** The drawn spool's own remaining grams. null when unknown or ghost. Whole-gram display. */
  remainingGrams: number | null;
  /** The drawn spool's size when new (`initial_grams`). null = unknown. */
  sizeGrams: number | null;
}

export interface FilamentTileModel {
  /** `filaments.id`. */
  filamentId: string;
  /** Color name as typed (`filaments.name`), e.g. "Sunset Orange". Paper label, two lines max. */
  name: string;
  /** Brand as typed (`filaments.brand`); "" when blank. */
  brand: string;
  /** Material line as typed (`filaments.material`), e.g. "PLA Matte"; "" when blank. */
  material: string;
  /**
   * Small line above the color name on the paper label: brand · line joined with " · ",
   * blanks left out ("" when both are blank).
   */
  labelBrandLine: string;
  /** Filament color (`filaments.hex`): "#RRGGBB", or "#RRGGBBAA" for translucent filament. */
  hex: string;
  /** True when `hex` has an alpha below FF: draw the checker backdrop behind the winding. */
  translucent: boolean;

  front: TileFrontSpool;
  /**
   * Sealed spares behind the front spool (sealed spools other than the front one), oldest first.
   * The art draws up to two silhouettes and "+N" for the rest.
   */
  sealedSpares: number;
  /** Open spools other than the front one (rare: two open rolls of one color). */
  otherOpen: number;

  /**
   * On hand for the color, grams: open + sealed spools. Shown on the label ("520 g").
   * 0 when out of stock or untracked.
   */
  onHandGrams: number;
  /** Confidence margin, grams (≥ 0). null = not computed (untracked). */
  marginGrams: number | null;
  /** Grams needed by the queue (Queued, Staged, Printing units of this color), ≥ 0. */
  neededGrams: number;
  /** Effective low-stock level, grams: the color's own, else the shop default. null = not set. */
  thresholdGrams: number | null;
  /** Grams the queue is short by: max(0, needed − (on hand − margin)). 0 unless "short". */
  shortByGrams: number;

  status: FilamentStockStatus;
  /** The drawn spool has never been weighed or hand-counted (`verified_at` null): "?" badge. */
  unverified: boolean;
  /** Some printer slot holds this color: small printer glyph chip. */
  loaded: boolean;
  /** Visual state for the `Spool` art, derived from `status` and `unverified`. */
  artState: SpoolArtState;

  /** Ready-made chip text: "Low", "Short 140 g", "Out", or null for ok / untracked. */
  statusText: string | null;
  /** Trust line: "Weighed 3 days ago", "Counted by hand", or "Not weighed yet". */
  trustText: string;
  /**
   * Plain-units line, e.g. "about 6 more Desk Trays · about 11 more Headphone Stands", or null
   * when no product weight is known. Shown in the hover popover, the list and the inspector.
   */
  productsText: string | null;
  /**
   * Accessible name of the tile button, e.g.
   * "Sunset Orange, Example Brand PLA Matte, 520 grams, about 6 Desk Trays, low stock".
   */
  accessibleName: string;
}

/** Shared defaults for the samples, so each sample only lists what differs. */
const base: FilamentTileModel = {
  filamentId: "sample-filament",
  name: "Sunset Orange",
  brand: "Example Brand",
  material: "PLA Matte",
  labelBrandLine: "Example Brand · PLA Matte",
  hex: "#E8663A",
  translucent: false,
  front: { spoolId: "sample-spool-1", kind: "open", fillFraction: 0.52, remainingGrams: 520, sizeGrams: 1000 },
  sealedSpares: 1,
  otherOpen: 0,
  onHandGrams: 1520,
  marginGrams: 10,
  neededGrams: 0,
  thresholdGrams: 200,
  shortByGrams: 0,
  status: "ok",
  unverified: false,
  loaded: false,
  artState: "ok",
  statusText: null,
  trustText: "Weighed 3 days ago",
  productsText: "about 6 more Desk Trays",
  accessibleName: "Sunset Orange, Example Brand PLA Matte, 1520 grams, about 6 Desk Trays",
};

/**
 * Sample tiles for the spool art and its review gallery. The names, brand and numbers are made
 * up for drawing only; they are not shop data.
 */
export const SAMPLE_FILAMENT_TILES: Record<
  "ok" | "low" | "short" | "out" | "sealedOnly" | "unverified" | "unknownSize" | "translucent" | "untracked",
  FilamentTileModel
> = {
  ok: { ...base, loaded: true },
  low: {
    ...base,
    filamentId: "sample-filament-low",
    front: { spoolId: "sample-spool-2", kind: "open", fillFraction: 0.12, remainingGrams: 120, sizeGrams: 1000 },
    sealedSpares: 0,
    onHandGrams: 120,
    marginGrams: 14,
    status: "low",
    artState: "low",
    statusText: "Low",
    productsText: null,
    accessibleName: "Sunset Orange, Example Brand PLA Matte, 120 grams, low stock",
  },
  short: {
    ...base,
    filamentId: "sample-filament-short",
    front: { spoolId: "sample-spool-3", kind: "open", fillFraction: 0.16, remainingGrams: 160, sizeGrams: 1000 },
    sealedSpares: 0,
    onHandGrams: 160,
    marginGrams: 10,
    neededGrams: 300,
    shortByGrams: 150,
    status: "short",
    artState: "low",
    statusText: "Short 150 g",
    productsText: null,
    accessibleName: "Sunset Orange, Example Brand PLA Matte, 160 grams, short by about 150 grams",
  },
  out: {
    ...base,
    filamentId: "sample-filament-out",
    front: { spoolId: null, kind: "ghost", fillFraction: null, remainingGrams: null, sizeGrams: null },
    sealedSpares: 0,
    onHandGrams: 0,
    marginGrams: 0,
    status: "out",
    artState: "empty",
    statusText: "Out",
    trustText: "Not weighed yet",
    productsText: null,
    accessibleName: "Sunset Orange, Example Brand PLA Matte, out of stock",
  },
  sealedOnly: {
    ...base,
    filamentId: "sample-filament-sealed",
    front: { spoolId: "sample-spool-4", kind: "sealed", fillFraction: 1, remainingGrams: 1000, sizeGrams: 1000 },
    sealedSpares: 2,
    onHandGrams: 3000,
    trustText: "Not weighed yet",
    accessibleName: "Sunset Orange, Example Brand PLA Matte, 3000 grams, 2 sealed spares",
  },
  unverified: {
    ...base,
    filamentId: "sample-filament-unverified",
    front: { spoolId: "sample-spool-5", kind: "open", fillFraction: null, remainingGrams: 640, sizeGrams: null },
    sealedSpares: 0,
    onHandGrams: 640,
    unverified: true,
    artState: "unverified",
    trustText: "Not weighed yet",
    productsText: null,
    accessibleName: "Sunset Orange, Example Brand PLA Matte, 640 grams, not weighed yet",
  },
  unknownSize: {
    ...base,
    filamentId: "sample-filament-unknown-size",
    front: { spoolId: "sample-spool-6", kind: "open", fillFraction: null, remainingGrams: 640, sizeGrams: null },
    sealedSpares: 0,
    onHandGrams: 640,
    unverified: true,
    artState: "unverified",
    trustText: "Counted by hand",
    productsText: null,
    accessibleName: "Sunset Orange, Example Brand PLA Matte, 640 grams",
  },
  translucent: {
    ...base,
    filamentId: "sample-filament-clear",
    name: "Clear",
    hex: "#DCE9F080",
    translucent: true,
    sealedSpares: 0,
    onHandGrams: 520,
    productsText: null,
    accessibleName: "Clear, Example Brand PLA Matte, 520 grams",
  },
  untracked: {
    ...base,
    filamentId: "sample-filament-untracked",
    name: "Slate Gray",
    hex: "#5B6470",
    front: { spoolId: null, kind: "ghost", fillFraction: null, remainingGrams: null, sizeGrams: null },
    sealedSpares: 0,
    onHandGrams: 0,
    marginGrams: null,
    thresholdGrams: null,
    status: "untracked",
    trustText: "Not weighed yet",
    productsText: null,
    accessibleName: "Slate Gray, Example Brand PLA Matte, not tracked",
  },
};

/** One tiny sample to render first: an open spool a bit over half full, with one sealed spare. */
export const SAMPLE_FILAMENT_TILE: FilamentTileModel = SAMPLE_FILAMENT_TILES.ok;
