/**
 * The Insights cards (one chart or number block each), built from one `insights` result.
 * The Insights tab shows them with click-through and CSV buttons; the print sheet builds the
 * same cards with no actions, so what prints is what the tab shows. All numbers come from
 * fp-core `insights.rs`; nothing here makes numbers up. Missing data reads "Not enough
 * data"; estimates carry an "Estimate" badge and a note.
 */
import React from "react";
import { BarList, ColumnChart, INS_COLORS, PairBars, StackBar } from "./charts";
import { delta, fmtHours, fmtValue, usd } from "./insightsRange";
import type { Headline, Insights } from "./insightsTypes";

const NOTE_WAIT_WORK = "Estimate from Flow times: waiting = placed to first print start; printing = first start to last part printed; after = last part printed to shipped.";
const NOTE_SCRAP = "Estimate: catalog part cost of failed prints only (no machine time, labor or filament weight).";
const NOTE_MARGIN = "Estimate: line price minus catalog part cost, reprints and packaging. Shipping, machine time and labor aren't included.";
const NOTE_CUSTOMERS = "Estimate: customers are matched by email, or by name when there's no email.";
const NOTE_PROFIT = "Estimate: revenue minus catalog part cost, reprints, packaging and the order's shipping cost. Machine time and labor aren't included.";
const NOTE_FILAMENT = "Estimate: catalog grams per part for each printed or failed print, at the filament's cost per kg.";

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(1)}%`);

export const EstimateBadge: React.FC = () => <span className="fp-ins-badge">Estimate</span>;

export const Card: React.FC<{
  title: string;
  estimate?: boolean;
  note?: string | null;
  collectingSince?: string | null;
  onCsv?: () => void;
  children: React.ReactNode;
}> = ({ title, estimate, note, collectingSince, onCsv, children }) => (
  <div className="fp-ins-card">
    <div className="fp-ins-card-head">
      <div className="fp-ins-card-title">
        {title}
        {estimate && <EstimateBadge />}
      </div>
      {onCsv && (
        <button type="button" className="fp-btn fp-btn-sm fp-btn-ghost" onClick={onCsv} title={`Export ${title} as CSV`}>
          CSV
        </button>
      )}
    </div>
    {collectingSince && <div className="fp-ins-collecting">Collecting since {collectingSince}</div>}
    {children}
    {note && <div className="fp-ins-note">{note}</div>}
  </div>
);

export const Empty: React.FC<{ text?: string }> = ({ text }) => <div className="fp-ins-empty">{text ?? "Not enough data"}</div>;

export const StatCard: React.FC<{ h: Headline; onOpen?: () => void }> = ({ h, onOpen }) => {
  const d = delta(h);
  const has = h.value !== null && h.value !== undefined;
  return (
    <button type="button" className="fp-ins-stat" onClick={onOpen} data-metric={h.id} title={onOpen ? (h.note ?? `See what's behind ${h.label}`) : undefined}>
      <span className="fp-ins-stat-label">
        {h.label}
        {h.estimate && <EstimateBadge />}
      </span>
      <span className={`fp-ins-stat-value${has ? "" : " empty"}`}>{fmtValue(h.value, h.unit)}</span>
      {has && h.previous !== null && (
        <span className={`fp-ins-delta${d.good === true ? " good" : d.good === false ? " bad" : ""}`}>
          {d.text || "—"} <span style={{ opacity: 0.8 }}>({fmtValue(h.previous, h.unit)})</span>
        </span>
      )}
      {h.collecting_since && <span className="fp-ins-collecting">Collecting since {h.collecting_since}</span>}
    </button>
  );
};

const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** What the Insights tab wires into the cards; the print sheet passes none. */
export interface InsightActions {
  /** Open the drill-down behind a number or bar. */
  open: (metric: string, title: string, key?: string | null) => void;
  /** Export one metric (or all, null) as CSV. */
  exportCsv: (metric: string | null) => void;
}

export interface InsightCard {
  id: string;
  section: string;
  node: React.ReactNode;
}

