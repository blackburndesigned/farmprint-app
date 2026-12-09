// One icon set for the whole app: Lucide (lucide-react, ISC license). Icons draw with
// currentColor, so they follow the text color in Light and Dark mode.
import React from "react";
import { createLucideIcon, type LucideIcon, type LucideProps } from "lucide-react";

/** A Lucide icon sized for buttons and inline text (16 px, stroke 2), hidden from screen readers. */
export const Icon: React.FC<{ icon: LucideIcon } & LucideProps> = ({ icon: Glyph, size = 16, strokeWidth = 2, className, ...rest }) => (
  <Glyph size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" className={className ? `fp-icon ${className}` : "fp-icon"} {...rest} />
);

/**
 * Filament spool seen face-on (the Filament tab): flange, the wound filament with its loose end
 * running off the top, and the bore. Lucide has no filament spool, so this one is drawn on the
 * same 24 px grid and stroke rules, and works anywhere a LucideIcon does (DOCK_TABS, Icon).
 */
export const FilamentSpool: LucideIcon = createLucideIcon("filament-spool", [
  ["circle", { cx: "12", cy: "12", r: "10", key: "flange" }],
  ["path", { d: "M12 5.5a6.5 6.5 0 1 0 6.5 6.5", key: "winding" }],
  ["path", { d: "M12 5.5h6.5", key: "strand" }],
  ["circle", { cx: "12", cy: "12", r: "2", key: "bore" }],
]);
