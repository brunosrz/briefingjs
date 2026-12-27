// @tailwindcss/typography (TanStack): prose scale tokens.
// Labs: tanstack. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { TailwindTypographyState } from "../vtypes/libs.js";
import {
  categoryFrame,
  detectedAs,
  hasClassPrefix,
  styleLibState,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const tailwindTypographyHandler: LibHandler<TailwindTypographyState> = {
  kind: "tailwind-typography",
  priority: 214,
  detect: (node) =>
    detectedAs(node, "tailwind-typography") || hasClassPrefix(node, ["prose"]),
  extract: (node) => ({ kind: "tailwind-typography", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "tailwind-typography", state.utilities, state.text),
};
