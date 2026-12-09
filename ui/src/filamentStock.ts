// Filament inventory: the plain figures and copy for the Filament page (list rows, the spool
// pick, Weigh and history lines) and the failed-print prompt. Pure functions, so `scripts/tests`
// can check them. Stock status (Low, Short, Out) is worked out in filamentTileBuilder.ts.
import type { ColorStock, FilamentLedgerRow, FilamentSwatch, InventorySnapshot, PartUnit, ShopSnapshot, Spool } from "./types";

export interface FilamentStockRow {
  filament: FilamentSwatch;
  stock: ColorStock | null;
  /** Open spools first (oldest opened first, the order prints draw from), then sealed. */
  spools: Spool[];
  sealed: Spool[];
  /** "Example Brand · PLA": the label line FilamentTileModel uses too. */
  brandLine: string;
  onHandText: string;
  spoolsText: string;
  /** State, not a warning: "Not tracked", "Out of stock", "Not weighed yet", or "". */
  stateText: string;
}

/** Stored times are UTC (…Z); show the calendar day on this Mac, not the UTC day. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function gramsText(g: number): string {
  const r = Math.round(g) || 0; // never "-0 g"
  return `${r.toLocaleString("en-US")} g`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function brandLine(f: Pick<FilamentSwatch, "brand" | "material">): string {
  return [f.brand?.trim(), f.material?.trim()].filter(Boolean).join(" · ");
}

function spoolOrder(a: Spool, b: Spool): number {
  const rank = (s: Spool) => (s.state === "open" ? 0 : s.state === "sealed" ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  return (a.opened_at || a.added_at).localeCompare(b.opened_at || b.added_at);
}

export function stockStateText(stock: ColorStock | null): string {
  if (!stock || !stock.has_spools) return "Not tracked";
  if (stock.on_hand_grams <= 0) return "Out of stock";
  if (stock.unverified) return "Not weighed yet";
  return "";
}

export function filamentStockRows(snapshot: Pick<ShopSnapshot, "filaments" | "inventory">): FilamentStockRow[] {
  const inv: InventorySnapshot | undefined = snapshot.inventory;
  const byColor = new Map((inv?.colors || []).map((c) => [c.filament_id, c]));
  return [...snapshot.filaments]
    .sort((a, b) => a.name.localeCompare(b.name) || a.brand.localeCompare(b.brand))
    .map((f) => {
      const stock = byColor.get(f.id) ?? null;
      const live = (inv?.spools || []).filter((s) => s.filament_id === f.id && s.state !== "finished").sort(spoolOrder);
      const open = live.filter((s) => s.state === "open").length;
      const sealed = live.filter((s) => s.state === "sealed");
      const parts = [open ? `${open} open` : "", sealed.length ? `${sealed.length} sealed` : ""].filter(Boolean);
      return {
        filament: f,
        stock,
        spools: live,
        sealed,
        brandLine: brandLine(f),
        onHandText: stock?.has_spools ? gramsText(stock.on_hand_grams) : "—",
        spoolsText: parts.length ? parts.join(", ") : stock?.has_spools ? "None left" : "No spools",
        stateText: stockStateText(stock),
      };
    });
}

/** Colors waiting for the user to say which sealed spool was opened. */
export function spoolPickRows(rows: FilamentStockRow[]): FilamentStockRow[] {
  return rows.filter((r) => r.stock?.needs_spool_pick && r.sealed.length > 0);
}

/** Inline prompt copy for one color. Never a dialog: it sits on the Filament page. */
export function spoolPickPromptText(row: FilamentStockRow): string {
  const g = row.stock?.awaiting_pick_grams ?? 0;
  return `The open ${row.filament.name} spool ran out. About ${gramsText(g)} printed since then. Which sealed spool did you open?`;
}

export function sealedSpoolLabel(s: Spool): string {
  const size = s.initial_grams ? gramsText(s.initial_grams) : gramsText(s.remaining_grams);
  const bits = [size, s.vendor || "", s.added_at ? `added ${localDay(s.added_at)}` : ""].filter(Boolean);
  return `Open ${bits.join(" · ")}`;
}

export function spoolLine(s: Spool): string {
  const state = s.state === "open" ? "Open" : s.state === "sealed" ? "Sealed" : "Finished";
  const size = s.initial_grams ? ` of ${gramsText(s.initial_grams)}` : " (size unknown)";
  const trust = s.verified_at ? "" : " · Not weighed yet";
  return `${state}: ${gramsText(s.remaining_grams)}${size}${trust}`;
}

// ---- Failed-print percent ---------------------------------------------------------------

/** Units in this failure that were printing and have a typed weight: only they use filament. */
export function unitsUsingFilamentOnFailure(units: PartUnit[], unitIds: string[]): PartUnit[] {
  const ids = new Set(unitIds);
  return units.filter((u) => ids.has(u.id) && u.state === "Printing" && (u.grams || 0) > 0);
}

