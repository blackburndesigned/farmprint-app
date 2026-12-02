/**
 * Print Insights: pick the date range and what goes on the report (headline numbers, each
 * chart, each detail table), see the pages, then print or save a PDF from the print dialog.
 * The report is built from the same cards the Insights tab shows (insightsCards.tsx), in a
 * light "paper" style. Blocks are measured, then packed onto pages (insightsPages.ts); the
 * preview and the print draw the same pages.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import "./insights.css";
import { BrandLogo } from "../../components/BrandLogo";
import { PagePreview, type PreviewPage } from "../../components/PagePreview";
import { errorText } from "../../errorText";
import { Icon } from "../../icons";
import { useShopSettings } from "../../settingsStore";
import { invoke, printCurrentWindow } from "../../tauriInvoke";
import { notifyError } from "../../uiFeedback";
import { InsColorsContext, PRINT_COLORS } from "./charts";
import { Empty, INSIGHT_SECTIONS, insightCards, StatCard } from "./insightsCards";
import { paginateBlocks, type PagePiece, type PrintBlock } from "./insightsPages";
import { RANGE_PRESETS, rangeFileLabel, rangeQuery } from "./insightsRange";
import type { Insights, InsightsQuery, InsightsTable } from "./insightsTypes";
import { RangePicker, type RangeChoice } from "./RangePicker";

/** The detail tables the report can include (the lists behind the numbers and bars). */
export const PRINT_TABLES: Array<[metric: string, label: string]> = [
  ["orders_shipped", "Orders shipped"],
  ["aging", "Open orders by age"],
  ["throughput", "Parts printed"],
  ["wip", "Parts in progress"],
  ["bottleneck", "Bottleneck"],
  ["yield", "First print outcomes"],
  ["failures", "Failed prints"],
  ["revenue", "Orders placed"],
  ["net_profit", "Net profit by order"],
  ["products", "Order lines by product"],
  ["customers", "Orders by customer"],
  ["filament", "Filament prints"],
  ["utilization", "Printer status history"],
];

const ROW_LIMITS: Array<[number, string]> = [
  [25, "25 rows"],
  [100, "100 rows"],
  [250, "250 rows"],
  [0, "All rows"],
];

const HEADLINE = "headline";
const tableId = (metric: string) => `t:${metric}`;
const ALL_CARD_IDS = INSIGHT_SECTIONS.flatMap((s) => s.cards.map(([id]) => id));
const DEFAULT_SELECTION = [HEADLINE, ...ALL_CARD_IDS];
const SELECTION_KEY = "insights.print.selection";
const ROWS_KEY = "insights.print.rowLimit";

function loadSelection(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SELECTION_KEY) ?? "null");
    if (Array.isArray(raw)) {
      const known = new Set([HEADLINE, ...ALL_CARD_IDS, ...PRINT_TABLES.map(([m]) => tableId(m))]);
      return raw.filter((x): x is string => typeof x === "string" && known.has(x));
    }
  } catch {
    /* fall through */
  }
  return DEFAULT_SELECTION;
}

function loadRowLimit(): number {
  const v = Number(localStorage.getItem(ROWS_KEY));
  return ROW_LIMITS.some(([n]) => n === v) && localStorage.getItem(ROWS_KEY) !== null ? v : 100;
}

/** Column widths for a fixed-layout table, from how long each column's text runs. */
function columnShares(t: InsightsTable): number[] {
  const weights = t.columns.map((c, j) => {
    let w = c.length;
    for (let i = 0; i < Math.min(t.rows.length, 200); i++) w = Math.max(w, (t.rows[i][j] ?? "").length);
    return Math.min(30, Math.max(5, w));
  });
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => (w / sum) * 100);
}

/** One block of the report: how to draw it (a table can draw just some of its rows). */
interface ReportBlock {
  id: string;
  draw: (piece?: PagePiece) => React.ReactNode;
  rows?: { count: number };
}

