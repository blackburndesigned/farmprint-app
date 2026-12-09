// Theme tokens for the Filament rack: Light, Dark, and a high-contrast version of each
// (prefers-contrast: more). Kept in TypeScript so the contrast of every text pair can be
// checked in a test; shelfStyles.ts writes them out as CSS variables.

export interface ShelfTokens {
  /** Wire rack: frame posts (light to dark across the post), rails, cross wires, highlight. */
  frame: string;
  frame2: string;
  frameHi: string;
  rail: string;
  rail2: string;
  wire: string;
  /** Front lip that carries the labels: top to bottom, the lit top edge and the lower edge. */
  lip: string;
  lip2: string;
  lipHi: string;
  lipEdge: string;
  /** Soft shadow under the rack and under each lip. */
  floor: string;
  lipShadow: string;
  /** Group name above a shelf (on the app background). */
  title: string;
  /** Spool plastic seen from the side (flange) and its face-on counterpart. */
  sideFlange: string;
  sideFlange2: string;
  sideFlangeEdge: string;
  flangeFill: string;
  flangeEdge: string;
  flangeEdgeWidth: string;
  flangeSheen: string;
  spoolShadow: string;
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
  /** Soft halo around the keyboard focus ring (plain rgba: no color-mix, so older WebKit draws it). */
  focusSoft: string;
}

export const SHELF_TOKENS: Record<"light" | "dark" | "lightContrast" | "darkContrast", ShelfTokens> = {
  light: {
    frame: "#3b3d42",
    frame2: "#17181b",
    frameHi: "rgba(255, 255, 255, 0.28)",
    rail: "#202125",
    rail2: "#5a5d63",
    wire: "rgba(32, 33, 37, 0.42)",
    lip: "#34363b",
    lip2: "#232428",
    lipHi: "rgba(255, 255, 255, 0.22)",
    lipEdge: "rgba(0, 0, 0, 0.55)",
    floor: "rgba(30, 24, 16, 0.22)",
    lipShadow: "rgba(30, 24, 16, 0.30)",
    title: "#66666b",
    sideFlange: "#fbfbfc",
    sideFlange2: "#d3d5d9",
    sideFlangeEdge: "rgba(0, 0, 0, 0.42)",
    flangeFill: "rgba(248, 248, 250, 0.86)",
    flangeEdge: "rgba(0, 0, 0, 0.16)",
    flangeEdgeWidth: "0.7",
    flangeSheen: "rgba(255, 255, 255, 0.55)",
    spoolShadow: "rgba(0, 0, 0, 0.16)",
    hub: "#e9e6df",
    hub2: "#cfcac0",
    hubEdge: "rgba(0, 0, 0, 0.18)",
    hole: "#d8d6d1",
    ghost: "rgba(60, 60, 67, 0.50)",
    paper: "#fbfaf6",
    paperEdge: "rgba(0, 0, 0, 0.18)",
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
    focusSoft: "rgba(10, 132, 255, 0.28)",
  },
  dark: {
    frame: "#8a8d95",
    frame2: "#5b5e65",
    frameHi: "rgba(255, 255, 255, 0.35)",
    rail: "#6b6e76",
    rail2: "#4a4d54",
    wire: "rgba(160, 163, 172, 0.34)",
    lip: "#4a4d54",
    lip2: "#383a40",
    lipHi: "rgba(255, 255, 255, 0.20)",
    lipEdge: "rgba(0, 0, 0, 0.6)",
    floor: "rgba(0, 0, 0, 0.55)",
    lipShadow: "rgba(0, 0, 0, 0.55)",
    title: "#a9abb1",
    sideFlange: "#e4e5e9",
    sideFlange2: "#9fa2aa",
    sideFlangeEdge: "rgba(0, 0, 0, 0.45)",
    flangeFill: "rgba(46, 48, 53, 0.9)",
    flangeEdge: "rgba(255, 255, 255, 0.20)",
    flangeEdgeWidth: "0.7",
    flangeSheen: "rgba(255, 255, 255, 0.22)",
    spoolShadow: "rgba(0, 0, 0, 0.45)",
    hub: "#4a4c52",
    hub2: "#303237",
    hubEdge: "rgba(255, 255, 255, 0.14)",
    hole: "#141518",
    ghost: "rgba(235, 235, 245, 0.42)",
    paper: "#e8e6e0",
    paperEdge: "rgba(0, 0, 0, 0.5)",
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
    focusSoft: "rgba(10, 132, 255, 0.35)",
  },
  lightContrast: {
    frame: "#000000",
    frame2: "#000000",
    frameHi: "rgba(255, 255, 255, 0.4)",
    rail: "#000000",
    rail2: "#000000",
    wire: "rgba(0, 0, 0, 0.6)",
    lip: "#111111",
    lip2: "#000000",
    lipHi: "rgba(255, 255, 255, 0.45)",
    lipEdge: "#000000",
    floor: "rgba(0, 0, 0, 0.3)",
    lipShadow: "rgba(0, 0, 0, 0.4)",
    title: "#1d1d1f",
    sideFlange: "#ffffff",
    sideFlange2: "#e2e2e2",
    sideFlangeEdge: "#000000",
    flangeFill: "rgba(250, 250, 250, 0.9)",
    flangeEdge: "#1d1d1f",
    flangeEdgeWidth: "1.4",
    flangeSheen: "rgba(255, 255, 255, 0.4)",
    spoolShadow: "rgba(0, 0, 0, 0.2)",
    hub: "#f0eee9",
    hub2: "#d8d4cb",
    hubEdge: "#1d1d1f",
    hole: "#c9c6bf",
    ghost: "#3a3a3f",
    paper: "#ffffff",
    paperEdge: "#ffffff",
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
    focusSoft: "rgba(0, 64, 221, 0.3)",
  },
  darkContrast: {
    frame: "#ffffff",
    frame2: "#d6d7da",
    frameHi: "rgba(255, 255, 255, 0.6)",
    rail: "#ffffff",
    rail2: "#c9cacd",
    wire: "rgba(255, 255, 255, 0.55)",
    lip: "#2a2b2f",
    lip2: "#000000",
    lipHi: "rgba(255, 255, 255, 0.6)",
    lipEdge: "#ffffff",
    floor: "rgba(0, 0, 0, 0.7)",
    lipShadow: "rgba(0, 0, 0, 0.7)",
    title: "#ffffff",
    sideFlange: "#ffffff",
    sideFlange2: "#d0d0d0",
    sideFlangeEdge: "#000000",
    flangeFill: "rgba(40, 42, 46, 0.92)",
    flangeEdge: "#ffffff",
    flangeEdgeWidth: "1.4",
    flangeSheen: "rgba(255, 255, 255, 0.18)",
    spoolShadow: "rgba(0, 0, 0, 0.6)",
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
    focusSoft: "rgba(64, 156, 255, 0.4)",
  },
};

/** Text pairs that must read at 4.5:1 or better: [what, text, background]. */
export function shelfTextPairs(t: ShelfTokens): [string, string, string][] {
  return [
    ["label name", t.ink, t.paper],
    ["label brand and grams", t.inkSoft, t.paper],
    ["Low chip", t.lowInk, t.lowBg],
    ["Out chip", t.outInk, t.outBg],
    ["badge", t.badgeInk, t.badgeBg],
  ];
}
