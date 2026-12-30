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
    const walk = (
      node: FigNodeChange,
      prefix: Guid[],
      symbolStack: string[],
    ): void => {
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
          guidPath: { guids: [...prefix, child.guid as Guid] },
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
        walk(child, prefix, symbolStack);
        // Instancia aninhada dentro do simbolo (arquivos dentro
        // da variante editor): os descendentes dela nao sao
        // filhos na mensagem, entao sem expandir o simbolo dela
        // com guidPath de dois niveis o derived da instancia
        // externa nao alcanca o hotspot aninhado e o clique
        // morre (Figma real 2026-12-29).
        if (child.type === "INSTANCE") {
          const nestedData = child.symbolData as
            | { symbolID?: Guid }
            | undefined;
          const nestedSymbol = nestedData?.symbolID
            ? byGuid.get(keyOf(nestedData.symbolID))
            : undefined;
          if (
            nestedSymbol?.guid &&
            !symbolStack.includes(keyOf(nestedSymbol.guid as Guid))
          ) {
            walk(
              nestedSymbol,
              [...prefix, child.guid as Guid],
              [...symbolStack, keyOf(nestedSymbol.guid as Guid)],
            );
          }
        }
      }
    };
    walk(symbol, [], [keyOf(symbol.guid as Guid)]);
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
    // nao escondidos abaixo do painel na prova de clique.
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
// so, sem desenho sintetico paralelo. O simbolo de estado real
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
        if (
          faithfulLines.every((line, index) =>
            (baseLines[index] ?? "").startsWith(line),
          )
        )
          return true;
        // Wrap no meio da palavra (terminal mobile): linha fiel
        // nao e prefixo da linha de mesmo indice, mas o texto
        // achatado e prefixo do modelo achatado.
        return baseValue
          .replaceAll("\n", "")
          .startsWith(characters.replaceAll("\n", ""));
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
            const flattened = value.replaceAll("\n", "");
            let cursor = 0;
            const cut =
              mode === baseMode
                ? characters
                : faithfulLines
                    .map((line, index) => {
                      const byLine = (lines[index] ?? "").slice(0, line.length);
                      const byFlat = flattened.slice(
                        cursor,
                        cursor + line.length,
                      );
                      cursor += line.length;
                      // Linha correspondente manda; wrap deslocado
                      // usa o achatado na mesma posicao.
                      return (lines[index] ?? "").startsWith(
                        faithfulLines[index] ?? "",
                      )
                        ? byLine
                        : byFlat;
                    })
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

  // --- Eixo de estado generico: barra e painel separados ---
  // Issue #55 (Bruno): variante e o componente que muda, do
  // menor pro maior. A barra de abas e o painel sao component
  // sets separados com o mesmo eixo; a secao fica frame fiel
  // com heading + instancia da barra + instancia do painel.
  // Nenhum nome/classe de site decide aqui: o plano traz kind/
  // axis do detector de diff e os simbolos fieis ja nascem
  // Name/variant da tela de estado inicializada.
  const stateComponents = plan.components.filter(
    (component) => component.axis && component.variants.length > 1,
  );
  const variantSymbolOf = new Map<string, NodeRecord>();
  for (const component of stateComponents) {
    const symbols = component.variants.map((variant) =>
      nodes.find(
        (node) =>
          node.type === "SYMBOL" &&
          node.name === `${component.name}/${variant.name}`,
      ),
    );
    if (symbols.some((symbol) => symbol === undefined)) {
      limitations.push(
        `${component.name}: simbolos de variante ausentes na emissao fiel (${component.variants.map((v) => v.name).join(", ")}); component set nao inventado`,
      );
      continue;
    }
    const present = symbols as NodeRecord[];
    present.forEach((symbol, index) => {
      variantSymbolOf.set(
        `${component.name}:${component.variants[index]?.name}`,
        symbol,
      );
    });
    const propDefId = alloc();
    if (component.kind === "tab-panels" && present.length > 1) {
      const modelHeight = ((present[0] as NodeRecord).size as { y: number }).y;
      const ceiling = modelHeight * 2;
      present.forEach((symbol, index) => {
        const size = symbol.size as { x: number; y: number };
        if (size.y <= ceiling) return;
        limitations.push(
          `painel ${component.variants[index]?.name} de ${component.name} com altura capturada ${Math.round(size.y)}px acima do teto de sanidade ${Math.round(ceiling)}px (2x o painel modelo ${Math.round(modelHeight)}px): variante cortada no teto, altura capturada nao confiavel`,
        );
        symbol.size = { x: size.x, y: ceiling };
      });
    }
    const sizes = present.map((symbol) => {
      const size = symbol.size as { x: number; y: number };
      return { width: size.x, height: size.y };
    });
    const wrap = variantWrap(sizes);
    const first = present[0] as NodeRecord;
    const firstTransform = first.transform as FigTransform;
    const canvasGuid = (first.parentIndex as NodeRecord).guid as Guid;
    const group: NodeRecord = {
      ...JSON.parse(JSON.stringify(first)),
      guid: alloc(),
      type: "FRAME",
      name: component.name,
      parentIndex: {
        guid: canvasGuid,
        position: (first.parentIndex as NodeRecord).position as string,
      },
      transform: translation(firstTransform.m02, firstTransform.m12),
      size: { x: wrap.setWidth, y: wrap.setHeight },
      fillPaints: [],
      ...STATE_GROUP_STROKE,
      isStateGroup: true,
      componentPropDefs: [variantPropDef(propDefId, "tab")],
      stateGroupPropertyValueOrders: [
        {
          property: "tab",
          values: component.variants.map((variant) => variant.name),
        },
      ],
    };
    for (const field of Object.keys(group))
      if (field.startsWith("stack")) delete group[field];
    delete group.isSymbolPublishable;
    delete group.variantPropSpecs;
    group.isPublishable = true;
    group.frameMaskDisabled = false;
    nodes.push(group);
    // Simbolos de variante ocupavam a area de componentes em
    // pilha; o set em wrap pode ser mais alto que a primeira
    // variante: empurra o que estava abaixo do inicio do set.
    const extraHeight = Math.max(
      0,
      wrap.setHeight -
        present.reduce(
          (sum, symbol) => sum + (symbol.size as { y: number }).y + 120,
          0,
        ),
    );
    if (extraHeight > 0) {
      for (const node of nodes) {
        if (node === group || present.includes(node)) continue;
        const parent = node.parentIndex as NodeRecord | undefined;
        if (!parent || guidKeyOf(parent.guid as Guid) !== guidKeyOf(canvasGuid))
          continue;
        const transform = node.transform as FigTransform | undefined;
        if (transform && transform.m12 > firstTransform.m12)
          transform.m12 += extraHeight;
      }
    }
    present.forEach((symbol, index) => {
      const variant = component.variants[index] as { name: string };
      symbol.parentIndex = {
        guid: group.guid as Guid,
        position: position(index),
      };
      symbol.name = `tab=${variant.name}`;
      const at = wrap.positions[index] as { x: number; y: number };
      symbol.transform = translation(at.x, at.y);
      delete symbol.stackChildAlignSelf;
      delete symbol.stackChildPrimaryGrow;
      delete symbol.stackPositioning;
      symbol.variantPropSpecs = [{ propDefId, value: variant.name }];
      delete symbol.isPublishable;
      symbol.isSymbolPublishable = true;
    });
    limitations.push(
      `${component.name}: component set ${component.kind ?? "state"} com ${component.variants.length} variantes (${component.variants.map((v) => v.name).join(", ")}) em wrap, cada uma na propria altura, sem heading de secao nem paineis ocultos dentro`,
    );
  }

  // Estado composto do eixo (issue #55): barra e painel sao
  // component sets separados (menor pro maior) e Change to
  // (SWAP_STATE) so vale entre variantes do MESMO set,
  // resolvendo pra instancia que contem o hotspot. Duas
  // actions no clique trocavam a barra e o painel ficava;
  // estado unico por mode (colecao state/<eixo> com um mode
  // por valor + binding RESOLVE_VARIANT na propriedade de
  // variante) tambem nao trocou no Figma real Starter
  // (2026-12-29, arquivo 5svuxHa3j8TcLoLzijzaq2: tema e EN
  // trocaram, abas e arquivos nao, rotulos sobrepostos) —
  // mode e recurso pago, so o importado de 2 modes
  // (tema/idioma) responde, e binding de variante em
  // instancia aninhada e removido pelo Figma. Quem sincroniza
  // barra e painel e o set composto do eixo: a variante de
  // cada valor contem a instancia da barra e a do painel
  // daquele valor, em auto layout vertical hug, e o hotspot
  // TEXT direto no simbolo composto troca a variante composta
  // por SWAP_STATE com Smart Animate do timing do CSS — o
  // mecanismo provado neste arquivo. Sem colecao de estado,
  // sem binding de variante, sem nome de site: qualquer par
  // barra/painel no mesmo eixo compoe do mesmo jeito.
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
            (entry) => guidKeyOf(entry.guid as Guid) === guidKeyOf(parentGuid),
          )
        : undefined;
    }
    return { x, y };
  };
  const nodeByGuid = (guidValue: Guid | undefined): NodeRecord | undefined =>
    guidValue
      ? nodes.find(
          (entry) => guidKeyOf(entry.guid as Guid) === guidKeyOf(guidValue),
        )
      : undefined;
  const parentOf = (node: NodeRecord): NodeRecord | undefined =>
    nodeByGuid((node.parentIndex as NodeRecord | undefined)?.guid as Guid);
  const sizeOf = (node: NodeRecord): { x: number; y: number } =>
    node.size as { x: number; y: number };
  const cloneNode = (node: NodeRecord): NodeRecord =>
    JSON.parse(JSON.stringify(node)) as NodeRecord;
  // Instancia nova de um simbolo de variante, no formato que a
  // emissao fiel ja escreve (symbolData sem assignment: quem
  // diz a variante e o symbolID).
  const instanceOf = (
    name: string,
    symbol: NodeRecord,
    parent: NodeRecord,
    index: number,
    at: { x: number; y: number },
  ): NodeRecord => ({
    guid: alloc(),
    phase: "CREATED",
    parentIndex: { guid: parent.guid as Guid, position: position(index) },
    type: "INSTANCE",
    name,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: "NORMAL",
    size: { ...sizeOf(symbol) },
    transform: translation(at.x, at.y),
    strokeWeight: 0,
    horizontalConstraint: "MIN",
    strokeAlign: "INSIDE",
    strokeJoin: "MITER",
    verticalConstraint: "MIN",
    fillPaints: [
      {
        type: "SOLID",
        color: { r: 1, g: 1, b: 1, a: 1 },
        opacity: 1,
        visible: false,
        blendMode: "NORMAL",
      },
    ],
    symbolData: {
      symbolID: symbol.guid as Guid,
      symbolOverrides: [],
      uniformScaleFactor: 1,
    },
    frameMaskDisabled: true,
  });

  interface ComposedAxis {
    name: string;
    symbolByValue: Map<string, NodeRecord>;
  }
  const composedByAxis = new Map<string, ComposedAxis>();
  const axisGroups = new Map<string, typeof stateComponents>();
  for (const component of stateComponents) {
    if (!component.axis) continue;
    const group = axisGroups.get(component.axis) ?? [];
    group.push(component);
    axisGroups.set(component.axis, group);
  }
  for (const [axis, group] of axisGroups) {
    const bar = group.find((component) => component.kind === "tab-bar");
    const panels = group.find((component) => component.kind === "tab-panels");
    if (!bar || !panels) continue;
    const values = bar.variants
      .map((variant) => variant.name)
      .filter((value) => variantSymbolOf.has(`${panels.name}:${value}`));
    if (values.length < 2) continue;
    // Pareia instancia da barra com instancia do painel pelo
    // ancestral comum mais profundo: pc (barra em wrapper de
    // margem, painel na secao) e aninhado (os dois dentro da
    // variante externa) pareiam; barra sem painel no contexto
    // (tablet, painel inline) fica sem composto, limitacao
    // nomeada, nunca instancia inventada.
    const instancesOf = (componentName: string): NodeRecord[] => {
      const symbolGuids = new Set(
        values.flatMap((value) => {
          const symbol = variantSymbolOf.get(`${componentName}:${value}`);
          return symbol ? [guidKeyOf(symbol.guid as Guid)] : [];
        }),
      );
      return nodes.filter((node) => {
        if (node.type !== "INSTANCE") return false;
        const symbolID = (node.symbolData as NodeRecord | undefined)
          ?.symbolID as Guid | undefined;
        return symbolID !== undefined && symbolGuids.has(guidKeyOf(symbolID));
      });
    };
    const ancestorsOf = (node: NodeRecord): NodeRecord[] => {
      const chain: NodeRecord[] = [];
      let current = parentOf(node);
      while (current) {
        chain.push(current);
        current = parentOf(current);
      }
      return chain;
    };
    const barInstances = instancesOf(bar.name);
    const panelInstances = instancesOf(panels.name);
    // Raizes do par pelo ancestral comum mais profundo: a
    // barra pode vir em wrapper de margem e o painel tambem
    // (secao pc), ou os dois diretos na variante externa
    // (arquivos no editor). Par so vale se cada raiz contem
    // somente a sua instancia: pareamento cruzado entre
    // contextos (mobile x pc, simbolo x pagina) so encontra
    // ancestral comum no canvas e a raiz engoliria a arvore.
    const pairRoots = (
      barInstance: NodeRecord,
      panelInstance: NodeRecord,
    ):
      | { common: NodeRecord; barRoot: NodeRecord; panelRoot: NodeRecord }
      | undefined => {
      const barChain = [barInstance, ...ancestorsOf(barInstance)];
      const panelChain = [panelInstance, ...ancestorsOf(panelInstance)];
      const panelGuids = new Set(
        panelChain.map((node) => guidKeyOf(node.guid as Guid)),
      );
      const commonIndex = barChain.findIndex((node) =>
        panelGuids.has(guidKeyOf(node.guid as Guid)),
      );
      if (commonIndex <= 0) return undefined;
      const common = barChain[commonIndex] as NodeRecord;
      if (common.type === "CANVAS" || common.type === "DOCUMENT")
        return undefined;
      const barRoot = barChain[commonIndex - 1] as NodeRecord;
      const panelIndex = panelChain.findIndex(
        (node) =>
          guidKeyOf(node.guid as Guid) === guidKeyOf(common.guid as Guid),
      );
      if (panelIndex <= 0) return undefined;
      const panelRoot = panelChain[panelIndex - 1] as NodeRecord;
      const onlyInstance = (
        root: NodeRecord,
        instance: NodeRecord,
      ): boolean => {
        const inside = subtreeOf(root).filter(
          (node) => node.type === "INSTANCE",
        );
        return inside.length === 1 && inside[0] === instance;
      };
      return onlyInstance(barRoot, barInstance) &&
        onlyInstance(panelRoot, panelInstance)
        ? { common, barRoot, panelRoot }
        : undefined;
    };
    const pairs: { barInstance: NodeRecord; panelInstance: NodeRecord }[] = [];
    const usedBars = new Set<string>();
    for (const panelInstance of panelInstances) {
      const panelAncestors = new Set(
        ancestorsOf(panelInstance).map((node) => guidKeyOf(node.guid as Guid)),
      );
      let best: NodeRecord | undefined;
      let bestDepth = -1;
      for (const barInstance of barInstances) {
        if (usedBars.has(guidKeyOf(barInstance.guid as Guid))) continue;
        if (!pairRoots(barInstance, panelInstance)) continue;
        const depth = ancestorsOf(barInstance).findIndex((node) =>
          panelAncestors.has(guidKeyOf(node.guid as Guid)),
        );
        if (depth < 0) continue;
        const score = 1000 - depth;
        if (score > bestDepth) {
          bestDepth = score;
          best = barInstance;
        }
      }
      if (best) {
        usedBars.add(guidKeyOf(best.guid as Guid));
        pairs.push({ barInstance: best, panelInstance });
      }
    }
    if (pairs.length === 0) {
      limitations.push(
        `${bar.name}/${panels.name}: nenhuma instancia pareada barra+painel na pagina; set composto nao inventado e troca segue sem sincronia neste eixo`,
      );
      continue;
    }
    // Geometria do composto nasce do par inicial medido: barra
    // e painel nas posicoes capturadas relativas a caixa que
    // os dois ocupam juntos (wrapper da barra incluido).
    const firstPair = pairs[0] as {
      barInstance: NodeRecord;
      panelInstance: NodeRecord;
    };
    const firstRoots = pairRoots(
      firstPair.barInstance,
      firstPair.panelInstance,
    ) as { common: NodeRecord; barRoot: NodeRecord; panelRoot: NodeRecord };
    const panelParent = firstRoots.common;
    const barRoot = firstRoots.barRoot;
    const rootOrigin = absoluteWithin(barRoot, panelParent);
    const barOrigin = absoluteWithin(firstPair.barInstance, panelParent);
    const panelOrigin = absoluteWithin(firstPair.panelInstance, panelParent);
    const barOffset = {
      x: barOrigin.x - rootOrigin.x,
      y: barOrigin.y - rootOrigin.y,
    };
    const panelOffset = {
      x: panelOrigin.x - rootOrigin.x,
      y: panelOrigin.y - rootOrigin.y,
    };
    const initialBar = variantSymbolOf.get(
      `${bar.name}:${values[0]}`,
    ) as NodeRecord;
    const spacing = Math.max(
      0,
      panelOffset.y - barOffset.y - sizeOf(initialBar).y,
    );
    const prefix = bar.name.replace(/(Tabs|Tab)$/, "");
    const composedName = `${prefix}State`;
    const propDefId = alloc();
    const symbolByValue = new Map<string, NodeRecord>();
    const composedSizes = values.map((value) => {
      const barSymbol = variantSymbolOf.get(
        `${bar.name}:${value}`,
      ) as NodeRecord;
      const panelSymbol = variantSymbolOf.get(
        `${panels.name}:${value}`,
      ) as NodeRecord;
      return {
        width: Math.max(
          barOffset.x + sizeOf(barSymbol).x,
          panelOffset.x + sizeOf(panelSymbol).x,
        ),
        height: panelOffset.y + sizeOf(panelSymbol).y,
      };
    });
    const wrap = variantWrap(composedSizes);
    const panelsSet = nodes.find(
      (node) => node.isStateGroup && node.name === panels.name,
    ) as NodeRecord;
    const canvasGuid = (panelsSet.parentIndex as NodeRecord).guid as Guid;
    const panelsTransform = panelsSet.transform as FigTransform;
    const composedY = panelsTransform.m12 + sizeOf(panelsSet).y + 120;
    // Empurra o que estava abaixo do set de paineis na pagina:
    // o composto entra organizado depois dele, sem sobrepor
    // componente nem frame.
    for (const node of nodes) {
      const parent = node.parentIndex as NodeRecord | undefined;
      if (!parent || guidKeyOf(parent.guid as Guid) !== guidKeyOf(canvasGuid))
        continue;
      const transform = node.transform as FigTransform | undefined;
      if (transform && transform.m12 >= composedY - 120 && node !== panelsSet)
        transform.m12 += wrap.setHeight + 120;
    }
    const groupNode: NodeRecord = {
      ...cloneNode(panelsSet),
      guid: alloc(),
      type: "FRAME",
      name: composedName,
      parentIndex: {
        guid: canvasGuid,
        position: position(40000 + composedByAxis.size),
      },
      transform: translation(panelsTransform.m02, composedY),
      size: { x: wrap.setWidth, y: wrap.setHeight },
      fillPaints: [],
      ...STATE_GROUP_STROKE,
      isStateGroup: true,
      componentPropDefs: [variantPropDef(propDefId, "tab")],
      stateGroupPropertyValueOrders: [{ property: "tab", values }],
    };
    for (const field of Object.keys(groupNode))
      if (field.startsWith("stack")) delete groupNode[field];
    delete groupNode.isSymbolPublishable;
    delete groupNode.variantPropSpecs;
    delete groupNode.prototypeInteractions;
    groupNode.isPublishable = true;
    groupNode.frameMaskDisabled = false;
    nodes.push(groupNode);
    values.forEach((value, index) => {
      const barSymbol = variantSymbolOf.get(
        `${bar.name}:${value}`,
      ) as NodeRecord;
      const panelSymbol = variantSymbolOf.get(
        `${panels.name}:${value}`,
      ) as NodeRecord;
      const size = composedSizes[index] as { width: number; height: number };
      const at = wrap.positions[index] as { x: number; y: number };
      const symbol: NodeRecord = {
        ...cloneNode(panelSymbol),
        guid: alloc(),
        type: "SYMBOL",
        name: `tab=${value}`,
        parentIndex: {
          guid: groupNode.guid as Guid,
          position: position(index),
        },
        transform: translation(at.x, at.y),
        size: { x: size.width, y: size.height },
        fillPaints: [
          {
            type: "SOLID",
            color: { r: 1, g: 1, b: 1, a: 1 },
            opacity: 1,
            visible: false,
            blendMode: "NORMAL",
          },
        ],
        strokePaints: [],
        fillGeometry: [],
        stackMode: "VERTICAL",
        stackSpacing: spacing,
        stackVerticalPadding: barOffset.y,
        stackPaddingBottom: 0,
        stackHorizontalPadding: 0,
        stackPaddingRight: 0,
        stackPrimarySizing: "RESIZE_TO_FIT",
        stackCounterSizing: "FIXED",
        stackPrimaryAlignItems: "MIN",
        stackCounterAlignItems: "MIN",
        stackWrap: "NO_WRAP",
        stackCounterAlignContent: "AUTO",
        stackLayoutVersion: 1,
        frameMaskDisabled: false,
        isSymbolPublishable: true,
        variantPropSpecs: [{ propDefId, value }],
      };
      delete symbol.prototypeInteractions;
      delete symbol.stackPositioning;
      delete symbol.stackChildAlignSelf;
      delete symbol.stackChildPrimaryGrow;
      nodes.push(symbol);
      symbolByValue.set(value, symbol);
      nodes.push(
        instanceOf(bar.name, barSymbol, symbol, 0, {
          x: barOffset.x,
          y: barOffset.y,
        }),
      );
      nodes.push(
        instanceOf(panels.name, panelSymbol, symbol, 1, {
          x: panelOffset.x,
          y: panelOffset.y,
        }),
      );
    });
    composedByAxis.set(axis, { name: composedName, symbolByValue });
    // Substitui cada par barra+painel por uma instancia do
    // composto na mesma caixa: heading e secao ficam fora, a
    // instancia nasce visivel e na ordem do fluxo.
    const removed = new Set<string>();
    for (const pair of pairs) {
      const roots = pairRoots(pair.barInstance, pair.panelInstance);
      if (!roots) continue;
      const parent = roots.common;
      const root = roots.barRoot;
      const initialSymbol = symbolByValue.get(
        values[0] as string,
      ) as NodeRecord;
      const composedInstance = instanceOf(
        composedName,
        initialSymbol,
        parent,
        0,
        { x: 0, y: 0 },
      );
      composedInstance.parentIndex = {
        ...(root.parentIndex as NodeRecord),
      } as NonNullable<NodeRecord["parentIndex"]>;
      composedInstance.transform = {
        ...(root.transform as FigTransform),
      };
      if (root.stackPositioning)
        composedInstance.stackPositioning = root.stackPositioning;
      if (root.stackChildAlignSelf)
        composedInstance.stackChildAlignSelf = root.stackChildAlignSelf;
      if (root.stackChildPrimaryGrow !== undefined)
        composedInstance.stackChildPrimaryGrow = root.stackChildPrimaryGrow;
      nodes.push(composedInstance);
      // Delta tipado pro comparador: contra o expected do
      // painel, o composto na pagina tem nome do estado,
      // altura maior e y menor no mesmo tanto (barra+gap).
      // So em frame de breakpoint (pagina); composto aninhado
      // dentro de simbolo nao e no expected da tela.
      const breakpoint = [parent, ...ancestorsOf(parent)]
        .map((node) => String(node.name).match(/ (mobile|tablet|pc)$/)?.[1])
        .find((name): name is PageBreakpoint => name !== undefined);
      const deltaPx = sizeOf(composedInstance).y - sizeOf(pair.panelInstance).y;
      if (
        breakpoint &&
        deltaPx > 0 &&
        !intentionalDeltas.some(
          (delta) =>
            delta.kind === "composed-state" &&
            delta.componentName === panels.name &&
            delta.breakpoint === breakpoint,
        )
      )
        intentionalDeltas.push({
          kind: "composed-state",
          componentName: panels.name,
          barComponentName: bar.name,
          stateName: composedName,
          breakpoint,
          deltaPx,
          yDeltaPx:
            absoluteWithin(root, parent).y -
            absoluteWithin(pair.panelInstance, parent).y,
        });
      for (const node of subtreeOf(root))
        removed.add(guidKeyOf(node.guid as Guid));
      for (const node of subtreeOf(roots.panelRoot))
        removed.add(guidKeyOf(node.guid as Guid));
    }
    for (let index = nodes.length - 1; index >= 0; index--) {
      const node = nodes[index] as NodeRecord;
      if (removed.has(guidKeyOf(node.guid as Guid))) nodes.splice(index, 1);
    }
    const unpairedBars = barInstances.filter(
      (instance) => !usedBars.has(guidKeyOf(instance.guid as Guid)),
    );
    if (unpairedBars.length > 0)
      limitations.push(
        `${composedName}: ${unpairedBars.length} instancia(s) da barra sem painel pareado no contexto (painel inline naquele tamanho) seguem sem troca sincronizada; composto cobre os contextos pareados`,
      );
    limitations.push(
      `${composedName}: set composto do eixo com ${values.length} variantes (${values.join(", ")}), cada uma com instancia de ${bar.name} e ${panels.name} em auto layout vertical hug; barra e painel seguem sets separados e a troca e SWAP_STATE no composto, sem colecao de modes do eixo`,
    );
  }

  // Hotspot TEXT do rotulo direto no simbolo composto (ou no
  // simbolo da barra quando o eixo nao tem painel pareado):
  // ABSOLUTE fora do fluxo, posicao exata sobre o rotulo,
  // constraints herdadas. Alvo provado no Figma real; quadro
  // transparente nao recebe clique e reaction aninhada nao
  // trocou.
  const tabTimings = new Set<string>();
  for (const bar of stateComponents.filter(
    (component) => component.kind === "tab-bar",
  )) {
    const composed = bar.axis ? composedByAxis.get(bar.axis) : undefined;
    bar.variants.forEach((from) => {
      const barSymbol = variantSymbolOf.get(`${bar.name}:${from.name}`);
      if (!barSymbol) return;
      const hostSymbol = composed?.symbolByValue.get(from.name) ?? barSymbol;
      const barInstanceInHost = composed
        ? childrenOf(hostSymbol).find(
            (node) => node.type === "INSTANCE" && node.name === bar.name,
          )
        : undefined;
      const hostOffset = barInstanceInHost
        ? {
            x: (barInstanceInHost.transform as FigTransform).m02,
            y: (barInstanceInHost.transform as FigTransform).m12,
          }
        : { x: 0, y: 0 };
      const buttons = childrenOf(barSymbol).filter(
        (node) => node.type === "FRAME" || node.type === "TEXT",
      );
      buttons.forEach((button, buttonIndex) => {
        // Casa pelo rotulo visivel da aba: variante so existe pro
        // valor observado, indice deslocaria o alvo no subconjunto.
        const buttonLabel = subtreeOf(button).find(
          (node) =>
            node.type === "TEXT" &&
            typeof (node.textData as NodeRecord | undefined)?.characters ===
              "string",
        )?.textData as NodeRecord | undefined;
        const labelText =
          typeof buttonLabel?.characters === "string"
            ? buttonLabel.characters.trim()
            : "";
        const to =
          bar.variants.find(
            (variant) => variant.label && variant.label.trim() === labelText,
          ) ??
          (bar.variants.some((variant) => variant.label)
            ? undefined
            : bar.variants[buttonIndex]);
        if (!to || to.name === from.name) return;
        if (composed && !composed.symbolByValue.has(to.name)) return;
        const interaction = plan.interactions.find(
          (entry): entry is Extract<Interaction, { type: "change-variant" }> =>
            entry.type === "change-variant" &&
            entry.component === bar.name &&
            entry.from === from.name &&
            entry.to === to.name,
        );
        if (!interaction) return;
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
            String((node.textData as NodeRecord).characters).trim().length > 0,
        );
        if (!label) return;
        const at = absoluteWithin(label, barSymbol);
        const labelTransform = label.transform as FigTransform | undefined;
        const hotspot = cloneNode(label);
        // Hotspot nao carrega glifo visivel: clone do rotulo
        // duplicava o texto e, no EN, o rotulo reflui no auto
        // layout enquanto o hotspot ABSOLUTE fica na posicao PT
        // (Figma real 2026-12-29). Espacos preservam a caixa;
        // clique segue prova no Figma real desta emissao.
        delete hotspot.parameterConsumptionMap;
        if (hotspot.textData)
          hotspot.textData = {
            ...(hotspot.textData as NodeRecord),
            characters: String(
              (hotspot.textData as NodeRecord).characters ?? "",
            ).replace(/[^\n]/g, " "),
          };
        hotspot.opacity = 0.01;
        hotspot.textAutoResize = "NONE";
        delete hotspot.prototypeInteractions;
        delete hotspot.componentPropAssignments;
        delete hotspot.derivedSymbolData;
        delete hotspot.symbolData;
        delete hotspot.stackChildPrimaryGrow;
        delete hotspot.stackChildAlignSelf;
        hotspot.stackPositioning = "ABSOLUTE";
        const targetSymbol = composed
          ? composed.symbolByValue.get(to.name)
          : variantSymbolOf.get(`${bar.name}:${to.name}`);
        if (!targetSymbol) return;
        nodes.push({
          ...hotspot,
          guid: alloc(),
          phase: "CREATED",
          parentIndex: {
            guid: hostSymbol.guid as Guid,
            position: position(1000 + buttonIndex),
          },
          type: "TEXT",
          name: `tab-hotspot-${to.name}`,
          visible: true,
          locked: false,
          opacity: 0.01,
          autoRename: true,
          transform: {
            m00: labelTransform?.m00 ?? 1,
            m01: labelTransform?.m01 ?? 0,
            m02: hostOffset.x + at.x,
            m10: labelTransform?.m10 ?? 0,
            m11: labelTransform?.m11 ?? 1,
            m12: hostOffset.y + at.y,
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
                  transitionNodeID: targetSymbol.guid as Guid,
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
  }
  if (tabTimings.size > 0)
    limitations.push(
      `hotspot TEXT do rotulo direto no simbolo composto, ABSOLUTE fora do fluxo, troca SWAP_STATE entre variantes do mesmo set com Smart Animate do timing do CSS (${tabTimings.has("plain sem timing provado") ? "plain sem timing provado onde o codigo nao declara" : [...tabTimings].join(", ")}); clique barra+painel juntos segue prova no Figma real desta emissao`,
    );
  if (stateComponents.length > 0)
    limitations.push(
      "instancia do composto na pagina nasce na altura da variante inicial; abraco automatico ao trocar de variante (hug da instancia e da secao) segue prova no Figma real, sem delta de altura uniforme inventado",
    );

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
  // Estado ativo do seletor de idioma e diff de estilo entre
  // locales: variavel COLOR na colecao locale aliasando as
  // variaveis de tema ativa/inativa ja ligadas nos rotulos.
  // Sem isso clicar EN traduzia e o PT seguia azul/ativo.
  if (localeSetGuid && internal) {
    const selectorNodes = (marker: string): NodeRecord[] =>
      nodes.filter(
        (node) => node.type === "TEXT" && String(node.name).includes(marker),
      );
    const aliasOf = (node: NodeRecord | undefined): Guid | null => {
      const paints = node?.fillPaints as NodeRecord[] | undefined;
      const guid = (
        (paints?.[0]?.colorVar as NodeRecord | undefined)?.value as
          | NodeRecord
          | undefined
      )?.alias as NodeRecord | undefined;
      return (guid?.guid as Guid | undefined) ?? null;
    };
    const ptNodes = selectorNodes("idioma-pt");
    const enNodes = selectorNodes("idioma-en");
    const activeGuid = aliasOf(ptNodes[0]);
    const inactiveGuid = aliasOf(enNodes[0]);
    const ptMode = localeModeGuids.get("pt-BR");
    const enMode = localeModeGuids.get("en");
    if (activeGuid && inactiveGuid && ptMode && enMode) {
      const makeSelectorVar = (
        name: string,
        ptAlias: Guid,
        enAlias: Guid,
        targets: NodeRecord[],
      ): void => {
        const variableGuid = alloc();
        nodes.push({
          guid: variableGuid,
          phase: "CREATED",
          parentIndex: {
            guid: internal.guid as Guid,
            position: position(30000 + nodes.length),
          },
          type: "VARIABLE",
          name,
          isPublishable: true,
          version: "1:1",
          userFacingVersion: "1:1",
          sortPosition: position(30000 + nodes.length),
          variableSetID: { guid: localeSetGuid as Guid },
          variableResolvedType: "COLOR",
          variableDataValues: {
            entries: [
              {
                modeID: ptMode,
                variableData: {
                  value: { alias: { guid: ptAlias } },
                  dataType: "ALIAS",
                  resolvedDataType: "COLOR",
                },
              },
              {
                modeID: enMode,
                variableData: {
                  value: { alias: { guid: enAlias } },
                  dataType: "ALIAS",
                  resolvedDataType: "COLOR",
                },
              },
            ],
          },
          variableScopes: ["ALL_SCOPES"],
        });
        for (const target of targets) {
          const paints = target.fillPaints as NodeRecord[] | undefined;
          if (paints?.[0])
            paints[0].colorVar = {
              value: { alias: { guid: variableGuid } },
              dataType: "ALIAS",
              resolvedDataType: "COLOR",
            };
        }
      };
      makeSelectorVar("locale/selector-pt", activeGuid, inactiveGuid, ptNodes);
      makeSelectorVar("locale/selector-en", inactiveGuid, activeGuid, enNodes);
      limitations.push(
        "idioma: estado ativo do seletor PT/EN por variavel COLOR da colecao locale aliasando tema; clique segue prova no Figma real",
      );
    }
  }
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
  // eixo de estado, locale, reactions). Nao ha segundo desenho.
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
