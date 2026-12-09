//! Filament inventory: spools under each color and a ledger of every gram that leaves or
//! joins stock (plan: docs/plans/filament-inventory.md). Local only: nothing here is
//! published or synced. Additive tables; the schema version stays 3.
//!
//! Rules kept in one place:
//! - A unit deducts its part's typed grams when it first enters Printed or later from a state
//!   before Printed. Moving back, or Undo, reverses exactly what was posted.
//! - A failed print deducts the percent the user gave (100% when skipped).
//! - Draw order: open spools, oldest opened first. When they run out, sealed spools are never
//!   opened automatically: the rest is posted with no spool and waits until the user picks
//!   which sealed spool to open (`open_spool` then moves it).
//! - Overstock pulls, sample-shop orders and Test bench orders never deduct
//!   (`order_skips_inventory` is the one check).

use crate::models::{CoreError, CoreResult};
use crate::sample::SAMPLE_ID_PREFIX;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

/// `shop_settings` key holding [`InventorySettings`].
pub const INVENTORY_KEY: &str = "inventory";
/// `orders.source` of orders made by the Test bench burst in New Order. Behaves like a manual
/// order everywhere except inventory, where it never deducts and never counts as demand.
pub const TEST_BENCH_SOURCE: &str = "test_bench";
/// Ledger note on a shortfall row posted while a sealed spool was on the shelf: it waits for
/// the user to pick which spool to open, then moves there.
pub const AWAITING_PICK: &str = "awaiting_pick";

pub const KIND_PRINT: &str = "print";
pub const KIND_FAILED: &str = "failed";
pub const KIND_ADD: &str = "add";
pub const KIND_OPEN: &str = "open";
pub const KIND_WEIGH: &str = "weigh";
pub const KIND_CORRECT: &str = "correct";
pub const KIND_OPENING: &str = "opening";

pub const SPOOL_SEALED: &str = "sealed";
pub const SPOOL_OPEN: &str = "open";
pub const SPOOL_FINISHED: &str = "finished";

/// Below this many grams a spool counts as empty (float dust from splitting grams).
const EPS: f64 = 1e-6;

pub(crate) const TABLES_SQL: &str = "
CREATE TABLE IF NOT EXISTS filament_spools (
    id TEXT PRIMARY KEY,
    filament_id TEXT NOT NULL,
    state TEXT NOT NULL,
    initial_grams REAL,
    remaining_grams REAL NOT NULL,
    tare_grams REAL,
    price_cents INTEGER,
    vendor TEXT,
    note TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL,
    opened_at TEXT,
    finished_at TEXT,
    verified_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_filament_spools_filament ON filament_spools(filament_id);
CREATE TABLE IF NOT EXISTS filament_ledger (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    filament_id TEXT NOT NULL,
    spool_id TEXT NOT NULL DEFAULT '',
    grams_delta REAL NOT NULL,
    unit_id TEXT,
    attempt INTEGER,
    order_id TEXT,
    order_code TEXT,
    label TEXT NOT NULL DEFAULT '',
    flow_event_id TEXT,
    actor_device TEXT NOT NULL DEFAULT '',
    reversed_at TEXT,
    reversed_by_event_id TEXT,
    restored_to_spool_id TEXT,
    note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_filament_ledger_filament ON filament_ledger(filament_id, seq);
CREATE INDEX IF NOT EXISTS idx_filament_ledger_unit ON filament_ledger(unit_id);
CREATE INDEX IF NOT EXISTS idx_filament_ledger_event ON filament_ledger(flow_event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_filament_ledger_once
    ON filament_ledger(unit_id, attempt, kind, filament_id, spool_id)
    WHERE reversed_at IS NULL AND kind IN ('print', 'failed');
";

/// Nullable per-color settings on `filaments` (additive).
pub const FILAMENT_STOCK_COLUMNS: [(&str, &str); 3] = [
    ("low_stock_grams", "REAL"),
    ("spool_tare_grams", "REAL"),
    ("spool_net_grams", "REAL"),
];

fn now_utc() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// Inventory settings (`shop_settings` key `inventory`). Written once with the plan's
/// approved defaults as visible settings; nothing in the code paths hard-codes them.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct InventorySettings {
    /// When deduction started (UTC). Nothing printed before it is counted (no backfill).
    pub tracking_since: String,
    /// Shop low-stock level in grams; a color's own `low_stock_grams` wins. None = not set.
    pub default_low_stock_grams: Option<f64>,
    /// Prefill for the failed-print prompt, percent of the part's grams (0..100).
    pub failed_print_percent: f64,
    /// Confidence margin: this share (0..1) of grams deducted since the last weigh-in...
    pub margin_pct: f64,
    /// ...but at least this many grams.
    pub margin_min_grams: f64,
    pub few_copies_n: i64,
    pub usage_window_days: i64,
    pub safety_days: i64,
    /// Supplier lead time in days; None = blank (0).
    pub lead_time_days: Option<i64>,
    pub vendor_lead_times: HashMap<String, i64>,
    pub include_on_hold_in_forecast: bool,
    pub print_notices_enabled: bool,
    pub muted_filament_ids: Vec<String>,
    pub onboarding_done: bool,
}

impl Default for InventorySettings {
    fn default() -> Self {
        Self {
            tracking_since: String::new(),
            default_low_stock_grams: Some(200.0),
            failed_print_percent: 100.0,
            margin_pct: 0.10,
            margin_min_grams: 10.0,
            few_copies_n: 3,
            usage_window_days: 60,
            safety_days: 7,
            lead_time_days: None,
            vendor_lead_times: HashMap::new(),
            include_on_hold_in_forecast: false,
            print_notices_enabled: true,
            muted_filament_ids: Vec::new(),
            onboarding_done: false,
        }
    }
}

/// One physical roll (`filament_spools`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Spool {
    pub id: String,
    pub filament_id: String,
    /// "sealed" | "open" | "finished".
    pub state: String,
    /// Net filament grams when new. None = unknown (opening balance).
    pub initial_grams: Option<f64>,
    pub remaining_grams: f64,
    /// Empty spool + core grams. None = unknown.
    pub tare_grams: Option<f64>,
    pub price_cents: Option<i64>,
    pub vendor: Option<String>,
    pub note: String,
    pub added_at: String,
    pub opened_at: Option<String>,
    pub finished_at: Option<String>,
    /// Last weigh-in or hand count. None = never ("Not weighed yet").
    pub verified_at: Option<String>,
    /// How `verified_at` was last set: "weighed", "counted" (a typed total) or "added" (the
    /// grams typed when the spool was added). None when never verified. Read-only, filled in
    /// by the snapshot from the ledger.
    #[serde(default)]
    pub verified_how: Option<String>,
}

/// One ledger row (`filament_ledger`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LedgerRow {
    pub seq: i64,
    pub id: String,
    pub at: String,
    pub kind: String,
    pub filament_id: String,
    /// "" when the grams could not be assigned to a spool.
    pub spool_id: String,
    /// Signed grams; negative = used.
    pub grams_delta: f64,
    pub unit_id: Option<String>,
    pub attempt: Option<i64>,
    pub order_id: Option<String>,
    pub order_code: Option<String>,
    pub label: String,
    pub flow_event_id: Option<String>,
    pub actor_device: String,
    pub reversed_at: Option<String>,
    pub reversed_by_event_id: Option<String>,
    pub restored_to_spool_id: Option<String>,
    pub note: String,
}

/// Stock figures for one color, worked out from its spools and the ledger.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct ColorStock {
    pub filament_id: String,
    /// The color has (or had) at least one spool. False = Not tracked.
    pub has_spools: bool,
    /// Open + sealed spools' remaining grams.
    pub on_hand_grams: f64,
    pub open_count: i64,
    pub sealed_count: i64,
    /// Some open or sealed spool was never weighed or counted.
    pub unverified: bool,
    /// Newest weigh-in or hand count among its open and sealed spools.
    pub last_verified_at: Option<String>,
    /// Grams printed with no spool to draw from (active rows with no spool).
    pub shortfall_grams: f64,
    /// Grams printed after the open spool ran out while a sealed spool was on the shelf.
    pub awaiting_pick_grams: f64,
    /// Ask which sealed spool to open (awaiting grams and a sealed spool exist).
    pub needs_spool_pick: bool,
    /// Queue demand: grams of Queued, Staged and Printing units in this color (on-hold
    /// orders excluded unless the setting says so; sample and Test bench orders never).
    pub needed_grams: f64,
    /// Grams printed (print and failed rows, not reversed) since the color was last weighed
    /// or counted; since tracking started when never. Feeds the confidence margin.
    #[serde(default)]
    pub used_since_verified_grams: f64,
    pub low_stock_grams: Option<f64>,
    pub spool_tare_grams: Option<f64>,
    pub spool_net_grams: Option<f64>,
}

/// Everything the Filament page needs, carried in the snapshot (local only).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct InventorySnapshot {
    pub settings: InventorySettings,
    pub spools: Vec<Spool>,
    pub colors: Vec<ColorStock>,
}

/// A difference `reconcile_inventory` found. Reported, never fixed automatically.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ReconcileIssue {
    pub filament_id: String,
    pub spool_id: Option<String>,
    /// What the ledger (or the spools, for the color total) says.
    pub expected_grams: f64,
    /// What is stored.
    pub actual_grams: f64,
    pub what: String,
}

/// What a unit's state change means for stock. Built by `transition_units`.
pub struct TransitionHook<'a> {
    pub unit_id: &'a str,
    pub order_id: &'a str,
    pub order_code: &'a str,
    pub label: &'a str,
    pub part_id: &'a str,
    pub prev_filament_id: &'a str,
    pub filament_id: &'a str,
    pub from_state: &'a str,
    /// The state the unit ends in (Queued for a failure).
    pub to_state: &'a str,
    pub is_failed: bool,
    /// The unit's `reprint_count` before this move: the attempt that printed or failed.
    pub attempt: i64,
    pub flow_event_id: &'a str,
    pub actor_device: &'a str,
    pub opts: &'a InventoryOpts,
}

/// Per-action inventory options for `transition_units_with`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct InventoryOpts {
    /// Never deduct for this action (the overstock pull: nothing was printed).
    pub skip_inventory: bool,
    /// For a failure: the percent of the part's grams used (0..100). None = the settings
    /// prefill (100% unless changed): skipping the prompt counts as the full part.
    pub failed_percent: Option<f64>,
}

/// States that mean the part was printed (or later). Moving into one deducts.
pub fn is_consumed_state(state: &str) -> bool {
    matches!(
        state.trim(),
        "Printed"
            | "Post-Processing"
            | "PostProcess"
            | "Post-Process"
            | "PostProcessing"
            | "PostProcessed"
            | "Assembled"
            | "Ready"
            | "Processed"
            | "Packed"
            | "Shipped"
            | "Closed"
    )
}

