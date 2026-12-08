import React from "react";
import { actorDevice } from "../../deviceLabel";
import { Order, PartUnit, TransitionRequest } from "../../types";
import { Check } from "lucide-react";
import { Icon } from "../../icons";
import { stepLabel } from "../../settingsStore";

/** "Mark Entire Order <last step>" confirmation: moves every unfinished part of the order to the last step (stored as Ready, named by the shop). */
export const BulkOrderConfirmModal: React.FC<{
  pendingBulkOrder: { order: Order; unfinishedUnits: PartUnit[] };
  onCloseBulkOrder: () => void;
  onRunTransition: (req: TransitionRequest) => void;
}> = ({ pendingBulkOrder, onCloseBulkOrder, onRunTransition }) => {
  const last = stepLabel("Ready");
  return (
  <div className="fp-modal-backdrop" onClick={onCloseBulkOrder}>
    <div
      className="fp-modal-window" role="dialog" aria-modal="true"
      style={{ width: "min(560px, 92vw)", padding: 18 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>
        Mark Entire Order {last} — {pendingBulkOrder.order.order_code}
      </div>
      <div
        style={{
          fontSize: 12.5,
          color: "rgba(235,235,245,0.68)",
          marginBottom: 12,
        }}
      >
        The following {pendingBulkOrder.unfinishedUnits.length} part(s) are
        not yet marked {last}. Confirming will transition all of them to{" "}
        <strong>{last}</strong> and record an auditable batch event in Flow:
      </div>
      <div
        style={{
          maxHeight: 200,
          overflowY: "auto",
          display: "grid",
          gap: 6,
          marginBottom: 14,
        }}
      >
        {pendingBulkOrder.unfinishedUnits.map((u) => (
          <div
            key={u.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "6px 10px",
              background: "rgba(255,255,255,0.05)",
              borderRadius: 8,
              fontSize: 12,
            }}
          >
            <span>
              {u.part_name} ({u.filament_name})
            </span>
            <span className="fp-badge fp-badge-amber">
              {stepLabel(u.state)} → {last}
            </span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button className="fp-btn" onClick={onCloseBulkOrder}>
          Cancel
        </button>
        <button
          className="fp-btn fp-btn-green"
          onClick={() => {
            const ord = pendingBulkOrder.order;
            const ids = pendingBulkOrder.unfinishedUnits.map((u) => u.id);
            onCloseBulkOrder();
            onRunTransition({
              unit_ids: ids,
              to_state: "Ready",
              actor_device: actorDevice(),
              source_surface: "Mark Order Confirmation Modal",
              printer_id: null,
              action_label: `Marked ${ord.order_code} ${last}`,
              failure_reason: null,
              failure_note: null,
            });
          }}
        >
          <Icon icon={Check} /> Confirm &amp; Move {pendingBulkOrder.unfinishedUnits.length} Parts to {last}
        </button>
      </div>
    </div>
  </div>
);
};
