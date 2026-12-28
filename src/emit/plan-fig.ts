// Emissao .fig do plano componentes-primeiro (issue #4): variaveis
// com modes, component set com variantes, reactions (Smart Animate
// e set-variable-mode), binding de texto e so 3 paginas por rota.
//
// Raiz do bloqueio anterior: o schema kiwi hardcoded era subconjunto
// sem variant/reaction/binding e o readFig descartava o schema
// embutido, entao nao havia caminho de descoberta. Os ids agora vem
// do schema real extraido e publicado (grida fig.kiwi, Apache-2.0),
// validados contra ids ja provados neste repo; ver FIG_SCHEMA em
// fig-bundle.ts e docs/FIG.md. Prova local e round-trip pelo
// readFig; fidelidade no Figma real segue prova separada.

import { parseColor } from "../core/colors.js";
import {
  planGeneration,
  siteInputFromBundle,
  validateGenerationPlan,
} from "../core/components-first.js";
import type { CaptureBundle } from "../core/model.js";
import type {
  BundleFigResult,
  GenerationPlan,
  Interaction,
  PlanComponent,
  VariableCollection,
} from "../vtypes/components-first.js";
import type {
  FigGuidParts,
  FigNodeChange,
  FigTransform,
} from "../vtypes/fig.js";
import { FIG_SCHEMA } from "./fig-bundle.js";
import { writeFig } from "./fig-file.js";

type Guid = FigGuidParts;

const PAGE_WIDTHS: { [breakpoint: string]: number } = {
  mobile: 390,
  tablet: 834,
  pc: 1440,
};

function guid(sessionID: number, localID: number): Guid {
  return { sessionID, localID };
}

function position(index: number): string {
  const chars = [33, 33, 33, 33];
  let remaining = index;
  for (let slot = 3; slot >= 0; slot--) {
    chars[slot] = 33 + (remaining % 94);
    remaining = Math.floor(remaining / 94);
  }
  return String.fromCharCode(...chars);
}

function translation(x: number, y: number): FigTransform {
  return { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y };
}

function parseHexColor(
  value: string,
): { r: number; g: number; b: number; a: number } | null {
  const match = value.trim().match(/^#([0-9a-f]{3,8})$/i);
  if (!match) return null;
  let digits = match[1] ?? "";
  if (digits.length === 3 || digits.length === 4)
    digits = [...digits].map((digit) => digit + digit).join("");
  if (digits.length === 6) digits += "ff";
  if (digits.length !== 8) return null;
  const packed = Number.parseInt(digits, 16);
  return {
    r: ((packed >>> 24) & 255) / 255,
    g: ((packed >>> 16) & 255) / 255,
    b: ((packed >>> 8) & 255) / 255,
    a: (packed & 255) / 255,
  };
}

/** Easing do codigo -> EasingType do formato, sem inventar timing. */
function easingTypeOf(easing: string | undefined): string {
  if (!easing) return "INOUT_CUBIC";
  const normalized = easing.toLowerCase();
  if (normalized.includes("spring")) return "SPRING";
  if (normalized === "linear") return "LINEAR";
  if (normalized.startsWith("cubic-bezier")) return "CUSTOM_CUBIC";
  if (normalized.includes("ease-in-out")) return "INOUT_CUBIC";
  if (normalized.includes("ease-out")) return "OUT_CUBIC";
  if (normalized.includes("ease-in")) return "IN_CUBIC";
  return "INOUT_CUBIC";
}

function easingFunctionOf(easing: string | undefined): number[] | undefined {
  const match = easing?.match(
    /cubic-bezier\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*\)/,
  );
  if (!match) return undefined;
  return [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
  ];
}

interface CollectionRefs {
  setGuid: Guid;
  modeGuids: Map<string, Guid>;
  variableGuids: Map<string, Guid>;
}

interface ComponentRefs {
  /** Guid do simbolo da variante padrao (primeira). */
  defaultSymbol: Guid;
  variantSymbols: Map<string, Guid>;
  propDefId?: Guid;
  propertyName?: string;
  defaultVariant: string;
}

class PlanEmitter {
  private nodes: FigNodeChange[] = [];
  private nextLocal = 1;
  private nextModeLocal = 1;
  private collections = new Map<string, CollectionRefs>();
  private components = new Map<string, ComponentRefs>();

  private alloc(): Guid {
    return guid(1, this.nextLocal++);
  }

  private push(node: FigNodeChange): Guid {
    this.nodes.push(node);
    return node.guid as Guid;
  }