/// The one place that decides an order never touches stock: the sample shop's orders and
/// Test bench orders. A future marker plugs in here.
pub fn order_skips_inventory(conn: &Connection, order_id: &str) -> CoreResult<bool> {
    if order_id.starts_with(SAMPLE_ID_PREFIX) {
        return Ok(true);
    }
    let source: Option<String> = conn
        .query_row(
            "SELECT source FROM orders WHERE id = ?1",
            params![order_id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(source.as_deref() == Some(TEST_BENCH_SOURCE))
}

/// SQL condition (on an `orders o` alias) matching orders that count for inventory. Kept next
/// to `order_skips_inventory` so the two never disagree.
pub(crate) const COUNTED_ORDER_SQL: &str = "o.id NOT GLOB 'sample-*' AND o.source <> 'test_bench'";

// ---------------------------------------------------------------------------------------
// Settings

pub fn get_settings(conn: &Connection) -> CoreResult<InventorySettings> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM shop_settings WHERE key = ?1",
            params![INVENTORY_KEY],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default())
}

/// Saves the settings. `tracking_since` can't be moved by the UI: the stored one is kept.
pub fn set_settings(conn: &Connection, mut s: InventorySettings) -> CoreResult<InventorySettings> {
    let cur = get_settings(conn)?;
    if !cur.tracking_since.is_empty() {
        s.tracking_since = cur.tracking_since;
    }
    if !(0.0..=100.0).contains(&s.failed_print_percent) {
        return Err(CoreError::Validation(
            "The failed-print percent must be between 0 and 100.".into(),
        ));
    }
    conn.execute(
        "INSERT INTO shop_settings (key, value_json) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![INVENTORY_KEY, serde_json::to_string(&s).unwrap_or_default()],
    )?;
    Ok(s)
}

// ---------------------------------------------------------------------------------------
// Opening balances (first run after upgrade, and colors that got grams some other way)

/// Creates the tables if needed (called from `init_schema`).
pub fn init_tables(conn: &Connection) -> CoreResult<()> {
    conn.execute_batch(TABLES_SQL)?;
    Ok(())
}

/// Writes the settings once (with `tracking_since = now`) and gives every color that has a
/// count but no spool one open, Unverified spool holding that count. Safe on every open.
pub fn ensure_opening_balances(conn: &Connection) -> CoreResult<()> {
    let now = now_utc();
    let exists: Option<String> = conn
        .query_row(
            "SELECT key FROM shop_settings WHERE key = ?1",
            params![INVENTORY_KEY],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_none() {
        let s = InventorySettings {
            tracking_since: now.clone(),
            ..Default::default()
        };
        conn.execute(
            "INSERT OR IGNORE INTO shop_settings (key, value_json) VALUES (?1, ?2)",
            params![INVENTORY_KEY, serde_json::to_string(&s).unwrap_or_default()],
        )?;
    }
    let ids: Vec<String> = {
        let mut stmt = conn.prepare(
            "SELECT f.id FROM filaments f
             WHERE f.grams_remaining > 0
               AND NOT EXISTS (SELECT 1 FROM filament_spools s WHERE s.filament_id = f.id)",
        )?;
        let rows = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<Vec<String>, _>>()?;
        rows
    };
    for id in ids {
        ensure_opening_spool(conn, &id, &now)?;
    }
    Ok(())
}

/// One open spool for a color that has a typed count and no spools yet. Its size is unknown
/// and it has never been weighed. Returns true when a spool was created.
fn ensure_opening_spool(conn: &Connection, filament_id: &str, now: &str) -> CoreResult<bool> {
    let row: Option<f64> = conn
        .query_row(
            "SELECT grams_remaining FROM filaments f WHERE id = ?1
               AND NOT EXISTS (SELECT 1 FROM filament_spools s WHERE s.filament_id = f.id)",
            params![filament_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(grams) = row.filter(|g| *g > 0.0) else {
        return Ok(false);
    };
    let spool_id = new_spool_id();
    conn.execute(
        "INSERT INTO filament_spools (id, filament_id, state, initial_grams, remaining_grams, added_at, opened_at, note)
         VALUES (?1, ?2, 'open', NULL, ?3, ?4, ?4, 'Opening balance')",
        params![spool_id, filament_id, grams, now],
    )?;
    insert_row(
        conn,
        &NewRow {
            kind: KIND_OPENING,
            filament_id,
            spool_id: &spool_id,
            grams_delta: grams,
            label: "Opening balance",
            actor_device: "FarmPrint",
            ..Default::default()
        },
        now,
    )?;
    Ok(true)
}

fn new_spool_id() -> String {
    format!("spool-{}", Uuid::new_v4().simple())
}

// ---------------------------------------------------------------------------------------
// Ledger rows

#[derive(Default)]
struct NewRow<'a> {
    kind: &'a str,
    filament_id: &'a str,
    spool_id: &'a str,
    grams_delta: f64,
    unit_id: Option<&'a str>,
    attempt: Option<i64>,
    order_id: Option<&'a str>,
    order_code: Option<&'a str>,
    label: &'a str,
    flow_event_id: Option<&'a str>,
    actor_device: &'a str,
    note: &'a str,
}

fn insert_row(conn: &Connection, r: &NewRow<'_>, now: &str) -> CoreResult<String> {
    let id = format!("led-{}", Uuid::new_v4().simple());
    conn.execute(
        "INSERT INTO filament_ledger (id, at, kind, filament_id, spool_id, grams_delta, unit_id, attempt,
                order_id, order_code, label, flow_event_id, actor_device, note)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            id,
            now,
            r.kind,
            r.filament_id,
            r.spool_id,
            r.grams_delta,
            r.unit_id,
            r.attempt,
            r.order_id,
            r.order_code,
            r.label,
            r.flow_event_id,
            r.actor_device,
            r.note
        ],
    )?;
    Ok(id)
}

const ROW_COLS: &str =
    "seq, id, at, kind, filament_id, spool_id, grams_delta, unit_id, attempt, order_id,
    order_code, label, flow_event_id, actor_device, reversed_at, reversed_by_event_id,
    restored_to_spool_id, note";

fn row_from(r: &rusqlite::Row<'_>) -> rusqlite::Result<LedgerRow> {
    Ok(LedgerRow {
        seq: r.get(0)?,
        id: r.get(1)?,
        at: r.get(2)?,
        kind: r.get(3)?,
        filament_id: r.get(4)?,
        spool_id: r.get(5)?,
        grams_delta: r.get(6)?,
        unit_id: r.get(7)?,
        attempt: r.get(8)?,
        order_id: r.get(9)?,
        order_code: r.get(10)?,
        label: r.get(11)?,
        flow_event_id: r.get(12)?,
        actor_device: r.get(13)?,
        reversed_at: r.get(14)?,
        reversed_by_event_id: r.get(15)?,
        restored_to_spool_id: r.get(16)?,
        note: r.get(17)?,
    })
}

fn rows_where(
    conn: &Connection,
    cond: &str,
    args: &[&dyn rusqlite::ToSql],
) -> CoreResult<Vec<LedgerRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {ROW_COLS} FROM filament_ledger WHERE {cond} ORDER BY seq"
    ))?;
    let rows = stmt
        .query_map(args, row_from)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Ledger rows, newest first, optionally for one color (paged).
pub fn ledger_rows(
    conn: &Connection,
    filament_id: Option<&str>,
    limit: i64,
    offset: i64,
) -> CoreResult<Vec<LedgerRow>> {
    let (cond, fid) = match filament_id {
        Some(f) => ("filament_id = ?1", f.to_string()),
        None => ("?1 = ?1", String::new()),
    };
    let mut stmt = conn.prepare(&format!(
        "SELECT {ROW_COLS} FROM filament_ledger WHERE {cond} ORDER BY seq DESC LIMIT ?2 OFFSET ?3"
    ))?;
    let rows = stmt
        .query_map(params![fid, limit.max(1), offset.max(0)], row_from)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

// ---------------------------------------------------------------------------------------
// Drawing grams from spools

struct UnitCtx<'a> {
    unit_id: &'a str,
    attempt: i64,
    filament_id: &'a str,
    order_id: &'a str,
    order_code: &'a str,
    label: &'a str,
    flow_event_id: Option<&'a str>,
    actor_device: &'a str,
}

fn spool_count(conn: &Connection, filament_id: &str, state: &str) -> CoreResult<i64> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM filament_spools WHERE filament_id = ?1 AND state = ?2",
        params![filament_id, state],
        |r| r.get(0),
    )?)
}

