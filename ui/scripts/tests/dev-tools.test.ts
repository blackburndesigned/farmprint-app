// Dev-only tools: Test bench is shown only in dev builds, never in release builds.
import { DEV_BUILD, isDevBuild } from "../../src/devTools";
import { check, done } from "./check";
import { readFileSync } from "node:fs";
import { join } from "node:path";

check(isDevBuild(true) === true, "dev build: dev tools on");
check(isDevBuild(false) === false, "release build (DEV false): dev tools off");
check(isDevBuild(undefined) === false, "unknown build flag: dev tools off");
// The test runner bundles with esbuild, which leaves import.meta.env undefined.
check(DEV_BUILD === false, "no Vite flag at all: DEV_BUILD is off");
check(DEV_BUILD === isDevBuild(undefined), "DEV_BUILD follows the same rule as isDevBuild");

// Both Test bench spots are gated on the constant.
const src = (p: string) => readFileSync(join(process.cwd(), "src", p), "utf8");
const helper = src("devTools.ts");
check(/export const DEV_BUILD: boolean = import\.meta\.env\?\.DEV === true;/.test(helper), "DEV_BUILD reads Vite's import.meta.env.DEV directly");
check(/const testBenchEnabled = DEV_BUILD && /.test(src("views/NewOrderSheet.tsx")), "New Order burst section is gated on DEV_BUILD");
check(/\{DEV_BUILD && \(\s*<Section title="Test bench"/.test(src("components/settings/StoreTab.tsx")), "Settings Test bench toggle is gated on DEV_BUILD");

done();
