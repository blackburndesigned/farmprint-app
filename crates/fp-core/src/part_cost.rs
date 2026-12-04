//! Part cost and product pricing mode (2026-12-04).
//!
//! A Prints part can carry a material weight (`catalog_parts.grams`) and a cost
//! (`catalog_parts.unit_cost`, dollars). Blank means not set and is stored as 0: there are
//! no built-in defaults. A product is priced one of two ways:
//!
//! - **Fixed** (`products.price_mode` NULL or `'fixed'`): one blanket price typed by the user.
//! - **Sum** (`'sum'`): the price is the sum of the Prints parts' costs, rounded to cents.
//!   Color-only and picture-only parts are never counted.
//!
//! `products.price_cents` always holds the price in force. In Sum mode it is rewritten
//! whenever the product or its parts are saved, so New Order, publish and the shop keep
//! reading `price_cents` and need no change. Orders keep the price they were placed at
//! (`order_lines.unit_price_cents`); part costs are never copied onto order units.
//! Part costs are local: they are not published.

use crate::models::{CatalogPart, CoreError, CoreResult};
use crate::ShopLedger;
use rusqlite::{params, Connection};
use std::collections::HashMap;

/// `products.price_mode` value for "price = sum of part costs".
pub const PRICE_MODE_SUM: &str = "sum";
/// Explicit Fixed. Stored as NULL; accepted as input so callers can say it.
pub const PRICE_MODE_FIXED: &str = "fixed";

/// Sum of part costs in dollars as whole cents, rounded to the nearest cent. Negative and
/// non-finite costs count as 0.
pub fn sum_price_cents<I: IntoIterator<Item = f64>>(costs: I) -> i64 {
    let dollars: f64 = costs
        .into_iter()
        .filter(|c| c.is_finite() && *c > 0.0)
        .sum();
    (dollars * 100.0).round() as i64
}

/// Whether a part counts toward a Sum price: a Prints part (tracked, not color-only).
pub fn counts_toward_price(part: &CatalogPart) -> bool {
    part.is_tracked && !part.is_color_only
}

/// The Sum-mode price of a part list, in cents (Prints parts only).
pub fn parts_price_cents(parts: &[CatalogPart]) -> i64 {
    sum_price_cents(
        parts
            .iter()
            .filter(|p| counts_toward_price(p))
            .map(|p| p.unit_cost),
    )
}

/// Reads a requested mode: `None` = leave as is, `Some(None)` = Fixed, `Some(Some("sum"))` = Sum.
pub(crate) fn parse_price_mode(mode: Option<&str>) -> CoreResult<Option<Option<&'static str>>> {
    match mode.map(|m| m.trim().to_ascii_lowercase()) {
        None => Ok(None),
        Some(m) if m.is_empty() || m == PRICE_MODE_FIXED => Ok(Some(None)),
        Some(m) if m == PRICE_MODE_SUM => Ok(Some(Some(PRICE_MODE_SUM))),
        Some(other) => Err(CoreError::Validation(format!(
            "Unknown price mode \"{other}\". Use \"fixed\" or \"sum\"."
        ))),
    }
}

pub(crate) fn set_price_mode_tx(
    conn: &Connection,
    product_id: &str,
    mode: Option<&'static str>,
) -> CoreResult<()> {
    conn.execute(
        "UPDATE products SET price_mode = ?2 WHERE id = ?1",
        params![product_id, mode],
    )?;
    Ok(())
}

