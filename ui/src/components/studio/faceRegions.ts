/**
 * Face painting for product pictures: which triangles a click selects, replaying saved
 * strokes into per-triangle colors, and carrying strokes over to a changed mesh.
 *
 * Paint is for pictures only. It never changes print geometry, filament or cost, and the
 * plate view and Print! never read it.
 *
 * Saved as catalog/<productId>/parts/part_paint.json:
 *   { version: 1, parts: { <partId>: { strokes: [{ mode, tolerance, color, seeds: [{ tri, point, normal }] }], mesh } } }
 * Strokes replay in order. `color` is "#RRGGBB", or "" for "Part color" (removes paint).
 * `mesh` (triangle count, bounds, hash) tells a later load whether seed triangle indices
 * still point at the same triangles.
 */

export type PaintMode = "face" | "surface" | "triangle";
export type Vec3Tuple = [number, number, number];

export interface PaintSeed {
  /** Source triangle index (into the part's indices / 3). */
  tri: number;
  /** Clicked point in model millimetres. */
  point: Vec3Tuple;
  /** Unit normal of the clicked triangle. */
  normal: Vec3Tuple;
}

export interface PaintStroke {
  mode: PaintMode;
  /** Degrees: Face = max angle to the clicked triangle, Surface = max crease between neighbours. */
  tolerance: number;
  /** "#RRGGBB", or "" to put the part color back. */
  color: string;
  seeds: PaintSeed[];
}

export interface MeshSignature {
  triangles: number;
  bounds: [number, number, number, number, number, number];
  hash: string;
}

export interface PartPaint {
  strokes: PaintStroke[];
  mesh?: MeshSignature;
}

export interface PartPaintFile {
  version: 1;
  parts: Record<string, PartPaint>;
}

/** Face mode: neighbours within this angle of the clicked triangle's normal (coplanar). */
export const FACE_TOLERANCE_DEG = 1;
/** Surface mode: spread across edges with a crease up to this (the renderer's shading groups). */
export const SURFACE_CREASE_DEG = 35;
/** Re-import: a seed snaps to the nearest triangle whose normal is within this angle. */
export const SNAP_NORMAL_DEG = 10;

export function defaultTolerance(mode: PaintMode): number {
  return mode === "surface" ? SURFACE_CREASE_DEG : FACE_TOLERANCE_DEG;
}

// ---- Topology (built lazily, cached per mesh array) ---------------------------------

export interface MeshTopology {
  triCount: number;
  /** Unit face normals, 3 per triangle (0,0,0 for degenerate triangles). */
  normals: Float32Array;
  valid: Uint8Array;
  /** CSR: neighbours of triangle t across shared (welded) edges are nbr[start[t]..start[t+1]). */
  start: Int32Array;
  nbr: Int32Array;
}

const topoCache = new WeakMap<object, WeakMap<object, MeshTopology>>();
const NO_INDICES = {};

function triIndexArray(positions: ArrayLike<number>, indices?: ArrayLike<number> | null): ArrayLike<number> {
  if (indices && indices.length >= 3) return indices;
  const n = Math.floor(positions.length / 3);
  return Uint32Array.from({ length: n }, (_, i) => i);
}

/** Face normals only (cheap): used by the topology, signatures and snapping. */
function faceNormals(positions: ArrayLike<number>, idx: ArrayLike<number>): { normals: Float32Array; valid: Uint8Array } {
  const triCount = Math.floor(idx.length / 3);
  const vtx = Math.floor(positions.length / 3);
  const normals = new Float32Array(triCount * 3);
  const valid = new Uint8Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const ia = idx[t * 3], ib = idx[t * 3 + 1], ic = idx[t * 3 + 2];
    if (ia >= vtx || ib >= vtx || ic >= vtx) continue;
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const wx = positions[c] - positions[a], wy = positions[c + 1] - positions[a + 1], wz = positions[c + 2] - positions[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0)) continue;
    normals[t * 3] = nx / len; normals[t * 3 + 1] = ny / len; normals[t * 3 + 2] = nz / len;
    valid[t] = 1;
  }
  return { normals, valid };
}

