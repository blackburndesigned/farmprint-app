/**
 * Face painting in the Product Editor's 3D viewport (Paint mode): selection, colors, undo,
 * and the slim panel in the viewport corner. Paint is for product pictures only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Paintbrush } from "lucide-react";
import { Icon } from "../../icons";
import {
  type PaintMode,
  type PaintSeed,
  type PaintStroke,
  defaultTolerance,
  meshTopology,
  normalizePaintHex,
  regionFor,
  replayPaint,
} from "./faceRegions";
import type { PaintHit, PaintTools } from "./viewportTypes";

export const PAINT_PICTURES_ONLY_NOTE = "Painted faces are for pictures only. They don't change the print file, filament or cost.";

export interface PaintablePart {
  id: string;
  partName: string;
  defaultColorHex: string;
  meshPositions: number[];
  meshIndices: number[];
  paintStrokes?: PaintStroke[];
}

interface SelectedSeed {
  partId: string;
  seed: PaintSeed;
}

type PaintSnapshot = Record<string, PaintStroke[] | undefined>;

const SELECT_HEX: [number, number, number] = [10, 132, 255];
const RECENT_KEY = "farmprint.paint.recentColors";
const RECENT_MAX = 8;

function readRecent(): string[] {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.map((c) => normalizePaintHex(String(c))).filter((c): c is string => !!c).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function writeRecent(list: string[]) {
  try {
    globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: recent colors last for this session only
  }
}

function rgb(hex: string): [number, number, number] {
  const n = normalizePaintHex(hex) || "#888888";
  const v = parseInt(n.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Painted tint for one part, cached on its stroke list so the GPU buffer is reused. */
function usePaintTints(parts: PaintablePart[]): Map<string, Uint8Array | null> {
  const cache = useRef(new Map<string, { strokes?: PaintStroke[]; positions: number[]; tint: Uint8Array | null }>());
  return useMemo(() => {
    const out = new Map<string, Uint8Array | null>();
    const next = new Map<string, { strokes?: PaintStroke[]; positions: number[]; tint: Uint8Array | null }>();
    for (const p of parts) {
      const hit = cache.current.get(p.id);
      const entry =
        hit && hit.strokes === p.paintStrokes && hit.positions === p.meshPositions
          ? hit
          : { strokes: p.paintStrokes, positions: p.meshPositions, tint: replayPaint(p.meshPositions, p.meshIndices, p.paintStrokes) };
      next.set(p.id, entry);
      out.set(p.id, entry.tint);
    }
    cache.current = next;
    return out;
  }, [parts]);
}

export function partHasPaint(tints: Map<string, Uint8Array | null>, partId: string): boolean {
  return !!tints.get(partId);
}

