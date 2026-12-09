import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CONFIRM_Z_INDEX } from "../../layers";
import type { PartUnit } from "../../types";
import { failedGramsText, failedPercentPromptText, parseFailedPercent } from "../../filamentStock";

/**
 * Failed print: "How much filament did it use?" One field prefilled with the inventory
 * setting (100% unless changed); Enter accepts; Skip or Esc keeps the prefill. It never
 * cancels the failure itself (that was already chosen), so it resolves to a percent always.
 */
type Request = { units: PartUnit[]; prefill: number; resolve: (percent: number) => void };

let listener: ((r: Request) => void) | null = null;

export function askFailedPercent(units: PartUnit[], prefill: number): Promise<number> {
  return new Promise((resolve) => {
    if (!listener) {
      resolve(prefill);
      return;
    }
    listener({ units, prefill, resolve });
  });
}

/** Mount once (App). */
export const FailedPercentHost: React.FC = () => {
  const [queue, setQueue] = useState<Request[]>([]);
  const [raw, setRaw] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // Select the prefill once it is in the field, so typing replaces it instead of appending.
  const selectPending = useRef(false);
  useEffect(() => {
    const fn = (r: Request) => setQueue((q) => [...q, r]);
    listener = fn;
    return () => {
      if (listener === fn) listener = null;
    };
  }, []);
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    setRaw(String(current.prefill));
    selectPending.current = true;
  }, [current]);
  useEffect(() => {
    const el = inputRef.current;
    if (!current || !el || !selectPending.current || raw !== String(current.prefill)) return;
    selectPending.current = false;
    el.focus();
    el.select();
  }, [current, raw]);
  const finish = (percent: number) => {
    if (!current) return;
    current.resolve(percent);
    setQueue((q) => q.slice(1));
  };
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(current.prefill);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  if (!current) return null;
  const copy = failedPercentPromptText(current.units);
  const pct = parseFailedPercent(raw, current.prefill);
  return createPortal(
    <div className="fp-modal-backdrop fp-confirm-layer" style={{ zIndex: CONFIRM_Z_INDEX }} role="presentation">
      <form
        className="fp-modal-window fp-fil-percent"
        role="alertdialog"
        aria-modal="true"
        aria-label={copy.title}
        style={{ width: "min(420px, 92vw)" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (pct !== null) finish(pct);
        }}
      >
        <div className="fp-modal-header">
          <div className="fp-modal-title">{copy.title}</div>
        </div>
        <div className="fp-modal-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="fp-fil-muted" style={{ fontSize: 13, lineHeight: 1.45 }}>{copy.message}</div>
          <label className="fp-fil-percent-field">
            <span>Used</span>
            <input
              ref={inputRef}
              type="text"
              inputMode="decimal"
              aria-label="Percent of the part's filament used"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              aria-invalid={pct === null}
              autoFocus
            />
            <span>%</span>
          </label>
          <div className="fp-fil-muted" style={{ fontSize: 12 }}>{failedGramsText(current.units, pct)}</div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 2 }}>
            <button type="button" className="fp-btn fp-btn-sm" onClick={() => finish(current.prefill)}>
              Skip ({current.prefill}%)
            </button>
            <button type="submit" className="fp-btn fp-btn-sm fp-btn-primary" disabled={pct === null}>
              Save
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
};
