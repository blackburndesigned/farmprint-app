// Face painting: region growth per mode, stroke replay, prepareMesh's triangle map, the STL
// round trip keeping seeds, and carrying strokes over to a changed mesh.
import { prepareMesh } from "../../src/meshRendererGL";
import { meshToStlBase64, parseStl } from "../../src/productEditorSource";
import {
  buildPartPaintJson,
  fitPaintToMesh,
  meshSignature,
  meshTopology,
  parsePartPaintFile,
  regionFor,
  replayPaint,
  type PaintStroke,
} from "../../src/components/studio/faceRegions";
import { check, done } from "./check";

// A box 40 x 20 x 10, each side split into a 4 x 4 grid of quads (unwelded, like STL), so a
// flat side is many coplanar triangles.
function box(): { positions: number[]; indices: number[] } {
  const positions: number[] = [];
  const indices: number[] = [];
  const size = [40, 20, 10];
  const N = 4;
  const side = (axis: number, sign: number) => {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const corner = (a: number, b: number) => {
        const p = [0, 0, 0];
        p[axis] = sign > 0 ? size[axis] : 0;
        p[u] = (a / N) * size[u];
        p[v] = (b / N) * size[v];
        return p;
      };
      const q = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
      const tris = sign > 0 ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]];
      for (const t of tris) for (const k of t) { indices.push(positions.length / 3); positions.push(...q[k]); }
    }
  };
  for (let axis = 0; axis < 3; axis++) { side(axis, -1); side(axis, 1); }
  return { positions, indices };
}

const b = box();
const triCount = b.indices.length / 3; // 6 sides x 16 quads x 2 = 192
check(triCount === 192, "test box has 192 triangles");
const topo = meshTopology(b.positions, b.indices);
check(topo === meshTopology(b.positions, b.indices), "topology is built once per mesh");

// Face: one flat side (32 triangles). Surface at 35°: also one side (the box edges are 90°).
const face = regionFor(topo, 0, "face", 1);
check(face.length === 32, `Face mode selects the whole flat side (${face.length})`);
const surface35 = regionFor(topo, 0, "surface", 35);
check(surface35.length === 32, "Surface at 35° stops at the 90° box edges");
const surface95 = regionFor(topo, 0, "surface", 95);
check(surface95.length === triCount, "Surface past 90° spreads over the whole box");
check(regionFor(topo, 5, "triangle", 0).length === 1 && regionFor(topo, 5, "triangle", 0)[0] === 5, "Triangle mode selects one triangle");
check(regionFor(topo, 9999, "face", 1).length === 0, "a seed past the mesh selects nothing");

// Gently curved strip: Face (1°) stays on one facet pair, Surface (35°) takes the whole strip.
const strip: number[] = [];
const stripIdx: number[] = [];
const segs = 12;
for (let i = 0; i < segs; i++) {
  const a0 = (i / segs) * (Math.PI / 3), a1 = ((i + 1) / segs) * (Math.PI / 3);
  const p = (a: number, z: number) => [50 * Math.cos(a), 50 * Math.sin(a), z];
  const q = [p(a0, 0), p(a1, 0), p(a1, 10), p(a0, 10)];
  for (const k of [0, 1, 2, 0, 2, 3]) { stripIdx.push(strip.length / 3); strip.push(...q[k]); }
}
const stripTopo = meshTopology(strip, stripIdx);
check(regionFor(stripTopo, 0, "face", 1).length === 2, "Face mode keeps to one flat facet of a curve");
check(regionFor(stripTopo, 0, "surface", 35).length === segs * 2, "Surface mode follows a smooth curve");

