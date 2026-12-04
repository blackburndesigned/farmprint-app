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
  type Vec3Tuple,
  BRUSH_RADIUS_DEFAULT_MM,
  BRUSH_RADIUS_MAX_MM,
  BRUSH_RADIUS_MIN_MM,
  FACE_TOLERANCE_DEG,
  SMART_FILL_DEFAULT_DEG,
  SMART_FILL_MAX_DEG,
  SMART_FILL_MIN_DEG,
  brushRegion,
  meshTopology,
  normalizePaintHex,
  regionFor,
  replayPaint,
} from "./faceRegions";
import type { PaintHit, PaintTools } from "./viewportTypes";

/**
 * Paint panel tools. Face, Smart fill (saved as mode "surface") and Triangle select a region
 * from a click; Brush selects the triangles you drag over and is saved as "triangle" strokes.
 */
export type PaintTool = "face" | "surface" | "brush" | "triangle";
const TOOLS: PaintTool[] = ["face", "surface", "brush", "triangle"];
const TOOL_LABEL: Record<PaintTool, string> = { face: "Face", surface: "Smart fill", brush: "Brush", triangle: "Triangle" };
const TOOL_TIP: Record<PaintTool, string> = {
  face: "The flat face you click",
  surface: "Follows smooth curves (a round side, a fillet) and stops at edges sharper than the fill angle",
  brush: "Drag over the model to select what's under the brush",
  triangle: "One triangle",
};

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
  /** Brushed triangle: always just `seed.tri`, whatever the click tool is. */
  brush?: boolean;
}

type PaintSnapshot = Record<string, PaintStroke[] | undefined>;

const SELECT_HEX: [number, number, number] = [10, 132, 255];
const RECENT_KEY = "farmprint.paint.recentColors";
const RECENT_MAX = 8;
const TOOL_KEY = "farmprint.paint.tool";

interface ToolSettings {
  tool: PaintTool;
  /** Face: degrees off the clicked triangle. */
  face: number;
  /** Smart fill: largest angle between neighbouring triangles. */
  surface: number;
  /** Brush radius, mm. */
  brush: number;
}

const clamp = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);

function readToolSettings(): ToolSettings {
  let raw: Partial<ToolSettings> = {};
  try {
    raw = JSON.parse(globalThis.localStorage?.getItem(TOOL_KEY) || "{}") || {};
  } catch {
    raw = {};
  }
  return {
    tool: TOOLS.includes(raw.tool as PaintTool) ? (raw.tool as PaintTool) : "surface",
    face: clamp(raw.face, 0, 30, FACE_TOLERANCE_DEG),
    surface: clamp(raw.surface, SMART_FILL_MIN_DEG, SMART_FILL_MAX_DEG, SMART_FILL_DEFAULT_DEG),
    brush: clamp(raw.brush, BRUSH_RADIUS_MIN_MM, BRUSH_RADIUS_MAX_MM, BRUSH_RADIUS_DEFAULT_MM),
  };
}

function writeToolSettings(t: ToolSettings) {
  try {
    globalThis.localStorage?.setItem(TOOL_KEY, JSON.stringify(t));
  } catch {
    // storage unavailable: the tool resets next time
  }
}