  private base(
    name: string,
    type: string,
    parent: Guid,
    index: number,
  ): FigNodeChange {
    return {
      guid: this.alloc(),
      phase: "CREATED",
      parentIndex: { guid: parent, position: position(index) },
      type,
      name,
      visible: true,
      opacity: 1,
      transform: translation(0, 0),
    };
  }

  emit(plan: GenerationPlan): FigNodeChange[] {
    const documentGuid = guid(0, 0);
    this.nodes.push({
      guid: documentGuid,
      phase: "CREATED",
      type: "DOCUMENT",
      name: "Document",
      visible: true,
      opacity: 1,
      transform: translation(0, 0),
      documentColorProfile: "SRGB",
    });

    // Variaveis primeiro, na pagina interna, antes de quem usa.
    const internal = this.push({
      ...this.base("Internal Only Canvas", "CANVAS", documentGuid, 0),
      visible: false,
      internalOnly: true,
      backgroundEnabled: true,
      backgroundOpacity: 1,
      backgroundColor: { r: 0.898, g: 0.898, b: 0.898, a: 1 },
    });
    plan.variables.forEach((collection, index) => {
      this.emitCollection(collection, internal, index);
    });

    // Componentes e variantes depois, em pagina propria.
    const componentsCanvas = this.push({
      ...this.base("components", "CANVAS", documentGuid, 1),
      backgroundEnabled: true,
      backgroundOpacity: 1,
      backgroundColor: { r: 0.898, g: 0.898, b: 0.898, a: 1 },
    });
    plan.components.forEach((component, index) => {
      this.emitComponent(component, componentsCanvas, index);
    });

    // Paginas por ultimo, so 3, com instancias e interactions.
    plan.pages.forEach((page, pageIndex) => {
      const canvas = this.push({
        ...this.base(page.breakpoint, "CANVAS", documentGuid, pageIndex + 2),
        backgroundEnabled: true,
        backgroundOpacity: 1,
        backgroundColor: { r: 0.898, g: 0.898, b: 0.898, a: 1 },
      });
      this.emitPage(plan, page.breakpoint, canvas, page.instances);
    });

    return this.nodes;
  }

  private emitCollection(
    collection: VariableCollection,
    parent: Guid,
    index: number,
  ): void {
    const setGuid = this.alloc();
    const modeGuids = new Map<string, Guid>();
    for (const mode of collection.modes)
      modeGuids.set(mode, guid(2, this.nextModeLocal++));
    const variableGuids = new Map<string, Guid>();
    for (const variable of collection.variables)
      variableGuids.set(variable.name, this.alloc());
    this.collections.set(collection.name, {
      setGuid,
      modeGuids,
      variableGuids,
    });

    this.push({
      guid: setGuid,
      phase: "CREATED",
      parentIndex: { guid: parent, position: position(index) },
      type: "VARIABLE_SET",
      name: collection.name,
      sortPosition: position(index),
      variableSetModes: collection.modes.map((mode, modeIndex) => ({
        id: modeGuids.get(mode) as Guid,
        name: mode,
        sortPosition: position(modeIndex),
      })),
    });

    const isLocale = collection.name === "locale";
    collection.variables.forEach((variable, variableIndex) => {
      const entries = collection.modes.map((mode) => {
        const raw =
          variable.values[mode] ??
          variable.values[collection.modes[0] ?? ""] ??
          "";
        const color = isLocale ? null : parseHexColor(raw);
        return {
          modeID: modeGuids.get(mode) as Guid,
          variableData: color
            ? {
                value: { colorValue: color },
                dataType: "COLOR",
                resolvedDataType: "COLOR",
              }
            : {
                value: { textValue: raw },
                dataType: "STRING",
                resolvedDataType: "STRING",
              },
        };
      });
      const resolved = entries[0]?.variableData.resolvedDataType ?? "STRING";
      this.push({
        guid: variableGuids.get(variable.name) as Guid,
        phase: "CREATED",
        parentIndex: {
          guid: parent,
          position: position(index * 1000 + variableIndex + 1),
        },
        type: "VARIABLE",
        name: variable.name,
        sortPosition: position(variableIndex),
        variableSetID: { guid: setGuid },
        variableResolvedType: resolved,
        variableDataValues: { entries },
        variableScopes: [isLocale ? "TEXT_CONTENT" : "ALL_SCOPES"],
      });
    });
  }