function tableBlock(metric: string, label: string, table: InsightsTable | "error" | undefined, limit: number, rangeLabel: string): ReportBlock {
  const rows = table && table !== "error" ? (limit > 0 ? table.rows.slice(0, limit) : table.rows) : [];
  const total = table && table !== "error" ? table.rows.length : 0;
  const shares = table && table !== "error" ? columnShares(table) : [];
  return {
    id: tableId(metric),
    rows: rows.length > 0 ? { count: rows.length } : undefined,
    draw: (piece) => (
      <div className="fp-insp-table">
        <div className="fp-ins-section-title">
          {label}
          {piece && (piece.from ?? 0) > 0 ? " (continued)" : ""}
        </div>
        <div className="fp-ins-sub">
          {rangeLabel}
          {table && table !== "error" ? ` · ${total === rows.length ? `${total} ${total === 1 ? "row" : "rows"}` : `first ${rows.length} of ${total} rows`}` : ""}
        </div>
        {table === "error" && <Empty text="This list couldn't be loaded." />}
        {table !== "error" && rows.length === 0 && <Empty />}
        {table && table !== "error" && rows.length > 0 && (
          <table className="fp-ins-table">
            <colgroup>
              {shares.map((w, j) => (
                <col key={j} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(piece?.from ?? 0, piece?.to ?? rows.length).map((r, i) => (
                <tr key={(piece?.from ?? 0) + i}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    ),
  };
}

export const InsightsPrintModal: React.FC<{ initialRange: RangeChoice; onClose: () => void }> = ({ initialRange, onClose }) => {
  const settings = useShopSettings();
  const [range, setRange] = useState<RangeChoice>(initialRange);
  const [selected, setSelected] = useState<string[]>(loadSelection);
  const [rowLimit, setRowLimit] = useState<number>(loadRowLimit);
  const [data, setData] = useState<{ q: string; d: Insights } | null>(null);
  const [tables, setTables] = useState<Record<string, InsightsTable | "error">>({});
  const [err, setErr] = useState("");
  const [printing, setPrinting] = useState(false);
  const printRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Record<string, { height: number; rowHeight?: number }> | null>(null);
  const chosen = useMemo(() => new Set(selected), [selected]);

  const query: InsightsQuery = useMemo(
    () => rangeQuery(range.preset, new Date(), { from: range.from, to: range.to }),
    [range]
  );
  const queryKey = JSON.stringify(query);
  const rangeLabel = useMemo(() => {
    const label = RANGE_PRESETS.find(([p]) => p === range.preset)?.[1] ?? "";
    return `${label} · ${rangeFileLabel(query).replace("_to_", " to ").replace("all-time", "Start")}`;
  }, [range.preset, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    try {
      localStorage.setItem(SELECTION_KEY, JSON.stringify(selected));
      localStorage.setItem(ROWS_KEY, String(rowLimit));
    } catch {
      /* a full or blocked store only means the choice isn't remembered */
    }
  }, [selected, rowLimit]);

  // The numbers for the chosen range.
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      invoke<Insights>("insights", { query })
        .then((d) => {
          if (!live) return;
          setData({ q: queryKey, d });
          setErr("");
        })
        .catch((e) => live && setErr(errorText(e)));
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query, queryKey]);

  // The detail tables that are ticked, for the chosen range (each fetched once per range).
  const wantedTables = PRINT_TABLES.map(([m]) => m).filter((m) => chosen.has(tableId(m)));
  const fetched = useRef<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    for (const metric of wantedTables) {
      const k = `${queryKey}|${metric}`;
      if (fetched.current.has(k)) continue;
      fetched.current.add(k);
      invoke<InsightsTable>("insights_drilldown", { query, metric, key: null })
        .then((t) => live && setTables((prev) => ({ ...prev, [k]: t })))
        .catch(() => live && setTables((prev) => ({ ...prev, [k]: "error" })));
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, wantedTables.join(",")]);

  const ready = !!data && data.q === queryKey && wantedTables.every((m) => tables[`${queryKey}|${m}`] !== undefined);
  const d = data && data.q === queryKey ? data.d : null;

  const blocks: ReportBlock[] = useMemo(() => {
    if (!d || !ready) return [];
    const out: ReportBlock[] = [];
    const printed = new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    out.push({
      id: "title",
      draw: () => (
        <div className="fp-insp-title-block">
          <BrandLogo height={30} dark onlyCustom />
          <div className="fp-ins-title">Insights{settings.shop_name ? ` · ${settings.shop_name}` : ""}</div>
          <div className="fp-ins-sub">
            {rangeLabel}
            {d.range.prev_start ? " · compared with the previous period of the same length" : " · no previous period to compare"}
          </div>
          <div className="fp-ins-sub">Printed {printed}. Figures marked Estimate are estimates; the note under each says how.</div>
        </div>
      ),
    });
    if (chosen.has(HEADLINE)) {
      out.push({
        id: HEADLINE,
        draw: () => (
          <div className="fp-ins-headline">
            {d.headline.map((h) => (
              <StatCard key={h.id} h={h} />
            ))}
          </div>
        ),
      });
    }
    const cards = insightCards(d, undefined, PRINT_COLORS);
    for (const sec of INSIGHT_SECTIONS) {
      const mine = cards.filter((c) => c.section === sec.title && chosen.has(c.id));
      for (let i = 0; i < mine.length; i += 2) {
        const row = mine.slice(i, i + 2);
        out.push({
          id: `row:${row[0].id}`,
          draw: () => (
            <div className="fp-insp-row-block">
              {i === 0 && <div className="fp-ins-section-title">{sec.title}</div>}
              <div className="fp-insp-row">
                {row.map((c) => (
                  <React.Fragment key={c.id}>{c.node}</React.Fragment>
                ))}
              </div>
            </div>
          ),
        });
      }
    }
    for (const [metric, label] of PRINT_TABLES) {
      if (chosen.has(tableId(metric))) out.push(tableBlock(metric, label, tables[`${queryKey}|${metric}`], rowLimit, rangeLabel));
    }
    return out;
  }, [d, ready, chosen, tables, queryKey, rowLimit, rangeLabel, settings.shop_name]);

  // Measure every block at the page's width, then pack them onto pages.
  useLayoutEffect(() => {
    setMeasured(null);
    const root = measureRef.current;
    if (!root || blocks.length === 0) return;
    let live = true;
    const measure = () => {
      const next: Record<string, { height: number; rowHeight?: number }> = {};
      root.querySelectorAll<HTMLElement>("[data-block]").forEach((el) => {
        const row = el.querySelector("tbody tr");
        next[el.dataset.block as string] = { height: el.getBoundingClientRect().height, rowHeight: row ? row.getBoundingClientRect().height : undefined };
      });
      if (live) setMeasured(next);
    };
    measure();
    void (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready.then(measure);
    return () => {
      live = false;
    };
  }, [blocks]);

  const pages: PagePiece[][] | null = useMemo(() => {
    if (!measured || blocks.length === 0) return null;
    return paginateBlocks(
      blocks.map((b): PrintBlock => {
        const m = measured[b.id];
        const rowHeight = m?.rowHeight ?? 20;
        return { id: b.id, height: m?.height ?? 0, rows: b.rows ? { count: b.rows.count, rowHeight } : undefined };
      })
    );
  }, [measured, blocks]);

  const byId = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks]);
  const drawPage = (page: PagePiece[], n: number, of: number) => (
    <div className="fp-ins-paper fp-insp-page">
      <div className="fp-insp-body">
        {page.map((p) => (
          <div key={`${p.id}:${p.from ?? ""}`} className="fp-insp-block">
            {byId.get(p.id)?.draw(p.from === undefined ? undefined : p)}
          </div>
        ))}
      </div>
      <div className="fp-insp-foot">
        <span>FarmPrint Insights · {rangeLabel}</span>
        <span>
          Page {n} of {of}
        </span>
      </div>
    </div>
  );

  const previewPages: PreviewPage[] = (pages ?? []).map((pg, i) => ({
    key: `p${i}`,
    caption: `Page ${i + 1} of ${pages!.length}`,
    node: drawPage(pg, i + 1, pages!.length),
  }));

  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const s = new Set(prev);
      for (const id of ids) {
        if (on) s.add(id);
        else s.delete(id);
      }
      return Array.from(s);
    });

  const print = async () => {
    setPrinting(true);
    try {
      await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      await printCurrentWindow();
    } catch (e) {
      notifyError("Insights didn't print", e);
    } finally {
      setPrinting(false);
    }
  };

  const nothing = blocks.length > 0 && selected.length === 0;
  const checkbox = (id: string, label: string, indent = false) => (
    <label key={id} className={`fp-insp-check${indent ? " indent" : ""}`}>
      <input type="checkbox" checked={chosen.has(id)} onChange={(e) => toggle([id], e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="fp-modal-backdrop" onClick={onClose}>
      <div
        className="fp-modal-window fp-insp-window"
        role="dialog"
        aria-modal="true"
        aria-label="Print Insights"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fp-modal-header" style={{ flex: "none" }}>
          <div>
            <div className="fp-modal-title">Print Insights{pages ? ` (${pages.length} ${pages.length === 1 ? "page" : "pages"})` : ""}</div>
            <div style={{ fontSize: 12, color: "rgba(235,235,245,0.6)" }}>
              Pick the dates and what to include. Print, or choose Save as PDF in the print dialog.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="fp-btn fp-btn-sm fp-btn-primary" disabled={!pages || printing || nothing} onClick={() => void print()}>
              {!printing && <Icon icon={Printer} />}
              {printing ? "Preparing…" : "Print or Save PDF…"}
            </button>
            <button type="button" className="fp-btn fp-btn-sm" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
        <div className="fp-insp-main">
          <div className="fp-insp-options">
            <div className="fp-insp-group">
              <div className="fp-insp-group-title">Date range</div>
              <div className="fp-ins-controls">
                <RangePicker value={range} onChange={setRange} />
              </div>
              <div className="fp-ins-sub" style={{ marginTop: 6 }}>{rangeLabel}</div>
            </div>
            <div className="fp-insp-group">
              <div className="fp-insp-group-title">
                What to include
                <span>
                  <button type="button" className="fp-insp-link" onClick={() => toggle([HEADLINE, ...ALL_CARD_IDS], true)}>All</button>
                  <button type="button" className="fp-insp-link" onClick={() => setSelected([])}>None</button>
                </span>
              </div>
              {checkbox(HEADLINE, "Headline numbers")}
              {INSIGHT_SECTIONS.map((sec) => {
                const ids = sec.cards.map(([id]) => id);
                const on = ids.filter((id) => chosen.has(id)).length;
                return (
                  <div key={sec.title} className="fp-insp-sec">
                    <label className="fp-insp-check strong">
                      <input
                        type="checkbox"
                        checked={on === ids.length}
                        ref={(el) => {
                          if (el) el.indeterminate = on > 0 && on < ids.length;
                        }}
                        onChange={(e) => toggle(ids, e.target.checked)}
                      />
                      <span>{sec.title}</span>
                    </label>
                    {sec.cards.map(([id, label]) => checkbox(id, label, true))}
                  </div>
                );
              })}
            </div>
            <div className="fp-insp-group">
              <div className="fp-insp-group-title">
                Detail tables
                <span>
                  <button type="button" className="fp-insp-link" onClick={() => toggle(PRINT_TABLES.map(([m]) => tableId(m)), true)}>All</button>
                  <button type="button" className="fp-insp-link" onClick={() => toggle(PRINT_TABLES.map(([m]) => tableId(m)), false)}>None</button>
                </span>
              </div>
              {PRINT_TABLES.map(([m, label]) => checkbox(tableId(m), label))}
              <label className="fp-insp-rows">
                <span>Rows per table</span>
                <select className="fp-select" value={rowLimit} onChange={(e) => setRowLimit(Number(e.target.value))}>
                  {ROW_LIMITS.map(([n, label]) => (
                    <option key={n} value={n}>{label}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <div className="fp-insp-preview">
            {err && <div className="fp-ins-empty">{err}</div>}
            {!err && nothing && <div className="fp-ins-empty">Nothing is ticked. Pick what to include.</div>}
            {!err && !nothing && !pages && <div className="fp-ins-empty">Preparing the preview…</div>}
            {pages && (
              <InsColorsContext.Provider value={PRINT_COLORS}>
                <PagePreview pages={previewPages} ariaLabel="Insights report pages" />
              </InsColorsContext.Provider>
            )}
          </div>
        </div>
        {/* Off-screen, at the page's width, so every block can be measured before paging. */}
        <div ref={measureRef} className="fp-ins-paper fp-insp-measure" aria-hidden>
          <InsColorsContext.Provider value={PRINT_COLORS}>
            {blocks.map((b) => (
              <div key={b.id} data-block={b.id}>
                {b.draw()}
              </div>
            ))}
          </InsColorsContext.Provider>
        </div>
      </div>
      {/* What the native print prints: the same pages as a direct child of <body>. */}
      {pages &&
        createPortal(
          <div className="fp-print-root fp-insights-print-sheet" ref={printRef}>
            <InsColorsContext.Provider value={PRINT_COLORS}>{pages.map((pg, i) => <React.Fragment key={i}>{drawPage(pg, i + 1, pages.length)}</React.Fragment>)}</InsColorsContext.Provider>
          </div>,
          document.body
        )}
    </div>
  );
};
