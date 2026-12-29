// Tailwind handling (labs/tanstack + vue-nuxt real deps, v4;
// angular planned v3): utility classes are design tokens; the
// handler extracts utilities/variants typed so emission can map
// them to Figma variables instead of treating them as noise.

import type { TailwindState } from "../vtypes/libs.js";
import { attr, collectText, libFrame, textNode } from "./common.js";
import type { LibHandler } from "./monaco.js";

const UTILITY =
  /^(?:[a-z-]+:)*?-?(?:bg|text|font|p|m|w|h|flex|grid|gap|rounded|border|shadow|opacity|items|justify|content|self|order|col|row|space|divide|ring|outline|leading|tracking|uppercase|lowercase|capitalize|truncate|overflow|absolute|relative|fixed|sticky|block|inline|hidden|visible|z|top|left|right|bottom|inset|translate|scale|rotate|transition|duration|ease|cursor|select|pointer-events|sr-only|not-sr-only)(?:-|$)/;

export const tailwindHandler: LibHandler<TailwindState> = {
  kind: "tailwind",
  priority: 400,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "tailwind" ||
    node.classes.filter((name) => UTILITY.test(name)).length >= 3,
  extract: (node) => {
    const utilities = node.classes.filter((name) => UTILITY.test(name));
    const variants = [
      ...new Set(
        utilities
          .filter((name) => name.includes(":"))
          .map((name) => name.split(":")[0] ?? "")
          .filter(Boolean),
      ),
    ];
    return {
      kind: "tailwind",
      utilities,
      variants,
      text: collectText(node),
    };
  },
  emit: (node, state) =>
    libFrame(
      node,
      "tailwind",
      [],
      [
        textNode("p", "lib-tailwind-utilities", state.utilities.join(" "), {
          "font-size": "11px",
        }),
        textNode("p", "lib-tailwind-text", state.text, { "font-size": "12px" }),
      ],
    ),
};
