// Filament inventory, Phase 1: list rows, the inline spool-pick prompt, the failed-print
// percent prompt, the stock-strip rule and the Filament tab shortcut. No browser needed.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  brandLine,
  failedGramsText,
  failedPercentPromptText,
  filamentStockRows,
  gramsText,
  isPrinterOnlyMove,
  parseFailedPercent,
  localDay,
  sealedSpoolLabel,
  spoolLine,
  spoolPickPromptText,
  spoolPickRows,
  stockStateText,
  stockStripShows,
  unitsUsingFilamentOnFailure,
} from "../../src/filamentStock";
import type { ColorStock, FilamentSwatch, InventorySnapshot, PartUnit, Spool } from "../../src/types";
import { check, done } from "./check";

const fil = (id: string, name: string, extra: Partial<FilamentSwatch> = {}): FilamentSwatch => ({
  id, name, brand: "Example Brand", material: "PLA", hex: "#336699", cost_per_kg: 0, grams_remaining: 0, ...extra,
});
const stock = (id: string, extra: Partial<ColorStock> = {}): ColorStock => ({
  filament_id: id, has_spools: true, on_hand_grams: 0, open_count: 0, sealed_count: 0, unverified: false,
  last_verified_at: null, shortfall_grams: 0, awaiting_pick_grams: 0, needs_spool_pick: false, needed_grams: 0,
  low_stock_grams: null, spool_tare_grams: null, spool_net_grams: null, ...extra,
});
const spool = (id: string, fid: string, state: Spool["state"], remaining: number, extra: Partial<Spool> = {}): Spool => ({
  id, filament_id: fid, state, initial_grams: 1000, remaining_grams: remaining, tare_grams: null, price_cents: null,
  vendor: null, note: "", added_at: "2026-12-01T10:00:00Z", opened_at: state === "sealed" ? null : "2026-12-02T10:00:00Z",
  finished_at: null, verified_at: "2026-12-02T10:00:00Z", ...extra,
});

const inventory: InventorySnapshot = {
  settings: {
    tracking_since: "2026-12-08T20:00:00Z", default_low_stock_grams: 200, failed_print_percent: 100, margin_pct: 0.1,
    margin_min_grams: 10, few_copies_n: 3, usage_window_days: 60, safety_days: 7, lead_time_days: null,
    vendor_lead_times: {}, include_on_hold_in_forecast: false, print_notices_enabled: true, muted_filament_ids: [], onboarding_done: false,
  },
  spools: [
    spool("s-red-open", "red", "open", 640, { initial_grams: null, verified_at: null, note: "Opening balance" }),
    spool("s-teal-sealed", "teal", "sealed", 1000, { vendor: "Example Shop" }),
    spool("s-teal-done", "teal", "finished", 0),
    spool("s-plum-done", "plum", "finished", 0),
  ],
  colors: [
    stock("red", { on_hand_grams: 640, open_count: 1, unverified: true }),
    stock("teal", { on_hand_grams: 1000, sealed_count: 1, shortfall_grams: 12, awaiting_pick_grams: 12, needs_spool_pick: true }),
    stock("plum", { on_hand_grams: 0 }),
    stock("gray", { has_spools: false }),
  ],
};
const filaments = [fil("teal", "Teal"), fil("red", "Red", { brand: "" }), fil("plum", "Plum"), fil("gray", "Gray", { material: "PETG" })];
const rows = filamentStockRows({ filaments, inventory });

check(rows.map((r) => r.filament.name).join(",") === "Gray,Plum,Red,Teal", "rows sorted by name");
const by = (n: string) => rows.find((r) => r.filament.name === n)!;
check(by("Red").onHandText === "640 g" && by("Red").stateText === "Not weighed yet", "an opening-balance spool reads Not weighed yet");
check(by("Red").spoolsText === "1 open", "spool counts");
check(by("Gray").stateText === "Not tracked" && by("Gray").onHandText === "—", "a color with no spools is Not tracked, with no number");
check(by("Plum").stateText === "Out of stock" && by("Plum").spoolsText === "None left", "finished spools only: Out of stock");
check(by("Teal").spoolsText === "1 sealed" && by("Teal").stateText === "", "sealed spare only, verified");
check(brandLine({ brand: "Example Brand", material: "PLA" }) === "Example Brand · PLA" && brandLine({ brand: "", material: "PLA" }) === "PLA", "label line is brand · material");
check(stockStateText(null) === "Not tracked", "no inventory data = Not tracked");
check(filamentStockRows({ filaments, inventory: undefined }).every((r) => r.stateText === "Not tracked"), "an older backend (no inventory) shows Not tracked, never a made-up number");

