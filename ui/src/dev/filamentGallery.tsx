// Dev-only review gallery for the Filament rack art: every spool state, Light / Dark / high
// contrast, Comfortable / Compact, reduced motion, the face-on detail spool and the sidebar icon.
// Open http://localhost:1420/filament-gallery.html while "npm run dev" runs. URL switches:
// ?theme=light|dark &contrast=more &motion=reduce &density=compact &select=<id>
// &only=shelf|states|compact|icon|close (&state=low|short|out|... for close)
// Release builds do not include this page (index.html is the only build input), and the entry
// refuses to render outside the dev server as a second guard.
import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import "../theme.css";
import { SAMPLE_FILAMENT_TILES, type FilamentTileModel } from "../filamentTile";
import { FilamentRack, type FilamentShelfGroup } from "../filament/FilamentRack";
import { Spool } from "../filament/Spool";
import { labelAmountText } from "../filament/spoolArt";
import { FilamentSpool, Icon } from "../icons";

type SampleKey = keyof typeof SAMPLE_FILAMENT_TILES;

/** A sample tile recolored and renamed, for a believable rack. Made-up data, drawing only. */
function v(key: SampleKey, id: string, name: string, hex: string, line: string, extra: Partial<FilamentTileModel> = {}): FilamentTileModel {
  const s = SAMPLE_FILAMENT_TILES[key];
  const t: FilamentTileModel = { ...s, ...extra, filamentId: "gallery-" + id, name, hex, material: line, labelBrandLine: "Example Brand · " + line, translucent: hex.length === 9 && !/ff$/i.test(hex) };
  if (extra.front) t.front = { ...s.front, ...extra.front };
  t.accessibleName = s.accessibleName.replace(s.name, name).replace("Example Brand " + s.material, "Example Brand " + line);
  return t;
}

const OPEN = (f: number, g: number) => ({ front: { spoolId: "s", kind: "open" as const, fillFraction: f, remainingGrams: g, sizeGrams: 1000 }, onHandGrams: g, sealedSpares: 0, loaded: false });

const SHELF: FilamentShelfGroup[] = [
  {
    id: "pla", title: "PLA", tiles: [
      v("ok", "white", "Bone White", "#F3F0E8", "PLA Basic", { ...OPEN(0.92, 920), sealedSpares: 2, loaded: true }),
      v("ok", "cream", "Cream", "#EFE0B8", "PLA Basic", OPEN(0.7, 700)),
      v("ok", "orange", "Sunset Orange", "#E8663A", "PLA Matte"),
      v("ok", "pink", "Blush Pink", "#EF8FB0", "PLA Matte", OPEN(0.44, 440)),
      v("short", "berry", "Berry Red", "#B4325A", "PLA Matte"),
      v("ok", "purple", "Grape Purple", "#7A4FBF", "PLA Basic", OPEN(0.61, 610)),
      v("low", "lemon", "Lemon Yellow", "#F2C744", "PLA Basic"),
      v("ok", "grey", "Cool Grey", "#9A9EA5", "PLA Basic", { ...OPEN(0.83, 830), sealedSpares: 1 }),
      v("ok", "black", "Ink Black", "#1B1C1F", "PLA Basic", OPEN(0.78, 780)),
      v("ok", "red", "Signal Red", "#D7332F", "PLA Basic", OPEN(0.34, 340)),
      v("sealedOnly", "cobalt", "Cobalt Blue", "#2F5BD3", "PLA Basic"),
      v("unverified", "forest", "Forest Green", "#2E7D4F", "PLA Matte"),
      v("ok", "silver", "Silver", "#C9CCD2", "PLA Silk", OPEN(0.9, 900)),
      v("translucent", "clear", "Clear", "#DCE9F080", "PLA Translucent"),
      v("out", "ivory", "Ivory", "#EDE6D6", "PLA Silk"),
      v("untracked", "slate", "Slate Gray", "#5B6470", "PLA Basic"),
    ],
  },
  {
    id: "petg", title: "PETG", tiles: [
      v("translucent", "teal", "Translucent Teal", "#19A3A888", "PETG HF", OPEN(0.64, 640)),
      v("ok", "olive", "Olive", "#6F7A3A", "PETG Basic", { ...OPEN(0.55, 550), sealedSpares: 1 }),
      v("unknownSize", "charcoal", "Matte Charcoal With A Long Name", "#3A3C40", "PETG Basic"),
      v("ok", "sky", "Sky Blue", "#57A8E6", "PETG HF", OPEN(0.97, 970)),
      v("ok", "mint", "Mint", "#8FD6B0", "PETG HF", OPEN(0.2, 200)),
      v("ok", "amber", "Amber", "#E9A23B", "PETG Basic", OPEN(0.48, 480)),
    ],
  },
  {
    id: "tpu", title: "TPU", tiles: [
      v("ok", "glacier", "Glacier Blue", "#9CC9E8", "TPU 95A", OPEN(0.85, 850)),
      v("low", "lime", "Lime", "#9BD43A", "TPU 95A", OPEN(0.06, 60)),
      v("ok", "tpuwhite", "White", "#F5F5F2", "TPU 95A", OPEN(0.5, 500)),
    ],
  },
];

