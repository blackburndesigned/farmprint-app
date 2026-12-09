import React, { useMemo, useState } from "react";
import { invoke } from "../../tauriInvoke";
import type { ShopSnapshot } from "../../types";
import { notifyBanner, notifyError } from "../../uiFeedback";
import {
  filamentStockRows,
  sealedSpoolLabel,
  spoolLine,
  spoolPickPromptText,
  spoolPickRows,
  type FilamentStockRow,
  localDay,
} from "../../filamentStock";
import "./filament.css";

/**
 * Filament, Phase 1: a plain list of colors with what's on hand and their spools, Add spool,
 * and the inline "which sealed spool did you open?" prompt. The shelf of spool art comes in
 * Phase 2 (its components take a FilamentTileModel, see filamentTile.ts). No warnings yet.
 */
export const FilamentView: React.FC<{
  snapshot: ShopSnapshot;
  onSnapshotUpdated: (next: ShopSnapshot) => void;
}> = ({ snapshot, onSnapshotUpdated }) => {
  const rows = useMemo(() => filamentStockRows(snapshot), [snapshot]);
  const picks = useMemo(() => spoolPickRows(rows), [rows]);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const since = snapshot.inventory?.settings.tracking_since || "";

  const visible = rows.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${r.filament.name} ${r.brandLine} ${r.filament.vendor || ""}`.toLowerCase().includes(q);
  });

  const run = async (cmd: string, args: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      const next = await invoke<ShopSnapshot>(cmd, { ...args, actorDevice: "Filament" });
      onSnapshotUpdated(next);
      notifyBanner(done);
    } catch (e) {
      notifyError("Nothing changed", e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fp-fil-page">
      <div className="fp-fil-toolbar">
        <div>
          <div className="fp-fil-title">Filament</div>
          <div className="fp-fil-muted fp-fil-sub">
            Grams come off a color's open spool when a part is marked Printed.
            {since ? ` Counting since ${localDay(since)}.` : ""}
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <input
          type="search"
          className="fp-fil-search"
          placeholder="Search colors"
          aria-label="Search colors"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="button" className="fp-btn fp-btn-sm fp-btn-primary" onClick={() => setShowAdd((v) => !v)}>
          + Add spool
        </button>
      </div>

      {picks.map((r) => (
        <div key={r.filament.id} className="fp-fil-pick" role="group" aria-label={`Pick a spool for ${r.filament.name}`}>
          <span className="fp-fil-dot" style={{ background: r.filament.hex }} aria-hidden />
          <div className="fp-fil-pick-text">{spoolPickPromptText(r)}</div>
          <div className="fp-fil-pick-actions">
            {r.sealed.map((s) => (
              <button
                key={s.id}
                type="button"
                className="fp-btn fp-btn-sm"
                disabled={busy}
                onClick={() => run("open_spool", { spoolId: s.id }, `Opened a ${r.filament.name} spool`)}
              >
                {sealedSpoolLabel(s)}
              </button>
            ))}
          </div>
        </div>
      ))}

      {showAdd && (
        <AddSpoolForm
          rows={rows}
          busy={busy}
          onCancel={() => setShowAdd(false)}
          onSubmit={async (input) => {
            await run("add_spool", { input }, "Spool added");
            setShowAdd(false);
          }}
        />
      )}

      <table className="fp-fil-table">
        <thead>
          <tr>
            <th scope="col">Color</th>
            <th scope="col" className="num">On hand</th>
            <th scope="col">Spools</th>
            <th scope="col">State</th>
            <th scope="col"><span className="fp-sr-only">Details</span></th>
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <React.Fragment key={r.filament.id}>
              <Row
                row={r}
                open={!!expanded[r.filament.id]}
                onToggle={() => setExpanded((m) => ({ ...m, [r.filament.id]: !m[r.filament.id] }))}
              />
              {expanded[r.filament.id] && (
                <tr className="fp-fil-spools">
                  <td colSpan={5}>
                    {r.spools.length === 0 ? (
                      <div className="fp-fil-muted">No open or sealed spools. Add one to start counting this color.</div>
                    ) : (
                      <ul>
                        {r.spools.map((s) => (
                          <li key={s.id}>
                            <span>{spoolLine(s)}</span>
                            {s.state === "sealed" && (
                              <button type="button" className="fp-btn fp-btn-sm" disabled={busy} onClick={() => run("open_spool", { spoolId: s.id }, `Opened a ${r.filament.name} spool`)}>
                                Open
                              </button>
                            )}
                            {s.state === "open" && (
                              <button type="button" className="fp-btn fp-btn-sm" disabled={busy} onClick={() => run("finish_spool", { spoolId: s.id }, `Marked a ${r.filament.name} spool finished`)}>
                                Mark finished
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              )}
            </React.Fragment>
          ))}
          {visible.length === 0 && (
            <tr>
              <td colSpan={5} className="fp-fil-muted">{rows.length ? "No colors match." : "No colors yet. Add one in the Filament Library."}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

const Row: React.FC<{ row: FilamentStockRow; open: boolean; onToggle: () => void }> = ({ row, open, onToggle }) => (
  <tr data-fil-id={row.filament.id}>
    <th scope="row">
      <span className="fp-fil-color">
        <span className="fp-fil-dot" style={{ background: row.filament.hex }} aria-hidden />
        <span>
          <span className="fp-fil-name">{row.filament.name}</span>
          {row.brandLine && <span className="fp-fil-muted fp-fil-brand">{row.brandLine}</span>}
        </span>
      </span>
    </th>
    <td className="num">{row.onHandText}</td>
    <td>{row.spoolsText}</td>
    <td>{row.stateText && <span className={`fp-fil-state${row.stateText === "Out of stock" ? " is-out" : ""}`}>{row.stateText}</span>}</td>
    <td className="num">
      <button type="button" className="fp-btn fp-btn-sm fp-btn-ghost" aria-expanded={open} onClick={onToggle}>
        {open ? "Hide spools" : "Spools"}
      </button>
    </td>
  </tr>
);

type AddInput = {
  filament_id: string;
  initial_grams: number | null;
  sealed: boolean;
  tare_grams: number | null;
  price_cents: number | null;
};

const AddSpoolForm: React.FC<{
  rows: FilamentStockRow[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: AddInput) => void;
}> = ({ rows, busy, onCancel, onSubmit }) => {
  const [fid, setFid] = useState(rows[0]?.filament.id || "");
  const row = rows.find((r) => r.filament.id === fid);
  // Prefill only what this color already told us (its usual roll size); never a guess.
  const [grams, setGrams] = useState("");
  const [sealed, setSealed] = useState(true);
  const [tare, setTare] = useState("");
  const [price, setPrice] = useState("");
  const num = (s: string) => {
    const n = parseFloat(s);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const g = num(grams) ?? row?.stock?.spool_net_grams ?? null;
  return (
    <form
      className="fp-fil-add"
      aria-label="Add spool"
      onSubmit={(e) => {
        e.preventDefault();
        if (!fid || !g) return;
        const p = num(price);
        onSubmit({ filament_id: fid, initial_grams: g, sealed, tare_grams: num(tare), price_cents: p === null ? null : Math.round(p * 100) });
      }}
    >
      <label>
        <span>Color</span>
        <select value={fid} onChange={(e) => setFid(e.target.value)}>
          {rows.map((r) => (
            <option key={r.filament.id} value={r.filament.id}>
              {r.filament.name}{r.brandLine ? ` (${r.brandLine})` : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Filament (g)</span>
        <input type="text" inputMode="decimal" value={grams} placeholder={row?.stock?.spool_net_grams ? String(row.stock.spool_net_grams) : "Required"} onChange={(e) => setGrams(e.target.value)} />
      </label>
      <label>
        <span>Empty spool (g)</span>
        <input type="text" inputMode="decimal" value={tare} placeholder="Optional" onChange={(e) => setTare(e.target.value)} />
      </label>
      <label>
        <span>Price ($)</span>
        <input type="text" inputMode="decimal" value={price} placeholder="Optional" onChange={(e) => setPrice(e.target.value)} />
      </label>
      <label className="fp-fil-check">
        <input type="checkbox" checked={sealed} onChange={(e) => setSealed(e.target.checked)} />
        <span>Still sealed</span>
      </label>
      <div className="fp-fil-add-actions">
        <button type="button" className="fp-btn fp-btn-sm" onClick={onCancel}>Cancel</button>
        <button type="submit" className="fp-btn fp-btn-sm fp-btn-primary" disabled={busy || !fid || !g}>Add spool</button>
      </div>
    </form>
  );
};
