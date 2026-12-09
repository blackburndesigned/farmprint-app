// Theme tokens for the Filament shelf: Light, Dark, and a high-contrast version of each
// (prefers-contrast: more). Kept in TypeScript so the contrast of every text pair can be
// checked in a test; shelfStyles.ts writes them out as CSS variables.

export interface ShelfTokens {
  /** Board top surface, back to front. */
  boardTop: string;
  boardTop2: string;
  /** Front rim of the board, top to bottom, and its hairlines. */
  rim: string;
  rim2: string;
  rimHighlight: string;
  rimEdge: string;
  /** Engraved group name on the rim (text on `rim`). */
  rimInk: string;
  rimInkShadow: string;
  /** Soft shadow under the board and contact shadow under each spool. */
  boardShadow: string;
  contact: string;
  spoolShadow: string;
  /** Clear side plate of the spool. */
  flangeFill: string;
  flangeEdge: string;
  flangeEdgeWidth: string;
  flangeSheen: string;
  /** Core and bore. */
  hub: string;
  hub2: string;
  hubEdge: string;
  hole: string;
  /** Ghost spool (no stock) outline. */
  ghost: string;
  /** Paper label. */
  paper: string;
  paperEdge: string;
  ink: string;
  inkSoft: string;
  /** Low / Short ring and chip. */
  lowRing: string;
  lowBg: string;
  lowInk: string;
  lowEdge: string;
  /** Out chip. */
  outBg: string;
  outInk: string;
  outEdge: string;
  /** "?" (not weighed yet) badge and the loaded-on-a-printer chip. */
  badgeBg: string;
  badgeInk: string;
  badgeEdge: string;
  /** Selection and keyboard focus ring. */
  focus: string;
}

