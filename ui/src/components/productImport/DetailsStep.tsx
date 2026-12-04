import React from "react";
import { Field, FormSection, chipButton, fieldStyle } from "./importFormUi";
import { AmountInput } from "./PartCostFields";
import type { PriceMode } from "../../partCost";

/** Step 1 (Details): name, price (one price, or the sum of the part costs) and categories. */
export const DetailsStep: React.FC<{
  productName: string;
  setProductName: React.Dispatch<React.SetStateAction<string>>;
  priceMode: PriceMode;
  /** Asks first when switching to Sum would replace a price that was typed. */
  onPriceModeChange: (mode: PriceMode) => void;
  /** Sum of the Prints parts' costs, in cents. */
  sumCents: number;
  coverage: { prints: number; costed: number };
  basePriceUsd: number;
  setBasePriceUsd: (usd: number) => void;
  categories: string[];
  setCategories: React.Dispatch<React.SetStateAction<string[]>>;
  categoryDraft: string;
  setCategoryDraft: React.Dispatch<React.SetStateAction<string>>;
}> = ({ productName, setProductName, priceMode, onPriceModeChange, sumCents, coverage, basePriceUsd, setBasePriceUsd, categories, setCategories, categoryDraft, setCategoryDraft }) => (
  <div style={{ padding: "8px 12px 16px" }}>
    <FormSection title="Product">
      <Field label="Name">
        <input value={productName} onChange={(event) => setProductName(event.target.value)} style={fieldStyle} />
      </Field>
      <Field label="Pricing">
        <div role="radiogroup" aria-label="Pricing" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" role="radio" aria-checked={priceMode === "fixed"} onClick={() => onPriceModeChange("fixed")} style={chipButton(priceMode === "fixed")}>
            One price
          </button>
          <button type="button" role="radio" aria-checked={priceMode === "sum"} onClick={() => onPriceModeChange("sum")} style={chipButton(priceMode === "sum")}>
            Sum of part costs
          </button>
        </div>
      </Field>
      <Field label="Price">
        {priceMode === "sum" ? (
          <div style={{ ...fieldStyle, textAlign: "right", fontWeight: 650, background: "color-mix(in srgb, canvastext 4%, canvas)" }} aria-live="polite" data-testid="sum-price">
            ${(sumCents / 100).toFixed(2)}
          </div>
        ) : (
          <AmountInput value={basePriceUsd} decimals={2} ariaLabel="Price in dollars" placeholder="0.00" onChange={setBasePriceUsd} style={fieldStyle} />
        )}
      </Field>
      <div style={{ fontSize: 11, opacity: 0.6, margin: "-2px 4px 0" }} data-testid="pricing-note">
        {priceMode === "sum"
          ? coverage.prints === 0
            ? "No Prints parts yet. Add parts and give each a cost on the Parts step."
            : coverage.costed === 0
              ? "No part has a cost yet, so the price is $0.00. Enter costs on the Parts step."
              : `Adds up the cost of ${coverage.costed} of ${coverage.prints} printed ${coverage.prints === 1 ? "part" : "parts"}${coverage.costed < coverage.prints ? ". Parts without a cost add nothing" : ""}. Color-only and picture-only parts are left out.`
          : "One price for the whole product, whatever the parts cost."}
      </div>
    </FormSection>
    <FormSection title="Categories">
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {categories.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setCategories((prev) => prev.filter((entry) => entry !== item))}
            style={chipButton(true)}
          >
            {item} ×
          </button>
        ))}
      </div>
      <input
        value={categoryDraft}
        placeholder="Add a category"
        onChange={(event) => setCategoryDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          const next = categoryDraft.trim();
          if (!next) return;
          setCategories((prev) => (prev.includes(next) ? prev : [...prev, next]));
          setCategoryDraft("");
        }}
        style={fieldStyle}
      />
    </FormSection>
  </div>
);
