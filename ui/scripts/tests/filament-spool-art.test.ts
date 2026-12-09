// Filament rack art: the fill radius (face-on) and band height (standing spool) follow remaining
// volume, the drawing plan for each sample state, rack layout, label and chip text contrast in every
// theme, and the reduced-motion rules.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { SAMPLE_FILAMENT_TILES } from "../../src/filamentTile";
import { RACK_DENSITY, SIDE, SPOOL, chunkRows, contrastRatio, drawnFraction, edgeTone, fillRadius, labelAmountText, isShortShelf, rackColumns, rackFrameWidth, RACK_MAX_WIDTH, bandScale, windScale, scaleAround, sideBand, tileAriaLabel, tileMarks, spoolDrawing, tileTooltip } from "../../src/filament/spoolArt";
import { SHELF_TOKENS, shelfTextPairs } from "../../src/filament/shelfTokens";
import { check, done } from "./check";

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const area = (r: number) => Math.PI * (r * r - SPOOL.hubR * SPOOL.hubR);
const full = area(SPOOL.windMaxR);

// Fill radius
check(near(fillRadius(0), SPOOL.hubR), "empty roll: winding sits on the hub");
check(near(fillRadius(1), SPOOL.windMaxR), "full roll: winding at the outer radius");
check(near(fillRadius(null), SPOOL.windMaxR), "unknown size: drawn full");
check(near(area(fillRadius(0.5)) / full, 0.5), "half the filament = half the annulus area (not half the radius)");
for (const f of [0.05, 0.12, 0.33, 0.75, 0.9]) check(near(area(fillRadius(f)) / full, f, 1e-9), "area ratio " + f, true);
check(fillRadius(0.5) > (SPOOL.hubR + SPOOL.windMaxR) / 2, "half full looks more than half way out (volume, not radius)");
check(near(fillRadius(-0.2), SPOOL.hubR) && near(fillRadius(1.7), SPOOL.windMaxR), "fractions are clamped to 0..1");
check(near(fillRadius(Number.NaN), SPOOL.hubR), "junk counts as empty");
let mono = true;
for (let i = 1; i <= 100; i++) if (fillRadius(i / 100) <= fillRadius((i - 1) / 100)) mono = false;
check(mono, "radius grows with every added percent");
check(near(fillRadius(0.5, 10, 20), Math.sqrt(250)), "custom hub and outer radius");

// Drawing plan per sample state
const S = SAMPLE_FILAMENT_TILES;
check(spoolDrawing(S.ok).kind === "open" && near(spoolDrawing(S.ok).rFill, fillRadius(0.52)), "ok: open spool at its fill");
check(spoolDrawing(S.low).lowRing && spoolDrawing(S.short).lowRing, "low and short: amber ring");
check(!spoolDrawing(S.ok).lowRing && !spoolDrawing(S.out).lowRing, "ok and out: no amber ring");
check(spoolDrawing(S.out).kind === "ghost" && near(spoolDrawing(S.out).rFill, SPOOL.hubR), "out: ghost with no winding");
check(spoolDrawing(S.sealedOnly).kind === "sealed" && near(spoolDrawing(S.sealedOnly).rFill, SPOOL.windMaxR), "sealed: full roll with wrap");
check(spoolDrawing(S.unknownSize).dottedEdge && near(spoolDrawing(S.unknownSize).rFill, SPOOL.windMaxR), "unknown size: full ring, dotted edge");
check(!spoolDrawing(S.ok).dottedEdge && !spoolDrawing(S.sealedOnly).dottedEdge, "known size: solid edge");
check(spoolDrawing(S.unverified).unverified && !spoolDrawing(S.ok).unverified, "unverified flag passes through");
const clear = spoolDrawing(S.translucent);
check(clear.translucent && clear.alpha > 0 && clear.alpha < 1, "translucent: see-through winding over a checker");
check(spoolDrawing(S.ok).alpha === 1, "opaque filament: opaque winding");
check(edgeTone("#FFFFFF") === "dark" && edgeTone("#F3F0E8") === "dark", "very light filament gets a dark hairline");
check(edgeTone("#000000") === "light" && edgeTone("#111111") === "light", "very dark filament gets a light hairline");
check(edgeTone("#E8663A") === null, "mid colors get no hairline");
check(spoolDrawing({ ...S.ok, hex: "#111111" }).groove === "light", "grooves on near-black filament are light");

