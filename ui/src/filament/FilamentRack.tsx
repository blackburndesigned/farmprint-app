// The filament rack: a freestanding wire rack with shelves, spools standing on the rails, and a
// paper label stuck to the front lip under each spool. Rows wrap by the window width. Comfortable
// (116 px spools, full labels) or Compact (80 px, packed tight, shorter labels). The rack is one
// tab stop; arrow keys move between spools. Takes only FilamentTileModel groups.
import React, { useLayoutEffect, useRef, useState } from "react";
import type { FilamentTileModel } from "../filamentTile";
import { SpoolSide } from "./SpoolSide";
import { RACK_DENSITY, SHORT_SHELF, chunkRows, isShortShelf, labelAmountText, rackColumns, rackFrameWidth, tileAriaLabel, tileMarks, tileTooltip, type ShelfDensity } from "./spoolArt";
import { ensureShelfStyles } from "./shelfStyles";
import "./filamentShelf.css";

export interface FilamentRackGroup {
  /** Stable key, e.g. the material. */
  id: string;
  /** Shown above the group's first shelf, e.g. "PLA". */
  title: string;
  tiles: FilamentTileModel[];
}

const LowArrow = () => (
  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5v6M2.2 5 5 7.8 7.8 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const PrinterGlyph = () => (
  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2.6 3.6V1.3h4.8v2.3M2.6 7.4H1.6V4.2a.6.6 0 0 1 .6-.6h5.6a.6.6 0 0 1 .6.6v3.2h-1M2.8 6h4.4v3H2.8z" fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" /></svg>
);
const Hook = () => (
  <svg className="fp-rack-hook" viewBox="0 0 14 16" aria-hidden="true"><path d="M7 16V6.2A3.4 3.4 0 1 1 10.4 9.6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
);

/** The one chip above a spool, by rank: Out > Short > Low > "?" (not weighed yet) > printer (loaded). */
export const TileChips: React.FC<{ tile: FilamentTileModel }> = ({ tile }) => {
  const { chip } = tileMarks(tile);
  if (!chip) return null;
  if (chip === "unverified") return <span className="fp-fil-chips"><span className="fp-fil-chip fp-fil-chip-badge" title="Not weighed yet">?</span></span>;
  if (chip === "loaded") return <span className="fp-fil-chips"><span className="fp-fil-chip fp-fil-chip-badge" title="Loaded on a printer"><PrinterGlyph /></span></span>;
  const low = chip === "short" || chip === "low";
  return (
    <span className="fp-fil-chips">
      <span className={"fp-fil-chip " + (low ? "fp-fil-chip-low" : "fp-fil-chip-out")}>
        {low && <LowArrow />}
        {tile.statusText ?? (chip === "out" ? "Out" : "Low")}
      </span>
    </span>
  );
};

/** The marks that did not win the chip, as small marks in the label's corner. */
const LabelMarks: React.FC<{ tile: FilamentTileModel }> = ({ tile }) => {
  const { labelMarks } = tileMarks(tile);
  if (!labelMarks.length) return null;
  return (
    <span className="fp-rack-label-marks">
      {labelMarks.map((m) => (m === "unverified"
        ? <span key={m} className="fp-rack-mark" title="Not weighed yet">?</span>
        : <span key={m} className="fp-rack-mark" title="Loaded on a printer"><PrinterGlyph /></span>))}
    </span>
  );
};

export interface RackTileProps {
  tile: FilamentTileModel;
  density?: ShelfDensity;
  selected?: boolean;
  tabIndex?: number;
  onSelect?: (tile: FilamentTileModel) => void;
  onFocusTile?: () => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
  /** The whole shelf is out or not tracked: draw this slot low. */
  short?: boolean;
}

/** One color on the rack: its standing spool, sealed spares peeking up behind it, and its label on the lip. */
export const RackTile: React.FC<RackTileProps> = ({ tile, density = "comfortable", selected, tabIndex = 0, onSelect, onFocusTile, buttonRef, short = false }) => {
  const d = RACK_DENSITY[density];
  const spares = Math.max(0, Math.floor(tile.sealedSpares));
  const drawn = Math.min(2, spares);
  const more = spares - drawn;
  const swatch = tile.hex.length >= 7 ? tile.hex.slice(0, 7) : "#888888";
  return (
    <button
      ref={buttonRef}
      type="button"
      className={"fp-rack-tile" + (tile.front.kind === "ghost" ? " is-ghost" : "")}
      aria-label={tileAriaLabel(tile)}
      aria-current={selected ? "true" : undefined}
      title={tileTooltip(tile)}
      tabIndex={tabIndex}
      onClick={() => onSelect?.(tile)}
      onFocus={onFocusTile}
      data-filament-id={tile.filamentId}
    >
      <TileChips tile={tile} />
      <span className="fp-rack-spool">
        <span className="fp-rack-lift">
          {drawn >= 2 && <span className="fp-rack-spare fp-rack-spare-2"><SpoolSide tile={tile} height={d.h} spare /></span>}
          {drawn >= 1 && <span className="fp-rack-spare fp-rack-spare-1"><SpoolSide tile={tile} height={d.h} spare /></span>}
          <span className="fp-rack-front"><SpoolSide tile={tile} height={d.h} lowHeight={short ? SHORT_SHELF[density].h : undefined} /></span>
          {more > 0 && <span className="fp-rack-more" aria-hidden="true">+{more}</span>}
        </span>
        <span className="fp-rack-ring" />
      </span>
      <span className="fp-rack-gap" />
      <span className="fp-rack-label" aria-hidden="true">
        <span className="fp-rack-label-stripe" style={{ background: swatch }} />
        <span className="fp-rack-label-name">{tile.name}</span>
        {density === "comfortable" && tile.labelBrandLine && <span className="fp-rack-label-brand">{tile.labelBrandLine}</span>}
        <span className="fp-rack-label-amount">{labelAmountText(tile)}</span>
        <LabelMarks tile={tile} />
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

export interface FilamentRackProps {
  groups: FilamentRackGroup[];
  density?: ShelfDensity;
  /** filamentId of the selected tile (accent ring). */
  selectedId?: string | null;
  onSelect?: (tile: FilamentTileModel) => void;
  /** Esc on the rack (closes the inspector). */
  onEscape?: () => void;
  /** Accessible name of the rack. */
  label?: string;
}

export const FilamentRack: React.FC<FilamentRackProps> = ({ groups, density = "comfortable", selectedId = null, onSelect, onEscape, label = "Filament shelf" }) => {
  ensureShelfStyles();
  const d = RACK_DENSITY[density];
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host);
  const visible = groups.filter((g) => g.tiles.length > 0);
  const cols = rackColumns(width, density);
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
      className={"fp-fil fp-rack-host" + (density === "compact" ? " fp-fil-compact" : "")}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <div
        className="fp-rack"
        style={{
          width: rackFrameWidth(width, density),
          ["--h" as string]: d.h + "px",
          ["--w" as string]: d.w + "px",
          ["--cell" as string]: d.cell + "px",
          ["--head" as string]: d.head + "px",
          ["--rail" as string]: d.rail + "px",
          ["--lip" as string]: d.lip + "px",
          ["--pad" as string]: d.pad + "px",
          ["--lead" as string]: Math.max(0, Math.floor((rackFrameWidth(width, density) - 2 * d.pad - cols * d.cell) / 2)) + "px",
          ["--title" as string]: d.title + "px",
        }}
      >
        <span className="fp-rack-post fp-rack-post-l" aria-hidden="true"><Hook /></span>
        <span className="fp-rack-post fp-rack-post-r" aria-hidden="true"><Hook /></span>
        <span className="fp-rack-foot fp-rack-foot-l" aria-hidden="true" />
        <span className="fp-rack-foot fp-rack-foot-r" aria-hidden="true" />
        <div className="fp-rack-body">
          {visible.map((g) => (
            <section key={g.id} className="fp-rack-group" aria-label={g.title}>
              <div className="fp-rack-title" aria-hidden="true"><span>{g.title}</span><span className="fp-rack-title-count">{g.tiles.length}</span></div>
              {chunkRows(g.tiles, cols).map((row, ri) => (
                <div key={ri} className={"fp-rack-shelf" + (isShortShelf(row) ? " is-short" : "")} style={isShortShelf(row) ? { ["--h" as string]: SHORT_SHELF[density].h + "px", ["--head" as string]: SHORT_SHELF[density].head + "px" } : undefined}>
                  <div className="fp-rack-rail" aria-hidden="true" />
                  <div className="fp-rack-lip" aria-hidden="true" />
                  <div className="fp-rack-row">
                    {row.map((t) => {
                      const idx = k++;
                      return (
                        <RackTile
                          key={t.filamentId}
                          tile={t}
                          density={density}
                          selected={t.filamentId === selectedId}
                          tabIndex={idx === tabStop ? 0 : -1}
                          onSelect={onSelect}
                          onFocusTile={() => setFocusIndex(idx)}
                          buttonRef={(el) => { buttons.current[idx] = el; }}
                          short={isShortShelf(row)}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
