//! Which parts of a product an order line includes (2026-12-07).
//!
//! `order_lines.included_part_ids_json` holds an optional JSON array of catalog part ids.
//! NULL means "all of the product's Prints parts" (tracked, not color-only), which is how
//! every line worked before, so existing lines are unchanged. A list is stored in the
//! product's part order with duplicates and unknown ids removed; a list that covers every
//! Prints part is stored as NULL, so "all ticked" and "never touched" are the same thing.
//! An empty list is refused: a line needs at least one part.
//!
//! Every place that makes part units for a line asks [`line_unit_parts`] which parts to use.

use crate::models::{CoreError, CoreResult};
use rusqlite::{params, Connection};

/// The message shown when a line would have no parts.
pub const NEEDS_ONE_PART: &str = "An order line needs at least one part.";

/// Optional per-line choices when a line is made (New Order, Add Line). Kept apart from
/// `CreateOrderInput` so older callers keep compiling unchanged.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct LineOptions {
    /// Catalog part ids to include. `None` = all Prints parts; an empty list is refused.
    #[serde(default)]
    pub included_part_ids: Option<Vec<String>>,
    /// Typed line price in cents. Used only for a partial line of a Fixed-price product;
    /// ignored otherwise (see [`line_price_cents`]).
    #[serde(default)]
    pub unit_price_cents: Option<i64>,
}

/// One Prints part of a product, as unit creation and pricing need it.
#[derive(Debug, Clone, PartialEq)]
pub struct PrintsPart {
    pub id: String,
    pub name: String,
    pub default_filament_id: String,
    /// Part cost in dollars (`catalog_parts.unit_cost`, 0 = not set).
    pub unit_cost: f64,
}

