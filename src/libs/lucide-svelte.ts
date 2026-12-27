// Lucide Svelte (SvelteKit): same icon names, Svelte rendering.
// Labs: svelte. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { LucideSvelteState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  iconLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const lucideSvelteHandler: LibHandler<LucideSvelteState> = {
  kind: "lucide-svelte",
  priority: 144,
  detect: (node) =>
    detectedAs(node, "lucide-svelte") || hasClassPrefix(node, ["lucide"]),
  extract: (node) => ({
    kind: "lucide-svelte",
    ...iconLibState(node, "lucide-svelte"),
  }),
  emit: (node, state) =>
    categoryFrame(node, "lucide-svelte", [state.icon, state.label], ""),
};
