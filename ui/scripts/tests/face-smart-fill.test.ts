// Smart fill (paint mode "surface"): neighbour-to-neighbour flood fill over welded adjacency
// that follows curves and stops at sharp edges, plus the Brush footprint.
import {
  SMART_FILL_DEFAULT_DEG,
  brushRegion,
  meshTopology,
  parsePartPaintFile,
  regionFor,
  replayPaint,
  type Vec3Tuple,
} from "../../src/components/studio/faceRegions";
import { check, done } from "./check";

type V = [number, number, number];

/** Triangle soup builder: every triangle gets its own corners (unwelded, like STL). */
class Soup {
  positions: number[] = [];
  indices: number[] = [];
  /** Optional per-corner jitter (the same point written with slightly different floats). */
  constructor(private jitter = 0, private seed = 1) {}
  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647 - 0.5;
  }
  tri(a: V, b: V, c: V): number {
    for (const p of [a, b, c]) {
      this.indices.push(this.positions.length / 3);
      this.positions.push(p[0] + this.rnd() * this.jitter, p[1] + this.rnd() * this.jitter, p[2] + this.rnd() * this.jitter);
    }
    return this.indices.length / 3 - 1;
  }
  quad(a: V, b: V, c: V, d: V): number {
    const t = this.tri(a, b, c);
    this.tri(a, c, d);
    return t;
  }
}

/** Closed faceted cylinder: `seg` sides, each side split into `rows`, fan caps. Returns side triangle ids. */
function cylinder(soup: Soup, seg: number, rows: number, r = 25, h = 60): { side: Set<number>; caps: Set<number> } {
  const side = new Set<number>(), caps = new Set<number>();
  const p = (i: number, z: number): V => [r * Math.cos((2 * Math.PI * i) / seg), r * Math.sin((2 * Math.PI * i) / seg), z];
  for (let i = 0; i < seg; i++) {
    for (let k = 0; k < rows; k++) {
      const z0 = (h * k) / rows, z1 = (h * (k + 1)) / rows;
      const t = soup.quad(p(i, z0), p(i + 1, z0), p(i + 1, z1), p(i, z1));
      side.add(t); side.add(t + 1);
    }
    caps.add(soup.tri([0, 0, h], p(i, h), p(i + 1, h)));
    caps.add(soup.tri([0, 0, 0], p(i + 1, 0), p(i, 0)));
  }
  return { side, caps };
}

const sameSet = (a: number[], b: Set<number>) => a.length === b.size && a.every((t) => b.has(t));
const D = SMART_FILL_DEFAULT_DEG;
check(D === 30, "Smart fill defaults to 30°");

// 1. Faceted cylinder (48 sides, 7.5° apart, side split into 3 rows): one click fills the side.
{
  const s = new Soup();
  const { side, caps } = cylinder(s, 48, 3);
  const topo = meshTopology(s.positions, s.indices);
  const fill = regionFor(topo, 0, "surface", D);
  check(sameSet(fill, side), `Smart fill takes the whole cylinder side from one click (${fill.length}/${side.size})`);
  check(!fill.some((t) => caps.has(t)), "Smart fill stops at the 90° top and bottom rims");
  check(regionFor(topo, 0, "face", 1).length === 6, "Face stays on one flat facet column of the cylinder");
  const capFill = regionFor(topo, [...caps][0], "surface", D);
  check(sameSet(capFill, new Set([...caps].filter((t) => s.positions[s.indices[t * 3] * 3 + 2] > 1))), "a click on the top cap fills just the cap");
}

// 2. A coarse cylinder with exactly 30° between sides still fills at the 30° default.
{
  const s = new Soup();
  const { side } = cylinder(s, 12, 1);
  const fill = regionFor(meshTopology(s.positions, s.indices), 0, "surface", D);
  check(sameSet(fill, side), `12-sided cylinder (30° edges) fills at 30° (${fill.length}/${side.size})`);
  check(regionFor(meshTopology(s.positions, s.indices), 0, "surface", 25).length === 2, "…and a lower tolerance keeps to one side facet");
}

// 3. Sharp 90° box edges stop the fill.
{
  const s = new Soup();
  const c = (x: number, y: number, z: number): V => [x * 40, y * 20, z * 10];
  const front = s.quad(c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1));
  s.quad(c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1));
  s.quad(c(1, 1, 0), c(0, 1, 0), c(0, 1, 1), c(1, 1, 1));
  s.quad(c(0, 1, 0), c(0, 0, 0), c(0, 0, 1), c(0, 1, 1));
  s.quad(c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1));
  s.quad(c(0, 1, 0), c(1, 1, 0), c(1, 0, 0), c(0, 0, 0));
  const topo = meshTopology(s.positions, s.indices);
  check(sameSet(regionFor(topo, front, "surface", D), new Set([front, front + 1])), "Smart fill stops at a sharp 90° box edge");
  check(regionFor(topo, front, "surface", SMART_FILL_DEFAULT_DEG + 61).length === 12, "a tolerance past 90° crosses the box edges");
}

