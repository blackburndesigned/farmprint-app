import { useState } from "react";
import { suggestionValues } from "./filamentLabels";
import type { FilamentSwatch } from "./types";

/** Default color for a new swatch. Same starting color the library form has always used. */
export const DEFAULT_SWATCH_HEX = "#FF8D28";
/** Prefill used only by the Filament Library form. The order picker leaves these blank. */
export const LIBRARY_COST_DEFAULT = 22.99;
export const LIBRARY_GRAMS_DEFAULT = 1000;

export type FilamentSwatchFormValues = {
  name: string;
  brand: string;
  vendor: string;
  material: string;
  hex: string;
  costPerKg: string;
  gramsRemaining: string;
};

export type FilamentSwatchCostPolicy = "order" | "library";

const emptyFields = {
  name: "",
  brand: "",
  vendor: "",
  material: "",
  hex: DEFAULT_SWATCH_HEX,
};

/** Library footer: cost and spool weight start filled in. */
export const LIBRARY_SWATCH_DEFAULTS: FilamentSwatchFormValues = {
  ...emptyFields,
  costPerKg: String(LIBRARY_COST_DEFAULT),
  gramsRemaining: String(LIBRARY_GRAMS_DEFAULT),
};

/** New Order / Edit Order inline form: cost and spool weight start blank. */
export const ORDER_SWATCH_DEFAULTS: FilamentSwatchFormValues = {
  ...emptyFields,
  costPerKg: "",
  gramsRemaining: "",
};

export function isFilamentNameValid(name: string): boolean {
  return name.trim().length > 0;
}

function parseOr(raw: string, fallback: number): number {
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** Arguments for `add_filament_swatch`. Order policy stores blank cost/grams as 0 (never the library prefills). */
export function swatchInvokeArgs(
  values: FilamentSwatchFormValues,
  policy: FilamentSwatchCostPolicy
): {
  name: string;
  brand: string;
  vendor: string;
  material: string;
  hex: string;
  cost_per_kg: number;
  grams_remaining: number;
} {
  const costRaw = values.costPerKg.trim();
  const gramsRaw = values.gramsRemaining.trim();
  let cost_per_kg: number;
  let grams_remaining: number;
  if (policy === "order") {
    cost_per_kg = costRaw ? parseOr(costRaw, 0) : 0;
    grams_remaining = gramsRaw ? parseOr(gramsRaw, 0) : 0;
  } else {
    // Same as the library form: empty or 0 falls back to the prefilled defaults.
    cost_per_kg = parseFloat(values.costPerKg) || LIBRARY_COST_DEFAULT;
    grams_remaining = parseFloat(values.gramsRemaining) || LIBRARY_GRAMS_DEFAULT;
  }
  return {
    name: values.name.trim(),
    brand: values.brand,
    vendor: values.vendor,
    material: values.material.trim(),
    hex: values.hex.trim() || DEFAULT_SWATCH_HEX,
    cost_per_kg,
    grams_remaining,
  };
}

export function filamentFormSuggestions(
  filaments: Array<{ brand?: string | null; vendor?: string | null }>
): { brandSuggestions: string[]; vendorSuggestions: string[] } {
  return {
    brandSuggestions: suggestionValues(filaments.map((f) => f.brand)).sort((a, b) => a.localeCompare(b)),
    vendorSuggestions: suggestionValues(filaments.map((f) => f.vendor)).sort((a, b) => a.localeCompare(b)),
  };
}

/** The swatch just added: prefer a new id whose name matches, else the first new id. */
export function addedFilament(
  previous: Array<{ id: string }>,
  next: FilamentSwatch[],
  name: string
): FilamentSwatch | undefined {
  const before = new Set(previous.map((f) => f.id));
  const created = next.filter((f) => !before.has(f.id));
  const trimmed = name.trim();
  return created.find((f) => f.name === trimmed) ?? created[0];
}

/** Which parts the filament picker should color: the multi-selection, or the single open part. */
export function pickerTargetPartIds(
  pickerPartId: string | null,
  selectedPartIds: Iterable<string>,
  showPickerForSelection: boolean
): string[] {
  const selected = [...selectedPartIds];
  if (showPickerForSelection || (pickerPartId === null && selected.length > 1)) return selected;
  return pickerPartId ? [pickerPartId] : selected;
}

export function assignFilamentToLine<
  T extends { partFilaments: Record<string, string>; previewHex: Record<string, string> },
>(line: T, filament: { id: string; hex: string }, partIds: string[]): T {
  const partFilaments = { ...line.partFilaments };
  const previewHex = { ...line.previewHex };
  for (const id of partIds) {
    partFilaments[id] = filament.id;
    previewHex[id] = filament.hex;
  }
  return { ...line, partFilaments, previewHex };
}

export function useFilamentSwatchForm(initial: FilamentSwatchFormValues) {
  const [values, setValues] = useState<FilamentSwatchFormValues>(initial);
  const setField = <K extends keyof FilamentSwatchFormValues>(key: K, value: FilamentSwatchFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const reset = (next: FilamentSwatchFormValues = initial) => setValues(next);
  return { values, setValues, setField, reset, canSubmit: isFilamentNameValid(values.name) };
}
