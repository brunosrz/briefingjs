// Emissao .fig do plano componentes-primeiro (issue #4): variaveis
// com modes, component set com variantes, reactions (Smart Animate
// e set-variable-mode), binding de texto e uma pagina unica com os
// componentes e os 3 frames organizados nela (Bruno, 2026-12-28).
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
  type BundleCssSource,
  planGeneration,
  siteInputFromBundle,
  validateGenerationPlan,
} from "../core/components-first.js";
import type { CaptureBundle } from "../core/model.js";
import type {
  BundleFigResult,
  GenerationPlan,
  IntentionalGeometryDelta,
  Interaction,
  PageBreakpoint,
  PlanComponent,
  VariableCollection,
} from "../vtypes/components-first.js";
import type {
  FigGuidParts,
  FigNodeChange,
  FigTransform,
} from "../vtypes/fig.js";
import {
  FIG_SCHEMA,
  PAGE_BACKGROUND_COLOR,
  singlePageMessage,
  stripOrphanStackFields,
} from "./fig-bundle.js";
import { writeFig } from "./fig-file.js";

type Guid = FigGuidParts;

const PAGE_WIDTHS: { [breakpoint: string]: number } = {
  mobile: 390,
  tablet: 834,
  pc: 1440,
};

// Papeis de superficie do desenho sintetico -> nomes de token que
// podem carrega-los (plano de fixture usa color/*; bundle real usa
// custom properties do tema). Sem token do papel, o paint nasce
// literal nomeado — nunca ligado na variavel errada.
const BG_TOKENS = ["color/bg", "--page", "--bg", "--background"];
const TEXT_TOKENS = ["color/text", "--text", "--foreground"];
const ACCENT_TOKENS = ["color/accent", "--accent", "--primary"];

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

// Wrap de variantes do component set (Bruno, 2026-12-29):
// largura que cabe 2 e depois quebra, cada variante na
// propria altura. Grid de auto-layout forcava a altura da
// linha (a do grafo) nas demais e sobrava vazio no editor;
// coluna unica empilhada gerava set de 6617px e so o
// tab=editor aparecia. Posicoes nascem no wrap calculado
// (linha = maximo do par, alinhado no topo) e o set declara
// o mesmo wrap pro Figma nao regradejar na importacao.
function variantWrap(sizes: { width: number; height: number }[]): {
  setWidth: number;
  setHeight: number;
  positions: { x: number; y: number }[];
} {
  const columns = Math.min(2, Math.max(1, sizes.length));
  const positions: { x: number; y: number }[] = [];
  let setWidth = 40;
  let y = 20;
  for (let rowStart = 0; rowStart < sizes.length; rowStart += columns) {
    const row = sizes.slice(rowStart, rowStart + columns);
    let x = 20;
    for (const size of row) {
      positions.push({ x, y });
      x += size.width + 20;
    }
    setWidth = Math.max(setWidth, x);
    y += Math.max(...row.map((size) => size.height)) + 20;
  }
  return { setWidth, setHeight: y, positions };
}

// O wrap mora nas posicoes/tamanhos calculados, como no set
// nativo do experimento (sem stackMode): declarar auto layout
// no state group poe as variantes em fluxo e o clique de aba
// morreu com camadas esmaecidas no Figma real (2026-12-29); o
// arquivo anterior, sem stack no set, trocava tema/EN/aba.

// Set como o nativo (experimento 2026-12-28): sem fill,
// stroke roxo tracejado, canto arredondado.
const STATE_GROUP_STROKE = {
  strokePaints: [
    {
      type: "SOLID",
      color: { r: 0.592, g: 0.278, b: 1, a: 1 },
      opacity: 1,
      visible: true,
      blendMode: "NORMAL",
    },
  ],
  strokeWeight: 1,
  dashPattern: [10, 5],
  cornerRadius: 5,
};

type Rgba = { r: number; g: number; b: number; a: number };

function solid(color: Rgba): FigNodeChange {
  return {
    type: "SOLID",
    color: { ...color, a: 1 },
    opacity: color.a,
    visible: true,
    blendMode: "NORMAL",
  };
}

// Blob de comandos do retangulo (move/line/close, float32 LE), o
// mesmo desenho que a emissao antiga grava em fillGeometry: sem
// ele o Figma importa o frame mas nao pinta a caixa.
function rectBlob(width: number, height: number): Uint8Array {
  const commands: [number, [number, number][]][] = [
    [1, [[0, 0]]],
    [2, [[width, 0]]],
    [2, [[width, height]]],
    [2, [[0, height]]],
    [0, []],
  ];
  const bytes: number[] = [];
  const view = new DataView(new ArrayBuffer(4));
  for (const [command, points] of commands) {
    bytes.push(command);
    for (const [x, y] of points) {
      for (const value of [x, y]) {
        view.setFloat32(0, value, true);
        bytes.push(...new Uint8Array(view.buffer));
      }
    }
  }
  return Uint8Array.from(bytes);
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
  // CSS ease (.25,.1,.25,1) nao e preset do Figma: CUSTOM_CUBIC
  // com a bezier exata, nao INOUT_CUBIC com bezier alheia.
  if (normalized.includes("ease")) return "CUSTOM_CUBIC";
  return "INOUT_CUBIC";
}

function easingFunctionOf(easing: string | undefined): number[] {
  const match = easing?.match(
    /cubic-bezier\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)\s*\)/,
  );
  if (match)
    return [
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
    ];
  // O Figma escreve easingFunction (bezier do preset) junto do
  // easingType em toda reaction real de fixture (OUT_CUBIC =
  // [0,0,0.58,1]); sem ela o SWAP_STATE das abas nao trocou na
  // prova real de 2026-12-28 (head 72fb644). Presets CSS:
  // ease-in .42,0,1,1; ease-out 0,0,.58,1; ease-in-out
  // .42,0,.58,1; ease .25,.1,.25,1; linear 0,0,1,1.
  const normalized = (easing ?? "").toLowerCase();
  if (normalized === "linear") return [0, 0, 1, 1];
  if (normalized.includes("ease-in-out")) return [0.42, 0, 0.58, 1];
  if (normalized.includes("ease-out")) return [0, 0, 0.58, 1];
  if (normalized.includes("ease-in")) return [0.42, 0, 1, 1];
  if (normalized.includes("ease")) return [0.25, 0.1, 0.25, 1];
  return [0.42, 0, 0.58, 1];
}

// Valor de variavel STRING e conteudo, nao layout. Em prosa a
// quebra capturada e wrap da geometria daquele idioma (dt mais
// estreito no en, dd mais largo): viajar no valor requebrava na
// caixa base do Figma e a linha extra sobrepunha o bloco
// seguinte (Graph inside/languages, prova real
// TSElg8bbwQBQzjQjlJAP0p, 2026-12-28) — colapsa pra um espaco e
// o Figma quebra na caixa do no. So quebra de conteudo
// (codigo/terminal/pre, fato tipado preserveLineBreaks da
// captura) fica: colapsar destruia o miolo ao trocar de idioma.
function normalizeVariableText(
  text: string,
  preserveLineBreaks = false,
): string {
  if (!preserveLineBreaks) return text.replace(/\s+/g, " ").trim();
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .trim();
}

/**
 * Nome de variavel no formato que o Figma aceita: o caminho DOM
 * do locale trazia indice entre colchetes (topo-inner[0]/a[0]) e
 * a colecao nao resolvia no clique EN, enquanto a Theme (nomes
 * simples) trocava. Indice vira sufixo -N, qualquer outro
 * caractere fora de [A-Za-z0-9/_-] vira hifen.
 */
function figVariableName(name: string): string {
  return name
    .replace(/\[(\d+)\]/g, "-$1")
    .replace(/[^A-Za-z0-9/_-]+/g, "-")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
}

// Definicao VARIANT do component set no layout que o FigCraft
// validou importando no Figma: initialValue vazio, preferredValues
// presente e varValue STRING vazio; set publishable nos dois
// flags. Quem diz a variante e o symbolID da instancia;
// assignment de texto pra definicao VARIANT nao existe.
function variantPropDef(id: Guid, name: string): NodeRecord {
  return {
    id,
    name,
    type: "VARIANT",
    // sortPosition nativo da definicao VARIANT e '"' (experimento
    // de 6 variantes 2026-12-28), nao a posicao de irmao do plano.
    sortPosition: '"',
    initialValue: {},
    preferredValues: {},
    varValue: {
      value: { textValue: "" },
      dataType: "STRING",
      resolvedDataType: "STRING",
    },
  };
}

// Experimento nativo de 6 variantes (2026-12-28, ciclo completo
// trocando no Figma real) contra o nosso head d6fb9ef, campo a
// campo: a instancia nativa carrega derivedSymbolData
// (NodeChange[] com guidPath + fillGeometry de cada descendente
// do simbolo) e derivedSymbolDataLayoutVersion=3, e set/variantes
// tem versoes distintas (5:179..5:185). A nossa instancia nascia
// sem derivado nenhum (o schema nem tinha os campos 125/196) e
// set + 6 variantes compartilhavam version "1:1" — a troca de
// variante na instancia nao tinha derivado pra mapear o hotspot
// nem versao que distinguisse origem de alvo. Correcao na raiz:
// derivado gerado da subarvore final do simbolo pra toda
// instancia e versao derivada do guid de cada set/variante.
function stampComponentVersions(nodes: FigNodeChange[]): void {
  for (const node of nodes) {
    const nodeGuid = node.guid as Guid | undefined;
    if (!nodeGuid) continue;
    const version = `${nodeGuid.sessionID}:${nodeGuid.localID}`;
    if (node.isStateGroup) {
      node.version = version;
      node.userFacingVersion = version;
    }
    if (
      Array.isArray(node.variantPropSpecs) &&
      node.variantPropSpecs.length > 0
    ) {
      node.userFacingVersion = version;
      node.sharedSymbolVersion = version;
      // Simbolo nativo: fillPaints branco invisivel, nunca lista
      // vazia; a instancia espelha esse fill.
      if (!Array.isArray(node.fillPaints) || node.fillPaints.length === 0) {
        node.fillPaints = [
          {
            type: "SOLID",
            color: { r: 1, g: 1, b: 1, a: 1 },
            opacity: 1,
            visible: false,
            blendMode: "NORMAL",
          },
        ];
      }
    }
  }
}

function applyDerivedSymbolData(nodes: FigNodeChange[]): void {
  const keyOf = (value: Guid): string => `${value.sessionID}:${value.localID}`;
  const byGuid = new Map<string, FigNodeChange>();
  const children = new Map<string, FigNodeChange[]>();
  for (const node of nodes) {
    if (node.guid) byGuid.set(keyOf(node.guid as Guid), node);
    const parent = node.parentIndex as { guid: Guid } | undefined;
    if (parent?.guid) {
      const siblings = children.get(keyOf(parent.guid)) ?? [];
      siblings.push(node);
      children.set(keyOf(parent.guid), siblings);
    }
  }
  for (const instance of nodes) {
    if (instance.type !== "INSTANCE") continue;
    const symbolData = instance.symbolData as { symbolID?: Guid } | undefined;
    if (!symbolData?.symbolID) continue;
    const symbol = byGuid.get(keyOf(symbolData.symbolID));
    if (!symbol) continue;
    const derived: FigNodeChange[] = [];
    const walk = (node: FigNodeChange): void => {
      for (const child of children.get(keyOf(node.guid as Guid)) ?? []) {
        // Dono de reaction entra mesmo sem fillGeometry (hotspot
        // TEXT, span de idioma): o derivado e o mapa da
        // instancia pra subarvore final, hotspots incluidos, e
        // dono fora dele e clique que a instancia nao resolve
        // (Figma real 2026-12-29, aba/tema/EN sem responder).
        // Derived nativo e cache de geometria resolvida de cada
        // descendente (guidPath+transform+size+fillGeometry+
        // strokeGeometry+effects, fixture medium-complex): so
        // fillGeometry nao mapeia subarvore em auto layout da
        // variante na instancia e o clique morre (Figma real
        // 2026-12-29). Todo descendente entra, dono de reaction
        // (hotspot TEXT, span de idioma) inclusive.
        const clone = <T>(value: T): T =>
          JSON.parse(JSON.stringify(value)) as T;
        derived.push({
          guidPath: { guids: [child.guid as Guid] },
          ...(child.transform ? { transform: clone(child.transform) } : {}),
          ...(child.size ? { size: clone(child.size) } : {}),
          ...(Array.isArray(child.fillGeometry) && child.fillGeometry.length
            ? { fillGeometry: clone(child.fillGeometry) }
            : {}),
          ...(Array.isArray(child.strokeGeometry) && child.strokeGeometry.length
            ? { strokeGeometry: clone(child.strokeGeometry) }
            : {}),
          ...(Array.isArray(child.effects) && child.effects.length
            ? { effects: clone(child.effects) }
            : {}),
        });
        walk(child);
      }
    };
    walk(symbol);
    if (derived.length) {
      instance.derivedSymbolData = derived;
      instance.derivedSymbolDataLayoutVersion = 3;
    }
    if (
      (!Array.isArray(instance.fillPaints) ||
        instance.fillPaints.length === 0) &&
      Array.isArray(symbol.fillPaints) &&
      symbol.fillPaints.length
    )
      instance.fillPaints = JSON.parse(
        JSON.stringify(symbol.fillPaints),
      ) as FigNodeChange[];
  }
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
  /** Largura desenhada da variante; instancia nasce nesse tamanho. */
  width: number;
}

