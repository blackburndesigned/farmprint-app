import React, { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { invoke } from "../../tauriInvoke";
import type { FilamentLedgerRow, ShopSnapshot, Spool as SpoolRow } from "../../types";
import { notifyBanner, notifyError } from "../../uiFeedback";
import { Icon } from "../../icons";
import { usePersistentState } from "../../usePersistentState";
import type { FilamentTileModel } from "../../filamentTile";
import { FilamentRack } from "../../filament/FilamentRack";
import { Spool } from "../../filament/Spool";
import type { ShelfDensity } from "../../filament/spoolArt";
import {
  filamentStockRows,
  gramsText,
  ledgerRowText,
  localDay,
  parseGramsField,
  sealedSpoolLabel,
  spoolLine,
  spoolPickPromptText,
  spoolPickRows,
  weighPreview,
  type FilamentStockRow,
} from "../../filamentStock";
import { buildFilamentTiles, groupTiles, type RackGroupBy } from "../../filamentTileBuilder";
import { FilamentStatusPill } from "./FilamentStatusPill";
import "./filament.css";

const VIEWS = ["rack", "list"] as const;
const GROUPS: readonly RackGroupBy[] = ["material", "brand", "vendor"];
const DENSITIES: readonly ShelfDensity[] = ["comfortable", "compact"];

type Run = (cmd: string, args: Record<string, unknown>, done: string) => Promise<boolean>;

/**
 * Filament, Phase 2: the wire rack of spools (the main view) or the plain list (a fallback the
 * user can switch to, remembered), an inspector for the picked color with the face-on spool,
 * Add spool and Weigh, and the inline "which sealed spool did you open?" prompt. Every number
 * comes from the snapshot through buildFilamentTiles; unknown stays unknown.
 */
export const FilamentView: React.FC<{
  snapshot: ShopSnapshot;
  onSnapshotUpdated: (next: ShopSnapshot) => void;
}> = ({ snapshot, onSnapshotUpdated }) => {
  const rows = useMemo(() => filamentStockRows(snapshot), [snapshot]);
  const tiles = useMemo(() => buildFilamentTiles(snapshot), [snapshot]);
  const tileById = useMemo(() => new Map(tiles.map((t) => [t.filamentId, t])), [tiles]);
  const picks = useMemo(() => spoolPickRows(rows), [rows]);
  const [view, setView] = usePersistentState<(typeof VIEWS)[number]>("filament.view", "rack", VIEWS);
  const [groupBy, setGroupBy] = usePersistentState<RackGroupBy>("filament.groupBy", "material", GROUPS);
  const [density, setDensity] = usePersistentState<ShelfDensity>("filament.density", "comfortable", DENSITIES);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addFor, setAddFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const since = snapshot.inventory?.settings.tracking_since || "";

  const q = search.trim().toLowerCase();
  const matches = (fid: string) => {
    if (!q) return true;
    const f = snapshot.filaments.find((x) => x.id === fid);
    return !!f && `${f.name} ${f.brand} ${f.material} ${f.vendor || ""}`.toLowerCase().includes(q);
  };
  const visibleTiles = tiles.filter((t) => matches(t.filamentId));
  const visibleRows = rows.filter((r) => matches(r.filament.id));
  const groups = useMemo(() => groupTiles(visibleTiles, groupBy, snapshot.filaments), [visibleTiles, groupBy, snapshot.filaments]);
  const selected = selectedId ? tileById.get(selectedId) ?? null : null;
  const selectedRow = selectedId ? rows.find((r) => r.filament.id === selectedId) ?? null : null;
  useEffect(() => {
    if (selectedId && !tileById.has(selectedId)) setSelectedId(null);
  }, [selectedId, tileById]);

  const run: Run = async (cmd, args, done) => {
    setBusy(true);
    try {
      const next = await invoke<ShopSnapshot>(cmd, { ...args, actorDevice: "Filament" });
      onSnapshotUpdated(next);
      notifyBanner(done);
      return true;
    } catch (e) {
      notifyError("Nothing changed", e);
      return false;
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
        <button type="button" className="fp-btn fp-btn-sm fp-btn-primary" onClick={() => setAddFor((v) => (v === null ? selectedId ?? "" : null))}>
          + Add spool
        </button>
      </div>
      <div className="fp-fil-toolbar fp-fil-controls">
        <input
          type="search"
          className="fp-fil-search"
          placeholder="Search colors"
          aria-label="Search colors"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="fp-fil-select">
          <span>Group by</span>
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as RackGroupBy)} disabled={view !== "rack"}>
            <option value="material">Material</option>
            <option value="brand">Brand</option>
            <option value="vendor">Vendor</option>
          </select>
        </label>
        {view === "rack" && (
          <div className="fp-fil-seg" role="group" aria-label="Spool size">
            <button type="button" aria-pressed={density === "comfortable"} onClick={() => setDensity("comfortable")}>Comfortable</button>
            <button type="button" aria-pressed={density === "compact"} onClick={() => setDensity("compact")}>Compact</button>
          </div>
        )}
        <div className="fp-fil-seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === "rack"} onClick={() => setView("rack")}>Rack</button>
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
        </div>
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

      {addFor !== null && (
        <AddSpoolForm
          key={addFor}
          rows={rows}
          initialId={addFor || selectedId || rows[0]?.filament.id || ""}
          busy={busy}
          onCancel={() => setAddFor(null)}
          onSubmit={async (input) => {
            if (await run("add_spool", { input }, "Spool added")) {
              setAddFor(null);
              setSelectedId(input.filament_id);
            }
          }}
        />
      )}

      <div className="fp-fil-main">
        <div className="fp-fil-body">
          {view === "rack" ? (
            visibleTiles.length ? (
              <FilamentRack
                groups={groups}
                density={density}
                selectedId={selectedId}
                onSelect={(t) => setSelectedId((cur) => (cur === t.filamentId ? null : t.filamentId))}
                onEscape={() => setSelectedId(null)}
                label="Filament rack"
              />
            ) : (
              <div className="fp-fil-empty fp-fil-muted">{rows.length ? "No colors match." : "No colors yet. Add one in the Filament Library."}</div>
            )
          ) : (
            <ListView rows={visibleRows} allCount={rows.length} tileById={tileById} selectedId={selectedId} onSelect={setSelectedId} />
          )}
        </div>
        {selected && selectedRow && (
          <Inspector
            key={selected.filamentId}
            tile={selected}
            row={selectedRow}
            snapshot={snapshot}
            busy={busy}
            run={run}
            onClose={() => setSelectedId(null)}
            onAddSpool={() => setAddFor(selected.filamentId)}
          />
        )}
      </div>
    </div>
  );
};

