// Theme variables for the Filament shelf, written into one <style> element on first use so the
// spool art works wherever it is mounted (shelf, inspector, gallery). The layout rules live in
// filamentShelf.css; the colors come from shelfTokens.ts so a test can check their contrast.
import { SHELF_TOKENS, type ShelfTokens } from "./shelfTokens";

const STYLE_ID = "fp-filament-shelf-tokens";

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
}

function vars(t: ShelfTokens): string {
  return Object.entries(t).map(([k, v]) => "--fil-" + kebab(k) + ": " + v + ";").join(" ");
}

/** Dark is the default (like index.css); Light follows html[data-theme]; high contrast follows
 *  prefers-contrast: more, or html[data-contrast="more"] for review. */
export const SHELF_TOKEN_CSS = [
  ".fp-fil { " + vars(SHELF_TOKENS.dark) + " }",
  'html[data-theme="light"] .fp-fil { ' + vars(SHELF_TOKENS.light) + ' }',
  '@media (prefers-contrast: more) { .fp-fil { ' + vars(SHELF_TOKENS.darkContrast) + ' } html[data-theme="light"] .fp-fil { ' + vars(SHELF_TOKENS.lightContrast) + ' } }',
  'html[data-contrast="more"] .fp-fil { ' + vars(SHELF_TOKENS.darkContrast) + ' }',
  'html[data-contrast="more"][data-theme="light"] .fp-fil { ' + vars(SHELF_TOKENS.lightContrast) + ' }',
].join("\n");

/** Adds the token CSS to the document once. Safe to call during render. */
export function ensureShelfStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = SHELF_TOKEN_CSS;
  document.head.appendChild(el);
}
