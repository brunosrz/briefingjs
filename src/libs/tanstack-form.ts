// TanStack Form: field values + validation errors.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TanstackFormState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, formLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tanstackFormHandler: LibHandler<TanstackFormState> = {
  kind: "tanstack-form",
  priority: 234,
  detect: (node) => detectedAs(node, "tanstack-form"),
  extract: (node) => ({ kind: "tanstack-form", ...formLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "tanstack-form",
      [...state.fields, ...state.errors.map((e) => `error: ${e}`)],
      state.text,
    ),
};