  private emitComponent(
    component: PlanComponent,
    parent: Guid,
    index: number,
  ): void {
    const property = component.properties[0];
    const isSet = property !== undefined && component.variants.length > 1;
    const refs: ComponentRefs = {
      defaultSymbol: guid(1, 0),
      variantSymbols: new Map(),
      defaultVariant: component.variants[0]?.name ?? "default",
    };

    let symbolParent = parent;
    if (isSet && property) {
      const propDefId = this.alloc();
      refs.propDefId = propDefId;
      refs.propertyName = property.name;
      symbolParent = this.push({
        ...this.base(component.name, "FRAME", parent, index),
        isStateGroup: true,
        size: { x: 720, y: 560 },
        componentPropDefs: [
          {
            id: propDefId,
            name: property.name,
            type: "VARIANT",
            sortPosition: position(0),
            initialValue: {
              textValue: { characters: refs.defaultVariant },
            },
          },
        ],
        stateGroupPropertyValueOrders: [
          {
            property: property.name,
            values: component.variants.map((variant) => variant.name),
          },
        ],
      });
    }

    component.variants.forEach((variant, variantIndex) => {
      const symbolGuid = this.push({
        ...this.base(
          isSet ? `${refs.propertyName}=${variant.name}` : component.name,
          "SYMBOL",
          symbolParent,
          variantIndex,
        ),
        size: { x: 640, y: variant.height ?? 480 },
        transform: translation(variantIndex * 680, 0),
        isSymbolPublishable: true,
        ...(isSet && refs.propDefId
          ? {
              variantPropSpecs: [
                { propDefId: refs.propDefId, value: variant.name },
              ],
            }
          : {}),
      });
      refs.variantSymbols.set(variant.name, symbolGuid);
      if (variantIndex === 0) refs.defaultSymbol = symbolGuid;
      // Camadas com a mesma identidade em toda variante: e o que o
      // Smart Animate casa camada com camada.
      variant.layers.forEach((layer, layerIndex) => {
        this.push({
          ...this.base(layer, "FRAME", symbolGuid, layerIndex),
          size: { x: 640, y: 80 },
          transform: translation(0, layerIndex * 88),
        });
      });
    });

    this.components.set(component.name, refs);
  }

  private interactionNodes(plan: GenerationPlan): FigNodeChange[] {
    const interactions: FigNodeChange[] = [];
    for (const interaction of plan.interactions) {
      if (interaction.type === "change-variant") {
        const action = this.changeVariantAction(plan, interaction);
        if (action) interactions.push(action);
      } else {
        interactions.push(...this.setModeActions(interaction));
      }
    }
    return interactions;
  }

  private changeVariantAction(
    plan: GenerationPlan,
    interaction: Extract<Interaction, { type: "change-variant" }>,
  ): FigNodeChange | null {
    // A variante alvo mora no componente dono de from/to.
    let target: Guid | undefined;
    for (const component of plan.components) {
      const refs = this.components.get(component.name);
      const symbol = refs?.variantSymbols.get(interaction.to);
      if (symbol && refs?.variantSymbols.has(interaction.from)) {
        target = symbol;
        break;
      }
    }
    if (!target) return null;
    const easingFunction = easingFunctionOf(interaction.easing);
    return {
      id: this.alloc(),
      event: { interactionType: "ON_CLICK" },
      actions: [
        {
          connectionType: "INTERNAL_NODE",
          navigationType: "SWAP_STATE",
          transitionNodeID: target,
          transitionType: "SMART_ANIMATE",
          transitionShouldSmartAnimate: true,
          transitionDuration: (interaction.durationMs ?? 300) / 1000,
          easingType: easingTypeOf(interaction.easing),
          ...(easingFunction ? { easingFunction } : {}),
        },
      ],
    };
  }

  private setModeActions(
    interaction: Extract<Interaction, { type: "set-variable-mode" }>,
  ): FigNodeChange[] {
    const refs = this.collections.get(interaction.collection);
    if (!refs) return [];
    return interaction.modes.flatMap((mode) => {
      const modeGuid = refs.modeGuids.get(mode);
      if (!modeGuid) return [];
      return [
        {
          id: this.alloc(),
          event: { interactionType: "ON_CLICK" },
          actions: [
            {
              connectionType: "SET_VARIABLE_MODE",
              targetVariableSetID: { guid: refs.setGuid },
              targetVariableModeID: modeGuid,
            },
          ],
        },
      ];
    });
  }