/** An open spool wound down to the hub (fraction 0): flanges and core only. */
const EMPTY_HUB: FilamentTileModel = v("ok", "emptyhub", "Emptied Spool", "#E8663A", "PLA Matte", { ...OPEN(0, 0), unverified: false });

const STATES: [SampleKey, string][] = [
  ["ok", "OK"], ["low", "Low"], ["short", "Short"], ["out", "Out"], ["sealedOnly", "Sealed"],
  ["unverified", "Unverified"], ["unknownSize", "Unknown size"], ["translucent", "Translucent"], ["untracked", "Not tracked"],
];
STATES.splice(4, 0, ["ok", "Hub only"]);

const params = new URLSearchParams(window.location.search);

function setParam(k: string, val: string | null) {
  const p = new URLSearchParams(window.location.search);
  if (val === null) p.delete(k);
  else p.set(k, val);
  window.location.search = p.toString();
}

function applyHtml() {
  const root = document.documentElement;
  const theme = params.get("theme") === "light" ? "light" : "dark";
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  if (params.get("contrast") === "more") root.dataset.contrast = "more";
  if (params.get("motion") === "reduce") root.dataset.motion = "reduce";
}

const Switch: React.FC<{ k: string; options: [string | null, string][] }> = ({ k, options }) => (
  <div className="fp-mode-toggle" style={{ display: "inline-flex", gap: 2, padding: 2, borderRadius: 8 }}>
    {options.map(([val, label]) => (
      <button key={label} className={"fp-mode-btn" + ((params.get(k) ?? null) === val ? " active" : "")} onClick={() => setParam(k, val)} style={{ padding: "4px 10px", border: 0, borderRadius: 6, background: "none", color: "inherit", cursor: "pointer", fontSize: 12 }}>
        {label}
      </button>
    ))}
  </div>
);

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 style={{ fontSize: 13, fontWeight: 650, letterSpacing: "0.02em", color: "var(--text-secondary)", margin: "28px 0 4px" }}>{children}</h2>
);

/** The face-on spool and the numbers behind the selected tile: what the inspector will show. */
const Detail: React.FC<{ tile: FilamentTileModel }> = ({ tile }) => (
  <aside className="fp-fil" data-shot="detail" style={{ width: 220, flex: "none", padding: "18px 14px", borderRadius: 12, border: "1px solid var(--border-subtle)", background: "var(--bg-card)", alignSelf: "flex-start", position: "sticky", top: 12 }}>
    <div style={{ display: "flex", justifyContent: "center", padding: "8px 0 14px" }}><Spool tile={tile} size={150} /></div>
    <div style={{ fontSize: 15, fontWeight: 650 }}>{tile.name}</div>
    <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>{tile.labelBrandLine}</div>
    <div style={{ fontSize: 13, marginTop: 10, fontVariantNumeric: "tabular-nums" }}>{labelAmountText(tile)}{tile.statusText ? " · " + tile.statusText : ""}</div>
    <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>{tile.trustText}</div>
    {tile.productsText && <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>{tile.productsText}</div>}
  </aside>
);