export const SHELF_TOKENS: Record<"light" | "dark" | "lightContrast" | "darkContrast", ShelfTokens> = {
  light: {
    boardTop: "#f4f3f0",
    boardTop2: "#e7e5e0",
    rim: "#e1dfda",
    rim2: "#d5d2cc",
    rimHighlight: "rgba(255, 255, 255, 0.85)",
    rimEdge: "rgba(0, 0, 0, 0.10)",
    rimInk: "#57554f",
    rimInkShadow: "rgba(255, 255, 255, 0.7)",
    boardShadow: "rgba(40, 32, 20, 0.22)",
    contact: "rgba(30, 24, 16, 0.30)",
    spoolShadow: "rgba(0, 0, 0, 0.16)",
    flangeFill: "rgba(248, 248, 250, 0.86)",
    flangeEdge: "rgba(0, 0, 0, 0.16)",
    flangeEdgeWidth: "0.7",
    flangeSheen: "rgba(255, 255, 255, 0.55)",
    hub: "#e9e6df",
    hub2: "#cfcac0",
    hubEdge: "rgba(0, 0, 0, 0.18)",
    hole: "#d8d6d1",
    ghost: "rgba(60, 60, 67, 0.42)",
    paper: "#fbfaf6",
    paperEdge: "rgba(0, 0, 0, 0.10)",
    ink: "#1d1d1f",
    inkSoft: "#5e5e63",
    lowRing: "#d99a00",
    lowBg: "#fff3d1",
    lowInk: "#714a00",
    lowEdge: "rgba(180, 120, 0, 0.35)",
    outBg: "#ececef",
    outInk: "#3a3a3f",
    outEdge: "rgba(0, 0, 0, 0.10)",
    badgeBg: "#ffffff",
    badgeInk: "#3a3a3f",
    badgeEdge: "rgba(0, 0, 0, 0.14)",
    focus: "#0a84ff",
  },
  dark: {
    boardTop: "#3a3c41",
    boardTop2: "#2d2f33",
    rim: "#26282c",
    rim2: "#1e2023",
    rimHighlight: "rgba(255, 255, 255, 0.10)",
    rimEdge: "rgba(0, 0, 0, 0.5)",
    rimInk: "#a9abb1",
    rimInkShadow: "rgba(0, 0, 0, 0.6)",
    boardShadow: "rgba(0, 0, 0, 0.55)",
    contact: "rgba(0, 0, 0, 0.55)",
    spoolShadow: "rgba(0, 0, 0, 0.45)",
    flangeFill: "rgba(46, 48, 53, 0.9)",
    flangeEdge: "rgba(255, 255, 255, 0.20)",
    flangeEdgeWidth: "0.7",
    flangeSheen: "rgba(255, 255, 255, 0.22)",
    hub: "#4a4c52",
    hub2: "#303237",
    hubEdge: "rgba(255, 255, 255, 0.14)",
    hole: "#141518",
    ghost: "rgba(235, 235, 245, 0.34)",
    paper: "#e8e6e0",
    paperEdge: "rgba(0, 0, 0, 0.35)",
    ink: "#1d1d1f",
    inkSoft: "#4f4f54",
    lowRing: "#ffc533",
    lowBg: "#3b300f",
    lowInk: "#ffd66b",
    lowEdge: "rgba(255, 197, 51, 0.35)",
    outBg: "#2e3034",
    outInk: "#d8d9dd",
    outEdge: "rgba(255, 255, 255, 0.12)",
    badgeBg: "#2e3034",
    badgeInk: "#e6e7ea",
    badgeEdge: "rgba(255, 255, 255, 0.16)",
    focus: "#0a84ff",
  },
  lightContrast: {
    boardTop: "#f4f3f0",
    boardTop2: "#e2e0db",
    rim: "#d9d6d0",
    rim2: "#cfccc5",
    rimHighlight: "rgba(255, 255, 255, 0.9)",
    rimEdge: "#1d1d1f",
    rimInk: "#1d1d1f",
    rimInkShadow: "transparent",
    boardShadow: "rgba(0, 0, 0, 0.3)",
    contact: "rgba(0, 0, 0, 0.35)",
    spoolShadow: "rgba(0, 0, 0, 0.2)",
    flangeFill: "rgba(250, 250, 250, 0.9)",
    flangeEdge: "#1d1d1f",
    flangeEdgeWidth: "1.4",
    flangeSheen: "rgba(255, 255, 255, 0.4)",
    hub: "#f0eee9",
    hub2: "#d8d4cb",
    hubEdge: "#1d1d1f",
    hole: "#c9c6bf",
    ghost: "#3a3a3f",
    paper: "#ffffff",
    paperEdge: "#1d1d1f",
    ink: "#000000",
    inkSoft: "#2c2c30",
    lowRing: "#a86f00",
    lowBg: "#fff3d1",
    lowInk: "#4d3200",
    lowEdge: "#4d3200",
    outBg: "#ffffff",
    outInk: "#000000",
    outEdge: "#000000",
    badgeBg: "#ffffff",
    badgeInk: "#000000",
    badgeEdge: "#000000",
    focus: "#0040dd",
  },
  darkContrast: {
    boardTop: "#45474d",
    boardTop2: "#35373c",
    rim: "#1b1c1f",
    rim2: "#141517",
    rimHighlight: "rgba(255, 255, 255, 0.35)",
    rimEdge: "#ffffff",
    rimInk: "#ffffff",
    rimInkShadow: "transparent",
    boardShadow: "rgba(0, 0, 0, 0.7)",
    contact: "rgba(0, 0, 0, 0.7)",
    spoolShadow: "rgba(0, 0, 0, 0.6)",
    flangeFill: "rgba(40, 42, 46, 0.92)",
    flangeEdge: "#ffffff",
    flangeEdgeWidth: "1.4",
    flangeSheen: "rgba(255, 255, 255, 0.18)",
    hub: "#55575d",
    hub2: "#3a3c41",
    hubEdge: "#ffffff",
    hole: "#000000",
    ghost: "#e6e7ea",
    paper: "#ffffff",
    paperEdge: "#ffffff",
    ink: "#000000",
    inkSoft: "#2c2c30",
    lowRing: "#ffd60a",
    lowBg: "#000000",
    lowInk: "#ffd60a",
    lowEdge: "#ffd60a",
    outBg: "#000000",
    outInk: "#ffffff",
    outEdge: "#ffffff",
    badgeBg: "#000000",
    badgeInk: "#ffffff",
    badgeEdge: "#ffffff",
    focus: "#409cff",
  },
};

/** Text pairs that must read at 4.5:1 or better: [what, text, background]. */
export function shelfTextPairs(t: ShelfTokens): [string, string, string][] {
  return [
    ["label name", t.ink, t.paper],
    ["label brand and grams", t.inkSoft, t.paper],
    ["rim group name", t.rimInk, t.rim],
    ["rim group name (lower rim)", t.rimInk, t.rim2],
    ["Low chip", t.lowInk, t.lowBg],
    ["Out chip", t.outInk, t.outBg],
    ["badge", t.badgeInk, t.badgeBg],
  ];
}