/// The product's Prints parts in `sort_order`.
pub fn prints_parts(conn: &Connection, product_id: &str) -> CoreResult<Vec<PrintsPart>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, default_filament_id, unit_cost FROM catalog_parts
         WHERE product_id = ?1 AND is_tracked = 1 AND is_color_only = 0 ORDER BY sort_order",
    )?;
    let parts = stmt
        .query_map(params![product_id], |r| {
            Ok(PrintsPart {
                id: r.get(0)?,
                name: r.get(1)?,
                default_filament_id: r.get(2)?,
                unit_cost: r.get::<_, Option<f64>>(3)?.unwrap_or(0.0),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(parts)
}

/// Refuses an explicitly empty list (`Some([])`). `None` (all parts) is always fine.
pub fn check_not_empty(requested: Option<&[String]>) -> CoreResult<()> {
    match requested {
        Some(ids) if ids.iter().all(|s| s.trim().is_empty()) => {
            Err(CoreError::Validation(NEEDS_ONE_PART.into()))
        }
        _ => Ok(()),
    }
}

/// The list to store for a line, given the product's Prints part ids in order.
/// Keeps known ids in product order without duplicates. Returns `None` (all parts) when the
/// request is `None`, covers every Prints part, or names no known part.
pub fn normalize_included<S: AsRef<str>>(
    prints_ids: &[S],
    requested: Option<&[String]>,
) -> Option<Vec<String>> {
    let req = requested?;
    let kept: Vec<String> = prints_ids
        .iter()
        .map(|p| p.as_ref())
        .filter(|id| req.iter().any(|r| r.trim() == *id))
        .map(str::to_string)
        .collect();
    if kept.is_empty() || kept.len() == prints_ids.len() {
        None
    } else {
        Some(kept)
    }
}

/// The parts a line gets units for: the included ones, or all of them when the list is
/// `None` or names none of the product's current Prints parts.
pub fn line_unit_parts<'a, T, F>(
    parts: &'a [T],
    id_of: F,
    included: Option<&[String]>,
) -> Vec<&'a T>
where
    F: Fn(&T) -> &str,
{
    let all: Vec<&T> = parts.iter().collect();
    let Some(ids) = included else { return all };
    let some: Vec<&T> = parts
        .iter()
        .filter(|p| ids.iter().any(|i| i == id_of(p)))
        .collect();
    if some.is_empty() {
        all
    } else {
        some
    }
}

/// Refuses a negative typed line price.
pub fn check_price(typed: Option<i64>) -> CoreResult<()> {
    match typed {
        Some(c) if c < 0 => Err(CoreError::Validation(
            "A line price can't be negative.".into(),
        )),
        _ => Ok(()),
    }
}

/// The price of one copy of a line (decision 2026-12-07):
/// - all parts: the product price;
/// - some parts of a Sum-mode product: the sum of the included Prints parts' costs;
/// - some parts of a Fixed-price product: the typed price, else the product price.
///
/// `included` must already be normalized ([`normalize_included`]).
pub fn line_price_cents(
    conn: &Connection,
    product_id: &str,
    included: Option<&[String]>,
    typed: Option<i64>,
) -> CoreResult<i64> {
    let (price, mode): (i64, Option<String>) = conn.query_row(
        "SELECT price_cents, price_mode FROM products WHERE id = ?1",
        params![product_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let Some(ids) = included else {
        return Ok(price);
    };
    if mode.as_deref() == Some(crate::part_cost::PRICE_MODE_SUM) {
        let parts = prints_parts(conn, product_id)?;
        let picked = line_unit_parts(&parts, |p| p.id.as_str(), Some(ids));
        return Ok(crate::part_cost::sum_price_cents(
            picked.iter().map(|p| p.unit_cost),
        ));
    }
    Ok(typed.filter(|c| *c >= 0).unwrap_or(price))
}

/// Whether the product is priced by the sum of its part costs.
pub fn is_sum_priced(conn: &Connection, product_id: &str) -> CoreResult<bool> {
    let mode: Option<String> = conn.query_row(
        "SELECT price_mode FROM products WHERE id = ?1",
        params![product_id],
        |r| r.get(0),
    )?;
    Ok(mode.as_deref() == Some(crate::part_cost::PRICE_MODE_SUM))
}

/// Reads the stored column. Malformed JSON or an empty array reads as `None` (all parts).
pub fn parse_included_json(raw: Option<&str>) -> Option<Vec<String>> {
    let v: Vec<String> = serde_json::from_str(raw?).ok()?;
    let v: Vec<String> = v.into_iter().filter(|s| !s.trim().is_empty()).collect();
    if v.is_empty() {
        None
    } else {
        Some(v)
    }
}

/// The value to store (`None` -> NULL).
pub fn included_json(included: Option<&[String]>) -> Option<String> {
    included.and_then(|v| serde_json::to_string(v).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn normalize_keeps_product_order_and_drops_unknown_and_duplicates() {
        let prints = ["a", "b", "c"];
        assert_eq!(normalize_included(&prints, None), None);
        assert_eq!(
            normalize_included(&prints, Some(&ids(&["c", "a", "c", "gone"]))),
            Some(ids(&["a", "c"]))
        );
        // Every part = all parts = NULL.
        assert_eq!(
            normalize_included(&prints, Some(&ids(&["c", "b", "a"]))),
            None
        );
        // Nothing usable: all parts.
        assert_eq!(normalize_included(&prints, Some(&ids(&["gone"]))), None);
    }

    #[test]
    fn empty_list_is_refused() {
        assert!(check_not_empty(Some(&[])).is_err());
        assert!(check_not_empty(Some(&ids(&[" "]))).is_err());
        assert!(check_not_empty(Some(&ids(&["a"]))).is_ok());
        assert!(check_not_empty(None).is_ok());
    }

    #[test]
    fn unit_parts_follow_the_list_and_fall_back_to_all() {
        let parts = ids(&["a", "b", "c"]);
        let pick = |inc: Option<Vec<String>>| -> Vec<String> {
            line_unit_parts(&parts, |p| p.as_str(), inc.as_deref())
                .into_iter()
                .cloned()
                .collect()
        };
        assert_eq!(pick(None), parts);
        assert_eq!(pick(Some(ids(&["b"]))), ids(&["b"]));
        assert_eq!(pick(Some(ids(&["gone"]))), parts);
    }

    #[test]
    fn json_round_trip_and_bad_values() {
        let v = ids(&["a", "b"]);
        let j = included_json(Some(&v)).unwrap();
        assert_eq!(parse_included_json(Some(&j)), Some(v));
        assert_eq!(included_json(None), None);
        assert_eq!(parse_included_json(None), None);
        assert_eq!(parse_included_json(Some("{bad")), None);
        assert_eq!(parse_included_json(Some("[]")), None);
    }
    use crate::{seed, ShopLedger, WebsiteImportOutcome, WebsiteLineImport, WebsiteOrderImport};
    use rusqlite::params;
    use rusqlite::Connection;

    /// A product with at least `n` Prints parts from the demo catalog: (product id, part ids).
    fn product_with_parts(l: &ShopLedger, n: usize) -> (String, Vec<String>) {
        let snap = l.snapshot().unwrap();
        let p = snap
            .products
            .iter()
            .find(|p| {
                p.parts
                    .iter()
                    .filter(|x| x.is_tracked && !x.is_color_only)
                    .count()
                    >= n
            })
            .expect("demo product with enough parts");
        let ids = p
            .parts
            .iter()
            .filter(|x| x.is_tracked && !x.is_color_only)
            .map(|x| x.id.clone())
            .collect();
        (p.id.clone(), ids)
    }

    fn website(pid: &str, remote: &str, only: Option<Vec<String>>) -> WebsiteOrderImport {
        WebsiteOrderImport {
            remote_id: remote.into(),
            source: "website".into(),
            order_code: None,
            customer_name: "Web".into(),
            customer_email: String::new(),
            notes: String::new(),
            is_rush: false,
            is_on_hold: false,
            shipping_charged_cents: 0,
            created_at: String::new(),
            lines: vec![WebsiteLineImport {
                product_id: pid.into(),
                title: "Option".into(),
                quantity: 2,
                unit_price_cents: 777,
                custom_text: None,
                view_camera: None,
                part_filaments: Default::default(),
                only_part_ids: only,
            }],
        }
    }

    fn imported_lines(l: &mut ShopLedger, input: &WebsiteOrderImport) -> Vec<crate::OrderLine> {
        let WebsiteImportOutcome::Imported { order_id } = l.import_website_order(input).unwrap()
        else {
            panic!("not imported")
        };
        l.snapshot()
            .unwrap()
            .orders
            .into_iter()
            .find(|o| o.id == order_id)
            .unwrap()
            .lines
    }

    #[test]
    fn website_option_parts_are_saved_on_the_line() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let (pid, parts) = product_with_parts(&l, 2);
        let only = vec![parts[1].clone(), "not-a-part".to_string()];
        let lines = imported_lines(&mut l, &website(&pid, "cs_opt_1", Some(only)));
        assert_eq!(lines.len(), 2, "one line per copy");
        for line in &lines {
            assert_eq!(line.included_part_ids.as_deref(), Some(&parts[1..2]));
            assert_eq!(line.units.len(), 1);
            assert_eq!(line.units[0].part_id, parts[1]);
            // The shop's price is kept.
            assert_eq!(line.unit_price_cents, 777);
        }
        // An option listing every part is a full line (NULL).
        let lines = imported_lines(&mut l, &website(&pid, "cs_opt_2", Some(parts.clone())));
        assert!(lines.iter().all(|x| x.included_part_ids.is_none()));
        // No option: NULL as before.
        let lines = imported_lines(&mut l, &website(&pid, "cs_opt_3", None));
        assert!(lines.iter().all(|x| x.included_part_ids.is_none()));
        assert!(lines.iter().all(|x| x.units.len() == parts.len()));
    }

    /// A v0.9.39 database (order_lines without the new column, with orders) upgrades in
    /// place: the column is added as NULL, every line still means "all parts", the orders
    /// read back the same and their content hash is unchanged.
    #[test]
    fn v0_9_39_database_upgrades_additively_with_all_parts() {
        let conn = Connection::open_in_memory().unwrap();
        seed::init_schema(&conn).unwrap();
        seed::seed_if_empty(&conn).unwrap();
        let before_ledger = ShopLedger {
            conn,
            db_path: None,
        };
        let before = before_ledger.snapshot().unwrap();
        let conn = before_ledger.conn;
        conn.execute_batch(
            "ALTER TABLE order_lines RENAME TO order_lines_new;
             CREATE TABLE order_lines (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, product_id TEXT NOT NULL,
                item_label TEXT NOT NULL, quantity INTEGER NOT NULL, unit_price_cents INTEGER NOT NULL,
                custom_text TEXT, view_camera_json TEXT);
             INSERT INTO order_lines SELECT id, order_id, product_id, item_label, quantity, unit_price_cents,
                custom_text, view_camera_json FROM order_lines_new;
             DROP TABLE order_lines_new;",
        )
        .unwrap();
        let cols = |c: &Connection| -> Vec<String> {
            c.prepare("PRAGMA table_info(order_lines)")
                .unwrap()
                .query_map([], |r| r.get(1))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        assert!(!cols(&conn).iter().any(|c| c == "included_part_ids_json"));
        let lines_before: i64 = conn
            .query_row("SELECT COUNT(*) FROM order_lines", [], |r| r.get(0))
            .unwrap();
        assert!(lines_before > 0);
        seed::init_schema(&conn).unwrap();
        seed::init_schema(&conn).unwrap(); // idempotent
        assert!(cols(&conn).iter().any(|c| c == "included_part_ids_json"));
        let nulls: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM order_lines WHERE included_part_ids_json IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(nulls, lines_before);
        let after = ShopLedger {
            conn,
            db_path: None,
        }
        .snapshot()
        .unwrap();
        assert_eq!(after.orders.len(), before.orders.len());
        for (a, b) in after.orders.iter().zip(before.orders.iter()) {
            assert_eq!(a.id, b.id);
            assert!(a.lines.iter().all(|l| l.included_part_ids.is_none()));
            assert_eq!(
                crate::delta::order_content_hash(a),
                crate::delta::order_content_hash(b)
            );
            let json = serde_json::to_string(&a.lines).unwrap();
            assert!(!json.contains("included_part_ids"), "left out when NULL");
        }
    }
    fn edit_line(
        line_id: &str,
        included: Option<Vec<String>>,
        price: Option<i64>,
    ) -> crate::order_edit::OrderEditLine {
        crate::order_edit::OrderEditLine {
            line_id: Some(line_id.into()),
            product_id: "prod-demo-widget".into(),
            quantity: 1,
            custom_text: None,
            part_filaments: Default::default(),
            included_part_ids: included,
            unit_price_cents: price,
        }
    }

    fn edit(l: &mut ShopLedger, order_id: &str, line: crate::order_edit::OrderEditLine) {
        let o = l
            .snapshot()
            .unwrap()
            .orders
            .into_iter()
            .find(|o| o.id == order_id)
            .unwrap();
        let mut lines: Vec<crate::order_edit::OrderEditLine> = o
            .lines
            .iter()
            .map(|ln| edit_line(&ln.id, ln.included_part_ids.clone(), None))
            .collect();
        let at = lines
            .iter()
            .position(|x| x.line_id == line.line_id)
            .unwrap();
        lines[at] = line;
        l.apply_order_edit(&crate::order_edit::OrderEditInput {
            order_id: order_id.into(),
            customer_name: o.customer_name.clone(),
            customer_email: o.customer_email.clone(),
            notes: String::new(),
            is_rush: false,
            is_on_hold: false,
            shipping_charged_cents: None,
            ship_by: None,
            lines,
            confirm_started: true,
            actor_device: None,
        })
        .unwrap();
    }

    fn line_price(l: &ShopLedger, line_id: &str) -> i64 {
        l.snapshot()
            .unwrap()
            .orders
            .into_iter()
            .flat_map(|o| o.lines)
            .find(|x| x.id == line_id)
            .unwrap()
            .unit_price_cents
    }

    fn new_order(l: &mut ShopLedger, name: &str, opts: LineOptions) -> crate::Order {
        let snap = l
            .create_order_with(
                crate::CreateOrderInput {
                    customer_name: name.into(),
                    customer_email: String::new(),
                    product_id: "prod-demo-widget".into(),
                    quantity: 1,
                    is_rush: false,
                    custom_text: None,
                },
                opts,
            )
            .unwrap();
        snap.orders
            .into_iter()
            .find(|o| o.customer_name == name)
            .unwrap()
    }

    fn opts(inc: &[&str], price: Option<i64>) -> LineOptions {
        LineOptions {
            included_part_ids: if inc.is_empty() { None } else { Some(ids(inc)) },
            unit_price_cents: price,
        }
    }

    #[test]
    fn sum_priced_partial_lines_charge_only_the_included_parts() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        // Read the demo part costs instead of assuming them.
        let costs: Vec<(String, f64)> = prints_parts(&l.conn, "prod-demo-widget")
            .unwrap()
            .into_iter()
            .map(|p| (p.id, p.unit_cost))
            .collect();
        let cents = |id: &str| {
            crate::part_cost::sum_price_cents(costs.iter().filter(|c| c.0 == id).map(|c| c.1))
        };
        l.conn
            .execute(
                "UPDATE products SET price_mode = 'sum' WHERE id = 'prod-demo-widget'",
                [],
            )
            .unwrap();
        let full = l
            .conn
            .query_row(
                "SELECT price_cents FROM products WHERE id = 'prod-demo-widget'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .unwrap();
        // A typed price is ignored for Sum products.
        let o = new_order(&mut l, "Sum lid", opts(&["part-demo-lid"], Some(1)));
        assert_eq!(o.lines[0].unit_price_cents, cents("part-demo-lid"));
        let o = new_order(&mut l, "Sum all", opts(&[], None));
        assert_eq!(o.lines[0].unit_price_cents, full);
        // Edit Order: switching to the other part reprices from part costs.
        let lid = o.lines[0].id.clone();
        edit(
            &mut l,
            &o.id,
            edit_line(&lid, Some(ids(&["part-demo-base"])), None),
        );
        assert_eq!(line_price(&l, &lid), cents("part-demo-base"));
        // Back to every part: the product price.
        edit(&mut l, &o.id, edit_line(&lid, None, None));
        assert_eq!(line_price(&l, &lid), full);
    }

    #[test]
    fn fixed_priced_partial_lines_keep_the_product_price_unless_typed() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let full = l
            .conn
            .query_row(
                "SELECT price_cents FROM products WHERE id = 'prod-demo-widget'",
                [],
                |r| r.get::<_, i64>(0),
            )
            .unwrap();
        let o = new_order(&mut l, "Fixed lid", opts(&["part-demo-lid"], None));
        assert_eq!(o.lines[0].unit_price_cents, full);
        let o = new_order(
            &mut l,
            "Fixed typed",
            opts(&["part-demo-lid"], Some(full / 4)),
        );
        assert_eq!(o.lines[0].unit_price_cents, full / 4);
        // A typed price on a full line is ignored.
        let o = new_order(&mut l, "Fixed full", opts(&[], Some(full / 4)));
        assert_eq!(o.lines[0].unit_price_cents, full);
        // Negative prices are refused.
        let bad = l.create_order_with(
            crate::CreateOrderInput {
                customer_name: "Bad".into(),
                customer_email: String::new(),
                product_id: "prod-demo-widget".into(),
                quantity: 1,
                is_rush: false,
                custom_text: None,
            },
            opts(&["part-demo-lid"], Some(-1)),
        );
        assert!(bad.is_err());

        // Edit Order: a typed price on a partial line is saved and logged.
        let lid = o.lines[0].id.clone();
        edit(
            &mut l,
            &o.id,
            edit_line(&lid, Some(ids(&["part-demo-base"])), Some(full / 2)),
        );
        assert_eq!(line_price(&l, &lid), full / 2);
        edit(
            &mut l,
            &o.id,
            edit_line(&lid, Some(ids(&["part-demo-base"])), Some(full / 5)),
        );
        assert_eq!(line_price(&l, &lid), full / 5);
        let logged = l.snapshot().unwrap().flow_events.iter().any(|e| {
            e.line_id.as_deref() == Some(lid.as_str()) && e.action_label.contains("price $")
        });
        assert!(logged);
        // Untouched full lines keep their price even when a price is sent.
        let o2 = new_order(&mut l, "Fixed keep", opts(&[], None));
        let l2 = o2.lines[0].id.clone();
        l.conn
            .execute(
                "UPDATE order_lines SET unit_price_cents = 123 WHERE id = ?1",
                params![l2],
            )
            .unwrap();
        edit(&mut l, &o2.id, edit_line(&l2, None, Some(5)));
        assert_eq!(line_price(&l, &l2), 123);
    }

    #[test]
    fn website_lines_keep_the_shop_price_when_parts_change() {
        let mut l = ShopLedger::open_in_memory().unwrap();
        let mut input = website(
            "prod-demo-widget",
            "cs_price_1",
            Some(ids(&["part-demo-lid"])),
        );
        input.lines[0].quantity = 1;
        let lines = imported_lines(&mut l, &input);
        let line = &lines[0];
        assert_eq!(line.unit_price_cents, 777);
        edit(&mut l, &line.order_id, edit_line(&line.id, None, Some(1)));
        assert_eq!(line_price(&l, &line.id), 777);
        // Ticking the base back on added its unit.
        let units = l
            .snapshot()
            .unwrap()
            .orders
            .into_iter()
            .flat_map(|o| o.lines)
            .find(|x| x.id == line.id)
            .unwrap()
            .units;
        assert_eq!(units.len(), 2);
    }
}