/** One field, prefilled; blank or unreadable keeps the prefill. Clamped to 0..100. */
/**
 * Blank keeps the prefill (Enter accepts). Anything unreadable or outside 0..100 is null:
 * the prompt won't save it rather than quietly guessing what was meant.
 */
export function parseFailedPercent(raw: string, prefill: number): number | null {
  const t = raw.trim().replace(/%$/, "").trim();
  if (t === "") return prefill;
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

export function failedPercentPromptText(units: PartUnit[]): { title: string; message: string } {
  const grams = units.reduce((a, u) => a + (u.grams || 0), 0);
  const what = units.length === 1 ? `${units[0].part_name} uses ${gramsText(grams)}` : `${plural(units.length, "part")} use ${gramsText(grams)}`;
  return {
    title: "How much filament did the failed print use?",
    message: `${what} when printed whole. Enter the share that was used before it failed.`,
  };
}

export function failedGramsText(units: PartUnit[], percent: number | null): string {
  if (percent === null) return "Enter a number from 0 to 100.";
  const grams = units.reduce((a, u) => a + (u.grams || 0), 0) * percent / 100;
  return `About ${gramsText(grams)} comes off stock.`;
}

// ---- Stock strip hook (Phase 3) ---------------------------------------------------------

/** Where a print start comes from, for the (future) stock strip. */
export type PrintStartContext = "picker" | "plate-print" | "printer-move" | "slicer-retry";

/**
 * Whether the stock strip shows: on the printer
 * picker and the plate view's Print!, not for a move that only changes the printer, and not
 * again on the "Mark Printing anyway" retry of the same print. Phase 1 shows nothing; App.tsx
 * marks the call sites with "STOCK STRIP HOOK".
 */
export function stockStripShows(context: PrintStartContext): boolean {
  return context === "picker" || context === "plate-print";
}

/** A move that only changes the printer: every unit is already Printing or Staged. */
export function isPrinterOnlyMove(units: PartUnit[], unitIds: string[]): boolean {
  const ids = new Set(unitIds);
  const picked = units.filter((u) => ids.has(u.id));
  return picked.length > 0 && picked.every((u) => u.state === "Printing" || u.state === "Staged");
}

// ---- Weigh and history (Phase 2 inspector) ----------------------------------------------

/** Parses a grams field: blank → null (unknown), otherwise a finite number ≥ 0, else NaN (refused). */
export function parseGramsField(raw: string): number | null {
  const t = raw.trim().replace(/\s*g$/i, "").replace(/,/g, "");
  if (t === "") return null;
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(t)) return NaN;
  return Number(t);
}

export interface WeighPreview {
  /** Net filament grams (scale − empty spool), or null until both are known. */
  net: number | null;
  /** Sentence shown before saving, or an instruction. */
  text: string;
  ok: boolean;
}

/** Live preview for Weigh: net = scale − tare, and how far that is from the expected grams. */
export function weighPreview(scaleRaw: string, tareRaw: string, expected: number): WeighPreview {
  const scale = parseGramsField(scaleRaw);
  const tare = parseGramsField(tareRaw);
  if (scale === null) return { net: null, text: "Put the spool on the scale and type the reading.", ok: false };
  if (Number.isNaN(scale) || (tare !== null && Number.isNaN(tare))) return { net: null, text: "Type grams as a number.", ok: false };
  if (tare === null) return { net: null, text: "Type the empty spool's weight once. It's kept for next time.", ok: false };
  if (tare > scale) return { net: null, text: "The empty spool weighs more than the reading.", ok: false };
  const net = scale - tare;
  const diff = Math.round(net - expected);
  const drift =
    diff === 0
      ? "That matches what FarmPrint expected."
      : `That's about ${gramsText(Math.abs(diff))} ${diff < 0 ? "less" : "more"} than FarmPrint expected (${gramsText(expected)}).`;
  return { net, text: `About ${gramsText(net)} of filament. ${drift}`, ok: true };
}

/** One history line: "Order FP-1 · Desk Tray · Lid", "Weighed", … with signed grams. */
export function ledgerRowText(r: Pick<FilamentLedgerRow, "kind" | "label" | "grams_delta" | "reversed_at">): { what: string; grams: string } {
  const g = Math.round(r.grams_delta);
  const grams = g === 0 ? "0 g" : `${g > 0 ? "+" : "−"}${Math.abs(g).toLocaleString("en-US")} g`;
  const kindText: Record<string, string> = { failed: "Failed print", print: "Printed", opening: "Opening balance", weigh: "Weighed", add: "Added a spool", open: "Opened a spool", correct: "Corrected" };
  let what = r.label || kindText[r.kind] || r.kind;
  if (r.kind === "failed" && r.label && !/^failed/i.test(r.label)) what = `Failed print · ${r.label}`;
  if (r.reversed_at) what += " (undone)";
  return { what, grams };
}