/** Centre of a source triangle (the seed point saved for a brushed triangle). */
function triCenter(positions: ArrayLike<number>, indices: ArrayLike<number>, t: number): Vec3Tuple {
  const out: Vec3Tuple = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const v = indices[t * 3 + k] * 3;
    for (let a = 0; a < 3; a++) out[a] += (positions[v + a] ?? 0) / 3;
  }
  return out;
}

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
  const [settings, setSettings] = useState<ToolSettings>(() => readToolSettings());
  const updateSettings = useCallback((change: Partial<ToolSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...change };
      writeToolSettings(next);
      return next;
    });
  }, []);
  const tool = settings.tool;
  // Click tool the region seeds follow (Brush keeps the last one, so a mixed selection works).
  const [clickTool, setClickTool] = useState<PaintMode>(() => (settings.tool === "brush" ? "surface" : settings.tool));
  const mode: PaintMode = tool === "brush" ? clickTool : tool;
  const tolerance = mode === "face" ? settings.face : mode === "surface" ? settings.surface : 0;
  const brushRadius = settings.brush;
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

  /** Triangles under the brush at a hit (facing the camera, connected to the hit triangle). */
  const brushAt = useCallback(
    (hit: PaintHit): number[] => {
      const part = partById.get(hit.partId);
      if (!part) return [];
      return brushRegion(part.meshPositions, part.meshIndices, hit.tri, hit.point as Vec3Tuple, brushRadius, (hit.viewDir as Vec3Tuple | undefined) ?? null);
    },
    [partById, brushRadius]
  );

  // Selected triangles per part (click regions follow the current mode and tolerance).
  const selectedTris = useMemo(() => {
    const out = new Map<string, Set<number>>();
    for (const s of selection) {
      let set = out.get(s.partId);
      if (!set) { set = new Set(); out.set(s.partId, set); }
      if (s.brush) set.add(s.seed.tri);
      else for (const t of regionOf(s.partId, s.seed.tri)) set.add(t);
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
      // Click seeds become one stroke in the click tool's mode; brushed triangles one
      // "triangle" stroke (one seed per triangle), so files stay readable by older copies.
      const byPart = new Map<string, { click: PaintSeed[]; brush: PaintSeed[] }>();
      for (const s of selection) {
        let row = byPart.get(s.partId);
        if (!row) { row = { click: [], brush: [] }; byPart.set(s.partId, row); }
        (s.brush ? row.brush : row.click).push(s.seed);
      }
      commit(
        (p) => {
          const row = byPart.get(p.id);
          const added: PaintStroke[] = [];
          if (row?.click.length) added.push({ mode, tolerance: mode === "triangle" ? 0 : tolerance, color: hex, seeds: row.click });
          if (row?.brush.length) added.push({ mode: "triangle", tolerance: 0, color: hex, seeds: row.brush });
          return [...(p.paintStrokes || []), ...added];
        },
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
      if (tool === "brush") { setHover({ partId: hit.partId, tris: new Set(brushAt(hit)) }); return; }
      const cur = hoverRef.current;
      if (cur && cur.partId === hit.partId && cur.tris.has(hit.tri)) return; // same region
      setHover({ partId: hit.partId, tris: new Set(regionOf(hit.partId, hit.tri)) });
    },
    [regionOf, brushAt, tool]
  );

  // A new tool, tolerance or brush size re-grows the hovered region on the next pointer move.
  useEffect(() => { setHover(null); }, [tool, mode, tolerance, brushRadius]);

  // Brush: a drag adds the triangles under the brush to the selection; Shift-drag removes them.
  const brushErase = useRef(false);
  const onBrush = useCallback(
    (phase: "start" | "move" | "end", hit: PaintHit | null, mods: { shiftKey: boolean }) => {
      if (phase === "start") { brushErase.current = mods.shiftKey; setHint(""); }
      if (phase === "end" || !hit) return;
      const part = partById.get(hit.partId);
      if (!part) return;
      const tris = brushAt(hit);
      if (!tris.length) return;
      setHover({ partId: hit.partId, tris: new Set(tris) });
      setSelection((prev) => {
        const key = (s: SelectedSeed) => `${s.partId}:${s.seed.tri}`;
        if (brushErase.current) {
          const drop = new Set(tris.map((t) => `${hit.partId}:${t}`));
          const next = prev.filter((s) => !(s.brush && drop.has(key(s))));
          return next.length === prev.length ? prev : next;
        }
        const have = new Set(prev.filter((s) => s.brush).map(key));
        const normals = meshTopology(part.meshPositions, part.meshIndices).normals;
        const added: SelectedSeed[] = [];
        for (const t of tris) {
          if (have.has(`${hit.partId}:${t}`)) continue;
          added.push({
            partId: hit.partId,
            brush: true,
            seed: { tri: t, point: triCenter(part.meshPositions, part.meshIndices, t), normal: [normals[t * 3], normals[t * 3 + 1], normals[t * 3 + 2]] },
          });
        }
        return added.length ? [...prev, ...added] : prev;
      });
    },
    [partById, brushAt]
  );

  const onTap = useCallback(
    (hit: PaintHit | null, mods: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
      setHint("");
      const additive = mods.shiftKey || mods.metaKey || mods.ctrlKey;
      if (!hit) { if (!additive) setSelection([]); return; }
      const seed: SelectedSeed = { partId: hit.partId, seed: { tri: hit.tri, point: [...hit.point] as [number, number, number], normal: [...hit.normal] as [number, number, number] } };
      if (!additive) { setSelection([seed]); return; }
      // Shift-click on a selected region removes it; anywhere else adds.
      setSelection((prev) => {
        const inside = prev.filter((s) => !s.brush && s.partId === hit.partId && regionOf(s.partId, s.seed.tri).includes(hit.tri));
        return inside.length ? prev.filter((s) => !inside.includes(s)) : [...prev, seed];
      });
    },
    [regionOf]
  );

  const paintedCount = parts.filter((p) => !!baseTints.get(p.id)).length;
  const brushCount = selection.filter((s) => s.brush).length;
  const areaCount = selection.length - brushCount;
  const panel = (
    <PaintPanel
      tool={tool}
      setTool={(t) => {
        updateSettings({ tool: t });
        if (t !== "brush") setClickTool(t);
      }}
      tolerance={tolerance}
      setTolerance={(v) => updateSettings(mode === "face" ? { face: v } : { surface: v })}
      brushRadius={brushRadius}
      setBrushRadius={(v) => updateSettings({ brush: v })}
      areaCount={areaCount}
      brushCount={brushCount}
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
  const paintTools: PaintTools = { onHover, onTap, panel, ...(tool === "brush" ? { brush: { radiusMm: brushRadius, onStroke: onBrush } } : {}) };
  return { displayTints, paintTints: baseTints, paintTools };
}

const panelStyle: React.CSSProperties = {
  width: 262,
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
  tool: PaintTool;
  setTool: (t: PaintTool) => void;
  tolerance: number;
  setTolerance: (v: number) => void;
  brushRadius: number;
  setBrushRadius: (v: number) => void;
  areaCount: number;
  brushCount: number;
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
      <div style={segWrap} role="radiogroup" aria-label="Paint tool">
        {TOOLS.map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={p.tool === t}
            style={{ ...seg(p.tool === t), padding: "4px 2px", whiteSpace: "nowrap" }}
            onClick={() => p.setTool(t)}
            title={TOOL_TIP[t]}
          >
            {TOOL_LABEL[t]}
          </button>
        ))}
      </div>
      {p.tool === "brush" ? (
        <label style={{ display: "flex", alignItems: "center", gap: 6 }} title="Brush radius">
          <span style={{ width: 62 }}>Brush size</span>
          <input
            type="range"
            min={BRUSH_RADIUS_MIN_MM}
            max={BRUSH_RADIUS_MAX_MM}
            step={0.5}
            value={p.brushRadius}
            onChange={(e) => p.setBrushRadius(Number(e.target.value))}
            style={{ flex: 1, minWidth: 0 }}
            aria-label="Brush radius in millimetres"
          />
          <span style={{ width: 40, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{`${p.brushRadius} mm`}</span>
        </label>
      ) : (
        <label
          style={{ display: "flex", alignItems: "center", gap: 6, opacity: p.tool === "triangle" ? 0.45 : 1 }}
          title={p.tool === "surface" ? "Smart fill crosses edges up to this angle: raise it for coarse curves, lower it to stop at gentle edges" : "How far off flat a face may bend"}
        >
          <span style={{ width: 62 }}>{p.tool === "surface" ? "Fill angle" : "Tolerance"}</span>
          <input
            type="range"
            min={p.tool === "surface" ? SMART_FILL_MIN_DEG : 0}
            max={p.tool === "surface" ? SMART_FILL_MAX_DEG : 30}
            step={p.tool === "surface" ? 1 : 0.5}
            value={p.tolerance}
            disabled={p.tool === "triangle"}
            onChange={(e) => p.setTolerance(Number(e.target.value))}
            style={{ flex: 1, minWidth: 0 }}
            aria-label={p.tool === "surface" ? "Fill angle in degrees" : "Tolerance in degrees"}
          />
          <span style={{ width: 40, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{p.tool === "triangle" ? "—" : `${p.tolerance}°`}</span>
        </label>
      )}
      <div style={{ opacity: 0.7 }}>
        {p.selectionCount
          ? `${[p.areaCount ? `${p.areaCount} area${p.areaCount === 1 ? "" : "s"}` : "", p.brushCount ? `${p.brushCount} brushed triangle${p.brushCount === 1 ? "" : "s"}` : ""].filter(Boolean).join(" + ")} selected. Pick a color.`
          : p.tool === "brush"
            ? "Drag over the model to select. Shift-drag erases. Drag from the background or Option (Alt)-drag to rotate."
            : p.tool === "surface"
              ? "Click a surface: fills round curves and fillets, stops at sharp edges. Shift-click adds or removes."
              : "Click a face to select it. Shift-click adds or removes."}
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
