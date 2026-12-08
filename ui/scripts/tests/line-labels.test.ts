// Partial line labels: "· X only", "· A + B only", "· without X", and the fallback.
import { lineLabel, linePartsSuffix, orderProductHeading, setLabelCatalog } from "../../src/orderLabels";
import type { OrderLine } from "../../src/types";
import { check, done } from "./check";

const cp = (id: string, name: string, sort: number, colorOnly = false) =>
  ({ id, name, sort_order: sort, is_tracked: true, is_color_only: colorOnly });
const four = [cp("tray", "Tray", 0), cp("div", "Dividers", 1), cp("lid", "Lid", 2), cp("feet", "Feet", 3), cp("trim", "Trim", 4, true)];
const three = four.slice(0, 3);

check(linePartsSuffix({ included_part_ids: null }, four) === "", "all parts: no suffix");
check(linePartsSuffix({ included_part_ids: ["tray", "div", "lid", "feet"] }, four) === "", "every part listed: no suffix");
check(linePartsSuffix({ included_part_ids: ["div"] }, four) === " · Dividers only", "one part: X only");
check(linePartsSuffix({ included_part_ids: ["div", "tray"] }, four) === " · Tray + Dividers only", "two of four: A + B only, in part order");
check(linePartsSuffix({ included_part_ids: ["tray", "div"] }, three) === " · without Lid", "most parts kept: without X");
check(linePartsSuffix({ included_part_ids: ["tray", "div", "feet"] }, four) === " · without Lid", "three of four: without Lid");
check(linePartsSuffix({ included_part_ids: ["tray", "gone"] }, four) === " · some parts only", "deleted part: fallback");

// Without the catalog: the line's units name what it includes.
const units = [
  { part_id: "div", part_name: "Dividers" },
  { part_id: "div", part_name: "Dividers" },
];
check(linePartsSuffix({ included_part_ids: ["div"], units }) === " · Dividers only", "units name the included part");
check(linePartsSuffix({ included_part_ids: ["div"], units: [] }) === " · some parts only", "no names: fallback");

const line = { product_name: "Desk Tray", item_label: "Desk Tray #1", included_part_ids: ["div"], units } as unknown as OrderLine;
check(lineLabel(line, four) === "Desk Tray · Dividers only", "line label uses the product name");
check(lineLabel(line, four, true) === "Desk Tray #1 · Dividers only", "card label keeps the copy number");
check(lineLabel({ ...line, included_part_ids: null }, four, true) === "Desk Tray #1", "full line: label unchanged");

const full = { product_name: "Desk Tray", quantity: 1 } as OrderLine;
check(orderProductHeading([full, { ...line, quantity: 1 }]) === "Desk Tray · Desk Tray · Dividers only", "heading keeps partial lines apart");
check(orderProductHeading([full, { ...full }]) === "Desk Tray ×2", "full lines still add up");

// Screens with only the order read the catalog the app registered from the snapshot.
setLabelCatalog([{ id: "p1", parts: three }]);
check(linePartsSuffix({ product_id: "p1", included_part_ids: ["tray", "div"], units }) === " · without Lid", "registered catalog names the left-out part");
check(linePartsSuffix({ product_id: "other", included_part_ids: ["div"], units }) === " · Dividers only", "unknown product falls back to units");
setLabelCatalog([]);

done();