export function useFacePaint(opts: {
  parts: PaintablePart[];
  setParts: (update: (prev: PaintablePart[]) => PaintablePart[]) => void;
  /** Paint mode is on (the viewport's Paint toggle). */
  active: boolean;
  /** Leaves Paint mode (Done). */
  onDone: () => void;
  /** Filament library swatches, the same list as the part color menu. */
  colorChoices: Array<{ id: string; name: string; hex: string }>;
}) {
  const { parts, setParts, active, onDone, colorChoices } = opts;
  const [mode, setMode] = useState<PaintMode>("face");
  const [tolerances, setTolerances] = useState<Record<PaintMode, number>>({ face: defaultTolerance("face"), surface: defaultTolerance("surface"), triangle: 0 });
  const tolerance = tolerances[mode];
  const [selection, setSelection] = useState<SelectedSeed[]>([]);
  const [hover, setHover] = useState<{ partId: string; tris: Set<number> } | null>(null);
  const [recent, setRecent] = useState<string[]>(() => readRecent());
  const [custom, setCustom] = useState("#FF6B35");
  const [undoStack, setUndoStack] = useState<PaintSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<PaintSnapshot[]>([]);
  const [hint, setHint] = useState("");

  const baseTints = usePaintTints(parts);
  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);

  const regionOf = useCallback(
    (partId: string, tri: number): number[] => {
      const part = partById.get(partId);
      if (!part) return [];
      return regionFor(meshTopology(part.meshPositions, part.meshIndices), tri, mode, tolerance);
    },
    [partById, mode, tolerance]
  );

  // Selected triangles per part (regions follow the current mode and tolerance).
  const selectedTris = useMemo(() => {
    const out = new Map<string, Set<number>>();
    for (const s of selection) {
      let set = out.get(s.partId);
      if (!set) { set = new Set(); out.set(s.partId, set); }
      for (const t of regionOf(s.partId, s.seed.tri)) set.add(t);
    }
    return out;
  }, [selection, regionOf]);

  // Hover follows mode/tolerance changes too.
  const hoverRef = useRef(hover);
  hoverRef.current = hover;

  /** What the viewport draws: paint, plus the selection and hover highlight in Paint mode. */
  const displayTints = useMemo(() => {
    const out = new Map<string, Uint8Array | null>();
    for (const p of parts) {
      const base = baseTints.get(p.id) || null;
      const sel = active ? selectedTris.get(p.id) : undefined;
      const hov = active && hover?.partId === p.id ? hover.tris : undefined;
      if (!sel?.size && !hov?.size) { out.set(p.id, base); continue; }
      const triCount = Math.floor(p.meshIndices.length / 3);
      const tint = base ? new Uint8Array(base) : new Uint8Array(triCount * 4);
      const partRgb = rgb(p.defaultColorHex);
      const mark = (t: number, k: number) => {
        const o = t * 4;
        const from = tint[o + 3] ? [tint[o], tint[o + 1], tint[o + 2]] : partRgb;
        tint[o] = Math.round(from[0] + (SELECT_HEX[0] - from[0]) * k);
        tint[o + 1] = Math.round(from[1] + (SELECT_HEX[1] - from[1]) * k);
        tint[o + 2] = Math.round(from[2] + (SELECT_HEX[2] - from[2]) * k);
        tint[o + 3] = 255;
      };
      if (sel) for (const t of sel) mark(t, hov?.has(t) ? 0.7 : 0.55);
      if (hov) for (const t of hov) if (!sel?.has(t)) mark(t, 0.3);
      out.set(p.id, tint);
    }
    return out;
  }, [parts, baseTints, selectedTris, hover, active]);

  const snapshot = useCallback((): PaintSnapshot => Object.fromEntries(parts.map((p) => [p.id, p.paintStrokes])), [parts]);
  const restore = useCallback(
    (snap: PaintSnapshot) => setParts((prev) => prev.map((p) => (p.id in snap ? { ...p, paintStrokes: snap[p.id] } : p))),
    [setParts]
  );

  const commit = useCallback(
    (change: (p: PaintablePart) => PaintStroke[] | undefined, touches: (p: PaintablePart) => boolean) => {
      if (!parts.some(touches)) return false;
      setUndoStack((u) => [...u.slice(-49), snapshot()]);
      setRedoStack([]);
      setParts((prev) => prev.map((p) => (touches(p) ? { ...p, paintStrokes: change(p) } : p)));
      return true;
    },
    [parts, snapshot, setParts]
  );

  /** Paints the selection with `color` ("" = put the part color back). */
  const applyColor = useCallback(
    (color: string) => {
      if (!selection.length) {
        setHint("Click a face first, then pick its color.");
        return;
      }
      const hex = color ? normalizePaintHex(color) : "";
      if (hex === null) return;
      const byPart = new Map<string, PaintSeed[]>();
      for (const s of selection) byPart.set(s.partId, [...(byPart.get(s.partId) || []), s.seed]);
      commit(
        (p) => [...(p.paintStrokes || []), { mode, tolerance: mode === "triangle" ? 0 : tolerance, color: hex, seeds: byPart.get(p.id) || [] }],
        (p) => byPart.has(p.id)
      );
      if (hex) {
        setRecent((prev) => {
          const next = [hex, ...prev.filter((c) => c !== hex)].slice(0, RECENT_MAX);
          writeRecent(next);
          return next;
        });
      }
      setSelection([]);
      setHint("");
    },
    [selection, commit, mode, tolerance]
  );

  /** Removes all paint from the selected parts, or from every part when nothing is selected. */
  const clearPaint = useCallback(() => {
    const ids = new Set(selection.map((s) => s.partId));
    commit(() => undefined, (p) => (ids.size ? ids.has(p.id) : true) && !!p.paintStrokes?.length);
    setSelection([]);
  }, [selection, commit]);

  const undo = useCallback(() => {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, snapshot()]);
    setUndoStack((u) => u.slice(0, -1));
    restore(prev);
  }, [undoStack, snapshot, restore]);

  const redo = useCallback(() => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, snapshot()]);
    setRedoStack((r) => r.slice(0, -1));
    restore(next);
  }, [redoStack, snapshot, restore]);

  // Leaving Paint mode drops the selection and hover.
  useEffect(() => {
    if (!active) { setSelection([]); setHover(null); setHint(""); }
  }, [active]);

  // Keyboard while painting: Esc clears the selection, ⌘Z / ⇧⌘Z undo and redo.
  const keysRef = useRef({ undo, redo, selected: selection.length });
  keysRef.current = { undo, redo, selected: selection.length };
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      if (event.key === "Escape") {
        // Clears the selection; with nothing selected, Esc keeps its usual meaning.
        if (keysRef.current.selected) {
          event.preventDefault();
          event.stopPropagation();
          setSelection([]);
        }
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (mod && (event.key === "z" || event.key === "Z")) {
        event.preventDefault();
        if (event.shiftKey) keysRef.current.redo();
        else keysRef.current.undo();
      } else if (mod && (event.key === "y" || event.key === "Y")) {
        event.preventDefault();
        keysRef.current.redo();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);

  const onHover = useCallback(
    (hit: PaintHit | null) => {
      if (!hit) { if (hoverRef.current) setHover(null); return; }
      const cur = hoverRef.current;
      if (cur && cur.partId === hit.partId && cur.tris.has(hit.tri)) return; // same region
      setHover({ partId: hit.partId, tris: new Set(regionOf(hit.partId, hit.tri)) });
    },
    [regionOf]
  );

  // A new mode or tolerance re-grows the hovered region on the next pointer move.
  useEffect(() => { setHover(null); }, [mode, tolerance]);

  const onTap = useCallback(
    (hit: PaintHit | null, mods: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
      setHint("");
      const additive = mods.shiftKey || mods.metaKey || mods.ctrlKey;
      if (!hit) { if (!additive) setSelection([]); return; }
      const seed: SelectedSeed = { partId: hit.partId, seed: { tri: hit.tri, point: [...hit.point] as [number, number, number], normal: [...hit.normal] as [number, number, number] } };
      if (!additive) { setSelection([seed]); return; }
      // Shift-click on a selected region removes it; anywhere else adds.
      setSelection((prev) => {
        const inside = prev.filter((s) => s.partId === hit.partId && regionOf(s.partId, s.seed.tri).includes(hit.tri));
        return inside.length ? prev.filter((s) => !inside.includes(s)) : [...prev, seed];
      });
    },
    [regionOf]
  );

  const paintedCount = parts.filter((p) => !!baseTints.get(p.id)).length;
  const panel = (
    <PaintPanel
      mode={mode}
      setMode={setMode}
      tolerance={tolerance}
      setTolerance={(v) => setTolerances((t) => ({ ...t, [mode]: v }))}
      selectionCount={selection.length}
      colorChoices={colorChoices}
      recent={recent}
      custom={custom}
      setCustom={setCustom}
      onColor={applyColor}
      onClear={clearPaint}
      clearLabel={selection.length ? "Clear part" : "Clear all"}
      canClear={paintedCount > 0}
      onDone={onDone}
      canUndo={undoStack.length > 0}
      canRedo={redoStack.length > 0}
      onUndo={undo}
      onRedo={redo}
      hint={hint}
    />
  );
  const paintTools: PaintTools = { onHover, onTap, panel };
  return { displayTints, paintTints: baseTints, paintTools };
}