const ListView: React.FC<{
  rows: FilamentStockRow[];
  allCount: number;
  tileById: Map<string, FilamentTileModel>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}> = ({ rows, allCount, tileById, selectedId, onSelect }) => (
  <table className="fp-fil-table">
    <thead>
      <tr>
        <th scope="col">Color</th>
        <th scope="col" className="num">On hand</th>
        <th scope="col">Spools</th>
        <th scope="col">Status</th>
        <th scope="col"><span className="fp-sr-only">Details</span></th>
      </tr>
    </thead>
    <tbody>
      {rows.map((r) => {
        const tile = tileById.get(r.filament.id);
        const open = selectedId === r.filament.id;
        return (
          <tr key={r.filament.id} data-fil-id={r.filament.id} aria-selected={open || undefined} className={open ? "is-selected" : undefined}>
            <th scope="row">
              <span className="fp-fil-color">
                <span className="fp-fil-dot" style={{ background: r.filament.hex }} aria-hidden />
                <span>
                  <span className="fp-fil-name">{r.filament.name}</span>
                  {r.brandLine && <span className="fp-fil-muted fp-fil-brand">{r.brandLine}</span>}
                </span>
              </span>
            </th>
            <td className="num">{r.onHandText}</td>
            <td>{r.spoolsText}</td>
            <td>
              <span className="fp-fil-status">
                <FilamentStatusPill tile={tile} />
                {r.stateText && r.stateText !== "Out of stock" && <span className="fp-fil-state">{r.stateText}</span>}
              </span>
            </td>
            <td className="num">
              <button type="button" className="fp-btn fp-btn-sm fp-btn-ghost" aria-expanded={open} onClick={() => onSelect(open ? null : r.filament.id)}>
                {open ? "Close" : "Details"}
              </button>
            </td>
          </tr>
        );
      })}
      {rows.length === 0 && (
        <tr>
          <td colSpan={5} className="fp-fil-muted">{allCount ? "No colors match." : "No colors yet. Add one in the Filament Library."}</td>
        </tr>
      )}
    </tbody>
  </table>
);

