import React from "react";
import type { FilamentTileModel } from "../../filamentTile";
import { ensureShelfStyles } from "../../filament/shelfStyles";
import { statusPillTitle } from "../../filamentTileBuilder";
import "../../filament/filamentShelf.css";
import "./filament.css";

const DownArrow = () => (
  <svg viewBox="0 0 10 10" aria-hidden="true">
    <path d="M5 1.5v6M2.2 5 5 7.8 7.8 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * Stock status pill: "Low", "Short 140 g" or "Out", drawn with the rack's chip colors so it
 * reads the same everywhere (Filament list, library sheet, Parts to Print). Nothing for OK or
 * Not tracked. Text and an icon carry the state, never color alone.
 */
export const FilamentStatusPill: React.FC<{
  tile: Pick<FilamentTileModel, "status" | "statusText" | "onHandGrams" | "neededGrams" | "thresholdGrams"> | null | undefined;
  title?: string;
}> = ({ tile, title }) => {
  if (!tile || !tile.statusText || tile.status === "ok" || tile.status === "untracked") return null;
  ensureShelfStyles();
  const low = tile.status === "low" || tile.status === "short";
  return (
    <span className="fp-fil fp-fil-pill" title={title ?? statusPillTitle(tile)}>
      <span className={"fp-fil-chip " + (low ? "fp-fil-chip-low" : "fp-fil-chip-out")}>
        {low && <DownArrow />}
        {tile.statusText}
      </span>
    </span>
  );
};
