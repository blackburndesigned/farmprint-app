// Dev-only review gallery for the Filament shelf art: every spool state, Light / Dark / high
// contrast, Comfortable / Compact, reduced motion, and the sidebar icon. Open
// http://localhost:1420/filament-gallery.html while "npm run dev" runs. URL switches:
// ?theme=light|dark &contrast=more &motion=reduce &density=compact &only=shelf|states|compact|icon
// Release builds do not include this page (index.html is the only build input), and the entry
// refuses to render outside the dev server as a second guard.
import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import "../theme.css";
import { SAMPLE_FILAMENT_TILES, type FilamentTileModel } from "../filamentTile";
import { FilamentShelf, type FilamentShelfGroup } from "../filament/FilamentShelf";
import { FilamentSpool, Icon } from "../icons";

type SampleKey = keyof typeof SAMPLE_FILAMENT_TILES;

/** A sample tile recolored and renamed, for a believable shelf. Made-up data, drawing only. */
function v(key: SampleKey, id: string, name: string, hex: string, line: string, extra: Partial<FilamentTileModel> = {}): FilamentTileModel {
  const s = SAMPLE_FILAMENT_TILES[key];
  const brandLine = "Example Brand · " + line;
  const t: FilamentTileModel = { ...s, ...extra, filamentId: "gallery-" + id, name, hex, material: line, labelBrandLine: brandLine, translucent: hex.length === 9 && !/ff$/i.test(hex) };
  if (extra.front) t.front = { ...s.front, ...extra.front };
  t.accessibleName = s.accessibleName.replace(s.name, name).replace("Example Brand " + s.material, "Example Brand " + line);
  return t;
}

const OPEN = (f: number, g: number) => ({ front: { spoolId: "s", kind: "open" as const, fillFraction: f, remainingGrams: g, sizeGrams: 1000 }, onHandGrams: g });

const SHELF: FilamentShelfGroup[] = [
  {
    id: "pla", title: "PLA", tiles: [
      v("ok", "orange", "Sunset Orange", "#E8663A", "PLA Matte"),
      v("ok", "black", "Ink Black", "#1B1C1F", "PLA Basic", { ...OPEN(0.78, 780), sealedSpares: 0, loaded: false }),
      v("ok", "white", "Bone White", "#F3F0E8", "PLA Basic", { ...OPEN(0.92, 920), sealedSpares: 3, loaded: true }),
      v("low", "lemon", "Lemon Yellow", "#F2C744", "PLA Basic"),
      v("sealedOnly", "cobalt", "Cobalt Blue", "#2F5BD3", "PLA Basic"),
      v("short", "berry", "Berry Red", "#B4325A", "PLA Matte"),
      v("unverified", "forest", "Forest Green", "#2E7D4F", "PLA Matte"),
      v("translucent", "clear", "Clear", "#DCE9F080", "PLA Translucent"),
      v("out", "ivory", "Ivory", "#EDE6D6", "PLA Silk"),
      v("untracked", "slate", "Slate Gray", "#5B6470", "PLA Basic"),
    ],
  },
  {
    id: "petg", title: "PETG", tiles: [
      v("translucent", "teal", "Translucent Teal", "#19A3A888", "PETG HF", { ...OPEN(0.64, 640) }),
      v("ok", "red", "Signal Red", "#D7332F", "PETG HF", { ...OPEN(0.34, 340), sealedSpares: 0, loaded: false }),
      v("unknownSize", "charcoal", "Matte Charcoal With A Long Name", "#3A3C40", "PETG Basic"),
      v("ok", "olive", "Olive", "#6F7A3A", "PETG Basic", { ...OPEN(0.55, 550), sealedSpares: 1, loaded: false }),
    ],
  },
  {
    id: "tpu", title: "TPU", tiles: [
      v("ok", "glacier", "Glacier Blue", "#9CC9E8", "TPU 95A", { ...OPEN(0.85, 850), sealedSpares: 0, loaded: false }),
      v("low", "lime", "Lime", "#9BD43A", "TPU 95A", { ...OPEN(0.06, 60) }),
    ],
  },
];

const STATE_LABELS: [SampleKey, string][] = [
  ["ok", "OK · loaded · 1 spare"],
  ["low", "Low"],
  ["short", "Short"],
  ["out", "Out"],
  ["sealedOnly", "Sealed only · 2 spares"],
  ["unverified", "Unverified"],
  ["unknownSize", "Unknown size"],
  ["translucent", "Translucent"],
  ["untracked", "Not tracked"],
];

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

const Gallery: React.FC = () => {
  const only = params.get("only");
  const density = params.get("density") === "compact" ? "compact" : "comfortable";
  const [selected, setSelected] = useState<string | null>(params.get("select") ?? null);
  const show = (s: string) => !only || only === s;
  return (
    <div style={{ height: "100%", overflow: "auto" }}>
      <div style={{ maxWidth: 1240, margin: "0 auto", padding: only ? "20px 28px 28px" : "20px 28px 60px" }}>
        {!only && (
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <h1 style={{ fontSize: 20, fontWeight: 700, margin: "0 12px 0 0", display: "flex", alignItems: "center", gap: 8 }}>
              <Icon icon={FilamentSpool} size={20} /> Filament shelf · review gallery
            </h1>
            <Switch k="theme" options={[[null, "Dark"], ["light", "Light"]]} />
            <Switch k="contrast" options={[[null, "Standard"], ["more", "High contrast"]]} />
            <Switch k="density" options={[[null, "Comfortable"], ["compact", "Compact"]]} />
            <Switch k="motion" options={[[null, "Motion"], ["reduce", "Reduced motion"]]} />
          </header>
        )}
        {show("shelf") && (
          <section data-shot="shelf">
            {!only && <Heading>Shelf · {density === "compact" ? "Compact" : "Comfortable"}</Heading>}
            <FilamentShelf groups={SHELF} density={density} selectedId={selected} onSelect={(t) => setSelected(t.filamentId)} onEscape={() => setSelected(null)} />
          </section>
        )}
        {show("states") && (
          <section data-shot="states">
            {!only && <Heading>Every state (FilamentTileModel samples)</Heading>}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "4px 18px" }}>
              {STATE_LABELS.map(([key, label]) => (
                <div key={key} data-shot={"state-" + key}>
                  <FilamentShelf groups={[{ id: key, title: label, tiles: [SAMPLE_FILAMENT_TILES[key]] }]} density={density} label={label} />
                </div>
              ))}
            </div>
          </section>
        )}
        {show("compact") && density !== "compact" && (
          <section data-shot="compact">
            {!only && <Heading>Compact</Heading>}
            <FilamentShelf groups={SHELF} density="compact" />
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
