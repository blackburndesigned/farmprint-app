/**
 * Which parts of a product an order line includes. Plain rules with no UI, so the tests can
 * run them. Mirrors fp-core `line_parts.rs`:
 * - Only Prints parts (tracked, not color-only) can be ticked; color-only and picture-only
 *   parts keep following the product's picture.
 * - All Prints parts ticked = `null` (the stored NULL), the same as never touched.
 * - A line needs at least one part.
 * - Price: all parts = product price; some parts of a Sum product = the included parts'
 *   costs; some parts of a Fixed product = the typed line price, else the product price.
 */
import { useSyncExternalStore } from "react";
import type { CatalogPart, FilamentSwatch, OrderLine, PartUnit, Product } from "./types";
import { priceModeOf, sumCostCents } from "./partCost";

// The shop's products and filaments, kept current by `registerLineCatalog` (called from
// `registerCatalogProducts` on every snapshot), so order cards that aren't handed the
// catalog can still build a line's composite from its product.
let catalogProducts: readonly Product[] = [];
let catalogFilaments: readonly FilamentSwatch[] = [];
const catalogListeners = new Set<() => void>();
let catalogVersion = 0;

export function registerLineCatalog(products: readonly Product[], filaments: readonly FilamentSwatch[] = []) {
  catalogProducts = products || [];
  catalogFilaments = filaments || [];
  catalogVersion++;
  catalogListeners.forEach((l) => l());
}

/** The catalog product with this id, from the last registered snapshot. */
export function catalogProductById(productId: string | undefined): Product | undefined {
  return productId ? catalogProducts.find((p) => p.id === productId) : undefined;
}

const subscribeCatalog = (l: () => void) => {
  catalogListeners.add(l);
  return () => {
    catalogListeners.delete(l);
  };
};
const catalogSnapshot = () => catalogVersion;
const catalogView = {
  get filaments(): readonly FilamentSwatch[] {
    return catalogFilaments;
  },
  productById: catalogProductById,
};

/** Re-renders the caller when the registered catalog changes (stable object). */
export function useLineCatalog(): typeof catalogView {
  useSyncExternalStore(subscribeCatalog, catalogSnapshot);
  return catalogView;
}

export const NEEDS_ONE_PART = "An order line needs at least one part.";

const isPrints = (pt: Pick<CatalogPart, "is_tracked" | "is_color_only">) => pt.is_tracked && !pt.is_color_only;

/** The product's Prints parts in part order (the parts a line can include or leave out). */
export function printsParts(product: Product): CatalogPart[] {
  return [...product.parts].sort((a, b) => a.sort_order - b.sort_order).filter(isPrints);
}

/** True when the product has more than one Prints part, so the ticks are worth showing. */
export function canChooseParts(product: Product): boolean {
  return printsParts(product).length > 1;
}

/** The ids to save for a line: `null` when nothing is left out (all parts). */
export function includedPartIds(product: Product, excluded: readonly string[] | undefined): string[] | null {
  if (!excluded?.length) return null;
  const prints = printsParts(product);
  const kept = prints.filter((p) => !excluded.includes(p.id)).map((p) => p.id);
  if (!kept.length || kept.length === prints.length) return null;
  return kept;
}

/** Left-out Prints part ids for a loaded line (`included_part_ids` from the snapshot). */
export function excludedFromLine(product: Product, line: Pick<OrderLine, "included_part_ids">): string[] {
  const inc = line.included_part_ids;
  if (!inc?.length) return [];
  const prints = printsParts(product);
  if (!prints.some((p) => inc.includes(p.id))) return [];
  return prints.filter((p) => !inc.includes(p.id)).map((p) => p.id);
}

/** True when the line leaves out at least one Prints part. */
export function isPartial(product: Product, excluded: readonly string[] | undefined): boolean {
  return includedPartIds(product, excluded) !== null;
}

/**
 * Ticks or unticks a part. Unticking the last included part is refused (the list stays as
 * it is and `refused` says why). Non-Prints parts can't be toggled.
 */
export function toggleExcluded(
  product: Product,
  excluded: readonly string[] | undefined,
  partId: string
): { excluded: string[]; refused?: string } {
  const cur = [...(excluded ?? [])];
  const prints = printsParts(product);
  if (!prints.some((p) => p.id === partId)) return { excluded: cur };
  if (cur.includes(partId)) return { excluded: cur.filter((id) => id !== partId) };
  const left = prints.filter((p) => p.id !== partId && !cur.includes(p.id));
  if (!left.length) return { excluded: cur, refused: NEEDS_ONE_PART };
  return { excluded: [...cur, partId] };
}

/**
 * The product as this line shows it: left-out Prints parts removed, so the 3D preview and
 * the saved pictures draw only what the customer gets. Returns the same object when nothing
 * is left out (no reload of the 3D model).
 */
export function productForLine(product: Product, excluded: readonly string[] | undefined): Product {
  if (!isPartial(product, excluded)) return product;
  return { ...product, parts: product.parts.filter((p) => !excluded!.includes(p.id)) };
}

