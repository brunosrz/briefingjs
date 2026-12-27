// Zod (every stack): schema fields + validation issues.
// Labs: all stacks. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ZodState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, formLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const zodHandler: LibHandler<ZodState> = {
  kind: "zod",
  priority: 244,
  detect: (node) => detectedAs(node, "zod"),
  extract: (node) => ({ kind: "zod", ...formLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "zod",
      [...state.fields, ...state.errors.map((e) => `error: ${e}`)],
      state.text,
    ),
};