/** Right-hand panel for the picked color (not a modal: the rack stays visible). */
const Inspector: React.FC<{
  tile: FilamentTileModel;
  row: FilamentStockRow;
  snapshot: ShopSnapshot;
  busy: boolean;
  run: Run;
  onClose: () => void;
  onAddSpool: () => void;
}> = ({ tile, row, snapshot, busy, run, onClose, onAddSpool }) => {
  const [weighing, setWeighing] = useState<string | null>(null);
  const [history, setHistory] = useState<FilamentLedgerRow[] | null>(null);
  const inv = snapshot.inventory;
  useEffect(() => {
    let live = true;
    invoke<FilamentLedgerRow[]>("filament_ledger", { filamentId: tile.filamentId, limit: 8 })
      .then((r) => live && setHistory(r))
      .catch(() => live && setHistory([]));
    return () => {
      live = false;
    };
  }, [tile.filamentId, inv]);
  const name = row.filament.name;
  const tracked = tile.status !== "untracked";
  return (
    <aside className="fp-fil-inspector" aria-label={`${name} details`}>
      <div className="fp-fil-insp-head">
        <div style={{ minWidth: 0 }}>
          <div className="fp-fil-insp-name">{name}</div>
          <div className="fp-fil-muted fp-fil-brand">{[row.brandLine, row.filament.vendor || ""].filter(Boolean).join(" · ") || "No brand"}</div>
        </div>
        <button type="button" className="fp-btn fp-btn-sm fp-btn-ghost" aria-label="Close details" onClick={onClose}>
          <Icon icon={X} size={14} />
        </button>
      </div>
      <div className="fp-fil fp-fil-insp-spool">
        <Spool tile={tile} size={150} />
      </div>
      <div className="fp-fil-insp-facts">
        <div className="fp-fil-insp-onhand">
          {tracked ? (tile.status === "out" ? "Out of stock" : `About ${gramsText(tile.onHandGrams)}`) : "Not tracked"}
          <FilamentStatusPill tile={tile} />
        </div>
        {tracked && (
          <div className="fp-fil-muted">
            {tile.trustText}
            {tile.marginGrams !== null && tile.status !== "out" ? ` · ± ${gramsText(tile.marginGrams)}` : ""}
          </div>
        )}
        {tile.productsText && <div>{tile.productsText}</div>}
        {tile.neededGrams > 0 && <div className="fp-fil-muted">The queue needs about {gramsText(tile.neededGrams)}.</div>}
        {!tracked && <div className="fp-fil-muted">Add a spool to start counting this color.</div>}
        <div className="fp-fil-hex">
          <span className="fp-fil-dot" style={{ background: row.filament.hex }} aria-hidden />
          <code>{row.filament.hex.toUpperCase()}</code>
        </div>
      </div>

      <section className="fp-fil-insp-section" aria-label="Spools">
        <div className="fp-fil-insp-label">
          Spools
          <button type="button" className="fp-btn fp-btn-sm" onClick={onAddSpool}>+ Add spool</button>
        </div>
        {row.spools.length === 0 ? (
          <div className="fp-fil-muted">No open or sealed spools.</div>
        ) : (
          <ul className="fp-fil-insp-spools">
            {row.spools.map((s) => (
              <li key={s.id} data-spool-id={s.id}>
                <div className="fp-fil-insp-spool-line">
                  <span>{spoolLine(s)}</span>
                  <span className="fp-fil-muted fp-fil-small">{spoolMeta(s)}</span>
                </div>
                <div className="fp-fil-insp-actions">
                  {s.state === "sealed" && (
                    <button type="button" className="fp-btn fp-btn-sm" disabled={busy} onClick={() => run("open_spool", { spoolId: s.id }, `Opened a ${name} spool`)}>
                      Open
                    </button>
                  )}
                  <button type="button" className="fp-btn fp-btn-sm" disabled={busy} aria-expanded={weighing === s.id} onClick={() => setWeighing((w) => (w === s.id ? null : s.id))}>
                    Weigh…
                  </button>
                  {s.state === "open" && (
                    <button type="button" className="fp-btn fp-btn-sm" disabled={busy} onClick={() => run("finish_spool", { spoolId: s.id }, `Marked a ${name} spool finished`)}>
                      Mark finished
                    </button>
                  )}
                </div>
                {weighing === s.id && (
                  <WeighForm
                    spool={s}
                    colorTare={row.stock?.spool_tare_grams ?? null}
                    busy={busy}
                    onCancel={() => setWeighing(null)}
                    onSave={async (scale, tare) => {
                      if (await run("weigh_spool", { spoolId: s.id, scaleGrams: scale, tareGrams: tare }, `Weighed a ${name} spool`)) setWeighing(null);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {tracked && <LevelsForm key={`${row.stock?.low_stock_grams}|${row.stock?.spool_tare_grams}|${row.stock?.spool_net_grams}`} row={row} shopDefault={inv?.settings.default_low_stock_grams ?? null} busy={busy} run={run} />}

      <section className="fp-fil-insp-section" aria-label="Recent history">
        <div className="fp-fil-insp-label">Recent history</div>
        {history === null ? (
          <div className="fp-fil-muted">Loading…</div>
        ) : history.length === 0 ? (
          <div className="fp-fil-muted">Nothing yet.</div>
        ) : (
          <ul className="fp-fil-history">
            {history.map((h) => {
              const t = ledgerRowText(h);
              return (
                <li key={h.id} className={h.reversed_at ? "is-undone" : undefined}>
                  <span className="fp-fil-muted fp-fil-small">{localDay(h.at)}</span>
                  <span className="fp-fil-history-what">{t.what}</span>
                  <span className="num">{t.grams}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
};

function spoolMeta(s: SpoolRow): string {
  const bits = [
    s.vendor || "",
    s.price_cents !== null ? `$${(s.price_cents / 100).toFixed(2)}` : "",
    s.opened_at ? `opened ${localDay(s.opened_at)}` : `added ${localDay(s.added_at)}`,
    s.tare_grams !== null ? `empty spool ${gramsText(s.tare_grams)}` : "",
  ];
  return bits.filter(Boolean).join(" · ");
}

/** Weigh: the scale reading of spool + filament, the empty spool's weight (kept), the live net and drift. */
const WeighForm: React.FC<{
  spool: SpoolRow;
  colorTare: number | null;
  busy: boolean;
  onCancel: () => void;
  onSave: (scale: number, tare: number) => void;
}> = ({ spool, colorTare, busy, onCancel, onSave }) => {
  const known = spool.tare_grams ?? colorTare;
  const [scale, setScale] = useState("");
  const [tare, setTare] = useState(known !== null ? String(known) : "");
  const preview = weighPreview(scale, tare, spool.remaining_grams);
  return (
    <form
      className="fp-fil-weigh"
      aria-label="Weigh spool"
      onSubmit={(e) => {
        e.preventDefault();
        const s = parseGramsField(scale);
        const t = parseGramsField(tare);
        if (!preview.ok || s === null || t === null) return;
        onSave(s, t);
      }}
    >
      <label>
        <span>Spool + filament (g)</span>
        <input type="text" inputMode="decimal" value={scale} onChange={(e) => setScale(e.target.value)} autoFocus aria-describedby={`weigh-${spool.id}`} />
      </label>
      <label>
        <span>Empty spool (g)</span>
        <input type="text" inputMode="decimal" value={tare} placeholder="Weigh it once" onChange={(e) => setTare(e.target.value)} />
      </label>
      <div id={`weigh-${spool.id}`} className="fp-fil-muted fp-fil-small fp-fil-weigh-text" aria-live="polite">{preview.text}</div>
      <div className="fp-fil-add-actions">
        <button type="button" className="fp-btn fp-btn-sm" onClick={onCancel}>Cancel</button>
        <button type="submit" className="fp-btn fp-btn-sm fp-btn-primary" disabled={busy || !preview.ok}>Save weight</button>
      </div>
    </form>
  );
};

/** Low-stock level (blank = the shop default), the empty spool's weight and the usual roll size. */
const LevelsForm: React.FC<{ row: FilamentStockRow; shopDefault: number | null; busy: boolean; run: Run }> = ({ row, shopDefault, busy, run }) => {
  const st = row.stock;
  const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  const [low, setLow] = useState(s(st?.low_stock_grams));
  const [tare, setTare] = useState(s(st?.spool_tare_grams));
  const [net, setNet] = useState(s(st?.spool_net_grams));
  const vals = [parseGramsField(low), parseGramsField(tare), parseGramsField(net)];
  const bad = vals.some((v) => v !== null && Number.isNaN(v));
  const dirty = low !== s(st?.low_stock_grams) || tare !== s(st?.spool_tare_grams) || net !== s(st?.spool_net_grams);
  return (
    <form
      className="fp-fil-insp-section fp-fil-levels"
      aria-label="Stock levels"
      onSubmit={(e) => {
        e.preventDefault();
        if (bad) return;
        run("set_filament_stock_levels", { filamentId: row.filament.id, lowStockGrams: vals[0], spoolTareGrams: vals[1], spoolNetGrams: vals[2] }, `Saved ${row.filament.name} levels`);
      }}
    >
      <div className="fp-fil-insp-label">Levels</div>
      <label>
        <span>Low-stock level (g)</span>
        <input type="text" inputMode="decimal" value={low} placeholder={shopDefault !== null ? `Shop default ${gramsText(shopDefault)}` : "Not set"} onChange={(e) => setLow(e.target.value)} />
      </label>
      <label>
        <span>Empty spool (g)</span>
        <input type="text" inputMode="decimal" value={tare} placeholder="Unknown" onChange={(e) => setTare(e.target.value)} />
      </label>
      <label>
        <span>Usual roll size (g)</span>
        <input type="text" inputMode="decimal" value={net} placeholder="Unknown" onChange={(e) => setNet(e.target.value)} />
      </label>
      {bad && <div className="fp-fil-small" role="alert">Type grams as a number, or leave it blank.</div>}
      {dirty && (
        <div className="fp-fil-add-actions">
          <button type="submit" className="fp-btn fp-btn-sm fp-btn-primary" disabled={busy || bad}>Save levels</button>
        </div>
      )}
    </form>
  );
};

type AddInput = {
  filament_id: string;
  initial_grams: number | null;
  remaining_grams: number | null;
  sealed: boolean;
  tare_grams: number | null;
  price_cents: number | null;
};

const AddSpoolForm: React.FC<{
  rows: FilamentStockRow[];
  initialId: string;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: AddInput) => void;
}> = ({ rows, initialId, busy, onCancel, onSubmit }) => {
  const [fid, setFid] = useState(initialId);
  const row = rows.find((r) => r.filament.id === fid);
  // Prefill only what this color already told us (its usual roll size); never a guess.
  const [grams, setGrams] = useState("");
  const [left, setLeft] = useState("");
  const [sealed, setSealed] = useState(true);
  const [tare, setTare] = useState("");
  const [price, setPrice] = useState("");
  const num = (s: string) => {
    const n = parseGramsField(s);
    return n !== null && Number.isFinite(n) && n > 0 ? n : null;
  };
  const g = num(grams) ?? row?.stock?.spool_net_grams ?? null;
  const l = sealed ? null : num(left);
  const tooMuch = g !== null && l !== null && l > g;
  return (
    <form
      className="fp-fil-add"
      aria-label="Add spool"
      onSubmit={(e) => {
        e.preventDefault();
        if (!fid || !g || tooMuch) return;
        const p = num(price);
        onSubmit({ filament_id: fid, initial_grams: g, remaining_grams: l, sealed, tare_grams: num(tare), price_cents: p === null ? null : Math.round(p * 100) });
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
      {!sealed && (
        <label>
          <span>Grams left</span>
          <input type="text" inputMode="decimal" value={left} placeholder="All of it" onChange={(e) => setLeft(e.target.value)} aria-invalid={tooMuch || undefined} />
        </label>
      )}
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
      {tooMuch && <div className="fp-fil-small" role="alert">Grams left can't be more than the roll holds.</div>}
      <div className="fp-fil-add-actions">
        <button type="button" className="fp-btn fp-btn-sm" onClick={onCancel}>Cancel</button>
        <button type="submit" className="fp-btn fp-btn-sm fp-btn-primary" disabled={busy || !fid || !g || tooMuch}>Add spool</button>
      </div>
    </form>
  );
};
