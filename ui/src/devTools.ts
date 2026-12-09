// Dev-only tools. Public release builds (`vite build`, `vite build --mode release`, `tauri build`)
// have import.meta.env.DEV === false, so they never show these tools, even when a saved
// setting such as test_bench_enabled is true. Dev builds (`vite` / `tauri dev`) show them.

/**
 * True only in a dev build. Vite replaces import.meta.env.DEV with the literal true or
 * false before bundling, so in release builds this is the constant false and the gated
 * UI is dropped from the bundle. Use this constant directly in JSX conditions.
 */
export const DEV_BUILD: boolean = import.meta.env?.DEV === true;

/** Same rule as DEV_BUILD, with the build flag passed in (for tests). */
export function isDevBuild(dev: boolean | undefined): boolean {
  return dev === true;
}