const panelStyle: React.CSSProperties = {
  width: 236,
  padding: 10,
  borderRadius: 10,
  background: "color-mix(in srgb, canvas 88%, transparent)",
  boxShadow: "0 2px 10px rgba(0,0,0,0.22)",
  border: "1px solid color-mix(in srgb, canvastext 14%, transparent)",
  display: "flex",
  flexDirection: "column",
  gap: 8,
  font: "12px -apple-system, BlinkMacSystemFont, sans-serif",
  color: "canvastext",
};

const segWrap: React.CSSProperties = { display: "flex", borderRadius: 6, overflow: "hidden", border: "1px solid color-mix(in srgb, canvastext 18%, transparent)" };

function seg(active: boolean): React.CSSProperties {
  return { flex: 1, border: "none", padding: "4px 0", font: "12px -apple-system, BlinkMacSystemFont, sans-serif", background: active ? "#0a84ff" : "transparent", color: active ? "white" : "inherit", cursor: "pointer" };
}

function swatchStyle(hex: string): React.CSSProperties {
  return { width: 20, height: 20, borderRadius: 999, border: "1px solid color-mix(in srgb, canvastext 30%, transparent)", background: hex, cursor: "pointer", padding: 0 };
}

const smallButton: React.CSSProperties = {
  border: "1px solid color-mix(in srgb, canvastext 20%, transparent)",
  background: "transparent",
  color: "inherit",
  borderRadius: 6,
  padding: "3px 8px",
  font: "12px -apple-system, BlinkMacSystemFont, sans-serif",
  cursor: "pointer",
};

