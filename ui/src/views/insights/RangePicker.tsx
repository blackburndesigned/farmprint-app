/** The Insights date range choice: preset buttons, plus two dates for "Custom". */
import React from "react";
import { RANGE_PRESETS, type RangePreset } from "./insightsRange";

export interface RangeChoice {
  preset: RangePreset;
  from: string;
  to: string;
}

export const RangePicker: React.FC<{ value: RangeChoice; onChange: (next: RangeChoice) => void }> = ({ value, onChange }) => (
  <>
    {RANGE_PRESETS.map(([p, label]) => (
      <button
        key={p}
        type="button"
        className={`fp-btn fp-btn-sm ${value.preset === p ? "fp-btn-primary" : ""}`}
        onClick={() => onChange({ ...value, preset: p })}
      >
        {label}
      </button>
    ))}
    {value.preset === "custom" && (
      <>
        <input type="date" aria-label="From date" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} />
        <span className="fp-ins-sub">to</span>
        <input type="date" aria-label="To date" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} />
      </>
    )}
  </>
);