// 4. Block with filleted vertical edges (radius 10, 12 facets per 90° fillet = 7.5° steps), sharp
//    top and bottom. Tessellated per face like a CAD export: flat sides are a 3-row grid, each
//    fillet facet one tall quad, so every fillet/side seam is a T-junction.
function filletBlock(soup: Soup, tJunctions: boolean): { band: Set<number>; fillet0: number; flat0: number; fillet0Tris: Set<number> } {
  const HX = 40, HY = 25, H = 20, R = 10, SEG = 12, ROWS = tJunctions ? 3 : 1;
  const band = new Set<number>();
  const fillet0Tris = new Set<number>();
  const centers: Array<[number, number, number]> = [[HX - R, HY - R, 0], [-(HX - R), HY - R, 90], [-(HX - R), -(HY - R), 180], [HX - R, -(HY - R), 270]];
  const outline: Array<[number, number]> = [];
  let fillet0 = -1, flat0 = -1;
  centers.forEach(([cx, cy, a0], i) => {
    const arc: Array<[number, number]> = [];
    for (let k = 0; k <= SEG; k++) {
      const a = ((a0 + (90 * k) / SEG) * Math.PI) / 180;
      arc.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
    }
    for (let k = 0; k < SEG; k++) {
      const [a, b] = [arc[k], arc[k + 1]];
      const t = soup.quad([a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], H], [a[0], a[1], H]);
      band.add(t); band.add(t + 1);
      if (i === 0 && k === 6) { fillet0 = t; fillet0Tris.add(t); fillet0Tris.add(t + 1); }
    }
    const [nx, ny, na] = centers[(i + 1) % 4];
    const end: [number, number] = [nx + R * Math.cos((na * Math.PI) / 180), ny + R * Math.sin((na * Math.PI) / 180)];
    const start = arc[SEG];
    for (let r = 0; r < ROWS; r++) {
      const z0 = (H * r) / ROWS, z1 = (H * (r + 1)) / ROWS;
      const t = soup.quad([start[0], start[1], z0], [end[0], end[1], z0], [end[0], end[1], z1], [start[0], start[1], z1]);
      band.add(t); band.add(t + 1);
      if (flat0 < 0) flat0 = t;
    }
    outline.push(...arc.slice(0, SEG + 1));
  });
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    soup.tri([0, 0, H], [a[0], a[1], H], [b[0], b[1], H]);
    soup.tri([0, 0, 0], [b[0], b[1], 0], [a[0], a[1], 0]);
  }
  return { band, fillet0, flat0, fillet0Tris };
}
for (const tj of [false, true]) {
  const s = new Soup();
  const blk = filletBlock(s, tj);
  const topo = meshTopology(s.positions, s.indices);
  const label = tj ? " (T-junction seams)" : "";
  const fill = regionFor(topo, blk.fillet0, "surface", D);
  check(sameSet(fill, blk.band), `a click on a fillet spreads across the tangent flat sides at the default${label} (${fill.length}/${blk.band.size})`);
  check(sameSet(regionFor(topo, blk.flat0, "surface", D), blk.band), `…the same from a flat side${label}`);
  check(sameSet(regionFor(topo, blk.fillet0, "surface", 5), blk.fillet0Tris), `a 5° tolerance keeps to the clicked fillet facet${label}`);
  check(regionFor(topo, blk.fillet0, "face", 1).length === 2, `Face mode keeps to one flat facet of the fillet${label}`);
}

// 5. Split-vertex mesh: the same corners written with float noise (up to 1/5 of the weld
//    distance, so copies straddle any rounding grid) still fill across every seam.
{
  const s = new Soup(60 * 1e-5 * 0.2, 7);
  const { side, caps } = cylinder(s, 40, 4);
  const topo = meshTopology(s.positions, s.indices);
  const fill = regionFor(topo, 0, "surface", D);
  check(sameSet(fill, side), `unwelded, noisy corners still fill the whole side (${fill.length}/${side.size})`);
  check(!fill.some((t) => caps.has(t)), "…and still stop at the rims");
}

// 6. A zero-area sliver along a seam doesn't block the fill, and doesn't let it cross a crease.
{
  const s = new Soup();
  // Two coplanar quads whose shared seam is split by a needle triangle (a, m, b with m on a-b).
  const a: V = [10, 0, 0], b: V = [10, 10, 0], m: V = [10, 5, 0];
  const left = s.tri([0, 0, 0], a, b);
  s.tri([0, 0, 0], b, [0, 10, 0]);
  const sliver = s.tri(a, m, b); // zero area: shares edges a-m and m-b, and a-b
  const r1 = s.tri(a, [20, 0, 0], m);
  const r2 = s.tri(m, [20, 0, 0], [20, 10, 0]);
  const r3 = s.tri(m, [20, 10, 0], b);
  // A wall standing up at x = 20 (sharp 90° edge).
  const wall = s.quad([20, 0, 0], [20, 0, 10], [20, 10, 10], [20, 10, 0]);
  const topo = meshTopology(s.positions, s.indices);
  check(topo.weak[sliver] === 1, "a zero-area triangle is marked weak");
  const fill = new Set(regionFor(topo, left, "surface", D));
  check([r1, r2, r3].every((t) => fill.has(t)), "the fill passes through the zero-area sliver");
  check(!fill.has(wall) && !fill.has(wall + 1), "…and still stops at the sharp wall");
}

