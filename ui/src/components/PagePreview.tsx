import React, { useLayoutEffect, useRef, useState } from "react";

/** Letter at 96 px per inch: the page the previews draw (the print dialog's paper may differ). */
export const PREVIEW_PAGE_WIDTH_PX = 816;
export const PREVIEW_PAGE_HEIGHT_PX = 1056;

export interface PreviewPage {
  key: string;
  /** Small line above the sheet, e.g. "Order FP-1002 · page 1 of 2". */
  caption: string;
  node: React.ReactNode;
}

/**
 * A print preview: one white sheet per page on a grey desk, scaled to fit the window's width,
 * with the page edges visible. Only this area scrolls; the window's header stays put. The
 * sheets hold the same content the print copy draws, at the printed size (scaled with CSS
 * zoom), so what is shown here is where the paper breaks.
 */
export const PagePreview: React.FC<{ pages: PreviewPage[]; ariaLabel: string }> = ({ pages, ariaLabel }) => {
  const deskRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.7);
  useLayoutEffect(() => {
    const el = deskRef.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, Math.max(0.25, (el.clientWidth - 40) / PREVIEW_PAGE_WIDTH_PX)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={deskRef} className="fp-page-desk" role="document" aria-label={ariaLabel}>
      {pages.map((p) => (
        <div key={p.key} className="fp-page-slot">
          <div className="fp-page-caption">{p.caption}</div>
          <div className="fp-page-zoom" style={{ zoom }}>
            <div className="fp-page-sheet">{p.node}</div>
          </div>
        </div>
      ))}
    </div>
  );
};
