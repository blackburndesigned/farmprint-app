// One filament spool, drawn face-on in SVG in the filament's own color: clear flange, winding
// whose outer radius follows the remaining volume, core and bore, an optional paper label, and
// the sealed (shrink-wrap), ghost (no stock), low and unverified variants. Takes only the
// FilamentTileModel; all numbers and states are computed upstream.
import React, { useId } from "react";
import type { FilamentTileModel } from "../filamentTile";
import { SPOOL, drawnFraction, labelAmountText, scaleAround, spoolDrawing, windScale } from "./spoolArt";
import { ensureShelfStyles } from "./shelfStyles";
import "./filamentShelf.css";

const C = SPOOL.center;

export interface SpoolProps {
  tile: FilamentTileModel;
  /** Edge length in px (default 120, the comfortable shelf size). */
  size?: number;
  /** Paper label on the flange (off by default: the shelf-edge label is the label now). */
  showLabel?: boolean;
  /** Draw as a sealed spare behind the front spool: no label, no chips, no ring. */
  spare?: boolean;
}

/** The drawing alone; place it inside an element with the .fp-fil class. */
export const Spool: React.FC<SpoolProps> = ({ tile, size = 120, showLabel = false, spare = false }) => {
  ensureShelfStyles();
  const raw = useId();
  const id = (k: string) => "fil" + raw.replace(/[^a-zA-Z0-9_-]/g, "") + k;
  const url = (k: string) => "url(#" + id(k) + ")";
  const t = spare ? { ...tile, front: { ...tile.front, kind: "sealed" as const, fillFraction: 1 }, artState: "ok" as const, unverified: false } : tile;
  const d = spoolDrawing(t);
  const ghost = d.kind === "ghost";
  const hasWinding = !ghost && d.rFill > SPOOL.hubR + 0.3;
  const grooveColor = d.groove === "dark" ? "#000000" : "#ffffff";
  const edgeColor = d.edge === "dark" ? "rgba(0,0,0,0.38)" : d.edge === "light" ? "rgba(255,255,255,0.42)" : null;

  return (
    <div className={"fp-fil-spool" + (ghost ? " fp-fil-spool-ghost" : "")} style={{ ["--s" as string]: size + "px" }} data-kind={d.kind} data-state={tile.artState}>
      <svg className="fp-fil-spool-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <defs>
          {/* Winding: deeper toward the core and the outer turns, lifted across the middle. */}
          <radialGradient id={id("wind")} gradientUnits="userSpaceOnUse" cx={C} cy={C} r={SPOOL.windMaxR}>
            <stop offset={SPOOL.hubR / SPOOL.windMaxR} stopColor={d.deep} />
            <stop offset="0.58" stopColor={d.base} />
            <stop offset="0.86" stopColor={d.lift} />
            <stop offset="1" stopColor={d.base} />
          </radialGradient>
          {/* Fine concentric grooves of the wound strand. */}
          <radialGradient id={id("groove")} gradientUnits="userSpaceOnUse" cx={C} cy={C} r="1.15" spreadMethod="repeat">
            <stop offset="0" stopColor={grooveColor} stopOpacity="0" />
            <stop offset="0.5" stopColor={grooveColor} stopOpacity={d.groove === "dark" ? 0.11 : 0.07} />
            <stop offset="1" stopColor={grooveColor} stopOpacity="0" />
          </radialGradient>
          {/* Light falling from the top left across the winding. */}
          <linearGradient id={id("sheen")} x1="0.15" y1="0.05" x2="0.85" y2="0.95">
            <stop offset="0" stopColor="#ffffff" stopOpacity={d.translucent ? 0.42 : 0.26} />
            <stop offset="0.42" stopColor="#ffffff" stopOpacity="0.04" />
            <stop offset="0.62" stopColor="#000000" stopOpacity="0" />
            <stop offset="1" stopColor="#000000" stopOpacity="0.16" />
          </linearGradient>
          {/* Clear plastic flange catching the light. */}
          <linearGradient id={id("flange")} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: "var(--fil-flange-sheen)" }} />
            <stop offset="0.38" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={id("hub")} cx="0.42" cy="0.38" r="0.7">
            <stop offset="0" style={{ stopColor: "var(--fil-hub)" }} />
            <stop offset="1" style={{ stopColor: "var(--fil-hub2)" }} />
          </radialGradient>
          <radialGradient id={id("hole")} cx="0.5" cy="0.42" r="0.6">
            <stop offset="0.6" stopColor="#000000" stopOpacity="0" />
            <stop offset="1" stopColor="#000000" stopOpacity="0.35" />
          </radialGradient>
          {/* Shrink wrap: one soft specular band and a bright rim. */}
          <linearGradient id={id("wrap")} x1="0.1" y1="0" x2="0.9" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.30" />
            <stop offset="0.26" stopColor="#ffffff" stopOpacity="0.05" />
            <stop offset="0.33" stopColor="#ffffff" stopOpacity="0.38" />
            <stop offset="0.4" stopColor="#ffffff" stopOpacity="0.04" />
            <stop offset="0.75" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.12" />
          </linearGradient>
          <pattern id={id("checker")} width="5" height="5" patternUnits="userSpaceOnUse">
            <rect width="5" height="5" fill="#eef1f5" />
            <rect width="2.5" height="2.5" fill="#d6dce4" />
            <rect x="2.5" y="2.5" width="2.5" height="2.5" fill="#d6dce4" />
          </pattern>
        </defs>

        {ghost ? (
          <>
            <circle className="fp-fil-flange-ghost" cx={C} cy={C} r={SPOOL.flangeR - 0.5} />
            <circle className="fp-fil-ghost-line" cx={C} cy={C} r={SPOOL.hubR} />
            <circle className="fp-fil-ghost-line" cx={C} cy={C} r={SPOOL.holeR} />
          </>
        ) : (
          <>
            <circle className="fp-fil-flange" cx={C} cy={C} r={SPOOL.flangeR} />
            {/* Molded step where the flange meets the barrel. */}
            <circle cx={C} cy={C} r={SPOOL.windMaxR + 1.6} fill="none" style={{ stroke: "var(--fil-flange-edge)" }} strokeWidth="0.35" opacity="0.7" />
            {/* The winding is drawn full and scaled around the center: a CSS transform, so the fill animates in WebKit too. */}
            <g className="fp-fil-wind" style={{ transform: scaleAround(hasWinding ? windScale(drawnFraction(t)) : 0, C, C, "xy") }}>
              {d.translucent && <circle cx={C} cy={C} r={SPOOL.windMaxR} fill={url("checker")} />}
              <circle cx={C} cy={C} r={SPOOL.windMaxR} fill={url("wind")} opacity={d.alpha} />
              <circle cx={C} cy={C} r={SPOOL.windMaxR} fill={url("groove")} />
              <circle cx={C} cy={C} r={SPOOL.windMaxR} fill={url("sheen")} />
              <circle
                cx={C} cy={C} r={SPOOL.windMaxR} fill="none"
                stroke={d.dottedEdge ? (d.edge === "light" ? "rgba(255,255,255,0.75)" : d.rim) : d.rim}
                strokeOpacity={d.dottedEdge ? 0.9 : 0.55}
                strokeWidth={d.dottedEdge ? 1.3 : 0.9}
                strokeDasharray={d.dottedEdge ? "0.01 2.6" : undefined}
                strokeLinecap="round"
                vectorEffect={d.dottedEdge ? undefined : "non-scaling-stroke"}
              />
              {edgeColor && !d.dottedEdge && <circle cx={C} cy={C} r={SPOOL.windMaxR - 0.4} fill="none" stroke={edgeColor} strokeWidth="0.6" vectorEffect="non-scaling-stroke" />}
            </g>
            {/* Core and bore. */}
            <circle cx={C} cy={C} r={SPOOL.hubR} fill={url("hub")} />
            <circle className="fp-fil-hub-edge" cx={C} cy={C} r={SPOOL.hubR} />
            <circle cx={C} cy={C} r={SPOOL.hubR - 3.2} fill="none" stroke="#000000" strokeOpacity="0.08" strokeWidth="0.5" />
            <circle className="fp-fil-hole" cx={C} cy={C} r={SPOOL.holeR} />
            <circle cx={C} cy={C} r={SPOOL.holeR} fill={url("hole")} />
            <circle className="fp-fil-hub-edge" cx={C} cy={C} r={SPOOL.holeR} />
            {/* Front of the clear flange. */}
            <circle cx={C} cy={C} r={SPOOL.flangeR} fill={url("flange")} pointerEvents="none" />
            <circle cx={C} cy={C} r={SPOOL.flangeR - 0.9} fill="none" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="0.5" />
            {d.kind === "sealed" && (
              <>
                <circle cx={C} cy={C} r={SPOOL.flangeR + 0.3} fill={url("wrap")} />
                <circle cx={C} cy={C} r={SPOOL.flangeR - 0.2} fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="0.7" />
              </>
            )}
          </>
        )}
        {!spare && d.lowRing && <circle className="fp-fil-low-ring" cx={C} cy={C} r={SPOOL.flangeR + 0.9} />}
      </svg>
      {!spare && showLabel && (
        <div className="fp-fil-label">
          {tile.labelBrandLine && <div className="fp-fil-label-brand">{tile.labelBrandLine}</div>}
          <div className="fp-fil-label-name">{tile.name}</div>
          <div className="fp-fil-label-amount">{labelAmountText(tile)}</div>
        </div>
      )}
    </div>
  );
};