class PlanEmitter {
  private nodes: FigNodeChange[] = [];
  blobs: Uint8Array[] = [];
  private blobIndex = new Map<string, number>();
  private plan: GenerationPlan | null = null;
  private nextLocal = 1;
  private nextModeLocal = 1;
  private collections = new Map<string, CollectionRefs>();
  private siblingCounters = new Map<string, number>();
  private components = new Map<string, ComponentRefs>();

  private alloc(): Guid {
    return guid(1, this.nextLocal++);
  }

  private push(node: FigNodeChange): Guid {
    // Posicao de irmao nasce de um contador unico por pai: indice
    // local de cada emissor colidia entre colecoes/componentes
    // (locale x color/bg na pagina interna), quebrando o indice
    // fracionario que ordena os filhos na importacao.
    const parent = node.parentIndex as
      | { guid: Guid; position: string }
      | undefined;
    if (parent) {
      const key = `${parent.guid.sessionID}:${parent.guid.localID}`;
      const index = this.siblingCounters.get(key) ?? 0;
      this.siblingCounters.set(key, index + 1);
      parent.position = position(index);
    }
    this.nodes.push(node);
    return node.guid as Guid;
  }

  // DOCUMENT/CANVAS como rootFields da emissao antiga provada no
  // Figma real: sem campos de camada comum, stroke CENTER/BEVEL.
  private rootCanvas(name: string, parent: Guid, index: number): FigNodeChange {
    return {
      guid: this.alloc(),
      phase: "CREATED",
      parentIndex: { guid: parent, position: position(index) },
      type: "CANVAS",
      name,
      visible: true,
      opacity: 1,
      transform: translation(0, 0),
      strokeWeight: 0,
      strokeAlign: "CENTER",
      strokeJoin: "BEVEL",
      backgroundEnabled: true,
      backgroundOpacity: 1,
      // Fundo da pagina sempre #1d1d1d (Bruno, 2026-12-29).
      backgroundColor: PAGE_BACKGROUND_COLOR,
    };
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
      locked: false,
      opacity: 1,
      blendMode: "NORMAL",
      transform: translation(0, 0),
      strokeWeight: 0,
      strokeAlign: "INSIDE",
      strokeJoin: "MITER",
      horizontalConstraint: "MIN",
      verticalConstraint: "MIN",
    };
  }

  private registerBlob(bytes: Uint8Array): number {
    const key = [...bytes].join(",");
    const existing = this.blobIndex.get(key);
    if (existing !== undefined) return existing;
    const index = this.blobs.length;
    this.blobs.push(bytes);
    this.blobIndex.set(key, index);
    return index;
  }

  // Caixa desenhada de verdade: tamanho, fill e fillGeometry, como
  // a emissao antiga (commonFields + rectangleBlob). No do plano
  // sem isso importava colapsado/invisivel no Figma real.
  private drawable(
    node: FigNodeChange,
    width: number,
    height: number,
    fill: FigNodeChange,
  ): FigNodeChange {
    return {
      ...node,
      size: { x: Math.max(1, width), y: Math.max(1, height) },
      fillPaints: [fill],
      strokePaints: [],
      frameMaskDisabled: false,
      fillGeometry: [
        {
          windingRule: "NONZERO",
          commandsBlob: this.registerBlob(rectBlob(width, height)),
          styleID: 0,
        },
      ],
    };
  }

  private paletteVariable(
    candidates: string[],
  ): { name: string; guid: Guid; color: Rgba } | null {
    const palette = this.plan?.variables.find(
      (collection) => collection.name === "palette",
    );
    for (const name of candidates) {
      const variable = palette?.variables.find((entry) => entry.name === name);
      const guid = this.collections.get("palette")?.variableGuids.get(name);
      if (!variable || !guid) continue;
      const raw =
        variable.values[palette?.modes[0] ?? ""] ??
        Object.values(variable.values)[0];
      const color = raw ? parseHexColor(raw) : null;
      if (color) return { name, guid, color };
    }
    return null;
  }

  private tokenColor(candidates: string[], fallback: Rgba): Rgba {
    return this.paletteVariable(candidates)?.color ?? fallback;
  }

  // Paint ligado de verdade: colorVar alias pro VARIABLE da paleta
  // + literal do primeiro mode como fallback visivel. Superficie
  // renderizada com paint literal solto nao recolore no clique de
  // set-variable-mode (segunda prova Figma real, 2026-12-28).
  private boundPaint(candidates: string[], fallback: Rgba): FigNodeChange {
    const variable = this.paletteVariable(candidates);
    if (!variable) return solid(fallback);
    return {
      ...solid(variable.color),
      colorVar: {
        value: { alias: { guid: variable.guid } },
        dataType: "ALIAS",
        resolvedDataType: "COLOR",
      },
    };
  }

  private textNode(
    parent: Guid,
    index: number,
    name: string,
    characters: string,
    x: number,
    y: number,
    width: number,
    fontSize = 16,
    options: { stringKey?: string } = {},
  ): Guid {
    const localeGuid = options.stringKey
      ? this.collections.get("locale")?.variableGuids.get(options.stringKey)
      : undefined;
    return this.push({
      ...this.base(name, "TEXT", parent, index),
      size: { x: Math.max(1, width), y: fontSize + 8 },
      transform: translation(x, y),
      fillPaints: [
        this.boundPaint(TEXT_TOKENS, { r: 0.06, g: 0.08, b: 0.09, a: 1 }),
      ],
      ...(localeGuid
        ? {
            parameterConsumptionMap: {
              entries: [
                {
                  variableField: "TEXT_DATA",
                  variableData: {
                    value: { alias: { guid: localeGuid } },
                    dataType: "ALIAS",
                    resolvedDataType: "STRING",
                  },
                },
              ],
            },
          }
        : {}),
      strokePaints: [],
      fontSize,
      fontName: { family: "Inter", style: "Regular", postscript: "" },
      lineHeight: { value: 140, units: "PERCENT" },
      letterSpacing: { value: 0, units: "PIXELS" },
      textAlignHorizontal: "LEFT",
      textAlignVertical: "TOP",
      textAutoResize: "HEIGHT",
      textCase: "ORIGINAL",
      textDecoration: "NONE",
      autoRename: false,
      fontVariantCommonLigatures: true,
      fontVariantContextualLigatures: true,
      fontVersion: "",
      textUserLayoutVersion: 5,
      textExplicitLayoutVersion: 1,
      textBidiVersion: 1,
      textTracking: 0,
      emojiImageSet: "APPLE",
      paragraphSpacing: 0,
      paragraphIndent: 0,
      textData: { characters, lines: characters.split("\n") },
    });
  }

  emit(plan: GenerationPlan): FigNodeChange[] {
    this.plan = plan;
    const documentGuid = guid(0, 0);
    this.nodes.push({
      guid: documentGuid,
      phase: "CREATED",
      type: "DOCUMENT",
      name: "Document",
      visible: true,
      opacity: 1,
      transform: translation(0, 0),
      strokeWeight: 0,
      strokeAlign: "CENTER",
      strokeJoin: "BEVEL",
      documentColorProfile: "SRGB",
    });

    // Variaveis primeiro, na pagina interna, antes de quem usa.
    const internal = this.push({
      ...this.rootCanvas("Internal Only Canvas", documentGuid, 0),
      visible: false,
      internalOnly: true,
    });
    plan.variables.forEach((collection, index) => {
      this.emitCollection(collection, internal, index);
    });

    // Pagina unica por ultimo (Bruno, 2026-12-28): componentes e
    // frames mobile/tablet/pc nela, em areas rotuladas e sem
    // sobreposicao. Nada de pagina por breakpoint/componentes.
    const pageNode = this.rootCanvas(plan.page.name, documentGuid, 1);
    const canvas = this.push(pageNode);
    const gap = 80;
    const labelHeight = 64;

    // Area de componentes: rotulo, fundo de secao e grade com
    // espacamento; cada componente nasce no seu lugar da grade.
    const bounds = plan.components.map((component) =>
      this.componentBounds(component),
    );
    const componentsWidth =
      bounds.reduce((sum, box) => sum + box.width, 0) +
      gap * Math.max(0, bounds.length - 1);
    const componentsHeight = Math.max(0, ...bounds.map((box) => box.height));
    this.sectionArea(
      canvas,
      "section/components",
      0,
      0,
      componentsWidth + 64,
      labelHeight + componentsHeight + 32,
    );
    this.textNode(canvas, 0, "label/components", "components", 32, 16, 480, 32);
    let componentX = 32;
    plan.components.forEach((component, index) => {
      const box = bounds[index] as { width: number; height: number };
      this.emitComponent(component, canvas, index, {
        x: componentX,
        y: labelHeight,
      });
      componentX += box.width + gap;
    });

    // Area de frames abaixo dos componentes: mobile, tablet e pc
    // lado a lado, rotulo por breakpoint, instancias dentro.
    this.resolveTabReactions();
    const framesY = labelHeight + componentsHeight + 32 + gap;
    const frameWidths = plan.page.frames.map(
      (frame) => PAGE_WIDTHS[frame.breakpoint] ?? 1440,
    );
    const framesWidth =
      frameWidths.reduce((sum, width) => sum + width, 0) +
      gap * Math.max(0, frameWidths.length - 1);
    const framesHeight = Math.max(
      ...plan.page.frames.map((frame) =>
        this.frameHeight(plan, frame.instances),
      ),
    );
    this.sectionArea(
      canvas,
      "section/frames",
      0,
      framesY,
      framesWidth + 64,
      labelHeight + 48 + framesHeight + 32,
    );
    this.textNode(
      canvas,
      0,
      "label/frames",
      "frames",
      32,
      framesY + 16,
      480,
      32,
    );
    let frameX = 32;
    plan.page.frames.forEach((frame, frameIndex) => {
      const width = frameWidths[frameIndex] as number;
      this.textNode(
        canvas,
        0,
        `label/frame-${frame.breakpoint}`,
        frame.breakpoint,
        frameX,
        framesY + labelHeight,
        width,
        24,
      );
      const frameGuid = this.emitFrame(plan, frame, canvas, {
        x: frameX,
        y: framesY + labelHeight + 48,
      });
      // Flow starting point no frame pc: a apresentacao abre nele
      // e os controles de tema/idioma vivem dentro do fluxo.
      if (frame.breakpoint === "pc") {
        pageNode.prototypeStartNodeID = frameGuid;
      }
      frameX += width + gap;
    });

    stripOrphanStackFields(this.nodes);
    stampComponentVersions(this.nodes);
    applyDerivedSymbolData(this.nodes);
    return this.nodes;
  }

  // Fundo de area rotulada da pagina unica: nasce antes do
  // conteudo (atras dele) com fill ligado a paleta em alfa baixo.
  private sectionArea(
    canvas: Guid,
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    const fill = this.boundPaint(ACCENT_TOKENS, { r: 0, g: 0.34, b: 1, a: 1 });
    this.push(
      this.drawable(
        {
          ...this.base(name, "FRAME", canvas, 0),
          transform: translation(x, y),
        },
        width,
        height,
        { ...fill, opacity: 0.08 },
      ),
    );
  }

  private componentBounds(component: PlanComponent): {
    width: number;
    height: number;
  } {
    const isSet =
      component.properties[0] !== undefined && component.variants.length > 1;
    const variantWidth = this.variantWidth();
    const sizes = component.variants.map((variant) => ({
      width: variantWidth,
      height: Math.max(240, variant.height ?? 480),
    }));
    if (!isSet)
      return {
        width: variantWidth,
        height: Math.max(240, ...sizes.map((size) => size.height)),
      };
    const wrap = variantWrap(sizes);
    return { width: wrap.setWidth, height: wrap.setHeight };
  }

  private variantWidth(): number {
    return Math.min(
      640,
      Math.min(
        ...(this.plan?.page.frames ?? []).map(
          (frame) => (PAGE_WIDTHS[frame.breakpoint] ?? 640) - 32,
        ),
        640,
      ),
    );
  }

  private frameHeight(
    plan: GenerationPlan,
    instances: { component: string }[],
  ): number {
    const controls = plan.interactions
      .filter((interaction) => interaction.type === "set-variable-mode")
      .reduce((sum, interaction) => sum + interaction.modes.length, 0);
    const controlsHeight = Math.ceil(controls / 2) * 56 + 16;
    return (
      controlsHeight + instances.length * 496 + plan.nodes.length * 136 + 32
    );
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
      isPublishable: true,
      version: "1:1",
      userFacingVersion: "1:1",
      isCollectionExtendable: true,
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
                value: {
                  textValue: normalizeVariableText(
                    raw,
                    variable.preserveLineBreaks,
                  ),
                },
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
        name: figVariableName(variable.name),
        isPublishable: true,
        version: "1:1",
        userFacingVersion: "1:1",
        sortPosition: position(variableIndex),
        variableSetID: { guid: setGuid },
        variableResolvedType: resolved,
        variableDataValues: { entries },
        // STRING de locale sem variableScopes, como o FigCraft
        // escreve (scope so quando definido); TEXT_CONTENT
        // presente era o delta contra o unico exportador e o
        // binding nao aparecia no painel (prova H14lYtv1ZhHF86rrg0nA7C).
        ...(isLocale ? {} : { variableScopes: ["ALL_SCOPES"] }),
      });
    });
  }

  private emitComponent(
    component: PlanComponent,
    parent: Guid,
    index: number,
    origin: { x: number; y: number },
  ): void {
    const property = component.properties[0];
    const isSet = property !== undefined && component.variants.length > 1;
    // Variante nasce na largura util do menor breakpoint: instancia
    // nao encolhe filho absoluto, entao variante de 640px instanciada
    // no mobile (358px uteis) cortava markdown/pdf/game (segunda
    // prova Figma real, 2026-12-28). Mobile-first e a mesma largura
    // em todo frame, sem variante por breakpoint.
    const variantWidth = this.variantWidth();
    const refs: ComponentRefs = {
      defaultSymbol: guid(1, 0),
      variantSymbols: new Map(),
      defaultVariant: component.variants[0]?.name ?? "default",
      width: variantWidth,
    };
    const bg = this.boundPaint(BG_TOKENS, { r: 1, g: 1, b: 1, a: 1 });
    const accent = this.boundPaint(ACCENT_TOKENS, {
      r: 0,
      g: 0.34,
      b: 1,
      a: 1,
    });

    const wrap = variantWrap(
      component.variants.map((variant) => ({
        width: variantWidth,
        height: Math.max(240, variant.height ?? 480),
      })),
    );
    let symbolParent = parent;
    if (isSet && property) {
      const propDefId = this.alloc();
      refs.propDefId = propDefId;
      refs.propertyName = property.name;
      // Set contem as variantes em wrap: tamanho que abraca
      // todas, nao caixa menor que o conteudo.
      const setNode = this.drawable(
        {
          ...this.base(component.name, "FRAME", parent, index),
          isStateGroup: true,
          isPublishable: true,
          frameMaskDisabled: false,
          version: "1:1",
          userFacingVersion: "1:1",
          transform: translation(origin.x, origin.y),
          componentPropDefs: [variantPropDef(propDefId, property.name)],
          stateGroupPropertyValueOrders: [
            {
              property: property.name,
              values: component.variants.map((variant) => variant.name),
            },
          ],
        },
        wrap.setWidth,
        wrap.setHeight,
        bg,
      );
      setNode.fillPaints = [];
      Object.assign(setNode, STATE_GROUP_STROKE);
      symbolParent = this.push(setNode);
    }

    component.variants.forEach((variant, variantIndex) => {
      const height = Math.max(240, variant.height ?? 480);
      const symbolGuid = this.push(
        this.drawable(
          {
            ...this.base(
              isSet ? `${refs.propertyName}=${variant.name}` : component.name,
              "SYMBOL",
              symbolParent,
              variantIndex,
            ),
            transform: translation(
              isSet
                ? (wrap.positions[variantIndex] as { x: number }).x
                : origin.x,
              isSet
                ? (wrap.positions[variantIndex] as { y: number }).y
                : origin.y,
            ),
            isSymbolPublishable: true,
            userFacingVersion: "1:1",
            sharedSymbolVersion: "1:1",
            ...(isSet && refs.propDefId
              ? {
                  variantPropSpecs: [
                    { propDefId: refs.propDefId, value: variant.name },
                  ],
                }
              : {}),
          },
          variantWidth,
          height,
          bg,
        ),
      );
      refs.variantSymbols.set(variant.name, symbolGuid);
      if (variantIndex === 0) refs.defaultSymbol = symbolGuid;

      // Camadas com a mesma identidade em toda variante (o Smart
      // Animate casa camada com camada), mas com filhos reais:
      // camada vazia importava invisivel e aba sem filho nao e
      // clicavel nem anima.
      const tabNames = component.variants.map((entry) => entry.name);
      // Barra de abas quebra em grade que cabe na largura da
      // variante (3 colunas no mobile): uma linha so espremia o
      // rotulo e cortava as ultimas abas.
      const tabColumns = Math.min(3, Math.max(1, tabNames.length));
      const tabRows = Math.ceil(tabNames.length / tabColumns);
      const tabWidth = Math.floor(
        (variantWidth - 16 - (tabColumns - 1) * 8) / tabColumns,
      );
      const tabsHeight = tabRows * 48 + 8;
      variant.layers.forEach((layer, layerIndex) => {
        const isTabs = layer.endsWith("/tabs");
        const isPanel = layer.endsWith("/panel");
        const layerHeight = isTabs
          ? tabsHeight
          : isPanel
            ? height - tabsHeight - 8
            : height;
        const layerY = isTabs ? 0 : isPanel ? tabsHeight + 8 : 0;
        const layerGuid = this.push(
          this.drawable(
            {
              ...this.base(layer, "FRAME", symbolGuid, layerIndex),
              transform: translation(0, layerY),
            },
            variantWidth,
            layerHeight,
            bg,
          ),
        );
        if (isTabs && isSet) {
          tabNames.forEach((tab, tabIndex) => {
            const active = tab === variant.name;
            const reaction = this.tabReaction(component, variant.name, tab);
            const column = tabIndex % tabColumns;
            const row = Math.floor(tabIndex / tabColumns);
            const tabGuid = this.push(
              this.drawable(
                {
                  ...this.base(`tab/${tab}`, "FRAME", layerGuid, tabIndex),
                  transform: translation(
                    8 + column * (tabWidth + 8),
                    8 + row * 48,
                  ),
                  ...(reaction ? { prototypeInteractions: [reaction] } : {}),
                },
                tabWidth,
                40,
                active ? accent : bg,
              ),
            );
            this.textNode(
              tabGuid,
              0,
              `tab/${tab}/label`,
              tab,
              8,
              8,
              tabWidth - 16,
              14,
            );
          });
        } else if (isPanel) {
          this.textNode(
            layerGuid,
            0,
            `${layer}/title`,
            `${component.name}: ${variant.name}`,
            16,
            16,
            variantWidth - 32,
            20,
          );
          this.textNode(
            layerGuid,
            1,
            `${layer}/body`,
            layer,
            16,
            56,
            variantWidth - 32,
            14,
          );
        } else if (!isTabs) {
          this.textNode(
            layerGuid,
            0,
            `${layer}/label`,
            `${component.name} ${variant.name}`,
            16,
            16,
            variantWidth - 32,
            16,
          );
        }
      });
    });

    this.components.set(component.name, refs);
  }

  // Reaction de troca de variante mora no no da aba alvo, dentro
  // da variante de origem — nunca no quadro da pagina.
  private tabReaction(
    component: PlanComponent,
    from: string,
    to: string,
  ): FigNodeChange | null {
    if (!this.plan || from === to) return null;
    const interaction = this.plan.interactions.find(
      (entry): entry is Extract<Interaction, { type: "change-variant" }> =>
        entry.type === "change-variant" &&
        entry.from === from &&
        entry.to === to,
    );
    if (!interaction) return null;
    const refs = this.components.get(component.name);
    // O simbolo alvo pode ainda nao ter sido emitido (variante
    // posterior): a reaction e resolvida no fim, em emit(), via
    // placeholder nomeado. Aqui guardamos a intencao no registro.
    void refs;
    const easingFunction = easingFunctionOf(interaction.easing);
    return {
      id: this.alloc(),
      isDeleted: false,
      stateManagementVersion: 1,
      event: { interactionType: "ON_CLICK" },
      actions: [
        {
          connectionType: "INTERNAL_NODE",
          navigationType: "SWAP_STATE",
          // Preenchido em resolveTabReactions com o guid real.
          transitionNodeID: guid(0, 0),
          // Sem timing do codigo, troca plain: duracao nao se
          // inventa e a aba nao morre por falta de animacao.
          ...(interaction.durationMs !== undefined
            ? {
                transitionType: "SMART_ANIMATE",
                transitionDuration: interaction.durationMs / 1000,
                easingType: easingTypeOf(interaction.easing),
                ...(easingFunction ? { easingFunction } : {}),
              }
            : {}),
          __targetVariant: to,
          __component: component.name,
        },
      ],
    };
  }

  private resolveTabReactions(): void {
    for (const node of this.nodes) {
      const interactions = Array.isArray(node.prototypeInteractions)
        ? node.prototypeInteractions
        : [];
      for (const interaction of interactions) {
        const actions =
          typeof interaction === "object" &&
          interaction !== null &&
          !Array.isArray(interaction) &&
          !(interaction instanceof Uint8Array) &&
          Array.isArray(interaction.actions)
            ? interaction.actions
            : [];
        for (const action of actions) {
          if (
            typeof action !== "object" ||
            action === null ||
            Array.isArray(action) ||
            action instanceof Uint8Array
          )
            continue;
          const targetVariant = action.__targetVariant as string | undefined;
          const componentName = action.__component as string | undefined;
          if (!targetVariant || !componentName) continue;
          const target = this.components
            .get(componentName)
            ?.variantSymbols.get(targetVariant);
          if (target) action.transitionNodeID = target;
          delete action.__targetVariant;
          delete action.__component;
        }
      }
    }
  }

  // Sem variableModeBySetMap em nenhum no da pagina: a action
  // set-variable-mode muda o mode da pagina e so alcanca objeto
  // com mode Auto; mode explicito no objeto vence a action pra ele
  // e pros filhos (doc oficial Figma, variable modes in
  // prototypes). Ancorar a pagina no primeiro mode anulava o
  // clique de theme/locale na terceira prova real (2026-12-28).
  // Mode inicial e o primeiro da colecao (light/pt-BR).
  private setModeAction(
    collection: "palette" | "locale",
    mode: string,
  ): FigNodeChange | null {
    const refs = this.collections.get(collection);
    const modeGuid = refs?.modeGuids.get(mode);
    if (!refs || !modeGuid) return null;
    return {
      id: this.alloc(),
      isDeleted: false,
      stateManagementVersion: 1,
      event: { interactionType: "ON_CLICK" },
      actions: [
        {
          connectionType: "SET_VARIABLE_MODE",
          targetVariableSetID: { guid: refs.setGuid },
          targetVariableModeID: modeGuid,
        },
      ],
    };
  }

  private emitFrame(
    plan: GenerationPlan,
    framePlan: { breakpoint: string; instances: { component: string }[] },
    canvas: Guid,
    origin: { x: number; y: number },
  ): Guid {
    const breakpoint = framePlan.breakpoint;
    const instances = framePlan.instances;
    const width = PAGE_WIDTHS[breakpoint] ?? 1440;
    const bg = this.boundPaint(BG_TOKENS, { r: 1, g: 1, b: 1, a: 1 });
    const accent = this.boundPaint(ACCENT_TOKENS, {
      r: 0,
      g: 0.34,
      b: 1,
      a: 1,
    });
    const contentWidth = width - 32;

    // Altura do frame nasce do conteudo: frame menor que o
    // conteudo colapsava a apresentacao.
    const controls: { name: string; label: string; action: FigNodeChange }[] =
      [];
    for (const interaction of plan.interactions) {
      if (interaction.type !== "set-variable-mode") continue;
      for (const mode of interaction.modes) {
        const action = this.setModeAction(interaction.collection, mode);
        if (!action) continue;
        const kind = interaction.collection === "palette" ? "theme" : "locale";
        controls.push({
          name: `control/${kind}-${mode}`,
          label: `${kind}: ${mode}`,
          action,
        });
      }
    }
    const controlRows = Math.ceil(controls.length / 2);
    const controlsHeight = controlRows * 56 + 16;
    const frameHeight = this.frameHeight(plan, instances);

    const frame = this.push(
      this.drawable(
        {
          ...this.base(`${plan.route} ${breakpoint}`, "FRAME", canvas, 0),
          transform: translation(origin.x, origin.y),
          // Flow starting point so no pc (schema real
          // prototypeStartingPoint=249): sem ele a apresentacao
          // nao tem fluxo e o clique de mode nao tem onde valer.
          ...(breakpoint === "pc"
            ? {
                prototypeStartingPoint: {
                  name: "briefingjs",
                  description: `${plan.route} pc`,
                  position: position(0),
                },
              }
            : {}),
        },
        width,
        frameHeight,
        bg,
      ),
    );

    // Controles separados de tema e idioma: um dono, um clique,
    // uma action. Nunca 4 actions conflitantes no quadro.
    const controlWidth = Math.floor((contentWidth - 8) / 2);
    controls.forEach((control, index) => {
      const x = 16 + (index % 2) * (controlWidth + 8);
      const y = 16 + Math.floor(index / 2) * 56;
      const controlGuid = this.push(
        this.drawable(
          {
            ...this.base(control.name, "FRAME", frame, index),
            transform: translation(x, y),
            prototypeInteractions: [control.action],
          },
          controlWidth,
          48,
          accent,
        ),
      );
      this.textNode(
        controlGuid,
        0,
        `${control.name}/label`,
        control.label,
        12,
        12,
        controlWidth - 24,
        14,
      );
    });

    // Conteudo do plano antes das instancias: texto ligado ao
    // locale e fill ligado a paleta visiveis no topo da pagina,
    // nao escondidos abaixo do Playground na prova de clique.
    let y = controlsHeight + 16;
    plan.nodes.forEach((node, index) => {
      const fills = (node.fills ?? []).flatMap((fill) => {
        const variableGuid = fill.variable
          ? this.collections.get("palette")?.variableGuids.get(fill.variable)
          : undefined;
        if (variableGuid) {
          return [
            {
              type: "SOLID",
              color: {
                ...this.tokenColor([fill.variable as string], {
                  r: 1,
                  g: 1,
                  b: 1,
                  a: 1,
                }),
                a: 1,
              },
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
        const literal = parseColor(fill.color);
        if (literal === null) return [];
        return [
          solid({
            r: literal.r / 255,
            g: literal.g / 255,
            b: literal.b / 255,
            a: literal.a,
          }),
        ];
      });
      const nodeGuid = this.push({
        ...this.drawable(
          {
            ...this.base(node.name, "FRAME", frame, controls.length + index),
            transform: translation(16, y),
          },
          contentWidth,
          120,
          bg,
        ),
        // Fill do plano manda; sem fill, o fundo da pagina mantem
        // a caixa visivel em vez de colapsar.
        ...(fills.length ? { fillPaints: fills } : {}),
      });
      y += 136;

      const characters =
        node.text?.value ??
        (node.text?.stringKey
          ? (plan.variables
              .find((collection) => collection.name === "locale")
              ?.variables.find(
                (variable) => variable.name === node.text?.stringKey,
              )?.values[
              plan.variables.find((collection) => collection.name === "locale")
                ?.modes[0] ?? ""
            ] ?? node.name)
          : node.name);
      this.textNode(
        nodeGuid,
        0,
        `${node.name}/text`,
        characters,
        16,
        16,
        contentWidth - 32,
        18,
        {
          ...(node.text?.stringKey ? { stringKey: node.text.stringKey } : {}),
        },
      );
    });
    instances.forEach((instance, index) => {
      const refs = this.components.get(instance.component);
      if (!refs) return;
      this.push(
        this.drawable(
          {
            ...this.base(
              instance.component,
              "INSTANCE",
              frame,
              controls.length + plan.nodes.length + index,
            ),
            transform: translation(16, y),
            // Sem assignment: variante quem diz e o symbolID.
            symbolData: { symbolID: refs.defaultSymbol },
          },
          Math.min(contentWidth, refs.width),
          480,
          bg,
        ),
      );
      y += 496;
    });
    return frame;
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
  const emitter = new PlanEmitter();
  const nodes = emitter.emit(plan);
  return writeFig(
    FIG_SCHEMA,
    "Message",
    {
      type: "NODE_CHANGES",
      sessionID: 1,
      nodeChanges: nodes,
      blobs: emitter.blobs.map((bytes) => ({ bytes })),
    },
    101,
    undefined,
    "briefingjs",
  );
}

// ------------------------------------------------------------------
// Emissor unificado: a mecanica do plano (variantes, locale,
// reactions) fundida na mensagem FIEL da pagina unica — um caminho
// so, sem desenho sintetico paralelo. O simbolo Playground real
// vira component set clonando a propria subarvore fiel por aba
// (painel da aba visivel, os outros ocultos), o locale do plano
// vira colecao com binding nos textos fieis e os botoes reais de
// tema/idioma recebem a action set-variable-mode.
// ------------------------------------------------------------------

type NodeRecord = FigNodeChange & { [key: string]: unknown };

function guidKeyOf(guid: Guid): string {
  return `${guid.sessionID}:${guid.localID}`;
}

function mergePlanMechanics(
  message: { nodeChanges?: FigNodeChange[] },
  plan: GenerationPlan,
): { limitations: string[]; intentionalDeltas: IntentionalGeometryDelta[] } {
  const limitations: string[] = [];
  const intentionalDeltas: IntentionalGeometryDelta[] = [];
  const nodes = (message.nodeChanges ?? []) as NodeRecord[];
  let nextLocal =
    Math.max(0, ...nodes.map((node) => (node.guid as Guid).localID ?? 0)) + 1;
  let nextModeLocal =
    Math.max(
      2,
      ...nodes.flatMap((node) =>
        Array.isArray(node.variableSetModes)
          ? (node.variableSetModes as NodeRecord[]).map(
              (mode) => (mode.id as Guid).localID ?? 0,
            )
          : [],
      ),
    ) + 1;
  const alloc = (): Guid => guid(1, nextLocal++);
  const childrenOf = (parent: NodeRecord): NodeRecord[] =>
    nodes.filter(
      (node) =>
        node.parentIndex !== undefined &&
        guidKeyOf((node.parentIndex as NodeRecord).guid as Guid) ===
          guidKeyOf(parent.guid as Guid),
    );
  const subtreeOf = (root: NodeRecord): NodeRecord[] => {
    const out: NodeRecord[] = [];
    const walk = (node: NodeRecord): void => {
      out.push(node);
      for (const child of childrenOf(node)) walk(child);
    };
    walk(root);
    return out;
  };

  // --- Locale: colecao do plano + binding no texto fiel ---
  const localeCollection = plan.variables.find(
    (collection) => collection.name === "locale",
  );
  const internal = nodes.find(
    (node) => node.type === "CANVAS" && node.internalOnly,
  );
  let localeSetGuid: Guid | null = null;
  const localeModeGuids = new Map<string, Guid>();
  if (localeCollection && internal && localeCollection.modes.length > 1) {
    localeSetGuid = alloc();
    for (const mode of localeCollection.modes)
      localeModeGuids.set(mode, guid(2, nextModeLocal++));
    nodes.push({
      guid: localeSetGuid,
      phase: "CREATED",
      parentIndex: {
        guid: internal.guid as Guid,
        position: position(10000),
      },
      type: "VARIABLE_SET",
      name: "locale",
      isPublishable: true,
      version: "1:1",
      userFacingVersion: "1:1",
      isCollectionExtendable: true,
      sortPosition: position(1),
      variableSetModes: localeCollection.modes.map((mode, index) => ({
        id: localeModeGuids.get(mode) as Guid,
        name: mode,
        sortPosition: position(index),
      })),
    });
    const baseMode = localeCollection.modes[0] as string;
    // Binding por identidade de texto normalizado: a captura quebra
    // linha por breakpoint (\n muda) e o no fiel funde spans
    // traduziveis num TEXT so (h1 hero = dois spans). Casar texto
    // base exato deixava o hero sem binding — prova real
    // 2026-12-28, editor nao mostrava variavel no hero. No de um
    // span liga na variavel dele; no fundido de varios spans liga
    // numa variavel combinada com os valores de todos os spans em
    // cada idioma. Ambiguo (mesmo texto, traducoes diferentes, ou
    // duas segmentacoes) nao liga: limitacao nomeada, sem chute.
    const normalizeText = (text: string): string =>
      text
        .replace(/\s+/g, " ")
        .replace(/\s+([,.;:!?%)\]])/g, "$1")
        .replace(/([([])\s+/g, "$1")
        .trim();
    interface LocaleVariable {
      guid: Guid;
      name: string;
      values: { [mode: string]: string };
      baseNormalized: string;
      preserveLineBreaks?: boolean;
      lineBreakBefore?: boolean;
    }
    const localeVariables: LocaleVariable[] = [];
    const variableByBaseText = new Map<string, LocaleVariable | null>();
    localeCollection.variables.forEach((variable, index) => {
      const variableGuid = alloc();
      nodes.push({
        guid: variableGuid,
        phase: "CREATED",
        parentIndex: {
          guid: internal.guid as Guid,
          position: position(10001 + index),
        },
        type: "VARIABLE",
        name: figVariableName(variable.name),
        isPublishable: true,
        version: "1:1",
        userFacingVersion: "1:1",
        sortPosition: position(index),
        variableSetID: { guid: localeSetGuid as Guid },
        variableResolvedType: "STRING",
        variableDataValues: {
          entries: localeCollection.modes.map((mode) => ({
            modeID: localeModeGuids.get(mode) as Guid,
            variableData: {
              value: {
                textValue: normalizeVariableText(
                  variable.values[mode] ?? variable.values[baseMode] ?? "",
                  variable.preserveLineBreaks,
                ),
              },
              dataType: "STRING",
              resolvedDataType: "STRING",
            },
          })),
        },
      });
      const baseText = variable.values[baseMode];
      if (baseText) {
        const entry: LocaleVariable = {
          guid: variableGuid,
          name: variable.name,
          values: variable.values,
          baseNormalized: normalizeText(baseText),
          ...(variable.preserveLineBreaks ? { preserveLineBreaks: true } : {}),
          ...(variable.lineBreakBefore ? { lineBreakBefore: true } : {}),
        };
        // Mesmo texto base em varios lugares (nav e eyebrow
        // "Projetos", "Ver projeto" em cada card) so e ambiguo
        // se as traducoes divergirem. Traducao identica em todos
        // os modes: o primeiro representa todos e o texto liga —
        // descartar duplicado deixava nav/cards em pt no EN
        // (Figma real KbNb4xgfrVvgNtcBinNgl3).
        const sameValues = (other: LocaleVariable): boolean =>
          other.preserveLineBreaks === entry.preserveLineBreaks &&
          other.lineBreakBefore === entry.lineBreakBefore &&
          localeCollection.modes.every(
            (mode) =>
              normalizeText(other.values[mode] ?? "") ===
              normalizeText(entry.values[mode] ?? ""),
          );
        const duplicate = localeVariables.some(
          (other) =>
            other.baseNormalized === entry.baseNormalized && sameValues(other),
        );
        if (!duplicate) localeVariables.push(entry);
        const existing = variableByBaseText.get(entry.baseNormalized);
        variableByBaseText.set(
          entry.baseNormalized,
          existing === undefined
            ? entry
            : existing !== null && sameValues(existing)
              ? existing
              : null,
        );
      }
    });
    // Segmentacao do texto normalizado em variaveis conhecidas, na
    // ordem, cobrindo tudo: devolve a unica segmentacao com 2+
    // partes, ou null se nenhuma ou mais de uma.
    type CombinedPart = LocaleVariable | string;
    const segmentationsOf = (normalized: string): CombinedPart[][] => {
      const found: CombinedPart[][] = [];
      const seen = new Set<string>();
      const push = (parts: CombinedPart[]): void => {
        const key = parts
          .map((part) => (typeof part === "string" ? `=${part}` : part.name))
          .join("+");
        if (seen.has(key)) return;
        seen.add(key);
        found.push(parts);
      };
      // Consome um span do inicio: separado por espaco ou colado
      // na pontuacao do span seguinte (", sem redesenhar.").
      const consume = (rest: string, base: string): string | null => {
        if (rest === base) return "";
        if (rest.startsWith(`${base} `)) return rest.slice(base.length + 1);
        if (
          rest.startsWith(base) &&
          /^[,.;:!?%)\]]/.test(rest.slice(base.length))
        )
          return rest.slice(base.length);
        return null;
      };
      const walk = (
        rest: string,
        acc: LocaleVariable[],
        minParts: number,
      ): void => {
        if (found.length > 1) return;
        if (rest === "") {
          if (acc.length >= minParts) push([...acc]);
          return;
        }
        for (const variable of localeVariables) {
          const base = variable.baseNormalized;
          if (!base) continue;
          const tail = consume(rest, base);
          if (tail !== null) walk(tail, [...acc, variable], minParts);
        }
      };
      walk(normalized, [], 2);
      if (found.length > 0) return found;
      // Linha do terminal funde prefixo/sufixo literal com span
      // traduzivel ("01 visao de produto"): literal curto nas
      // bordas entra na combinada como esta, o meio precisa
      // segmentar inteiro em variaveis conhecidas.
      const tokens = normalized.split(" ");
      for (let cut = 1; cut <= Math.min(3, tokens.length - 1); cut++) {
        const prefix = tokens.slice(0, cut).join(" ");
        const rest = tokens.slice(cut).join(" ");
        const inner: CombinedPart[][] = [];
        const walkInner = (tail: string, acc: LocaleVariable[]): void => {
          if (tail === "") {
            if (acc.length >= 1) inner.push([...acc]);
            return;
          }
          for (const variable of localeVariables) {
            const base = variable.baseNormalized;
            if (!base) continue;
            const rest = consume(tail, base);
            if (rest !== null) walkInner(rest, [...acc, variable]);
          }
        };
        walkInner(rest, []);
        for (const parts of inner) push([prefix, ...parts]);
        const suffix = tokens.slice(tokens.length - cut).join(" ");
        const head = tokens.slice(0, tokens.length - cut).join(" ");
        const innerHead: CombinedPart[][] = [];
        const walkHead = (tail: string, acc: LocaleVariable[]): void => {
          if (tail === "") {
            if (acc.length >= 1) innerHead.push([...acc]);
            return;
          }
          for (const variable of localeVariables) {
            const base = variable.baseNormalized;
            if (!base) continue;
            const rest = consume(tail, base);
            if (rest !== null) walkHead(rest, [...acc, variable]);
          }
        };
        walkHead(head, []);
        for (const parts of innerHead) push([...parts, suffix]);
      }
      return found;
    };
    const combinedByKey = new Map<string, Guid>();
    let combinedCount = 0;
    const combinedVariable = (parts: CombinedPart[]): Guid => {
      const key = parts
        .map((part) => (typeof part === "string" ? `=${part}` : part.name))
        .join("+");
      const existing = combinedByKey.get(key);
      if (existing) return existing;
      const variableGuid = alloc();
      combinedCount++;
      nodes.push({
        guid: variableGuid,
        phase: "CREATED",
        parentIndex: {
          guid: internal.guid as Guid,
          position: position(
            10001 + localeCollection.variables.length + combinedCount,
          ),
        },
        type: "VARIABLE",
        name: figVariableName(
          `${parts.find((part) => typeof part !== "string")?.name ?? "locale"}-combinada-${combinedCount}`,
        ),
        isPublishable: true,
        version: "1:1",
        userFacingVersion: "1:1",
        sortPosition: position(
          localeCollection.variables.length + combinedCount,
        ),
        variableSetID: { guid: localeSetGuid as Guid },
        variableResolvedType: "STRING",
        variableDataValues: {
          entries: localeCollection.modes.map((mode) => ({
            modeID: localeModeGuids.get(mode) as Guid,
            variableData: {
              value: {
                // Valor e conteudo, nao layout: quebra de wrap do
                // breakpoint vira espaco e spans unem com um espaco.
                // Com \n o painel do Figma colava as palavras
                // ("ideiascomplexas", prova H14lYtv1ZhHF86rrg0nA7C).
                // Span de pontuacao (", sem redesenhar.") cola no
                // anterior sem espaco, como no texto fiel fundido.
                // Excecoes sao fato tipado, nao heuristica: parte
                // preserveLineBreaks (codigo) mantem as quebras
                // internas e parte lineBreakBefore (<br>) entra
                // precedida de \n (revisao Akane, 2026-12-28).
                textValue: parts
                  .map((part, partIndex) => {
                    if (typeof part === "string")
                      return partIndex === 0 ? part : ` ${part}`;
                    const value = normalizeVariableText(
                      part.values[mode] ?? part.values[baseMode] ?? "",
                      part.preserveLineBreaks,
                    );
                    if (partIndex === 0) return value;
                    return part.lineBreakBefore ? `\n${value}` : ` ${value}`;
                  })
                  .join("")
                  .split("\n")
                  .map((line) => normalizeText(line))
                  .join("\n"),
              },
              dataType: "STRING",
              resolvedDataType: "STRING",
            },
          })),
        },
      });
      combinedByKey.set(key, variableGuid);
      return variableGuid;
    };
    // Viewport de editor/terminal reconhecido emite so as linhas
    // que cabem, cortadas na largura: o texto fiel e prefixo por
    // linha do modelo capturado, nunca igual a ele. Variavel do
    // viewport nasce desse prefixo, com o mesmo corte de linhas
    // e caracteres aplicado ao valor dos outros idiomas (linhas
    // do codigo correspondem 1:1 entre idiomas). Candidato unico
    // ou nada: ambiguo segue literal.
    const viewportByText = new Map<string, Guid>();
    let viewportCount = 0;
    const viewportVariable = (characters: string): Guid | undefined => {
      const cached = viewportByText.get(characters);
      if (cached) return cached;
      const faithfulLines = characters.split("\n");
      if (faithfulLines.length < 2) return undefined;
      const candidates = localeVariables.filter((variable) => {
        // Viewport e corte de editor/terminal: so variavel com
        // fato tipado preserveLineBreaks. Prosa com wrap capturado
        // tambem tem \n e nascia viewport preservando quebra de
        // layout (revisao Akane, 2026-12-28).
        if (!variable.preserveLineBreaks) return false;
        const baseValue = variable.values[baseMode] ?? "";
        if (!baseValue.includes("\n")) return false;
        const baseLines = baseValue.split("\n");
        if (baseLines.length < faithfulLines.length) return false;
        return faithfulLines.every((line, index) =>
          (baseLines[index] ?? "").startsWith(line),
        );
      });
      if (candidates.length !== 1) return undefined;
      const source = candidates[0] as LocaleVariable;
      const variableGuid = alloc();
      viewportCount++;
      nodes.push({
        guid: variableGuid,
        phase: "CREATED",
        parentIndex: {
          guid: internal.guid as Guid,
          position: position(
            20001 + localeCollection.variables.length + viewportCount,
          ),
        },
        type: "VARIABLE",
        name: figVariableName(`${source.name}-viewport-${viewportCount}`),
        isPublishable: true,
        version: "1:1",
        userFacingVersion: "1:1",
        sortPosition: position(
          localeCollection.variables.length + combinedCount + viewportCount,
        ),
        variableSetID: { guid: localeSetGuid as Guid },
        variableResolvedType: "STRING",
        variableDataValues: {
          entries: localeCollection.modes.map((mode) => {
            const value = source.values[mode] ?? source.values[baseMode] ?? "";
            const lines = value.split("\n");
            const cut =
              mode === baseMode
                ? characters
                : faithfulLines
                    .map((line, index) =>
                      (lines[index] ?? "").slice(0, line.length),
                    )
                    .join("\n");
            return {
              modeID: localeModeGuids.get(mode) as Guid,
              variableData: {
                value: { textValue: cut },
                dataType: "STRING",
                resolvedDataType: "STRING",
              },
            };
          }),
        },
      });
      viewportByText.set(characters, variableGuid);
      return variableGuid;
    };
    let bound = 0;
    let boundCombined = 0;
    for (const node of nodes) {
      if (node.type !== "TEXT") continue;
      if (String(node.name).startsWith("label/")) continue;
      const characters = (node.textData as NodeRecord | undefined)?.characters;
      if (typeof characters !== "string") continue;
      const normalized = normalizeText(characters);
      if (!normalized) continue;
      let variableGuid = variableByBaseText.get(normalized)?.guid;
      if (!variableGuid) {
        const segmentations = segmentationsOf(normalized);
        if (segmentations.length === 1) {
          variableGuid = combinedVariable(segmentations[0] as CombinedPart[]);
          boundCombined++;
        }
      }
      if (!variableGuid) variableGuid = viewportVariable(characters);
      if (!variableGuid) continue;
      node.parameterConsumptionMap = {
        entries: [
          {
            variableField: "TEXT_DATA",
            variableData: {
              value: { alias: { guid: variableGuid } },
              dataType: "ALIAS",
              resolvedDataType: "STRING",
            },
          },
        ],
      };
      bound++;
    }
    limitations.push(
      `locale: colecao ${localeCollection.modes.join("/")} com ${localeCollection.variables.length} variaveis (+${combinedCount} combinadas de spans fundidos) e binding em ${bound} textos fieis (${boundCombined} combinados) por texto normalizado; texto ambiguo ou sem par segue literal`,
    );
  }

  // --- Playground fiel -> component set com variante por aba ---
  const playground = plan.components.find(
    (component) => component.name === "Playground",
  );
  const symbol = nodes.find(
    (node) => node.type === "SYMBOL" && node.name === "Playground",
  );
  const variantNames =
    playground?.variants.map((variant) => variant.name) ?? [];
  if (symbol && variantNames.length > 1) {
    // Painel/barra podem morar num wrapper (Tabs.Root do Radix
    // renderiza div sem classe): busca na subarvore, sem entrar
    // em painel aninhado.
    const panelsOf = (root: NodeRecord): NodeRecord[] => {
      const found: NodeRecord[] = [];
      const walk = (node: NodeRecord): void => {
        for (const child of childrenOf(node)) {
          if (String(child.name).includes("tab-painel")) found.push(child);
          else walk(child);
        }
      };
      walk(root);
      return found;
    };
    const tabsBarOf = (root: NodeRecord): NodeRecord | undefined =>
      subtreeOf(root).find((node) => String(node.name).includes(".tabs"));
    const panels = panelsOf(symbol);
    const tabsBar = tabsBarOf(symbol);
    if (panels.length !== variantNames.length || !tabsBar) {
      limitations.push(
        `Playground sem component set: ${panels.length} paineis fieis pra ${variantNames.length} variantes do plano (ou sem barra de abas) — nao invento variante sem painel real`,
      );
    } else {
      const symbolSize = symbol.size as { x: number; y: number };
      const symbolTransform = symbol.transform as FigTransform;
      const propDefId = alloc();
      // Bruno, 2026-12-29: cada aba e o componente, nao a secao
      // inteira. A variante contem a barra de abas (destaque e
      // hotspot do clique moram nela) e SO o painel da aba —
      // sem eyebrow/h2/descricao duplicados e sem os outros
      // paineis ocultos dentro, que desenhavam elementos extras
      // no topo da variante no Figma real. A secao vira frame
      // em auto layout na pagina, com a instancia dentro.
      const absoluteWithin = (
        node: NodeRecord,
        root: NodeRecord,
      ): { x: number; y: number } => {
        let x = 0;
        let y = 0;
        let current: NodeRecord | undefined = node;
        while (current && current !== root) {
          const transform = current.transform as FigTransform | undefined;
          x += transform?.m02 ?? 0;
          y += transform?.m12 ?? 0;
          const parentGuid = (current.parentIndex as NodeRecord | undefined)
            ?.guid as Guid | undefined;
          current = parentGuid
            ? nodes.find(
                (entry) =>
                  guidKeyOf(entry.guid as Guid) === guidKeyOf(parentGuid),
              )
            : undefined;
        }
        return { x, y };
      };
      const tabsAt = absoluteWithin(tabsBar, symbol);
      const tabsSize = tabsBar.size as { x: number; y: number };
      const visiblePanel = panels.find((panel) => panel.visible !== false);
      const modelPanel = visiblePanel ?? panels[0];
      const panelAt = modelPanel
        ? absoluteWithin(modelPanel, symbol)
        : { x: 0, y: tabsAt.y + tabsSize.y };
      const panelGap = Math.max(0, panelAt.y - (tabsAt.y + tabsSize.y));
      const modelPanelHeight = modelPanel
        ? (modelPanel.size as { x: number; y: number }).y
        : symbolSize.y;
      const modelPanelWidth = modelPanel
        ? (modelPanel.size as { x: number; y: number }).x
        : symbolSize.x;
      // Teto de sanidade (Akane): painel com altura capturada
      // errada nao estica o absurdo — ate 2x o painel modelo,
      // acima corta no teto com limitacao nomeada.
      const panelHeightCeiling = modelPanelHeight * 2;
      const sanePanelHeights = panels.map((panel, index) => {
        const height = (panel.size as { x: number; y: number }).y;
        if (height <= panelHeightCeiling) return height;
        limitations.push(
          `painel ${variantNames[index] ?? index} do Playground com altura capturada ${Math.round(height)}px acima do teto de sanidade ${Math.round(panelHeightCeiling)}px (2x o painel modelo ${Math.round(modelPanelHeight)}px): variante cortada no teto, altura capturada nao confiavel`,
        );
        return panelHeightCeiling;
      });
      const variantHeights = sanePanelHeights.map(
        (height) => tabsSize.y + panelGap + height,
      );
      const tallestVariantHeight = Math.max(...variantHeights);
      const wrap = variantWrap(
        variantHeights.map((height) => ({ width: symbolSize.x, height })),
      );
      const groupHeight = wrap.setHeight;
      const group: NodeRecord = {
        ...JSON.parse(JSON.stringify(symbol)),
        guid: alloc(),
        type: "FRAME",
        name: "Playground",
        size: { x: wrap.setWidth, y: groupHeight },
        fillPaints: [],
        ...STATE_GROUP_STROKE,
        isStateGroup: true,
        componentPropDefs: [variantPropDef(propDefId, "tab")],
        stateGroupPropertyValueOrders: [
          { property: "tab", values: [...variantNames] },
        ],
      };
      for (const field of Object.keys(group))
        if (field.startsWith("stack")) delete group[field];
      delete group.isSymbolPublishable;
      group.isPublishable = true;
      group.frameMaskDisabled = false;
      group.version = "1:1";
      group.userFacingVersion = "1:1";
      nodes.push(group);
      const extraHeight = groupHeight - symbolSize.y;
      const canvasGuid = (symbol.parentIndex as NodeRecord).guid as Guid;
      for (const node of nodes) {
        if (node === group || node === symbol) continue;
        const parent = node.parentIndex as NodeRecord | undefined;
        if (!parent || guidKeyOf(parent.guid as Guid) !== guidKeyOf(canvasGuid))
          continue;
        const transform = node.transform as FigTransform | undefined;
        if (transform && transform.m12 > symbolTransform.m12)
          transform.m12 += extraHeight;
      }

      const originalSubtree = subtreeOf(symbol);
      // Template da secao antes de podar a variante inicial: a
      // instancia na pagina expande pra frame da secao com o
      // heading capturado e a instancia da aba dentro.
      const sectionTemplate = JSON.parse(
        JSON.stringify(originalSubtree),
      ) as NodeRecord[];
      const sectionInstances = nodes.filter(
        (node) =>
          node.type === "INSTANCE" &&
          guidKeyOf(
            ((node.symbolData as NodeRecord | undefined)?.symbolID as Guid) ??
              guid(0, 0),
          ) === guidKeyOf(symbol.guid as Guid),
      );
      // Destaque da aba no modelo: ativo contra inativos. Cada
      // variante reaplica ativo na propria aba antes dos
      // hotspots clonarem o rotulo.
      const modelButtons = childrenOf(tabsBar).filter(
        (node) => node.type === "FRAME" || node.type === "TEXT",
      );
      const activeButtonIndex = Math.max(
        0,
        panels.findIndex((panel) => panel.visible !== false),
      );
      const tabStyleOf = (button: NodeRecord | undefined) => {
        if (!button) return undefined;
        const label = subtreeOf(button).find(
          (node) => node.type === "TEXT" && node.visible !== false,
        );
        const cloneField = <T>(value: T | undefined): T | undefined =>
          value === undefined
            ? undefined
            : (JSON.parse(JSON.stringify(value)) as T);
        return {
          buttonFill: cloneField(button.fillPaints),
          buttonStroke: cloneField(button.strokePaints),
          buttonEffects: cloneField(button.effects),
          labelFill: cloneField(label?.fillPaints),
        };
      };
      const activeTabStyle = tabStyleOf(modelButtons[activeButtonIndex]);
      const inactiveTabStyle = tabStyleOf(
        modelButtons.find((_, index) => index !== activeButtonIndex),
      );
      const variantSymbols: NodeRecord[] = [];

      variantNames.forEach((variantName, variantIndex) => {
        let variantSymbol: NodeRecord;
        let variantTabsBar: NodeRecord;
        let variantPanel: NodeRecord;
        if (variantIndex === 0) {
          variantSymbol = symbol;
          variantTabsBar = tabsBar;
          variantPanel = panels[0] as NodeRecord;
          // Poda a secao: fica raiz + barra + painel da aba.
          const keep = new Set<NodeRecord>([
            variantSymbol,
            ...subtreeOf(variantTabsBar),
            ...subtreeOf(variantPanel),
          ]);
          for (let index = nodes.length - 1; index >= 0; index--) {
            const node = nodes[index] as NodeRecord;
            if (originalSubtree.includes(node) && !keep.has(node))
              nodes.splice(index, 1);
          }
        } else {
          const remap = new Map<string, Guid>();
          const clones = originalSubtree.map((node) => {
            const clone = JSON.parse(JSON.stringify(node)) as NodeRecord;
            const newGuid = alloc();
            remap.set(guidKeyOf(node.guid as Guid), newGuid);
            clone.guid = newGuid;
            return clone;
          });
          clones.forEach((clone, index) => {
            const original = originalSubtree[index] as NodeRecord;
            const parent = original.parentIndex as NodeRecord | undefined;
            if (parent) {
              const mapped = remap.get(guidKeyOf(parent.guid as Guid));
              clone.parentIndex = {
                guid: mapped ?? (parent.guid as Guid),
                position: parent.position as string,
              };
            }
          });
          variantSymbol = clones[0] as NodeRecord;
          const cloneOf = (original: NodeRecord): NodeRecord =>
            clones[originalSubtree.indexOf(original)] as NodeRecord;
          variantTabsBar = cloneOf(tabsBar);
          variantPanel = cloneOf(panels[variantIndex] as NodeRecord);
          // subtreeOf le de nodes; clones ainda fora dela, entao
          // a subarvore do clone se monta pelo parentIndex local.
          const localSubtree = (root: NodeRecord): NodeRecord[] => {
            const out: NodeRecord[] = [];
            const walk = (entry: NodeRecord): void => {
              out.push(entry);
              for (const clone of clones)
                if (
                  clone.parentIndex &&
                  guidKeyOf((clone.parentIndex as NodeRecord).guid as Guid) ===
                    guidKeyOf(entry.guid as Guid)
                )
                  walk(clone);
            };
            walk(root);
            return out;
          };
          const kept = new Set<NodeRecord>([
            variantSymbol,
            ...localSubtree(variantTabsBar),
            ...localSubtree(variantPanel),
          ]);
          nodes.push(...clones.filter((clone) => kept.has(clone)));
        }
        variantSymbol.parentIndex = {
          guid: group.guid as Guid,
          position: position(variantIndex),
        };
        variantSymbol.name = `tab=${variantName}`;
        const wrapPosition = wrap.positions[variantIndex] as {
          x: number;
          y: number;
        };
        variantSymbol.transform = translation(wrapPosition.x, wrapPosition.y);
        delete variantSymbol.stackChildAlignSelf;
        delete variantSymbol.stackChildPrimaryGrow;
        delete variantSymbol.stackPositioning;
        variantSymbol.size = {
          x: symbolSize.x,
          y: variantHeights[variantIndex] as number,
        };
        variantSymbol.variantPropSpecs = [{ propDefId, value: variantName }];
        delete variantSymbol.isPublishable;
        variantSymbol.isSymbolPublishable = true;
        variantSymbol.userFacingVersion = "1:1";
        variantSymbol.sharedSymbolVersion = "1:1";
        // Raiz da variante em auto layout vertical: barra e
        // painel em fluxo, nessa ordem de camada. Hotspot nasce
        // depois ABSOLUTE fora do fluxo.
        Object.assign(variantSymbol, {
          stackMode: "VERTICAL",
          stackWrap: "NO_WRAP",
          stackSpacing: panelGap,
          stackHorizontalPadding: Math.min(tabsAt.x, panelAt.x),
          stackVerticalPadding: 0,
          stackPaddingRight: 0,
          stackPaddingBottom: 0,
          stackPrimarySizing: "RESIZE_TO_FIT",
          stackCounterSizing: "FIXED",
          stackPrimaryAlignItems: "MIN",
          stackCounterAlignItems: "MIN",
          stackCounterAlignContent: "AUTO",
          stackLayoutVersion: 1,
        });
        variantSymbols.push(variantSymbol);

        variantTabsBar.parentIndex = {
          guid: variantSymbol.guid as Guid,
          position: position(0),
        };
        variantTabsBar.transform = translation(tabsAt.x, 0);
        variantTabsBar.visible = true;
        delete variantTabsBar.stackPositioning;
        delete variantTabsBar.stackChildAlignSelf;
        delete variantTabsBar.stackChildPrimaryGrow;

        // Painel da aba: unico na variante, visivel com a
        // geometria do painel modelo. Descendente capturado
        // oculto por ancestral liga junto (senao o miolo
        // esvazia, inclusive a previa do markdown); overlay
        // nativo (datalist) nunca liga, pela tag tipada.
        const ownSize = variantPanel.size as { x: number; y: number };
        variantPanel.parentIndex = {
          guid: variantSymbol.guid as Guid,
          position: position(1),
        };
        variantPanel.transform = translation(panelAt.x, tabsSize.y + panelGap);
        variantPanel.size = {
          x: modelPanelWidth,
          y: sanePanelHeights[variantIndex] as number,
        };
        variantPanel.visible = true;
        delete variantPanel.stackPositioning;
        delete variantPanel.stackChildAlignSelf;
        delete variantPanel.stackChildPrimaryGrow;
        const descendants = subtreeOf(variantPanel);
        const nativeOverlay = new Set<NodeRecord>();
        for (const descendant of descendants) {
          if (descendant.sourceTag === "datalist")
            for (const entry of subtreeOf(descendant)) nativeOverlay.add(entry);
        }
        const scaleX = ownSize.x > 0 ? modelPanelWidth / ownSize.x : 1;
        for (const descendant of descendants) {
          descendant.visible = !nativeOverlay.has(descendant);
          if (descendant === variantPanel) continue;
          if (Math.abs(scaleX - 1) > 0.01) {
            const transform = descendant.transform as FigTransform | undefined;
            if (transform) transform.m02 *= scaleX;
            const size = descendant.size as
              | { x: number; y: number }
              | undefined;
            if (size) size.x *= scaleX;
          }
        }
        variantPanel.visible = true;
        // Respiro de rotulo curto com letter-spacing colado na
        // borda do pai, como no emissor fiel.
        for (const descendant of descendants) {
          if (descendant.type !== "TEXT") continue;
          const characters = (descendant.textData as NodeRecord | undefined)
            ?.characters;
          if (typeof characters !== "string") continue;
          const trimmed = characters.trim();
          if (!trimmed || trimmed.length > 12 || trimmed.includes("\n"))
            continue;
          const spacing = (descendant.letterSpacing as NodeRecord | undefined)
            ?.value;
          if (typeof spacing !== "number" || spacing <= 0) continue;
          const transform = descendant.transform as FigTransform | undefined;
          if (!transform || transform.m02 < 0 || transform.m02 >= 2) continue;
          const parentGuid = (descendant.parentIndex as NodeRecord | undefined)
            ?.guid as Guid | undefined;
          const parent = parentGuid
            ? nodes.find(
                (entry) =>
                  guidKeyOf(entry.guid as Guid) === guidKeyOf(parentGuid),
              )
            : undefined;
          if (!parent || parent.name === descendant.name) continue;
          transform.m02 += 2;
        }
        // Destaque na aba da variante, inativo nas outras.
        if (activeTabStyle && inactiveTabStyle) {
          const buttons = childrenOf(variantTabsBar).filter(
            (node) => node.type === "FRAME" || node.type === "TEXT",
          );
          buttons.forEach((button, buttonIndex) => {
            const style =
              buttonIndex === variantIndex ? activeTabStyle : inactiveTabStyle;
            const cloneField = <T>(value: T): T =>
              JSON.parse(JSON.stringify(value)) as T;
            if (style.buttonFill === undefined) delete button.fillPaints;
            else button.fillPaints = cloneField(style.buttonFill);
            if (style.buttonStroke === undefined) delete button.strokePaints;
            else button.strokePaints = cloneField(style.buttonStroke);
            if (style.buttonEffects === undefined) delete button.effects;
            else button.effects = cloneField(style.buttonEffects);
            const label = subtreeOf(button).find(
              (node) => node.type === "TEXT" && node.visible !== false,
            );
            if (label === button) {
              if (style.labelFill === undefined) delete button.fillPaints;
              else button.fillPaints = cloneField(style.labelFill);
            } else if (label) {
              if (style.labelFill === undefined) delete label.fillPaints;
              else label.fillPaints = cloneField(style.labelFill);
            }
          });
        }
      });

      // Override da instancia nasceu contra o simbolo da secao:
      // a variante ja codifica painel/destaque e a instancia
      // nativa nasce com symbolOverrides vazio.
      for (const instance of sectionInstances) {
        const symbolData = instance.symbolData as NodeRecord;
        symbolData.symbolOverrides = [];
      }
      limitations.push(
        "Playground: variante e a aba (barra + painel dela, sem heading nem paineis ocultos), secao como frame em auto layout com a instancia dentro; clique provado so no Figma real desta emissao",
      );

      // Secao na pagina: frame em auto layout com o heading
      // capturado e a instancia da aba na altura da variante
      // mais alta, empurrando o conteudo abaixo pra troca de
      // aba nao cobrir a secao seguinte (delta tipado).
      {
        const parentOf = (node: NodeRecord): NodeRecord | undefined => {
          const parentGuid = (node.parentIndex as NodeRecord | undefined)
            ?.guid as Guid | undefined;
          return parentGuid
            ? nodes.find(
                (entry) =>
                  guidKeyOf(entry.guid as Guid) === guidKeyOf(parentGuid),
              )
            : undefined;
        };
        const templateRoot = sectionTemplate[0] as NodeRecord;
        const templateChildren = sectionTemplate.filter(
          (node) =>
            node.parentIndex &&
            guidKeyOf((node.parentIndex as NodeRecord).guid as Guid) ===
              guidKeyOf(templateRoot.guid as Guid),
        );
        const templateSubtree = (root: NodeRecord): NodeRecord[] => {
          const out: NodeRecord[] = [];
          const walk = (entry: NodeRecord): void => {
            out.push(entry);
            for (const node of sectionTemplate)
              if (
                node.parentIndex &&
                guidKeyOf((node.parentIndex as NodeRecord).guid as Guid) ===
                  guidKeyOf(entry.guid as Guid)
              )
                walk(node);
          };
          walk(root);
          return out;
        };
        const containsTabsOrPanel = (root: NodeRecord): boolean =>
          templateSubtree(root).some(
            (node) =>
              String(node.name).includes(".tabs") ||
              String(node.name).includes("tab-painel"),
          );
        // No simbolo, wrapper margin de heading nasce vazio ao
        // lado do conteudo (transform do conteudo e relativo ao
        // wrapper): ele e o espacador que posiciona o proximo
        // filho, nao um item de fluxo proprio.
        const headingChildren: NodeRecord[] = [];
        const headingOffsetY = new Map<NodeRecord, number>();
        let spacerY: number | undefined;
        for (const child of templateChildren) {
          if (containsTabsOrPanel(child)) continue;
          if (child.name === "margin" && templateSubtree(child).length === 1) {
            spacerY = (child.transform as FigTransform).m12;
            continue;
          }
          headingChildren.push(child);
          const childY = (child.transform as FigTransform).m12;
          if (spacerY !== undefined && childY < spacerY)
            headingOffsetY.set(child, spacerY);
          spacerY = undefined;
        }
        for (const instance of sectionInstances) {
          const instanceSize = instance.size as
            | { x: number; y: number }
            | undefined;
          const instanceTransform = instance.transform as
            | FigTransform
            | undefined;
          if (!instanceSize || !instanceTransform) continue;
          const sectionHeight = tabsAt.y + tallestVariantHeight;
          const delta = sectionHeight - instanceSize.y;
          const section: NodeRecord = {
            ...JSON.parse(JSON.stringify(templateRoot)),
            guid: alloc(),
            type: "FRAME",
            name: "section#playground.secao.playground",
            parentIndex: instance.parentIndex as {
              guid: Guid;
              position: string;
            },
            transform: JSON.parse(JSON.stringify(instanceTransform)),
            size: { x: instanceSize.x, y: sectionHeight },
          };
          delete section.variantPropSpecs;
          delete section.isSymbolPublishable;
          delete section.isPublishable;
          delete section.symbolData;
          nodes.push(section);
          // Heading clonado do template, na geometria capturada.
          const headingClones: NodeRecord[] = [];
          for (const child of headingChildren) {
            const remap = new Map<string, Guid>();
            const clones = templateSubtree(child).map((node) => {
              const clone = JSON.parse(JSON.stringify(node)) as NodeRecord;
              const newGuid = alloc();
              remap.set(guidKeyOf(node.guid as Guid), newGuid);
              clone.guid = newGuid;
              return clone;
            });
            clones.forEach((clone, index) => {
              const original = templateSubtree(child)[index] as NodeRecord;
              const parent = original.parentIndex as NodeRecord | undefined;
              if (parent) {
                const mapped = remap.get(guidKeyOf(parent.guid as Guid));
                clone.parentIndex = {
                  guid: mapped ?? (section.guid as Guid),
                  position: parent.position as string,
                };
              }
            });
            nodes.push(...clones);
            const headingClone = clones[0] as NodeRecord;
            const offsetY = headingOffsetY.get(child);
            if (offsetY !== undefined) {
              const transform = headingClone.transform as FigTransform;
              headingClone.transform = {
                ...transform,
                m12: transform.m12 + offsetY,
              };
            }
            headingClones.push(headingClone);
          }
          // Fluxo da secao: heading visivel + instancia, ordem
          // de camada = ordem visual; fora do fluxo (border-top)
          // ABSOLUTE com posicao exata.
          const flow = [
            ...headingClones.filter(
              (node) => node.visible !== false && node.name !== "border-top",
            ),
            instance,
          ].sort(
            (a, b) =>
              (a === instance
                ? tabsAt.y
                : ((a.transform as FigTransform).m12 ?? 0)) -
              (b === instance
                ? tabsAt.y
                : ((b.transform as FigTransform).m12 ?? 0)),
          );
          const flowY = (node: NodeRecord): number =>
            node === instance
              ? tabsAt.y
              : ((node.transform as FigTransform).m12 ?? 0);
          const flowHeight = (node: NodeRecord): number =>
            node === instance
              ? tallestVariantHeight
              : (node.size as { y: number }).y;
          const gaps = flow
            .slice(1)
            .map(
              (node, index) =>
                flowY(node) -
                (flowY(flow[index] as NodeRecord) +
                  flowHeight(flow[index] as NodeRecord)),
            );
          const spacing = gaps.length ? Math.max(0, Math.min(...gaps)) : 0;
          const rootFlow = flow.map((child, index) => {
            const extra =
              index === 0
                ? 0
                : Math.max(0, (gaps[index - 1] as number) - spacing);
            const childX =
              child === instance
                ? 0
                : ((child.transform as FigTransform).m02 ?? 0);
            if (extra <= 1.6 && childX <= 0) return child;
            const wrapper: NodeRecord = {
              guid: alloc(),
              phase: "CREATED",
              parentIndex: {
                guid: section.guid as Guid,
                position: position(index),
              },
              type: "FRAME",
              name: "margin",
              visible: true,
              locked: false,
              opacity: 1,
              blendMode: "NORMAL",
              size: {
                x: instanceSize.x,
                y: flowHeight(child) + extra,
              },
              transform: translation(0, flowY(child) - extra),
              fillPaints: [],
              strokePaints: [],
              frameMaskDisabled: true,
              stackMode: "VERTICAL",
              stackWrap: "NO_WRAP",
              stackSpacing: 0,
              stackHorizontalPadding: childX,
              stackVerticalPadding: extra,
              stackPaddingRight: 0,
              stackPaddingBottom: 0,
              stackPrimarySizing: "RESIZE_TO_FIT",
              stackCounterSizing: "FIXED",
              stackPrimaryAlignItems: "MIN",
              stackCounterAlignItems: "MIN",
              stackCounterAlignContent: "AUTO",
              stackLayoutVersion: 1,
            };
            nodes.push(wrapper);
            child.parentIndex = {
              guid: wrapper.guid as Guid,
              position: position(0),
            };
            child.transform = translation(childX, extra);
            delete child.stackPositioning;
            delete child.stackChildAlignSelf;
            delete child.stackChildPrimaryGrow;
            return wrapper;
          });
          rootFlow.forEach((child, index) => {
            child.parentIndex = {
              guid: section.guid as Guid,
              position: position(index),
            };
            delete child.stackPositioning;
            delete child.stackChildAlignSelf;
            delete child.stackChildPrimaryGrow;
          });
          headingClones
            .filter((node) => !flow.includes(node))
            .forEach((child, index) => {
              child.parentIndex = {
                guid: section.guid as Guid,
                position: position(rootFlow.length + index),
              };
              child.stackPositioning = "ABSOLUTE";
            });
          instance.size = { x: symbolSize.x, y: tallestVariantHeight };
          if (!flow.includes(instance)) {
            instance.parentIndex = {
              guid: section.guid as Guid,
              position: position(rootFlow.length - 1),
            };
            instance.transform = translation(0, tabsAt.y);
          }
          delete instance.stackPositioning;
          delete instance.stackChildAlignSelf;
          delete instance.stackChildPrimaryGrow;
          Object.assign(section, {
            stackMode: "VERTICAL",
            stackWrap: "NO_WRAP",
            stackSpacing: spacing,
            stackHorizontalPadding: 0,
            stackVerticalPadding: flow.length
              ? flowY(flow[0] as NodeRecord)
              : 0,
            stackPaddingRight: 0,
            stackPaddingBottom: 0,
            stackPrimarySizing: "RESIZE_TO_FIT",
            stackCounterSizing: "FIXED",
            stackPrimaryAlignItems: "MIN",
            stackCounterAlignItems: "MIN",
            stackCounterAlignContent: "AUTO",
            stackLayoutVersion: 1,
          });
          if (delta <= 0) continue;
          {
            let frame: NodeRecord | undefined = section;
            while (frame) {
              const parent = parentOf(frame);
              if (!parent || parent.type === "CANVAS") break;
              frame = parent;
            }
            const breakpoint = String(frame?.name ?? "").match(
              / (mobile|tablet|pc)$/,
            )?.[1] as PageBreakpoint | undefined;
            if (breakpoint)
              intentionalDeltas.push({
                kind: "uniform-variant-height",
                componentName: "Playground",
                breakpoint,
                deltaPx: delta,
              });
            else
              limitations.push(
                `Playground: secao com delta pra altura da variante mais alta ${Math.round(delta)}px fora de frame mobile/tablet/pc (${String(frame?.name ?? "?")}): delta nao declarado, comparador cobra o reference puro`,
              );
          }
          let current: NodeRecord | undefined = section;
          while (current) {
            const parent = parentOf(current);
            if (!parent || parent.type === "CANVAS") break;
            const currentY =
              (current.transform as FigTransform | undefined)?.m12 ?? 0;
            for (const sibling of childrenOf(parent)) {
              if (sibling === current) continue;
              const transform = sibling.transform as FigTransform | undefined;
              if (transform && transform.m12 > currentY) transform.m12 += delta;
            }
            const parentSize = parent.size as
              | { x: number; y: number }
              | undefined;
            if (parentSize)
              parent.size = { x: parentSize.x, y: parentSize.y + delta };
            current = parent;
          }
        }
      }

      // Reactions em hotspot TEXT direto no simbolo da
      // variante, como o BOTAO interno do experimento ampliado
      // nativo: TEXT com fill opaco visivel, filho direto do
      // SYMBOL, troca nos dois sentidos. Reaction aninhada em
      // div.tabs>button>TEXT nao trocou (d22e45f, 8f59b38) e
      // hotspot FRAME com fill 0% direto no simbolo tambem nao
      // (d08cb5c, arquivo 5eolxDFlT8phLwtdyQiH4G: interaction
      // presente no componente e na instancia, clique na
      // apresentacao nao troca) — quadro transparente nao
      // recebe clique de prototipo. Alvo provado e o TEXT:
      // clone fiel do rotulo real (mesmos caracteres, fonte e
      // fill, sobre o rotulo) no topo da variante.
      const tabTimings = new Set<string>();
      variantNames.forEach((fromName, fromIndex) => {
        const variantSymbol = variantSymbols[fromIndex] as NodeRecord;
        const bar = tabsBarOf(variantSymbol);
        if (!bar) return;
        const buttons = childrenOf(bar).filter(
          (node) => node.type === "FRAME" || node.type === "TEXT",
        );
        buttons.forEach((button, buttonIndex) => {
          const toName = variantNames[buttonIndex];
          if (!toName || toName === fromName) return;
          const interaction = plan.interactions.find(
            (
              entry,
            ): entry is Extract<Interaction, { type: "change-variant" }> =>
              entry.type === "change-variant" &&
              entry.from === fromName &&
              entry.to === toName,
          );
          if (!interaction) return;
          // Timing decide so o Smart Animate; sem timing provado
          // a troca nasce plain. Acoplar a existencia do hotspot
          // a duracao matou a aba no .fig gerado sem cssSources
          // (2026-12-29: tema/EN trocavam, aba nao).
          if (interaction.durationMs !== undefined)
            tabTimings.add(
              `${interaction.durationMs}ms ${interaction.easing ?? "ease"}`,
            );
          else tabTimings.add("plain sem timing provado");
          const label = subtreeOf(button).find(
            (node) =>
              node.type === "TEXT" &&
              node.visible !== false &&
              typeof (node.textData as NodeRecord | undefined)?.characters ===
                "string" &&
              String((node.textData as NodeRecord).characters).trim().length >
                0,
          );
          if (!label) return;
          const at = absoluteWithin(label, variantSymbol);
          const labelTransform = label.transform as FigTransform | undefined;
          const hotspot = JSON.parse(JSON.stringify(label)) as NodeRecord;
          delete hotspot.prototypeInteractions;
          delete hotspot.componentPropAssignments;
          delete hotspot.derivedSymbolData;
          delete hotspot.symbolData;
          // Clone do rotulo herda campos de filho de auto layout
          // do botao; hotspot flutua sobre o rotulo direto no
          // simbolo, cuja raiz agora e auto layout VERTICAL:
          // sem ABSOLUTE ele vira item de fluxo e o relayout da
          // instancia tira a reaction de cima do rotulo (aba
          // morta no Figma real 2026-12-29 apos bf73563). Fora
          // do fluxo e ABSOLUTE com posicao exata, como o
          // controle flutuante do PDF; se a raiz nao ligar auto
          // layout, stripOrphanStackFields remove o campo orfao.
          delete hotspot.stackChildPrimaryGrow;
          delete hotspot.stackChildAlignSelf;
          hotspot.stackPositioning = "ABSOLUTE";
          nodes.push({
            ...hotspot,
            guid: alloc(),
            phase: "CREATED",
            parentIndex: {
              guid: variantSymbol.guid as Guid,
              position: position(1000 + buttonIndex),
            },
            type: "TEXT",
            name: `tab-hotspot-${toName}`,
            visible: true,
            locked: false,
            opacity: 1,
            // Constraints herdadas do rotulo clonado (MIN/MIN),
            // nunca SCALE forcado: o TEXT do experimento nativo
            // era o proprio rotulo, com instancia do tamanho
            // exato do simbolo. Aqui o hotspot mora sobre um
            // rotulo MIN e a instancia reserva a altura da
            // variante mais alta (1059 contra 828 do tab=editor
            // no bundle real); SCALE escalava a posicao do
            // hotspot dentro da instancia esticada (~78px pra
            // baixo do rotulo), sobrepondo rotulos e tirando a
            // reaction de cima do clique (Figma real
            // 2026-12-29). Clone fiel so coincide com o rotulo
            // sob qualquer tamanho de instancia se as
            // constraints forem as mesmas.
            autoRename: true,
            transform: {
              m00: labelTransform?.m00 ?? 1,
              m01: labelTransform?.m01 ?? 0,
              m02: at.x,
              m10: labelTransform?.m10 ?? 0,
              m11: labelTransform?.m11 ?? 1,
              m12: at.y,
            },
            prototypeInteractions: [
              {
                id: alloc(),
                isDeleted: false,
                stateManagementVersion: 1,
                event: { interactionType: "ON_CLICK" },
                actions: [
                  {
                    connectionType: "INTERNAL_NODE",
                    navigationType: "SWAP_STATE",
                    transitionNodeID: variantSymbols[buttonIndex]?.guid as Guid,
                    ...(interaction.durationMs !== undefined
                      ? {
                          transitionType: "SMART_ANIMATE",
                          transitionDuration: interaction.durationMs / 1000,
                          easingType: easingTypeOf(interaction.easing),
                          easingFunction: easingFunctionOf(interaction.easing),
                        }
                      : {}),
                  },
                ],
              },
            ],
          });
        });
      });

      // Instancia existente ja aponta pra variante inicial pelo
      // symbolID; assignment de texto pra definicao VARIANT nao
      // existe no formato real e prendia a troca de aba.
      limitations.push(
        `Playground: component set fiel com ${variantNames.length} variantes (${variantNames.join(", ")}), painel real por aba com descendentes visiveis, geometria escalada pra largura do painel modelo e destaque na aba da variante`,
      );
      if (tabTimings.size > 0)
        limitations.push(
          `Playground: hotspot TEXT do rotulo direto no simbolo (alvo do botao interno nativo; quadro transparente nao recebe clique) ABSOLUTE fora do fluxo da raiz em auto layout, troca de aba ${tabTimings.has("plain sem timing provado") ? "plain sem timing provado" : `com Smart Animate do timing do CSS: ${[...tabTimings].join(", ")}`}; clique na instancia segue prova no Figma real`,
        );
    }
  }

  // --- Reactions nos botoes reais de tema/idioma ---
  const themeSet = nodes.find(
    (node) => node.type === "VARIABLE_SET" && node.name === "Theme",
  );
  const themeModes = Array.isArray(themeSet?.variableSetModes)
    ? (themeSet.variableSetModes as NodeRecord[])
    : [];
  const lightMode = themeModes.find((mode) => mode.name === "Claro");
  const darkMode = themeModes.find((mode) => mode.name === "Escuro");
  // Toggle de tema: bool na colecao Theme cujo valor por mode
  // diz o tema vigente (Escuro=false, Claro=true) e condicional
  // nativo no botao real — se is-light, volta pro Escuro; senao
  // (else sem condition), vai pro Claro. Action so pra Claro
  // prendia no Claro no Figma real (2026-12-28).
  let isLightGuid: Guid | null = null;
  if (themeSet && lightMode && darkMode && internal) {
    isLightGuid = alloc();
    nodes.push({
      guid: isLightGuid,
      phase: "CREATED",
      parentIndex: {
        guid: internal.guid as Guid,
        position: position(20000),
      },
      type: "VARIABLE",
      name: "theme/is-light",
      isPublishable: true,
      version: "1:1",
      userFacingVersion: "1:1",
      sortPosition: position(20000),
      variableSetID: { guid: themeSet.guid as Guid },
      variableResolvedType: "BOOLEAN",
      variableDataValues: {
        entries: themeModes.map((mode) => ({
          modeID: mode.id as Guid,
          variableData: {
            value: { boolValue: mode.name === "Claro" },
            dataType: "BOOLEAN",
            resolvedDataType: "BOOLEAN",
          },
        })),
      },
    });
  }
  const themeToggleReaction = (): NodeRecord | null => {
    if (!themeSet || !lightMode || !darkMode || !isLightGuid) return null;
    const setMode = (mode: NodeRecord): NodeRecord => ({
      connectionType: "SET_VARIABLE_MODE",
      targetVariableSetID: { guid: themeSet.guid as Guid },
      targetVariableModeID: mode.id as Guid,
    });
    return {
      id: alloc(),
      isDeleted: false,
      stateManagementVersion: 1,
      event: { interactionType: "ON_CLICK" },
      actions: [
        {
          connectionType: "CONDITIONAL",
          conditionalActions: [
            {
              condition: {
                value: { alias: { guid: isLightGuid } },
                dataType: "ALIAS",
                resolvedDataType: "BOOLEAN",
              },
              actions: [setMode(darkMode)],
            },
            { actions: [setMode(lightMode)] },
          ],
        },
      ],
    };
  };
  const setModeReaction = (setGuid: Guid, modeGuid: Guid): NodeRecord => ({
    id: alloc(),
    isDeleted: false,
    stateManagementVersion: 1,
    event: { interactionType: "ON_CLICK" },
    actions: [
      {
        connectionType: "SET_VARIABLE_MODE",
        targetVariableSetID: { guid: setGuid },
        targetVariableModeID: modeGuid,
      },
    ],
  });
  let themeReactions = 0;
  let localeReactions = 0;
  for (const node of nodes) {
    const name = String(node.name);
    if (name.includes("botao-tema")) {
      const toggle = themeToggleReaction();
      if (toggle) {
        node.prototypeInteractions = [toggle];
        themeReactions++;
      }
    }
    if (localeSetGuid && name.includes("idioma-pt")) {
      const mode = localeModeGuids.get("pt-BR");
      if (mode) {
        node.prototypeInteractions = [setModeReaction(localeSetGuid, mode)];
        localeReactions++;
      }
    }
    if (localeSetGuid && name.includes("idioma-en")) {
      const mode = localeModeGuids.get("en");
      if (mode) {
        node.prototypeInteractions = [setModeReaction(localeSetGuid, mode)];
        localeReactions++;
      }
    }
  }
  if (themeReactions > 0)
    limitations.push(
      `tema: ${themeReactions} botao(oes) real(is) com toggle condicional nativo sobre theme/is-light (se Claro, Escuro; senao, Claro; site abre Escuro); clique nos dois sentidos segue prova no Figma real`,
    );
  if (localeReactions > 0)
    limitations.push(
      `idioma: ${localeReactions} controle(s) real(is) PT/EN com set-variable-mode da colecao locale`,
    );
  // Derivado e versoes por ultimo, sobre a subarvore final
  // (hotspots incluidos), como a instancia nativa carrega.
  stripOrphanStackFields(nodes);
  stampComponentVersions(nodes);
  applyDerivedSymbolData(nodes);
  return { limitations, intentionalDeltas };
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
  options: { cssSources?: BundleCssSource[] } = {},
): BundleFigResult {
  const { site, limitations } = siteInputFromBundle(
    bundle,
    route,
    options.cssSources ?? [],
  );
  const plan = planGeneration(site);
  const verdict = validateGenerationPlan(plan);
  // Timing de aba sem prova e limitacao nomeada e troca plain,
  // nao aba morta nem bloqueio: Smart Animate nao se inventa,
  // mas a interacao do componente nao fica refem dele
  // (2026-12-29, .fig sem cssSources nasceu sem hotspot).
  const failures = verdict.failures;
  if (failures.length > 0) {
    return {
      ok: false,
      limitations,
      substitutedPanels: [],
      intentionalDeltas: [],
      failures,
    };
  }
  // Emissor UNIFICADO: conteudo fiel da pagina unica com a
  // mecanica do plano fundida na mesma mensagem (variantes do
  // Playground, locale, reactions). Nao ha segundo desenho.
  const real = singlePageMessage(bundle, route);
  const mechanics = mergePlanMechanics(real.message, plan);
  return {
    ok: true,
    bytes: writeFig(
      FIG_SCHEMA,
      "Message",
      real.message,
      101,
      real.images,
      "briefingjs",
    ),
    limitations: [
      ...limitations,
      ...real.limitations,
      ...mechanics.limitations,
    ],
    substitutedPanels: real.substitutedPanels,
    intentionalDeltas: mechanics.intentionalDeltas,
    failures: [],
  };
}
