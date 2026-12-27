// Radix handling (labs/tanstack real deps, labs/vinext planned):
// semantic DOM, but role + data-state (open/closed/active) is
// lib state worth keeping typed instead of approximated.

import type { RadixState } from "../vtypes/libs.js";
import { attr, collectText, libFrame, textNode, titleOf } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const radixHandler: LibHandler<RadixState> = {
  kind: "radix",
  priority: 86,
  detect: (node) =>
    Object.keys(node.attributes ?? {}).some((name) =>
      name.startsWith("data-radix-"),
    ) || attr(node, "data-briefing-reconhecido") === "radix",
  extract: (node) => ({
    kind: "radix",
    role: attr(node, "role") ?? node.tag,
    label: titleOf(node),
    state: attr(node, "data-state"),
    text: collectText(node),
  }),
  // DOM semântico capturado é a verdade visual: preservar os filhos
  // (menu, itens, links) e só anotar o frame; texto-resumo só quando
  // não há filho capturado.
  emit: (node, state) =>
    libFrame(
      node,
      "radix",
      [],
      node.children.length > 0
        ? node.children
        : [
            textNode(
              "p",
              "lib-radix-meta",
              [state.role, state.label, state.state]
                .filter((part): part is string => part !== null)
                .join(" · "),
              { "font-size": "12px" },
            ),
            textNode("p", "lib-radix-text", state.text, {
              "font-size": "12px",
            }),
          ],
    ),
};