const Gallery: React.FC = () => {
  const only = params.get("only");
  const density = params.get("density") === "compact" ? "compact" : "comfortable";
  const all = SHELF.flatMap((g) => g.tiles);
  const [selected, setSelected] = useState<string | null>(params.get("select") ?? "gallery-orange");
  const sel = all.find((t) => t.filamentId === selected) ?? all[0];
  const show = (s: string) => !only || only === s;
  const closeKey = (params.get("state") ?? "low") as SampleKey;
  const closeTile = params.get("state") === "empty" ? EMPTY_HUB : SAMPLE_FILAMENT_TILES[closeKey] ?? SAMPLE_FILAMENT_TILES.low;
  return (
    <div style={{ height: "100%", overflow: "auto" }}>
      <div style={{ maxWidth: 1360, margin: "0 auto", padding: only ? "20px 28px 28px" : "20px 28px 60px" }}>
        {!only && (
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, margin: "0 12px 0 0", display: "flex", alignItems: "center", gap: 8 }}>
              <Icon icon={FilamentSpool} size={20} /> Filament rack · review gallery
            </h1>
            <Switch k="theme" options={[[null, "Dark"], ["light", "Light"]]} />
            <Switch k="contrast" options={[[null, "Standard"], ["more", "High contrast"]]} />
            <Switch k="density" options={[[null, "Comfortable"], ["compact", "Compact"]]} />
            <Switch k="motion" options={[[null, "Motion"], ["reduce", "Reduced motion"]]} />
          </header>
        )}
        {show("shelf") && (
          <section data-shot="shelf" style={{ display: "flex", gap: 18, alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {!only && <Heading>Rack · {density === "compact" ? "Compact" : "Comfortable"}</Heading>}
              <FilamentRack groups={SHELF} density={density} selectedId={selected} onSelect={(t) => setSelected(t.filamentId)} onEscape={() => setSelected(null)} />
            </div>
            <Detail tile={sel} />
          </section>
        )}
        {show("states") && (
          <section data-shot="states">
            {!only && <Heading>Every state (FilamentTileModel samples, left to right)</Heading>}
            <FilamentRack groups={[{ id: "states", title: STATES.map(([, l]) => l).join(" · "), tiles: STATES.map(([k, l]) => (l === "Hub only" ? EMPTY_HUB : SAMPLE_FILAMENT_TILES[k])).map((t, i) => ({ ...t, filamentId: t.filamentId + "-" + i })) }]} density={density} />
          </section>
        )}
        {only === "close" && (
          <section data-shot="close" style={{ maxWidth: 360 }}>
            <FilamentRack groups={[{ id: "close", title: "PLA", tiles: [v("ok", "n1", "Cream", "#EFE0B8", "PLA Basic", OPEN(0.7, 700)), { ...closeTile, filamentId: "close-1" }, v("ok", "n2", "Cool Grey", "#9A9EA5", "PLA Basic", OPEN(0.83, 830))] }]} density={density} />
          </section>
        )}
        {show("compact") && density !== "compact" && (
          <section data-shot="compact">
            {!only && <Heading>Compact (packed tight)</Heading>}
            <FilamentRack groups={SHELF} density="compact" />
          </section>
        )}
        {show("icon") && (
          <section data-shot="icon">
            {!only && <Heading>Sidebar icon</Heading>}
            <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "8px 0" }}>
              {[16, 18, 20, 24, 32].map((s) => <Icon key={s} icon={FilamentSpool} size={s} />)}
              <div className="fp-sidebar-item active" style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 8, fontSize: 13 }}>
                <Icon icon={FilamentSpool} size={18} /> Filament
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

const rootEl = document.getElementById("root") as HTMLElement;
if (import.meta.env.DEV) {
  applyHtml();
  ReactDOM.createRoot(rootEl).render(<React.StrictMode><Gallery /></React.StrictMode>);
} else {
  rootEl.textContent = "This review page is only available in development.";
}
