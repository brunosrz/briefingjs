// Formik (Remix): values/touched/errors.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { FormikState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, formLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const formikHandler: LibHandler<FormikState> = {
  kind: "formik",
  priority: 242,
  detect: (node) => detectedAs(node, "formik"),
  extract: (node) => ({ kind: "formik", ...formLibState(node) }),
  emit: (node, state) =>
    categoryFrame(
      node,
      "formik",
      [...state.fields, ...state.errors.map((e) => `error: ${e}`)],
      state.text,
    ),
};
