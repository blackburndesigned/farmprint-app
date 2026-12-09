// A filament spool standing on a shelf, seen from the front (edge-on): two thin flanges and the
// filament band between them, shaded like a cylinder. The band's height follows the remaining
// volume, so the flange rims stand taller than the winding and an empty spool shows only the
// flanges and the hub. Takes only the FilamentTileModel.
import React, { useId } from "react";
import type { FilamentTileModel } from "../filamentTile";
import { SIDE, bandScale, scaleAround, shade, sideBand, spoolDrawing } from "./spoolArt";
import { ensureShelfStyles } from "./shelfStyles";
import "./filamentShelf.css";

export interface SpoolSideProps {
  tile: FilamentTileModel;
  /** Height in px; the width follows (1 : 2). Default 120, the comfortable rack size. */
  height?: number;
  /** A sealed spare standing behind the front spool: a full sealed roll, no state marks. */
  spare?: boolean;
  /** Ghost only: draw a low dashed outline this many px tall (a short shelf), as wide as a normal spool. */
  lowHeight?: number;
}

const W = SIDE.w;
const H = SIDE.h;
const T = SIDE.flangeT;

/** The drawing alone; place it inside an element with the .fp-fil class (FilamentRack does). */
export const SpoolSide: React.FC<SpoolSideProps> = ({ tile, height = 120, spare = false, lowHeight }) => {
  ensureShelfStyles();
  const raw = useId();
  const id = (k: string) => "fs" + raw.replace(/[^a-zA-Z0-9_-]/g, "") + k;
  const url = (k: string) => "url(#" + id(k) + ")";
  const t = spare ? { ...tile, front: { ...tile.front, kind: "sealed" as const, fillFraction: 1 }, artState: "ok" as const, unverified: false } : tile;
  const d = spoolDrawing(t);
  const ghost = d.kind === "ghost";
  const drawn = d.kind === "sealed" ? 1 : d.kind === "ghost" ? 0 : t.front.fillFraction;
  const band = sideBand(drawn);
  const hubTop = H / 2 - SIDE.hubHalf;
  const hasWinding = !ghost && band.height > 2 * SIDE.hubHalf + 0.6;
  const x0 = T - 0.4;
  const bw = W - 2 * T + 0.8;
  const edgeLine = d.edge === "dark" ? "rgba(0,0,0,0.4)" : d.edge === "light" ? "rgba(255,255,255,0.5)" : null;
  const sheenW = d.translucent ? 0.5 : 0.34;

  if (ghost && lowHeight) {
    const w = (height * W) / H;
    const vh = (lowHeight / w) * W;
    return (
      <svg className="fp-fil-side fp-fil-side-ghost" viewBox={"0 0 " + W + " " + vh} width={w} height={lowHeight} aria-hidden="true" focusable="false" data-kind="ghost">
        <rect className="fp-fil-side-ghost-line" x="0.6" y="0.6" width={W - 1.2} height={vh - 1.2} rx="2.2" />
        <line className="fp-fil-side-ghost-line" x1={T} x2={T} y1="2.5" y2={vh - 2.5} />
        <line className="fp-fil-side-ghost-line" x1={W - T} x2={W - T} y1="2.5" y2={vh - 2.5} />
        <rect className="fp-fil-side-ghost-line" x={T} y={vh / 2 - vh * 0.17} width={W - 2 * T} height={vh * 0.34} />
      </svg>
    );
  }
  return (
    <svg
      className={"fp-fil-side" + (ghost ? " fp-fil-side-ghost" : "")}
      viewBox={"0 0 " + W + " " + H}
      width={(height * W) / H}
      height={height}
      aria-hidden="true"
      focusable="false"
      data-kind={d.kind}
    >
      <defs>
        {/* Cylinder shading across the band: dark edges, a soft highlight a third of the way down. */}
        <linearGradient id={id("band")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={shade(d.base, -0.42)} />
          <stop offset="0.12" stopColor={shade(d.base, -0.16)} />
          <stop offset="0.3" stopColor={d.lift} />
          <stop offset="0.5" stopColor={d.base} />
          <stop offset="0.82" stopColor={shade(d.base, -0.2)} />
          <stop offset="1" stopColor={shade(d.base, -0.46)} />
        </linearGradient>
        <linearGradient id={id("hl")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.12" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.27" stopColor="#ffffff" stopOpacity={sheenW} />
          <stop offset="0.4" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.86" stopColor="#000000" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={id("aoL")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000000" stopOpacity="0.22" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id("aoR")} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#000000" stopOpacity="0.22" />
          <stop offset="1" stopColor="#000000" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id("fl")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--fil-side-flange)" }} />
          <stop offset="1" style={{ stopColor: "var(--fil-side-flange2)" }} />
        </linearGradient>
        <linearGradient id={id("hub")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--fil-hub)" }} />
          <stop offset="1" style={{ stopColor: "var(--fil-hub2)" }} />
        </linearGradient>
        <linearGradient id={id("wrap")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.4" />
          <stop offset="0.3" stopColor="#ffffff" stopOpacity="0.07" />
          <stop offset="0.38" stopColor="#ffffff" stopOpacity="0.34" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.04" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.14" />
        </linearGradient>
        <pattern id={id("checker")} width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="4" fill="#eef1f5" />
          <rect width="2" height="2" fill="#d2d8e0" />
          <rect x="2" y="2" width="2" height="2" fill="#d2d8e0" />
        </pattern>
      </defs>

      {ghost ? (
        <>
          <rect className="fp-fil-side-ghost-line" x="0.6" y="0.6" width={W - 1.2} height={H - 1.2} rx="2.2" />
          <line className="fp-fil-side-ghost-line" x1={T} x2={T} y1="3" y2={H - 3} />
          <line className="fp-fil-side-ghost-line" x1={W - T} x2={W - T} y1="3" y2={H - 3} />
          <rect className="fp-fil-side-ghost-line" x={T} y={hubTop} width={W - 2 * T} height={2 * SIDE.hubHalf} />
        </>
      ) : (
        <>
          {/* Core between the flanges: all that shows on an empty spool. */}
          <rect x={x0} y={hubTop} width={bw} height={2 * SIDE.hubHalf} fill={url("hub")} />
          <rect x={x0} y={hubTop} width={bw} height={2 * SIDE.hubHalf} fill="none" style={{ stroke: "var(--fil-hub-edge)" }} strokeWidth="0.4" />
          {/* The band is drawn at full height and scaled around the hub: a CSS transform, so the fill animates in WebKit too. */}
          <g className="fp-fil-band" style={{ transform: scaleAround(hasWinding ? bandScale(drawn) : 0, W / 2, H / 2, "y") }}>
            {(() => {
              const top = H / 2 - SIDE.windHalf;
              const hgt = 2 * SIDE.windHalf;
              return (
                <>
                  {d.translucent && <rect x={x0} y={top} width={bw} height={hgt} fill={url("checker")} />}
                  <rect x={x0} y={top} width={bw} height={hgt} fill={url("band")} opacity={d.alpha} />
                  <rect x={x0} y={top} width={bw} height={hgt} fill={url("hl")} />
                  <rect x={x0} y={top} width={2.2} height={hgt} fill={url("aoL")} />
                  <rect x={x0 + bw - 2.2} y={top} width={2.2} height={hgt} fill={url("aoR")} />
                  <rect x={x0} y={top} width={bw} height={hgt} fill="none" stroke={d.rim} strokeOpacity="0.5" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
                  {edgeLine && !d.dottedEdge && (
                    <>
                      <line x1={x0} x2={x0 + bw} y1={top + 0.3} y2={top + 0.3} stroke={edgeLine} strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
                      <line x1={x0} x2={x0 + bw} y1={top + hgt - 0.3} y2={top + hgt - 0.3} stroke={edgeLine} strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
                    </>
                  )}
                  {d.dottedEdge && (
                    <>
                      <line x1={x0 + 1} x2={x0 + bw - 1} y1={top + 0.2} y2={top + 0.2} stroke="rgba(255,255,255,0.9)" strokeWidth="1.1" strokeDasharray="0.01 2.4" strokeLinecap="round" />
                      <line x1={x0 + 1} x2={x0 + bw - 1} y1={top + hgt - 0.2} y2={top + hgt - 0.2} stroke="rgba(0,0,0,0.55)" strokeWidth="1.1" strokeDasharray="0.01 2.4" strokeLinecap="round" />
                    </>
                  )}
                </>
              );
            })()}
          </g>
          {/* The two flanges: light plastic, a touch taller than a full winding. */}
          <rect x="0" y="0" width={T} height={H} rx="1.3" fill={url("fl")} />
          <rect x={W - T} y="0" width={T} height={H} rx="1.3" fill={url("fl")} />
          <rect x="0" y="0" width={T} height={H} rx="1.3" fill="none" style={{ stroke: "var(--fil-side-flange-edge)" }} strokeWidth="0.45" />
          <rect x={W - T} y="0" width={T} height={H} rx="1.3" fill="none" style={{ stroke: "var(--fil-side-flange-edge)" }} strokeWidth="0.45" />
          <rect x="0.5" y="0.7" width="0.9" height={H - 1.4} rx="0.45" fill="#ffffff" opacity="0.6" />
          <rect x={W - T + 0.5} y="0.7" width="0.9" height={H - 1.4} rx="0.45" fill="#ffffff" opacity="0.45" />
          {d.kind === "sealed" && (
            <>
              <rect x="0" y="0" width={W} height={H} rx="2" fill={url("wrap")} />
              <rect x="0.4" y="0.4" width={W - 0.8} height={H - 0.8} rx="1.8" fill="none" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="0.6" />
            </>
          )}
        </>
      )}
      {!spare && d.lowRing && <rect className="fp-fil-side-low" x="-0.8" y="-0.8" width={W + 1.6} height={H + 1.6} rx="2.6" />}
    </svg>
  );
};
