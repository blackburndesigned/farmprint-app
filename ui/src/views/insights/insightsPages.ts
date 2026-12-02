/**
 * Page plan for the printed Insights report. The report is a list of blocks (the heading, the
 * headline numbers, one row of charts, a table ...). Each block is measured on screen at the
 * page's width, then packed onto pages: a block never straddles a page edge, except a table,
 * which continues on the next page with its header row repeated. The preview and the print
 * both draw these same pages, so the preview shows where the paper will break.
 */

/** Letter (the shortest common paper) minus the 0.5 in margins, in CSS px, with some slack
 *  for the page footer and for text that wraps a little differently on another paper. */
export const INSIGHTS_PAGE_HEIGHT_PX = Math.floor((11 - 1) * 96 * 0.93);

export interface PrintBlock {
  id: string;
  /** Measured height of the whole block. */
  height: number;
  /** A table that may split between rows: `count` rows of `rowHeight` each; the rest of
   *  `height` is the heading and header row, drawn again on every page it continues on. */
  rows?: { count: number; rowHeight: number };
}

export interface PagePiece {
  id: string;
  /** For a split table: rows [from, to) on this page. */
  from?: number;
  to?: number;
}

/** Fewest rows worth starting a table with on a page (else it moves to the next page). */
const MIN_TABLE_ROWS = 3;

export function paginateBlocks(blocks: PrintBlock[], pageHeight: number = INSIGHTS_PAGE_HEIGHT_PX, gap = 12): PagePiece[][] {
  const pages: PagePiece[][] = [[]];
  let y = 0; // used on the current page, gaps included
  const page = () => pages[pages.length - 1];
  const fresh = () => {
    if (page().length === 0) return;
    pages.push([]);
    y = 0;
  };
  const gapNow = () => (page().length ? gap : 0);
  const put = (piece: PagePiece, height: number) => {
    y += gapNow() + height;
    page().push(piece);
  };
  for (const b of blocks) {
    if (y + gapNow() + b.height <= pageHeight) {
      put({ id: b.id }, b.height);
      continue;
    }
    if (!b.rows || b.rows.count === 0) {
      // Doesn't fit in what's left: next page (a block taller than a page overflows its own).
      fresh();
      put({ id: b.id }, b.height);
      continue;
    }
    // A table: fill what's left of this page, then continue with the header row repeated.
    const { count, rowHeight } = b.rows;
    const head = b.height - count * rowHeight;
    let from = 0;
    while (from < count) {
      const room = Math.floor((pageHeight - y - gapNow() - head) / rowHeight);
      const remaining = count - from;
      if (room < Math.min(remaining, MIN_TABLE_ROWS) && page().length) {
        fresh();
        continue;
      }
      const n = Math.max(1, Math.min(remaining, room));
      put({ id: b.id, from, to: from + n }, head + n * rowHeight);
      from += n;
      if (from < count) fresh();
    }
  }
  return pages.filter((p) => p.length > 0);
}
