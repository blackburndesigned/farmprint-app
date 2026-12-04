import {
  attachPriceModes,
  costCoverage,
  costWithEstimate,
  effectivePriceCents,
  estimateCost,
  formatAmount,
  parseAmount,
  overwriteMessage,
  planModeSwitch,
  priceModeOf,
  sumCostCents,
  type CostedPart,
} from "../../src/partCost";
import { buildEditorJson } from "../../src/productEditorSource";
import { check, done } from "./check";

// Typed amounts: blank = not set, junk = invalid.
check(parseAmount("") === 0 && parseAmount("  ") === 0, "blank is not set");
check(parseAmount("1.25") === 1.25 && parseAmount("$3") === 3 && parseAmount("1,200.5") === 1200.5, "amounts parse");
check(parseAmount("abc") === null && parseAmount("-1") === null && parseAmount(".") === null && parseAmount("1.2.3") === null, "junk is invalid");
check(parseAmount("0.07345") === 0.0735 || parseAmount("0.07345") === 0.0734, "extra decimals are rounded to 4");
check(formatAmount(0) === "" && formatAmount(null) === "" && formatAmount(undefined) === "", "not set shows blank");
check(formatAmount(1.5) === "1.50" && formatAmount(12.34) === "12.34" && formatAmount(0.0734) === "0.0734" && formatAmount(0.073) === "0.073", "amounts show 2 to 4 decimals");

// Filament estimate: grams x cost per kg / 1000.
check(estimateCost(100, 20) === 2, "100 g at 20/kg is 2.00");
check(estimateCost(37, 19.99) === 0.7396, "estimate keeps sub-cent precision");
check(estimateCost(0, 20) === null && estimateCost(50, 0) === null && estimateCost(null, 20) === null && estimateCost(50, undefined) === null, "no estimate without grams and a filament cost");
check(costWithEstimate(0, 100, 20) === 2, "blank cost takes the estimate");
check(costWithEstimate(5, 100, 20) === 5, "a typed cost is never overwritten");
check(costWithEstimate(0, 100, 0) === 0, "no filament cost leaves the cost blank");

// Sum: Prints parts only, rounded to cents.
const parts: CostedPart[] = [
  { prints: true, unitCost: 1.1 },
  { prints: true, unitCost: 2.205 },
  { prints: false, unitCost: 40 }, // color only / picture only
  { prints: true },
  { prints: true, unitCost: -3 },
];
check(sumCostCents(parts) === 331, "sum of Prints part costs, rounded to cents");
check(sumCostCents([{ prints: false, unitCost: 9 }]) === 0, "color-only and picture-only parts stay out of the total");
check(sumCostCents([{ prints: true, unitCost: 0.1 }, { prints: true, unitCost: 0.2 }]) === 30, "float noise rounds away");
check(sumCostCents([]) === 0, "no parts sums to 0");
const cov = costCoverage(parts);
check(cov.prints === 4 && cov.costed === 2, "coverage counts Prints parts and the ones with a cost");
check(effectivePriceCents("sum", 9999, parts) === 331 && effectivePriceCents("fixed", 9999, parts) === 9999, "price follows the mode");

// Switching modes.
let sw = planModeSwitch("fixed", "sum", 1200, parts);
check(sw.action === "confirm" && sw.action === "confirm" && sw.replacedCents === 1200 && sw.sumCents === 331, "Fixed to Sum asks before replacing a typed price");
sw = planModeSwitch("fixed", "sum", 0, parts);
check(sw.action === "apply", "Fixed to Sum with no typed price does not ask");
sw = planModeSwitch("fixed", "sum", 331, parts);
check(sw.action === "apply", "Fixed to Sum does not ask when the price already matches");
sw = planModeSwitch("sum", "fixed", 0, parts);
check(sw.action === "apply" && sw.typedCents === 331, "Sum to Fixed keeps the last computed price as the starting price");
sw = planModeSwitch("sum", "sum", 5, parts);
check(sw.action === "apply" && sw.typedCents === 5, "same mode changes nothing");

check(overwriteMessage(2400, 331).includes("$3.31") && overwriteMessage(2400, 331).includes("$24.00"), "confirm names both prices");
check(overwriteMessage(2400, 0).includes("No Prints part has a cost yet"), "confirm says when no part has a cost yet");

// Mode from the snapshot.
check(priceModeOf({ price_mode: "sum" }) === "sum" && priceModeOf({ price_mode: null }) === "fixed" && priceModeOf({}) === "fixed" && priceModeOf(undefined) === "fixed", "no mode means Fixed");
const snap = attachPriceModes({ products: [{ id: "a" }, { id: "b" }], price_modes: { a: "sum" }, orders: [] });
check((snap.products as Array<{ price_mode: string }>)[0].price_mode === "sum" && (snap.products as Array<{ price_mode: string }>)[1].price_mode === "fixed", "products get their mode");
const old = attachPriceModes({ products: [{ id: "a" }] });
check((old.products as Array<{ price_mode: string }>)[0].price_mode === "fixed", "an older reply without price_modes reads as Fixed");
check(attachPriceModes(null) === null && attachPriceModes("x") === "x", "non-snapshots pass through");

// editor.json keeps weight, cost and mode; blank is saved as null.
const baseParts = [
  { id: "p1", partName: "Body", sourceFileName: "", role: "Prints", showInPicture: true, defaultColorName: "A", defaultColorHex: "#fff", grams: 12.5, unitCost: 0.75, printMinutes: 10, printerType: "" },
  { id: "p2", partName: "Lid", sourceFileName: "", role: "Prints", showInPicture: true, defaultColorName: "A", defaultColorHex: "#fff", grams: 0, printMinutes: 0, printerType: "" },
];
const json = JSON.parse(
  buildEditorJson({
    id: "x", name: "N", sku: "S", category: "", basePriceUsd: 3, shippingBox: "Small", lightingPreset: "Standard", cameraPreset: "Iso",
    parts: baseParts as never, inscription: {} as never, priceMode: "sum",
  })
);
check(json.priceMode === "sum", "editor.json keeps the pricing mode");
check(json.parts[0].grams === 12.5 && json.parts[0].unitCost === 0.75, "editor.json keeps weight and cost");
check(json.parts[1].grams === null && json.parts[1].unitCost === null, "blank weight and cost are saved as not set");

done();