/** Triangle adjacency across shared edges, with coincident corners welded (STL repeats them). */
export function meshTopology(positions: ArrayLike<number>, indices?: ArrayLike<number> | null): MeshTopology {
  const pKey = positions as unknown as object;
  const iKey = (indices && indices.length >= 3 ? indices : NO_INDICES) as object;
  let inner = topoCache.get(pKey);
  if (!inner) { inner = new WeakMap(); topoCache.set(pKey, inner); }
  const hit = inner.get(iKey);
  if (hit) return hit;

  const idx = triIndexArray(positions, indices);
  const triCount = Math.floor(idx.length / 3);
  const vtx = Math.floor(positions.length / 3);
  const { normals, valid } = faceNormals(positions, idx);

  // Weld: quantized corner -> welded id (same tolerance idea as the renderer's weld).
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
  }
  const span = Math.max(1e-6, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
  const q = 1 / (span * 1e-5);
  const weldOf = new Int32Array(vtx);
  const keyToId = new Map<string, number>();
  let welded = 0;
  for (let v = 0; v < vtx; v++) {
    const key = `${Math.round(positions[v * 3] * q)},${Math.round(positions[v * 3 + 1] * q)},${Math.round(positions[v * 3 + 2] * q)}`;
    let id = keyToId.get(key);
    if (id === undefined) { id = welded++; keyToId.set(key, id); }
    weldOf[v] = id;
  }

  // Edge -> triangles.
  const edgeTris = new Map<number, number[]>();
  const W = welded + 1;
  for (let t = 0; t < triCount; t++) {
    if (!valid[t]) continue;
    for (let k = 0; k < 3; k++) {
      const a = weldOf[idx[t * 3 + k]], b = weldOf[idx[t * 3 + ((k + 1) % 3)]];
      if (a === b) continue;
      const key = a < b ? a * W + b : b * W + a;
      const list = edgeTris.get(key);
      if (list) list.push(t); else edgeTris.set(key, [t]);
    }
  }
  const counts = new Int32Array(triCount + 1);
  for (const list of edgeTris.values()) {
    if (list.length < 2) continue;
    for (const t of list) counts[t + 1] += list.length - 1;
  }
  for (let t = 0; t < triCount; t++) counts[t + 1] += counts[t];
  const fill = counts.slice(0, triCount);
  const nbr = new Int32Array(counts[triCount]);
  for (const list of edgeTris.values()) {
    if (list.length < 2) continue;
    for (const t of list) for (const u of list) if (u !== t) nbr[fill[t]++] = u;
  }
  const topo: MeshTopology = { triCount, normals, valid, start: counts, nbr };
  inner.set(iKey, topo);
  return topo;
}

/** Triangles a click on `seedTri` selects in the given mode. */
export function regionFor(topo: MeshTopology, seedTri: number, mode: PaintMode, toleranceDeg: number): number[] {
  if (seedTri < 0 || seedTri >= topo.triCount || !topo.valid[seedTri]) return [];
  if (mode === "triangle") return [seedTri];
  const n = topo.normals;
  const cosTol = Math.cos((Math.max(0, Math.min(180, toleranceDeg)) * Math.PI) / 180) - 1e-7;
  const sx = n[seedTri * 3], sy = n[seedTri * 3 + 1], sz = n[seedTri * 3 + 2];
  const seen = new Uint8Array(topo.triCount);
  const out: number[] = [seedTri];
  seen[seedTri] = 1;
  for (let head = 0; head < out.length; head++) {
    const t = out[head];
    // Face: compare with the clicked triangle (stays coplanar). Surface: with the neighbour
    // it spreads from (crosses gentle creases, stops at sharp edges).
    const rx = mode === "face" ? sx : n[t * 3], ry = mode === "face" ? sy : n[t * 3 + 1], rz = mode === "face" ? sz : n[t * 3 + 2];
    for (let k = topo.start[t]; k < topo.start[t + 1]; k++) {
      const u = topo.nbr[k];
      if (seen[u] || !topo.valid[u]) continue;
      if (n[u * 3] * rx + n[u * 3 + 1] * ry + n[u * 3 + 2] * rz < cosTol) continue;
      seen[u] = 1;
      out.push(u);
    }
  }
  return out;
}

// ---- Colors ---------------------------------------------------------------------------

/** "#RRGGBB" (alpha dropped) or null for anything that isn't a color. */
export function normalizePaintHex(hex: string): string | null {
  const h = (hex || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) return `#${h.split("").map((c) => c + c).join("")}`.toUpperCase();
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) return `#${h.slice(0, 6)}`.toUpperCase();
  return null;
}

