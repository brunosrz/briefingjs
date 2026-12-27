// date-fns: formatted date + format pattern/locale.
// Labs: all stacks. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { DateFnsState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, utilLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const dateFnsHandler: LibHandler<DateFnsState> = {
  kind: "date-fns",
  priority: 258,
  detect: (node) => detectedAs(node, "date-fns"),
  extract: (node) => ({ kind: "date-fns", ...utilLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "date-fns", [state.detail], state.text),
};