// 7. Brush: triangles touching the ball around the point, connected to the clicked one, and
//    never the back of a thin wall.
{
  const s = new Soup();
  const N = 10;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) s.quad([i, j, 1], [i + 1, j, 1], [i + 1, j + 1, 1], [i, j + 1, 1]); // top, +Z
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) s.quad([i, j, 0], [i, j + 1, 0], [i + 1, j + 1, 0], [i + 1, j, 0]); // bottom, -Z, 1 mm below
  const front = N * N * 2;
  const hitTri = (4 * N + 4) * 2; // quad (4,4) on top
  const point: Vec3Tuple = [4.5, 4.5, 1];
  const view: Vec3Tuple = [0, 0, -1];
  const small = brushRegion(s.positions, s.indices, hitTri, point, 0.6, view);
  check(small.length >= 2 && small.length <= 8 && small.every((t) => t < front), `a small brush takes the triangles under it (${small.length})`);
  const big = brushRegion(s.positions, s.indices, hitTri, point, 2.5, view);
  check(big.length > small.length && big.every((t) => t < front), `a bigger brush takes more, all on the facing side (${big.length})`);
  // Same plates joined at an edge so the brush could reach the bottom through adjacency.
  const s2 = new Soup();
  for (let i = 0; i < N; i++) s2.quad([i, 0, 1], [i + 1, 0, 1], [i + 1, 1, 1], [i, 1, 1]);
  const lip = s2.quad([N, 0, 1], [N, 0, 0], [N, 1, 0], [N, 1, 1]);
  for (let i = 0; i < N; i++) s2.quad([i, 0, 0], [i, 1, 0], [i + 1, 1, 0], [i + 1, 0, 0]);
  const wrap = brushRegion(s2.positions, s2.indices, (N - 1) * 2, [N - 0.5, 0.5, 1], 3, view);
  check(wrap.every((t) => t <= lip + 1), "the brush never paints faces turned away from the camera");
  check(brushRegion(s2.positions, s2.indices, (N - 1) * 2, [N - 0.5, 0.5, 1], 3, null).some((t) => t > lip + 1), "without a view direction the brush follows the surface round the edge");
}

// 8. Saved strokes stay compatible: an older "surface" stroke (35°) and one with no tolerance
//    still load and replay; a Brush stroke is a plain "triangle" stroke.
{
  const s = new Soup();
  const { side } = cylinder(s, 48, 2);
  const file = parsePartPaintFile({
    version: 1,
    parts: {
      p: { strokes: [{ mode: "surface", tolerance: 35, color: "#00ff00", seeds: [{ tri: 0, point: [25, 1, 10], normal: [1, 0, 0] }] }] },
      q: { strokes: [{ mode: "surface", color: "#00ff00", seeds: [{ tri: 0, point: [25, 1, 10], normal: [1, 0, 0] }] }] },
      r: { strokes: [{ mode: "triangle", tolerance: 0, color: "#0000ff", seeds: [{ tri: 3, point: [0, 0, 0], normal: [1, 0, 0] }, { tri: 4, point: [0, 0, 0], normal: [1, 0, 0] }] }] },
    },
  });
  check(file.parts.q.strokes[0].tolerance === 35, "a surface stroke saved without a tolerance replays at 35°");
  for (const id of ["p", "q"]) {
    const tint = replayPaint(s.positions, s.indices, file.parts[id].strokes)!;
    let n = 0;
    for (let t = 0; t < tint.length / 4; t++) if (tint[t * 4 + 3]) { n++; if (!side.has(t)) n += 1000; }
    check(n === side.size, `saved surface stroke "${id}" paints the whole side (${n})`);
  }
  const brushTint = replayPaint(s.positions, s.indices, file.parts.r.strokes)!;
  check(brushTint[3 * 4 + 3] === 255 && brushTint[4 * 4 + 3] === 255 && brushTint[5 * 4 + 3] === 0, "a brush (triangle) stroke paints exactly its triangles");
}

// 9. Topology is cached per mesh and quick on a big mesh (hover regrows regions every move).
{
  const s = new Soup();
  cylinder(s, 512, 128); // 131k side triangles
  const t0 = Date.now();
  const topo = meshTopology(s.positions, s.indices);
  const built = Date.now() - t0;
  const t1 = Date.now();
  check(meshTopology(s.positions, s.indices) === topo, "topology is cached per mesh");
  const fill = regionFor(topo, 0, "surface", D);
  const filled = Date.now() - t1;
  check(fill.length === 512 * 128 * 2, `big cylinder side fills (${fill.length} triangles; topology ${built} ms, fill ${filled} ms)`);
  check(filled < 400, "a fill on a 131k-triangle side takes well under half a second");
}

done();
