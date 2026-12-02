/**
 * Insights tab: headline numbers for a date range (each vs the previous period of the same
 * length), charts below, a drill-down list behind every number or bar, CSV export, and
 * printing. The cards live in insightsCards.tsx. All numbers come from fp-core
 * `insights.rs`; nothing here makes numbers up.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import "./insights.css";
import { invoke } from "../../tauriInvoke";
import { errorText } from "../../errorText";
import { Icon } from "../../icons";
import { notifyBanner, notifyError, saveTextFile } from "../../uiFeedback";
import { DrilldownModal, type Drill } from "./DrilldownModal";
import { Empty, INSIGHT_SECTIONS, insightCards, StatCard } from "./insightsCards";
import { localDateText, RANGE_PRESETS, rangeFileLabel, rangeQuery } from "./insightsRange";
import type { Insights, InsightsQuery } from "./insightsTypes";
import { InsightsPrintModal } from "./InsightsPrint";
import { RangePicker, type RangeChoice } from "./RangePicker";

export const InsightsView: React.FC<{
  /** Changes when shop data changes, so the numbers refresh. */
  refreshKey: unknown;
  onSelectOrder: (id: string) => void;
}> = ({ refreshKey, onSelectOrder }) => {
  const today = localDateText(new Date());
  const [range, setRange] = useState<RangeChoice>(() => ({
    preset: "30d",
    from: localDateText(new Date(Date.now() - 29 * 86400000)),
    to: today,
  }));
  const { preset, from, to } = range;
  const [data, setData] = useState<Insights | null>(null);
  const [err, setErr] = useState("");
  const [drill, setDrill] = useState<Drill | null>(null);
  const [printing, setPrinting] = useState(false);
  // The query is fixed per range choice (and per day), so drill-downs match the numbers.
  const query: InsightsQuery = useMemo(
    () => rangeQuery(preset, new Date(), { from, to }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preset, from, to, today]
  );
  const rangeLabel = useMemo(() => {
    const label = RANGE_PRESETS.find(([p]) => p === preset)?.[1] ?? "";
    return `${label} · ${rangeFileLabel(query).replace("_to_", " to ").replace("all-time", "Start")}`;
  }, [preset, query]);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      invoke<Insights>("insights", { query })
        .then((d) => {
          if (!live) return;
          setData(d);
          setErr("");
        })
        .catch((e) => live && setErr(errorText(e)));
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query, refreshKey]);

  const open = useCallback((metric: string, title: string, key?: string | null) => setDrill({ metric, title, key: key ?? null }), []);

  const exportCsv = useCallback(
    async (metric: string | null) => {
      try {
        const res = await invoke<{ csv: string }>("insights_csv", { query, metric });
        const name = `insights-${metric ?? "all"}-${rangeFileLabel(query)}.csv`;
        const path = await saveTextFile(name, res.csv);
        if (path) notifyBanner(`Saved ${path}`);
      } catch (e) {
        notifyError("Couldn't export the CSV", e);
      }
    },
    [query]
  );

  const header = (
    <div className="fp-ins-head">
      <div>
        <div className="fp-ins-title">Insights</div>
        <div className="fp-ins-sub">
          {rangeLabel}
          {data?.range.prev_start ? " · compared with the previous period of the same length" : " · no previous period to compare"}
        </div>
      </div>
      <div className="fp-ins-controls">
        <RangePicker value={range} onChange={setRange} />
        <button type="button" className="fp-btn fp-btn-sm" onClick={() => void exportCsv(null)} title="Every metric for this range in one CSV">
          Export all CSV
        </button>
        <button type="button" className="fp-btn fp-btn-sm" onClick={() => setPrinting(true)} title="Choose the date range and what to include, then print or save a PDF">
          <Icon icon={Printer} />
          Print…
        </button>
      </div>
    </div>
  );

  if (!data) {
    return (
      <div className="fp-scroll">
        <div className="fp-ins">
          {header}
          <Empty text={err || "Loading…"} />
        </div>
      </div>
    );
  }

  const d = data;
  const cards = insightCards(d, { open, exportCsv: (m) => void exportCsv(m) });

  return (
    <div className="fp-scroll">
      <div className="fp-ins" data-fp-insights="1">
        {header}
        {err && <div className="fp-ins-note">{err}</div>}

        <div className="fp-ins-headline">
          {d.headline.map((h) => (
            <StatCard key={h.id} h={h} onOpen={() => open(h.id, h.label)} />
          ))}
        </div>

        {INSIGHT_SECTIONS.map((sec) => (
          <React.Fragment key={sec.title}>
            <div className="fp-ins-section-title">{sec.title}</div>
            <div className="fp-ins-grid">
              {cards.filter((c) => c.section === sec.title).map((c) => (
                <React.Fragment key={c.id}>{c.node}</React.Fragment>
              ))}
            </div>
          </React.Fragment>
        ))}
      </div>

      {drill && (
        <DrilldownModal
          drill={drill}
          query={query}
          rangeLabel={rangeLabel}
          onClose={() => setDrill(null)}
          onSelectOrder={(id) => {
            setDrill(null);
            onSelectOrder(id);
          }}
        />
      )}

      {printing && <InsightsPrintModal initialRange={range} onClose={() => setPrinting(false)} />}
    </div>
  );
};
