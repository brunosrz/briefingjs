// React Hook Form (vinext): field values + errors.
// Labs: vinext. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReactHookFormState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, formLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reactHookFormHandler: LibHandler<ReactHookFormState> = {
  kind: "react-hook-form",
  priority: 240,
  detect: (node) => detectedAs(node, "react-hook-form"),
  extract: (node) => ({ kind: "react-hook-form", ...formLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "react-hook-form",
      [...state.fields, ...state.errors.map((e) => `error: ${e}`)],
      state.text,
    ),
};
