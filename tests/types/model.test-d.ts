// Testes de tipo do modelo componentes-primeiro. Cada @ts-expect-error
// e um teste negativo de tipagem: se a linha passar a compilar, o tsc
// reprova a diretiva nao usada e o teste fica vermelho.
import type {
  ComponentId,
  GenerationPlan,
  Interaction,
  PageBreakpoint,
  VariableId,
  VariantName,
} from "../../src/vtypes/components-first.js";

declare const componentId: ComponentId;
declare const variableId: VariableId;
declare const variantName: VariantName;

// IDs branded nao sao intercambiaveis.
// @ts-expect-error ComponentId nao e VariableId
const wrongId: VariableId = componentId;
// @ts-expect-error string crua nao e ComponentId
const rawId: ComponentId = "Playground";
// @ts-expect-error VariantName nao e ComponentId
const wrongVariant: ComponentId = variantName;

// Breakpoint e uniao fechada: so mobile, tablet, pc.
const okBreakpoint: PageBreakpoint = "mobile";
// @ts-expect-error tema nao e breakpoint de pagina
const themePage: PageBreakpoint = "dark";
// @ts-expect-error idioma nao e breakpoint de pagina
const localePage: PageBreakpoint = "pt-BR";

// Interacao e uniao discriminada exaustiva.
declare const interaction: Interaction;
function describeInteraction(value: Interaction): string {
  switch (value.type) {
    case "change-variant":
      return value.animation;
    case "set-variable-mode":
      return value.collection;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

// Plano exige ordem e pagina unica com frames tipados.
declare const plan: GenerationPlan;
const pages: readonly PageBreakpoint[] = plan.page.frames.map(
  (frame) => frame.breakpoint,
);

export {
  describeInteraction,
  interaction,
  localePage,
  okBreakpoint,
  pages,
  rawId,
  themePage,
  variableId,
  wrongId,
  wrongVariant,
};

// Fronteira do streaming JSON: JsonStreamValue, nunca unknown.
import {
  asJsonStreamValue,
  type JsonStreamValue,
} from "../../src/vtypes/json.js";

declare const unknownValue: unknown;
// @ts-expect-error unknown nao cruza a fronteira de streaming
const streamUnknown: JsonStreamValue = unknownValue;

export { streamUnknown };

// @ts-expect-error campo bigint nao e valor de streaming
asJsonStreamValue({ total: 10n });
// @ts-expect-error campo funcao (fora toJSON) nao e valor de streaming
asJsonStreamValue({ run: () => 1 });
const streamOk: JsonStreamValue = asJsonStreamValue({
  nome: "bundle",
  telas: [{ route: "/", tags: ["a", undefined] }],
  quando: { toJSON: (key: string) => key },
});

export { streamOk };
