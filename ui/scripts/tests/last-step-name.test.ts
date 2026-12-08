// The last step is called "Closed" unless the shop renamed it; a rename is kept.
import { BUILTIN_PROCESS_STEPS, setShopSettings, stepLabel } from "../../src/settingsStore";
import { check, done } from "./check";

check(BUILTIN_PROCESS_STEPS.find((s) => s.id === "Ready")?.name === "Closed", "the built-in last step is named Closed");
setShopSettings({});
check(stepLabel("Ready") === "Closed", "no saved steps: Closed");

const step = (name: string) => [
  { id: "Queued", name: "In Queue", color_hex: "#475569" },
  { id: "Ready", name, color_hex: "#16a34a" },
];
setShopSettings({ process_steps: step("Wrapped Up") });
check(stepLabel("Ready") === "Wrapped Up", "a renamed last step keeps its name");
setShopSettings({ process_steps: step("Closed / Ready") });
check(stepLabel("Ready") === "Closed", "the old default name follows the new default");
setShopSettings({ process_steps: step("  ") });
check(stepLabel("Ready") === "Closed", "a blank name falls back to Closed");
setShopSettings({ process_steps: [{ id: "Queued", name: "Closed / Ready", color_hex: "#475569" }] });
check(stepLabel("Queued") === "Closed / Ready", "only the last step's old default is mapped");

done();