/// In Sum mode, writes the live sum of the Prints parts' costs into `price_cents`.
/// Fixed products are untouched.
pub(crate) fn refresh_sum_price_tx(conn: &Connection, product_id: &str) -> CoreResult<()> {
    let mode: Option<String> = conn
        .query_row(
            "SELECT price_mode FROM products WHERE id = ?1",
            params![product_id],
            |r| r.get(0),
        )
        .unwrap_or(None);
    if mode.as_deref() != Some(PRICE_MODE_SUM) {
        return Ok(());
    }
    let mut stmt = conn.prepare(
        "SELECT unit_cost FROM catalog_parts
         WHERE product_id = ?1 AND is_tracked = 1 AND is_color_only = 0",
    )?;
    let costs = stmt
        .query_map(params![product_id], |r| r.get::<_, f64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    conn.execute(
        "UPDATE products SET price_cents = ?2 WHERE id = ?1",
        params![product_id, sum_price_cents(costs)],
    )?;
    Ok(())
}

impl ShopLedger {
    /// Product id -> `"sum"` for every product priced as the sum of its part costs.
    pub(crate) fn load_price_modes(&self) -> CoreResult<HashMap<String, String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, price_mode FROM products WHERE price_mode = 'sum'")?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<Result<HashMap<_, _>, _>>()?;
        Ok(rows)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::seed;
    use crate::{CreateCatalogPartInput, Product};

    fn part(id: &str, pid: &str, tracked: bool, color_only: bool, cost: f64) -> CatalogPart {
        CatalogPart {
            id: id.into(),
            product_id: pid.into(),
            name: id.into(),
            is_tracked: tracked,
            is_color_only: color_only,
            default_filament_id: "fil-x".into(),
            grams: 10.0,
            print_minutes: 5,
            unit_cost: cost,
            mesh_file: format!("{id}.png"),
            sort_order: 0,
        }
    }

    fn product(id: &str, price: i64, parts: Vec<CatalogPart>) -> Product {
        Product {
            id: id.into(),
            name: format!("Product {id}"),
            sku: format!("SKU-{id}"),
            price_cents: price,
            packed_weight_oz: 4.0,
            default_box_name: "Small Box".into(),
            box_cost_cents: 100,
            supports_custom_text: false,
            parts,
        }
    }

    fn price_of(l: &ShopLedger, id: &str) -> i64 {
        l.snapshot()
            .unwrap()
            .products
            .iter()
            .find(|p| p.id == id)
            .unwrap()
            .price_cents
    }

    #[test]
    fn sum_rounds_to_cents_and_ignores_bad_costs() {
        assert_eq!(sum_price_cents([1.10, 2.20, 0.0]), 330);
        assert_eq!(sum_price_cents([0.004, 0.004]), 1); // 0.008 -> 1 cent
        assert_eq!(sum_price_cents([0.001, 0.001]), 0);
        assert_eq!(sum_price_cents([0.1, 0.2]), 30); // float noise rounds away
        assert_eq!(sum_price_cents([-5.0, f64::NAN, 2.5]), 250);
        assert_eq!(sum_price_cents(Vec::<f64>::new()), 0);
    }

    #[test]
    fn only_prints_parts_count() {
        let parts = vec![
            part("a", "p", true, false, 1.25),
            part("b", "p", true, true, 9.0),   // color only
            part("c", "p", false, false, 7.0), // picture only
            part("d", "p", true, false, 0.5),
        ];
        assert_eq!(parts_price_cents(&parts), 175);
    }

    #[test]
    fn mode_parsing() {
        assert_eq!(parse_price_mode(None).unwrap(), None);
        assert_eq!(parse_price_mode(Some("fixed")).unwrap(), Some(None));
        assert_eq!(parse_price_mode(Some("")).unwrap(), Some(None));
        assert_eq!(parse_price_mode(Some(" SUM ")).unwrap(), Some(Some("sum")));
        assert!(parse_price_mode(Some("per-gram")).is_err());
    }

    #[test]
    fn sum_mode_prices_from_parts_and_survives_plain_saves() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let fil = l.snapshot().unwrap().filaments[0].id.clone();
        let mk = |cost_b: f64| {
            let mut a = part("pc-a", "pc-1", true, false, 1.10);
            let mut b = part("pc-b", "pc-1", true, false, cost_b);
            let c = part("pc-c", "pc-1", true, true, 50.0);
            let d = part("pc-d", "pc-1", false, false, 50.0);
            for p in [&mut a, &mut b] {
                p.default_filament_id = fil.clone();
            }
            product("pc-1", 9999, vec![a, b, c, d])
        };
        let snap = l.upsert_product_with_mode(mk(2.205), Some("sum")).unwrap();
        // 1.10 + 2.205 = 3.305 dollars -> 331 cents (typed 9999 is replaced).
        assert_eq!(price_of(&l, "pc-1"), 331);
        assert_eq!(
            snap.price_modes.get("pc-1").map(String::as_str),
            Some("sum")
        );

        // A save that doesn't name a mode keeps Sum and recomputes.
        l.upsert_product(mk(4.0)).unwrap();
        assert_eq!(price_of(&l, "pc-1"), 510);
        assert!(l.snapshot().unwrap().price_modes.contains_key("pc-1"));

        // Adding a part updates the price.
        l.add_catalog_part(CreateCatalogPartInput {
            product_id: "pc-1".into(),
            name: "Extra".into(),
            default_filament_id: fil.clone(),
            grams: 3.0,
            print_minutes: 1,
            unit_cost: 0.75,
            mesh_file: "extra.png".into(),
        })
        .unwrap();
        assert_eq!(price_of(&l, "pc-1"), 585);

        // Back to Fixed: the typed price is used and kept; the mode entry is gone.
        let snap = l
            .upsert_product_with_mode(
                {
                    let mut p = mk(4.0);
                    p.price_cents = 585;
                    p
                },
                Some("fixed"),
            )
            .unwrap();
        assert!(!snap.price_modes.contains_key("pc-1"));
        assert_eq!(price_of(&l, "pc-1"), 585);
        // Fixed no longer follows part costs.
        l.upsert_product(mk(10.0)).unwrap();
        assert_eq!(price_of(&l, "pc-1"), 9999);
    }

    #[test]
    fn fixed_products_are_never_touched_by_part_costs() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let before = l.snapshot().unwrap();
        assert!(before.price_modes.is_empty());
        let mut p = before.products[0].clone();
        let price = p.price_cents;
        for pt in p.parts.iter_mut() {
            pt.unit_cost = 12.34;
        }
        let snap = l.upsert_product(p.clone()).unwrap();
        let after = snap.products.iter().find(|x| x.id == p.id).unwrap();
        assert_eq!(after.price_cents, price);
        assert!(after
            .parts
            .iter()
            .all(|x| (x.unit_cost - 12.34).abs() < 1e-9));
    }

    #[test]
    fn unknown_mode_is_rejected_and_nothing_saved() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let p = l.snapshot().unwrap().products[0].clone();
        let mut renamed = p.clone();
        renamed.name = "Renamed".into();
        assert!(l.upsert_product_with_mode(renamed, Some("bogus")).is_err());
        let after = l.snapshot().unwrap();
        assert_eq!(
            after.products.iter().find(|x| x.id == p.id).unwrap().name,
            p.name
        );
    }

    /// A v0.9.37 database (products without `price_mode`, with parts, an order and a
    /// price) upgrades in place: the column is added, nothing changes, every product is
    /// Fixed, and a second run is a no-op.
    #[test]
    fn v0_9_37_database_upgrades_additively_and_stays_fixed() {
        let conn = Connection::open_in_memory().unwrap();
        // Build today's shape from the current schema, then take price_mode away to get
        // exactly what a v0.9.37 file looks like.
        seed::init_schema(&conn).unwrap();
        seed::seed_if_empty(&conn).unwrap();
        conn.execute_batch(
            "ALTER TABLE products RENAME TO products_new;
             CREATE TABLE products (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, sku TEXT NOT NULL,
                price_cents INTEGER NOT NULL, packed_weight_oz REAL NOT NULL,
                default_box_name TEXT NOT NULL, box_cost_cents INTEGER NOT NULL,
                supports_custom_text INTEGER NOT NULL DEFAULT 0);
             INSERT INTO products SELECT id, name, sku, price_cents, packed_weight_oz,
                default_box_name, box_cost_cents, supports_custom_text FROM products_new;
             DROP TABLE products_new;",
        )
        .unwrap();
        let cols = |c: &Connection| -> Vec<String> {
            c.prepare("PRAGMA table_info(products)")
                .unwrap()
                .query_map([], |r| r.get(1))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        assert!(!cols(&conn).iter().any(|c| c == "price_mode"));
        let rows = |c: &Connection| -> Vec<(String, i64, String)> {
            c.prepare("SELECT id, price_cents, name FROM products ORDER BY id")
                .unwrap()
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        let before = rows(&conn);
        let parts_before: i64 = conn
            .query_row("SELECT COUNT(*) FROM catalog_parts", [], |r| r.get(0))
            .unwrap();
        assert!(!before.is_empty());

        seed::init_schema(&conn).unwrap();
        seed::init_schema(&conn).unwrap(); // idempotent
        assert!(cols(&conn).iter().any(|c| c == "price_mode"));
        assert_eq!(rows(&conn), before);
        let parts_after: i64 = conn
            .query_row("SELECT COUNT(*) FROM catalog_parts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(parts_after, parts_before);
        let sum_or_other: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM products WHERE price_mode IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(sum_or_other, 0, "existing products stay Fixed (NULL)");

        let ledger = ShopLedger {
            conn,
            db_path: None,
        };
        let snap = ledger.snapshot().unwrap();
        assert!(snap.price_modes.is_empty());
        assert_eq!(snap.products.len(), before.len());
    }

    /// Orders already placed keep the price they were placed at.
    #[test]
    fn placed_orders_keep_their_price_when_the_product_switches_to_sum() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let snap = l.snapshot().unwrap();
        let line = snap
            .orders
            .iter()
            .flat_map(|o| o.lines.iter())
            .next()
            .unwrap()
            .clone();
        let mut p = snap
            .products
            .iter()
            .find(|p| p.id == line.product_id)
            .unwrap()
            .clone();
        for pt in p.parts.iter_mut() {
            pt.unit_cost = 3.0;
        }
        let after = l.upsert_product_with_mode(p, Some("sum")).unwrap();
        let again = after
            .orders
            .iter()
            .flat_map(|o| o.lines.iter())
            .find(|x| x.id == line.id)
            .unwrap();
        assert_eq!(again.unit_price_cents, line.unit_price_cents);
    }

    #[test]
    fn old_snapshot_json_without_price_modes_still_reads() {
        let l = ShopLedger::open_in_memory().unwrap();
        let mut v = serde_json::to_value(l.snapshot().unwrap()).unwrap();
        v.as_object_mut().unwrap().remove("price_modes");
        let back: crate::ShopSnapshot = serde_json::from_value(v).unwrap();
        assert!(back.price_modes.is_empty());
    }
}