// Label text
check(labelAmountText(S.ok) === "1,520 g", "label shows on hand in whole grams");
check(labelAmountText({ ...S.ok, onHandGrams: 519.6 }) === "520 g", "grams round");
check(labelAmountText(S.out) === "Out of stock", "out: label says so");
check(labelAmountText(S.untracked) === "Not tracked", "untracked: label says so");
check(tileTooltip(S.short).includes("Short 150 g") && tileTooltip(S.short).includes(S.short.name), "tooltip carries name and status");
check(!tileTooltip(S.untracked).includes("Not weighed"), "untracked tooltip has no trust line");

// Standing (side-view) spool: the band is centered on the hub and its height follows the volume
const bandArea = (b: { height: number }) => (b.height / 2) ** 2 - SIDE.hubHalf ** 2; // grows with r², like the annulus
const fullBand = sideBand(1);
check(near(fullBand.height, 2 * SIDE.windHalf) && near(fullBand.top, SIDE.flangeHalf - SIDE.windHalf), "full roll: band at its full height, centered");
check(fullBand.height < SIDE.h, "flange rims stand taller than a full winding");
check(near(sideBand(0).height, 2 * SIDE.hubHalf) && near(sideBand(0).top, SIDE.flangeHalf - SIDE.hubHalf), "empty roll: band is only the hub's height");
check(near(sideBand(null).height, fullBand.height), "unknown size: full band");
check(near(bandArea(sideBand(0.5)) / bandArea(sideBand(1)), 0.5), "half the filament = half the band's volume (not half the height)");
for (const f of [0.1, 0.25, 0.4, 0.75, 0.9]) check(near(bandArea(sideBand(f)) / bandArea(fullBand), f, 1e-9), "band volume ratio " + f, true);
let sideMono = true;
for (let n = 1; n <= 100; n++) if (sideBand(n / 100).height <= sideBand((n - 1) / 100).height) sideMono = false;
check(sideMono, "band grows with every added percent");
check(near(sideBand(0.3).top + sideBand(0.3).height / 2, SIDE.flangeHalf), "band stays centered on the hub at any fill");
check(near(sideBand(-1).height, sideBand(0).height) && near(sideBand(9).height, fullBand.height), "side fractions are clamped to 0..1");
check(near(sideBand(0.52).height / 2, fillRadius(0.52) * (SIDE.flangeHalf / SPOOL.flangeR)), "side band = face-on radius scaled to the flange");
check(drawnFraction(S.sealedOnly) === 1 && drawnFraction(S.out) === 0 && drawnFraction(S.unknownSize) === null && drawnFraction(S.ok) === 0.52, "drawn fraction: sealed full, ghost empty, unknown null");

// Fill animation is a transform: scales match the drawn size
check(near(bandScale(1), 1) && near(bandScale(null), 1), "full roll: band scale 1");
check(near(bandScale(0), (2 * SIDE.hubHalf) / (2 * SIDE.windHalf)), "empty roll: band scale = hub height over full height");
check(near(bandScale(0.5) * 2 * SIDE.windHalf, sideBand(0.5).height), "band scale reproduces the band height");
check(near(windScale(1), 1) && near(windScale(0.5) * SPOOL.windMaxR, fillRadius(0.5)), "winding scale reproduces the fill radius");
check(scaleAround(0.5, 25, 50, "y") === "translate(25px, 50px) scaleY(0.5000) translate(-25px, -50px)", "scaleAround is translate · scale · translate (no transform-origin needed)");
check(scaleAround(0, 25, 50, "y").includes("scaleY(0.0010)") && scaleAround(5, 50, 50, "xy").includes("scale(1.0000)"), "scale is clamped to a drawable range");

// Rack layout: shelves grow to the container width and wrap by it
const cd = RACK_DENSITY.comfortable;
check(rackColumns(0, "comfortable") === 1, "unmeasured width: one column");
check(rackColumns(1200, "comfortable") === Math.floor((1200 - 2 * cd.pad) / cd.cell), "columns fill the container width");
check(rackColumns(1200, "comfortable") > 12, "a wide window is not capped at a dozen spools per shelf");
check(rackColumns(2000, "compact") > rackColumns(2000, "comfortable"), "compact packs more spools per shelf");
check(rackFrameWidth(1200, "comfortable") === 1200, "the rack frame spans the container");
check(rackFrameWidth(9000, "comfortable") === RACK_MAX_WIDTH, "only an extremely wide window caps the rack");
check(rackColumns(2 * cd.pad + cd.cell, "comfortable") === 1 && rackColumns(2 * cd.pad + 2 * cd.cell, "comfortable") === 2, "columns follow cell width");
check(JSON.stringify(chunkRows([1, 2, 3, 4, 5], 2)) === "[[1,2],[3,4],[5]]", "rows wrap onto new shelves");
check(RACK_DENSITY.compact.cell - RACK_DENSITY.compact.w <= 4, "compact: spools packed nearly touching");
check(RACK_DENSITY.comfortable.lip >= 56 && RACK_DENSITY.compact.lip >= 36, "lip is tall enough for the label in both densities");

