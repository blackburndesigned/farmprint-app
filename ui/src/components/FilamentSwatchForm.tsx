import React from "react";
import { joinHexAlpha, splitHexAlpha, swatchBackground } from "../platform";
import type { FilamentSwatchFormValues } from "../filamentSwatchForm";

const barInput: React.CSSProperties = { padding: "6px 10px", borderRadius: 8 };
const stackInput: React.CSSProperties = {
  width: "100%",
  padding: "6px 8px",
  borderRadius: 6,
  border: "1px solid rgba(255,255,255,0.16)",
  background: "rgba(255,255,255,0.05)",
  color: "inherit",
  fontSize: 13,
  boxSizing: "border-box",
};

export const FilamentSwatchForm: React.FC<{
  values: FilamentSwatchFormValues;
  onChange: (next: FilamentSwatchFormValues) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  brandSuggestions: string[];
  vendorSuggestions: string[];
  idPrefix: string;
  submitLabel: string;
  /** "bar" matches the Filament Library footer; "stack" fits the order picker's narrow panel. */
  layout: "bar" | "stack";
  submitDisabled?: boolean;
  busy?: boolean;
}> = ({
  values,
  onChange,
  onSubmit,
  onCancel,
  brandSuggestions,
  vendorSuggestions,
  idPrefix,
  submitLabel,
  layout,
  submitDisabled,
  busy,
}) => {
  const set = <K extends keyof FilamentSwatchFormValues>(key: K, value: FilamentSwatchFormValues[K]) =>
    onChange({ ...values, [key]: value });
  const brandList = `${idPrefix}-brand-choices`;
  const vendorList = `${idPrefix}-vendor-choices`;
  const inputStyle = layout === "bar" ? barInput : stackInput;
  const { rgb, alpha } = splitHexAlpha(values.hex);

  const colorRow = (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <input
        type="color"
        aria-label="Filament color"
        value={rgb}
        onChange={(e) => set("hex", joinHexAlpha(e.target.value, splitHexAlpha(values.hex).alpha))}
        style={{ width: 34, height: 32, border: "none", background: "transparent" }}
      />
      <label
        title="Opacity, for translucent or clear filament"
        style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, color: "rgba(235,235,245,0.7)" }}
      >
        <span
          style={{
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: swatchBackground(values.hex),
            border: "1px solid rgba(255,255,255,0.6)",
          }}
        />
        <input
          type="range"
          min={5}
          max={100}
          aria-label="Opacity"
          value={Math.round(alpha * 100)}
          onChange={(e) => set("hex", joinHexAlpha(values.hex, Number(e.target.value) / 100))}
          style={{ width: 70 }}
        />
        {Math.round(alpha * 100)}%
      </label>
    </div>
  );

  const nameField = (
    <input
      type="text"
      placeholder="Color name (e.g. Cobalt Blue)"
      aria-label="Color name"
      value={values.name}
      onChange={(e) => set("name", e.target.value)}
      style={{ ...inputStyle, width: layout === "bar" ? 170 : "100%" }}
    />
  );
  const brandField = (
    <input
      type="text"
      list={brandList}
      placeholder="Brand"
      aria-label="Brand"
      value={values.brand}
      onChange={(e) => set("brand", e.target.value)}
      style={{ ...inputStyle, width: layout === "bar" ? 130 : "100%" }}
    />
  );
  const vendorField = (
    <input
      type="text"
      list={vendorList}
      placeholder="Vendor"
      aria-label="Vendor"
      value={values.vendor}
      onChange={(e) => set("vendor", e.target.value)}
      style={{ ...inputStyle, width: layout === "bar" ? 130 : "100%" }}
    />
  );
  const materialField = (
    <input
      type="text"
      placeholder="Material"
      aria-label="Material"
      value={values.material}
      onChange={(e) => set("material", e.target.value)}
      style={{ ...inputStyle, width: layout === "bar" ? 130 : "100%" }}
    />
  );
  const costField = (
    <input
      type="number"
      placeholder="$/kg"
      aria-label="Cost per kilogram"
      value={values.costPerKg}
      onChange={(e) => set("costPerKg", e.target.value)}
      style={{ ...inputStyle, width: layout === "bar" ? 80 : "100%" }}
    />
  );
  const gramsField = (
    <input
      type="number"
      placeholder={layout === "bar" ? "Grams" : "Spool grams"}
      aria-label="Spool grams"
      value={values.gramsRemaining}
      onChange={(e) => set("gramsRemaining", e.target.value)}
      style={{ ...inputStyle, width: layout === "bar" ? 90 : "100%" }}
    />
  );
  const lists = (
    <>
      <datalist id={brandList}>
        {brandSuggestions.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <datalist id={vendorList}>
        {vendorSuggestions.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
    </>
  );
  const actions = (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {onCancel && (
        <button type="button" className="fp-btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      )}
      <button type="submit" className="fp-btn fp-btn-primary" disabled={submitDisabled || busy}>
        {submitLabel}
      </button>
    </div>
  );

  const onFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitDisabled && !busy) onSubmit();
  };

  if (layout === "bar") {
    return (
      <form
        onSubmit={onFormSubmit}
        data-fp-filament-form="bar"
        style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", width: "100%" }}
      >
        {colorRow}
        {nameField}
        {brandField}
        {vendorField}
        {materialField}
        {costField}
        {gramsField}
        {lists}
        {actions}
      </form>
    );
  }

  return (
    <form
      onSubmit={onFormSubmit}
      data-fp-filament-form="stack"
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      {colorRow}
      {nameField}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {brandField}
        {vendorField}
      </div>
      {materialField}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {costField}
        {gramsField}
      </div>
      {lists}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>{actions}</div>
    </form>
  );
};
