import React, { useEffect, useState } from "react";
import { costWithEstimate, estimateCost, formatAmount, parseAmount } from "../../partCost";

/** A number box that lets you type "1." or clear it while you work, and reports the number
 *  (0 = blank = not set) as soon as the text is valid. Invalid text is marked, not saved. */
export const AmountInput: React.FC<{
  value: number | null | undefined;
  onChange: (n: number) => void;
  ariaLabel: string;
  placeholder?: string;
  style?: React.CSSProperties;
  /** Decimals kept: grams are kept to 2, costs to 4. */
  decimals?: number;
}> = ({ value, onChange, ariaLabel, placeholder = "—", style, decimals = 4 }) => {
  const [text, setText] = useState(() => formatAmount(value));
  const [invalid, setInvalid] = useState(false);
  // Follow outside changes (estimate button, undo, reopening) but not our own typing.
  useEffect(() => {
    const typed = parseAmount(text);
    if (typed === null || Math.abs(typed - (value ?? 0)) > 1e-9) setText(formatAmount(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      value={text}
      inputMode="decimal"
      aria-label={ariaLabel}
      aria-invalid={invalid}
      placeholder={placeholder}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        const n = parseAmount(raw);
        setInvalid(n === null);
        if (n !== null) {
          const f = 10 ** decimals;
          onChange(Math.round(n * f) / f);
        }
      }}
      onBlur={() => {
        setInvalid(false);
        setText(formatAmount(value));
      }}
      style={{ ...style, textAlign: "right", ...(invalid ? { borderColor: "#ff453a" } : null) }}
    />
  );
};

/** Material weight (g) and Cost ($) for one Prints part, plus "Use filament estimate" when
 *  the part's filament has a cost per kg. Blank = not set. A typed cost is never
 *  overwritten: the button only appears while the cost is blank. */
export const PartCostFields: React.FC<{
  partName: string;
  grams: number;
  unitCost: number;
  /** The part's filament cost per kg; 0 or missing = unknown. */
  costPerKg?: number;
  onChange: (next: { grams: number; unitCost: number }) => void;
  inputStyle: React.CSSProperties;
  labelStyle?: React.CSSProperties;
}> = ({ partName, grams, unitCost, costPerKg = 0, onChange, inputStyle, labelStyle }) => {
  const estimate = estimateCost(grams, costPerKg);
  const label: React.CSSProperties = { fontSize: 11, display: "flex", flexDirection: "column", gap: 2, minWidth: 0, ...labelStyle };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }} data-testid="part-cost-fields">
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <label style={label}>
          <span style={{ opacity: 0.65 }}>Material weight (g)</span>
          <AmountInput
            value={grams}
            decimals={2}
            ariaLabel={`Material weight in grams of ${partName}`}
            onChange={(g) => onChange({ grams: g, unitCost })}
            style={inputStyle}
          />
        </label>
        <label style={label}>
          <span style={{ opacity: 0.65 }}>Cost ($)</span>
          <AmountInput
            value={unitCost}
            ariaLabel={`Cost in dollars of ${partName}`}
            onChange={(c) => onChange({ grams, unitCost: c })}
            style={inputStyle}
          />
        </label>
      </div>
      {estimate !== null && unitCost <= 0 && (
        <button
          type="button"
          onClick={() => onChange({ grams, unitCost: costWithEstimate(unitCost, grams, costPerKg) })}
          style={{ alignSelf: "flex-start", border: "none", background: "none", color: "#0a84ff", font: "12px -apple-system, BlinkMacSystemFont, sans-serif", cursor: "pointer", padding: 0 }}
          title={`${grams} g × ${costPerKg}/kg ÷ 1000`}
        >
          Use filament estimate (${formatAmount(estimate)})
        </button>
      )}
      {estimate !== null && unitCost > 0 && (
        <div style={{ fontSize: 11, opacity: 0.5 }}>Filament estimate ${formatAmount(estimate)}</div>
      )}
    </div>
  );
};
