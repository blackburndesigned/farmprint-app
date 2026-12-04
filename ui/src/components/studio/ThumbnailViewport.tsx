import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Bounds, CameraState, FramingPreset, Vec3, boundsOfParts, cameraForPreset, clampedZoom, cloneCamera, defaultCamera, dot, normalize, presetDirection } from "../../viewportCamera";
import { onGLRestored, pickTriangleGL } from "../../meshRendererGL";
import { type ManipulateTarget, type MeshShading, type PaintHit, type ThumbnailViewportHandle, type ThumbnailViewportProps, type ViewportBackdrop } from "./viewportTypes";
import { JOG_DEG_PER_SEC, JOG_PAN_PX_PER_SEC, JOG_ZOOM_PER_SEC, VIEWPORT_HINT, anglesToLight, bindViewportGestures, lightToAngles, nudgeOrbit, nudgePan, nudgeRoll, nudgeZoom, startJog } from "./viewportGestures";
import { sizeCanvas } from "./PartOrbitThumb";
import { type DrawPart, drawGuides, nextFrame, paintBackdrop, pickPartAt, pickTriangleAt, projectScene, rayTriangle, viewRay } from "./viewportDrawing";
import { ViewControls, hudButton, iconButton, menuStyle } from "./ViewControls";
import { Grid3x3 } from "lucide-react";
import { meshTopology } from "./faceRegions";
import { Icon } from "../../icons";