// A shelf where every spool is out or not tracked stands low; a mixed shelf keeps full height
check(isShortShelf([S.out, S.untracked]) && isShortShelf([S.out]), "all out or untracked: short shelf");
check(!isShortShelf([S.out, S.ok]) && !isShortShelf([]), "a mixed or empty shelf is a normal shelf");

// One chip above a spool, ranked Out > Short > Low > ? > printer; the rest move to the label
const m = (over: Partial<typeof S.ok>) => tileMarks({ ...S.ok, loaded: false, unverified: false, ...over });
check(m({ status: "out", unverified: true, loaded: true }).chip === "out" && m({ status: "out", unverified: true, loaded: true }).labelMarks.join() === "unverified,loaded", "Out wins; ? and printer go to the label");
check(m({ status: "short", unverified: true }).chip === "short" && m({ status: "short", unverified: true }).labelMarks.join() === "unverified", "Short beats ?");
check(m({ status: "low", loaded: true }).chip === "low" && m({ status: "low", loaded: true }).labelMarks.join() === "loaded", "Low beats the printer");
check(m({ unverified: true, loaded: true }).chip === "unverified" && m({ unverified: true, loaded: true }).labelMarks.join() === "loaded", "? beats the printer");
check(m({ loaded: true }).chip === "loaded" && m({ loaded: true }).labelMarks.length === 0, "printer alone is the chip");
check(m({}).chip === null && m({}).labelMarks.length === 0, "nothing to show: no chip, no marks");
check(m({ status: "untracked", unverified: true }).chip === null, "untracked never shows ?");
check(S.short.status === "short" && tileMarks(S.short).chip === "short", "short sample shows the Short chip");
check(tileAriaLabel({ ...S.ok, loaded: true, unverified: true }).endsWith("not weighed yet, loaded on a printer"), "accessible name carries the marks");
check(tileAriaLabel({ ...S.ok, loaded: false }) === S.ok.accessibleName, "no marks: the model's name is unchanged");
check(tileTooltip({ ...S.ok, loaded: true }).includes("Loaded on a printer"), "tooltip says it is loaded");

// Contrast: every text pair at 4.5:1 in every theme
for (const [theme, tokens] of Object.entries(SHELF_TOKENS)) {
  for (const [what, ink, bg] of shelfTextPairs(tokens)) {
    const ratio = contrastRatio(ink, bg);
    check(ratio >= 4.5, theme + ": " + what + " " + ratio.toFixed(2) + ":1");
  }
}
// Group names sit on the app background (index.css / theme.css tokens)
const APP_BG = { light: ["#f2f2f7", SHELF_TOKENS.light], dark: ["#0b0d12", SHELF_TOKENS.dark], lightContrast: ["#f2f2f7", SHELF_TOKENS.lightContrast], darkContrast: ["#0b0d12", SHELF_TOKENS.darkContrast] } as const;
for (const [theme, [bg, tk]] of Object.entries(APP_BG)) {
  const ratio = contrastRatio(tk.title, bg);
  check(ratio >= 4.5, theme + ": group title on the app background " + ratio.toFixed(2) + ":1");
}
check(Number(SHELF_TOKENS.lightContrast.flangeEdgeWidth) > Number(SHELF_TOKENS.light.flangeEdgeWidth), "high contrast thickens the flange edge");

// Reduced motion and high contrast are wired in the CSS
const src = join(__dirname, "..", "..", "src");
const root = (() => { try { statSync(join(src, "filament")); return src; } catch { return join(process.cwd(), "src"); } })();
const css = readFileSync(join(root, "filament", "filamentShelf.css"), "utf8");
check(/@media \(prefers-reduced-motion: reduce\)[^@]*transition: none/.test(css), "prefers-reduced-motion removes transitions");
check(/prefers-reduced-motion[\s\S]*fp-rack-lift \{ transform: none/.test(css), "reduced motion removes the hover lift");
check(/\.fp-fil-wind \{ transition: transform 250ms ease-out/.test(css) && /\.fp-fil-band \{ transition: transform 250ms ease-out/.test(css), "fill change animates over 250 ms with a transform (both views)");
check(!/transition: (r|y|height)\b/.test(css), "no SVG geometry transitions (WebKit does not animate them)");
check(!/color-mix/.test(css), "no color-mix in the stylesheet (older WebKit)");
const tokens = readFileSync(join(root, "filament", "shelfStyles.ts"), "utf8");
check(tokens.includes("prefers-contrast: more"), "prefers-contrast: more switches to the high-contrast tokens");

done();
