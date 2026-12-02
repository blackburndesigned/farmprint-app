// Printed Insights report: blocks move whole to the next page, and a long table continues on
// the next pages with its header row repeated.
import { paginateBlocks, type PrintBlock } from "../../src/views/insights/insightsPages";
import { check, done } from "./check";

const P = 900;
const gap = 10;

// A few small blocks share one page.
const small = paginateBlocks([{ id: "a", height: 100 }, { id: "b", height: 200 }, { id: "c", height: 300 }], P, gap);
check(small.length === 1 && small[0].length === 3, "blocks that fit stay on one page");

// A block that doesn't fit in what's left moves whole to the next page.
const moved = paginateBlocks([{ id: "a", height: 500 }, { id: "b", height: 500 }, { id: "c", height: 100 }], P, gap);
check(moved.length === 2 && moved[0].length === 1 && moved[1].map((p) => p.id).join() === "b,c", "a block that doesn't fit starts the next page");

// Height used on every page never passes the page (except a block taller than a page).
const blocks: PrintBlock[] = Array.from({ length: 30 }, (_, i) => ({ id: `b${i}`, height: 80 + ((i * 37) % 200) }));
const heights = new Map(blocks.map((b) => [b.id, b.height]));
const many = paginateBlocks(blocks, P, gap);
check(
  many.every((pg) => pg.reduce((s, p) => s + (heights.get(p.id) ?? 0), 0) + gap * (pg.length - 1) <= P),
  "no page is over full"
);
check(many.flat().length === blocks.length, "every block is placed once");

// A table is split between rows; every row appears exactly once, in order, and each piece fits.
const table: PrintBlock = { id: "t", height: 60 + 200 * 20, rows: { count: 200, rowHeight: 20 } };
const pages = paginateBlocks([{ id: "intro", height: 300 }, table, { id: "after", height: 120 }], P, gap);
const pieces = pages.flat().filter((p) => p.id === "t");
check(pieces.length > 1, "a long table continues on later pages");
check(pieces[0].from === 0 && pieces[pieces.length - 1].to === 200, "the table's rows run from first to last");
check(pieces.every((p, i) => i === 0 || p.from === pieces[i - 1].to), "table pieces are back to back, no row lost or repeated");
check(
  pages.every((pg) => pg.reduce((s, p) => s + (p.id === "t" ? 60 + ((p.to ?? 0) - (p.from ?? 0)) * 20 : heights.get(p.id) ?? (p.id === "intro" ? 300 : 120)), 0) + gap * (pg.length - 1) <= P),
  "each table piece fits its page"
);
check(pages[pages.length - 1].some((p) => p.id === "after"), "what follows the table comes after its last row");

// A table that's nearly out of room starts on the next page rather than with one stray row.
const edge = paginateBlocks([{ id: "x", height: 820 }, { id: "t", height: 60 + 50 * 20, rows: { count: 50, rowHeight: 20 } }], P, gap);
check(edge[0].length === 1 && edge[1][0].id === "t" && edge[1][0].from === 0, "a table with no room for a few rows moves to the next page");

// An empty-rows table or a tall block is placed (not dropped).
const tall = paginateBlocks([{ id: "tall", height: 2000 }, { id: "n", height: 50 }], P, gap);
check(tall.length === 2 && tall[0][0].id === "tall", "a block taller than a page still prints");
done();