export const ThumbnailViewport = forwardRef<ThumbnailViewportHandle, ThumbnailViewportProps>(
  function ThumbnailViewport(props, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const camRef = useRef<CameraState>(defaultCamera());
    const interactingRef = useRef(false);
    const presetRef = useRef<FramingPreset | null>(props.framingPreset);
    const propsRef = useRef(props);
    propsRef.current = props;
    const tokenRef = useRef(props.framingToken);
    const boundsKeyRef = useRef("");
    const boundsRef = useRef<Bounds | null>(null);
    const intensityRef = useRef({ key: props.keyIntensity, fill: props.fillIntensity, ambient: props.ambientIntensity });
    if (!interactingRef.current) {
      intensityRef.current = { key: props.keyIntensity, fill: props.fillIntensity, ambient: props.ambientIntensity };
    }
    const lightKeyRef = useRef("");
    const lightKey = props.lightDirection ? props.lightDirection.join(",") : "";
    if (lightKey !== lightKeyRef.current) {
      lightKeyRef.current = lightKey;
      if (props.lightDirection) camRef.current = { ...camRef.current, light: normalize([...props.lightDirection] as Vec3) };
    }
    const [lightAngles, setLightAngles] = useState(() => lightToAngles(camRef.current.light));
    const [panMode, setPanMode] = useState(false);
    const [controlsOpen, setControlsOpen] = useState(!props.controlsCollapsed);
    const hoveredRef = useRef<string | null>(null);
    const reportLight = () => {
      const l = [...camRef.current.light] as Vec3;
      lightKeyRef.current = l.join(",");
      setLightAngles(lightToAngles(l));
      propsRef.current.onLightDirection?.(l);
    };
    const frame = (preset: FramingPreset, resetView: boolean) => {
      if (propsRef.current.onFrame) propsRef.current.onFrame(preset, resetView);
      else applyFraming(preset, resetView);
    };
    const step = (fn: (camera: CameraState) => void) => {
      fn(camRef.current);
      if (presetRef.current) {
        presetRef.current = null;
        propsRef.current.onPresetCleared();
      }
      redraw();
    };
    const partIdsRef = useRef("");
    const visibleBounds = () => {
      const parts = propsRef.current.parts;
      const key = parts.map((part) => `${part.id}:${part.visible ? 1 : 0}:${part.meshPositions?.length || 0}`).join("|");
      if (key !== boundsKeyRef.current) {
        const ids = parts.map((part) => `${part.id}:${part.meshPositions?.length || 0}`).join("|");
        if (ids !== partIdsRef.current) {
          // New model loaded: frame it fresh (fit the bounding sphere, no leftover zoom/pan).
          partIdsRef.current = ids;
          camRef.current = { ...camRef.current, zoom: 1, pan: [0, 0, 0] };
        }
        boundsKeyRef.current = key;
        boundsRef.current = boundsOfParts(parts);
      }
      return boundsRef.current;
    };

    const frameRef = useRef(0);
    const redraw = () => {
      if (frameRef.current) return;
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = 0;
        paintFrame();
      });
    };
    const paintFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || 640;
      const height = canvas.clientHeight || 480;
      // Assigning width/height reallocates the backing store, so only do it on a real resize.
      sizeCanvas(canvas, Math.floor(width * dpr), Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const live = propsRef.current;
      paintBackdrop(ctx, width, height, live.backdrop);
      const drawParts: DrawPart[] = live.parts
        .filter((part) => part.visible && part.meshPositions && part.meshIndices && part.meshIndices.length >= 3)
        .map((part) => ({
          id: part.id,
          hex: part.filamentHex,
          positions: part.meshPositions || [],
          indices: part.meshIndices || [],
          selected: live.selectedIds.includes(part.id) || (!!live.onPartClick && hoveredRef.current === part.id),
          tint: part.paintTint,
        }));
      if (drawParts.length === 0) {
        ctx.fillStyle = "rgba(80,80,80,0.8)";
        ctx.font = "13px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(live.emptyMessage ?? "Import a .3mf or .stl", width / 2, height / 2);
        return;
      }
      const lights = intensityRef.current;
      projectScene(
        ctx, width, height, camRef.current, drawParts, live.shading,
        lights.key, lights.fill, lights.ambient, visibleBounds(), dpr
      );
      const darkLines = (live.backdrop === "default" && !window.matchMedia?.("(prefers-color-scheme: dark)").matches) || live.backdrop === "light" || live.backdrop === "checker";
      drawGuides(ctx, width, height, live.showGrid, darkLines);
    };

    const applyFraming = (preset: FramingPreset, resetView: boolean) => {
      camRef.current = cameraForPreset(preset, resetView, camRef.current);
      presetRef.current = preset;
      redraw();
    };

    /** `paint`: "normal" draws painted faces (the product picture), "none" leaves them out
     *  (neutral layers and visibility masks), "only" draws just the painted faces. */
    const renderSquareCanvas = (
      size: number,
      onlyId?: string,
      hexOverride?: string,
      hexFor?: (id: string) => string,
      paint: "normal" | "none" | "only" = "normal"
    ): HTMLCanvasElement | null => {
        const liveCanvas = canvasRef.current;
        const width = liveCanvas?.clientWidth || size;
        const height = liveCanvas?.clientHeight || size;
        const cw = Math.max(2, Math.floor(width));
        const ch = Math.max(2, Math.floor(height));
        // Render the square at (about) `size`: the GL context is already multisampled, so a
        // 4× supersample only cost memory (a ~21 MB canvas per bake on a 900×700 view).
        const ps = Math.max(1, Math.min(2, size / Math.min(cw, ch)));
        const off = document.createElement("canvas");
        off.width = Math.round(cw * ps);
        off.height = Math.round(ch * ps);
        const ctx = off.getContext("2d");
        if (!ctx) return null;
        ctx.setTransform(ps, 0, 0, ps, 0, 0);
        const live = propsRef.current;
        // Backdrop is authoring-only; baked thumbnails stay transparent.
        const drawParts: DrawPart[] = live.parts
          .filter((part) => part.visible && part.meshPositions && part.meshIndices)
          .filter((part) => !onlyId || part.id === onlyId)
          .map((part) => ({
            id: part.id,
            hex: hexFor ? hexFor(part.id) : hexOverride || part.filamentHex,
            positions: part.meshPositions || [],
            indices: part.meshIndices || [],
            selected: false,
            tint: paint === "none" ? null : part.pictureTint !== undefined ? part.pictureTint : part.paintTint,
          }));
        const lights = intensityRef.current;
        projectScene(
          ctx, cw, ch, { ...camRef.current, zoom: 1, pan: [0, 0, 0] as Vec3 }, drawParts, live.shading,
          lights.key, lights.fill, lights.ambient, visibleBounds(), ps, paint === "only"
        );
        const side = Math.min(off.width, off.height);
        const square = document.createElement("canvas");
        square.width = size;
        square.height = size;
        const sctx = square.getContext("2d");
        if (!sctx) return null;
        sctx.imageSmoothingQuality = "high";
        sctx.drawImage(off, (off.width - side) / 2, (off.height - side) / 2, side, side, 0, 0, size, size);
        return square;
      };
    const renderSquare = (size: number, onlyId?: string, hexOverride?: string): string =>
      renderSquareCanvas(size, onlyId, hexOverride)?.toDataURL("image/png") || "";

    /** Layer for one part holding only the pixels of it that are visible in the full
     *  assembly. The whole scene is rendered all-black once, then again with this part
     *  white: pixels that change are where this part wins the depth test. The part's own
     *  white render is then masked to those pixels, so hidden parts never paint over
     *  the parts in front of them. */
    const renderOccludedLayer = (size: number, partId: string, allBlack: ImageData | null): { dataUrl: string; paintDataUrl?: string } => {
      const solo = renderSquareCanvas(size, partId, "#FFFFFF", undefined, "none");
      if (!solo) return { dataUrl: "" };
      const part = propsRef.current.parts.find((p) => p.id === partId);
      // Painted faces of this part alone, same camera and lights, in their paint colors.
      const paintSolo = (part?.pictureTint !== undefined ? part.pictureTint : part?.paintTint) ? renderSquareCanvas(size, partId, "#FFFFFF", undefined, "only") : null;
      if (!allBlack) return { dataUrl: solo.toDataURL("image/png"), paintDataUrl: paintSolo?.toDataURL("image/png") };
      const lit = renderSquareCanvas(size, undefined, undefined, (id) => (id === partId ? "#FFFFFF" : "#000000"), "none");
      const lctx = lit?.getContext("2d");
      const sctx = solo.getContext("2d");
      if (!lit || !lctx || !sctx) return { dataUrl: solo.toDataURL("image/png") };
      const a = lctx.getImageData(0, 0, size, size).data;
      const b = allBlack.data;
      const img = sctx.getImageData(0, 0, size, size);
      const d = img.data;
      const vis = new Float32Array(size * size);
      let any = false;
      for (let i = 0, k = 0; i < d.length; i += 4, k++) {
        const diff = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
        // Soft edge: antialiased boundary pixels keep partial coverage.
        vis[k] = Math.min(1, diff / 24);
        d[i + 3] = Math.round(d[i + 3] * vis[k]);
        if (d[i + 3] > 0) any = true;
      }
      if (!any) return { dataUrl: "" };
      sctx.putImageData(img, 0, 0);
      let paintDataUrl: string | undefined;
      const pctx = paintSolo?.getContext("2d");
      if (paintSolo && pctx) {
        // Same visibility mask as the layer, so paint never shows through parts in front.
        const pimg = pctx.getImageData(0, 0, size, size);
        const pd = pimg.data;
        let painted = false;
        for (let i = 0, k = 0; i < pd.length; i += 4, k++) {
          pd[i + 3] = Math.round(pd[i + 3] * vis[k]);
          if (pd[i + 3] > 0) painted = true;
        }
        if (painted) {
          pctx.putImageData(pimg, 0, 0);
          paintDataUrl = paintSolo.toDataURL("image/png");
        }
      }
      return { dataUrl: solo.toDataURL("image/png"), paintDataUrl };
    };

    const layerBase = (size: number): ImageData | null =>
      renderSquareCanvas(size, undefined, undefined, () => "#000000", "none")?.getContext("2d")?.getImageData(0, 0, size, size) || null;
    const layerParts = (ids?: string[]) =>
      propsRef.current.parts.filter(
        (part) => part.visible && !part.pickIgnore && part.meshPositions && part.meshIndices && part.meshIndices.length >= 3 && (!ids || ids.includes(part.id))
      );

    useImperativeHandle(ref, () => ({
      applyFraming,
      getCamera: () => cloneCamera(camRef.current),
      setCamera: (camera: CameraState) => {
        camRef.current = { ...cloneCamera(camera), zoom: clampedZoom(camera.zoom) };
        presetRef.current = null;
        redraw();
      },
      capture(size: number) {
        return renderSquare(size);
      },
      captureLayers(size: number, opts?: { ids?: string[] }) {
        const allBlack = layerBase(size);
        return layerParts(opts?.ids)
          .map((part) => ({ id: part.id, ...renderOccludedLayer(size, part.id, allBlack) }))
          .filter((l) => !!l.dataUrl);
      },
      async captureLayersAsync(size: number, opts?: { ids?: string[]; onProgress?: (done: number, total: number) => void }) {
        const allBlack = layerBase(size);
        const list = layerParts(opts?.ids);
        const out: Array<{ id: string; dataUrl: string; paintDataUrl?: string }> = [];
        for (let i = 0; i < list.length; i++) {
          opts?.onProgress?.(i, list.length);
          await nextFrame();
          const layer = renderOccludedLayer(size, list[i].id, allBlack);
          if (layer.dataUrl) out.push({ id: list[i].id, ...layer });
        }
        opts?.onProgress?.(list.length, list.length);
        return out;
      },
    }));

    useEffect(() => {
      if (tokenRef.current !== props.framingToken && props.framingPreset) {
        tokenRef.current = props.framingToken;
        applyFraming(props.framingPreset, props.resetOnFrame);
      } else {
        redraw();
      }
    }, [props.framingToken, props.parts, props.selectedIds, props.backdrop, props.showGrid, props.shading, props.keyIntensity, props.fillIntensity, props.ambientIntensity]);

    /** Part id under a client point (pickable parts only), or null. */
    const pickAt = (clientX: number, clientY: number): string | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const live = propsRef.current;
      const visible = live.parts.filter((part) => part.visible && !part.pickIgnore && part.meshPositions && part.meshIndices && part.meshIndices.length >= 3);
      const hit = pickPartAt({
        x: clientX - rect.left,
        y: clientY - rect.top,
        width: rect.width,
        height: rect.height,
        camera: camRef.current,
        bounds: visibleBounds(),
        parts: visible.map((part) => ({ id: part.id, positions: part.meshPositions || [], indices: part.meshIndices || [] })),
      });
      if (!hit) return null;
      return !live.pickableIds || live.pickableIds.includes(hit) ? hit : null;
    };
    const pickAtRef = useRef(pickAt);
    pickAtRef.current = pickAt;

    /** Paint mode: the triangle under a client point. GPU id pick, ray pick without WebGL. */
    const paintPickAt = (clientX: number, clientY: number): PaintHit | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const live = propsRef.current;
      const visible = live.parts.filter((part) => part.visible && !part.pickIgnore && part.meshPositions && part.meshIndices && part.meshIndices.length >= 3);
      const x = clientX - rect.left, y = clientY - rect.top;
      const bounds = visibleBounds();
      let partId: string | null = null;
      let tri = -1;
      const gpu = pickTriangleGL({
        width: rect.width, height: rect.height, x, y, camera: camRef.current, bounds,
        parts: visible.map((part) => ({ positions: part.meshPositions || [], indices: part.meshIndices || [] })),
      });
      if (gpu === undefined) {
        const hit = pickTriangleAt({
          x, y, width: rect.width, height: rect.height, camera: camRef.current, bounds,
          parts: visible.map((part) => ({ id: part.id, positions: part.meshPositions || [], indices: part.meshIndices || [] })),
        });
        if (hit) { partId = hit.id; tri = hit.tri; }
      } else if (gpu) {
        partId = visible[gpu.part]?.id ?? null;
        tri = gpu.tri;
      }
      const part = partId ? visible.find((p) => p.id === partId) : null;
      if (!part || tri < 0) return null;
      const pos = part.meshPositions || [], ind = part.meshIndices || [];
      const topo = meshTopology(pos, ind);
      const normal: Vec3 = [topo.normals[tri * 3], topo.normals[tri * 3 + 1], topo.normals[tri * 3 + 2]];
      const ray = viewRay(x, y, rect.width, rect.height, camRef.current, bounds);
      let point: Vec3;
      const dist = ray ? rayTriangle(ray.eye, ray.dir, pos, ind, tri) : -1;
      if (ray && dist > 0) point = [ray.eye[0] + ray.dir[0] * dist, ray.eye[1] + ray.dir[1] * dist, ray.eye[2] + ray.dir[2] * dist];
      else {
        const c = (k: number, axis: number) => pos[ind[tri * 3 + k] * 3 + axis];
        point = [0, 1, 2].map((axis) => (c(0, axis) + c(1, axis) + c(2, axis)) / 3) as Vec3;
      }
      return { partId: part.id, tri, point, normal, ...(ray ? { viewDir: ray.dir } : {}) };
    };
    /** Screen pixels per model millimetre at a hit (for the brush ring). */
    const pxPerMmAt = (clientX: number, clientY: number, hit: PaintHit): number => {
      const canvas = canvasRef.current;
      if (!canvas) return 0;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left, y = clientY - rect.top;
      const bounds = visibleBounds();
      const a = viewRay(x, y, rect.width, rect.height, camRef.current, bounds);
      const b = viewRay(x + 20, y, rect.width, rect.height, camRef.current, bounds);
      if (!a || !b) return 0;
      const f = normalize(camRef.current.direction);
      // Depth of the hit along the view axis, then where the offset ray reaches that depth.
      const depth = -((hit.point[0] - a.eye[0]) * f[0] + (hit.point[1] - a.eye[1]) * f[1] + (hit.point[2] - a.eye[2]) * f[2]);
      const along = (r: { eye: Vec3; dir: Vec3 }) => {
        const k = depth / Math.max(1e-6, -(r.dir[0] * f[0] + r.dir[1] * f[1] + r.dir[2] * f[2]));
        return [r.eye[0] + r.dir[0] * k, r.eye[1] + r.dir[1] * k, r.eye[2] + r.dir[2] * k];
      };
      const p = along(a), q = along(b);
      const mm = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      return mm > 0 ? 20 / mm : 0;
    };
    const pxPerMmRef = useRef(pxPerMmAt);
    pxPerMmRef.current = pxPerMmAt;
    const brushRingRef = useRef<HTMLDivElement | null>(null);
    const paintPickRef = useRef(paintPickAt);
    paintPickRef.current = paintPickAt;
    const painting = () => propsRef.current.manipulate === "paint" && !!propsRef.current.paintTools;

    const redrawRef = useRef(redraw);
    redrawRef.current = redraw;
    const frameRef2 = useRef(frame);
    frameRef2.current = frame;
    const reportLight2 = useRef(reportLight);
    reportLight2.current = reportLight;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      // Brush stroke state (Paint mode, Brush tool).
      let brushFrame = 0;
      let brushPending: { x: number; y: number; shiftKey: boolean } | null = null;
      let brushLast: { x: number; y: number } | null = null;
      /** Brush cursor ring: sized from the brush radius at the hit, hidden off the model. */
      const placeRing = (clientX: number, clientY: number, hit: PaintHit | null) => {
        const ring = brushRingRef.current;
        const brush = painting() ? propsRef.current.paintTools?.brush : undefined;
        if (!ring) return;
        const scale = hit && brush ? pxPerMmRef.current(clientX, clientY, hit) : 0;
        if (!hit || !brush || !(scale > 0)) { ring.style.display = "none"; return; }
        const rect = canvas.getBoundingClientRect();
        const r = Math.max(3, brush.radiusMm * scale);
        ring.style.display = "block";
        ring.style.width = ring.style.height = `${r * 2}px`;
        ring.style.left = `${clientX - rect.left - r}px`;
        ring.style.top = `${clientY - rect.top - r}px`;
      };
      const stop = bindViewportGestures(canvas, {
        camera: () => camRef.current,
        bounds: () => visibleBounds(),
        // Paint mode orbits and pans like Model mode; only taps and hover paint.
        manipulate: () => (propsRef.current.manipulate === "paint" ? "model" : propsRef.current.manipulate),
        intensities: () => intensityRef.current,
        setIntensities: (next) => {
          intensityRef.current = next;
        },
        setInteracting: (active) => {
          interactingRef.current = active;
        },
        onReset: () => frameRef2.current("threeQuarter", true),
        onSettled: () => {
          const lk = camRef.current.light.join(",");
          if (lk !== lightKeyRef.current) reportLight2.current();
          const preset = presetRef.current;
          if (preset && propsRef.current.manipulate !== "light") {
            const expected = presetDirection(preset);
            if (Math.abs(dot(normalize(camRef.current.direction), expected) - 1) > 0.02) {
              presetRef.current = null;
              propsRef.current.onPresetCleared();
            }
          }
          const live = intensityRef.current;
          const current = propsRef.current;
          if (
            live.key !== current.keyIntensity ||
            live.fill !== current.fillIntensity ||
            live.ambient !== current.ambientIntensity
          ) {
            current.onLightIntensities(live.key, live.fill, live.ambient);
          }
        },
        redraw: () => redrawRef.current(),
        brushStart: (event) => {
          const brush = painting() ? propsRef.current.paintTools?.brush : undefined;
          if (!brush) return false;
          const hit = paintPickRef.current(event.clientX, event.clientY);
          if (!hit) return false; // a drag from the background still rotates
          brushLast = { x: event.clientX, y: event.clientY };
          brush.onStroke("start", hit, { shiftKey: event.shiftKey });
          brush.onStroke("move", hit, { shiftKey: event.shiftKey });
          placeRing(event.clientX, event.clientY, hit);
          return true;
        },
        brushMove: (event) => {
          brushPending = { x: event.clientX, y: event.clientY, shiftKey: event.shiftKey };
          if (brushFrame) return;
          brushFrame = window.requestAnimationFrame(() => {
            brushFrame = 0;
            const to = brushPending;
            const brush = propsRef.current.paintTools?.brush;
            if (!to || !brush || !painting()) return;
            // Fill in fast drags: a few picks along the path since the last frame.
            const from = brushLast || to;
            const dist = Math.hypot(to.x - from.x, to.y - from.y);
            const steps = Math.max(1, Math.min(4, Math.ceil(dist / 12)));
            let last: PaintHit | null = null;
            for (let i = 1; i <= steps; i++) {
              const x = from.x + ((to.x - from.x) * i) / steps, y = from.y + ((to.y - from.y) * i) / steps;
              const hit = paintPickRef.current(x, y);
              if (hit) { brush.onStroke("move", hit, { shiftKey: to.shiftKey }); last = hit; }
            }
            brushLast = { x: to.x, y: to.y };
            placeRing(to.x, to.y, last);
          });
        },
        brushEnd: () => {
          if (brushFrame) { window.cancelAnimationFrame(brushFrame); brushFrame = 0; }
          brushPending = null;
          brushLast = null;
          propsRef.current.paintTools?.brush?.onStroke("end", null, { shiftKey: false });
        },
        onTap: (event) => {
          if (painting()) {
            if (!event) return;
            propsRef.current.paintTools?.onTap(paintPickRef.current(event.clientX, event.clientY), { shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey });
            return;
          }
          const cb = propsRef.current.onPartClick;
          if (!cb || !event) return;
          cb(pickAtRef.current(event.clientX, event.clientY), { metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey });
        },
      });
      // Hover highlight + pointer cursor over pickable parts (only when click-to-pick is on).
      let hoverFrame = 0;
      let hoverPt: { x: number; y: number } | null = null;
      const setHover = (id: string | null) => {
        if (hoveredRef.current === id) return;
        hoveredRef.current = id;
        canvas.style.cursor = id ? "pointer" : "grab";
        redrawRef.current();
      };
      let paintHoverFrame = 0;
      let paintHoverPt: { x: number; y: number } | null = null;
      let paintHovering = false;
      const onPaintHover = (event: PointerEvent) => {
        if (event.pointerType === "touch") return;
        canvas.style.cursor = "crosshair";
        if (event.buttons !== 0) {
          if (paintHovering) { paintHovering = false; propsRef.current.paintTools?.onHover(null); }
          return;
        }
        paintHoverPt = { x: event.clientX, y: event.clientY };
        if (paintHoverFrame) return;
        paintHoverFrame = window.requestAnimationFrame(() => {
          paintHoverFrame = 0;
          if (!paintHoverPt || !painting()) return;
          const hit = paintPickRef.current(paintHoverPt.x, paintHoverPt.y);
          paintHovering = !!hit;
          propsRef.current.paintTools?.onHover(hit);
          placeRing(paintHoverPt.x, paintHoverPt.y, hit);
        });
      };
      const onHoverMove = (event: PointerEvent) => {
        if (painting()) { onPaintHover(event); return; }
        placeRing(0, 0, null);
        if (paintHovering) { paintHovering = false; propsRef.current.paintTools?.onHover(null); canvas.style.cursor = "grab"; }
        if (!propsRef.current.onPartClick || event.pointerType === "touch") return;
        if (event.buttons !== 0) { setHover(null); return; }
        hoverPt = { x: event.clientX, y: event.clientY };
        if (hoverFrame) return;
        hoverFrame = window.requestAnimationFrame(() => {
          hoverFrame = 0;
          if (hoverPt) setHover(pickAtRef.current(hoverPt.x, hoverPt.y));
        });
      };
      const onHoverLeave = () => {
        hoverPt = null;
        setHover(null);
        paintHoverPt = null;
        if (paintHovering) { paintHovering = false; propsRef.current.paintTools?.onHover(null); }
        placeRing(0, 0, null);
      };
      canvas.addEventListener("pointermove", onHoverMove);
      canvas.addEventListener("pointerleave", onHoverLeave);
      const observer = new ResizeObserver(() => redrawRef.current());
      observer.observe(canvas);
      const stopRestore = onGLRestored(() => redrawRef.current());
      redrawRef.current();
      return () => {
        stop();
        stopRestore();
        canvas.removeEventListener("pointermove", onHoverMove);
        canvas.removeEventListener("pointerleave", onHoverLeave);
        if (hoverFrame) window.cancelAnimationFrame(hoverFrame);
        if (paintHoverFrame) window.cancelAnimationFrame(paintHoverFrame);
        if (brushFrame) window.cancelAnimationFrame(brushFrame);
        observer.disconnect();
        if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
        frameRef.current = 0; // else a cancelled frame id blocks every later redraw (StrictMode remount)
      };
    }, []);

    return (
      <div style={{ position: "relative", flex: 1, minHeight: 0, borderRadius: 10, overflow: "hidden" }}>
        <canvas
          ref={canvasRef}
          tabIndex={0}
          role="application"
          aria-roledescription="3D viewer"
          aria-label={`3D product viewport. ${VIEWPORT_HINT}`}
          title={VIEWPORT_HINT}
          style={{ width: "100%", height: "100%", display: "block", touchAction: "none", cursor: "grab", outline: "none" }}
        />
        <div
          ref={brushRingRef}
          aria-hidden="true"
          style={{ position: "absolute", display: "none", pointerEvents: "none", borderRadius: "50%", border: "1.5px solid rgba(255,255,255,0.95)", boxShadow: "0 0 0 1px rgba(10,132,255,0.9), 0 0 3px rgba(0,0,0,0.4)", zIndex: 1 }}
        />
        {props.manipulate === "paint" && props.paintTools?.panel && (
          <div style={{ position: "absolute", top: props.paintPanelTop ?? 10, left: 10, zIndex: 2, maxHeight: `calc(100% - ${(props.paintPanelTop ?? 10) + 60}px)`, overflow: "auto" }}>
            {props.paintTools.panel}
          </div>
        )}
        <ViewControls
          open={controlsOpen}
          onToggle={() => setControlsOpen((v) => !v)}
          panMode={panMode}
          onPanMode={setPanMode}
          onJog={(kind, sx, sy) => {
            interactingRef.current = true;
            return startJog(
              (k) =>
                step((c) => {
                  if (kind === "zoom") nudgeZoom(c, Math.exp(-sx * JOG_ZOOM_PER_SEC * k));
                  else if (kind === "roll") nudgeRoll(c, sx * JOG_DEG_PER_SEC * k);
                  else if (panMode) nudgePan(c, visibleBounds(), sx * JOG_PAN_PX_PER_SEC * k, sy * JOG_PAN_PX_PER_SEC * k);
                  else nudgeOrbit(c, sx * JOG_DEG_PER_SEC * k, sy * JOG_DEG_PER_SEC * k);
                }),
              () => {
                interactingRef.current = false;
                redraw();
              }
            );
          }}
          onReset={() => frame("threeQuarter", true)}
          onPreset={(p) => frame(p, false)}
          azimuth={lightAngles.azimuth}
          elevation={lightAngles.elevation}
          onLightAngles={(az, el) => {
            camRef.current.light = anglesToLight(az, el);
            reportLight();
            redraw();
          }}
          showLight={!props.hideAuthoringHud}
          keyIntensity={props.keyIntensity}
          onKeyIntensity={(k) => props.onLightIntensities(k, props.fillIntensity, props.ambientIntensity)}
        />
        {!props.hideAuthoringHud && (
        <div
          style={{
            position: "absolute",
            left: 10,
            bottom: 10,
            display: "flex",
            gap: 8,
            alignItems: "center",
            padding: "5px 6px",
            borderRadius: 8,
            background: "color-mix(in srgb, canvas 72%, transparent)",
            boxShadow: "0 1px 4px rgba(0,0,0,0.18)",
          }}
        >
          <div style={{ display: "flex", width: props.paintTools ? 210 : 148, borderRadius: 6, overflow: "hidden", border: "1px solid color-mix(in srgb, canvastext 18%, transparent)" }}>
            {((props.paintTools ? ["model", "light", "paint"] : ["model", "light"]) as ManipulateTarget[]).map((item) => (
              <button
                key={item}
                type="button"
                title={item === "paint" ? "Paint faces for the product pictures (pictures only)" : undefined}
                onClick={() => props.onManipulate(item)}
                style={hudButton(props.manipulate === item)}
              >
                {item === "model" ? "Model" : item === "light" ? "Light" : "Paint"}
              </button>
            ))}
          </div>
          <button type="button" title={props.showGrid ? "Hide alignment grid" : "Show alignment grid"} onClick={() => props.onShowGrid(!props.showGrid)} style={iconButton(props.showGrid)}>
            <Icon icon={Grid3x3} />
          </button>
          <select
            aria-label="Viewport backdrop"
            title="Viewport backdrop (authoring only — not exported)"
            value={props.backdrop}
            onChange={(event) => props.onBackdrop(event.target.value as ViewportBackdrop)}
            style={menuStyle}
          >
            <option value="default">Default</option>
            <option value="checker">Checker</option>
            <option value="dark">Dark</option>
            <option value="midGray">Mid gray</option>
            <option value="light">Light</option>
          </select>
          <select
            aria-label="Mesh shading"
            value={props.shading}
            onChange={(event) => props.onShading(event.target.value as MeshShading)}
            style={menuStyle}
          >
            <option value="standard">Standard</option>
            <option value="depth">Depth</option>
            <option value="cel">Cel</option>
          </select>
        </div>
        )}
      </div>
    );
  }
);