/** Section order and the cards each holds (the ids insightCards returns). */
export const INSIGHT_SECTIONS: Array<{ title: string; cards: Array<[string, string]> }> = [
  { title: "Speed", cards: [["lead_time", "Lead time"], ["on_time", "On time"], ["wait_work", "Wait vs work"], ["aging", "Open orders by age"], ["throughput", "Throughput"], ["wip", "Parts in progress"], ["bottleneck", "Bottleneck"]] },
  { title: "Quality", cards: [["yield", "First-pass yield"], ["failures", "Failure reasons"], ["scrap", "Scrap cost"]] },
  { title: "Money", cards: [["revenue", "Revenue"], ["net_profit", "Net profit"], ["margin", "Gross margin by product"], ["mix", "Product mix"], ["channel", "Sales channel"]] },
  { title: "Customers", cards: [["repeat", "Repeat customers"], ["customers", "Top customers"]] },
  { title: "Materials & printers", cards: [["filament", "Filament used"], ["utilization", "Printer utilization"]] },
];

export function insightCards(d: Insights, act?: InsightActions, C: readonly string[] = INS_COLORS): InsightCard[] {
  const open = act?.open ?? (() => undefined);
  const csv = (metric: string) => (act ? () => act.exportCsv(metric) : undefined);
  const bucketWord = d.range.bucket === "week" ? "week" : "day";
  const series = d.series;
  const hasSeries = series.some((p) => p.parts_printed || p.orders_shipped || p.orders_placed);
  const packagingNote = d.packaging_cost_set ? null : "Packaging cost not set (counted as 0). Set it in Settings › General.";
  return [
    {
      id: "lead_time",
      section: "Speed",
      node: (
            <Card title="Lead time (placed → shipped)" onCsv={csv("lead_time")}>
              {d.lead_time.shipped === 0 ? (
                <Empty />
              ) : (
                <div className="fp-ins-kv">
                  {[
                    ["Median", d.lead_time.median_hours, d.lead_time.prev_median_hours],
                    ["P90", d.lead_time.p90_hours, d.lead_time.prev_p90_hours],
                  ].map(([k, v, p]) => (
                    <button key={k as string} type="button" onClick={() => open("lead_time", "Lead time")}>
                      <span className="fp-ins-kv-k">{k as string}</span>
                      <span className="fp-ins-kv-v">{v == null ? "—" : fmtHours(v as number)}</span>
                      <span className="fp-ins-kv-p">{p == null ? "No previous" : `Previous ${fmtHours(p as number)}`}</span>
                    </button>
                  ))}
                  <button type="button" onClick={() => open("lead_time", "Orders shipped")}>
                    <span className="fp-ins-kv-k">Orders shipped</span>
                    <span className="fp-ins-kv-v">{d.lead_time.shipped}</span>
                  </button>
                </div>
              )}
            </Card>
      ),
    },
    {
      id: "on_time",
      section: "Speed",
      node: (
            <Card
              title="On time"
              collectingSince={d.on_time.collecting_since}
              note={
                d.on_time.default_target_days
                  ? `Target: the order's ship-by date, else ${d.on_time.default_target_days} days after it was placed.`
                  : "Target: the order's ship-by date. Set a default target in Settings › General to cover orders without one."
              }
              onCsv={csv("on_time")}
            >
              {d.on_time.with_target === 0 ? (
                <Empty />
              ) : (
                <div className="fp-ins-kv">
                  <button type="button" onClick={() => open("on_time", "Shipped with a target")}>
                    <span className="fp-ins-kv-k">On-time rate</span>
                    <span className="fp-ins-kv-v">{pct(d.on_time.rate)}</span>
                    <span className="fp-ins-kv-p">{d.on_time.prev_rate == null ? "No previous" : `Previous ${pct(d.on_time.prev_rate)}`}</span>
                  </button>
                  <button type="button" onClick={() => open("on_time", "Shipped late", "late")}>
                    <span className="fp-ins-kv-k">Late</span>
                    <span className="fp-ins-kv-v">{d.on_time.with_target - d.on_time.on_time}</span>
                    <span className="fp-ins-kv-p">of {d.on_time.with_target} with a target</span>
                  </button>
                </div>
              )}
            </Card>
      ),
    },
    {
      id: "wait_work",
      section: "Speed",
      node: (
            <Card title="Wait vs work" estimate note={NOTE_WAIT_WORK} onCsv={csv("wait_work")}>
              {d.wait_work.orders === 0 ? (
                <Empty />
              ) : (
                <StackBar
                  onClick={() => open("wait_work", "Wait vs work")}
                  parts={[
                    { label: "Waiting", value: d.wait_work.waiting_hours ?? 0, text: fmtHours(d.wait_work.waiting_hours ?? 0), color: C[2] },
                    { label: "Printing", value: d.wait_work.printing_hours ?? 0, text: fmtHours(d.wait_work.printing_hours ?? 0), color: C[0] },
                    { label: "After printing", value: d.wait_work.after_print_hours ?? 0, text: fmtHours(d.wait_work.after_print_hours ?? 0), color: C[3] },
                  ]}
                />
              )}
              {d.wait_work.orders > 0 && <div className="fp-ins-note">Median of {d.wait_work.orders} shipped orders.</div>}
            </Card>
      ),
    },
    {
      id: "aging",
      section: "Speed",
      node: (
            <Card title="Open orders by age (days)" note="Open orders placed in this range, by age right now." onCsv={csv("aging")}>
              {d.aging.every((a) => a.count === 0) ? (
                <Empty text="No open orders" />
              ) : (
                <BarList
                  color={C[2]}
                  rows={d.aging.map((a) => ({ key: a.key, label: `${a.key} days`, value: a.count, valueText: String(a.count) }))}
                  onClick={(r) => open("aging", `Open orders ${r.label} old`, r.key)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "throughput",
      section: "Speed",
      node: (
            <Card title={`Throughput per ${bucketWord}`} onCsv={csv("throughput")}>
              {!hasSeries ? (
                <Empty />
              ) : (
                <>
                  <ColumnChart
                    ariaLabel="Parts printed over time"
                    points={series.map((p) => ({
                      key: p.date,
                      label: shortDate(p.date),
                      value: p.parts_printed,
                      title: `${shortDate(p.date)}: ${p.parts_printed} parts printed, ${p.orders_shipped} orders shipped`,
                    }))}
                    format={(v) => String(Math.round(v))}
                    onBarClick={(p) => open("throughput", `Parts printed · ${p.label}`, `date:${p.key}`)}
                  />
                  <div className="fp-ins-note">
                    {d.throughput.parts_printed} parts printed, {d.throughput.orders_shipped} orders shipped
                    {d.throughput.prev_parts_printed !== null
                      ? ` (previous: ${d.throughput.prev_parts_printed} parts, ${d.throughput.prev_orders_shipped} orders)`
                      : ""}
                    .
                  </div>
                </>
              )}
            </Card>
      ),
    },
    {
      id: "wip",
      section: "Speed",
      node: (
            <Card title="Parts in progress right now" note="Live: unfinished parts of open orders, by step." onCsv={csv("wip")}>
              {d.wip.every((w) => w.count === 0) ? (
                <Empty text="Nothing in progress" />
              ) : (
                <BarList
                  color={C[5]}
                  rows={d.wip.map((w) => ({ key: w.key, label: w.key, value: w.count, valueText: String(w.count) }))}
                  onClick={(r) => open("wip", `Parts ${r.label.toLowerCase()} now`, r.key)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "bottleneck",
      section: "Speed",
      node: (
            <Card title="Bottleneck right now" note="Live: parts on each printer (staged or printing), and parts waiting by material. Open orders not on hold." onCsv={csv("bottleneck")}>
              {d.bottleneck.by_printer.length === 0 && d.bottleneck.by_material.length === 0 ? (
                <Empty text="Nothing waiting" />
              ) : (
                <>
                  {d.bottleneck.by_printer.length > 0 && (
                    <>
                      <div className="fp-ins-kv-k">By printer (print time)</div>
                      <BarList
                        rows={d.bottleneck.by_printer.map((q) => ({ key: q.key, label: q.key, value: q.minutes, valueText: `${fmtHours(q.minutes / 60)} · ${q.parts} parts` }))}
                        onClick={(r) => open("bottleneck", `Parts on ${r.label}`, `printer:${r.key}`)}
                      />
                    </>
                  )}
                  {d.bottleneck.by_material.length > 0 && (
                    <>
                      <div className="fp-ins-kv-k">Waiting by material (print time)</div>
                      <BarList
                        color={C[3]}
                        rows={d.bottleneck.by_material.map((q) => ({ key: q.key, label: q.key, value: q.minutes, valueText: `${fmtHours(q.minutes / 60)} · ${q.parts} parts` }))}
                        onClick={(r) => open("bottleneck", `${r.label} parts waiting`, `material:${r.key}`)}
                      />
                    </>
                  )}
                </>
              )}
            </Card>
      ),
    },
    {
      id: "yield",
      section: "Quality",
      node: (
            <Card title="First-pass yield" note="Share of parts whose first print in this range succeeded. Undone Flow steps aren't counted." onCsv={csv("yield")}>
              {d.yield.overall.total === 0 ? (
                <Empty />
              ) : (
                <>
                  {(
                    [
                      ["By product", "product", d.yield.by_product],
                      ["By printer", "printer", d.yield.by_printer],
                      ["By material", "material", d.yield.by_material],
                    ] as const
                  ).map(([label, kind, rows]) => (
                    <React.Fragment key={kind}>
                      <div className="fp-ins-kv-k">{label}</div>
                      <BarList
                        max={1}
                        color={C[1]}
                        rows={rows.map((r) => ({ key: r.key, label: r.key, value: r.rate ?? 0, valueText: `${pct(r.rate)} (${r.passed}/${r.total})` }))}
                        onClick={(r) => open("yield", `First prints · ${r.label}`, `${kind}:${r.key}`)}
                      />
                    </React.Fragment>
                  ))}
                </>
              )}
            </Card>
      ),
    },
    {
      id: "failures",
      section: "Quality",
      node: (
            <Card title="Failure reasons" onCsv={csv("failures")}>
              {d.failures.length === 0 ? (
                <Empty text="No failed prints" />
              ) : (
                <BarList
                  color={C[4]}
                  rows={d.failures.map((f) => ({ key: f.reason, label: f.reason, value: f.count, valueText: `${f.count} · ${usd(f.cost_cents)}` }))}
                  onClick={(r) => open("failures", `Failed prints · ${r.label}`, r.key)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "scrap",
      section: "Quality",
      node: (
            <Card title="Scrap cost" estimate note={NOTE_SCRAP} onCsv={csv("scrap")}>
              <div className="fp-ins-kv">
                <button type="button" onClick={() => open("scrap", "Failed prints")}>
                  <span className="fp-ins-kv-k">This period</span>
                  <span className="fp-ins-kv-v">{usd(d.scrap_cost_cents)}</span>
                  <span className="fp-ins-kv-p">{d.prev_scrap_cost_cents === null ? "No previous" : `Previous ${usd(d.prev_scrap_cost_cents)}`}</span>
                </button>
              </div>
            </Card>
      ),
    },
    {
      id: "revenue",
      section: "Money",
      node: (
            <Card title={`Revenue per ${bucketWord}`} note="Orders placed in the range: line prices plus shipping charged." onCsv={csv("revenue")}>
              {d.money.orders === 0 ? (
                <Empty />
              ) : (
                <>
                  <ColumnChart
                    ariaLabel="Revenue over time"
                    color={C[1]}
                    points={series.map((p) => ({
                      key: p.date,
                      label: shortDate(p.date),
                      value: p.revenue_cents,
                      title: `${shortDate(p.date)}: ${usd(p.revenue_cents)} from ${p.orders_placed} orders`,
                    }))}
                    format={(v) => (v >= 100000 ? `$${Math.round(v / 100000)}k` : `$${Math.round(v / 100)}`)}
                    onBarClick={(p) => open("revenue", `Orders placed · ${p.label}`, p.key)}
                  />
                  <div className="fp-ins-kv">
                    <button type="button" onClick={() => open("revenue", "Orders placed")}>
                      <span className="fp-ins-kv-k">Revenue</span>
                      <span className="fp-ins-kv-v">{usd(d.money.revenue_cents)}</span>
                    </button>
                    <button type="button" onClick={() => open("orders", "Orders placed")}>
                      <span className="fp-ins-kv-k">Orders</span>
                      <span className="fp-ins-kv-v">{d.money.orders}</span>
                    </button>
                    <button type="button" onClick={() => open("aov", "Orders placed")}>
                      <span className="fp-ins-kv-k">Avg order value</span>
                      <span className="fp-ins-kv-v">{d.money.aov_cents === null ? "—" : usd(Math.round(d.money.aov_cents))}</span>
                    </button>
                  </div>
                </>
              )}
            </Card>
      ),
    },
    {
      id: "net_profit",
      section: "Money",
      node: (
            <Card title="Net profit" estimate note={[NOTE_PROFIT, packagingNote].filter(Boolean).join(" ")} onCsv={csv("net_profit")}>
              {d.money.orders === 0 ? (
                <Empty />
              ) : (
                <>
                  <div className="fp-ins-kv">
                    <button type="button" onClick={() => open("net_profit", "Net profit by order")}>
                      <span className="fp-ins-kv-k">Net profit</span>
                      <span className="fp-ins-kv-v">{usd(d.profit.net_cents)}</span>
                      <span className="fp-ins-kv-p">{d.profit.prev_net_cents === null ? "No previous" : `Previous ${usd(d.profit.prev_net_cents)}`}</span>
                    </button>
                    <button type="button" onClick={() => open("net_profit", "Net profit by order")}>
                      <span className="fp-ins-kv-k">Margin</span>
                      <span className="fp-ins-kv-v">{pct(d.profit.margin)}</span>
                      <span className="fp-ins-kv-p">{d.profit.prev_margin === null ? "No previous" : `Previous ${pct(d.profit.prev_margin)}`}</span>
                    </button>
                  </div>
                  <BarList
                    color={C[4]}
                    max={Math.max(1, d.profit.revenue_cents)}
                    rows={[
                      ["Parts cost (catalog)", d.profit.parts_cost_cents],
                      ["Reprints", d.profit.reprint_cost_cents],
                      ["Packaging", d.profit.packaging_cents],
                      ["Shipping cost", d.profit.shipping_cost_cents],
                    ].map(([label, v]) => ({ key: label as string, label: label as string, value: v as number, valueText: usd(v as number) }))}
                    onClick={() => open("net_profit", "Net profit by order")}
                  />
                </>
              )}
            </Card>
      ),
    },
    {
      id: "margin",
      section: "Money",
      node: (
            <Card title="Gross margin by product" estimate note={[NOTE_MARGIN, packagingNote].filter(Boolean).join(" ")} onCsv={csv("products")}>
              {d.products.length === 0 ? (
                <Empty />
              ) : (
                <BarList
                  max={1}
                  color={C[1]}
                  rows={d.products.map((p) => ({
                    key: p.product,
                    label: p.product,
                    value: Math.max(0, p.margin_pct ?? 0),
                    valueText: `${pct(p.margin_pct)} · ${usd(p.revenue_cents - p.cost_cents)}`,
                    color: (p.margin_pct ?? 0) < 0 ? C[4] : undefined,
                  }))}
                  onClick={(r) => open("margin", `Order lines · ${r.label}`, r.key)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "mix",
      section: "Money",
      node: (
            <Card title="Product mix: revenue vs printer time" note="Printer time = catalog print minutes per part, including reprints." onCsv={csv("products")}>
              {d.products.length === 0 ? (
                <Empty />
              ) : (
                <PairBars
                  aLabel="Revenue share"
                  bLabel="Printer time share"
                  rows={d.products.map((p) => ({
                    key: p.product,
                    label: p.product,
                    a: p.revenue_share ?? 0,
                    b: p.minutes_share ?? 0,
                    aText: pct(p.revenue_share),
                    bText: pct(p.minutes_share),
                  }))}
                  onClick={(k) => open("mix", `Order lines · ${k}`, k)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "channel",
      section: "Money",
      node: (
            <Card title="Sales channel" onCsv={csv("channel")}>
              {d.channels.length === 0 ? (
                <Empty />
              ) : (
                <BarList
                  rows={d.channels.map((c, i) => ({
                    key: c.source,
                    label: c.source,
                    value: c.revenue_cents,
                    valueText: `${usd(c.revenue_cents)} · ${c.orders} orders`,
                    color: C[i % INS_COLORS.length],
                  }))}
                  onClick={(r) => open("channel", `${r.label} orders`, r.key)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "repeat",
      section: "Customers",
      node: (
            <Card title="Repeat customers" estimate note={NOTE_CUSTOMERS} onCsv={csv("repeat_rate")}>
              {d.customers.customers === 0 ? (
                <Empty />
              ) : (
                <div className="fp-ins-kv">
                  <button type="button" onClick={() => open("repeat_rate", "Orders placed")}>
                    <span className="fp-ins-kv-k">Repeat rate</span>
                    <span className="fp-ins-kv-v">{pct(d.customers.repeat_rate)}</span>
                    <span className="fp-ins-kv-p">{d.customers.repeat_customers} of {d.customers.customers} customers</span>
                  </button>
                  <button type="button" onClick={() => open("repeat_rate", "Orders placed")}>
                    <span className="fp-ins-kv-k">Time between orders</span>
                    <span className="fp-ins-kv-v">
                      {d.customers.median_days_between_orders === null ? "Not enough data" : `${d.customers.median_days_between_orders.toFixed(1)} days`}
                    </span>
                    <span className="fp-ins-kv-p">median</span>
                  </button>
                </div>
              )}
            </Card>
      ),
    },
    {
      id: "customers",
      section: "Customers",
      node: (
            <Card title="Top customers" estimate note={NOTE_CUSTOMERS} onCsv={csv("customers")}>
              {d.customers.top.length === 0 ? (
                <Empty />
              ) : (
                <BarList
                  color={C[5]}
                  rows={d.customers.top.map((c) => ({
                    key: c.key,
                    label: c.name || "(no name)",
                    value: c.revenue_cents,
                    valueText: `${usd(c.revenue_cents)} · ${c.orders} ${c.orders === 1 ? "order" : "orders"}`,
                  }))}
                  onClick={(r) => open("customers", `Orders · ${r.label}`, r.key)}
                />
              )}
            </Card>
      ),
    },
    {
      id: "filament",
      section: "Materials & printers",
      node: (
            <Card title="Filament used" estimate note={NOTE_FILAMENT} onCsv={csv("filament")}>
              {d.filament.by_material.length === 0 ? (
                <Empty />
              ) : (
                <>
                  <div className="fp-ins-kv-k">
                    Total {Math.round(d.filament.grams).toLocaleString()} g · {usd(d.filament.cost_cents)}
                    {d.filament.failed_grams > 0
                      ? ` · failed prints ${Math.round(d.filament.failed_grams).toLocaleString()} g · ${usd(d.filament.failed_cost_cents)}`
                      : ""}
                  </div>
                  <div className="fp-ins-kv-k">By material</div>
                  <BarList
                    color={C[3]}
                    rows={d.filament.by_material.map((f) => ({ key: f.key, label: f.key, value: f.grams, valueText: `${Math.round(f.grams)} g · ${usd(f.cost_cents)}` }))}
                    onClick={(r) => open("filament", `Prints · ${r.label}`, `material:${r.key}`)}
                  />
                  <div className="fp-ins-kv-k">By color</div>
                  <BarList
                    color={C[5]}
                    rows={d.filament.by_color.map((f) => ({ key: f.key, label: f.key, value: f.grams, swatch: f.hex, valueText: `${Math.round(f.grams)} g · ${usd(f.cost_cents)}` }))}
                    onClick={(r) => open("filament", `Prints · ${r.label}`, `color:${r.key}`)}
                  />
                </>
              )}
            </Card>
      ),
    },
    {
      id: "utilization",
      section: "Materials & printers",
      node: (
            <Card
              title="Printer utilization"
              collectingSince={d.utilization.collecting_since}
              note="Share of tracked time each printer was printing, from its status history."
              onCsv={csv("utilization")}
            >
              {d.utilization.rate === null ? (
                <Empty />
              ) : (
                <BarList
                  max={1}
                  rows={d.utilization.by_printer.map((p) => ({
                    key: p.printer_id,
                    label: p.name,
                    value: p.rate ?? 0,
                    valueText: p.rate === null ? "Not enough data" : `${pct(p.rate)} · ${p.printing_hours.toFixed(1)} of ${p.observed_hours.toFixed(1)} h`,
                  }))}
                  onClick={(r) => open("utilization", `Status history · ${r.label}`, r.key)}
                />
              )}
            </Card>
      ),
    },
  ];
}
