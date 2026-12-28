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
    ) || attr(node, "data-briefingjs-reconhecido") === "radix",
  extract: (node) => ({
    kind: "radix",
    role: attr(node, "role") ?? node.tag,
    label: titleOf(node),
    state: attr(node, "data-state"),
    text: collectText(node),
  }),
  // DOM semântico capturado é a verdade visual: preservar os filhos
  // (menu, itens, links) e só anotar o frame. Sem filho capturado,
  // o texto capturado é o desenho (rótulo do trigger): meta
  // sintética (role · label · state) duplicava o rótulo e vazava
  // da caixa pequena do controle — os gates fig.scrollClip e
  // fig.textGrowthBounds reprovam, com razão. Meta só quando não
  // há texto capturado pra desenhar; role/state seguem nos
  // atributos do frame e no estado tipado do extract.
  emit: (node, state) =>
    libFrame(
      node,
      "radix",
      [],
      node.children.length > 0
        ? node.children
        : state.text
          ? [
              textNode("p", "lib-radix-text", state.text, {
                "font-size": node.styles["font-size"] ?? "12px",
              }),
            ]
          : [
              textNode(
                "p",
                "lib-radix-meta",
                [state.role, state.label, state.state]
                  .filter((part): part is string => part !== null)
                  .join(" · "),
                { "font-size": "12px" },
              ),
            ],
    ),
};