  private emitPage(
    plan: GenerationPlan,
    breakpoint: string,
    canvas: Guid,
    instances: { component: string }[],
  ): void {
    const width = PAGE_WIDTHS[breakpoint] ?? 1440;
    const frame = this.push({
      ...this.base(plan.route, "FRAME", canvas, 0),
      size: { x: width, y: 1200 },
      prototypeInteractions: this.interactionNodes(plan),
    });

    let y = 0;
    instances.forEach((instance, index) => {
      const refs = this.components.get(instance.component);
      if (!refs) return;
      this.push({
        ...this.base(instance.component, "INSTANCE", frame, index),
        size: { x: Math.min(width, 640), y: 480 },
        transform: translation(0, y),
        symbolData: { symbolID: refs.defaultSymbol },
        ...(refs.propDefId
          ? {
              componentPropAssignments: [
                {
                  defID: refs.propDefId,
                  value: {
                    textValue: { characters: refs.defaultVariant },
                  },
                },
              ],
            }
          : {}),
      });
      y += 488;
    });

    // Nos do plano: fill ligado a variavel da paleta e texto ligado
    // a variavel STRING do locale, dentro da mesma pagina.
    plan.nodes.forEach((node, index) => {
      const nodeGuid = this.push({
        ...this.base(node.name, "FRAME", frame, instances.length + index),
        size: { x: width, y: 120 },
        transform: translation(0, y),
        fillPaints: (node.fills ?? []).flatMap((fill) => {
          const variableGuid = fill.variable
            ? this.collections.get("palette")?.variableGuids.get(fill.variable)
            : undefined;
          if (variableGuid) {
            return [
              {
                type: "SOLID",
                color: { r: 1, g: 1, b: 1, a: 1 },
                // Alfa sobre o token vira opacity do paint ligado.
                opacity: fill.opacity ?? 1,
                visible: true,
                blendMode: "NORMAL",
                colorVar: {
                  value: { alias: { guid: variableGuid } },
                  dataType: "ALIAS",
                  resolvedDataType: "COLOR",
                },
              },
            ];
          }
          // Constante (igual nos dois temas) emite paint literal:
          // descartar a cor some com o elemento na pagina.
          const literal = parseColor(fill.color);
          if (literal === null) return [];
          return [
            {
              type: "SOLID",
              color: {
                r: literal.r / 255,
                g: literal.g / 255,
                b: literal.b / 255,
                a: literal.a,
              },
              opacity: 1,
              visible: true,
              blendMode: "NORMAL",
            },
          ];
        }),
      });
      y += 128;

      if (node.text?.stringKey) {
        const variableGuid = this.collections
          .get("locale")
          ?.variableGuids.get(node.text.stringKey);
        const locale = plan.variables.find(
          (collection) => collection.name === "locale",
        );
        const fallback =
          locale?.variables.find(
            (variable) => variable.name === node.text?.stringKey,
          )?.values[locale.modes[0] ?? ""] ?? "";
        this.push({
          ...this.base(`${node.name}/text`, "TEXT", nodeGuid, 0),
          size: { x: width, y: 32 },
          fontSize: 16,
          fontName: { family: "Inter", style: "Regular", postscript: "" },
          textData: { characters: node.text.value ?? fallback },
          ...(variableGuid
            ? {
                variableConsumptionMap: {
                  entries: [
                    {
                      nodeField: 0,
                      variableField: "TEXT_DATA",
                      variableData: {
                        value: { alias: { guid: variableGuid } },
                        dataType: "ALIAS",
                        resolvedDataType: "STRING",
                      },
                    },
                  ],
                },
              }
            : {}),
        });
      }
    });
  }
}

/**
 * Emite o .fig do plano componentes-primeiro. Plano invalido nao
 * emite: o gate do plano manda antes de qualquer byte.
 */
export function generatePlanFig(plan: GenerationPlan): Uint8Array {
  const verdict = validateGenerationPlan(plan);
  if (!verdict.ok) {
    throw new Error(
      `plano invalido, emissao recusada: ${verdict.failures
        .map((failure) => failure.gate)
        .join(", ")}`,
    );
  }
  const nodes = new PlanEmitter().emit(plan);
  return writeFig(
    FIG_SCHEMA,
    "Message",
    { type: "NODE_CHANGES", sessionID: 1, nodeChanges: nodes, blobs: [] },
    101,
    undefined,
    "briefingjs",
  );
}

/**
 * Caminho ponta a ponta que o build usa: bundle da captura antiga
 * -> eixos separados -> plano componentes-primeiro -> bytes do
 * briefingjs.fig. Gate reprovado nao emite byte: devolve falhas
 * nomeadas e as limitacoes da ponte pra conta ser honesta.
 */
export function generateBundleFig(
  bundle: CaptureBundle,
  route?: string,
): BundleFigResult {
  const { site, limitations } = siteInputFromBundle(bundle, route);
  const plan = planGeneration(site);
  const verdict = validateGenerationPlan(plan);
  if (!verdict.ok) {
    return { ok: false, limitations, failures: verdict.failures };
  }
  return {
    ok: true,
    bytes: generatePlanFig(plan),
    limitations,
    failures: [],
  };
}