/** `productForLine` for a saved order line (its `included_part_ids`). */
export function productForOrderLine(product: Product, line: Pick<OrderLine, "included_part_ids">): Product {
  return productForLine(product, excludedFromLine(product, line));
}

/** Typed dollars ("12", "$12.50") to cents; null when blank; NaN when not an amount. */
export function priceTextCents(text: string | undefined): number | null {
  const t = (text ?? "").trim().replace(/^\$/, "");
  if (!t) return null;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
  return Math.round(parseFloat(t) * 100);
}

export type LinePriceSource = "product" | "parts" | "typed";

/** The price of one copy, as fp-core works it out (`line_price_cents`). */
export function linePriceCents(
  product: Product,
  excluded: readonly string[] | undefined,
  typedCents: number | null
): { cents: number; source: LinePriceSource } {
  const inc = includedPartIds(product, excluded);
  if (!inc) return { cents: product.price_cents, source: "product" };
  if (priceModeOf(product) === "sum") {
    const parts = printsParts(product).filter((p) => inc.includes(p.id));
    return { cents: sumCostCents(parts.map((p) => ({ prints: true, unitCost: p.unit_cost }))), source: "parts" };
  }
  if (typedCents !== null && Number.isFinite(typedCents) && typedCents >= 0) return { cents: typedCents, source: "typed" };
  return { cents: product.price_cents, source: "product" };
}

/** The typed price to send: only for a partial line of a Fixed product with a valid amount. */
export function typedPriceToSend(product: Product, excluded: readonly string[] | undefined, text: string | undefined): number | null {
  if (!isPartial(product, excluded) || priceModeOf(product) === "sum") return null;
  const c = priceTextCents(text);
  return c === null || Number.isNaN(c) ? null : c;
}

/** "$12.50" */
export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** One part's entry for the product composite thumbnail of an order line. */
export interface LineCompositePart {
  partId: string;
  partName: string;
  colorHex: string;
  /** False = not shown in this card's stage (ANDON draws it as a faint ghost). */
  visible: boolean;
  /** True = left out of the order line: never drawn, not even as a ghost. */
  omitted?: boolean;
}

/**
 * The parts list for an order line's composite thumbnail, for every product part:
 * - each part carries its product part id, so the composite matches it to its own layer;
 * - its color is the line's unit color (the order's choice), else the part's default filament;
 * - Prints parts the line leaves out are marked `omitted`, so they are not drawn;
 * - with `stageVisible`, parts outside the card's stage (ANDON) are `visible: false`.
 * Without the product (deleted from the catalog) it falls back to the line's units.
 */
export function lineCompositeParts(
  product: Product | undefined,
  line: Pick<OrderLine, "included_part_ids" | "units"> | undefined,
  opts: {
    filaments?: readonly FilamentSwatch[];
    /** Units shown in this card's stage; others are stage-hidden. Undefined = all shown. */
    stageVisible?: readonly Pick<PartUnit, "id">[];
    /** Units to use when the line has none (e.g. the order's units). */
    fallbackUnits?: readonly PartUnit[];
  } = {}
): LineCompositePart[] {
  const lineUnits = line?.units?.length ? line.units : opts.fallbackUnits ?? line?.units ?? [];
  const stage = opts.stageVisible;
  const inStage = (units: readonly PartUnit[]) => !stage || units.some((u) => stage.some((s) => s.id === u.id));
  const isFor = (u: PartUnit, pt: CatalogPart) => u.part_id === pt.id || (!u.part_id && u.part_name === pt.name);
  if (!product) {
    return lineUnits.map((u) => ({
      partId: u.part_id || "",
      partName: u.part_name,
      colorHex: u.filament_hex,
      visible: inStage([u]),
    }));
  }
  const leftOut = new Set(excludedFromLine(product, line ?? {}));
  return [...product.parts]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((pt) => {
      const units = lineUnits.filter((u) => isFor(u, pt));
      const unitHex = units.find((u) => u.filament_hex)?.filament_hex;
      const defaultHex = opts.filaments?.find((f) => f.id === pt.default_filament_id)?.hex;
      const omitted = leftOut.has(pt.id);
      return {
        partId: pt.id,
        partName: pt.name,
        colorHex: unitHex || defaultHex || "#1B1D21",
        visible: omitted ? false : units.length ? inStage(units) : !stage,
        ...(omitted ? { omitted: true } : {}),
      };
    });
}

/**
 * `lineCompositeParts` for a New Order / Edit Order draft line, which has no units yet: the
 * draft's unticked parts (`excludedPartIds`) are omitted, and each part's color comes from
 * `colorOf` (the draft's chosen filament). Same rules as a saved line's card.
 */
export function draftCompositeParts(
  product: Product,
  excluded: readonly string[] | undefined,
  colorOf: (part: CatalogPart) => string
): LineCompositePart[] {
  const included = includedPartIds(product, excluded);
  return lineCompositeParts(product, { included_part_ids: included, units: [] }).map((cp) => {
    const pt = product.parts.find((p) => p.id === cp.partId);
    return pt ? { ...cp, colorHex: colorOf(pt) } : cp;
  });
}