// Replay: strokes in order, "" puts the part color back.
const red: PaintStroke = { mode: "face", tolerance: 1, color: "#ff0000", seeds: [{ tri: 0, point: [0, 5, 2], normal: [-1, 0, 0] }] };
const tint = replayPaint(b.positions, b.indices, [red]);
check(!!tint && tint.length === triCount * 4, "replay gives RGBA per triangle");
let painted = 0;
for (let t = 0; t < triCount; t++) if (tint![t * 4 + 3]) painted++;
check(painted === 32 && tint![0] === 255 && tint![1] === 0, "replay paints the face red");
const erased = replayPaint(b.positions, b.indices, [red, { ...red, mode: "triangle", color: "" }]);
check(!!erased && erased[3] === 0 && erased[7] === 255, "Part color removes paint from one triangle");
check(replayPaint(b.positions, b.indices, [red, { ...red, color: "" }]) === null, "erasing everything leaves no paint");
check(replayPaint(b.positions, b.indices, []) === null, "no strokes, no tint");

// prepareMesh maps output triangles to source triangles, skipping degenerate ones.
const withSliver = [...b.positions, 1, 1, 1, 1, 1, 1, 2, 2, 2];
const prepared = prepareMesh(withSliver);
check(prepared.srcTri.length === triCount && prepared.srcTri[triCount - 1] === triCount - 1, "srcTri skips a degenerate triangle");
const prepared2 = prepareMesh([1, 1, 1, 1, 1, 1, 2, 2, 2, ...b.positions]);
check(prepared2.srcTri[0] === 1, "srcTri keeps source numbering after a dropped triangle");

// STL round trip (what Edit reopens): same signature, seeds keep their triangle.
const stlBytes = Uint8Array.from(atob(meshToStlBase64(b.positions, b.indices)), (c) => c.charCodeAt(0));
const reread = parseStl(stlBytes.buffer);
const sigA = meshSignature(b.positions, b.indices);
const sigB = meshSignature(reread.positions, reread.indices);
check(sigA.hash === sigB.hash && sigA.triangles === sigB.triangles, "STL round trip keeps the mesh signature");
const json = buildPartPaintJson([{ id: "p1", meshPositions: b.positions, meshIndices: b.indices, paintStrokes: [red] }]);
const file = parsePartPaintFile(JSON.parse(json));
const same = fitPaintToMesh(reread.positions, reread.indices, file.parts.p1);
check(same.lost === 0 && same.strokes[0].seeds[0].tri === 0, "unchanged mesh keeps the seed triangle");
check(buildPartPaintJson([{ id: "p1", meshPositions: b.positions, meshIndices: b.indices }]) === "", "no paint, no file");

// Changed mesh (triangles reversed and shifted 0.2 mm): the seed snaps to the same face.
const rev: number[] = [];
for (let t = triCount - 1; t >= 0; t--) for (let k = 0; k < 3; k++) {
  const v = b.indices[t * 3 + k];
  rev.push(b.positions[v * 3] + 0.2, b.positions[v * 3 + 1], b.positions[v * 3 + 2]);
}
const moved = fitPaintToMesh(rev, null, file.parts.p1);
check(moved.lost === 0, "seed carried over to a changed mesh");
const movedTint = replayPaint(rev, null, moved.strokes);
let movedPainted = 0;
for (let t = 0; t < triCount; t++) if (movedTint![t * 4 + 3]) movedPainted++;
check(movedPainted === 32, "carried-over seed paints the same face");

// A seed whose face is gone (normal points nowhere on the new mesh) is reported lost.
const lostSeed = { strokes: [{ ...red, seeds: [{ tri: 0, point: [0, 5, 2] as [number, number, number], normal: [0.577, 0.577, 0.577] as [number, number, number] }] }], mesh: sigA };
const lost = fitPaintToMesh(rev, null, lostSeed);
check(lost.lost === 1 && lost.strokes.length === 0, "a seed with no matching face counts as lost");

// Bad rows in part_paint.json are dropped, not thrown.
const parsed = parsePartPaintFile({ parts: { a: { strokes: [{ mode: "blob", color: "#fff", seeds: [] }, { mode: "face", color: "nope", seeds: [{ tri: 1, point: [0, 0, 0], normal: [0, 0, 1] }] }] }, b: null } });
check(Object.keys(parsed.parts).length === 0, "invalid strokes are ignored");

done();
