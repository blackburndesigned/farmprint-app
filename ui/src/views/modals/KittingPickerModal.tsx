import React, { useEffect, useMemo, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { Icon } from "../../icons";
import { isThumbnailOnlyUnit } from "../../partThumbnails";
import { Order } from "../../types";

type SortKey = "oldest" | "newest" | "customer";

const SORTS: Array<[SortKey, string]> = [
  ["oldest", "Oldest first"],
  ["newest", "Newest first"],
  ["customer", "Customer A–Z"],
];

function sorted(orders: Order[], by: SortKey): Order[] {
  const list = [...orders];
  if (by === "customer") return list.sort((a, b) => a.customer_name.localeCompare(b.customer_name) || a.created_at.localeCompare(b.created_at));
  const dir = by === "oldest" ? 1 : -1;
  return list.sort((a, b) => dir * a.created_at.localeCompare(b.created_at));
}

/**
 * Print kitting cards for several orders without opening each one: tick the open orders (or
 * "All shown"), then preview them together. One card per order, in the order listed here.
 */
export const KittingPickerModal: React.FC<{
  /** Open orders (not shipped or cancelled). */
  orders: Order[];
  /** Orders ticked when the window opens. */
  initialIds: string[];
  onPreview: (orders: Order[]) => void;
  onClose: () => void;
}> = ({ orders, initialIds, onPreview, onClose }) => {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(initialIds));
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("oldest");
  const anchor = useRef<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? orders.filter((o) => o.customer_name.toLowerCase().includes(q) || o.order_code.toLowerCase().includes(q))
      : orders;
    return sorted(list, sortBy);
  }, [orders, query, sortBy]);

  const pickedOrders = shown.filter((o) => picked.has(o.id));
  // Orders ticked but hidden by the search still print: say so.
  const hiddenPicked = orders.filter((o) => picked.has(o.id) && !shown.some((s) => s.id === o.id)).length;
  const total = pickedOrders.length + hiddenPicked;

  const toggle = (id: string, shift: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      const from = anchor.current ? shown.findIndex((o) => o.id === anchor.current) : -1;
      const to = shown.findIndex((o) => o.id === id);
      if (shift && from >= 0 && to >= 0) {
        const on = !prev.has(id);
        for (const o of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) {
          if (on) next.add(o.id);
          else next.delete(o.id);
        }
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      anchor.current = id;
      return next;
    });

  const preview = () => {
    // Print in the listed order; ticked orders hidden by the search follow, in the same sort.
    const all = sorted(orders, sortBy).filter((o) => picked.has(o.id));
    if (all.length) onPreview(all);
  };

  return (
    <div className="fp-modal-backdrop" onClick={onClose}>
      <div
        className="fp-modal-window"
        role="dialog"
        aria-modal="true"
        aria-label="Print Kitting Cards"
        style={{ width: "min(640px, 94vw)", height: "min(80vh, 760px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fp-modal-header" style={{ flex: "none" }}>
          <div>
            <div className="fp-modal-title">Print Kitting Cards</div>
            <div style={{ fontSize: 12, color: "rgba(235,235,245,0.6)" }}>
              Tick the orders to print. One card per order, each starting on a new page.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="fp-btn fp-btn-sm fp-btn-primary" disabled={total === 0} onClick={preview}>
              <Icon icon={Printer} />
              Preview{total > 0 ? ` (${total})` : ""}
            </button>
            <button type="button" className="fp-btn fp-btn-sm" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
        <div style={{ flex: "none", display: "flex", gap: 8, alignItems: "center", padding: "10px 16px 6px", flexWrap: "wrap" }}>
          <input
            className="fp-input"
            style={{ flex: "1 1 180px", height: 28, fontSize: 12.5 }}
            placeholder="Search by customer or order number…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <select className="fp-select" style={{ height: 28, fontSize: 12 }} value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} aria-label="Order of the cards">
            {SORTS.map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
          <button
            type="button"
            className="fp-btn fp-btn-sm"
            onClick={() => setPicked((prev) => new Set([...prev, ...shown.map((o) => o.id)]))}
            disabled={shown.length === 0}
          >
            {query.trim() ? `Select ${shown.length} shown` : `Select all (${shown.length})`}
          </button>
          <button type="button" className="fp-btn fp-btn-sm" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>
            Clear
          </button>
        </div>
        <div className="fp-modal-body fp-scroll" style={{ flex: "1 1 auto", minHeight: 0, padding: "4px 10px 10px" }}>
          {shown.length === 0 && (
            <div style={{ padding: 28, textAlign: "center", fontSize: 13, color: "rgba(235,235,245,0.6)" }}>
              {orders.length === 0 ? "No open orders." : "No orders match."}
            </div>
          )}
          {shown.map((o) => {
            const parts = o.lines.flatMap((l) => l.units).filter((u) => !isThumbnailOnlyUnit(u)).length;
            return (
              <div
                key={o.id}
                className="fp-kpick-row"
                role="checkbox"
                aria-checked={picked.has(o.id)}
                tabIndex={0}
                data-picked={picked.has(o.id) ? "" : undefined}
                onClick={(e) => toggle(o.id, e.shiftKey)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    toggle(o.id, e.shiftKey);
                  }
                }}
              >
                <input type="checkbox" checked={picked.has(o.id)} readOnly tabIndex={-1} style={{ pointerEvents: "none" }} />
                <span className="fp-kpick-main">
                  <span className="fp-kpick-name">{o.customer_name}</span>
                  <span className="fp-kpick-code">{o.order_code}</span>
                </span>
                {o.is_rush && <span className="fp-kpick-tag rush">RUSH</span>}
                {o.is_on_hold && <span className="fp-kpick-tag">On hold</span>}
                <span className="fp-kpick-meta">
                  {o.lines.length} item{o.lines.length === 1 ? "" : "s"} · {parts} part{parts === 1 ? "" : "s"}
                </span>
              </div>
            );
          })}
        </div>
        <div style={{ flex: "none", padding: "8px 16px", borderTop: "1px solid var(--border-subtle)", fontSize: 12, color: "rgba(235,235,245,0.62)" }}>
          {total} selected{hiddenPicked > 0 ? ` (${hiddenPicked} hidden by the search)` : ""} · Shift-click to tick a range
        </div>
      </div>
    </div>
  );
};