/// Takes `grams` from the color's open spools, oldest opened first. A spool that reaches 0
/// is finished. Returns (spool id, grams) pieces; any rest comes back with spool id "".
fn draw(
    conn: &Connection,
    filament_id: &str,
    grams: f64,
    now: &str,
) -> CoreResult<Vec<(String, f64)>> {
    let open: Vec<(String, f64)> = {
        let mut stmt = conn.prepare(
            "SELECT id, remaining_grams FROM filament_spools
             WHERE filament_id = ?1 AND state = 'open'
             ORDER BY COALESCE(opened_at, added_at), added_at, rowid",
        )?;
        let rows = stmt
            .query_map(params![filament_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let mut need = grams;
    let mut out = Vec::new();
    for (sid, rem) in open {
        if need <= EPS {
            break;
        }
        if rem <= EPS {
            continue;
        }
        let take = need.min(rem);
        let left = rem - take;
        if left <= EPS {
            conn.execute(
                "UPDATE filament_spools SET remaining_grams = 0, state = 'finished', finished_at = ?1 WHERE id = ?2",
                params![now, sid],
            )?;
        } else {
            conn.execute(
                "UPDATE filament_spools SET remaining_grams = ?1 WHERE id = ?2",
                params![left, sid],
            )?;
        }
        out.push((sid, take));
        need -= take;
    }
    if need > EPS {
        out.push((String::new(), need));
    }
    Ok(out)
}

/// Posts a consumption (`print` or `failed`) of `grams` for the unit, drawing from spools.
fn post_draw(
    conn: &Connection,
    c: &UnitCtx<'_>,
    kind: &str,
    grams: f64,
    now: &str,
) -> CoreResult<()> {
    if grams <= EPS {
        return Ok(());
    }
    ensure_opening_spool(conn, c.filament_id, now)?;
    for (sid, g) in draw(conn, c.filament_id, grams, now)? {
        // Grams with no open spool wait for a pick when a sealed spool is on the shelf.
        let note = if sid.is_empty() && spool_count(conn, c.filament_id, SPOOL_SEALED)? > 0 {
            AWAITING_PICK
        } else {
            ""
        };
        insert_row(
            conn,
            &NewRow {
                kind,
                filament_id: c.filament_id,
                spool_id: &sid,
                grams_delta: -g,
                unit_id: Some(c.unit_id),
                attempt: Some(c.attempt),
                order_id: Some(c.order_id),
                order_code: Some(c.order_code),
                label: c.label,
                flow_event_id: c.flow_event_id,
                actor_device: c.actor_device,
                note,
            },
            now,
        )?;
    }
    recompute_cache(conn, c.filament_id)?;
    Ok(())
}

/// Posts unless an active row for this unit, attempt, kind and color already exists, so a
/// repeated call never deducts twice.
fn post_if_absent(
    conn: &Connection,
    c: &UnitCtx<'_>,
    kind: &str,
    grams: f64,
    now: &str,
) -> CoreResult<bool> {
    let n: i64 = conn.query_row(
        "SELECT COUNT(*) FROM filament_ledger
         WHERE unit_id = ?1 AND attempt = ?2 AND kind = ?3 AND filament_id = ?4 AND reversed_at IS NULL",
        params![c.unit_id, c.attempt, kind, c.filament_id],
        |r| r.get(0),
    )?;
    if n > 0 || grams <= EPS {
        return Ok(false);
    }
    post_draw(conn, c, kind, grams, now)?;
    Ok(true)
}

/// Reverses one row: puts its grams back on the spool it came from (or, when that spool was
/// finished since, on the color's newest open spool; with none open, the spool is reopened).
fn reverse_row(
    conn: &Connection,
    row: &LedgerRow,
    by_event: Option<&str>,
    now: &str,
) -> CoreResult<()> {
    if row.reversed_at.is_some() {
        return Ok(());
    }
    let credit = -row.grams_delta;
    let mut restored_to: Option<String> = None;
    if !row.spool_id.is_empty() && credit.abs() > EPS {
        let state: Option<String> = conn
            .query_row(
                "SELECT state FROM filament_spools WHERE id = ?1",
                params![row.spool_id],
                |r| r.get(0),
            )
            .optional()?;
        match state.as_deref() {
            Some(SPOOL_FINISHED) => {
                let newest_open: Option<String> = conn
                    .query_row(
                        "SELECT id FROM filament_spools WHERE filament_id = ?1 AND state = 'open'
                         ORDER BY COALESCE(opened_at, added_at) DESC, rowid DESC LIMIT 1",
                        params![row.filament_id],
                        |r| r.get(0),
                    )
                    .optional()?;
                match newest_open {
                    Some(other) => {
                        conn.execute(
                            "UPDATE filament_spools SET remaining_grams = remaining_grams + ?1 WHERE id = ?2",
                            params![credit, other],
                        )?;
                        restored_to = Some(other);
                    }
                    None => {
                        conn.execute(
                            "UPDATE filament_spools SET remaining_grams = remaining_grams + ?1, state = 'open', finished_at = NULL WHERE id = ?2",
                            params![credit, row.spool_id],
                        )?;
                    }
                }
            }
            Some(_) => {
                conn.execute(
                    "UPDATE filament_spools SET remaining_grams = remaining_grams + ?1 WHERE id = ?2",
                    params![credit, row.spool_id],
                )?;
            }
            None => {} // spool gone with its color: nothing to put back
        }
    }
    conn.execute(
        "UPDATE filament_ledger SET reversed_at = ?1, reversed_by_event_id = ?2, restored_to_spool_id = ?3
         WHERE id = ?4 AND reversed_at IS NULL",
        params![now, by_event, restored_to, row.id],
    )?;
    recompute_cache(conn, &row.filament_id)?;
    Ok(())
}

/// `filaments.grams_remaining` = the color's open and sealed spools, once it has spools.
fn recompute_cache(conn: &Connection, filament_id: &str) -> CoreResult<()> {
    conn.execute(
        "UPDATE filaments SET grams_remaining = (
             SELECT COALESCE(SUM(remaining_grams), 0) FROM filament_spools
             WHERE filament_id = ?1 AND state <> 'finished')
         WHERE id = ?1 AND EXISTS (SELECT 1 FROM filament_spools WHERE filament_id = ?1)",
        params![filament_id],
    )?;
    Ok(())
}

fn part_grams(conn: &Connection, part_id: &str) -> CoreResult<f64> {
    Ok(conn
        .query_row(
            "SELECT grams FROM catalog_parts WHERE id = ?1",
            params![part_id],
            |r| r.get::<_, f64>(0),
        )
        .optional()?
        .unwrap_or(0.0)
        .max(0.0))
}

// ---------------------------------------------------------------------------------------
// Hooks

/// Called by `transition_units` for each unit, inside its transaction.
pub fn on_transition(conn: &Connection, h: &TransitionHook<'_>, now: &str) -> CoreResult<()> {
    let skip = h.opts.skip_inventory || order_skips_inventory(conn, h.order_id)?;
    let ctx = UnitCtx {
        unit_id: h.unit_id,
        attempt: h.attempt,
        filament_id: h.filament_id,
        order_id: h.order_id,
        order_code: h.order_code,
        label: h.label,
        flow_event_id: Some(h.flow_event_id),
        actor_device: h.actor_device,
    };
    if h.is_failed {
        // A failure while printing used filament. A failure found after printing keeps its
        // print row and adds nothing; a part that never started used nothing.
        if h.from_state == "Printing" && !skip {
            let pct = match h.opts.failed_percent {
                Some(p) => p,
                None => get_settings(conn)?.failed_print_percent,
            }
            .clamp(0.0, 100.0);
            let grams = part_grams(conn, h.part_id)? * pct / 100.0;
            post_if_absent(conn, &ctx, KIND_FAILED, grams, now)?;
        }
        return Ok(());
    }
    let from_c = is_consumed_state(h.from_state);
    let to_c = is_consumed_state(h.to_state);
    if !from_c && to_c {
        if !skip {
            let grams = part_grams(conn, h.part_id)?;
            post_if_absent(conn, &ctx, KIND_PRINT, grams, now)?;
        }
    } else if from_c && !to_c {
        let rows = rows_where(
            conn,
            "unit_id = ?1 AND attempt = ?2 AND kind = 'print' AND reversed_at IS NULL",
            &[&h.unit_id, &h.attempt],
        )?;
        for r in rows {
            reverse_row(conn, &r, Some(h.flow_event_id), now)?;
        }
    } else if from_c && to_c && h.prev_filament_id != h.filament_id {
        recolor(
            conn,
            h.unit_id,
            h.filament_id,
            Some(h.flow_event_id),
            h.actor_device,
            now,
        )?;
    }
    Ok(())
}

/// A unit's color changed after its filament was posted: the filament really was the other
/// one, so its active rows move to the new color.
pub fn recolor(
    conn: &Connection,
    unit_id: &str,
    new_filament_id: &str,
    flow_event_id: Option<&str>,
    actor_device: &str,
    now: &str,
) -> CoreResult<()> {
    let rows = rows_where(
        conn,
        "unit_id = ?1 AND kind IN ('print', 'failed') AND reversed_at IS NULL AND filament_id <> ?2",
        &[&unit_id, &new_filament_id],
    )?;
    for r in rows {
        reverse_row(conn, &r, flow_event_id, now)?;
        let ctx = UnitCtx {
            unit_id,
            attempt: r.attempt.unwrap_or(0),
            filament_id: new_filament_id,
            order_id: r.order_id.as_deref().unwrap_or(""),
            order_code: r.order_code.as_deref().unwrap_or(""),
            label: &r.label,
            flow_event_id,
            actor_device,
        };
        post_if_absent(conn, &ctx, &r.kind, -r.grams_delta, now)?;
    }
    Ok(())
}

/// Called by `undo_flow_event` for each event it actually reverted. Reverses only the rows
/// that event itself posted, and re-posts the rows that event had reversed (moving back, or
/// a recolor). Rows already reversed are never touched again, so Undo works exactly once.
pub fn undo_event(
    conn: &Connection,
    event_id: &str,
    undo_event_id: &str,
    actor_device: &str,
    now: &str,
) -> CoreResult<()> {
    for r in rows_where(
        conn,
        "flow_event_id = ?1 AND reversed_at IS NULL",
        &[&event_id],
    )? {
        reverse_row(conn, &r, None, now)?;
    }
    for r in rows_where(
        conn,
        "reversed_by_event_id = ?1 AND kind IN ('print', 'failed')",
        &[&event_id],
    )? {
        let ctx = UnitCtx {
            unit_id: r.unit_id.as_deref().unwrap_or(""),
            attempt: r.attempt.unwrap_or(0),
            filament_id: &r.filament_id,
            order_id: r.order_id.as_deref().unwrap_or(""),
            order_code: r.order_code.as_deref().unwrap_or(""),
            label: &r.label,
            flow_event_id: Some(undo_event_id),
            actor_device,
        };
        post_if_absent(conn, &ctx, &r.kind, -r.grams_delta, now)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------
// Spools

/// Input for `add_spool`. Grams are net filament; nothing is guessed.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct AddSpoolInput {
    pub filament_id: String,
    /// Net filament when new. Required unless `remaining_grams` is given.
    pub initial_grams: Option<f64>,
    /// What's on it now (an already-open roll). None = `initial_grams`.
    pub remaining_grams: Option<f64>,
    pub sealed: bool,
    pub tare_grams: Option<f64>,
    pub price_cents: Option<i64>,
    pub vendor: Option<String>,
    pub note: String,
    /// Update the color's cost per kg from this roll's price (price ÷ net kg).
    pub use_price_for_estimates: bool,
}

pub fn add_spool(
    conn: &Connection,
    input: &AddSpoolInput,
    actor_device: &str,
) -> CoreResult<String> {
    let now = now_utc();
    let exists: Option<String> = conn
        .query_row(
            "SELECT id FROM filaments WHERE id = ?1",
            params![input.filament_id],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_none() {
        return Err(CoreError::Validation("That color no longer exists.".into()));
    }
    let positive = |v: Option<f64>| v.filter(|g| g.is_finite() && *g > 0.0);
    let initial = positive(input.initial_grams);
    let remaining = positive(input.remaining_grams).or(initial);
    let Some(remaining) = remaining else {
        return Err(CoreError::Validation(
            "Enter how many grams of filament are on the spool.".into(),
        ));
    };
    if let Some(i) = initial {
        if remaining > i + EPS {
            return Err(CoreError::Validation(
                "What's left can't be more than the spool's size.".into(),
            ));
        }
    }
    let tare = positive(input.tare_grams);
    let price = input.price_cents.filter(|p| *p >= 0);
    let vendor = input
        .vendor
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(str::to_string);
    let state = if input.sealed {
        SPOOL_SEALED
    } else {
        SPOOL_OPEN
    };
    let spool_id = new_spool_id();
    conn.execute(
        "INSERT INTO filament_spools (id, filament_id, state, initial_grams, remaining_grams, tare_grams,
             price_cents, vendor, note, added_at, opened_at, verified_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?10)",
        params![
            spool_id,
            input.filament_id,
            state,
            initial,
            remaining,
            tare,
            price,
            vendor,
            input.note.trim(),
            now,
            if input.sealed { None } else { Some(now.clone()) }
        ],
    )?;
    insert_row(
        conn,
        &NewRow {
            kind: KIND_ADD,
            filament_id: &input.filament_id,
            spool_id: &spool_id,
            grams_delta: remaining,
            label: "Added a spool",
            actor_device,
            ..Default::default()
        },
        &now,
    )?;
    // The color remembers this roll's size and empty weight as defaults for the next one.
    if let Some(i) = initial {
        conn.execute(
            "UPDATE filaments SET spool_net_grams = ?1 WHERE id = ?2",
            params![i, input.filament_id],
        )?;
    }
    if let Some(t) = tare {
        conn.execute(
            "UPDATE filaments SET spool_tare_grams = ?1 WHERE id = ?2",
            params![t, input.filament_id],
        )?;
    }
    if input.use_price_for_estimates {
        if let (Some(p), Some(i)) = (price, initial) {
            conn.execute(
                "UPDATE filaments SET cost_per_kg = ?1 WHERE id = ?2",
                params![(p as f64 / 100.0) / (i / 1000.0), input.filament_id],
            )?;
        }
    }
    recompute_cache(conn, &input.filament_id)?;
    Ok(spool_id)
}

fn spool_row(conn: &Connection, spool_id: &str) -> CoreResult<Spool> {
    conn.query_row(
        &format!("SELECT {SPOOL_COLS} FROM filament_spools WHERE id = ?1"),
        params![spool_id],
        spool_from,
    )
    .optional()?
    .ok_or_else(|| CoreError::Validation("That spool no longer exists.".into()))
}

/// Opens a sealed spool (the user's pick). Grams printed while waiting for the pick move
/// onto it (and on to the next pick if it runs out too).
pub fn open_spool(conn: &Connection, spool_id: &str, actor_device: &str) -> CoreResult<()> {
    let now = now_utc();
    let s = spool_row(conn, spool_id)?;
    if s.state != SPOOL_SEALED {
        return Err(CoreError::Validation("That spool is already open.".into()));
    }
    conn.execute(
        "UPDATE filament_spools SET state = 'open', opened_at = ?1 WHERE id = ?2",
        params![now, spool_id],
    )?;
    insert_row(
        conn,
        &NewRow {
            kind: KIND_OPEN,
            filament_id: &s.filament_id,
            spool_id,
            grams_delta: 0.0,
            label: "Opened a spool",
            actor_device,
            ..Default::default()
        },
        &now,
    )?;
    let waiting = rows_where(
        conn,
        "filament_id = ?1 AND spool_id = '' AND note = ?2 AND reversed_at IS NULL AND kind IN ('print', 'failed')",
        &[&s.filament_id, &AWAITING_PICK],
    )?;
    for r in waiting {
        reverse_row(conn, &r, None, &now)?;
        let ctx = UnitCtx {
            unit_id: r.unit_id.as_deref().unwrap_or(""),
            attempt: r.attempt.unwrap_or(0),
            filament_id: &r.filament_id,
            order_id: r.order_id.as_deref().unwrap_or(""),
            order_code: r.order_code.as_deref().unwrap_or(""),
            label: &r.label,
            // Keeps the original event, so Undo of that print still reverses these grams.
            flow_event_id: r.flow_event_id.as_deref(),
            actor_device,
        };
        post_draw(conn, &ctx, &r.kind, -r.grams_delta, &now)?;
    }
    recompute_cache(conn, &s.filament_id)?;
    Ok(())
}

/// Weigh-in: net = scale reading − empty spool weight. Posts the difference and marks the
/// spool verified. The empty weight comes from the spool, else the color's default, else
/// must be given (and is then saved on the spool).
pub fn weigh_spool(
    conn: &Connection,
    spool_id: &str,
    scale_grams: f64,
    tare_grams: Option<f64>,
    actor_device: &str,
) -> CoreResult<f64> {
    let now = now_utc();
    let s = spool_row(conn, spool_id)?;
    if !scale_grams.is_finite() || scale_grams < 0.0 {
        return Err(CoreError::Validation(
            "Enter the scale reading in grams.".into(),
        ));
    }
    let color_tare: Option<f64> = conn
        .query_row(
            "SELECT spool_tare_grams FROM filaments WHERE id = ?1",
            params![s.filament_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    let tare = tare_grams
        .filter(|t| t.is_finite() && *t >= 0.0)
        .or(s.tare_grams)
        .or(color_tare);
    let Some(tare) = tare else {
        return Err(CoreError::Validation(
            "Enter the empty spool's weight once, so FarmPrint can work out the filament.".into(),
        ));
    };
    let net = (scale_grams - tare).max(0.0);
    let delta = net - s.remaining_grams;
    conn.execute(
        "UPDATE filament_spools SET remaining_grams = ?1, tare_grams = ?2, verified_at = ?3 WHERE id = ?4",
        params![net, tare, now, spool_id],
    )?;
    insert_row(
        conn,
        &NewRow {
            kind: KIND_WEIGH,
            filament_id: &s.filament_id,
            spool_id,
            grams_delta: delta,
            label: "Weighed",
            actor_device,
            ..Default::default()
        },
        &now,
    )?;
    recompute_cache(conn, &s.filament_id)?;
    Ok(delta)
}

/// "Mark finished": what was left is written off with a correction row.
pub fn finish_spool(conn: &Connection, spool_id: &str, actor_device: &str) -> CoreResult<()> {
    let now = now_utc();
    let s = spool_row(conn, spool_id)?;
    if s.state == SPOOL_FINISHED {
        return Ok(());
    }
    conn.execute(
        "UPDATE filament_spools SET remaining_grams = 0, state = 'finished', finished_at = ?1 WHERE id = ?2",
        params![now, spool_id],
    )?;
    if s.remaining_grams.abs() > EPS {
        insert_row(
            conn,
            &NewRow {
                kind: KIND_CORRECT,
                filament_id: &s.filament_id,
                spool_id,
                grams_delta: -s.remaining_grams,
                label: "Marked finished",
                actor_device,
                ..Default::default()
            },
            &now,
        )?;
    }
    recompute_cache(conn, &s.filament_id)?;
    Ok(())
}

/// A typed total for the color (the old "grams remaining" field) becomes a correction: the
/// difference goes to the newest open spool (or comes off open, then sealed spools). A color
/// with no spool gets one open spool counted by hand.
pub fn correct_color_total(
    conn: &Connection,
    filament_id: &str,
    total: f64,
    actor_device: &str,
) -> CoreResult<()> {
    let now = now_utc();
    let total = if total.is_finite() {
        total.max(0.0)
    } else {
        0.0
    };
    let has_spools: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM filament_spools WHERE filament_id = ?1)",
        params![filament_id],
        |r| r.get(0),
    )?;
    if !has_spools {
        if total > EPS {
            add_spool(
                conn,
                &AddSpoolInput {
                    filament_id: filament_id.to_string(),
                    remaining_grams: Some(total),
                    note: "Counted by hand".into(),
                    ..Default::default()
                },
                actor_device,
            )?;
        }
        return Ok(());
    }
    let current: f64 = conn.query_row(
        "SELECT COALESCE(SUM(remaining_grams), 0) FROM filament_spools WHERE filament_id = ?1 AND state <> 'finished'",
        params![filament_id],
        |r| r.get(0),
    )?;
    let mut delta = total - current;
    if delta.abs() <= EPS {
        return Ok(());
    }
    let mut targets: Vec<(String, f64)> = {
        let mut stmt = conn.prepare(
            "SELECT id, remaining_grams FROM filament_spools WHERE filament_id = ?1 AND state <> 'finished'
             ORDER BY CASE state WHEN 'open' THEN 0 ELSE 1 END, COALESCE(opened_at, added_at) DESC, rowid DESC",
        )?;
        let rows = stmt
            .query_map(params![filament_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    if targets.is_empty() {
        // Only finished spools: reopen the newest with the counted amount.
        let sid: String = conn.query_row(
            "SELECT id FROM filament_spools WHERE filament_id = ?1 ORDER BY rowid DESC LIMIT 1",
            params![filament_id],
            |r| r.get(0),
        )?;
        conn.execute(
            "UPDATE filament_spools SET state = 'open', finished_at = NULL WHERE id = ?1",
            params![sid],
        )?;
        targets.push((sid, 0.0));
    }
    for (i, (sid, rem)) in targets.iter().enumerate() {
        if delta.abs() <= EPS {
            break;
        }
        let change = if delta > 0.0 {
            if i == 0 {
                delta
            } else {
                0.0
            }
        } else {
            delta.max(-rem)
        };
        if change.abs() <= EPS {
            continue;
        }
        conn.execute(
            "UPDATE filament_spools SET remaining_grams = remaining_grams + ?1, verified_at = ?2 WHERE id = ?3",
            params![change, now, sid],
        )?;
        insert_row(
            conn,
            &NewRow {
                kind: KIND_CORRECT,
                filament_id,
                spool_id: sid,
                grams_delta: change,
                label: "Counted by hand",
                actor_device,
                ..Default::default()
            },
            &now,
        )?;
        delta -= change;
    }
    recompute_cache(conn, filament_id)?;
    Ok(())
}

/// Removes a deleted color's spools. Its ledger rows stay (they carry their own labels).
pub fn forget_color_spools(conn: &Connection, filament_id: &str) -> CoreResult<()> {
    conn.execute(
        "DELETE FROM filament_spools WHERE filament_id = ?1",
        params![filament_id],
    )?;
    Ok(())
}

/// Duplicate colors merged into one: their spools and history follow (identity, not amounts).
pub fn merge_color(conn: &Connection, dup: &str, canon: &str) -> CoreResult<()> {
    conn.execute(
        "UPDATE filament_spools SET filament_id = ?1 WHERE filament_id = ?2",
        params![canon, dup],
    )?;
    conn.execute(
        "UPDATE filament_ledger SET filament_id = ?1 WHERE filament_id = ?2",
        params![canon, dup],
    )?;
    recompute_cache(conn, canon)?;
    Ok(())
}

// ---------------------------------------------------------------------------------------
// Reading

const SPOOL_COLS: &str =
    "id, filament_id, state, initial_grams, remaining_grams, tare_grams, price_cents,
    vendor, note, added_at, opened_at, finished_at, verified_at";

fn spool_from(r: &rusqlite::Row<'_>) -> rusqlite::Result<Spool> {
    Ok(Spool {
        id: r.get(0)?,
        filament_id: r.get(1)?,
        state: r.get(2)?,
        initial_grams: r.get(3)?,
        remaining_grams: r.get(4)?,
        tare_grams: r.get(5)?,
        price_cents: r.get(6)?,
        vendor: r.get(7)?,
        note: r.get(8)?,
        added_at: r.get(9)?,
        opened_at: r.get(10)?,
        finished_at: r.get(11)?,
        verified_at: r.get(12)?,
        verified_how: None,
    })
}

/// Per-color stock levels from the inspector: the low-stock level (blank = the shop default),
/// the empty spool's weight and the usual roll size (blank = unknown). Never guessed.
pub fn set_stock_levels(
    conn: &Connection,
    filament_id: &str,
    low_stock_grams: Option<f64>,
    spool_tare_grams: Option<f64>,
    spool_net_grams: Option<f64>,
) -> CoreResult<()> {
    for v in [low_stock_grams, spool_tare_grams, spool_net_grams]
        .into_iter()
        .flatten()
    {
        if !v.is_finite() || v < 0.0 {
            return Err(CoreError::Validation(
                "Grams must be a number of zero or more.".into(),
            ));
        }
    }
    let n = conn.execute(
        "UPDATE filaments SET low_stock_grams = ?1, spool_tare_grams = ?2, spool_net_grams = ?3 WHERE id = ?4",
        params![low_stock_grams, spool_tare_grams, spool_net_grams, filament_id],
    )?;
    if n == 0 {
        return Err(CoreError::Validation("That color no longer exists.".into()));
    }
    Ok(())
}

/// Grams needed by the queue per color: Queued, Staged and Printing units' part grams.
/// Sample and Test bench orders never count; on-hold orders only when the setting says so.
pub fn queued_demand(conn: &Connection, include_on_hold: bool) -> CoreResult<HashMap<String, f64>> {
    let sql = format!(
        "SELECT u.filament_id, COALESCE(SUM(c.grams), 0)
         FROM part_units u
         JOIN orders o ON o.id = u.order_id
         JOIN catalog_parts c ON c.id = u.part_id
         WHERE u.state IN ('Queued', 'Waiting', 'Staged', 'Printing')
           AND c.grams > 0
           AND {COUNTED_ORDER_SQL}
           AND (?1 OR o.is_on_hold = 0)
         GROUP BY u.filament_id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params![include_on_hold], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?))
        })?
        .collect::<Result<HashMap<_, _>, _>>()?;
    Ok(rows)
}

pub fn load_snapshot(conn: &Connection) -> CoreResult<InventorySnapshot> {
    let settings = get_settings(conn)?;
    let mut spools: Vec<Spool> = {
        let mut stmt = conn.prepare(&format!(
            "SELECT {SPOOL_COLS} FROM filament_spools ORDER BY filament_id, COALESCE(opened_at, added_at), rowid"
        ))?;
        let rows = stmt
            .query_map([], spool_from)?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    // How each spool was last verified: its newest weigh / correct / add row.
    let how: HashMap<String, String> = {
        let mut stmt = conn.prepare(
            "SELECT spool_id, kind FROM filament_ledger
             WHERE seq IN (SELECT MAX(seq) FROM filament_ledger
                           WHERE spool_id <> '' AND kind IN ('weigh', 'correct', 'add')
                           GROUP BY spool_id)",
        )?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<Result<HashMap<_, _>, _>>()?;
        rows
    };
    for sp in spools.iter_mut() {
        if sp.verified_at.is_some() {
            sp.verified_how = how.get(&sp.id).map(|k| {
                match k.as_str() {
                    KIND_WEIGH => "weighed",
                    KIND_ADD => "added",
                    _ => "counted",
                }
                .to_string()
            });
        }
    }
    let demand = queued_demand(conn, settings.include_on_hold_in_forecast)?;
    let shortfalls: HashMap<String, (f64, f64)> = {
        let mut stmt = conn.prepare(
            "SELECT filament_id,
                    COALESCE(SUM(-grams_delta), 0),
                    COALESCE(SUM(CASE WHEN note = ?1 THEN -grams_delta ELSE 0 END), 0)
             FROM filament_ledger
             WHERE spool_id = '' AND reversed_at IS NULL AND kind IN ('print', 'failed')
             GROUP BY filament_id",
        )?;
        let rows = stmt
            .query_map(params![AWAITING_PICK], |r| {
                Ok((r.get::<_, String>(0)?, (r.get(1)?, r.get(2)?)))
            })?
            .collect::<Result<HashMap<_, _>, _>>()?;
        rows
    };
    #[allow(clippy::type_complexity)]
    let colors_meta: Vec<(String, Option<f64>, Option<f64>, Option<f64>)> = {
        let mut stmt = conn.prepare(
            "SELECT id, low_stock_grams, spool_tare_grams, spool_net_grams FROM filaments ORDER BY name",
        )?;
        let rows = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let mut colors = Vec::with_capacity(colors_meta.len());
    for (fid, low, tare, net) in colors_meta {
        let mine: Vec<&Spool> = spools.iter().filter(|s| s.filament_id == fid).collect();
        let live: Vec<&&Spool> = mine.iter().filter(|s| s.state != SPOOL_FINISHED).collect();
        let (short, awaiting) = shortfalls.get(&fid).copied().unwrap_or((0.0, 0.0));
        let sealed_count = live.iter().filter(|s| s.state == SPOOL_SEALED).count() as i64;
        let last_verified_at = live.iter().filter_map(|s| s.verified_at.clone()).max();
        let used_since_verified_grams: f64 = conn.query_row(
            "SELECT COALESCE(SUM(-grams_delta), 0) FROM filament_ledger
             WHERE filament_id = ?1 AND reversed_at IS NULL AND kind IN ('print', 'failed')
               AND (?2 IS NULL OR at > ?2)",
            params![fid, last_verified_at],
            |r| r.get(0),
        )?;
        colors.push(ColorStock {
            has_spools: !mine.is_empty(),
            on_hand_grams: live.iter().map(|s| s.remaining_grams).sum(),
            open_count: live.iter().filter(|s| s.state == SPOOL_OPEN).count() as i64,
            sealed_count,
            unverified: live.iter().any(|s| s.verified_at.is_none()),
            last_verified_at,
            shortfall_grams: short,
            awaiting_pick_grams: awaiting,
            needs_spool_pick: awaiting > EPS && sealed_count > 0,
            needed_grams: demand.get(&fid).copied().unwrap_or(0.0),
            used_since_verified_grams: used_since_verified_grams.max(0.0),
            low_stock_grams: low,
            spool_tare_grams: tare,
            spool_net_grams: net,
            filament_id: fid,
        });
    }
    Ok(InventorySnapshot {
        settings,
        spools,
        colors,
    })
}

/// Compares every spool with its ledger and every color total with its spools. Reports only.
pub fn reconcile(conn: &Connection) -> CoreResult<Vec<ReconcileIssue>> {
    let mut expected: HashMap<String, f64> = HashMap::new();
    for r in rows_where(conn, "spool_id <> ''", &[])? {
        if r.reversed_at.is_none() {
            *expected.entry(r.spool_id.clone()).or_default() += r.grams_delta;
        } else if let Some(other) = r
            .restored_to_spool_id
            .as_ref()
            .filter(|o| **o != r.spool_id)
        {
            // Taken from this spool, put back on another one.
            *expected.entry(r.spool_id.clone()).or_default() += r.grams_delta;
            *expected.entry(other.clone()).or_default() -= r.grams_delta;
        }
    }
    let spools: Vec<Spool> = {
        let mut stmt = conn.prepare(&format!(
            "SELECT {SPOOL_COLS} FROM filament_spools ORDER BY rowid"
        ))?;
        let rows = stmt
            .query_map([], spool_from)?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let mut issues = Vec::new();
    for s in &spools {
        let want = expected.get(&s.id).copied().unwrap_or(0.0);
        if (want - s.remaining_grams).abs() > 0.01 {
            issues.push(ReconcileIssue {
                filament_id: s.filament_id.clone(),
                spool_id: Some(s.id.clone()),
                expected_grams: want,
                actual_grams: s.remaining_grams,
                what: "spool differs from its ledger".into(),
            });
        }
    }
    let mut stmt = conn.prepare(
        "SELECT f.id, f.grams_remaining, COALESCE(SUM(CASE WHEN s.state <> 'finished' THEN s.remaining_grams END), 0)
         FROM filaments f JOIN filament_spools s ON s.filament_id = f.id
         GROUP BY f.id",
    )?;
    let totals = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, f64>(1)?,
                r.get::<_, f64>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    for (fid, cached, sum) in totals {
        if (cached - sum).abs() > 0.01 {
            issues.push(ReconcileIssue {
                filament_id: fid,
                spool_id: None,
                expected_grams: sum,
                actual_grams: cached,
                what: "color total differs from its spools".into(),
            });
        }
    }
    Ok(issues)
}

// ---------------------------------------------------------------------------------------
// ShopLedger commands (each in one transaction, returning the fresh snapshot)

impl crate::ShopLedger {
    pub fn add_spool(
        &mut self,
        input: &AddSpoolInput,
        actor_device: &str,
    ) -> CoreResult<crate::ShopSnapshot> {
        let tx = self.conn.transaction()?;
        add_spool(&tx, input, actor_device)?;
        tx.commit()?;
        self.snapshot()
    }

    /// The user's pick of which sealed spool to open.
    pub fn open_spool(
        &mut self,
        spool_id: &str,
        actor_device: &str,
    ) -> CoreResult<crate::ShopSnapshot> {
        let tx = self.conn.transaction()?;
        open_spool(&tx, spool_id, actor_device)?;
        tx.commit()?;
        self.snapshot()
    }

    pub fn weigh_spool(
        &mut self,
        spool_id: &str,
        scale_grams: f64,
        tare_grams: Option<f64>,
        actor_device: &str,
    ) -> CoreResult<crate::ShopSnapshot> {
        let tx = self.conn.transaction()?;
        weigh_spool(&tx, spool_id, scale_grams, tare_grams, actor_device)?;
        tx.commit()?;
        self.snapshot()
    }

    pub fn finish_spool(
        &mut self,
        spool_id: &str,
        actor_device: &str,
    ) -> CoreResult<crate::ShopSnapshot> {
        let tx = self.conn.transaction()?;
        finish_spool(&tx, spool_id, actor_device)?;
        tx.commit()?;
        self.snapshot()
    }

    pub fn filament_ledger(
        &self,
        filament_id: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> CoreResult<Vec<LedgerRow>> {
        ledger_rows(&self.conn, filament_id, limit, offset)
    }

    /// Reports differences between spools, the ledger and the color totals. Never fixes.
    pub fn reconcile_inventory(&self) -> CoreResult<Vec<ReconcileIssue>> {
        reconcile(&self.conn)
    }

    pub fn inventory_settings(&self) -> CoreResult<InventorySettings> {
        get_settings(&self.conn)
    }

    pub fn set_filament_stock_levels(
        &mut self,
        filament_id: &str,
        low_stock_grams: Option<f64>,
        spool_tare_grams: Option<f64>,
        spool_net_grams: Option<f64>,
    ) -> CoreResult<crate::ShopSnapshot> {
        set_stock_levels(
            &self.conn,
            filament_id,
            low_stock_grams,
            spool_tare_grams,
            spool_net_grams,
        )?;
        self.snapshot()
    }

    pub fn set_inventory_settings(
        &mut self,
        s: InventorySettings,
    ) -> CoreResult<InventorySettings> {
        set_settings(&self.conn, s)
    }

    pub fn queued_filament_demand(&self) -> CoreResult<HashMap<String, f64>> {
        queued_demand(
            &self.conn,
            get_settings(&self.conn)?.include_on_hold_in_forecast,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{CreateOrderInput, TransitionRequest};
    use crate::ShopLedger;

    const RED: &str = "fil-demo-red";
    const BLUE: &str = "fil-demo-blue";
    const BASE_G: f64 = 10.0; // part-demo-base
    const LID_G: f64 = 5.0; // part-demo-lid

    fn ledger() -> ShopLedger {
        ShopLedger::open_in_memory().unwrap()
    }

    fn req(ids: &[&str], to: &str) -> TransitionRequest {
        TransitionRequest {
            unit_ids: ids.iter().map(|s| s.to_string()).collect(),
            to_state: to.into(),
            printer_id: Some("prn-demo-2".into()),
            actor_device: "Test".into(),
            source_surface: "Test".into(),
            action_label: format!("Move to {to}"),
            failure_reason: None,
            failure_note: None,
            filament_id: None,
        }
    }

    fn mv(l: &mut ShopLedger, ids: &[&str], to: &str) {
        l.transition_units(req(ids, to)).unwrap();
    }

    fn print(l: &mut ShopLedger, ids: &[&str]) {
        mv(l, ids, "Printing");
        mv(l, ids, "Printed");
    }

    fn fail(l: &mut ShopLedger, ids: &[&str], pct: Option<f64>) {
        let mut r = req(ids, "Queued");
        r.failure_reason = Some("Spaghetti".into());
        l.transition_units_with(
            r,
            &InventoryOpts {
                failed_percent: pct,
                ..Default::default()
            },
        )
        .unwrap();
    }

    /// Open + sealed grams for a color, from its spools.
    fn on_hand(l: &ShopLedger, fid: &str) -> f64 {
        l.conn
            .query_row(
                "SELECT COALESCE(SUM(remaining_grams), 0) FROM filament_spools WHERE filament_id = ?1 AND state <> 'finished'",
                params![fid],
                |r| r.get(0),
            )
            .unwrap()
    }

    fn cached(l: &ShopLedger, fid: &str) -> f64 {
        l.conn
            .query_row(
                "SELECT grams_remaining FROM filaments WHERE id = ?1",
                params![fid],
                |r| r.get(0),
            )
            .unwrap()
    }

    fn active(l: &ShopLedger, unit: &str) -> Vec<LedgerRow> {
        rows_where(&l.conn, "unit_id = ?1 AND reversed_at IS NULL", &[&unit]).unwrap()
    }

    fn all_consumption(l: &ShopLedger) -> Vec<LedgerRow> {
        rows_where(&l.conn, "kind IN ('print', 'failed')", &[]).unwrap()
    }

    fn color(l: &ShopLedger, fid: &str) -> ColorStock {
        load_snapshot(&l.conn)
            .unwrap()
            .colors
            .into_iter()
            .find(|c| c.filament_id == fid)
            .unwrap()
    }

    /// Spools match the ledger and every color total matches its spools.
    fn consistent(l: &ShopLedger) {
        let issues = reconcile(&l.conn).unwrap();
        assert!(issues.is_empty(), "reconcile found {issues:?}");
        for fid in [RED, BLUE, "fil-demo-white", "fil-demo-gray"] {
            assert!(
                (on_hand(l, fid) - cached(l, fid)).abs() < 1e-6,
                "cache for {fid}"
            );
        }
    }

    fn last_event(l: &ShopLedger, unit: &str) -> String {
        l.conn
            .query_row(
                "SELECT id FROM flow_events WHERE unit_id = ?1 AND kind <> 'Undo' AND undone_at IS NULL ORDER BY seq DESC LIMIT 1",
                params![unit],
                |r| r.get(0),
            )
            .unwrap()
    }

    fn spools_of(l: &ShopLedger, fid: &str) -> Vec<Spool> {
        load_snapshot(&l.conn)
            .unwrap()
            .spools
            .into_iter()
            .filter(|s| s.filament_id == fid)
            .collect()
    }

    fn add(l: &mut ShopLedger, fid: &str, grams: f64, sealed: bool) -> String {
        let tx = l.conn.transaction().unwrap();
        let id = add_spool(
            &tx,
            &AddSpoolInput {
                filament_id: fid.into(),
                initial_grams: Some(grams),
                sealed,
                ..Default::default()
            },
            "Test",
        )
        .unwrap();
        tx.commit().unwrap();
        id
    }

    #[test]
    fn opening_balance_makes_one_unverified_open_spool_per_counted_color() {
        let l = ledger();
        let red = spools_of(&l, RED);
        assert_eq!(red.len(), 1);
        assert_eq!(red[0].state, SPOOL_OPEN);
        assert_eq!(red[0].initial_grams, None, "size unknown");
        assert_eq!(red[0].verified_at, None, "Unverified");
        assert!((red[0].remaining_grams - 900.0).abs() < 1e-9);
        assert!(color(&l, RED).unverified);
        let s = get_settings(&l.conn).unwrap();
        assert!(!s.tracking_since.is_empty());
        assert_eq!(s.failed_print_percent, 100.0);
        consistent(&l);
    }

    #[test]
    fn snapshot_says_how_each_spool_was_verified_and_what_printed_since() {
        let mut l = ledger();
        let sid = spools_of(&l, RED)[0].id.clone();
        assert_eq!(
            spools_of(&l, RED)[0].verified_how,
            None,
            "opening balance: never"
        );
        print(&mut l, &["unit-demo-1-base"]);
        // Never verified: everything since tracking started counts.
        assert!((color(&l, RED).used_since_verified_grams - BASE_G).abs() < 1e-9);
        l.weigh_spool(&sid, 1000.0, Some(150.0), "Test").unwrap();
        assert_eq!(
            spools_of(&l, RED)[0].verified_how.as_deref(),
            Some("weighed")
        );
        assert_eq!(color(&l, RED).used_since_verified_grams, 0.0);
        // A weigh-in before the print: the print counts again.
        l.conn
            .execute(
                "UPDATE filament_spools SET verified_at = '2000-01-01T00:00:00Z' WHERE id = ?1",
                params![sid],
            )
            .unwrap();
        assert!((color(&l, RED).used_since_verified_grams - BASE_G).abs() < 1e-9);
        let added = add(&mut l, BLUE, 1000.0, true);
        let blue = spools_of(&l, BLUE);
        assert_eq!(
            blue.iter()
                .find(|s| s.id == added)
                .unwrap()
                .verified_how
                .as_deref(),
            Some("added")
        );
        {
            let tx = l.conn.transaction().unwrap();
            correct_color_total(&tx, RED, 500.0, "Test").unwrap();
            tx.commit().unwrap();
        }
        assert_eq!(
            spools_of(&l, RED)[0].verified_how.as_deref(),
            Some("counted")
        );
        consistent(&l);
    }

    #[test]
    fn stock_levels_are_saved_blank_stays_blank_and_bad_numbers_are_refused() {
        let mut l = ledger();
        l.set_filament_stock_levels(RED, Some(150.0), Some(240.0), None)
            .unwrap();
        let c = color(&l, RED);
        assert_eq!(c.low_stock_grams, Some(150.0));
        assert_eq!(c.spool_tare_grams, Some(240.0));
        assert_eq!(c.spool_net_grams, None);
        l.set_filament_stock_levels(RED, None, Some(240.0), None)
            .unwrap();
        assert_eq!(
            color(&l, RED).low_stock_grams,
            None,
            "blank = the shop default"
        );
        assert!(l
            .set_filament_stock_levels(RED, Some(-1.0), None, None)
            .is_err());
        assert!(l
            .set_filament_stock_levels(RED, Some(f64::NAN), None, None)
            .is_err());
        assert!(l
            .set_filament_stock_levels("no-such-color", None, None, None)
            .is_err());
    }

    #[test]
    fn printing_to_printed_deducts_once_and_a_repeat_does_nothing() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        assert!((on_hand(&l, RED) - (900.0 - BASE_G)).abs() < 1e-9);
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, KIND_PRINT);
        assert_eq!(rows[0].grams_delta, -BASE_G);
        assert_eq!(rows[0].label, "Order FP-DEMO-0001 · Widget · Base");
        // The same hook again (a repeated call) posts nothing.
        let ev = last_event(&l, "unit-demo-1-base");
        let opts = InventoryOpts::default();
        let h = TransitionHook {
            unit_id: "unit-demo-1-base",
            order_id: "ord-demo-1",
            order_code: "FP-DEMO-0001",
            label: "x",
            part_id: "part-demo-base",
            prev_filament_id: RED,
            filament_id: RED,
            from_state: "Printing",
            to_state: "Printed",
            is_failed: false,
            attempt: 0,
            flow_event_id: &ev,
            actor_device: "Test",
            opts: &opts,
        };
        on_transition(&l.conn, &h, "2026-12-08T00:00:00Z").unwrap();
        assert_eq!(active(&l, "unit-demo-1-base").len(), 1);
        // Printed -> Printed (asked twice) posts nothing either.
        mv(&mut l, &["unit-demo-1-base"], "Printed");
        assert_eq!(active(&l, "unit-demo-1-base").len(), 1);
        consistent(&l);
    }

    #[test]
    fn later_steps_post_nothing() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        for s in ["Post-Processing", "Ready", "Shipped"] {
            mv(&mut l, &["unit-demo-1-base"], s);
        }
        assert_eq!(all_consumption(&l).len(), 1);
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn moving_back_restores_the_same_spool() {
        let mut l = ledger();
        let newer = add(&mut l, RED, 1000.0, false);
        print(&mut l, &["unit-demo-1-base"]);
        let row = &active(&l, "unit-demo-1-base")[0];
        assert_ne!(row.spool_id, newer, "oldest open spool first");
        mv(&mut l, &["unit-demo-1-base"], "Queued");
        assert!(active(&l, "unit-demo-1-base").is_empty());
        let old = spools_of(&l, RED)
            .into_iter()
            .find(|s| s.id == row.spool_id)
            .unwrap();
        assert!((old.remaining_grams - 900.0).abs() < 1e-9);
        // Forward again posts a fresh row.
        print(&mut l, &["unit-demo-1-base"]);
        assert_eq!(active(&l, "unit-demo-1-base").len(), 1);
        assert_eq!(all_consumption(&l).len(), 2);
        consistent(&l);
    }

    #[test]
    fn undo_restores_and_a_second_undo_does_not_restore_again() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base", "unit-demo-1-lid"]);
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        assert!((on_hand(&l, BLUE) - 845.0).abs() < 1e-9);
        let ev = last_event(&l, "unit-demo-1-base");
        l.undo_flow_event(&ev, "Test").unwrap();
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9);
        assert!((on_hand(&l, BLUE) - 850.0).abs() < 1e-9);
        assert!(l.undo_flow_event(&ev, "Test").is_err());
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9, "no double restore");
        consistent(&l);
    }

    #[test]
    fn undo_of_a_move_back_reposts_once() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        mv(&mut l, &["unit-demo-1-base"], "Queued");
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9);
        let ev = last_event(&l, "unit-demo-1-base");
        l.undo_flow_event(&ev, "Test").unwrap();
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        assert_eq!(active(&l, "unit-demo-1-base").len(), 1);
        assert!(l.undo_flow_event(&ev, "Test").is_err());
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn overstock_pull_posts_nothing_and_printing_later_posts_once() {
        let mut l = ledger();
        let snap = l
            .add_overstock_entry("prod-demo-widget", "part-demo-base", RED, 1)
            .unwrap();
        let ov = snap
            .overstock
            .iter()
            .find(|o| o.part_id == "part-demo-base")
            .unwrap()
            .id
            .clone();
        l.pull_from_overstock(&ov, "unit-demo-1-base", "Test")
            .unwrap();
        assert!(all_consumption(&l).is_empty());
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9);
        mv(&mut l, &["unit-demo-1-base"], "Queued");
        print(&mut l, &["unit-demo-1-base"]);
        assert_eq!(all_consumption(&l).len(), 1);
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn failure_while_printing_posts_the_percent_given() {
        let mut l = ledger();
        mv(&mut l, &["unit-demo-1-base"], "Printing");
        fail(&mut l, &["unit-demo-1-base"], Some(40.0));
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, KIND_FAILED);
        assert!((rows[0].grams_delta + 4.0).abs() < 1e-9);
        // Skipping the prompt counts as the full part (settings prefill, 100%).
        mv(&mut l, &["unit-demo-2-base"], "Printing");
        fail(&mut l, &["unit-demo-2-base"], None);
        assert!((active(&l, "unit-demo-2-base")[0].grams_delta + BASE_G).abs() < 1e-9);
        // A part that never started used nothing.
        mv(&mut l, &["unit-demo-3-base"], "Staged");
        fail(&mut l, &["unit-demo-3-base"], Some(100.0));
        assert!(active(&l, "unit-demo-3-base").is_empty());
        consistent(&l);
    }

    #[test]
    fn failure_after_printed_keeps_the_print_row_and_adds_none() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        fail(&mut l, &["unit-demo-1-base"], Some(100.0));
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].kind, KIND_PRINT);
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn undo_of_a_failure_reverses_only_its_own_row() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        mv(&mut l, &["unit-demo-2-base"], "Printing");
        fail(&mut l, &["unit-demo-2-base"], Some(50.0));
        assert!((on_hand(&l, RED) - 885.0).abs() < 1e-9);
        let ev = last_event(&l, "unit-demo-2-base");
        l.undo_flow_event(&ev, "Test").unwrap();
        assert!(active(&l, "unit-demo-2-base").is_empty());
        assert_eq!(active(&l, "unit-demo-1-base").len(), 1);
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn a_reprint_posts_under_the_next_attempt() {
        let mut l = ledger();
        mv(&mut l, &["unit-demo-1-base"], "Printing");
        fail(&mut l, &["unit-demo-1-base"], Some(100.0));
        print(&mut l, &["unit-demo-1-base"]);
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 2);
        assert_eq!(
            (rows[0].kind.as_str(), rows[0].attempt),
            (KIND_FAILED, Some(0))
        );
        assert_eq!(
            (rows[1].kind.as_str(), rows[1].attempt),
            (KIND_PRINT, Some(1))
        );
        assert!((on_hand(&l, RED) - 880.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn deleting_the_order_keeps_rows_and_totals() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        l.delete_order("ord-demo-1").unwrap();
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].label, "Order FP-DEMO-0001 · Widget · Base");
        assert!((on_hand(&l, RED) - 890.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn recolor_after_printing_moves_the_row() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        l.update_part_filament("unit-demo-1-base", BLUE, "Test")
            .unwrap();
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].filament_id, BLUE);
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9);
        assert!((on_hand(&l, BLUE) - 840.0).abs() < 1e-9);
        // A recolor on a Queued unit posts nothing.
        l.update_part_filament("unit-demo-2-base", BLUE, "Test")
            .unwrap();
        assert!(active(&l, "unit-demo-2-base").is_empty());
        consistent(&l);
    }

    #[test]
    fn color_picked_while_marking_printed_is_the_one_deducted() {
        let mut l = ledger();
        mv(&mut l, &["unit-demo-1-base"], "Printing");
        let mut r = req(&["unit-demo-1-base"], "Printed");
        r.filament_id = Some(BLUE.into());
        l.transition_units(r).unwrap();
        assert_eq!(active(&l, "unit-demo-1-base")[0].filament_id, BLUE);
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9);
        consistent(&l);
    }

    fn new_order(l: &mut ShopLedger, qty: i64, source: &str) -> Vec<String> {
        let before: Vec<String> = l
            .snapshot()
            .unwrap()
            .orders
            .iter()
            .map(|o| o.id.clone())
            .collect();
        let snap = l
            .create_order_from(
                CreateOrderInput {
                    customer_name: "Pat Example".into(),
                    customer_email: String::new(),
                    product_id: "prod-demo-widget".into(),
                    quantity: qty,
                    is_rush: false,
                    custom_text: None,
                },
                Default::default(),
                source,
            )
            .unwrap();
        let o = snap
            .orders
            .iter()
            .find(|o| !before.contains(&o.id))
            .unwrap();
        o.lines
            .iter()
            .flat_map(|ln| ln.units.iter())
            .filter(|u| u.part_id == "part-demo-base")
            .map(|u| u.id.clone())
            .collect()
    }

    #[test]
    fn quantity_three_posts_three_units() {
        let mut l = ledger();
        let ids = new_order(&mut l, 3, "manual");
        assert_eq!(ids.len(), 3);
        let refs: Vec<&str> = ids.iter().map(String::as_str).collect();
        print(&mut l, &refs);
        assert_eq!(all_consumption(&l).len(), 3);
        assert!((on_hand(&l, RED) - 870.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn zero_gram_parts_post_nothing() {
        let mut l = ledger();
        l.conn
            .execute(
                "UPDATE catalog_parts SET grams = 0 WHERE id = 'part-demo-lid'",
                [],
            )
            .unwrap();
        print(&mut l, &["unit-demo-1-lid"]);
        assert!(all_consumption(&l).is_empty());
        assert!((on_hand(&l, BLUE) - 850.0).abs() < 1e-9);
        consistent(&l);
    }

    #[test]
    fn test_bench_orders_never_deduct_or_count_as_demand() {
        let mut l = ledger();
        let before = queued_demand(&l.conn, false).unwrap();
        let ids = new_order(&mut l, 2, TEST_BENCH_SOURCE);
        let src: String = l
            .conn
            .query_row(
                "SELECT o.source FROM orders o JOIN part_units u ON u.order_id = o.id WHERE u.id = ?1",
                params![ids[0]],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(src, TEST_BENCH_SOURCE);
        assert_eq!(queued_demand(&l.conn, false).unwrap(), before, "not demand");
        let refs: Vec<&str> = ids.iter().map(String::as_str).collect();
        print(&mut l, &refs);
        assert!(all_consumption(&l).is_empty());
        assert!((on_hand(&l, RED) - 900.0).abs() < 1e-9);
        // A manual order does count as demand.
        new_order(&mut l, 1, "manual");
        let after = queued_demand(&l.conn, false).unwrap();
        assert!((after[RED] - before[RED] - BASE_G).abs() < 1e-9);
        assert!(l
            .create_order_from(
                CreateOrderInput {
                    customer_name: "Pat Example".into(),
                    customer_email: String::new(),
                    product_id: "prod-demo-widget".into(),
                    quantity: 1,
                    is_rush: false,
                    custom_text: None,
                },
                Default::default(),
                "website",
            )
            .is_err());
        consistent(&l);
    }

    #[test]
    fn demand_skips_on_hold_unless_set() {
        let l = ledger();
        // Demo: four Queued Widgets -> 40 g red, 20 g blue.
        let d = queued_demand(&l.conn, false).unwrap();
        assert!((d[RED] - 4.0 * BASE_G).abs() < 1e-9);
        assert!((d[BLUE] - 4.0 * LID_G).abs() < 1e-9);
        l.conn
            .execute(
                "UPDATE orders SET is_on_hold = 1 WHERE id = 'ord-demo-1'",
                [],
            )
            .unwrap();
        assert!((queued_demand(&l.conn, false).unwrap()[RED] - 30.0).abs() < 1e-9);
        assert!((queued_demand(&l.conn, true).unwrap()[RED] - 40.0).abs() < 1e-9);
        assert!((color(&l, RED).needed_grams - 30.0).abs() < 1e-9);
    }

    #[test]
    fn sample_shop_orders_post_nothing() {
        let mut l = ledger();
        l.conn
            .execute_batch(
                "DELETE FROM flow_events; DELETE FROM part_units; DELETE FROM order_lines; DELETE FROM orders;
                 DELETE FROM printer_slots; DELETE FROM printers; DELETE FROM catalog_parts; DELETE FROM products;
                 DELETE FROM filaments; DELETE FROM filament_spools; DELETE FROM filament_ledger;",
            )
            .unwrap();
        let snap = l.load_sample_shop().unwrap();
        assert!(snap
            .orders
            .iter()
            .flat_map(|o| o.lines.iter())
            .flat_map(|ln| ln.units.iter())
            .any(|u| u.state == "Printed" || u.state == "Shipped"));
        assert!(all_consumption(&l).is_empty(), "sample prints never deduct");
        // Sample colors got their opening spools, like an upgrade.
        assert!(!snap.inventory.spools.is_empty());
        assert!(snap
            .inventory
            .spools
            .iter()
            .all(|s| s.verified_at.is_none()));
        assert!(order_skips_inventory(&l.conn, "sample-ord-1").unwrap());
        assert!(reconcile(&l.conn).unwrap().is_empty());
    }

    #[test]
    fn fifo_across_two_open_spools() {
        let mut l = ledger();
        // Red's opening spool holds 900 g; leave 4 g on it.
        let first = spools_of(&l, RED)[0].id.clone();
        l.conn
            .execute(
                "UPDATE filament_spools SET remaining_grams = 4 WHERE id = ?1",
                params![first],
            )
            .unwrap();
        l.conn
            .execute(
                "UPDATE filaments SET grams_remaining = 4 WHERE id = ?1",
                params![RED],
            )
            .unwrap();
        l.conn
            .execute(
                "UPDATE filament_ledger SET grams_delta = 4 WHERE spool_id = ?1",
                params![first],
            )
            .unwrap();
        let second = add(&mut l, RED, 1000.0, false);
        print(&mut l, &["unit-demo-1-base"]);
        let rows = active(&l, "unit-demo-1-base");
        assert_eq!(rows.len(), 2);
        assert_eq!(
            (rows[0].spool_id.as_str(), rows[0].grams_delta),
            (first.as_str(), -4.0)
        );
        assert_eq!(
            (rows[1].spool_id.as_str(), rows[1].grams_delta),
            (second.as_str(), -6.0)
        );
        let s = spools_of(&l, RED);
        assert_eq!(
            s.iter().find(|x| x.id == first).unwrap().state,
            SPOOL_FINISHED
        );
        // Moving back puts 4 g back: the first spool is finished, so on the newest open one.
        mv(&mut l, &["unit-demo-1-base"], "Queued");
        assert!((on_hand(&l, RED) - 1004.0).abs() < 1e-9);
        consistent(&l);
    }

    /// A color with a small open spool and a sealed one, with nothing else.
    fn small_color(
        l: &mut ShopLedger,
        open_g: f64,
        sealed_g: Option<f64>,
    ) -> (String, Option<String>) {
        l.add_filament_swatch_with_vendor(
            "Teal".into(),
            "Example Brand".into(),
            "PLA".into(),
            "#00AAAA".into(),
            0.0,
            0.0,
            None,
        )
        .unwrap();
        let fid: String = l
            .conn
            .query_row("SELECT id FROM filaments WHERE name = 'Teal'", [], |r| {
                r.get(0)
            })
            .unwrap();
        add(l, &fid, open_g, false);
        let sealed = sealed_g.map(|g| add(l, &fid, g, true));
        for u in ["unit-demo-1-base", "unit-demo-2-base"] {
            l.update_part_filament(u, &fid, "Test").unwrap();
        }
        (fid, sealed)
    }

    #[test]
    fn sealed_spools_are_never_opened_automatically_and_the_pick_moves_the_shortfall() {
        let mut l = ledger();
        let (fid, sealed) = small_color(&mut l, 15.0, Some(1000.0));
        let sealed = sealed.unwrap();
        print(&mut l, &["unit-demo-1-base"]);
        print(&mut l, &["unit-demo-2-base"]);
        let s = spools_of(&l, &fid);
        assert_eq!(
            s.iter().find(|x| x.id == sealed).unwrap().state,
            SPOOL_SEALED,
            "not auto-opened"
        );
        let c = color(&l, &fid);
        assert!((c.awaiting_pick_grams - 5.0).abs() < 1e-9);
        assert!(c.needs_spool_pick);
        assert!((c.on_hand_grams - 1000.0).abs() < 1e-9);
        // The user picks the sealed spool: the 5 g move onto it.
        l.open_spool(&sealed, "Test").unwrap();
        let c = color(&l, &fid);
        assert!(!c.needs_spool_pick);
        assert_eq!(c.shortfall_grams, 0.0);
        assert!((c.on_hand_grams - 995.0).abs() < 1e-9);
        assert!(reconcile(&l.conn).unwrap().is_empty());
        // Undo of that print still reverses its grams (now on the picked spool).
        let ev = last_event(&l, "unit-demo-2-base");
        l.undo_flow_event(&ev, "Test").unwrap();
        assert!(active(&l, "unit-demo-2-base").is_empty());
        assert!((color(&l, &fid).on_hand_grams - 1005.0).abs() < 1e-9);
        assert!(reconcile(&l.conn).unwrap().is_empty());
    }

    #[test]
    fn shortfall_with_nothing_left_shows_out_and_never_goes_negative() {
        let mut l = ledger();
        let (fid, _) = small_color(&mut l, 4.0, None);
        print(&mut l, &["unit-demo-1-base"]);
        let c = color(&l, &fid);
        assert_eq!(c.on_hand_grams, 0.0);
        assert!((c.shortfall_grams - 6.0).abs() < 1e-9);
        assert!(!c.needs_spool_pick, "nothing to pick");
        assert!(spools_of(&l, &fid).iter().all(|s| s.remaining_grams >= 0.0));
        assert_eq!(cached(&l, &fid), 0.0);
        // A sealed spool added later doesn't inherit grams printed when there was none.
        add(&mut l, &fid, 1000.0, true);
        assert!(!color(&l, &fid).needs_spool_pick);
        assert!(reconcile(&l.conn).unwrap().is_empty());
    }

    #[test]
    fn weigh_with_tare_and_finish_with_a_correction() {
        let mut l = ledger();
        let sid = spools_of(&l, RED)[0].id.clone();
        assert!(
            l.weigh_spool(&sid, 1100.0, None, "Test").is_err(),
            "needs an empty weight once"
        );
        l.weigh_spool(&sid, 950.0, Some(250.0), "Test").unwrap();
        let s = spools_of(&l, RED)
            .into_iter()
            .find(|s| s.id == sid)
            .unwrap();
        assert!((s.remaining_grams - 700.0).abs() < 1e-9);
        assert_eq!(s.tare_grams, Some(250.0));
        assert!(s.verified_at.is_some());
        let w = rows_where(&l.conn, "kind = 'weigh'", &[]).unwrap();
        assert!((w[0].grams_delta + 200.0).abs() < 1e-9, "drift row");
        // The saved tare is used next time.
        l.weigh_spool(&sid, 940.0, None, "Test").unwrap();
        assert!((on_hand(&l, RED) - 690.0).abs() < 1e-9);
        assert!(!color(&l, RED).unverified);
        l.finish_spool(&sid, "Test").unwrap();
        let c = rows_where(&l.conn, "kind = 'correct'", &[]).unwrap();
        assert!((c[0].grams_delta + 690.0).abs() < 1e-9);
        assert_eq!(on_hand(&l, RED), 0.0);
        assert!(color(&l, RED).has_spools);
        consistent(&l);
    }

    #[test]
    fn typed_grams_become_a_correction() {
        let mut l = ledger();
        print(&mut l, &["unit-demo-1-base"]);
        l.update_filament_swatch(RED, None, None, None, None, None, Some(500.0), None)
            .unwrap();
        assert!((on_hand(&l, RED) - 500.0).abs() < 1e-9);
        let c = rows_where(&l.conn, "kind = 'correct'", &[]).unwrap();
        assert!((c[0].grams_delta + 390.0).abs() < 1e-9);
        assert!(!color(&l, RED).unverified, "a hand count verifies");
        // Saving the same number again changes nothing.
        l.update_filament_swatch(RED, None, None, None, None, None, Some(500.0), None)
            .unwrap();
        assert_eq!(
            rows_where(&l.conn, "kind = 'correct'", &[]).unwrap().len(),
            1
        );
        consistent(&l);
    }

    #[test]
    fn a_new_color_with_blank_grams_has_no_stock_and_is_not_tracked() {
        let mut l = ledger();
        let snap = l
            .add_filament_swatch_with_vendor(
                "Teal".into(),
                "Example Brand".into(),
                "PLA".into(),
                "#00AAAA".into(),
                0.0,
                0.0,
                None,
            )
            .unwrap();
        let f = snap.filaments.iter().find(|f| f.name == "Teal").unwrap();
        assert_eq!((f.grams_remaining, f.cost_per_kg), (0.0, 0.0));
        let c = snap
            .inventory
            .colors
            .iter()
            .find(|c| c.filament_id == f.id)
            .unwrap();
        assert!(!c.has_spools);
        // With a count: one open spool counted by hand.
        let snap = l
            .add_filament_swatch_with_vendor(
                "Plum".into(),
                "Example Brand".into(),
                "PLA".into(),
                "#8E4585".into(),
                0.0,
                250.0,
                None,
            )
            .unwrap();
        let f = snap.filaments.iter().find(|f| f.name == "Plum").unwrap();
        assert_eq!(f.grams_remaining, 250.0);
        let s: Vec<_> = snap
            .inventory
            .spools
            .iter()
            .filter(|s| s.filament_id == f.id)
            .collect();
        assert_eq!(s.len(), 1);
        assert!(s[0].verified_at.is_some());
    }

    #[test]
    fn deleting_a_color_removes_its_spools_and_keeps_history() {
        let mut l = ledger();
        let snap = l
            .add_filament_swatch_with_vendor(
                "Plum".into(),
                "Example Brand".into(),
                "PLA".into(),
                "#8E4585".into(),
                0.0,
                250.0,
                None,
            )
            .unwrap();
        let fid = snap
            .filaments
            .iter()
            .find(|f| f.name == "Plum")
            .unwrap()
            .id
            .clone();
        l.delete_filament_swatch(&fid).unwrap();
        assert!(spools_of(&l, &fid).is_empty());
        assert!(!ledger_rows(&l.conn, Some(&fid), 10, 0).unwrap().is_empty());
        assert!(reconcile(&l.conn).unwrap().is_empty());
    }

    #[test]
    fn reconcile_reports_and_never_fixes() {
        let l = ledger();
        assert!(reconcile(&l.conn).unwrap().is_empty());
        l.conn
            .execute("UPDATE filament_spools SET remaining_grams = remaining_grams - 7 WHERE filament_id = ?1", params![RED])
            .unwrap();
        let issues = reconcile(&l.conn).unwrap();
        assert_eq!(issues.len(), 2, "{issues:?}"); // the spool and the color total
        assert!(issues
            .iter()
            .any(|i| i.spool_id.is_some() && (i.expected_grams - 900.0).abs() < 1e-9));
        assert_eq!(
            reconcile(&l.conn).unwrap().len(),
            2,
            "still there: nothing was fixed"
        );
    }

    #[test]
    fn settings_keep_tracking_since_and_check_the_percent() {
        let mut l = ledger();
        let s = l.inventory_settings().unwrap();
        let mut t = s.clone();
        t.tracking_since = "1999-01-01T00:00:00Z".into();
        t.failed_print_percent = 60.0;
        let saved = l.set_inventory_settings(t.clone()).unwrap();
        assert_eq!(saved.tracking_since, s.tracking_since);
        assert_eq!(l.inventory_settings().unwrap().failed_print_percent, 60.0);
        t.failed_print_percent = 120.0;
        assert!(l.set_inventory_settings(t).is_err());
        // The prefill is used when no percent is given.
        mv(&mut l, &["unit-demo-1-base"], "Printing");
        fail(&mut l, &["unit-demo-1-base"], None);
        assert!((active(&l, "unit-demo-1-base")[0].grams_delta + 6.0).abs() < 1e-9);
    }

    #[test]
    fn old_database_upgrades_additively_and_only_once() {
        let dir = std::env::temp_dir().join(format!("fp-inv-{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("farmprint.db");
        {
            let c = Connection::open(&path).unwrap();
            c.execute_batch(include_str!("fixtures/v0_9_41_shop.sql"))
                .unwrap();
            let has: i64 = c
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE name = 'filament_spools'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(has, 0, "fixture is the old shape");
        }
        let count =
            |l: &ShopLedger, sql: &str| -> i64 { l.conn.query_row(sql, [], |r| r.get(0)).unwrap() };
        let mut l = ShopLedger::open(&path).unwrap();
        // Every old row is still there.
        assert_eq!(count(&l, "SELECT COUNT(*) FROM orders"), 4);
        assert_eq!(
            count(
                &l,
                "SELECT COUNT(*) FROM part_units WHERE state = 'Printed'"
            ),
            2
        );
        // One Unverified open spool per color with grams; the 0 g color has none.
        assert_eq!(count(&l, "SELECT COUNT(*) FROM filament_spools"), 3);
        assert_eq!(
            count(
                &l,
                "SELECT COUNT(*) FROM filament_spools WHERE filament_id = 'fil-demo-white'"
            ),
            0
        );
        assert_eq!(
            count(
                &l,
                "SELECT COUNT(*) FROM filament_ledger WHERE kind = 'opening'"
            ),
            3
        );
        assert_eq!(count(&l, "SELECT COUNT(*) FROM filament_spools WHERE verified_at IS NULL AND initial_grams IS NULL AND state = 'open'"), 3);
        assert!((cached(&l, RED) - 900.0).abs() < 1e-9);
        for col in ["low_stock_grams", "spool_tare_grams", "spool_net_grams"] {
            assert_eq!(
                count(
                    &l,
                    &format!(
                        "SELECT COUNT(*) FROM pragma_table_info('filaments') WHERE name = '{col}'"
                    )
                ),
                1
            );
        }
        let version: i64 = l
            .conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        let since = get_settings(&l.conn).unwrap().tracking_since;
        assert!(!since.is_empty());
        // Units already Printed before tracking: no backfill, and moving on posts nothing.
        assert_eq!(
            count(
                &l,
                "SELECT COUNT(*) FROM filament_ledger WHERE kind IN ('print', 'failed')"
            ),
            0
        );
        mv(&mut l, &["unit-demo-1-base"], "Ready");
        mv(&mut l, &["unit-demo-1-lid"], "Queued");
        assert_eq!(
            count(
                &l,
                "SELECT COUNT(*) FROM filament_ledger WHERE kind IN ('print', 'failed')"
            ),
            0
        );
        assert!(
            (cached(&l, BLUE) - 850.0).abs() < 1e-9,
            "moving back an untracked print restores nothing"
        );
        // The unit that was Printing when the build changed posts when it finishes.
        mv(&mut l, &["unit-demo-2-base"], "Printed");
        assert!((cached(&l, RED) - 890.0).abs() < 1e-9);
        drop(l);
        // Opening again changes nothing.
        let l = ShopLedger::open(&path).unwrap();
        assert_eq!(count(&l, "SELECT COUNT(*) FROM filament_spools"), 3);
        assert_eq!(
            count(
                &l,
                "SELECT COUNT(*) FROM filament_ledger WHERE kind = 'opening'"
            ),
            3
        );
        assert_eq!(get_settings(&l.conn).unwrap().tracking_since, since);
        assert_eq!(
            l.conn
                .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            version
        );
        assert!(reconcile(&l.conn).unwrap().is_empty());
        drop(l);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
