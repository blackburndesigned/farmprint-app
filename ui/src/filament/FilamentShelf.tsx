// Shelves of spools: one board per row, spools standing on it, group name engraved on the rim.
// Rows wrap by the window width. Comfortable (120 px spools, paper labels) or Compact (84 px,
// label as a tooltip). The shelf is one tab stop; arrow keys move between spools.
import React, { useLayoutEffect, useRef, useState } from "react";
import type { FilamentTileModel } from "../filamentTile";
import { Spool } from "./Spool";
import { SHELF_DENSITY, chunkRows, shelfColumns, tileTooltip, type ShelfDensity } from "./spoolArt";
import { ensureShelfStyles } from "./shelfStyles";

export interface FilamentShelfGroup {
  /** Stable key, e.g. the material. */
  id: string;
  /** Engraved on the rim, e.g. "PLA". */
  title: string;
  tiles: FilamentTileModel[];
}

const LowArrow = () => (
  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5v6M2.2 5 5 7.8 7.8 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const PrinterGlyph = () => (
  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.6 3.6V1.3h4.8v2.3M2.6 7.4H1.6V4.2a.6.6 0 0 1 .6-.6h5.6a.6.6 0 0 1 .6.6v3.2h-1M2.8 6h4.4v3H2.8z" fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" /></svg>
);

/** The chips above a spool: status ("Low", "Short 150 g", "Out"), "?" when never weighed, printer when loaded. */
export const TileChips: React.FC<{ tile: FilamentTileModel }> = ({ tile }) => {
  const low = tile.status === "low" || tile.status === "short";
  const chips: React.ReactNode[] = [];
  if (tile.statusText && tile.status !== "untracked") {
    chips.push(
      <span key="s" className={"fp-fil-chip " + (low ? "fp-fil-chip-low" : "fp-fil-chip-out")}>
        {low && <LowArrow />}
        {tile.statusText}
      </span>,
    );
  }
  if (tile.unverified && tile.status !== "untracked") chips.push(<span key="u" className="fp-fil-chip fp-fil-chip-badge" title="Not weighed yet">?</span>);
  if (tile.loaded) chips.push(<span key="l" className="fp-fil-chip fp-fil-chip-badge" title="Loaded on a printer"><PrinterGlyph /></span>);
  return chips.length ? <div className="fp-fil-chips">{chips}</div> : null;
};

export interface FilamentTileProps {
  tile: FilamentTileModel;
  density?: ShelfDensity;
  selected?: boolean;
  tabIndex?: number;
  onSelect?: (tile: FilamentTileModel) => void;
  onFocusTile?: () => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}

/** One color on the shelf: its front spool, up to two sealed spares behind, and "+N". */
export const FilamentTile: React.FC<FilamentTileProps> = ({ tile, density = "comfortable", selected, tabIndex = 0, onSelect, onFocusTile, buttonRef }) => {
  const d = SHELF_DENSITY[density];
  const spares = Math.max(0, Math.floor(tile.sealedSpares));
  const drawn = Math.min(2, spares);
  const more = spares - drawn;
  return (
    <button
      ref={buttonRef}
      type="button"
      className={"fp-fil-tile" + (drawn ? " has-spares" : "") + (tile.front.kind === "ghost" ? " is-ghost" : "")}
      style={{ ["--s" as string]: d.spool + "px", ["--cell" as string]: d.cell + "px" }}
      aria-label={tile.accessibleName}
      aria-current={selected ? "true" : undefined}
      title={tileTooltip(tile)}
      tabIndex={tabIndex}
      onClick={() => onSelect?.(tile)}
      onFocus={onFocusTile}
      data-filament-id={tile.filamentId}
    >
      <span className="fp-fil-contact" />
      <span className="fp-fil-lift">
        {drawn >= 2 && <span className="fp-fil-spare fp-fil-spare-2"><Spool tile={tile} size={d.spool} spare /></span>}
        {drawn >= 1 && <span className="fp-fil-spare fp-fil-spare-1"><Spool tile={tile} size={d.spool} spare /></span>}
        <span className="fp-fil-front">
          <Spool tile={tile} size={d.spool} showLabel={density === "comfortable"} />
          <span className="fp-fil-ring" />
        </span>
        <TileChips tile={tile} />
        {more > 0 && <span className="fp-fil-more" aria-hidden="true">+{more}</span>}
      </span>
    </button>
  );
};

function useWidth(ref: React.RefObject<HTMLElement>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

export interface FilamentShelfProps {
  groups: FilamentShelfGroup[];
  density?: ShelfDensity;
  /** filamentId of the selected tile (accent ring). */
  selectedId?: string | null;
  onSelect?: (tile: FilamentTileModel) => void;
  /** Esc on the shelf (closes the inspector). */
  onEscape?: () => void;
  /** Accessible name of the shelf. */
  label?: string;
}

export const FilamentShelf: React.FC<FilamentShelfProps> = ({ groups, density = "comfortable", selectedId = null, onSelect, onEscape, label = "Filament shelf" }) => {
  ensureShelfStyles();
  const d = SHELF_DENSITY[density];
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const cols = shelfColumns(width, density);
  const visible = groups.filter((g) => g.tiles.length > 0);
  const flat = visible.flatMap((g) => g.tiles);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = flat.findIndex((t) => t.filamentId === selectedId);
  const [focusIndex, setFocusIndex] = useState(0);
  const tabStop = selectedIndex >= 0 ? selectedIndex : Math.min(focusIndex, Math.max(0, flat.length - 1));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: cols, ArrowLeft: -1, ArrowUp: -cols };
    if (e.key === "Escape") { onEscape?.(); return; }
    let next = -1;
    const cur = buttons.current.findIndex((b) => b === document.activeElement);
    const from = cur >= 0 ? cur : tabStop;
    if (e.key in keys) next = Math.min(flat.length - 1, Math.max(0, from + keys[e.key]));
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = flat.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setFocusIndex(next);
    buttons.current[next]?.focus();
  };

  let k = 0;
  return (
    <div
      ref={host}
      className={"fp-fil fp-fil-shelf" + (density === "compact" ? " fp-fil-compact" : "")}
      style={{ ["--gap" as string]: d.gap + "px", ["--pad" as string]: d.pad + "px", ["--rim" as string]: d.rim + "px" }}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {visible.map((g) => (
        <section key={g.id} className="fp-fil-group" aria-label={g.title}>
          {chunkRows(g.tiles, cols).map((row, ri) => (
            <div key={ri} className="fp-fil-board-wrap">
              <div className="fp-fil-row">
                {row.map((t) => {
                  const idx = k++;
                  return (
                    <FilamentTile
                      key={t.filamentId}
                      tile={t}
                      density={density}
                      selected={t.filamentId === selectedId}
                      tabIndex={idx === tabStop ? 0 : -1}
                      onSelect={onSelect}
                      onFocusTile={() => setFocusIndex(idx)}
                      buttonRef={(el) => { buttons.current[idx] = el; }}
                    />
                  );
                })}
              </div>
              <div className="fp-fil-board" aria-hidden="true">
                <div className="fp-fil-board-top" />
                <div className="fp-fil-rim">
                  {ri === 0 && <span className="fp-fil-rim-title">{g.title}</span>}
                  {ri === 0 && <span className="fp-fil-rim-count">{g.tiles.length}</span>}
                </div>
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
};