function PaintPanel(p: {
  mode: PaintMode;
  setMode: (m: PaintMode) => void;
  tolerance: number;
  setTolerance: (v: number) => void;
  selectionCount: number;
  colorChoices: Array<{ id: string; name: string; hex: string }>;
  recent: string[];
  custom: string;
  setCustom: (hex: string) => void;
  onColor: (hex: string) => void;
  onClear: () => void;
  clearLabel: string;
  canClear: boolean;
  onDone: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hint: string;
}) {
  const seen = new Set<string>();
  const library = p.colorChoices.filter((c) => {
    const hex = normalizePaintHex(c.hex);
    if (!hex || seen.has(hex)) return false;
    seen.add(hex);
    return true;
  });
  return (
    <div style={panelStyle} role="group" aria-label="Paint faces" onPointerDown={(e) => e.stopPropagation()}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
        <Icon icon={Paintbrush} size={14} />
        <span>Paint faces</span>
        <span style={{ flex: 1 }} />
        <button type="button" style={smallButton} disabled={!p.canUndo} onClick={p.onUndo} title="Undo (⌘Z)" aria-label="Undo">↶</button>
        <button type="button" style={smallButton} disabled={!p.canRedo} onClick={p.onRedo} title="Redo (⇧⌘Z)" aria-label="Redo">↷</button>
      </div>
      <div style={segWrap}>
        {(["face", "surface", "triangle"] as PaintMode[]).map((m) => (
          <button
            key={m}
            type="button"
            style={seg(p.mode === m)}
            onClick={() => p.setMode(m)}
            title={m === "face" ? "The flat face you click" : m === "surface" ? "Spreads across gentle edges, stops at sharp ones" : "One triangle"}
          >
            {m === "face" ? "Face" : m === "surface" ? "Surface" : "Triangle"}
          </button>
        ))}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 6, opacity: p.mode === "triangle" ? 0.45 : 1 }}>
        <span style={{ width: 62 }}>Tolerance</span>
        <input
          type="range"
          min={0}
          max={p.mode === "surface" ? 90 : 30}
          step={0.5}
          value={p.tolerance}
          disabled={p.mode === "triangle"}
          onChange={(e) => p.setTolerance(Number(e.target.value))}
          style={{ flex: 1, minWidth: 0 }}
          aria-label="Tolerance in degrees"
        />
        <span style={{ width: 34, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.mode === "triangle" ? "—" : `${p.tolerance}°`}</span>
      </label>
      <div style={{ opacity: 0.7 }}>
        {p.selectionCount ? `${p.selectionCount} area${p.selectionCount === 1 ? "" : "s"} selected. Pick a color.` : "Click a face to select it. Shift-click adds or removes."}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }} aria-label="Colors">
        <button type="button" style={{ ...swatchStyle("transparent"), backgroundImage: "linear-gradient(135deg, transparent 45%, #ff3b30 45%, #ff3b30 55%, transparent 55%)" }} title="Part color (removes paint)" aria-label="Part color (removes paint)" onClick={() => p.onColor("")} />
        {library.map((c) => (
          <button key={c.id} type="button" style={swatchStyle(c.hex)} title={c.name} aria-label={`Paint ${c.name}`} onClick={() => p.onColor(c.hex)} />
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
        <input type="color" value={p.custom} onChange={(e) => p.setCustom(e.target.value)} aria-label="Custom color" title="Choose a custom color" style={{ width: 26, height: 22, padding: 0, border: "none", background: "transparent" }} />
        <button type="button" style={smallButton} onClick={() => p.onColor(p.custom)}>Use custom</button>
        {p.recent.length > 0 && <span style={{ opacity: 0.6, marginLeft: 2 }}>Recent</span>}
        {p.recent.map((hex) => (
          <button key={hex} type="button" style={swatchStyle(hex)} title={hex} aria-label={`Paint ${hex}`} onClick={() => p.onColor(hex)} />
        ))}
      </div>
      {p.hint && <div style={{ color: "#ff9f0a" }}>{p.hint}</div>}
      <div style={{ fontSize: 11, opacity: 0.6, lineHeight: 1.35 }}>{PAINT_PICTURES_ONLY_NOTE}</div>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" style={smallButton} disabled={!p.canClear} onClick={p.onClear} title="Remove paint from the selected part, or from every part when nothing is selected">{p.clearLabel}</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={{ ...smallButton, background: "#0a84ff", color: "white", borderColor: "#0a84ff" }} onClick={p.onDone}>Done</button>
      </div>
    </div>
  );
}

/** Small brush badge for a painted part's tile. */
export function PaintedBadge() {
  return (
    <span
      title="This part has painted faces (pictures only)"
      aria-label="Painted"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 22,
        height: 22,
        borderRadius: 999,
        background: "color-mix(in srgb, canvas 80%, transparent)",
        color: "#0a84ff",
        boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
      }}
    >
      <Icon icon={Paintbrush} size={13} />
    </span>
  );
}
