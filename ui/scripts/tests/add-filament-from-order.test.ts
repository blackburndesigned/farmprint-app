// Inline "Add Filament" form on the New Order / Edit Order picker: blank cost and
// spool weight, a name is required, and a saved swatch is assigned to the selected parts.
import {
  LIBRARY_SWATCH_DEFAULTS,
  ORDER_SWATCH_DEFAULTS,
  addedFilament,
  assignFilamentToLine,
  filamentFormSuggestions,
  isFilamentNameValid,
  pickerTargetPartIds,
  swatchInvokeArgs,
} from "../../src/filamentSwatchForm";
import type { FilamentSwatch } from "../../src/types";
import { check, done } from "./check";

const swatch = (id: string, name: string, extra: Partial<FilamentSwatch> = {}): FilamentSwatch => ({
  id,
  name,
  brand: "",
  material: "PLA",
  hex: "#112233",
  cost_per_kg: 0,
  grams_remaining: 0,
  ...extra,
});

check(ORDER_SWATCH_DEFAULTS.costPerKg === "" && ORDER_SWATCH_DEFAULTS.gramsRemaining === "", "order form starts with blank cost and spool grams");
check(ORDER_SWATCH_DEFAULTS.name === "" && ORDER_SWATCH_DEFAULTS.brand === "" && ORDER_SWATCH_DEFAULTS.vendor === "" && ORDER_SWATCH_DEFAULTS.material === "", "order form only pre-fills the color");
check(LIBRARY_SWATCH_DEFAULTS.costPerKg === "" && LIBRARY_SWATCH_DEFAULTS.gramsRemaining === "", "library form starts with blank cost and grams too (blank means unknown)");

const blankOrder = swatchInvokeArgs(ORDER_SWATCH_DEFAULTS, "order");
check(blankOrder.cost_per_kg === 0 && blankOrder.grams_remaining === 0, "blank order fields are sent as 0, not the library prefills");
check(blankOrder.name === "" && blankOrder.hex === ORDER_SWATCH_DEFAULTS.hex, "blank order payload keeps an empty name and the default hex");

const typed = swatchInvokeArgs(
  { ...ORDER_SWATCH_DEFAULTS, name: "  Ocean  ", brand: "House", vendor: "Direct", material: " PETG ", costPerKg: "18.5", gramsRemaining: "750", hex: "#00AAFF" },
  "order"
);
check(typed.name === "Ocean" && typed.material === "PETG" && typed.brand === "House" && typed.vendor === "Direct", "order payload trims name and material");
check(typed.cost_per_kg === 18.5 && typed.grams_remaining === 750 && typed.hex === "#00AAFF", "typed cost, grams and hex are kept");

check(swatchInvokeArgs({ ...ORDER_SWATCH_DEFAULTS, costPerKg: "0", gramsRemaining: "0" }, "order").cost_per_kg === 0, "typed zero cost stays zero on the order form");
check(swatchInvokeArgs({ ...ORDER_SWATCH_DEFAULTS, costPerKg: "abc", gramsRemaining: "nope" }, "order").grams_remaining === 0, "invalid order numbers become 0");

const libBlank = swatchInvokeArgs({ ...LIBRARY_SWATCH_DEFAULTS, costPerKg: "", gramsRemaining: "" }, "library");
check(libBlank.cost_per_kg === 0 && libBlank.grams_remaining === 0, "blank library fields are sent as 0 (unknown), never 22.99 per kg or 1000 g");
const libTyped = swatchInvokeArgs({ ...LIBRARY_SWATCH_DEFAULTS, costPerKg: "19.5", gramsRemaining: "640" }, "library");
check(libTyped.cost_per_kg === 19.5 && libTyped.grams_remaining === 640, "typed library cost and grams are kept");
check(swatchInvokeArgs({ ...LIBRARY_SWATCH_DEFAULTS, costPerKg: "-3", gramsRemaining: "-10" }, "library").grams_remaining === 0, "negative numbers are not stock");

check(!isFilamentNameValid("") && !isFilamentNameValid("   ") && !isFilamentNameValid("\n\t"), "name is required (blank or whitespace is not enough)");
check(isFilamentNameValid("Ocean") && isFilamentNameValid("  Ocean  "), "a non-blank name is enough to save");

const previous = [swatch("color-1", "Red"), swatch("color-2", "Blue")];
const next = [...previous, swatch("color-9", "Ocean", { hex: "#0044AA" })];
check(addedFilament(previous, next, "Ocean")?.id === "color-9", "finds the newly added swatch by name");
check(addedFilament(previous, next, "  Ocean  ")?.hex === "#0044AA", "matches the new name after trim");
check(addedFilament(previous, [...previous, swatch("color-8", "Other"), swatch("color-9", "Ocean")], "Ocean")?.id === "color-9", "when several are new, the matching name wins");
check(addedFilament(previous, [...previous, swatch("color-8", "Other")], "Missing")?.id === "color-8", "falls back to the first new swatch if the name is not found");
check(addedFilament(previous, previous, "Ocean") === undefined, "no new swatch if the library did not change");

check(JSON.stringify(pickerTargetPartIds("lid", new Set(["base", "lid"]), false)) === JSON.stringify(["lid"]), "single-part picker uses the open part");
check(JSON.stringify(pickerTargetPartIds(null, new Set(["base", "lid"]), true).sort()) === JSON.stringify(["base", "lid"]), "multi-select picker uses every selected part");
check(JSON.stringify(pickerTargetPartIds(null, new Set(["base", "lid"]), false).sort()) === JSON.stringify(["base", "lid"]), "no open part and several selected: all selected parts");
check(JSON.stringify(pickerTargetPartIds(null, new Set(), false)) === JSON.stringify([]), "nothing selected and no open part: no assignment");

const line = {
  partFilaments: { base: "color-1", lid: "color-2", hook: "color-2" },
  previewHex: { base: "#FF0000", lid: "#0000FF", hook: "#0000FF" },
};
const assigned = assignFilamentToLine(line, { id: "color-9", hex: "#0044AA" }, pickerTargetPartIds(null, new Set(["base", "lid"]), true));
check(assigned.partFilaments.base === "color-9" && assigned.partFilaments.lid === "color-9", "new filament is assigned to every selected part");
check(assigned.previewHex.base === "#0044AA" && assigned.previewHex.lid === "#0044AA", "selected parts take the new color");
check(assigned.partFilaments.hook === "color-2" && assigned.previewHex.hook === "#0000FF", "parts that were not selected keep their filament");
check(line.partFilaments.base === "color-1", "assignment does not mutate the original line");

const one = assignFilamentToLine(line, { id: "color-9", hex: "#0044AA" }, pickerTargetPartIds("hook", new Set(["hook"]), false));
check(one.partFilaments.hook === "color-9" && one.partFilaments.base === "color-1" && one.partFilaments.lid === "color-2", "single-part assignment leaves the other parts alone");

const suggestions = filamentFormSuggestions([
  swatch("a", "Red", { brand: "House", vendor: "Direct" }),
  swatch("b", "Blue", { brand: "  House ", vendor: "  Direct " }),
  swatch("c", "Green", { brand: "Studio", vendor: "" }),
]);
check(JSON.stringify(suggestions.brandSuggestions) === JSON.stringify(["House", "Studio"]), "brand suggestions are unique, trimmed, and sorted");
check(JSON.stringify(suggestions.vendorSuggestions) === JSON.stringify(["Direct"]), "vendor suggestions skip blanks");

done();