function rgbOf(hex: string): [number, number, number] | null {
  const n = normalizePaintHex(hex);
  if (!n) return null;
  const v = parseInt(n.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * Replays strokes into a per-source-triangle RGBA tint (A = 255 painted, 0 not), or null
 * when nothing ends up painted. Seeds pointing past the mesh are skipped.
 */
export function replayPaint(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null | undefined,
  strokes: PaintStroke[] | null | undefined
): Uint8Array | null {
  if (!strokes || !strokes.length || positions.length < 9) return null;
  const topo = meshTopology(positions, indices);
  const tint = new Uint8Array(topo.triCount * 4);
  for (const stroke of strokes) {
    const rgb = stroke.color ? rgbOf(stroke.color) : null;
    if (stroke.color && !rgb) continue;
    for (const seed of stroke.seeds || []) {
      for (const t of regionFor(topo, seed.tri, stroke.mode, stroke.tolerance)) {
        const o = t * 4;
        if (rgb) { tint[o] = rgb[0]; tint[o + 1] = rgb[1]; tint[o + 2] = rgb[2]; tint[o + 3] = 255; }
        else { tint[o] = tint[o + 1] = tint[o + 2] = tint[o + 3] = 0; }
      }
    }
  }
  for (let i = 3; i < tint.length; i += 4) if (tint[i]) return tint;
  return null;
}

/** True when some stroke would leave paint on the mesh. */
export function hasPaint(positions: ArrayLike<number>, indices: ArrayLike<number> | null | undefined, strokes?: PaintStroke[] | null): boolean {
  return !!replayPaint(positions, indices, strokes);
}

// ---- Mesh signature and carrying strokes over to a changed mesh -----------------------

/** Triangle count, bounds and a hash of the corners (float32, as the saved STL keeps them). */
export function meshSignature(positions: ArrayLike<number>, indices?: ArrayLike<number> | null): MeshSignature {
  const idx = triIndexArray(positions, indices);
  const triCount = Math.floor(idx.length / 3);
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let h1 = 0x811c9dc5 | 0, h2 = 0x01000193 ^ triCount;
  const vtx = Math.floor(positions.length / 3);
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      if (v >= vtx) continue;
      for (let c = 0; c < 3; c++) {
        const f = Math.fround(positions[v * 3 + c]);
        if (c === 0) { if (f < minX) minX = f; if (f > maxX) maxX = f; }
        else if (c === 1) { if (f < minY) minY = f; if (f > maxY) maxY = f; }
        else { if (f < minZ) minZ = f; if (f > maxZ) maxZ = f; }
        const qv = Math.round(f * 1e4) | 0;
        h1 = Math.imul(h1 ^ qv, 0x01000193);
        h2 = Math.imul(h2 ^ (qv >>> 7), 0x5bd1e995) ^ (h2 >>> 13);
      }
    }
  }
  const r = (v: number) => (isFinite(v) ? Math.round(v * 1000) / 1000 : 0);
  return {
    triangles: triCount,
    bounds: [r(minX), r(minY), r(minZ), r(maxX), r(maxY), r(maxZ)],
    hash: (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0"),
  };
}

export function sameMesh(a?: MeshSignature | null, b?: MeshSignature | null): boolean {
  if (!a || !b) return false;
  return a.triangles === b.triangles && a.hash === b.hash && a.bounds.every((v, i) => Math.abs(v - b.bounds[i]) < 1e-3);
}

function closestPointDist2(px: number, py: number, pz: number, a: number[], b: number[], c: number[]): number {
  // Ericson, Real-Time Collision Detection 5.1.5.
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const apx = px - a[0], apy = py - a[1], apz = pz - a[2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  const dist2 = (x: number, y: number, z: number) => (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
  if (d1 <= 0 && d2 <= 0) return dist2(a[0], a[1], a[2]);
  const bpx = px - b[0], bpy = py - b[1], bpz = pz - b[2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return dist2(b[0], b[1], b[2]);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return dist2(a[0] + v * abx, a[1] + v * aby, a[2] + v * abz); }
  const cpx = px - c[0], cpy = py - c[1], cpz = pz - c[2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return dist2(c[0], c[1], c[2]);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return dist2(a[0] + w * acx, a[1] + w * acy, a[2] + w * acz); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return dist2(b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2]));
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  return dist2(a[0] + abx * v + acx * w, a[1] + aby * v + acy * w, a[2] + abz * v + acz * w);
}

/** Nearest triangle to `seed.point` whose normal is within SNAP_NORMAL_DEG of `seed.normal`. */
export function snapSeed(positions: ArrayLike<number>, indices: ArrayLike<number> | null | undefined, seed: PaintSeed): number {
  const idx = triIndexArray(positions, indices);
  const topo = meshTopology(positions, indices);
  const cosSnap = Math.cos((SNAP_NORMAL_DEG * Math.PI) / 180);
  const [px, py, pz] = seed.point;
  const [sx, sy, sz] = seed.normal;
  // Too far away to be "the same spot": 5% of the part's size.
  const sig = meshSignature(positions, indices);
  const diag = Math.hypot(sig.bounds[3] - sig.bounds[0], sig.bounds[4] - sig.bounds[1], sig.bounds[5] - sig.bounds[2]);
  let best = (diag * 0.05) ** 2;
  let bestTri = -1;
  const corner = (v: number) => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
  for (let t = 0; t < topo.triCount; t++) {
    if (!topo.valid[t]) continue;
    const n = topo.normals;
    if (n[t * 3] * sx + n[t * 3 + 1] * sy + n[t * 3 + 2] * sz < cosSnap) continue;
    const d = closestPointDist2(px, py, pz, corner(idx[t * 3]), corner(idx[t * 3 + 1]), corner(idx[t * 3 + 2]));
    if (d < best) { best = d; bestTri = t; }
  }
  return bestTri;
}

/**
 * Fits saved strokes to the part's current mesh. Unchanged mesh (same signature): seeds keep
 * their triangle index. Changed mesh: each seed snaps to the nearest triangle facing the same
 * way; seeds with no match are dropped and counted in `lost` ("N painted areas couldn't be
 * carried over").
 */
export function fitPaintToMesh(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null | undefined,
  paint: PartPaint | null | undefined
): { strokes: PaintStroke[]; lost: number } {
  const strokes = Array.isArray(paint?.strokes) ? paint!.strokes : [];
  if (!strokes.length) return { strokes: [], lost: 0 };
  if (positions.length < 9) return { strokes: [], lost: strokes.reduce((n, s) => n + (s.seeds?.length || 0), 0) };
  const current = meshSignature(positions, indices);
  const unchanged = sameMesh(paint?.mesh, current);
  let lost = 0;
  const out: PaintStroke[] = [];
  for (const s of strokes) {
    const seeds: PaintSeed[] = [];
    for (const seed of s.seeds || []) {
      const tri = unchanged && seed.tri >= 0 && seed.tri < current.triangles ? seed.tri : snapSeed(positions, indices, seed);
      if (tri < 0) { lost++; continue; }
      seeds.push({ ...seed, tri });
    }
    if (seeds.length) out.push({ ...s, seeds });
  }
  return { strokes: out, lost };
}

/** Parses part_paint.json defensively (bad rows are dropped, never thrown). */
export function parsePartPaintFile(raw: unknown): PartPaintFile {
  const out: PartPaintFile = { version: 1, parts: {} };
  const parts = (raw as { parts?: unknown } | null)?.parts;
  if (!parts || typeof parts !== "object") return out;
  const num3 = (v: unknown): Vec3Tuple | null =>
    Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((n) => typeof n === "number" && isFinite(n)) ? [v[0], v[1], v[2]] : null;
  for (const [partId, row] of Object.entries(parts as Record<string, unknown>)) {
    const r = row as { strokes?: unknown; mesh?: unknown } | null;
    if (!r || !Array.isArray(r.strokes)) continue;
    const strokes: PaintStroke[] = [];
    for (const s of r.strokes as Array<Record<string, unknown>>) {
      const mode = s?.mode === "surface" || s?.mode === "triangle" ? s.mode : s?.mode === "face" ? "face" : null;
      if (!mode) continue;
      const color = typeof s.color === "string" ? (s.color === "" ? "" : normalizePaintHex(s.color)) : null;
      if (color === null) continue;
      const tolerance = typeof s.tolerance === "number" && isFinite(s.tolerance) ? s.tolerance : defaultTolerance(mode);
      const seeds: PaintSeed[] = [];
      for (const seed of (Array.isArray(s.seeds) ? s.seeds : []) as Array<Record<string, unknown>>) {
        const point = num3(seed?.point), normal = num3(seed?.normal);
        const tri = typeof seed?.tri === "number" && Number.isInteger(seed.tri) ? seed.tri : -1;
        if (!point || !normal) continue;
        seeds.push({ tri, point, normal });
      }
      if (seeds.length) strokes.push({ mode, tolerance, color, seeds });
    }
    const m = r.mesh as Partial<MeshSignature> | undefined;
    const mesh =
      m && typeof m.triangles === "number" && typeof m.hash === "string" && Array.isArray(m.bounds) && m.bounds.length === 6
        ? { triangles: m.triangles, hash: m.hash, bounds: m.bounds.map(Number) as MeshSignature["bounds"] }
        : undefined;
    if (strokes.length) out.parts[partId] = { strokes, ...(mesh ? { mesh } : {}) };
  }
  return out;
}

/** part_paint.json text for the painted parts, or "" when nothing is painted (no file). */
export function buildPartPaintJson(
  parts: Array<{ id: string; meshPositions: ArrayLike<number>; meshIndices: ArrayLike<number>; paintStrokes?: PaintStroke[] | null }>
): string {
  const file: PartPaintFile = { version: 1, parts: {} };
  for (const p of parts) {
    if (!p.paintStrokes?.length || !hasPaint(p.meshPositions, p.meshIndices, p.paintStrokes)) continue;
    file.parts[p.id] = { strokes: p.paintStrokes, mesh: meshSignature(p.meshPositions, p.meshIndices) };
  }
  return Object.keys(file.parts).length ? JSON.stringify(file) : "";
}