const picks = spoolPickRows(rows);
check(picks.length === 1 && picks[0].filament.id === "teal", "only colors waiting for a pick get the inline prompt");
check(spoolPickPromptText(picks[0]) === "The open Teal spool ran out. About 12 g printed since then. Which sealed spool did you open?", "pick prompt copy");
check(sealedSpoolLabel(picks[0].sealed[0]) === "Open 1,000 g · Example Shop · added 2026-12-01", "one button per sealed spool");
check(spoolLine(inventory.spools[0]) === "Open: 640 g (size unknown) · Not weighed yet", "spool line for an opening balance");

const unit = (id: string, state: string, grams: number, part = "Lid"): PartUnit => ({ id, state, grams, part_name: part } as unknown as PartUnit);
const units = [unit("u1", "Printing", 10, "Base"), unit("u2", "Printing", 0), unit("u3", "Staged", 5), unit("u4", "Printing", 5)];
check(unitsUsingFilamentOnFailure(units, ["u1", "u2", "u3"]).map((u) => u.id).join() === "u1", "only printing parts with a weight ask for a percent");
check(unitsUsingFilamentOnFailure(units, ["u3"]).length === 0, "a part that never started: no prompt");
check(parseFailedPercent("", 100) === 100 && parseFailedPercent("  ", 80) === 80, "blank keeps the prefill (Enter accepts)");
check(parseFailedPercent("40", 100) === 40 && parseFailedPercent("40%", 100) === 40, "typed percent, with or without %");
check(parseFailedPercent("150", 100) === null && parseFailedPercent("10040", 100) === null && parseFailedPercent("-5", 100) === null && parseFailedPercent("abc", 100) === null, "out of range or unreadable is refused, not guessed");
check(parseFailedPercent("0", 100) === 0 && parseFailedPercent("100", 40) === 100 && parseFailedPercent("12.5", 100) === 12.5, "0, 100 and decimals are fine");
check(failedGramsText([], null) === "Enter a number from 0 to 100.", "refused percent explains itself");
const one = failedPercentPromptText([units[0]]);
check(one.title === "How much filament did the failed print use?" && one.message.startsWith("Base uses 10 g when printed whole."), "prompt copy, one part");
check(failedPercentPromptText([units[0], units[3]]).message.startsWith("2 parts use 15 g"), "prompt copy, several parts");
check(failedGramsText([units[0]], 40) === "About 4 g comes off stock.", "live grams line");

check(stockStripShows("picker") && stockStripShows("plate-print"), "strip shows on the picker and on plate-view Print!");
check(!stockStripShows("printer-move") && !stockStripShows("slicer-retry"), "not on a printer-only move, not again on Mark Printing anyway");
check(isPrinterOnlyMove(units, ["u1", "u3"]) && !isPrinterOnlyMove([...units, unit("u5", "Queued", 5)], ["u1", "u5"]), "printer-only move = every part already printing or staged");

// Source checks: the tab shortcut, the stock-strip hook comments and the failure wiring.
const src = (() => {
  const a = join(__dirname, "..", "..", "src");
  try { statSync(join(a, "App.tsx")); return a; } catch { return join(process.cwd(), "src"); }
})();
const dock = readFileSync(join(src, "components", "DockAndHeader.tsx"), "utf8");
check(/id: "filament".*shortcut\("F", true\)/.test(dock), "Filament tab with ⇧⌘F");
check(dock.indexOf('id: "overstock"') < dock.indexOf('id: "filament"') && dock.indexOf('id: "filament"') < dock.indexOf('id: "flow"'), "Filament sits right after Overstock");
check(/const target = DIGIT_TABS\[idx\]/.test(dock), "⌘1–⌘0 keep their tabs (Filament has a letter shortcut)");
const app = readFileSync(join(src, "App.tsx"), "utf8");
check((app.match(/STOCK STRIP HOOK/g) || []).length >= 3, "the three stock-strip hook points are marked in App.tsx");
check(/args\.failed_percent = failedPercent/.test(app) && /askFailedPercent\(/.test(app), "failures send the percent to transition_units");
const page = readFileSync(join(src, "views", "filament", "FilamentView.tsx"), "utf8");
check(!/askConfirm|fp-modal-window/.test(page), "the spool pick is inline on the page, never a dialog");
const prompt = readFileSync(join(src, "views", "filament", "FailedPercentPrompt.tsx"), "utf8");
check(/\.select\(\)/.test(prompt) && /disabled=\{pct === null\}/.test(prompt), "the prefill is selected so typing replaces it; a refused percent can't be saved");
{
  const d = new Date(2026, 11, 8, 20, 50);
  check(localDay(d.toISOString()) === "2026-12-08", "dates show the local day, not the UTC day");
  check(localDay("nonsense") === "nonsense", "unreadable dates pass through");
}

check(gramsText(-1e-13) === "0 g", "float dust never shows as -0 g");
done();
