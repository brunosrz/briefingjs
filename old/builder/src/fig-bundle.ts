// Bundle -> .fig direto, com o schema REAL do formato (nomes, kinds,
// ids de campo e valores de enum conferidos num .fig exportado do
// Figma e no exportador do FigCraft, que o Figma importa).
//
// O que o formato exige (e a versão sintética anterior não tinha —
// era o "Internal error during import"):
// - float kiwi rotacionado 23 LE, zero em um byte (kiwi.ts);
// - mensagem NODE_CHANGES com nodeChanges PLANOS: cada nó com guid
//   GUID{sessionID,localID}, phase CREATED e parentIndex
//   {guid do pai, position} — nada de children aninhado;
// - DOCUMENT (0:0) > CANVAS (página) > camadas; variáveis e
//   coleções são nós VARIABLE/VARIABLE_SET numa página interna
//   "Internal Only Canvas" (internalOnly, invisível);
// - componente = SYMBOL, instância = INSTANCE com symbolData;
// - texto = textData{characters,lines} + fontName/fontSize;
// - fill = fillPaints[Paint SOLID], layout = stackMode/stack*;
// - camada desenhada carrega fillGeometry (blob de comandos);
// - documento/página visíveis e opacos, com transform identidade,
//   strokeWeight 0, strokeAlign CENTER, strokeJoin BEVEL.

import { createHash } from "node:crypto";
import { escreverFig } from "./fig.js";
import type { SchemaKiwi, ValorKiwi } from "./kiwi.js";
import { dividirTopo } from "./preprocessar.js";
import type { Bundle, No } from "./types.js";

type Obj = { [campo: string]: ValorKiwi };

function enumDef(nome: string, membros: [string, number][]) {
  return {
    nome,
    tipo: "enum" as const,
    campos: membros.map(([n, valor]) => ({ nome: n, tipo: "uint", valor })),
  };
}
function structDef(nome: string, campos: [string, string][]) {
  return {
    nome,
    tipo: "struct" as const,
    campos: campos.map(([n, tipo], i) => ({ nome: n, tipo, valor: i + 1 })),
  };
}
function msgDef(nome: string, campos: [string, string, number, boolean?][]) {
  return {
    nome,
    tipo: "message" as const,
    campos: campos.map(([n, tipo, valor, array]) => ({
      nome: n,
      tipo,
      valor,
      ...(array ? { array: true } : {}),
    })),
  };
}

// Subconjunto do schema real: só o que a gente escreve, com os
// números do formato.
export const SCHEMA_FIG: SchemaKiwi = {
  definicoes: [
    enumDef("MessageType", [
      ["JOIN_START", 0],
      ["NODE_CHANGES", 1],
    ]),
    enumDef("NodePhase", [
      ["CREATED", 0],
      ["REMOVED", 1],
    ]),
    enumDef("NodeType", [
      ["NONE", 0],
      ["DOCUMENT", 1],
      ["CANVAS", 2],
      ["GROUP", 3],
      ["FRAME", 4],
      ["VECTOR", 6],
      ["RECTANGLE", 10],
      ["ROUNDED_RECTANGLE", 12],
      ["TEXT", 13],
      ["SYMBOL", 15],
      ["INSTANCE", 16],
      ["VARIABLE", 28],
      ["VARIABLE_SET", 31],
    ]),
    enumDef("BlendMode", [
      ["PASS_THROUGH", 0],
      ["NORMAL", 1],
    ]),
    enumDef("PaintType", [
      ["SOLID", 0],
      ["GRADIENT_LINEAR", 1],
      ["GRADIENT_RADIAL", 2],
      ["IMAGE", 5],
    ]),
    enumDef("ImageScaleMode", [
      ["STRETCH", 0],
      ["FIT", 1],
      ["FILL", 2],
      ["TILE", 3],
    ]),
    enumDef("WindingRule", [
      ["NONZERO", 0],
      ["ODD", 1],
    ]),
    enumDef("StrokeAlign", [
      ["CENTER", 0],
      ["INSIDE", 1],
      ["OUTSIDE", 2],
    ]),
    enumDef("StrokeJoin", [
      ["MITER", 0],
      ["BEVEL", 1],
      ["ROUND", 2],
    ]),
    enumDef("ConstraintType", [
      ["MIN", 0],
      ["CENTER", 1],
      ["MAX", 2],
      ["STRETCH", 3],
      ["SCALE", 4],
    ]),
    enumDef("StackMode", [
      ["NONE", 0],
      ["HORIZONTAL", 1],
      ["VERTICAL", 2],
      ["GRID", 3],
    ]),
    enumDef("StackAlign", [
      ["MIN", 0],
      ["CENTER", 1],
      ["MAX", 2],
      ["BASELINE", 3],
    ]),
    enumDef("StackJustify", [
      ["MIN", 0],
      ["CENTER", 1],
      ["MAX", 2],
      ["SPACE_EVENLY", 3],
      ["SPACE_BETWEEN", 4],
      ["SPACE_AROUND", 5],
      ["SPACE_EVENLY_CSS", 6],
    ]),
    enumDef("StackCounterAlign", [
      ["MIN", 0],
      ["CENTER", 1],
      ["MAX", 2],
      ["STRETCH", 3],
      ["AUTO", 4],
      ["BASELINE", 5],
    ]),
    enumDef("StackSize", [
      ["FIXED", 0],
      ["RESIZE_TO_FIT", 1],
    ]),
    enumDef("StackWrap", [
      ["NO_WRAP", 0],
      ["WRAP", 1],
    ]),
    enumDef("StackCounterAlignContent", [
      ["AUTO", 0],
      ["SPACE_BETWEEN", 1],
    ]),
    enumDef("StackPositioning", [
      ["AUTO", 0],
      ["ABSOLUTE", 1],
    ]),
    enumDef("TextAlignHorizontal", [
      ["LEFT", 0],
      ["CENTER", 1],
      ["RIGHT", 2],
      ["JUSTIFIED", 3],
    ]),
    enumDef("TextAlignVertical", [
      ["TOP", 0],
      ["CENTER", 1],
      ["BOTTOM", 2],
    ]),
    enumDef("TextAutoResize", [
      ["NONE", 0],
      ["WIDTH_AND_HEIGHT", 1],
      ["HEIGHT", 2],
    ]),
    enumDef("TextCase", [
      ["ORIGINAL", 0],
      ["UPPER", 1],
      ["LOWER", 2],
      ["TITLE", 3],
      ["SMALL_CAPS", 4],
    ]),
    enumDef("TextDecoration", [
      ["NONE", 0],
      ["UNDERLINE", 1],
      ["STRIKETHROUGH", 2],
    ]),
    enumDef("NumberUnits", [
      ["RAW", 0],
      ["PIXELS", 1],
      ["PERCENT", 2],
    ]),
    enumDef("LineType", [
      ["PLAIN", 0],
      ["ORDERED_LIST", 1],
      ["UNORDERED_LIST", 2],
    ]),
    enumDef("SourceDirectionality", [
      ["AUTO", 0],
      ["LTR", 1],
      ["RTL", 2],
    ]),
    enumDef("DocumentColorProfile", [
      ["LEGACY", 0],
      ["SRGB", 1],
      ["DISPLAY_P3", 2],
    ]),
    enumDef("EmojiImageSet", [
      ["APPLE", 0],
      ["NOTO", 1],
    ]),
    enumDef("VariableResolvedDataType", [
      ["BOOLEAN", 0],
      ["FLOAT", 1],
      ["STRING", 2],
      ["ALIAS", 3],
      ["COLOR", 4],
    ]),
    enumDef("VariableDataType", [
      ["BOOLEAN", 0],
      ["FLOAT", 1],
      ["STRING", 2],
      ["ALIAS", 3],
      ["COLOR", 4],
    ]),
    enumDef("VariableScope", [
      ["ALL_SCOPES", 0],
      ["TEXT_CONTENT", 1],
      ["CORNER_RADIUS", 2],
      ["WIDTH_HEIGHT", 3],
      ["GAP", 4],
      ["ALL_FILLS", 5],
      ["FRAME_FILL", 6],
      ["SHAPE_FILL", 7],
      ["TEXT_FILL", 8],
      ["STROKE", 9],
    ]),
    structDef("GUID", [
      ["sessionID", "uint"],
      ["localID", "uint"],
    ]),
    structDef("Color", [
      ["r", "float"],
      ["g", "float"],
      ["b", "float"],
      ["a", "float"],
    ]),
    structDef("Vector", [
      ["x", "float"],
      ["y", "float"],
    ]),
    structDef("Matrix", [
      ["m00", "float"],
      ["m01", "float"],
      ["m02", "float"],
      ["m10", "float"],
      ["m11", "float"],
      ["m12", "float"],
    ]),
    structDef("ParentIndex", [
      ["guid", "GUID"],
      ["position", "string"],
    ]),
    structDef("FontName", [
      ["family", "string"],
      ["style", "string"],
      ["postscript", "string"],
    ]),
    structDef("Number", [
      ["value", "float"],
      ["units", "NumberUnits"],
    ]),
    structDef("Blob", [["bytes", "byte"]]),
    structDef("ColorStop", [
      ["color", "Color"],
      ["position", "float"],
    ]),
    msgDef("Image", [
      ["hash", "byte", 1, true],
      ["name", "string", 2],
    ]),
    // Paint.colorVar (21) e stopsVar (23) são o vínculo real com
    // variável no formato (conferido no schema extraído de .fig
    // real, gridaco/grida .ref/figma/fig.kiwi, e no exportador
    // provado do FigCraft): VariableData com dataType ALIAS,
    // resolvedDataType COLOR e value.alias.guid = guid do nó
    // VARIABLE local. Variável LOCAL não leva key nem assetRef:
    // key/assetRef endereçam asset de biblioteca publicada — com
    // eles o Figma real importou o arquivo mas o painel disse
    // "Nenhuma variável foi criada neste arquivo" e os frames
    // claro renderizaram escuros (2026-12-26). color/stops ficam
    // como fallback literal do modo da tela.
    msgDef("ColorStopVar", [
      ["color", "Color", 1],
      ["colorVar", "VariableData", 2],
      ["position", "float", 3],
    ]),
    msgDef("Paint", [
      ["type", "PaintType", 1],
      ["color", "Color", 2],
      ["opacity", "float", 3],
      ["visible", "bool", 4],
      ["blendMode", "BlendMode", 5],
      ["stops", "ColorStop", 6, true],
      ["transform", "Matrix", 7],
      ["image", "Image", 8],
      ["imageScaleMode", "ImageScaleMode", 10],
      ["originalImageWidth", "uint", 19],
      ["originalImageHeight", "uint", 20],
      ["colorVar", "VariableData", 21],
      ["stopsVar", "ColorStopVar", 23, true],
      ["altText", "string", 33],
    ]),
    msgDef("Path", [
      ["windingRule", "WindingRule", 1],
      ["commandsBlob", "uint", 2],
      ["styleID", "uint", 3],
    ]),
    msgDef("TextLineData", [
      ["lineType", "LineType", 1],
      ["styleId", "int", 10],
      ["indentationLevel", "int", 2],
      ["sourceDirectionality", "SourceDirectionality", 9],
      ["listStartOffset", "int", 7],
      ["isFirstLineOfList", "bool", 8],
    ]),
    msgDef("TextData", [
      ["characters", "string", 1],
      ["characterStyleIDs", "uint", 2, true],
      ["styleOverrideTable", "NodeChange", 3, true],
      ["lines", "TextLineData", 12, true],
    ]),
    msgDef("GUIDPath", [["guids", "GUID", 1, true]]),
    msgDef("SymbolData", [
      ["symbolID", "GUID", 1],
      ["symbolOverrides", "NodeChange", 2, true],
      ["uniformScaleFactor", "float", 3],
    ]),
    msgDef("AssetRef", [
      ["key", "string", 1],
      ["version", "string", 2],
    ]),
    msgDef("VariableID", [
      ["guid", "GUID", 1],
      ["assetRef", "AssetRef", 2],
    ]),
    msgDef("VariableSetID", [
      ["guid", "GUID", 1],
      ["assetRef", "AssetRef", 2],
    ]),
    msgDef("VariableAnyValue", [
      ["boolValue", "bool", 1],
      ["textValue", "string", 2],
      ["floatValue", "float", 3],
      ["alias", "VariableID", 4],
      ["colorValue", "Color", 5],
    ]),
    msgDef("VariableData", [
      ["value", "VariableAnyValue", 1],
      ["dataType", "VariableDataType", 2],
      ["resolvedDataType", "VariableResolvedDataType", 3],
    ]),
    msgDef("VariableSetMode", [
      ["id", "GUID", 1],
      ["name", "string", 2],
      ["sortPosition", "string", 3],
    ]),
    msgDef("VariableDataValuesEntry", [
      ["modeID", "GUID", 1],
      ["variableData", "VariableData", 2],
    ]),
    msgDef("VariableDataValues", [
      ["entries", "VariableDataValuesEntry", 1, true],
    ]),
    // Modo explícito da coleção num frame (o "Apply variable
    // mode" da interface): sem isso todo frame resolve no modo
    // padrão da coleção e o frame claro renderiza escuro.
    msgDef("VariableModeBySetMapEntry", [
      ["variableSetID", "VariableSetID", 1],
      ["variableModeID", "GUID", 2],
    ]),
    msgDef("VariableModeBySetMap", [
      ["entries", "VariableModeBySetMapEntry", 1, true],
    ]),
    msgDef("NodeChange", [
      ["guid", "GUID", 1],
      ["phase", "NodePhase", 2],
      ["parentIndex", "ParentIndex", 3],
      ["type", "NodeType", 4],
      ["name", "string", 5],
      ["visible", "bool", 6],
      ["locked", "bool", 7],
      ["opacity", "float", 8],
      ["blendMode", "BlendMode", 9],
      ["size", "Vector", 11],
      ["transform", "Matrix", 12],
      ["backgroundEnabled", "bool", 15],
      ["backgroundOpacity", "float", 19],
      ["cornerRadius", "float", 20],
      ["fontSize", "float", 21],
      ["paragraphIndent", "float", 22],
      ["paragraphSpacing", "float", 23],
      ["strokeWeight", "float", 26],
      ["textTracking", "float", 27],
      ["horizontalConstraint", "ConstraintType", 28],
      ["strokeAlign", "StrokeAlign", 29],
      ["strokeJoin", "StrokeJoin", 31],
      ["textAlignHorizontal", "TextAlignHorizontal", 32],
      ["textAlignVertical", "TextAlignVertical", 33],
      ["textCase", "TextCase", 34],
      ["textDecoration", "TextDecoration", 35],
      ["verticalConstraint", "ConstraintType", 37],
      ["fillPaints", "Paint", 38, true],
      ["strokePaints", "Paint", 39, true],
      ["lineHeight", "Number", 40],
      ["fontName", "FontName", 41],
      ["textData", "TextData", 42],
      ["textAutoResize", "TextAutoResize", 46],
      ["backgroundColor", "Color", 50],
      ["fillGeometry", "Path", 51, true],
      ["strokeGeometry", "Path", 52, true],
      ["stackMode", "StackMode", 105],
      ["stackSpacing", "float", 107],
      ["symbolData", "SymbolData", 113],
      ["frameMaskDisabled", "bool", 115],
      ["fontVariantCommonLigatures", "bool", 127],
      ["fontVariantContextualLigatures", "bool", 128],
      ["internalOnly", "bool", 142],
      ["rectangleTopLeftCornerRadius", "float", 145],
      ["rectangleTopRightCornerRadius", "float", 146],
      ["rectangleBottomRightCornerRadius", "float", 147],
      ["rectangleBottomLeftCornerRadius", "float", 148],
      ["rectangleCornerRadiiIndependent", "bool", 149],
      ["letterSpacing", "Number", 165],
      ["isPublishable", "bool", 174],
      ["isSymbolPublishable", "bool", 123],
      ["fontVersion", "string", 202],
      ["textUserLayoutVersion", "uint", 203],
      ["stackVerticalPadding", "float", 210],
      ["stackHorizontalPadding", "float", 209],
      ["stackCounterSizing", "StackSize", 221],
      ["stackPrimarySizing", "StackSize", 229],
      ["stackPrimaryAlignItems", "StackJustify", 230],
      ["stackCounterAlignItems", "StackAlign", 231],
      ["stackChildPrimaryGrow", "float", 232],
      ["stackPaddingRight", "float", 233],
      ["stackPaddingBottom", "float", 234],
      ["stackChildAlignSelf", "StackCounterAlign", 236],
      ["stackPositioning", "StackPositioning", 269],
      ["textBidiVersion", "uint", 279],
      ["bordersTakeSpace", "bool", 294],
      ["variableSetModes", "VariableSetMode", 312, true],
      ["variableSetID", "VariableSetID", 313],
      ["variableResolvedType", "VariableResolvedDataType", 314],
      ["variableDataValues", "VariableDataValues", 315],
      ["variableModeBySetMap", "VariableModeBySetMap", 316],
      ["key", "string", 319],
      ["sortPosition", "string", 320],
      ["stackWrap", "StackWrap", 323],
      ["stackCounterSpacing", "float", 324],
      ["documentColorProfile", "DocumentColorProfile", 349],
      ["variableScopes", "VariableScope", 353, true],
      ["emojiImageSet", "EmojiImageSet", 391],
      ["textExplicitLayoutVersion", "uint", 396],
      ["autoRename", "bool", 14],
      ["stackCounterAlignContent", "StackCounterAlignContent", 343],
      ["stackLayoutVersion", "uint", 525],
      ["styleID", "uint", 526],
    ]),
    msgDef("Message", [
      ["type", "MessageType", 1],
      ["sessionID", "uint", 2],
      ["nodeChanges", "NodeChange", 4, true],
      ["blobs", "Blob", 6, true],
    ]),
  ],
};

// Blob é struct com byte[]: o campo array precisa da marca.
for (const def of SCHEMA_FIG.definicoes) {
  if (def.nome === "Blob") {
    const campo = def.campos[0];
    if (campo) campo.array = true;
  }
}

function cor(valor: string | undefined): Obj | null {
  if (!valor) return null;
  const hex = valor.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let h = hex[1] ?? "";
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length === 6) h += "ff";
    if (h.length !== 8) return null;
    const n = parseInt(h, 16);
    return {
      r: ((n >>> 24) & 255) / 255,
      g: ((n >>> 16) & 255) / 255,
      b: ((n >>> 8) & 255) / 255,
      a: (n & 255) / 255,
    };
  }
  const rgba = valor.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\)/,
  );
  if (rgba) {
    return {
      r: Number(rgba[1]) / 255,
      g: Number(rgba[2]) / 255,
      b: Number(rgba[3]) / 255,
      a: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  return null;
}

// --- Cor completa: hex, rgb, hsl, nomeada, color-mix, transparent ---
const CORES_NOMEADAS: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  pink: "#ffc0cb",
  brown: "#a52a2a",
  gray: "#808080",
  grey: "#808080",
  silver: "#c0c0c0",
  gold: "#ffd700",
  cyan: "#00ffff",
  magenta: "#ff00ff",
  lime: "#00ff00",
  navy: "#000080",
  teal: "#008080",
  olive: "#808000",
  maroon: "#800000",
  aqua: "#00ffff",
  fuchsia: "#ff00ff",
  coral: "#ff7f50",
  salmon: "#fa8072",
  khaki: "#f0e68c",
  beige: "#f5f5dc",
  ivory: "#fffff0",
  lavender: "#e6e6fa",
  turquoise: "#40e0d0",
  violet: "#ee82ee",
  indigo: "#4b0082",
  crimson: "#dc143c",
  tomato: "#ff6347",
  steelblue: "#4682b4",
  seagreen: "#2e8b57",
  skyblue: "#87ceeb",
  slategray: "#708090",
  dimgray: "#696969",
  darkgray: "#a9a9a9",
  lightgray: "#d3d3d3",
  whitesmoke: "#f5f5f5",
  snow: "#fffafa",
  rebeccapurple: "#663399",
};

function corCompleta(valor: string | undefined): Obj | null {
  if (!valor) return null;
  const limpo = valor.trim().toLowerCase();
  if (limpo === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (limpo === "currentcolor") return null; // quem chama resolve
  const nomeada = CORES_NOMEADAS[limpo];
  if (nomeada) return cor(nomeada);
  // Computed color-mix serializes as color(srgb r g b / a) in
  // Chromium; unparsed, the decorative ring lost its border.
  const srgb = limpo.match(
    /^color\(\s*srgb\s+([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+%?)(?:\s*\/\s*([\d.]+%?))?\s*\)$/,
  );
  if (srgb) {
    const channel = (v: string | undefined): number =>
      v === undefined
        ? 0
        : v.endsWith("%")
          ? Number(v.slice(0, -1)) / 100
          : Number(v);
    return {
      r: channel(srgb[1]),
      g: channel(srgb[2]),
      b: channel(srgb[3]),
      a: srgb[4] === undefined ? 1 : channel(srgb[4]),
    };
  }
  const hsl = limpo.match(
    /hsla?\(\s*([\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:[,\s/]+([\d.]+%?))?\)/,
  );
  if (hsl) {
    const h = (Number(hsl[1]) % 360) / 360;
    const s = Number(hsl[2]) / 100;
    const l = Number(hsl[3]) / 100;
    const aBruto = hsl[4];
    const a =
      aBruto === undefined
        ? 1
        : aBruto.endsWith("%")
          ? Number(aBruto.slice(0, -1)) / 100
          : Number(aBruto);
    const q = l <= 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const canal = (t: number) => {
      let x = t;
      if (x < 0) x += 1;
      if (x > 1) x -= 1;
      if (x < 1 / 6) return p + (q - p) * 6 * x;
      if (x < 1 / 2) return q;
      if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
      return p;
    };
    if (s === 0) return { r: l, g: l, b: l, a };
    return { r: canal(h + 1 / 3), g: canal(h), b: canal(h - 1 / 3), a };
  }
  const mistura = limpo.match(/^color-mix\(\s*in\s+[\w-]+\s*,\s*([\s\S]+)\)$/);
  if (mistura?.[1]) {
    // color-mix(in srgb, COR1 P%, COR2): mistura ponderada com alfa.
    const partes = dividirTopoFig(mistura[1]);
    const lerParte = (parte: string): { cor: Obj; peso: number } | null => {
      const m = parte.trim().match(/^([\s\S]+?)(?:\s+([\d.]+)%)?$/);
      if (!m) return null;
      const c = corCompleta(m[1]?.trim());
      if (!c) return null;
      return { cor: c, peso: m[2] === undefined ? -1 : Number(m[2]) / 100 };
    };
    const a = partes[0] ? lerParte(partes[0]) : null;
    const b = partes[1] ? lerParte(partes[1]) : null;
    if (a && b) {
      let pa = a.peso;
      let pb = b.peso;
      if (pa < 0 && pb < 0) {
        pa = 0.5;
        pb = 0.5;
      } else if (pa < 0) pa = 1 - pb;
      else if (pb < 0) pb = 1 - pa;
      const soma = pa + pb || 1;
      const alfaA = typeof a.cor.a === "number" ? a.cor.a : 1;
      const alfaB = typeof b.cor.a === "number" ? b.cor.a : 1;
      const alfa = (alfaA * pa + alfaB * pb) / soma;
      const misturar = (x: unknown, y: unknown) =>
        (Number(x) * alfaA * pa + Number(y) * alfaB * pb) /
        Math.max(0.0001, alfa * soma);
      return {
        r: Math.min(1, misturar(a.cor.r, b.cor.r)),
        g: Math.min(1, misturar(a.cor.g, b.cor.g)),
        b: Math.min(1, misturar(a.cor.b, b.cor.b)),
        a: alfa,
      };
    }
    if (a) return a.cor;
  }
  return cor(valor);
}

function dividirTopoFig(texto: string): string[] {
  const partes: string[] = [];
  let atual = "";
  let parenteses = 0;
  for (const c of texto) {
    if (c === "(") parenteses++;
    else if (c === ")") parenteses--;
    if (c === "," && parenteses === 0) {
      partes.push(atual.trim());
      atual = "";
    } else atual += c;
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

// --- Medida CSS -> px: rem/em/%/vw/vh/clamp/min/max/calc ---
export interface ContextoMedida {
  base?: number; // referência do %
  larguraViewport?: number;
  alturaViewport?: number;
  fonte?: number; // em
}

export function medida(
  valor: string | undefined,
  ctx: ContextoMedida = {},
): number | null {
  if (!valor) return null;
  const texto = valor.trim().toLowerCase();
  if (!texto || texto === "auto" || texto === "none" || texto === "normal")
    return null;
  let pos = 0;
  const pularEspacos = () => {
    while (texto[pos] === " ") pos++;
  };
  const expressao = (): number | null => {
    let resultado = termo();
    if (resultado === null) return null;
    for (;;) {
      pularEspacos();
      const op = texto[pos];
      if (op !== "+" && op !== "-") return resultado;
      pos++;
      const outro = termo();
      if (outro === null) return null;
      resultado = op === "+" ? resultado + outro : resultado - outro;
    }
  };
  const termo = (): number | null => {
    let resultado = fator();
    if (resultado === null) return null;
    for (;;) {
      pularEspacos();
      const op = texto[pos];
      if (op !== "*" && op !== "/") return resultado;
      pos++;
      const outro = fator();
      if (outro === null || (op === "/" && outro === 0)) return null;
      resultado = op === "*" ? resultado * outro : resultado / outro;
    }
  };
  const fator = (): number | null => {
    pularEspacos();
    if (texto[pos] === "-") {
      pos++;
      const v = fator();
      return v === null ? null : -v;
    }
    if (texto[pos] === "+") {
      pos++;
      return fator();
    }
    if (texto[pos] === "(") {
      pos++;
      const v = expressao();
      pularEspacos();
      if (texto[pos] === ")") pos++;
      return v;
    }
    const funcao = texto.slice(pos).match(/^(calc|clamp|min|max)\(/);
    if (funcao?.[1]) {
      pos += funcao[0].length;
      const argumentos: number[] = [];
      for (;;) {
        const v = expressao();
        if (v === null) return null;
        argumentos.push(v);
        pularEspacos();
        if (texto[pos] === ",") {
          pos++;
          continue;
        }
        break;
      }
      if (texto[pos] === ")") pos++;
      if (funcao[1] === "calc") return argumentos[0] ?? null;
      if (funcao[1] === "min") return Math.min(...argumentos);
      if (funcao[1] === "max") return Math.max(...argumentos);
      const [minimo = 0, preferido = 0, maximo = 0] = argumentos;
      return Math.max(minimo, Math.min(preferido, maximo));
    }
    const numero = texto
      .slice(pos)
      .match(/^([\d.]+)(px|rem|em|%|vw|vh|svh|dvh|svw|dvw|pt|ch|ex)?/);
    if (!numero?.[1]) return null;
    pos += numero[0].length;
    const n = Number(numero[1]);
    switch (numero[2]) {
      case "rem":
        return n * 16;
      case "em":
        return n * (ctx.fonte ?? 16);
      case "%":
        return ctx.base === undefined ? null : (n / 100) * ctx.base;
      case "vw":
      case "svw":
      case "dvw":
        return (n / 100) * (ctx.larguraViewport ?? 1440);
      case "vh":
      case "svh":
      case "dvh":
        return (n / 100) * (ctx.alturaViewport ?? 900);
      case "pt":
        return n * (4 / 3);
      case "ch":
        return n * 0.5 * (ctx.fonte ?? 16);
      case "ex":
        return n * 0.5 * (ctx.fonte ?? 16);
      default:
        return n;
    }
  };
  const resultado = expressao();
  pularEspacos();
  return resultado !== null && pos >= texto.length ? resultado : resultado;
}

function px(
  valor: string | undefined,
  ctx: ContextoMedida = {},
): number | null {
  return medida(valor, ctx);
}

// --- Gradiente CSS -> Paint GRADIENT_* (stops + transform) ---
function paintGradiente(ctx: Contexto, imagem: string): Obj | null {
  // Primeira camada de gradiente (background pode ter várias).
  const inicio = imagem.search(/(linear|radial)-gradient\(/i);
  if (inicio === -1) return null;
  const tipo = imagem.slice(inicio).toLowerCase().startsWith("linear")
    ? "linear"
    : "radial";
  const abre = imagem.indexOf("(", inicio);
  let nivel = 1;
  let j = abre + 1;
  while (j < imagem.length && nivel > 0) {
    if (imagem[j] === "(") nivel++;
    else if (imagem[j] === ")") nivel--;
    j++;
  }
  const partes = dividirTopoFig(imagem.slice(abre + 1, j - 1));
  let angulo = 180; // CSS: padrão é to bottom
  let indiceStops = 0;
  const primeira = (partes[0] ?? "").trim().toLowerCase();
  const anguloMatch = primeira.match(/^(-?[\d.]+)deg$/);
  const direcaoMatch = primeira.match(
    /^to\s+(top|bottom|left|right)(?:\s+(top|bottom|left|right))?$/,
  );
  if (anguloMatch) {
    angulo = Number(anguloMatch[1]);
    indiceStops = 1;
  } else if (direcaoMatch) {
    const vertical = [direcaoMatch[1], direcaoMatch[2]].find(
      (d) => d === "top" || d === "bottom",
    );
    const horizontal = [direcaoMatch[1], direcaoMatch[2]].find(
      (d) => d === "left" || d === "right",
    );
    const dx = horizontal === "right" ? 1 : horizontal === "left" ? -1 : 0;
    const dy = vertical === "bottom" ? 1 : vertical === "top" ? -1 : 0;
    angulo = (Math.atan2(dx, -dy) * 180) / Math.PI;
    indiceStops = 1;
  } else if (
    tipo === "radial" &&
    /^(circle|ellipse|closest|farthest|at\s)/.test(primeira)
  ) {
    indiceStops = 1;
  }
  const brutos = partes.slice(indiceStops);
  if (brutos.length < 2) return null;
  const stops: { cor: Obj; bruto: string; posicao: number | null }[] = [];
  for (const bruto of brutos) {
    const stop = bruto
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+(-?[\d.]+)(%|px|rem|em)(?:\s+-?[\d.]+(?:%|px|rem|em))?)?$/,
      );
    if (!stop?.[1]) return null;
    const c = corDeEstilo(ctx, stop[1].trim());
    if (!c) return null;
    // Posição em px/rem é absoluta; sem o tamanho da caixa, aproxima
    // em fração de 100px (padrão de pontinhos do hero etc.).
    const posicao =
      stop[2] === undefined
        ? null
        : stop[3] === "%"
          ? Number(stop[2]) / 100
          : Math.min(1, (Number(stop[2]) * (stop[3] === "px" ? 1 : 16)) / 100);
    stops.push({ cor: c, bruto: stop[1].trim(), posicao });
  }
  // Posições que faltam distribuem entre as vizinhas (regra CSS).
  if (stops[0] && stops[0].posicao === null) stops[0].posicao = 0;
  const ultimo = stops.at(-1);
  if (ultimo && ultimo.posicao === null) ultimo.posicao = 1;
  for (let i = 0; i < stops.length; i++) {
    if (stops[i]?.posicao !== null) continue;
    let j = i;
    while (j < stops.length && stops[j]?.posicao === null) j++;
    const inicio = stops[i - 1]?.posicao ?? 0;
    const fim = stops[j]?.posicao ?? 1;
    for (let k = i; k < j; k++) {
      const alvo = stops[k];
      if (alvo)
        alvo.posicao = inicio + ((fim - inicio) * (k - i + 1)) / (j - i + 1);
    }
    i = j - 1;
  }
  let transform: Obj;
  if (tipo === "linear") {
    const rad = (angulo * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    // u ao longo da direção, v perpendicular (conferido no .fig
    // real: to top = [[0,-1,1],[1,0,0]]).
    transform = {
      m00: dx,
      m01: dy,
      m02: 0.5 - 0.5 * (dx + dy),
      m10: -dy,
      m11: dx,
      m12: 0.5 - 0.5 * (-dy + dx),
    };
  } else {
    transform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
  }
  return {
    type: tipo === "linear" ? "GRADIENT_LINEAR" : "GRADIENT_RADIAL",
    opacity: 1,
    visible: true,
    blendMode: "NORMAL",
    stops: stops.map((s) => ({ color: s.cor, position: s.posicao ?? 0 })),
    // stopsVar espelha stops com o vínculo de cada parada.
    stopsVar: stops.map((s) => {
      const refVariavel = variavelDoPaint(ctx, s.bruto, s.cor, "fundo");
      return {
        color: s.cor,
        ...(refVariavel ? { colorVar: vinculoVariavel(refVariavel) } : {}),
        position: s.posicao ?? 0,
      };
    }),
    transform,
  };
}

// --- Geometria SVG (path/circle/rect/line/poly*) -> blob de comandos ---
type Comando = [number, [number, number][]];

function comandosDePontos(
  pontos: [number, number][],
  fechar: boolean,
): Comando[] {
  if (!pontos.length) return [];
  const comandos: Comando[] = [[1, [pontos[0] ?? [0, 0]]]];
  for (const ponto of pontos.slice(1)) comandos.push([2, [ponto]]);
  if (fechar) comandos.push([0, []]);
  return comandos;
}

function comandosElipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): Comando[] {
  const k = 0.5522847498;
  return [
    [1, [[cx + rx, cy]]],
    [
      4,
      [
        [cx + rx, cy + k * ry],
        [cx + k * rx, cy + ry],
        [cx, cy + ry],
      ],
    ],
    [
      4,
      [
        [cx - k * rx, cy + ry],
        [cx - rx, cy + k * ry],
        [cx - rx, cy],
      ],
    ],
    [
      4,
      [
        [cx - rx, cy - k * ry],
        [cx - k * rx, cy - ry],
        [cx, cy - ry],
      ],
    ],
    [
      4,
      [
        [cx + k * rx, cy - ry],
        [cx + rx, cy - k * ry],
        [cx + rx, cy],
      ],
    ],
    [0, []],
  ];
}

// Parser de path SVG (M/L/H/V/C/S/Q/T/A/Z, absoluto e relativo).
// Arco vira cúbicas; o resto é direto.
function comandosPath(d: string): Comando[] {
  // ".5.5" is two numbers in path data (arc radii glued); a
  // [\d.]+ token swallowed both into NaN and the glyph vanished.
  const tokens =
    d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const comandos: Comando[] = [];
  let i = 0;
  let atual: [number, number] = [0, 0];
  let inicio: [number, number] = [0, 0];
  let controleAnterior: [number, number] | null = null;
  let comandoAnterior = "";
  const numero = (): number => Number(tokens[i++] ?? 0);
  const ponto = (relativo: boolean): [number, number] => {
    const x = numero();
    const y = numero();
    return relativo ? [atual[0] + x, atual[1] + y] : [x, y];
  };
  while (i < tokens.length) {
    let comando = tokens[i] ?? "";
    if (/[A-Za-z]/.test(comando)) i++;
    else
      comando =
        comandoAnterior === "M"
          ? "L"
          : comandoAnterior === "m"
            ? "l"
            : comandoAnterior;
    if (!comando) break;
    const relativo = comando === comando.toLowerCase();
    switch (comando.toUpperCase()) {
      case "M": {
        atual = ponto(relativo);
        inicio = atual;
        comandos.push([1, [atual]]);
        comandoAnterior = relativo ? "l" : "L";
        continue;
      }
      case "L":
        atual = ponto(relativo);
        comandos.push([2, [atual]]);
        break;
      case "H": {
        const x = numero();
        atual = [relativo ? atual[0] + x : x, atual[1]];
        comandos.push([2, [atual]]);
        break;
      }
      case "V": {
        const y = numero();
        atual = [atual[0], relativo ? atual[1] + y : y];
        comandos.push([2, [atual]]);
        break;
      }
      case "C": {
        const c1 = ponto(relativo);
        const c2 = ponto(relativo);
        atual = ponto(relativo);
        comandos.push([4, [c1, c2, atual]]);
        controleAnterior = c2;
        comandoAnterior = comando;
        continue;
      }
      case "S": {
        const c1: [number, number] = controleAnterior
          ? [
              2 * atual[0] - controleAnterior[0],
              2 * atual[1] - controleAnterior[1],
            ]
          : atual;
        const c2 = ponto(relativo);
        atual = ponto(relativo);
        comandos.push([4, [c1, c2, atual]]);
        controleAnterior = c2;
        comandoAnterior = comando;
        continue;
      }
      case "Q": {
        const q = ponto(relativo);
        const fim = ponto(relativo);
        const c1: [number, number] = [
          atual[0] + (2 / 3) * (q[0] - atual[0]),
          atual[1] + (2 / 3) * (q[1] - atual[1]),
        ];
        const c2: [number, number] = [
          fim[0] + (2 / 3) * (q[0] - fim[0]),
          fim[1] + (2 / 3) * (q[1] - fim[1]),
        ];
        atual = fim;
        comandos.push([4, [c1, c2, atual]]);
        controleAnterior = q;
        comandoAnterior = comando;
        continue;
      }
      case "T": {
        const q: [number, number] = controleAnterior
          ? [
              2 * atual[0] - controleAnterior[0],
              2 * atual[1] - controleAnterior[1],
            ]
          : atual;
        const fim = ponto(relativo);
        const c1: [number, number] = [
          atual[0] + (2 / 3) * (q[0] - atual[0]),
          atual[1] + (2 / 3) * (q[1] - atual[1]),
        ];
        const c2: [number, number] = [
          fim[0] + (2 / 3) * (q[0] - fim[0]),
          fim[1] + (2 / 3) * (q[1] - fim[1]),
        ];
        atual = fim;
        comandos.push([4, [c1, c2, atual]]);
        controleAnterior = q;
        comandoAnterior = comando;
        continue;
      }
      case "A": {
        const rx = Math.abs(numero());
        const ry = Math.abs(numero());
        numero(); // rotação do eixo (aproximação sem rotação)
        const arcoGrande = numero() !== 0;
        const varredura = numero() !== 0;
        const fim = ponto(relativo);
        comandos.push(
          ...arcoParaCubicas(atual, fim, rx, ry, arcoGrande, varredura),
        );
        atual = fim;
        break;
      }
      case "Z":
        comandos.push([0, []]);
        atual = inicio;
        break;
      default:
        i++;
        continue;
    }
    controleAnterior = null;
    comandoAnterior = comando;
  }
  return comandos;
}

function arcoParaCubicas(
  de: [number, number],
  para: [number, number],
  rxBruto: number,
  ryBruto: number,
  arcoGrande: boolean,
  varredura: boolean,
): Comando[] {
  let rx = rxBruto;
  let ry = ryBruto;
  if (rx === 0 || ry === 0) return [[2, [para]]];
  const dx = (de[0] - para[0]) / 2;
  const dy = (de[1] - para[1]) / 2;
  const lambda = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const sinal = arcoGrande === varredura ? -1 : 1;
  const numerador = Math.max(
    0,
    rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx,
  );
  const denominador = rx * rx * dy * dy + ry * ry * dx * dx;
  const fator =
    sinal * Math.sqrt(denominador === 0 ? 0 : numerador / denominador);
  const cx = fator * ((rx * dy) / ry) + (de[0] + para[0]) / 2;
  const cy = fator * ((-ry * dx) / rx) + (de[1] + para[1]) / 2;
  const angulo = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const norma = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let a = Math.acos(Math.max(-1, Math.min(1, dot / (norma || 1))));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  const inicio = angulo(1, 0, (de[0] - cx) / rx, (de[1] - cy) / ry);
  let varreduraAngulo = angulo(
    (de[0] - cx) / rx,
    (de[1] - cy) / ry,
    (para[0] - cx) / rx,
    (para[1] - cy) / ry,
  );
  if (!varredura && varreduraAngulo > 0) varreduraAngulo -= 2 * Math.PI;
  if (varredura && varreduraAngulo < 0) varreduraAngulo += 2 * Math.PI;
  const segmentos = Math.max(
    1,
    Math.ceil(Math.abs(varreduraAngulo) / (Math.PI / 2)),
  );
  const passo = varreduraAngulo / segmentos;
  const k = (4 / 3) * Math.tan(passo / 4);
  const comandos: Comando[] = [];
  let theta = inicio;
  let pontoAtual = de;
  for (let s = 0; s < segmentos; s++) {
    const proximoTheta = theta + passo;
    const fim: [number, number] = [
      cx + rx * Math.cos(proximoTheta),
      cy + ry * Math.sin(proximoTheta),
    ];
    const c1: [number, number] = [
      pontoAtual[0] - k * rx * Math.sin(theta),
      pontoAtual[1] + k * ry * Math.cos(theta),
    ];
    const c2: [number, number] = [
      fim[0] + k * rx * Math.sin(proximoTheta),
      fim[1] - k * ry * Math.cos(proximoTheta),
    ];
    comandos.push([4, [c1, c2, fim]]);
    theta = proximoTheta;
    pontoAtual = fim;
  }
  return comandos;
}

function blobComandos(comandos: Comando[], escala: number): Uint8Array {
  const partes: number[] = [];
  const buf = new DataView(new ArrayBuffer(4));
  const f32 = (v: number) => {
    buf.setFloat32(0, finito(v * escala), true);
    partes.push(...new Uint8Array(buf.buffer));
  };
  for (const [comando, pontos] of comandos) {
    partes.push(comando);
    for (const [x, y] of pontos) {
      f32(x);
      f32(y);
    }
  }
  return Uint8Array.from(partes);
}

function geometriaSvg(no: No): Comando[] | null {
  const a = no.atributos ?? {};
  const num = (valor: string | undefined, padrao = 0) =>
    valor === undefined ? padrao : Number(valor) || 0;
  switch (no.tag) {
    case "path":
      return a.d ? comandosPath(a.d) : null;
    case "circle":
      return comandosElipse(num(a.cx), num(a.cy), num(a.r), num(a.r));
    case "ellipse":
      return comandosElipse(num(a.cx), num(a.cy), num(a.rx), num(a.ry));
    case "rect": {
      const x = num(a.x);
      const y = num(a.y);
      const w = num(a.width);
      const h = num(a.height);
      const r = Math.min(num(a.rx, num(a.ry)), w / 2, h / 2);
      if (!(r > 0))
        return comandosDePontos(
          [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
          ],
          true,
        );
      const k = 0.5522847498 * r;
      return [
        [1, [[x + r, y]]],
        [2, [[x + w - r, y]]],
        [
          4,
          [
            [x + w - r + k, y],
            [x + w, y + r - k],
            [x + w, y + r],
          ],
        ],
        [2, [[x + w, y + h - r]]],
        [
          4,
          [
            [x + w, y + h - r + k],
            [x + w - r + k, y + h],
            [x + w - r, y + h],
          ],
        ],
        [2, [[x + r, y + h]]],
        [
          4,
          [
            [x + r - k, y + h],
            [x, y + h - r + k],
            [x, y + h - r],
          ],
        ],
        [2, [[x, y + r]]],
        [
          4,
          [
            [x, y + r - k],
            [x + r - k, y],
            [x + r, y],
          ],
        ],
        [0, []],
      ];
    }
    case "line":
      return comandosDePontos(
        [
          [num(a.x1), num(a.y1)],
          [num(a.x2), num(a.y2)],
        ],
        false,
      );
    case "polyline":
    case "polygon": {
      const numeros = (a.points ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
      const pontos: [number, number][] = [];
      for (let i = 0; i + 1 < numeros.length; i += 2)
        pontos.push([numeros[i] ?? 0, numeros[i + 1] ?? 0]);
      return comandosDePontos(pontos, no.tag === "polygon");
    }
    default:
      return null;
  }
}

// Capture keeps the attribute's real case ("viewBox"); reading only
// "viewbox" made every icon scale 1 and the glyph landed displaced
// at viewBox size inside a smaller box.
function viewBoxOf(no: No): number[] {
  return (no.atributos?.viewBox ?? no.atributos?.viewbox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
}

const SVG_SHAPE_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "use",
]);

type Point = [number, number];

function flattenCommands(
  commands: Comando[],
): { points: Point[]; closed: boolean }[] {
  const subpaths: { points: Point[]; closed: boolean }[] = [];
  let current: Point[] = [];
  let cursor: Point = [0, 0];
  let start: Point = [0, 0];
  const flush = (closed: boolean) => {
    if (current.length > 1) subpaths.push({ points: current, closed });
    current = [];
  };
  for (const [command, points] of commands) {
    if (command === 1) {
      flush(false);
      cursor = points[0] ?? [0, 0];
      start = cursor;
      current = [cursor];
    } else if (command === 2) {
      cursor = points[0] ?? cursor;
      current.push(cursor);
    } else if (command === 4) {
      const [c1, c2, end] = points as [Point, Point, Point];
      const from = cursor;
      const steps = 12;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        current.push([
          u * u * u * from[0] +
            3 * u * u * t * c1[0] +
            3 * u * t * t * c2[0] +
            t * t * t * end[0],
          u * u * u * from[1] +
            3 * u * u * t * c1[1] +
            3 * u * t * t * c2[1] +
            t * t * t * end[1],
        ]);
      }
      cursor = end;
    } else if (command === 3) {
      const [control, end] = points as [Point, Point];
      const from = cursor;
      const steps = 16;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        current.push([
          u * u * from[0] + 2 * u * t * control[0] + t * t * end[0],
          u * u * from[1] + 2 * u * t * control[1] + t * t * end[1],
        ]);
      }
      cursor = end;
    } else if (command === 0) {
      if (
        current.length &&
        (Math.abs(cursor[0] - start[0]) > 1e-9 ||
          Math.abs(cursor[1] - start[1]) > 1e-9)
      )
        current.push(start);
      flush(true);
      cursor = start;
    }
  }
  flush(false);
  return subpaths;
}

function commandBounds(commands: Comando[]): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const sub of flattenCommands(commands))
    for (const [x, y] of sub.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}

function transformCommands(
  commands: Comando[],
  scale: number,
  dx: number,
  dy: number,
): Comando[] {
  return commands.map(([command, points]) => [
    command,
    points.map(([x, y]): Point => [x * scale + dx, y * scale + dy]),
  ]);
}

// strokeGeometry in the .fig format is the expanded stroke outline,
// not the center line. A center line there (on a FRAME, which is
// what shapes used to be) rendered as an empty square: the frame
// border, no glyph. Expand the stroke here, round caps/joins by
// default like the icon sets use.
function strokeOutlineCommands(
  commands: Comando[],
  width: number,
  lineCap: string,
  lineJoin: string,
): Comando[] {
  const half = width / 2;
  if (!(half > 0)) return [];
  const out: Comando[] = [];
  const normal = (a: Point, b: Point): Point => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  const arc = (
    center: Point,
    from: Point,
    to: Point,
    points: Point[],
  ): void => {
    let a0 = Math.atan2(from[1], from[0]);
    let a1 = Math.atan2(to[1], to[0]);
    let delta = a1 - a0;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    const steps = Math.max(2, Math.ceil(Math.abs(delta) / (Math.PI / 6)));
    for (let i = 1; i <= steps; i++) {
      const angle = a0 + (delta * i) / steps;
      points.push([
        center[0] + half * Math.cos(angle),
        center[1] + half * Math.sin(angle),
      ]);
    }
    void a1;
  };
  const offsetSide = (
    points: Point[],
    closed: boolean,
    side: 1 | -1,
  ): Point[] => {
    const result: Point[] = [];
    const count = points.length;
    const segmentNormal = (i: number): Point => {
      const a = points[i] as Point;
      const b = points[(i + 1) % count] as Point;
      const n = normal(a, b);
      return [n[0] * side, n[1] * side];
    };
    const vertexCount = closed ? count - 1 : count;
    for (let i = 0; i < vertexCount; i++) {
      const point = points[i] as Point;
      const prevIndex = closed ? (i - 1 + vertexCount) % vertexCount : i - 1;
      const nextIndex = closed ? i % vertexCount : i;
      const hasPrev = closed || i > 0;
      const hasNext = closed || i < count - 1;
      if (hasPrev && hasNext) {
        const nPrev = segmentNormal(prevIndex);
        const nNext = segmentNormal(nextIndex);
        if (lineJoin === "miter") {
          const mx = nPrev[0] + nNext[0];
          const my = nPrev[1] + nNext[1];
          const denom = 1 + nPrev[0] * nNext[0] + nPrev[1] * nNext[1];
          if (Math.abs(denom) > 0.2) {
            result.push([
              point[0] + (half * mx) / denom,
              point[1] + (half * my) / denom,
            ]);
            continue;
          }
        }
        result.push([point[0] + half * nPrev[0], point[1] + half * nPrev[1]]);
        if (lineJoin !== "bevel") arc(point, nPrev, nNext, result);
        else
          result.push([point[0] + half * nNext[0], point[1] + half * nNext[1]]);
      } else if (hasNext) {
        const n = segmentNormal(nextIndex);
        result.push([point[0] + half * n[0], point[1] + half * n[1]]);
      } else if (hasPrev) {
        const n = segmentNormal(prevIndex);
        result.push([point[0] + half * n[0], point[1] + half * n[1]]);
      }
    }
    return result;
  };
  const signedArea = (points: Point[]): number => {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i] as Point;
      const [x2, y2] = points[(i + 1) % points.length] as Point;
      area += x1 * y2 - x2 * y1;
    }
    return area / 2;
  };
  for (const sub of flattenCommands(commands)) {
    const points = sub.points.filter(
      (point, i) =>
        i === 0 ||
        Math.hypot(
          point[0] - (sub.points[i - 1]?.[0] ?? 0),
          point[1] - (sub.points[i - 1]?.[1] ?? 0),
        ) > 1e-9,
    );
    if (points.length < 2) continue;
    const left = offsetSide(points, sub.closed, 1);
    const right = offsetSide(points, sub.closed, -1);
    if (sub.closed) {
      // Outer ring and inner ring with opposite winding: the hole
      // stays a hole under NONZERO.
      const outer = signedArea(left) >= signedArea(right) ? left : right;
      const inner = outer === left ? right : left;
      out.push(...comandosDePontos(outer, true));
      out.push(...comandosDePontos([...inner].reverse(), true));
    } else {
      const polygon: Point[] = [...left];
      const endPoint = points[points.length - 1] as Point;
      const startPoint = points[0] as Point;
      if (lineCap === "round") {
        const nEnd = normal(points[points.length - 2] as Point, endPoint);
        arc(endPoint, nEnd, [-nEnd[0], -nEnd[1]], polygon);
      } else if (lineCap === "square") {
        const dir = normal(points[points.length - 2] as Point, endPoint);
        const tangent: Point = [dir[1], -dir[0]];
        const last = polygon[polygon.length - 1] as Point;
        polygon.push([
          last[0] + half * tangent[0],
          last[1] + half * tangent[1],
        ]);
        const firstRight = right[right.length - 1] as Point;
        polygon.push([
          firstRight[0] + half * tangent[0],
          firstRight[1] + half * tangent[1],
        ]);
      }
      polygon.push(...[...right].reverse());
      if (lineCap === "round") {
        const nStart = normal(startPoint, points[1] as Point);
        arc(startPoint, [-nStart[0], -nStart[1]], nStart, polygon);
      } else if (lineCap === "square") {
        const dir = normal(startPoint, points[1] as Point);
        const tangent: Point = [-dir[1], dir[0]];
        const last = polygon[polygon.length - 1] as Point;
        polygon.push([
          last[0] + half * tangent[0],
          last[1] + half * tangent[1],
        ]);
        const firstLeft = left[0] as Point;
        polygon.push([
          firstLeft[0] + half * tangent[0],
          firstLeft[1] + half * tangent[1],
        ]);
      }
      out.push(...comandosDePontos(polygon, true));
    }
  }
  return out;
}

function padding(no: No, lado: string, indice: number, base = 0): number {
  const ctx: ContextoMedida = { base };
  const direto = px(no.estilos[`padding-${lado}`], ctx);
  if (direto !== null) return direto;
  const partes = dividirEspacos(no.estilos.padding ?? "").map((v) =>
    px(v, ctx),
  );
  if (partes.some((p) => p === null)) return 0;
  if (partes.length === 1) return partes[0] ?? 0;
  if (partes.length === 2) return partes[indice % 2] ?? 0;
  if (partes.length === 3)
    return [partes[0], partes[1], partes[2], partes[1]][indice] ?? 0;
  if (partes.length === 4) return partes[indice] ?? 0;
  return 0;
}

function finito(v: number, padrao = 0): number {
  return Number.isFinite(v) ? Math.max(-1e6, Math.min(1e6, v)) : padrao;
}

const guid = (sessionID: number, localID: number): Obj => ({
  sessionID,
  localID,
});
const matriz = (x: number, y: number): Obj => ({
  m00: 1,
  m01: 0,
  m02: finito(x),
  m10: 0,
  m11: 1,
  m12: finito(y),
});

// Posição entre irmãos: string ordenável de largura fixa (como o
// exportador do FigCraft; o real usa frações, mas ordena igual).
function posicao(i: number): string {
  const chars = [33, 33, 33, 33];
  let v = i;
  for (let k = 3; k >= 0; k--) {
    chars[k] = 33 + (v % 94);
    v = Math.floor(v / 94);
  }
  return String.fromCharCode(...chars);
}

function nomeDoNo(no: No): string {
  const id = no.id ? `#${no.id}` : "";
  const classes = no.classes.length ? `.${no.classes.join(".")}` : "";
  return `${no.tag}${id}${classes}`;
}

const TAGS_TEXTO = new Set([
  "p",
  "span",
  "a",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "td",
  "th",
  "label",
  "button",
  "summary",
  "strong",
  "em",
  "output",
  "figcaption",
  "small",
  "code",
]);

const TAGS_NAO_TEXTO = new Set([
  "img",
  "input",
  "textarea",
  "select",
  "canvas",
  "svg",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "br",
  "hr",
  "iframe",
  "video",
  "audio",
  "::before",
  "::after",
]);

function ehTexto(no: No): boolean {
  if (no.filhos.length !== 0 || !no.texto) return false;
  if (TAGS_TEXTO.has(no.tag)) return true;
  // Folha com texto fora da lista (div.pg-titulo, dd, option...)
  // também é texto: virar FRAME apagava o conteúdo no .fig.
  return !TAGS_NAO_TEXTO.has(no.tag);
}

// Texto inline misto (h1/h2 com span colorido, p com strong/a):
// um TEXT só com runs. Emitir cada span como TEXT absoluto
// separado sobrepunha os pedaços no Figma real — o retângulo de
// span inline multilinha é a união das linhas e a métrica da
// fonte no Figma quebra diferente da do navegador ('em' atrás
// de 'software útil'). Um TEXT com characterStyleIDs deixa o
// Figma quebrar as linhas como um parágrafo só.
interface TextRun {
  text: string;
  node: No;
}

const INLINE_RUN_TAGS = new Set([
  "span", "a", "strong", "em", "code", "small", "b", "i", "u",
  "s", "mark", "sub", "sup", "time", "abbr", "cite", "label",
]);
const MERGED_TEXT_TAGS = new Set([
  "h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "td", "th",
  "label", "button", "a", "span", "div", "summary", "figcaption",
  "blockquote", "dt", "dd",
]);

function hasOwnBoxPaint(node: No): boolean {
  const bg = node.estilos["background-color"]?.trim().toLowerCase();
  if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") return true;
  const borderWidth = Number.parseFloat(node.estilos["border-width"] ?? "0");
  return borderWidth > 0 && node.estilos["border-style"] !== "none";
}

function collectTextRuns(node: No): TextRun[] | null {
  if (!MERGED_TEXT_TAGS.has(node.tag) || node.filhos.length === 0) return null;
  if (node.componente) return null;
  // Flex/grid com filhos block é layout, não parágrafo: fundir
  // apagava o espaçamento (seletor PT/EN) e a caixa do pai.
  if (/flex|grid/.test(node.estilos.display ?? "")) return null;
  const runs: TextRun[] = [];
  if (node.texto?.trim()) runs.push({ text: node.texto, node });
  const walk = (child: No): boolean => {
    if (child.oculto) return true;
    if (!INLINE_RUN_TAGS.has(child.tag) || hasOwnBoxPaint(child)) return false;
    const display = child.estilos.display;
    if (display && !/^(inline|inline-block|contents)$/.test(display)) return false;
    if (child.texto) runs.push({ text: child.texto, node: child });
    return child.filhos.every(walk);
  };
  if (!node.filhos.every(walk)) return null;
  const visible = runs.filter((run) => run.text.trim().length > 0);
  return visible.length > 1 ? visible : null;
}

function joinTextRuns(runs: TextRun[]): { characters: string; runRanges: { start: number; end: number; run: TextRun }[] } {
  let characters = "";
  const runRanges: { start: number; end: number; run: TextRun }[] = [];
  for (const run of runs) {
    const text = run.text.replaceAll("\0", "");
    if (!text) continue;
    if (characters && !/\s$/.test(characters) && !/^[\s.,;:!?%)\]]/.test(text)) {
      // Espaço só quando a captura mostra separação: runs
      // adjacentes (logo 'bruno'+'srz') não ganham espaço.
      const prev = runRanges.at(-1)?.run.node.retangulo;
      const cur = run.node.retangulo;
      const separated =
        !prev || !cur || cur.x > prev.x + prev.largura + 2 || cur.y > prev.y + 2;
      if (separated) characters += " ";
    }
    const start = characters.length;
    characters += text;
    runRanges.push({ start, end: characters.length, run });
  }
  return { characters, runRanges };
}

// A pilha do CSS não é a fonte do Figma: o primeiro nome costuma
// ser genérico/de sistema (-apple-system, ui-monospace, system-ui)
// e o Figma marca "fonte ausente" — foi o print do labs/tanstack.
// Pula genérica, de sistema e de emoji, usa a primeira fonte real
// da pilha (Inter, JetBrains Mono, Roboto...); se a pilha só tem
// genérica/de sistema, mapeia pra equivalente do Google Fonts,
// que o Figma já tem.
const FONTES_GENERICAS = new Map<string, string>([
  ["sans-serif", "Inter"],
  ["system-ui", "Inter"],
  ["ui-sans-serif", "Inter"],
  ["ui-rounded", "Inter"],
  ["serif", "Lora"],
  ["ui-serif", "Lora"],
  ["monospace", "Roboto Mono"],
  ["ui-monospace", "Roboto Mono"],
  ["cursive", "Caveat"],
  ["fantasy", "Archivo Black"],
  ["emoji", "Inter"],
  ["math", "Inter"],
  ["fangsong", "Inter"],
]);
// Fonte de sistema nomeada: não existe no Figma de quem abre em
// outra máquina. Equivalente do Google (métrica quando existe).
const FONTES_DE_SISTEMA = new Map<string, string>([
  ["-apple-system", "Inter"],
  ["blinkmacsystemfont", "Inter"],
  ["segoe ui", "Inter"],
  ["segoe wpc", "Inter"],
  // JetBrains Mono não existe na biblioteca do Figma de quem
  // abre (fonte ausente no Figma real): Roboto Mono é a mono
  // equivalente disponível.
  ["jetbrains mono", "Roboto Mono"],
  ["helvetica neue", "Inter"],
  ["helveticaneue-light", "Inter"],
  ["helvetica neue light", "Inter"],
  ["ubuntu", "Inter"],
  ["droid sans", "Inter"],
  ["helvetica", "Inter"],
  ["arial", "Arimo"],
  ["arial narrow", "Arimo"],
  ["times new roman", "Tinos"],
  ["times", "Tinos"],
  ["georgia", "Lora"],
  ["courier new", "Cousine"],
  ["courier", "Cousine"],
  ["sfmono-regular", "Roboto Mono"],
  ["sf mono", "Roboto Mono"],
  ["menlo", "Roboto Mono"],
  ["monaco", "Roboto Mono"],
  ["consolas", "Roboto Mono"],
  ["liberation mono", "Cousine"],
  ["liberation sans", "Arimo"],
  ["liberation serif", "Tinos"],
  ["dejavu sans", "Inter"],
  ["dejavu serif", "Lora"],
  ["dejavu sans mono", "Roboto Mono"],
  ["tahoma", "Inter"],
  ["verdana", "Inter"],
  ["trebuchet ms", "Inter"],
  ["apple color emoji", "Inter"],
  ["segoe ui emoji", "Inter"],
  ["segoe ui symbol", "Inter"],
  ["noto color emoji", "Inter"],
]);

export function resolverFamilia(pilha: string | undefined): string {
  let reserva: string | undefined;
  for (const parte of dividirTopo(pilha ?? "")) {
    const nome = parte
      .trim()
      .replace(/^["']|["']$/g, "")
      .trim();
    if (!nome || /^(var|env)\(/i.test(nome)) continue;
    const chave = nome.toLowerCase();
    if (["inherit", "initial", "unset", "revert"].includes(chave)) continue;
    const equivalente =
      FONTES_GENERICAS.get(chave) ?? FONTES_DE_SISTEMA.get(chave);
    if (equivalente) {
      // Genérica/de sistema só vira a fonte se nenhuma real
      // aparecer depois na pilha; a primeira reserva manda
      // (ui-monospace antes de monospace = mono, não sans).
      reserva ??= equivalente;
      continue;
    }
    return nome;
  }
  return reserva ?? "Inter";
}

function fonte(no: No): { familia: string; estilo: string; tamanho: number } {
  const familia = resolverFamilia(no.estilos["font-family"]);
  const peso = no.estilos["font-weight"] ?? "";
  let estilo =
    peso === "bold" || Number(peso) >= 700
      ? "Bold"
      : Number(peso) >= 600
        ? "Semi Bold"
        : Number(peso) >= 500
          ? "Medium"
          : "Regular";
  // Roboto Mono has no Semi Bold style in Figma: shipping it
  // renders 36 missing-font items with a fallback metric.
  // Bold keeps the same mono advance, so geometry is unchanged.
  if (familia === "Roboto Mono" && estilo === "Semi Bold") estilo = "Bold";
  return { familia, estilo, tamanho: px(no.estilos["font-size"]) ?? 16 };
}

interface Tamanho {
  largura: number;
  altura: number;
}

// --- Layout: caixa real de cada nó (largura, altura e posição dos
// filhos), com ou sem retângulo do navegador.
//
// Era aqui o abismo pro Export to Figma: sem retângulo, todo filho
// ganhava a largura inteira do pai (card de grid esticado em
// largura absurda), grid virava pilha vertical, oculto ocupava
// espaço e a tela tinha altura de viewport com o conteúdo
// transbordando pra baixo do frame. Agora: block/flex/grid/inline
// de verdade, margem (auto centra), padding/borda, oculto fora do
// fluxo, absoluto fora do fluxo e frame com a altura da página.
// Com retângulo (Playwright/CDP), o retângulo manda.
interface Caixa {
  largura: number;
  altura: number;
  filhos: { no: No; x: number; y: number; caixa: Caixa }[];
}

interface OpcoesMedir {
  rotacaoAncestral?: number;
  preencher?: boolean;
  larguraForcada?: number;
  alturaForcada?: number;
}

// Scroll region fit: a static Figma frame has no horizontal
// scroll, so content wider than its overflow-x:auto wrap (the
// repos table at 420px, Topics column cut; the Playground tabs
// row, Jogo tab cut) is scaled to fit the wrap with a small
// inset — geometry, font and padding together, like zooming
// out. A multi-child row fits only when the scale stays
// readable (>= 0.4); long tracks (carousel) keep their clip:
// each item fits, the track scrolls by design.
function scaleBox(box: Caixa, scale: number): Caixa {
  return {
    largura: box.largura * scale,
    altura: box.altura * scale,
    filhos: box.filhos.map((filho) => ({
      no: scaleNode(filho.no, scale),
      x: filho.x * scale,
      y: filho.y * scale,
      caixa: scaleBox(filho.caixa, scale),
    })),
  };
}

const SCALED_STYLE_PROPS = [
  "font-size",
  "line-height",
  "letter-spacing",
  "padding",
  "padding-left",
  "padding-right",
  "padding-top",
  "padding-bottom",
  "border-radius",
  "gap",
  "row-gap",
  "column-gap",
  "width",
  "height",
];

function scaleNode(node: No, scale: number): No {
  const estilos = { ...node.estilos };
  for (const prop of SCALED_STYLE_PROPS) {
    const value = estilos[prop];
    if (!value) continue;
    estilos[prop] = value.replace(
      /(-?[\d.]+)px/g,
      (_match, amount: string) => `${Number(amount) * scale}px`,
    );
  }
  return {
    ...node,
    estilos,
    filhos: node.filhos.map((filho) => scaleNode(filho, scale)),
  };
}

const TAGS_INLINE = new Set([
  "span",
  "a",
  "strong",
  "em",
  "code",
  "small",
  "label",
  "abbr",
  "cite",
  "mark",
  "sub",
  "sup",
  "time",
  "b",
  "i",
  "u",
  "s",
]);

function dividirEspacos(texto: string): string[] {
  const partes: string[] = [];
  let atual = "";
  let parenteses = 0;
  for (const c of texto) {
    if (c === "(") parenteses++;
    else if (c === ")") parenteses--;
    if (/\s/.test(c) && parenteses === 0) {
      if (atual) partes.push(atual);
      atual = "";
    } else atual += c;
  }
  if (atual) partes.push(atual);
  return partes;
}

// Margem dos 4 lados; auto vira flag (centra no block, empurra no flex).
function margens(
  no: No,
  base: number,
): {
  topo: number;
  direita: number;
  baixo: number;
  esquerda: number;
  autoEsquerda: boolean;
  autoDireita: boolean;
  autoTopo: boolean;
} {
  const ctx: ContextoMedida = { base };
  const bruto: (string | undefined)[] = [
    undefined,
    undefined,
    undefined,
    undefined,
  ];
  const partes = dividirEspacos(no.estilos.margin ?? "");
  if (partes.length === 1) bruto.fill(partes[0]);
  else if (partes.length === 2) {
    bruto[0] = bruto[2] = partes[0];
    bruto[1] = bruto[3] = partes[1];
  } else if (partes.length === 3) {
    bruto[0] = partes[0];
    bruto[1] = bruto[3] = partes[1];
    bruto[2] = partes[2];
  } else if (partes.length >= 4) {
    bruto[0] = partes[0];
    bruto[1] = partes[1];
    bruto[2] = partes[2];
    bruto[3] = partes[3];
  }
  const lados = ["top", "right", "bottom", "left"] as const;
  const valores = lados.map((lado, i) => {
    const direto = no.estilos[`margin-${lado}`];
    return direto !== undefined ? direto : bruto[i];
  });
  const numero = (v: string | undefined) =>
    v === undefined || v.trim() === "auto" ? 0 : (px(v, ctx) ?? 0);
  return {
    topo: numero(valores[0]),
    direita: numero(valores[1]),
    baixo: numero(valores[2]),
    esquerda: numero(valores[3]),
    autoEsquerda: valores[3]?.trim() === "auto",
    autoDireita: valores[1]?.trim() === "auto",
    autoTopo: valores[0]?.trim() === "auto",
  };
}

function bordas(no: No): { h: number; v: number } {
  if (
    no.estilos["border-style"] === "none" ||
    no.estilos["border-style"] === "hidden"
  )
    return { h: 0, v: 0 };
  const largura = px(no.estilos["border-width"]) ?? 0;
  return { h: largura * 2, v: largura * 2 };
}

// Largura do texto estimado por caractere (Inter/mono): é o que
// decide quebra de linha sem navegador.
function larguraTexto(no: No, texto: string): number {
  const f = fonte(no);
  const mono = /mono|code|courier/i.test(f.familia);
  const espacamento =
    px(no.estilos["letter-spacing"], { fonte: f.tamanho }) ?? 0;
  let soma = 0;
  for (const c of texto) {
    let fator: number;
    if (mono) fator = 0.6;
    else if (c === " ") fator = 0.28;
    else if ("ilj.,:;'|!()[]".includes(c)) fator = 0.3;
    else if ("mwMW@".includes(c)) fator = 0.88;
    else if (c >= "A" && c <= "Z") fator = 0.68;
    else if (c >= "0" && c <= "9") fator = 0.56;
    else if (c === "-") fator = 0.36;
    else fator = 0.52;
    soma += fator * f.tamanho + espacamento;
  }
  if (f.estilo === "Bold" || f.estilo === "Semi Bold") soma *= 1.03;
  if (no.estilos["text-transform"] === "uppercase") soma *= 1.08;
  return soma;
}

function alturaLinha(no: No): number {
  const f = fonte(no);
  const lh = px(no.estilos["line-height"], { fonte: f.tamanho });
  if (lh !== null && lh > 0) return lh < 4 ? lh * f.tamanho : lh;
  return f.tamanho * 1.4;
}

// Linhas do texto quebrando por palavra na largura dada.
function linhasTexto(no: No, texto: string, largura: number): number {
  if (no.estilos["white-space"] === "nowrap") return 1;
  let linhas = 0;
  for (const paragrafo of texto.split("\n")) {
    const palavras = paragrafo.split(/\s+/).filter(Boolean);
    if (!palavras.length) {
      linhas++;
      continue;
    }
    let atual = 0;
    linhas++;
    for (const palavra of palavras) {
      const w = larguraTexto(no, palavra);
      const espaco = atual > 0 ? larguraTexto(no, " ") : 0;
      if (atual > 0 && atual + espaco + w > largura) {
        linhas++;
        atual = w;
      } else atual += espaco + w;
    }
  }
  return Math.max(1, linhas);
}

function filhosDe(no: No): No[] {
  const filhos = [...no.filhos];
  // Gráfico/grafo reconhecido com bitmap capturado: o texto
  // extraído é conteúdo do papel (equivalência), não desenho —
  // como span ele comprimia os rótulos ordenados sobre a caixa
  // vazia no Figma real. O bitmap já traz barras e rótulos.
  const recognizedChart =
    (no.atributos?.["data-briefing-reconhecido"] === "grafico" ||
      no.atributos?.["data-briefing-reconhecido"] === "grafo") &&
    Boolean(no.imagem);
  // Texto misto (label "Nome" + input, botão + svg): o texto
  // direto vira filho, senão some no .fig.
  if (no.texto && no.tag !== "img" && !ehTexto(no) && !recognizedChart) {
    const herdados: Record<string, string> = {};
    for (const prop of [
      "color",
      "font-family",
      "font-size",
      "font-weight",
      "font-style",
      "line-height",
      "letter-spacing",
      "text-align",
      "text-transform",
      "white-space",
    ]) {
      const valor = no.estilos[prop];
      if (valor) herdados[prop] = valor;
    }
    // Retângulo do texto direto: sem ele o span nascia no padding
    // do pai e o ::before em fluxo (▶ do botão Rodar) pintava por
    // cima do texto. Pseudo antes desloca pelo tamanho + gap;
    // flex/grid centrado centra na caixa de conteúdo.
    const parentRect = no.retangulo;
    const pseudoBefore = filhos.find(
      (filho) => filho.tag === "::before" && !filho.oculto && filho.retangulo,
    );
    const gapPx =
      px(no.estilos["column-gap"] ?? dividirEspacos(no.estilos.gap ?? "")[1] ??
        dividirEspacos(no.estilos.gap ?? "")[0]) ?? 0;
    const padLeft = padding(no, "left", 3, parentRect?.largura ?? 0);
    const padRight = padding(no, "right", 1, parentRect?.largura ?? 0);
    const padTop = padding(no, "top", 0, parentRect?.largura ?? 0);
    const padBottom = padding(no, "bottom", 2, parentRect?.largura ?? 0);
    const textWidth = larguraTexto(no, no.texto);
    const textHeight = alturaLinha(no);
    const flexRowParent =
      /^(inline-)?flex$/.test(no.estilos.display ?? "") &&
      no.estilos["flex-direction"] !== "column" &&
      no.estilos["flex-direction"] !== "column-reverse";
    const gridCenterParent =
      /^(inline-)?grid$/.test(no.estilos.display ?? "") &&
      (no.estilos["place-items"]?.includes("center") ||
        (no.estilos["align-items"] === "center" &&
          (no.estilos["justify-items"] === "center" ||
            no.estilos["justify-content"] === "center")));
    const syntheticRect = parentRect
      ? {
          x:
            parentRect.x +
            padLeft +
            (pseudoBefore?.retangulo
              ? pseudoBefore.retangulo.largura + gapPx
              : gridCenterParent
                ? Math.max(
                    0,
                    (parentRect.largura - padLeft - padRight - textWidth) / 2,
                  )
                : 0),
          y:
            parentRect.y +
            ((flexRowParent && no.estilos["align-items"] === "center") ||
            gridCenterParent
              ? Math.max(
                  padTop,
                  (parentRect.altura - textHeight) / 2,
                )
              : padTop),
          largura: Math.min(
            textWidth,
            Math.max(1, parentRect.largura - padLeft - padRight),
          ),
          altura: Math.min(
            textHeight,
            Math.max(1, parentRect.altura - padTop - padBottom),
          ),
        }
      : undefined;
    const syntheticSpan: No = {
      tag: "span",
      classes: [],
      estilos: { ...herdados, display: "inline" },
      ...(syntheticRect ? { retangulo: syntheticRect } : {}),
      // A cor herdada carrega a evidência de constante entre
      // temas: sem isso o span sintético de input/textarea com
      // texto branco constante sobre painel escuro ligava no
      // token --text (valor do escuro) e sumia no modo claro.
      ...(no.coresConstantes?.includes("color")
        ? { coresConstantes: ["color"] }
        : {}),
      texto: no.texto,
      filhos: [],
    };
    // ::before é o primeiro item em fluxo: o texto vem depois dele.
    const pseudoIndex = pseudoBefore ? filhos.indexOf(pseudoBefore) : -1;
    filhos.splice(pseudoIndex + 1, 0, syntheticSpan);
  }
  return filhos;
}

function ehInline(no: No): boolean {
  const display = no.estilos.display;
  if (display) return display.startsWith("inline");
  return TAGS_INLINE.has(no.tag);
}

function ehAbsoluto(no: No): boolean {
  return no.estilos.position === "absolute" || no.estilos.position === "fixed";
}

// Simplified CSS paint order among siblings: explicit z-index on a
// positioned element (or flex/grid item) wins; everything else
// keeps DOM order at 0. The comparator mirrors this rule.
function paintOrderKey(no: No): number {
  const z = Number(no.estilos["z-index"]);
  if (!Number.isFinite(z)) return 0;
  const positioned =
    no.estilos.position !== undefined && no.estilos.position !== "static";
  return positioned ? z : 0;
}

// Largura intrínseca (shrink-to-fit), limitada ao teto quando o
// conteúdo pode quebrar; nowrap/flex sem shrink estoura de verdade.
function larguraIntrinseca(
  no: No,
  teto: number,
  viewport: { largura: number; altura: number },
  profundidade = 0,
): number {
  if (no.retangulo) return no.retangulo.largura;
  const ctx: ContextoMedida = {
    base: teto,
    larguraViewport: viewport.largura,
    alturaViewport: viewport.altura,
  };
  const css = px(no.estilos.width, ctx);
  const padH =
    padding(no, "left", 3, teto) + padding(no, "right", 1, teto) + bordas(no).h;
  if (css !== null)
    return no.estilos["box-sizing"] === "content-box" ? css + padH : css;
  if (ehTexto(no)) return larguraTexto(no, no.texto ?? "") + padH;
  if (no.tag === "img")
    return Math.min(no.imagem?.largura ?? 300, Math.max(teto, 0)) || 300;
  if (no.tag === "svg") {
    const viewBox = viewBoxOf(no);
    return viewBox[2] && viewBox[2] <= 64 ? viewBox[2] : 24;
  }
  if (no.tag === "input" || no.tag === "select")
    return Math.max(120, larguraTexto(no, no.texto ?? "") + padH + 16);
  if (profundidade > 12) return Math.min(teto, 200);
  const filhos = filhosDe(no).filter((f) => !f.oculto && !ehAbsoluto(f));
  if (!filhos.length) {
    return no.texto ? larguraTexto(no, no.texto) + padH : padH;
  }
  const gap = px(no.estilos.gap ?? no.estilos["column-gap"], ctx) ?? 0;
  const display = no.estilos.display;
  let conteudo: number;
  if (
    (display === "flex" || display === "inline-flex") &&
    no.estilos["flex-direction"] !== "column"
  ) {
    conteudo =
      filhos.reduce(
        (s, f) =>
          s +
          larguraIntrinseca(f, teto, viewport, profundidade + 1) +
          margens(f, teto).esquerda +
          margens(f, teto).direita,
        0,
      ) +
      gap * Math.max(0, filhos.length - 1);
    if (no.estilos["flex-wrap"] === "wrap") conteudo = Math.min(conteudo, teto);
  } else if (display === "grid" || display === "inline-grid") {
    const colunas = colunasGrid(no, teto, viewport, filhos.length);
    conteudo = colunas.reduce((s, c) => s + c, 0) + gap * (colunas.length - 1);
  } else {
    conteudo = Math.max(
      ...filhos.map(
        (f) =>
          larguraIntrinseca(f, teto, viewport, profundidade + 1) +
          margens(f, teto).esquerda +
          margens(f, teto).direita,
      ),
    );
  }
  const total = conteudo + padH;
  const maxLargura = px(no.estilos["max-width"], ctx);
  return maxLargura !== null ? Math.min(total, maxLargura) : total;
}

// Trilhas do grid-template-columns resolvidas em px.
function colunasGrid(
  no: No,
  interna: number,
  viewport: { largura: number; altura: number },
  totalItens: number,
): number[] {
  const ctx: ContextoMedida = {
    base: interna,
    larguraViewport: viewport.largura,
    alturaViewport: viewport.altura,
  };
  const gap = px(no.estilos["column-gap"] ?? no.estilos.gap, ctx) ?? 0;
  const modelo = no.estilos["grid-template-columns"]?.trim();
  if (!modelo || modelo === "none") return [interna];
  interface Trilha {
    fixo?: number;
    fr?: number;
    minimo: number;
    auto?: boolean;
  }
  const trilhas: Trilha[] = [];
  const lerTrilha = (parte: string): Trilha => {
    const minmax = parte.match(/^minmax\(([\s\S]+)\)$/);
    if (minmax?.[1]) {
      const [minimoBruto = "0", maximoBruto = "1fr"] = dividirTopo(minmax[1]);
      const minimo = px(minimoBruto.trim(), ctx) ?? 0;
      const fr = maximoBruto.trim().match(/^([\d.]+)fr$/);
      if (fr) return { fr: Number(fr[1]), minimo };
      const maximo = px(maximoBruto.trim(), ctx);
      return {
        fixo: Math.max(minimo, Math.min(maximo ?? minimo, interna)),
        minimo,
      };
    }
    const fr = parte.match(/^([\d.]+)fr$/);
    if (fr) return { fr: Number(fr[1]), minimo: 0 };
    if (parte === "auto" || parte === "max-content" || parte === "min-content")
      return { auto: true, minimo: 0 };
    return { fixo: px(parte, ctx) ?? 0, minimo: 0 };
  };
  for (const parte of dividirEspacos(modelo)) {
    const repeat = parte.match(/^repeat\(([\s\S]+)\)$/);
    if (repeat?.[1]) {
      const [quantidade = "", ...resto] = dividirTopo(repeat[1]);
      const trilhaTexto = resto.join(",").trim();
      if (
        quantidade.trim() === "auto-fit" ||
        quantidade.trim() === "auto-fill"
      ) {
        const trilha = lerTrilha(trilhaTexto);
        const minimo = Math.max(1, trilha.minimo || trilha.fixo || 200);
        let n = Math.max(1, Math.floor((interna + gap) / (minimo + gap)));
        if (quantidade.trim() === "auto-fit")
          n = Math.min(n, Math.max(1, totalItens));
        for (let i = 0; i < n; i++) trilhas.push({ ...trilha });
      } else {
        const n = Math.max(1, Number(quantidade) || 1);
        for (const sub of dividirEspacos(trilhaTexto))
          for (let i = 0; i < n; i++) trilhas.push(lerTrilha(sub));
      }
      continue;
    }
    trilhas.push(lerTrilha(parte));
  }
  if (!trilhas.length) return [interna];
  const filhos = filhosDe(no).filter((f) => !f.oculto && !ehAbsoluto(f));
  const larguras = trilhas.map((trilha, i) => {
    if (trilha.fixo !== undefined) return trilha.fixo;
    if (trilha.auto) {
      const itens = filhos.filter((_, indice) => indice % trilhas.length === i);
      return itens.length
        ? Math.max(...itens.map((f) => larguraIntrinseca(f, interna, viewport)))
        : 0;
    }
    return trilha.minimo;
  });
  const totalFr = trilhas.reduce((s, t) => s + (t.fr ?? 0), 0);
  if (totalFr > 0) {
    const fixo =
      trilhas.reduce(
        (s, trilha, i) => s + (trilha.fr ? 0 : (larguras[i] ?? 0)),
        0,
      ) +
      gap * (trilhas.length - 1);
    // minmax(min, 1fr): min é piso da trilha, não base somada ao fr
    // (era o hero com a coluna visual maior que a do texto).
    let restante = Math.max(0, interna - fixo);
    let frRestante = totalFr;
    const pendentes = trilhas
      .map((trilha, i) => ({ trilha, i }))
      .filter(({ trilha }) => trilha.fr);
    for (const { trilha, i } of pendentes) {
      const proporcional = (restante * (trilha.fr ?? 0)) / frRestante;
      if (proporcional < trilha.minimo) {
        larguras[i] = trilha.minimo;
        restante -= trilha.minimo;
        frRestante -= trilha.fr ?? 0;
      }
    }
    for (const { trilha, i } of pendentes) {
      if ((larguras[i] ?? 0) <= trilha.minimo && frRestante > 0)
        larguras[i] = Math.max(
          trilha.minimo,
          (restante * (trilha.fr ?? 0)) / frRestante,
        );
    }
  }
  return larguras;
}

function spanGrid(no: No): number {
  const valor = no.estilos["grid-column"] ?? "";
  const span = valor.match(/span\s+(\d+)/);
  if (span) return Math.max(1, Number(span[1]));
  const faixa = valor.match(/^(\d+)\s*\/\s*(-?\d+)$/);
  if (faixa && Number(faixa[2]) > 0)
    return Math.max(1, Number(faixa[2]) - Number(faixa[1]));
  return 1;
}

// Rotação CSS do nó (computed style vem como matrix(a,b,c,d,tx,ty)).
// Retângulo capturado de elemento rotacionado é o AABB: emitir
// filhos com coordenadas AABB dentro de frame rotacionado
// sobrepunha as linhas do terminal do hero no Figma real.
function rotationOf(no: No): number {
  const transform = no.estilos.transform ?? "";
  const matrix = transform.match(
    /matrix\((-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+),/,
  );
  if (matrix) return Math.atan2(Number(matrix[2]), Number(matrix[1]));
  const rotate = transform.match(/rotate\((-?[\d.]+)deg\)/);
  return rotate ? (Number(rotate[1]) * Math.PI) / 180 : 0;
}

function unrotatedSize(
  largura: number,
  altura: number,
  angulo: number,
): { largura: number; altura: number } {
  const cos = Math.abs(Math.cos(angulo));
  const sen = Math.abs(Math.sin(angulo));
  const det = cos * cos - sen * sen;
  if (Math.abs(det) < 0.01) return { largura, altura };
  return {
    largura: Math.max(0, (largura * cos - altura * sen) / det),
    altura: Math.max(0, (altura * cos - largura * sen) / det),
  };
}

function medir(
  no: No,
  larguraDisp: number,
  viewport: { largura: number; altura: number },
  opcoes: OpcoesMedir = {},
): Caixa {
  const ctxLargura: ContextoMedida = {
    base: larguraDisp,
    larguraViewport: viewport.largura,
    alturaViewport: viewport.altura,
  };
  const ctxAltura: ContextoMedida = { ...ctxLargura, base: viewport.altura };
  const padL = padding(no, "left", 3, larguraDisp);
  const padR = padding(no, "right", 1, larguraDisp);
  const padT = padding(no, "top", 0, larguraDisp);
  const padB = padding(no, "bottom", 2, larguraDisp);
  const borda = bordas(no);
  const margem = margens(no, larguraDisp);
  const borderBox = no.estilos["box-sizing"] !== "content-box";

  // Retângulo do navegador manda: posição dos filhos é o retângulo
  // deles menos o do pai (scroll em 0 na captura).
  if (no.retangulo) {
    const angulo = rotationOf(no) || (opcoes.rotacaoAncestral ?? 0);
    const tamanhoReal = angulo
      ? unrotatedSize(no.retangulo.largura, no.retangulo.altura, angulo)
      : { largura: no.retangulo.largura, altura: no.retangulo.altura };
    const filhosBrutos = filhosDe(no);
    const visibleChildren = filhosBrutos.filter((filho) => !filho.oculto);
    // Scroll fit (see scaleBox): single wide child (table) or a
    // single row of children (Playground tabs) wider than the
    // overflow-x:auto wrap scales to the inner width minus a
    // 3% inset, so the last column/tab does not touch the wrap
    // border in the static frame. Long tracks scale below 0.4
    // and keep clipping by design (carousel).
    const scrollFit = ((): {
      scale: number;
      contentLeft: number;
      inset: number;
    } | null => {
      const overflowX = `${no.estilos.overflow ?? ""} ${no.estilos["overflow-x"] ?? ""}`;
      if (!/auto|scroll/.test(overflowX) || !no.retangulo) return null;
      const rects = visibleChildren
        .map((filho) => filho.retangulo)
        .filter((rect) => rect && rect.largura > 0);
      if (!rects.length || rects.length !== visibleChildren.length)
        return null;
      const singleRow =
        Math.max(...rects.map((rect) => rect?.y ?? 0)) -
          Math.min(...rects.map((rect) => rect?.y ?? 0)) <=
        4;
      if (visibleChildren.length > 1 && !singleRow) return null;
      const contentLeft =
        Math.min(...rects.map((rect) => rect?.x ?? 0)) - no.retangulo.x;
      const contentRight =
        Math.max(
          ...rects.map((rect) => (rect?.x ?? 0) + (rect?.largura ?? 0)),
        ) - no.retangulo.x;
      const contentWidth = contentRight - contentLeft;
      const innerWidth = no.retangulo.largura - padL - padR;
      if (!contentWidth || !innerWidth || contentWidth <= innerWidth + 2)
        return null;
      const scale = (innerWidth / contentWidth) * 0.97;
      // Single wide child (table) fits down to 0.4; a row of
      // children only when the overflow is modest (tabs 0.88) —
      // a carousel track at 0.52 on wide clips by design.
      if (scale < (visibleChildren.length > 1 ? 0.75 : 0.4)) return null;
      return {
        scale,
        contentLeft,
        inset: (innerWidth - contentWidth * scale) / 2,
      };
    })();
    const filhos = filhosBrutos.map((filhoBruto) => {
      const scale =
        scrollFit && !filhoBruto.oculto ? scrollFit.scale : 1;
      const filho = scale < 1 ? scaleNode(filhoBruto, scale) : filhoBruto;
      const caixaMedida = medir(
        filhoBruto,
        no.retangulo?.largura ?? larguraDisp,
        viewport,
        {
          preencher: false,
          ...(angulo ? { rotacaoAncestral: angulo } : {}),
        },
      );
      const caixa = scale < 1 ? scaleBox(caixaMedida, scale) : caixaMedida;
      let x = filho.retangulo
        ? filho.retangulo.x - (no.retangulo?.x ?? 0)
        : padL;
      let y = filho.retangulo
        ? filho.retangulo.y - (no.retangulo?.y ?? 0)
        : padT;
      if (scrollFit && scale < 1 && filho.retangulo) {
        x = padL + scrollFit.inset + (x - scrollFit.contentLeft) * scale;
        y = padT + (y - padT) * scale;
      } else if (!angulo && filho.retangulo && !filhoBruto.oculto) {
        // Frame-edge clamp: an absolutely positioned control
        // half outside the viewport (carousel arrows at 420px,
        // translate(-50%) past the section padding) is cut by
        // the frame clip in Figma. Shift it just inside, with
        // a 2px inset; mostly-outside decorative bleed and
        // clipped parents keep their design position.
        const position = filhoBruto.estilos.position;
        const parentOverflow = `${no.estilos.overflow ?? ""} ${no.estilos["overflow-x"] ?? ""}`;
        if (
          (position === "absolute" || position === "fixed") &&
          !/hidden|clip|auto|scroll/.test(parentOverflow)
        ) {
          const absX = filho.retangulo.x;
          const absRight = absX + filho.retangulo.largura;
          if (absX < 0 && absX > -filho.retangulo.largura / 2)
            x += -absX + 2;
          else if (
            absRight > viewport.largura &&
            absRight - viewport.largura < filho.retangulo.largura / 2
          )
            x -= absRight - viewport.largura + 2;
        }
        // Edge label inset: a short letter-spaced label flush
        // with its parent's left edge (contato 01/02/03) reads
        // glued to the margin and Figma tracking after the last
        // glyph clips it; give it a 2px inset.
        const labelText = filhoBruto.texto?.trim() ?? "";
        const letterSpacing =
          px(filhoBruto.estilos["letter-spacing"], {
            fonte: px(filhoBruto.estilos["font-size"]) ?? 16,
          }) ?? 0;
        if (
          labelText &&
          labelText.length <= 12 &&
          letterSpacing > 0 &&
          x <= 0.5
        )
          x += 2;
      }
      if (angulo && filho.retangulo) {
        // Centro do filho no AABB do pai -> espaço sem rotação.
        const paiRect = no.retangulo as NonNullable<No["retangulo"]>;
        const cxAabb =
          filho.retangulo.x +
          filho.retangulo.largura / 2 -
          (paiRect.x + paiRect.largura / 2);
        const cyAabb =
          filho.retangulo.y +
          filho.retangulo.altura / 2 -
          (paiRect.y + paiRect.altura / 2);
        const cos = Math.cos(-angulo);
        const sen = Math.sin(-angulo);
        const cx = cxAabb * cos - cyAabb * sen;
        const cy = cxAabb * sen + cyAabb * cos;
        x = cx + tamanhoReal.largura / 2 - caixa.largura / 2;
        y = cy + tamanhoReal.altura / 2 - caixa.altura / 2;
      }
      return { no: filho, x, y, caixa };
    });
    return {
      largura: Math.max(0, tamanhoReal.largura),
      altura: Math.max(0, tamanhoReal.altura),
      filhos,
    };
  }

  // --- largura ---
  let largura: number;
  const larguraCssBruta = no.estilos.width?.trim();
  const larguraCss =
    larguraCssBruta &&
    !/^(auto|fit-content|max-content|min-content)$/.test(larguraCssBruta)
      ? px(larguraCssBruta, ctxLargura)
      : null;
  if (opcoes.larguraForcada !== undefined) largura = opcoes.larguraForcada;
  else if (larguraCss !== null)
    largura = borderBox ? larguraCss : larguraCss + padL + padR + borda.h;
  else if (no.tag === "img" && no.imagem?.largura)
    largura = Math.min(no.imagem.largura, larguraDisp);
  else if (
    opcoes.preencher &&
    !ehInline(no) &&
    !/^(fit-content|max-content|min-content)$/.test(larguraCssBruta ?? "")
  )
    largura = larguraDisp - margem.esquerda - margem.direita;
  else
    largura = Math.min(
      larguraIntrinseca(no, larguraDisp, viewport),
      Math.max(0, larguraDisp - margem.esquerda - margem.direita),
    );
  const maxLargura = px(no.estilos["max-width"], ctxLargura);
  const minLargura = px(no.estilos["min-width"], ctxLargura);
  if (maxLargura !== null && opcoes.larguraForcada === undefined)
    largura = Math.min(
      largura,
      borderBox ? maxLargura : maxLargura + padL + padR + borda.h,
    );
  if (minLargura !== null) largura = Math.max(largura, minLargura);
  largura = Math.max(0, largura);
  const interna = Math.max(0, largura - padL - padR - borda.h);
  const origemX = padL + borda.h / 2;
  const origemY = padT + borda.v / 2;

  // --- altura definida (antes dos filhos: justify distribui nela) ---
  const alturaCssBruta = no.estilos.height?.trim();
  let alturaCss =
    alturaCssBruta && alturaCssBruta !== "auto"
      ? px(alturaCssBruta, ctxAltura)
      : null;
  if (alturaCss !== null && !borderBox) alturaCss += padT + padB + borda.v;
  if (opcoes.alturaForcada !== undefined) alturaCss = opcoes.alturaForcada;

  // --- filhos / conteúdo ---
  const filhos = filhosDe(no);
  const posicionados: Caixa["filhos"] = [];
  let alturaConteudo = 0;

  const medirAbsolutos = (alturaPai: number) => {
    for (const filho of filhos.filter(ehAbsoluto)) {
      const m = margens(filho, interna);
      const esquerda = px(filho.estilos.left, { ...ctxLargura, base: largura });
      const direita = px(filho.estilos.right, { ...ctxLargura, base: largura });
      const topo = px(filho.estilos.top, { ...ctxAltura, base: alturaPai });
      const baixo = px(filho.estilos.bottom, { ...ctxAltura, base: alturaPai });
      const forcada =
        esquerda !== null && direita !== null && !filho.estilos.width
          ? Math.max(0, largura - esquerda - direita)
          : undefined;
      const caixa = medir(filho, largura, viewport, {
        preencher: false,
        ...(forcada !== undefined ? { larguraForcada: forcada } : {}),
      });
      const x =
        esquerda !== null
          ? esquerda + m.esquerda
          : direita !== null
            ? largura - direita - caixa.largura - m.direita
            : Math.max(0, (largura - caixa.largura) / 2);
      const y =
        topo !== null
          ? topo + m.topo
          : baixo !== null
            ? alturaPai - baixo - caixa.altura - m.baixo
            : Math.max(0, (alturaPai - caixa.altura) / 2);
      posicionados.push({ no: filho, x, y, caixa });
    }
  };

  if (ehTexto(no)) {
    const linhas = linhasTexto(no, no.texto ?? "", Math.max(8, interna));
    alturaConteudo = linhas * alturaLinha(no);
  } else if (no.tag === "svg") {
    const viewBox = viewBoxOf(no);
    const escala = viewBox[2] && viewBox[2] > 0 ? largura / viewBox[2] : 1;
    for (const filho of filhos) {
      const caixa = medir(filho, largura, viewport, { preencher: false });
      const x = filho.atributos?.x ? Number(filho.atributos.x) * escala : 0;
      const y = filho.atributos?.y ? Number(filho.atributos.y) * escala : 0;
      posicionados.push({ no: filho, x, y, caixa });
    }
    alturaConteudo =
      viewBox[3] && viewBox[2] ? (largura * viewBox[3]) / viewBox[2] : largura;
  } else if (filhos.length) {
    const display = no.estilos.display;
    const emFluxo = filhos.filter((f) => !ehAbsoluto(f));
    const gapPartes = dividirEspacos(no.estilos.gap ?? "");
    const gapLinha = px(no.estilos["row-gap"] ?? gapPartes[0], ctxLargura) ?? 0;
    const gapColuna =
      px(
        no.estilos["column-gap"] ?? gapPartes[1] ?? gapPartes[0],
        ctxLargura,
      ) ?? 0;

    if (display === "grid" || display === "inline-grid") {
      const colunas = colunasGrid(
        no,
        interna,
        viewport,
        emFluxo.filter((f) => !f.oculto).length,
      );
      const xColuna: number[] = [];
      let acumulado = origemX;
      for (const coluna of colunas) {
        xColuna.push(acumulado);
        acumulado += coluna + gapColuna;
      }
      let y = origemY;
      let indice = 0;
      const visiveis = emFluxo.filter((f) => !f.oculto);
      for (const filho of emFluxo.filter((f) => f.oculto)) {
        posicionados.push({
          no: filho,
          x: origemX,
          y: origemY,
          caixa: medir(filho, interna, viewport, { preencher: false }),
        });
      }
      while (indice < visiveis.length) {
        const linhaItens: {
          no: No;
          x: number;
          caixa: Caixa;
          margem: ReturnType<typeof margens>;
        }[] = [];
        let coluna = 0;
        while (indice < visiveis.length && coluna < colunas.length) {
          const filho = visiveis[indice];
          if (!filho) break;
          const span = Math.min(spanGrid(filho), colunas.length - coluna);
          const larguraItem =
            colunas.slice(coluna, coluna + span).reduce((s, c) => s + c, 0) +
            gapColuna * (span - 1);
          const m = margens(filho, interna);
          const justificar =
            filho.estilos["justify-self"] ?? no.estilos["place-items"];
          const caixa = medir(filho, larguraItem, viewport, {
            preencher: !(
              justificar === "center" ||
              justificar === "start" ||
              justificar === "end" ||
              justificar === "flex-start" ||
              justificar === "flex-end"
            ),
          });
          let x = (xColuna[coluna] ?? origemX) + m.esquerda;
          if (caixa.largura < larguraItem) {
            if (justificar === "center") x += (larguraItem - caixa.largura) / 2;
            else if (justificar === "end" || justificar === "flex-end")
              x += larguraItem - caixa.largura;
          }
          linhaItens.push({ no: filho, x, caixa, margem: m });
          coluna += span;
          indice++;
        }
        const alturaLinhaGrid = Math.max(
          0,
          ...linhaItens.map(
            (item) => item.caixa.altura + item.margem.topo + item.margem.baixo,
          ),
        );
        for (const item of linhaItens) {
          const alinhar = no.estilos["align-items"];
          if (
            (!alinhar || alinhar === "stretch" || alinhar === "normal") &&
            !item.no.estilos.height &&
            item.caixa.altura < alturaLinhaGrid
          )
            item.caixa.altura =
              alturaLinhaGrid - item.margem.topo - item.margem.baixo;
          let yItem = y + item.margem.topo;
          if (alinhar === "center")
            yItem += (alturaLinhaGrid - item.caixa.altura) / 2;
          else if (alinhar === "end" || alinhar === "flex-end")
            yItem += alturaLinhaGrid - item.caixa.altura;
          posicionados.push({
            no: item.no,
            x: item.x,
            y: yItem,
            caixa: item.caixa,
          });
        }
        y += alturaLinhaGrid + gapLinha;
      }
      alturaConteudo = Math.max(0, y - gapLinha - origemY);
    } else if (
      (display === "flex" || display === "inline-flex") &&
      no.estilos["flex-direction"] !== "column" &&
      no.estilos["flex-direction"] !== "column-reverse"
    ) {
      // Flex linha: base (basis/width/intrínseca), grow/shrink, wrap.
      interface Item {
        no: No;
        caixa: Caixa;
        margem: ReturnType<typeof margens>;
        base: number;
      }
      const itens: Item[] = [];
      for (const filho of emFluxo) {
        const m = margens(filho, interna);
        if (filho.oculto) {
          posicionados.push({
            no: filho,
            x: origemX,
            y: origemY,
            caixa: medir(filho, interna, viewport, { preencher: false }),
          });
          continue;
        }
        const basisBruto = filho.estilos["flex-basis"]?.trim();
        const basis =
          basisBruto && basisBruto !== "auto" && basisBruto !== "content"
            ? px(basisBruto, { ...ctxLargura, base: interna })
            : null;
        const base =
          basis ??
          px(filho.estilos.width, { ...ctxLargura, base: interna }) ??
          (no.tag === "tr"
            ? interna / Math.max(1, emFluxo.filter((f) => !f.oculto).length)
            : larguraIntrinseca(filho, interna, viewport));
        itens.push({
          no: filho,
          margem: m,
          base: Math.max(0, base),
          caixa: { largura: 0, altura: 0, filhos: [] },
        });
      }
      const linhasFlex: Item[][] = [];
      if (no.estilos["flex-wrap"] === "wrap") {
        let linhaAtual: Item[] = [];
        let ocupado = 0;
        for (const item of itens) {
          const larguraItem =
            item.base + item.margem.esquerda + item.margem.direita;
          if (
            linhaAtual.length &&
            ocupado + gapColuna + larguraItem > interna
          ) {
            linhasFlex.push(linhaAtual);
            linhaAtual = [];
            ocupado = 0;
          }
          ocupado += (linhaAtual.length ? gapColuna : 0) + larguraItem;
          linhaAtual.push(item);
        }
        if (linhaAtual.length) linhasFlex.push(linhaAtual);
      } else if (itens.length) linhasFlex.push(itens);

      let y = origemY;
      for (const linhaFlex of linhasFlex) {
        const ocupadoBase =
          linhaFlex.reduce(
            (s, item) =>
              s + item.base + item.margem.esquerda + item.margem.direita,
            0,
          ) +
          gapColuna * Math.max(0, linhaFlex.length - 1);
        const livre = interna - ocupadoBase;
        const totalGrow = linhaFlex.reduce(
          (s, item) => s + (Number(item.no.estilos["flex-grow"]) || 0),
          0,
        );
        const totalShrink = linhaFlex.reduce(
          (s, item) =>
            s + (Number(item.no.estilos["flex-shrink"] ?? 1) || 0) * item.base,
          0,
        );
        for (const item of linhaFlex) {
          let larguraItem = item.base;
          const grow = Number(item.no.estilos["flex-grow"]) || 0;
          const shrink = Number(item.no.estilos["flex-shrink"] ?? 1) || 0;
          if (livre > 0 && totalGrow > 0)
            larguraItem += (livre * grow) / totalGrow;
          else if (livre < 0 && totalShrink > 0 && shrink > 0)
            larguraItem = Math.max(
              0,
              larguraItem + (livre * shrink * item.base) / totalShrink,
            );
          item.caixa = medir(item.no, interna, viewport, {
            larguraForcada: larguraItem,
          });
        }
        const ocupadoFinal =
          linhaFlex.reduce(
            (s, item) =>
              s +
              item.caixa.largura +
              item.margem.esquerda +
              item.margem.direita,
            0,
          ) +
          gapColuna * Math.max(0, linhaFlex.length - 1);
        const sobra = Math.max(0, interna - ocupadoFinal);
        const justificar = no.estilos["justify-content"];
        let x = origemX;
        let extraGap = 0;
        if (justificar === "center") x += sobra / 2;
        else if (justificar === "flex-end" || justificar === "end") x += sobra;
        else if (justificar === "space-between" && linhaFlex.length > 1)
          extraGap = sobra / (linhaFlex.length - 1);
        else if (justificar === "space-around" && linhaFlex.length) {
          extraGap = sobra / linhaFlex.length;
          x += extraGap / 2;
        } else if (justificar === "space-evenly" && linhaFlex.length) {
          extraGap = sobra / (linhaFlex.length + 1);
          x += extraGap;
        }
        const alturaLinhaFlex = Math.max(
          alturaCss !== null && linhasFlex.length === 1
            ? alturaCss - padT - padB - borda.v
            : 0,
          ...linhaFlex.map(
            (item) => item.caixa.altura + item.margem.topo + item.margem.baixo,
          ),
        );
        for (const item of linhaFlex) {
          const alinhar =
            item.no.estilos["align-self"] ?? no.estilos["align-items"];
          if (
            (!alinhar || alinhar === "stretch" || alinhar === "normal") &&
            !item.no.estilos.height &&
            item.caixa.altura < alturaLinhaFlex
          )
            item.caixa.altura =
              alturaLinhaFlex - item.margem.topo - item.margem.baixo;
          let yItem = y + item.margem.topo;
          if (alinhar === "center")
            yItem += (alturaLinhaFlex - item.caixa.altura) / 2;
          else if (alinhar === "flex-end" || alinhar === "end")
            yItem += alturaLinhaFlex - item.caixa.altura;
          if (item.margem.autoTopo && alturaCss !== null)
            yItem = Math.max(yItem, alturaCss - padB - item.caixa.altura);
          posicionados.push({
            no: item.no,
            x: x + item.margem.esquerda,
            y: yItem,
            caixa: item.caixa,
          });
          x +=
            item.margem.esquerda +
            item.caixa.largura +
            item.margem.direita +
            gapColuna +
            extraGap;
        }
        y += alturaLinhaFlex + gapLinha;
      }
      alturaConteudo = Math.max(0, y - gapLinha - origemY);
    } else if (display === "flex" || display === "inline-flex") {
      // Flex coluna.
      const alinhar = no.estilos["align-items"];
      const estica = !alinhar || alinhar === "stretch" || alinhar === "normal";
      const itens: {
        no: No;
        caixa: Caixa;
        margem: ReturnType<typeof margens>;
      }[] = [];
      for (const filho of emFluxo) {
        const m = margens(filho, interna);
        if (filho.oculto) {
          posicionados.push({
            no: filho,
            x: origemX,
            y: origemY,
            caixa: medir(filho, interna, viewport, { preencher: false }),
          });
          continue;
        }
        const caixa = medir(filho, interna, viewport, {
          preencher: estica,
        });
        itens.push({ no: filho, caixa, margem: m });
      }
      const ocupado =
        itens.reduce(
          (s, item) =>
            s + item.caixa.altura + item.margem.topo + item.margem.baixo,
          0,
        ) +
        gapLinha * Math.max(0, itens.length - 1);
      const internaAltura =
        alturaCss !== null ? alturaCss - padT - padB - borda.v : ocupado;
      const sobra = Math.max(0, internaAltura - ocupado);
      const justificar = no.estilos["justify-content"];
      let y = origemY;
      let extraGap = 0;
      if (justificar === "center") y += sobra / 2;
      else if (justificar === "flex-end" || justificar === "end") y += sobra;
      else if (justificar === "space-between" && itens.length > 1)
        extraGap = sobra / (itens.length - 1);
      else if (justificar === "space-around" && itens.length) {
        extraGap = sobra / itens.length;
        y += extraGap / 2;
      } else if (justificar === "space-evenly" && itens.length) {
        extraGap = sobra / (itens.length + 1);
        y += extraGap;
      }
      for (const item of itens) {
        let x = origemX + item.margem.esquerda;
        if (item.caixa.largura < interna) {
          if (
            alinhar === "center" ||
            (item.margem.autoEsquerda && item.margem.autoDireita)
          )
            x = origemX + (interna - item.caixa.largura) / 2;
          else if (alinhar === "flex-end" || alinhar === "end")
            x = origemX + interna - item.caixa.largura - item.margem.direita;
        }
        posicionados.push({
          no: item.no,
          x,
          y: y + item.margem.topo,
          caixa: item.caixa,
        });
        y +=
          item.margem.topo +
          item.caixa.altura +
          item.margem.baixo +
          gapLinha +
          extraGap;
      }
      alturaConteudo = ocupado;
    } else {
      // Block + inline flow.
      let y = origemY;
      let margemAnterior = 0;
      let i = 0;
      while (i < emFluxo.length) {
        const filho = emFluxo[i];
        if (!filho) break;
        if (filho.oculto) {
          posicionados.push({
            no: filho,
            x: origemX,
            y,
            caixa: medir(filho, interna, viewport, { preencher: false }),
          });
          i++;
          continue;
        }
        if (ehInline(filho) && filho.tag !== "img") {
          // Linha inline: itens lado a lado quebrando na largura.
          let x = origemX;
          let alturaLinhaInline = 0;
          while (i < emFluxo.length) {
            const item = emFluxo[i];
            if (!item || item.oculto || !ehInline(item) || item.tag === "img")
              break;
            const m = margens(item, interna);
            const caixa = medir(item, interna, viewport, {
              preencher: false,
            });
            const larguraItem = caixa.largura + m.esquerda + m.direita;
            if (x > origemX && x + larguraItem > origemX + interna) {
              y += alturaLinhaInline;
              x = origemX;
              alturaLinhaInline = 0;
            }
            posicionados.push({
              no: item,
              x: x + m.esquerda,
              y: y + Math.max(margemAnterior, m.topo),
              caixa,
            });
            x += larguraItem + 4;
            alturaLinhaInline = Math.max(
              alturaLinhaInline,
              caixa.altura + m.topo + m.baixo,
            );
            i++;
          }
          y += alturaLinhaInline;
          margemAnterior = 0;
          continue;
        }
        const m = margens(filho, interna);
        const caixa = medir(filho, interna, viewport, { preencher: true });
        let x = origemX + m.esquerda;
        if (caixa.largura < interna && m.autoEsquerda && m.autoDireita)
          x = origemX + (interna - caixa.largura) / 2;
        else if (caixa.largura < interna && m.autoEsquerda)
          x = origemX + interna - caixa.largura;
        const yItem = y + Math.max(margemAnterior, m.topo);
        posicionados.push({ no: filho, x, y: yItem, caixa });
        y = yItem + caixa.altura;
        margemAnterior = m.baixo;
        i++;
      }
      alturaConteudo = Math.max(0, y + margemAnterior - origemY);
    }
  } else if (no.texto) {
    alturaConteudo =
      linhasTexto(no, no.texto, Math.max(8, interna)) * alturaLinha(no);
  }

  // --- altura final ---
  let altura: number;
  const proporcaoBruta = no.estilos["aspect-ratio"]?.trim();
  const proporcao =
    proporcaoBruta?.match(/^([\d.]+)\s*\/\s*([\d.]+)$/) ??
    (proporcaoBruta && /^[\d.]+$/.test(proporcaoBruta)
      ? [proporcaoBruta, proporcaoBruta, "1"]
      : null);
  if (alturaCss !== null) altura = alturaCss;
  else if (proporcao?.[1] && proporcao[2])
    altura = (largura * Number(proporcao[2])) / Number(proporcao[1]);
  else if (no.tag === "img" && no.imagem?.largura && no.imagem.altura)
    altura = (largura * no.imagem.altura) / no.imagem.largura;
  else if (no.tag === "canvas" && no.atributos?.width && no.atributos.height)
    altura =
      (largura * Number(no.atributos.height)) / Number(no.atributos.width);
  else if (no.tag === "input" || no.tag === "select")
    altura = alturaLinha(no) + padT + padB + borda.v;
  else if (no.tag === "textarea")
    altura =
      alturaLinha(no) * (Number(no.atributos?.rows) || 3) +
      padT +
      padB +
      borda.v;
  else if (no.tag === "hr") altura = Math.max(1, borda.v);
  else altura = alturaConteudo + padT + padB + borda.v;
  const minAltura = px(no.estilos["min-height"], ctxAltura);
  const maxAltura = px(no.estilos["max-height"], ctxAltura);
  if (minAltura !== null) altura = Math.max(altura, minAltura);
  if (maxAltura !== null) altura = Math.min(altura, maxAltura);
  altura = Math.max(0, altura);

  medirAbsolutos(altura);
  // Ordem do documento preservada (absoluto não vai pro fim da
  // pilha de camadas).
  const ordem = new Map(filhos.map((filho, indice) => [filho, indice]));
  posicionados.sort((a, b) => (ordem.get(a.no) ?? 0) - (ordem.get(b.no) ?? 0));
  return { largura, altura, filhos: posicionados };
}

// Blob de geometria: comandos (0 fecha, 1 move, 2 linha, 4 cúbica)
// + pontos f32 LE — o contorno que a camada desenhada carrega.
function blobRetangulo(w: number, h: number, raio: number): Uint8Array {
  const r = Math.max(0, Math.min(raio, w / 2, h / 2));
  const k = r * 0.5522847498;
  const comandos: [number, [number, number][]][] =
    r === 0
      ? [
          [1, [[0, 0]]],
          [2, [[w, 0]]],
          [2, [[w, h]]],
          [2, [[0, h]]],
          [0, []],
        ]
      : [
          [1, [[r, 0]]],
          [2, [[w - r, 0]]],
          [
            4,
            [
              [w - r + k, 0],
              [w, r - k],
              [w, r],
            ],
          ],
          [2, [[w, h - r]]],
          [
            4,
            [
              [w, h - r + k],
              [w - r + k, h],
              [w - r, h],
            ],
          ],
          [2, [[r, h]]],
          [
            4,
            [
              [r - k, h],
              [0, h - r + k],
              [0, h - r],
            ],
          ],
          [2, [[0, r]]],
          [
            4,
            [
              [0, r - k],
              [r - k, 0],
              [r, 0],
            ],
          ],
          [0, []],
        ];
  const partes: number[] = [];
  const buf = new DataView(new ArrayBuffer(4));
  for (const [cmd, pontos] of comandos) {
    partes.push(cmd);
    for (const [x, y] of pontos) {
      for (const v of [x, y]) {
        buf.setFloat32(0, finito(v), true);
        partes.push(
          buf.getUint8(0),
          buf.getUint8(1),
          buf.getUint8(2),
          buf.getUint8(3),
        );
      }
    }
  }
  return new Uint8Array(partes);
}

interface Contexto {
  nodes: Obj[];
  blobs: Uint8Array[];
  blobIndice: Map<string, number>;
  proximoLocal: number;
  simbolos: Map<
    string,
    {
      guid: Obj;
      tamanho: Tamanho;
      nome: string;
      textos: { guid: Obj; caminho: string; caracteres: string }[];
      imagens: { guid: Obj; caminho: string; src: string }[];
      nos: { guid: Obj; caminho: string; oculto: boolean }[];
    }
  >;
  coletandoTextos?: { guid: Obj; caminho: string; caracteres: string }[];
  coletandoNos?: { guid: Obj; caminho: string; oculto: boolean }[];
  caminhoAtual?: string | undefined;
  coletandoImagens?: { guid: Obj; caminho: string; src: string }[];
  filaCaminhosTexto?: string[];
  filaCaminhosImagem?: string[];
  viewport: { largura: number; altura: number };
  imagens: Map<string, Uint8Array>;
  escalaSvgAtual?: number;
  // Variáveis do theme pré-alocadas (nome --x -> guid do nó
  // VARIABLE) pra paint nascer ligado via colorVar; valores do
  // modo padrão pra resolver var(--x) e casar cor literal.
  variaveis: Map<string, RefVariavel>;
  // Valores por modo e tokens com o par claro/escuro: a captura de
  // uma tela clara traz rgb do modo claro, e casar só por valor é
  // ambíguo (#fafafa é --page no claro e --text no escuro; #18181b
  // é --text no claro e --surface no escuro). O casamento usa tema
  // da tela/modelo + papel do paint (texto/fundo/borda) + par de
  // modos — nunca texto ligado em token de fundo. temaAtual é o
  // tema da tela/símbolo sendo emitido.
  valoresTema: Record<"claro" | "escuro", Map<string, string>>;
  tokensTema: {
    nome: string;
    ref: RefVariavel;
    claro: string | null;
    escuro: string | null;
  }[];
  temaAtual: "claro" | "escuro";
}

function blob(ctx: Contexto, bytes: Uint8Array): number {
  const chave = [...bytes].join(",");
  const existente = ctx.blobIndice.get(chave);
  if (existente !== undefined) return existente;
  const indice = ctx.blobs.length;
  ctx.blobs.push(bytes);
  ctx.blobIndice.set(chave, indice);
  return indice;
}

// Referência a um nó VARIABLE local: só o guid. key/assetRef são
// endereço de asset publicado de biblioteca; variável local com
// key some do painel de variáveis do arquivo (Figma real,
// 2026-12-26).
interface RefVariavel {
  guid: Obj;
}

function vinculoVariavel(ref: RefVariavel): Obj {
  return {
    value: { alias: { guid: ref.guid } },
    dataType: "ALIAS",
    resolvedDataType: "COLOR",
  };
}

function paintSolido(c: Obj, refVariavel?: RefVariavel | null): Obj {
  const alfa = typeof c.a === "number" ? c.a : 1;
  return {
    type: "SOLID",
    color: { ...c, a: 1 },
    opacity: alfa,
    visible: true,
    blendMode: "NORMAL",
    ...(refVariavel ? { colorVar: vinculoVariavel(refVariavel) } : {}),
  };
}

function chaveCor(c: Obj): string {
  const canal = (v: unknown) =>
    Math.round(Math.max(0, Math.min(1, Number(v ?? 0))) * 255);
  return `${canal(c.r)},${canal(c.g)},${canal(c.b)},${canal(c.a ?? 1)}`;
}

// Papel do paint e papel do token pelo nome. Valor igual em
// tokens diferentes é ambíguo: #18181b é --text no claro e
// --surface no escuro. Sem origem var(--x) na captura (computed
// style entrega rgb), quem desambigua é papel + par claro/escuro:
// paint de texto nunca liga em token de fundo/borda, fundo nunca
// em token de texto/borda. Token neutro (marca, estado) serve a
// qualquer papel. Nome fora do vocabulário conhecido é neutro —
// na dúvida, literal é mais honesto que vínculo invertido.
type PapelPaint = "texto" | "fundo" | "borda" | "svg";
type PapelToken = "texto" | "fundo" | "borda" | "neutro";

function papelDoToken(nome: string): PapelToken {
  const n = nome.replace(/^--/, "").toLowerCase();
  if (/(^|-)(text|foreground|ink|muted|subtle|caption|placeholder|heading|body-text)(-|$)/.test(n))
    return "texto";
  if (/(^|-)(line|border|divider|outline|separator|stroke)(-|$)/.test(n))
    return "borda";
  if (/(^|-)(page|surface|background|bg|card|panel|overlay|canvas|base|sheet|popover)(-|$)/.test(n))
    return "fundo";
  return "neutro";
}

const PAPEL_COMPATIVEL: Record<PapelPaint, PapelToken[]> = {
  texto: ["texto", "neutro"],
  fundo: ["fundo", "neutro"],
  // Borda/stroke de ícone costuma ser cor de texto; fundo não.
  borda: ["borda", "texto", "neutro"],
  svg: ["texto", "fundo", "neutro"],
};

// Qual variável liga este paint: var(--x) explícito (origem na
// fonte) manda. Cor literal: só liga token cujo valor NO TEMA DA
// TELA/MODELO é exatamente a cor do paint — ligar pelo valor do
// outro modo recolore o paint no modo da tela (painel escuro do
// playground em tela clara: texto #fafafa casava --text do escuro
// e virava #18181b invisível no claro). Cor que só existe no
// outro modo, ou sem candidato compatível com o papel, fica
// literal: literal honesto, nunca vínculo que muda a cor. Só
// liga se o par claro/escuro for único; ambiguidade real fica
// literal, nunca chute.
function variavelDoPaint(
  ctx: Contexto,
  valorBruto: string | undefined,
  corResolvida: Obj | null,
  papel: PapelPaint = "fundo",
  constante = false,
): RefVariavel | null {
  const explicita = valorBruto?.trim().match(/^var\(\s*(--[\w-]+)\s*(?:,[\s\S]*)?\)$/);
  if (explicita?.[1]) return ctx.variaveis.get(explicita[1]) ?? null;
  // Cor constante entre temas (evidência do par claro/escuro):
  // literal nos dois modos, nunca token.
  if (constante) return null;
  if (!corResolvida) return null;
  const chave = chaveCor(corResolvida);
  let candidatos = ctx.tokensTema.filter(
    (t) =>
      t[ctx.temaAtual] === chave &&
      PAPEL_COMPATIVEL[papel].includes(papelDoToken(t.nome)),
  );
  // color-mix(in srgb, var(--page) 78%, transparent) computes to
  // the page RGB at alpha .78: bind the token, alpha rides on the
  // paint opacity. Literal translucent fill on the header symbol
  // judged logo text invisible in the opposite mode.
  if (!candidatos.length && Number(corResolvida.a ?? 1) < 1) {
    const rgb = chave.split(",").slice(0, 3).join(",");
    candidatos = ctx.tokensTema.filter(
      (t) =>
        (t[ctx.temaAtual] ?? "").split(",").slice(0, 3).join(",") === rgb &&
        PAPEL_COMPATIVEL[papel].includes(papelDoToken(t.nome)),
    );
  }
  if (!candidatos.length) return null;
  const pares = new Set(candidatos.map((t) => `${t.claro}|${t.escuro}`));
  return pares.size === 1 ? (candidatos[0]?.ref ?? null) : null;
}

// Tema do modelo de componente quando o bundle não traz
// temaModelo (bundle antigo): qual modo explica mais cores
// literais da subárvore. Empate/sem evidência = tema padrão.
function inferirTemaModelo(
  ctx: Contexto,
  modelo: No,
  padrao: "claro" | "escuro",
): "claro" | "escuro" {
  const pontos = { claro: 0, escuro: 0 };
  const visitar = (no: No) => {
    for (const prop of ["color", "background-color", "border-color", "fill", "stroke"]) {
      const bruto = no.estilos[prop];
      if (!bruto || bruto.includes("var(")) continue;
      const cor = corCompleta(bruto);
      if (!cor) continue;
      const chave = chaveCor(cor);
      for (const modo of ["claro", "escuro"] as const)
        if (ctx.tokensTema.some((t) => t[modo] === chave)) pontos[modo]++;
    }
    for (const filho of no.filhos) visitar(filho);
  };
  visitar(modelo);
  if (pontos.claro === pontos.escuro) return padrao;
  return pontos.claro > pontos.escuro ? "claro" : "escuro";
}

// Cor de um estilo já resolvendo var(--x) pelo valor do modo
// padrão (a captura via navegador entrega rgb literal; via fetch
// pode entregar var()).
function corDeEstilo(ctx: Contexto, valorBruto: string | undefined): Obj | null {
  if (!valorBruto) return null;
  const explicita = valorBruto.trim().match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/);
  if (explicita?.[1]) {
    const valor = ctx.valoresTema[ctx.temaAtual].get(explicita[1]) ?? explicita[2];
    return valor ? corCompleta(valor) : null;
  }
  return corCompleta(valorBruto);
}

function camposComuns(
  ctx: Contexto,
  pai: Obj,
  indice: number,
  tipo: string,
  nome: string,
  tamanho: Tamanho,
  x: number,
  y: number,
  visivel: boolean,
): Obj {
  const local = ctx.proximoLocal++;
  return {
    guid: guid(1, local),
    phase: "CREATED",
    parentIndex: { guid: pai, position: posicao(indice) },
    type: tipo,
    name: nome,
    visible: visivel,
    locked: false,
    opacity: 1,
    blendMode: "NORMAL",
    size: { x: finito(tamanho.largura, 1), y: finito(tamanho.altura, 1) },
    transform: matriz(x, y),
    strokeWeight: 0,
    strokeAlign: "INSIDE",
    strokeJoin: "MITER",
    horizontalConstraint: "MIN",
    verticalConstraint: "MIN",
  };
}

function escalaSvg(ctx: Contexto, no: No, tamanho: Tamanho): number {
  if (no.tag !== "svg") return ctx.escalaSvgAtual ?? 1;
  const viewBox = viewBoxOf(no);
  const larguraViewBox = viewBox[2];
  if (larguraViewBox && larguraViewBox > 0)
    return tamanho.largura / larguraViewBox;
  return 1;
}

// Paint IMAGE com os bytes em images/<sha1> no contêiner, como no
// .fig real (hash de 20 bytes + nome + dimensões originais).
function paintDeImagem(ctx: Contexto, no: No): Obj | null {
  if (!no.imagem) return null;
  const bytes = Uint8Array.from(atob(no.imagem.dados), (c) => c.charCodeAt(0));
  const hash = createHash("sha1").update(bytes).digest();
  const chave = `images/${hash.toString("hex")}`;
  if (!ctx.imagens.has(chave)) ctx.imagens.set(chave, bytes);
  const nome =
    no.imagem.src
      .split("/")
      .at(-1)
      ?.replace(/\.[^.]+$/, "") || "imagem";
  return {
    type: "IMAGE",
    opacity: 1,
    visible: true,
    blendMode: "NORMAL",
    transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
    image: { hash: [...hash], name: nome },
    imageScaleMode:
      no.estilos["object-fit"] === "contain"
        ? "FIT"
        : no.estilos["object-fit"] === "fill"
          ? "STRETCH"
          : "FILL",
    ...(no.imagem.largura
      ? { originalImageWidth: Math.round(no.imagem.largura) }
      : {}),
    ...(no.imagem.altura
      ? { originalImageHeight: Math.round(no.imagem.altura) }
      : {}),
    ...(no.atributos?.alt ? { altText: no.atributos.alt } : {}),
  };
}

// Caminho estrutural de cada texto/imagem na árvore, na ordem em
// que emitirNo emite (texto misto primeiro). É a chave que alinha
// símbolo e instância mesmo quando uma repetição falta (card com
// 1 badge vs 2): alinhar por ordem deslocava todos os textos.
function caminhosDe(
  no: No,
  caminho: string,
  textos: Map<string, string>,
  imagens: Map<string, No>,
  ocultos?: Map<string, boolean>,
): void {
  ocultos?.set(caminho, !!no.oculto);
  const runs = collectTextRuns(no);
  if (runs) {
    // TEXT mesclado consome uma entrada só da fila, igual à emissão.
    textos.set(caminho, joinTextRuns(runs).characters);
    if (no.tag === "img" && no.imagem) imagens.set(caminho, no);
    return;
  }
  if (ehTexto(no)) textos.set(caminho, no.texto ?? "");
  else if (no.texto && no.tag !== "img")
    textos.set(`${caminho}/#texto`, no.texto);
  if (no.tag === "img" && no.imagem) imagens.set(caminho, no);
  no.filhos.forEach((filho, i) => {
    caminhosDe(
      filho,
      `${caminho}/${filho.tag}.${filho.classes[0] ?? ""}[${i}]`,
      textos,
      imagens,
      ocultos,
    );
  });
}

// Filho de Auto Layout: absoluto sai do fluxo, grow vira
// stackChildPrimaryGrow e stretch vira align-self — sem isso o
// Figma relayouta diferente do CSS na importação.
function aplicarFilhoFlex(
  campos: Obj,
  no: No,
  paiFlex: "linha" | "coluna" | undefined,
): void {
  if (!paiFlex) return;
  if (ehAbsoluto(no)) {
    campos.stackPositioning = "ABSOLUTE";
    return;
  }
  const grow = Number(no.estilos["flex-grow"]) || 0;
  if (paiFlex === "linha" && grow > 0) campos.stackChildPrimaryGrow = grow;
  if (paiFlex === "coluna" && grow > 0) campos.stackChildPrimaryGrow = grow;
}

function emitirNo(
  ctx: Contexto,
  no: No,
  pai: Obj,
  indice: number,
  x: number,
  y: number,
  caixa: Caixa,
  expandir: boolean,
  paiFlex?: "linha" | "coluna",
): Tamanho {
  const simbolo = no.componente ? ctx.simbolos.get(no.componente) : undefined;
  // Instância só quando o tamanho capturado bate com o símbolo:
  // modelo capturado no wide instanciado no mobile renderizava
  // layout de computador espremido em largura de celular (flagra
  // do Bruno). Tamanho diferente = expandir com a geometria
  // capturada daquela tela, fiel ao dispositivo.
  const instanciaFiel =
    simbolo &&
    Math.abs(caixa.largura - simbolo.tamanho.largura) <= 8 &&
    Math.abs(caixa.altura - simbolo.tamanho.altura) <= 8;
  if (simbolo && instanciaFiel && !expandir) {
    const tamanho = { largura: caixa.largura, altura: caixa.altura };
    const campos = camposComuns(
      ctx,
      pai,
      indice,
      "INSTANCE",
      simbolo.nome,
      tamanho,
      x,
      y,
      !no.oculto,
    );
    // Overrides alinhados por caminho estrutural: texto e imagem
    // da instância onde diferem do símbolo.
    const textosInstancia = new Map<string, string>();
    const imagensInstancia = new Map<string, No>();
    const ocultosInstancia = new Map<string, boolean>();
    caminhosDe(
      no,
      `${no.tag}.${no.classes[0] ?? ""}`,
      textosInstancia,
      imagensInstancia,
      ocultosInstancia,
    );
    const porGuid = new Map<string, Obj>();
    const overrideDe = (guid: Obj): Obj => {
      const chave = JSON.stringify(guid);
      let existente = porGuid.get(chave);
      if (!existente) {
        existente = { guid, phase: "CREATED" };
        porGuid.set(chave, existente);
      }
      return existente;
    };
    for (const textoSimbolo of simbolo.textos) {
      const novo = textosInstancia.get(textoSimbolo.caminho);
      if (novo !== undefined && novo !== textoSimbolo.caracteres) {
        overrideDe(textoSimbolo.guid).textData = {
          characters: novo.replaceAll("\0", ""),
          lines: novo.split("\n").map(() => ({
            lineType: "PLAIN",
            styleId: 0,
            indentationLevel: 0,
            sourceDirectionality: "AUTO",
            listStartOffset: 0,
            isFirstLineOfList: false,
          })),
        };
      }
    }
    for (const imagemSimbolo of simbolo.imagens) {
      const noImagem = imagensInstancia.get(imagemSimbolo.caminho);
      if (noImagem?.imagem && noImagem.imagem.src !== imagemSimbolo.src) {
        const paint = paintDeImagem(ctx, noImagem);
        if (paint) overrideDe(imagemSimbolo.guid).fillPaints = [paint];
      }
    }
    // Visibilidade por instância: símbolo guarda o estado do
    // modelo (menu fechado, painel inativo oculto); instância em
    // outro estado/breakpoint liga/desliga via override visible.
    // Sem isso desocultar o símbolo abria menu/painel em toda tela.
    for (const noSimbolo of simbolo.nos) {
      const ocultoInstancia = ocultosInstancia.get(noSimbolo.caminho);
      if (ocultoInstancia !== undefined && ocultoInstancia !== noSimbolo.oculto)
        overrideDe(noSimbolo.guid).visible = !ocultoInstancia;
    }
    campos.symbolData = {
      symbolID: simbolo.guid,
      symbolOverrides: [...porGuid.values()],
      uniformScaleFactor: 1,
    };
    campos.frameMaskDisabled = true;
    aplicarFilhoFlex(campos, no, paiFlex);
    if (ctx.coletandoNos && ctx.caminhoAtual)
      ctx.coletandoNos.push({
        guid: campos.guid as Obj,
        caminho: ctx.caminhoAtual,
        oculto: !!no.oculto,
      });
    ctx.nodes.push(campos);
    return tamanho;
  }

  const tamanho = { largura: caixa.largura, altura: caixa.altura };
  const textRuns = collectTextRuns(no);
  const texto = ehTexto(no) || textRuns !== null;
  // Folga de métrica: a caixa capturada é a largura exata do
  // texto no navegador; no Figma a mesma fonte mede um pouco
  // mais larga e o texto de uma linha (botão, pílula, tag)
  // quebrava e cortava. Texto curto de uma linha ganha folga
  // de largura; título/parágrafo quebra dentro da caixa do pai
  // com auto-resize de altura, sem folga horizontal.
  const fontPx = px(no.estilos["font-size"]) ?? 16;
  const estimatedTextWidth = (no.texto?.trim().length ?? 0) * fontPx * 0.54;
  const tightBox =
    tamanho.largura > 0 && tamanho.largura < estimatedTextWidth * 1.18;
  const lineHeightPx = px(no.estilos["line-height"]) ?? fontPx * 1.4;
  const singleLineText =
    texto &&
    !textRuns &&
    (no.estilos["white-space"] === "nowrap" ||
      // One captured line only: WIDTH_AND_HEIGHT on a two-line
      // paragraph makes Figma expand it to a single line wider
      // than the frame (mobile figcaption/p.leitura cut at the
      // right edge). A label/button with vertical padding keeps
      // auto-width when the estimated glyphs fit the box width
      // on one line; a paragraph's estimate far exceeds it.
      // The padded-label allowance requires the element's own
      // box paint (button/pill/tag): a two-line heading without
      // paint ("Frentes em paralelo, desde 2020." at 420px,
      // height exactly 2 line-heights, estimate within 1.3x of
      // the box) is wrapped text, not a label — auto-width
      // unwrapped it past the frame's right edge in real Figma.
      tamanho.altura <= lineHeightPx * 1.6 ||
      (tamanho.altura <= lineHeightPx * 2.4 &&
        estimatedTextWidth <= tamanho.largura * 1.3 &&
        hasOwnBoxPaint(no)));
  // Sem alargar a caixa: alargar vazava badge/td no comparador e
  // no frame. Quem absorve a métrica é o auto-resize abaixo —
  // WIDTH_AND_HEIGHT deixa o Figma dimensionar pelo glifo real.
  const glyphWidth = no.texto?.trim()
    ? larguraTexto(no, no.texto.trim())
    : estimatedTextWidth;
  const autoWidthText =
    singleLineText &&
    (tightBox ||
      // Letter-spaced uppercase mono labels sit exactly at the
      // box edge in the browser; Figma metrics wrap them.
      glyphWidth > tamanho.largura * 0.92 ||
      no.estilos["white-space"] === "nowrap" ||
      // Short letter-spaced mono label (01/02/03 do contato):
      // HEIGHT box at the captured width clipped the glyph in
      // real Figma even with slack in the estimate — Figma adds
      // tracking after the last glyph. Auto-width sizes by glyph.
      ((px(no.estilos["letter-spacing"], { fonte: fontPx }) ?? 0) > 0 &&
        (no.texto?.trim().length ?? 0) <= 12 &&
        glyphWidth <= tamanho.largura * 1.3) ||
      hasOwnBoxPaint(no));
  // SVG shape with real geometry is a VECTOR: as a FRAME the
  // stroke paint became the frame border and the glyph vanished
  // (empty squares in real Figma, logo/theme/arrows).
  const svgGeometry = SVG_SHAPE_TAGS.has(no.tag) ? geometriaSvg(no) : null;
  const campos = camposComuns(
    ctx,
    pai,
    indice,
    texto ? "TEXT" : svgGeometry ? "VECTOR" : "FRAME",
    nomeDoNo(no),
    tamanho,
    x,
    y,
    !no.oculto,
  );
  if (ctx.coletandoNos && ctx.caminhoAtual)
    ctx.coletandoNos.push({
      guid: campos.guid as Obj,
      caminho: ctx.caminhoAtual,
      oculto: !!no.oculto,
    });
  const opacidade = Number(no.estilos.opacity);
  if (Number.isFinite(opacidade)) campos.opacity = opacidade;
  // Transform CSS (rotate/scale/translate) vira matriz em volta do
  // centro da caixa — terminal inclinado do hero não sai reto.
  const transformCss = no.estilos.transform;
  const matrixCss = transformCss?.match(/matrix(3d)?\(([^)]+)\)/);
  if (transformCss && transformCss !== "none" && matrixCss) {
    // Computed transform: project the 2x2 part as an affine around
    // the box center. matrix3d is column-major; rotateX(66deg)
    // rings become the thin ellipse the site shows instead of a
    // full dark circle over the terminal card.
    const values = (matrixCss[2] ?? "").split(",").map(Number);
    const is3d = matrixCss[1] === "3d";
    const m00 = values[0] ?? 1;
    const m10 = values[1] ?? 0;
    const m01 = is3d ? (values[4] ?? 0) : (values[2] ?? 0);
    const m11 = is3d ? (values[5] ?? 1) : (values[3] ?? 1);
    // Captured rect already includes the translation (carousel
    // arrows translate(-50%,-50%)); adding it again displaced
    // them by exactly the translate amount.
    const tx = no.retangulo ? 0 : is3d ? (values[12] ?? 0) : (values[4] ?? 0);
    const ty = no.retangulo ? 0 : is3d ? (values[13] ?? 0) : (values[5] ?? 0);
    const cx = tamanho.largura / 2;
    const cy = tamanho.altura / 2;
    const offsetX = no.retangulo
      ? (no.retangulo.largura - tamanho.largura) / 2
      : 0;
    const offsetY = no.retangulo
      ? (no.retangulo.altura - tamanho.altura) / 2
      : 0;
    campos.transform = {
      m00,
      m01,
      m02: finito(x + offsetX + tx + cx - (m00 * cx + m01 * cy)),
      m10,
      m11,
      m12: finito(y + offsetY + ty + cy - (m10 * cx + m11 * cy)),
    };
  } else if (transformCss && transformCss !== "none") {
    const rotacao = transformCss.match(/rotate\((-?[\d.]+)deg\)/);
    const escalaCss = transformCss.match(/scale\(([\d.]+)(?:,\s*([\d.]+))?\)/);
    const translacao = transformCss.match(
      /translate(?:3d)?\((-?[\d.]+)(px|%)?(?:,\s*(-?[\d.]+)(px|%)?)?/,
    );
    const translateY = transformCss.match(/translateY\((-?[\d.]+)(px|%)?\)/);
    const translateX = transformCss.match(/translateX\((-?[\d.]+)(px|%)?\)/);
    const angulo = rotationOf(no);
    const sx = escalaCss ? Number(escalaCss[1]) : 1;
    const sy = escalaCss ? Number(escalaCss[2] ?? escalaCss[1]) : 1;
    const tx = translacao
      ? translacao[2] === "%"
        ? (Number(translacao[1]) / 100) * tamanho.largura
        : Number(translacao[1])
      : translateX
        ? translateX[2] === "%"
          ? (Number(translateX[1]) / 100) * tamanho.largura
          : Number(translateX[1])
        : 0;
    const ty = translacao
      ? translacao[4] === "%"
        ? (Number(translacao[3] ?? 0) / 100) * tamanho.altura
        : Number(translacao[3] ?? 0)
      : translateY
        ? translateY[2] === "%"
          ? (Number(translateY[1]) / 100) * tamanho.altura
          : Number(translateY[1])
        : 0;
    const cos = Math.cos(angulo);
    const sen = Math.sin(angulo);
    const m00 = cos * sx;
    const m01 = -sen * sy;
    const m10 = sen * sx;
    const m11 = cos * sy;
    const cx = tamanho.largura / 2;
    const cy = tamanho.altura / 2;
    // x/y são o canto do AABB capturado; centro do AABB é o
    // centro da caixa sem rotação.
    const offsetX = no.retangulo
      ? (no.retangulo.largura - tamanho.largura) / 2
      : 0;
    const offsetY = no.retangulo
      ? (no.retangulo.altura - tamanho.altura) / 2
      : 0;
    campos.transform = {
      m00,
      m01,
      m02: finito(x + offsetX + tx + cx - (m00 * cx + m01 * cy)),
      m10,
      m11,
      m12: finito(y + offsetY + ty + cy - (m10 * cx + m11 * cy)),
    };
  }

  // Paints ligados às variáveis do theme (colorVar): var(--x)
  // explícito ou cor literal inequívoca NO MODO DA TELA. Texto,
  // fundo, fill de svg e borda/stroke seguem a mesma regra;
  // currentcolor herda o vínculo do color.
  //
  // Flagra do Bruno no Figma real (2026-12-26): fundo preto fixo
  // cobrindo o frame claro. Causa: a captura entrega o computed
  // style inteiro, e fill/stroke existem em TODO elemento HTML
  // (fill: rgb(0,0,0) e stroke-width: 1px são o padrão) — o fill
  // padrão sobrescrevia o background-color de body/section/div e
  // o stroke-width padrão inventava borda onde border-width era
  // 0. fill/stroke só valem em elemento SVG; fundo transparente
  // (alfa 0) não vira paint preto; borda só com estilo e largura
  // reais.
  // Só FORMA svg pinta: o <svg> raiz e <g> são contêineres, e o
  // fill padrão preto neles virava retângulo cobrindo o gráfico.
  const ehSvg = SVG_SHAPE_TAGS.has(no.tag);
  const visivel = (c: Obj | null): Obj | null =>
    c && typeof c.a === "number" && c.a <= 0 ? null : c;
  const corAtual = corDeEstilo(ctx, no.estilos.color);
  const varAtual = variavelDoPaint(
    ctx,
    no.estilos.color,
    corAtual,
    "texto",
    no.coresConstantes?.includes("color"),
  );
  const ehCurrent = (v: string | undefined) =>
    v?.trim().toLowerCase() === "currentcolor";
  const fillBruto = no.estilos["background-color"];
  const fill = visivel(
    ehCurrent(fillBruto) ? corAtual : corDeEstilo(ctx, fillBruto),
  );
  const varFill = ehCurrent(fillBruto)
    ? varAtual
    : variavelDoPaint(
        ctx,
        fillBruto,
        fill,
        "fundo",
        no.coresConstantes?.includes("background-color"),
      );
  const fillSvg = !ehSvg
    ? null
    : visivel(
        no.estilos.fill?.trim().toLowerCase() === "none"
          ? null
          : ehCurrent(no.estilos.fill)
            ? corAtual
            : corDeEstilo(ctx, no.estilos.fill),
      );
  const varFillSvg = ehCurrent(no.estilos.fill)
    ? varAtual
    : variavelDoPaint(
        ctx,
        no.estilos.fill,
        fillSvg,
        "svg",
        no.coresConstantes?.includes("fill"),
      );
  const gradiente = no.estilos["background-image"]
    ? paintGradiente(ctx, no.estilos["background-image"])
    : null;
  const paintImagem = no.imagem ? paintDeImagem(ctx, no) : null;
  if (paintImagem && ctx.coletandoImagens)
    ctx.coletandoImagens.push({
      guid: campos.guid as Obj,
      caminho: ctx.filaCaminhosImagem?.shift() ?? "",
      src: no.imagem?.src ?? "",
    });
  // Bitmap capturado (img, gráfico/grafo reconhecido) pinta a
  // caixa mesmo quando o nó carrega texto extraído do papel —
  // senão o div do recharts nascia só com a cor do texto.
  if (paintImagem) {
    campos.fillPaints = [paintImagem];
  } else if (texto) {
    campos.fillPaints = corAtual ? [paintSolido(corAtual, varAtual)] : [];
  } else if (gradiente) {
    campos.fillPaints = [
      gradiente,
      ...(fill ? [paintSolido(fill, varFill)] : []),
    ];
  } else {
    const paint = fillSvg ?? fill;
    campos.fillPaints = paint
      ? [paintSolido(paint, fillSvg ? varFillSvg : varFill)]
      : [];
  }

  // Borda HTML: estilo diferente de none/hidden E largura > 0
  // (border-color computado sem borda é só currentColor repetido).
  // Stroke SVG: stroke diferente de none E stroke-width > 0.
  const estiloBorda = no.estilos["border-style"]?.trim().toLowerCase();
  const larguraBorda = px(no.estilos["border-width"]) ?? 0;
  const temBorda =
    !ehSvg &&
    larguraBorda > 0 &&
    estiloBorda !== "none" &&
    estiloBorda !== "hidden" &&
    estiloBorda !== undefined;
  const strokeBruto = no.estilos.stroke;
  const larguraStroke = px(no.estilos["stroke-width"]) ?? 0;
  const temStroke =
    ehSvg &&
    larguraStroke > 0 &&
    strokeBruto?.trim().toLowerCase() !== "none" &&
    strokeBruto !== undefined;
  const bordaBruta = temBorda
    ? no.estilos["border-color"]
    : temStroke
      ? strokeBruto
      : undefined;
  const bordaCor = visivel(
    ehCurrent(bordaBruta) ? corAtual : corDeEstilo(ctx, bordaBruta),
  );
  const varBorda = ehCurrent(bordaBruta)
    ? varAtual
    : variavelDoPaint(
        ctx,
        bordaBruta,
        bordaCor,
        "borda",
        no.coresConstantes?.includes("border-color") ||
          no.coresConstantes?.includes("stroke"),
      );
  // SVG stroke-width is in viewBox units: scale it like geometry.
  const bordaLargura = temBorda
    ? larguraBorda
    : larguraStroke * escalaSvg(ctx, no, tamanho);
  if (bordaCor && bordaLargura > 0) {
    campos.strokePaints = [paintSolido(bordaCor, varBorda)];
    campos.strokeWeight = bordaLargura;
    campos.bordersTakeSpace = true;
  } else {
    campos.strokePaints = [];
  }

  const raio =
    px(dividirEspacos(no.estilos["border-radius"] ?? "")[0], {
      base: Math.min(tamanho.largura, tamanho.altura),
    }) ?? 0;
  if (raio > 0) {
    campos.cornerRadius = raio;
    campos.rectangleTopLeftCornerRadius = raio;
    campos.rectangleTopRightCornerRadius = raio;
    campos.rectangleBottomRightCornerRadius = raio;
    campos.rectangleBottomLeftCornerRadius = raio;
  }

  if (!texto) {
    // Overflow hidden/clip/auto recorta no Figma igual ao navegador
    // (carrossel não vaza, card não transborda); visible não recorta.
    const overflow = `${no.estilos.overflow ?? ""} ${no.estilos["overflow-x"] ?? ""} ${no.estilos["overflow-y"] ?? ""}`;
    if (!svgGeometry)
      campos.frameMaskDisabled = !/hidden|clip|auto|scroll/.test(overflow);
    if (svgGeometry) {
      // Geometry lives in viewBox coordinates; the node box is the
      // captured bbox (stroke included). Scale and center the
      // center line inside the box instead of dropping raw
      // viewBox coordinates at the node origin.
      const scale = escalaSvg(ctx, no, tamanho);
      const bounds = commandBounds(svgGeometry);
      const dx = bounds
        ? (tamanho.largura - bounds.width * scale) / 2 - bounds.minX * scale
        : 0;
      const dy = bounds
        ? (tamanho.altura - bounds.height * scale) / 2 - bounds.minY * scale
        : 0;
      const local = transformCommands(svgGeometry, scale, dx, dy);
      const windingRule =
        no.atributos?.["fill-rule"] === "evenodd" ? "ODD" : "NONZERO";
      campos.fillGeometry =
        fillSvg || fill
          ? [
              {
                windingRule,
                commandsBlob: blob(ctx, blobComandos(local, 1)),
                styleID: 0,
              },
            ]
          : [];
      if (bordaCor && bordaLargura > 0 && !fillSvg && !fill) {
        // Stroke-only icon (lucide sun/moon, logo, chevron): the
        // expanded outline in strokeGeometry with a stroke paint
        // rendered as an empty square in real Figma — Figma fills
        // fillGeometry, it does not stroke the outline blob. Ship
        // the outline as fillGeometry painted with the stroke
        // color and no stroke at all.
        const lineCap =
          no.estilos["stroke-linecap"] ??
          no.atributos?.["stroke-linecap"] ??
          "round";
        const lineJoin =
          no.estilos["stroke-linejoin"] ??
          no.atributos?.["stroke-linejoin"] ??
          "round";
        campos.fillGeometry = [
          {
            windingRule: "NONZERO",
            commandsBlob: blob(
              ctx,
              blobComandos(
                strokeOutlineCommands(local, bordaLargura, lineCap, lineJoin),
                1,
              ),
            ),
            styleID: 0,
          },
        ];
        campos.fillPaints = [paintSolido(bordaCor, varBorda)];
        campos.strokePaints = [];
        campos.strokeWeight = 0;
        delete campos.bordersTakeSpace;
      } else if (bordaCor && bordaLargura > 0) {
        const lineCap =
          no.estilos["stroke-linecap"] ??
          no.atributos?.["stroke-linecap"] ??
          "round";
        const lineJoin =
          no.estilos["stroke-linejoin"] ??
          no.atributos?.["stroke-linejoin"] ??
          "round";
        campos.strokeGeometry = [
          {
            windingRule: "NONZERO",
            commandsBlob: blob(
              ctx,
              blobComandos(
                strokeOutlineCommands(local, bordaLargura, lineCap, lineJoin),
                1,
              ),
            ),
            styleID: 0,
          },
        ];
        campos.strokeJoin =
          lineJoin === "miter"
            ? "MITER"
            : lineJoin === "bevel"
              ? "BEVEL"
              : "ROUND";
      }
    } else {
      campos.fillGeometry = [
        {
          windingRule: "NONZERO",
          commandsBlob: blob(
            ctx,
            blobRetangulo(tamanho.largura, tamanho.altura, raio),
          ),
          styleID: 0,
        },
      ];
    }
    // Sem Auto Layout: o Figma relayouta flex no import a partir de
    // gap/padding/grow e descarta a geometria capturada — foi o que
    // deformou a tela real (título sobreposto, conteúdo estreito,
    // cards vazando) com o comparador verde. Fidelidade manda:
    // posição absoluta capturada em todo nó, igual grid/block.
  } else {
    const f = fonte(no);
    const joined = textRuns ? joinTextRuns(textRuns) : null;
    const caracteres = joined
      ? joined.characters
      : (no.texto ?? "").replaceAll("\0", "");
    campos.fontName = { family: f.familia, style: f.estilo, postscript: "" };
    campos.fontSize = f.tamanho;
    const lh = px(no.estilos["line-height"], { fonte: f.tamanho });
    campos.lineHeight =
      lh !== null && lh > 0
        ? lh < 4
          ? { value: lh * 100, units: "PERCENT" }
          : { value: lh, units: "PIXELS" }
        : { value: 140, units: "PERCENT" };
    campos.letterSpacing = {
      value: px(no.estilos["letter-spacing"], { fonte: f.tamanho }) ?? 0,
      units: "PIXELS",
    };
    const alinhamento = no.estilos["text-align"];
    campos.textAlignHorizontal =
      alinhamento === "center"
        ? "CENTER"
        : alinhamento === "right" || alinhamento === "end"
          ? "RIGHT"
          : alinhamento === "justify"
            ? "JUSTIFIED"
            : "LEFT";
    campos.textAlignVertical = "TOP";
    // NONE cortava: caixa fixa com métrica diferente quebrava
    // botão/pílula e truncava rodapé. Uma linha cresce pros
    // lados; multilinha/título cresce pra baixo na largura do pai.
    campos.textAutoResize = autoWidthText ? "WIDTH_AND_HEIGHT" : "HEIGHT";
    campos.textCase =
      no.estilos["text-transform"] === "uppercase"
        ? "UPPER"
        : no.estilos["text-transform"] === "lowercase"
          ? "LOWER"
          : no.estilos["text-transform"] === "capitalize"
            ? "TITLE"
            : "ORIGINAL";
    campos.textDecoration = no.estilos["text-decoration"]?.includes("underline")
      ? "UNDERLINE"
      : no.estilos["text-decoration"]?.includes("line-through")
        ? "STRIKETHROUGH"
        : "NONE";
    campos.autoRename = false;
    campos.fontVariantCommonLigatures = true;
    campos.fontVariantContextualLigatures = true;
    campos.fontVersion = "";
    campos.textUserLayoutVersion = 5;
    campos.textExplicitLayoutVersion = 1;
    campos.textBidiVersion = 1;
    campos.textTracking = 0;
    campos.emojiImageSet = "APPLE";
    campos.paragraphSpacing = 0;
    campos.paragraphIndent = 0;
    if (ctx.coletandoTextos)
      ctx.coletandoTextos.push({
        guid: campos.guid as Obj,
        caminho: ctx.filaCaminhosTexto?.shift() ?? "",
        caracteres,
      });
    const textData: Obj = {
      characters: caracteres,
      lines: caracteres.split("\n").map(() => ({
        lineType: "PLAIN",
        styleId: 0,
        indentationLevel: 0,
        sourceDirectionality: "AUTO",
        listStartOffset: 0,
        isFirstLineOfList: false,
      })),
    };
    if (joined && joined.runRanges.length > 1) {
      // Runs coloridos: characterStyleIDs por unidade UTF-16,
      // 0 = estilo da camada, N = entrada N da tabela.
      const ids = new Array<number>(caracteres.length).fill(0);
      const table: Obj[] = [];
      const seen = new Map<string, number>();
      for (const { start, end, run } of joined.runRanges) {
        const runColor = corDeEstilo(ctx, run.node.estilos.color);
        const runVar = variavelDoPaint(
          ctx,
          run.node.estilos.color,
          runColor,
          "texto",
          run.node.coresConstantes?.includes("color"),
        );
        const runFont = fonte(run.node);
        const sameAsBase =
          chaveCor(runColor ?? {}) === chaveCor(corAtual ?? {}) &&
          runFont.familia === f.familia &&
          runFont.estilo === f.estilo &&
          runFont.tamanho === f.tamanho;
        if (sameAsBase) continue;
        const key = `${chaveCor(runColor ?? {})}|${runFont.familia}|${runFont.estilo}|${runFont.tamanho}`;
        let styleId = seen.get(key);
        if (styleId === undefined) {
          styleId = table.length + 1;
          seen.set(key, styleId);
          table.push({
            styleID: styleId,
            ...(runColor
              ? { fillPaints: [paintSolido(runColor, runVar)] }
              : {}),
            fontName: {
              family: runFont.familia,
              style: runFont.estilo,
              postscript: "",
            },
            fontSize: runFont.tamanho,
          });
        }
        for (let i = start; i < end; i++) ids[i] = styleId;
      }
      if (table.length) {
        textData.characterStyleIDs = ids;
        textData.styleOverrideTable = table;
      }
    }
    campos.textData = textData;
  }

  // Texto com fundo próprio (botão primário branco sobre azul,
  // aba selecionada, botão UA preto sobre cinza): o nó TEXT só
  // carrega a cor do texto e o fundo sumia — branco sobre branco
  // no Figma real. Vira FRAME com o fundo/borda/raio do elemento
  // e o TEXT como filho inset pelo padding. Same wrapper when the
  // box carries padding or flex centering without paint: a plain
  // nav link is a TEXT whose box includes padding and whose glyph
  // is flex-centered, so Figma drew it at the box top-left while
  // Labs/Contato (span inside) sat lower — menu out of line.
  const padEsq0 = padding(no, "left", 3, tamanho.largura);
  const padTopo0 = padding(no, "top", 0, tamanho.largura);
  const padDir0 = padding(no, "right", 1, tamanho.largura);
  const padBaixo0 = padding(no, "bottom", 2, tamanho.largura);
  const flexRow =
    /^(inline-)?flex$/.test(no.estilos.display ?? "") &&
    no.estilos["flex-direction"] !== "column" &&
    no.estilos["flex-direction"] !== "column-reverse";
  const flexColumn =
    /^(inline-)?flex$/.test(no.estilos.display ?? "") && !flexRow;
  // Grid place-items:center (carousel arrow button): the glyph
  // sat at the box top-left over the card edge in real Figma.
  const gridCenter =
    /^(inline-)?grid$/.test(no.estilos.display ?? "") &&
    (no.estilos["place-items"]?.includes("center") ||
      (no.estilos["align-items"] === "center" &&
        (no.estilos["justify-items"] === "center" ||
          no.estilos["justify-content"] === "center")));
  const verticalCenter =
    (flexRow && no.estilos["align-items"] === "center") ||
    (flexColumn && no.estilos["justify-content"] === "center") ||
    gridCenter;
  const horizontalCenter =
    (flexRow && no.estilos["justify-content"] === "center") ||
    (flexColumn && no.estilos["align-items"] === "center") ||
    gridCenter;
  const textInset =
    texto &&
    !textRuns &&
    (padEsq0 + padDir0 + padTopo0 + padBaixo0 > 0 ||
      verticalCenter ||
      horizontalCenter);
  if (texto && (fill || gradiente || textInset)) {
    const fundoCampos: Obj = {
      ...campos,
      guid: guid(1, ctx.proximoLocal++),
      type: "FRAME",
      fillPaints: gradiente
        ? [gradiente, ...(fill ? [paintSolido(fill, varFill)] : [])]
        : fill
          ? [paintSolido(fill, varFill)]
          : [],
      frameMaskDisabled: true,
      fillGeometry: [
        {
          windingRule: "NONZERO",
          commandsBlob: blob(
            ctx,
            blobRetangulo(tamanho.largura, tamanho.altura, raio),
          ),
          styleID: 0,
        },
      ],
    };
    for (const campoTexto of [
      "fontName",
      "fontSize",
      "lineHeight",
      "letterSpacing",
      "textAlignHorizontal",
      "textAlignVertical",
      "textAutoResize",
      "textCase",
      "textDecoration",
      "autoRename",
      "fontVariantCommonLigatures",
      "fontVariantContextualLigatures",
      "fontVersion",
      "textUserLayoutVersion",
      "textExplicitLayoutVersion",
      "textBidiVersion",
      "textTracking",
      "emojiImageSet",
      "paragraphSpacing",
      "paragraphIndent",
      "textData",
    ])
      delete fundoCampos[campoTexto];
    const padEsq = padEsq0;
    const padTopo = padTopo0;
    const padDir = padDir0;
    const padBaixo = padBaixo0;
    const lhRaw = px(no.estilos["line-height"], { fonte: fontPx });
    const lineHeightPx =
      lhRaw !== null && lhRaw > 0
        ? lhRaw < 4
          ? lhRaw * fontPx
          : lhRaw
        : fontPx * 1.4;
    const contentWidth = Math.max(1, tamanho.largura - padEsq - padDir);
    const contentHeight = Math.max(1, tamanho.altura - padTopo - padBaixo);
    const textX =
      padEsq +
      (horizontalCenter && no.estilos["text-align"] !== "center"
        ? Math.max(0, (contentWidth - glyphWidth) / 2)
        : 0);
    const textY =
      padTopo +
      (verticalCenter && (singleLineText || glyphWidth <= contentWidth * 1.2)
        ? Math.max(0, (contentHeight - lineHeightPx) / 2)
        : 0);
    campos.parentIndex = {
      guid: fundoCampos.guid as Obj,
      position: posicao(0),
    };
    campos.transform = {
      m00: 1,
      m01: 0,
      m02: textX,
      m10: 0,
      m11: 1,
      m12: textY,
    };
    campos.size = {
      x: finito(Math.max(1, tamanho.largura - padEsq - padDir), 1),
      y: finito(Math.max(1, tamanho.altura - padTopo - padBaixo), 1),
    };
    // Inset shrinks the text box by the padding: a one-line label
    // that fit the full box wraps in the content box under Figma
    // metrics (CI, real JetBrains Mono loaded). Auto-width lets
    // Figma size by the glyph, same as box-paint buttons.
    if (
      singleLineText ||
      contentHeight <= lineHeightPx * 1.6 ||
      ((verticalCenter || horizontalCenter) &&
        glyphWidth <= contentWidth * 1.2)
    )
      campos.textAutoResize = "WIDTH_AND_HEIGHT";
    campos.strokePaints = [];
    aplicarFilhoFlex(fundoCampos, no, paiFlex);
    ctx.nodes.push(fundoCampos);
    ctx.nodes.push(campos);
    return tamanho;
  }

  aplicarFilhoFlex(campos, no, paiFlex);
  ctx.nodes.push(campos);
  const meuGuid = campos.guid as Obj;

  if (!texto) {
    const escalaFilhos = no.tag === "svg" ? escalaSvg(ctx, no, tamanho) : 1;
    const escalaAnterior = ctx.escalaSvgAtual;
    if (no.tag === "svg") ctx.escalaSvgAtual = escalaFilhos;
    const display = no.estilos.display;
    const paiFlex =
      campos.stackMode === "HORIZONTAL"
        ? ("linha" as const)
        : campos.stackMode === "VERTICAL"
          ? ("coluna" as const)
          : undefined;
    void display;
    const caminhoPai = ctx.caminhoAtual;
    // Paint order follows z-index, not DOM order: decorative
    // rings/monogram carry z-index -1 and painted over the
    // terminal card when emitted last. parentIndex.position is
    // the paint order in Figma; emission stays in DOM order.
    const paintIndex = new Map<number, number>();
    caixa.filhos
      .map((filho, i) => ({ i, z: paintOrderKey(filho.no) }))
      .sort((a, b) => a.z - b.z || a.i - b.i)
      .forEach((entry, order) => paintIndex.set(entry.i, order));
    caixa.filhos.forEach((filho, i) => {
      ctx.caminhoAtual = caminhoPai
        ? `${caminhoPai}/${filho.no.tag}.${filho.no.classes[0] ?? ""}[${i}]`
        : undefined;
      emitirNo(
        ctx,
        filho.no,
        meuGuid,
        paintIndex.get(i) ?? i,
        filho.x,
        filho.y,
        filho.caixa,
        false,
        paiFlex,
      );
    });
    ctx.caminhoAtual = caminhoPai;
    if (escalaAnterior === undefined) delete ctx.escalaSvgAtual;
    else ctx.escalaSvgAtual = escalaAnterior;
  }
  return tamanho;
}

function camposRaiz(nome: string, tipo: string): Obj {
  return {
    guid: guid(0, 0),
    phase: "CREATED",
    type: tipo,
    name: nome,
    visible: true,
    opacity: 1,
    transform: matriz(0, 0),
    strokeWeight: 0,
    strokeAlign: "CENTER",
    strokeJoin: "BEVEL",
  };
}

function desocultar(no: No, raiz = true): No {
  const clone: No = {
    ...no,
    filhos: no.filhos.map((filho) => desocultar(filho, false)),
  };
  // Só a raiz desoculta (definição do componente). Filho oculto
  // no modelo (menu fechado, painel inativo, clone do carrossel)
  // nasce oculto no símbolo; instância liga via override visible.
  // Desocultar tudo abria menu/painel em toda tela no Figma real.
  if (raiz) delete clone.oculto;
  // Só o retângulo 0×0 do oculto sai (relayout no símbolo).
  // Largura 0 com altura real é geometria legítima — path
  // vertical do lucide (M12 19V5), divisor em pé: apagar o
  // retângulo colapsava o nó pra 0×0 na origem.
  if (
    clone.retangulo &&
    clone.retangulo.largura === 0 &&
    clone.retangulo.altura === 0
  )
    delete clone.retangulo;
  return clone;
}

export function bundleParaMensagem(bundle: Bundle): Obj {
  const ctx: Contexto = {
    nodes: [],
    blobs: [],
    blobIndice: new Map(),
    proximoLocal: 1,
    simbolos: new Map(),
    viewport: { largura: 1440, altura: 900 },
    imagens: new Map(),
    variaveis: new Map(),
    valoresTema: { claro: new Map(), escuro: new Map() },
    tokensTema: [],
    temaAtual: bundle.theme.padrao === "claro" ? "claro" : "escuro",
  };
  ultimoContexto = ctx;

  // Variáveis do theme pré-alocadas antes de qualquer paint:
  // paint nasce ligado (colorVar -> guid do VARIABLE), e o nó
  // VARIABLE é emitido no fim com o mesmo guid. Só variável de
  // projeto vira variável do .fig — biblioteca separada na
  // captura (bibliotecaVars) e namespace de biblioteca ficam fora.
  const nomesVars = [
    ...new Set([
      ...Object.keys(bundle.theme.claro),
      ...Object.keys(bundle.theme.escuro),
    ]),
  ]
    .filter(
      (nome) =>
        !bundle.theme.bibliotecaVars?.includes(nome) &&
        !/^--(tw|vscode|monaco|radix)-/.test(nome),
    )
    .sort();
  const colecaoLocal = nomesVars.length ? ctx.proximoLocal++ : 0;
  for (const nome of nomesVars)
    ctx.variaveis.set(nome, { guid: guid(1, ctx.proximoLocal++) });
  for (const tema of ["claro", "escuro"] as const) {
    const valores = bundle.theme[tema];
    const valoresOutro = bundle.theme[tema === "claro" ? "escuro" : "claro"];
    for (const nome of nomesVars) {
      const valor = valores[nome] ?? valoresOutro[nome];
      if (valor) ctx.valoresTema[tema].set(nome, valor);
    }
  }
  // Par claro/escuro de cada token pro casamento por papel: valor
  // ausente num modo herda o outro (token de modo único).
  for (const nome of nomesVars) {
    const ref = ctx.variaveis.get(nome);
    if (!ref) continue;
    const chaveModo = (tema: "claro" | "escuro") => {
      const valor =
        bundle.theme[tema][nome] ??
        bundle.theme[tema === "claro" ? "escuro" : "claro"][nome];
      const c = valor ? corCompleta(valor) : null;
      return c ? chaveCor(c) : null;
    };
    ctx.tokensTema.push({
      nome,
      ref,
      claro: chaveModo("claro"),
      escuro: chaveModo("escuro"),
    });
  }

  const documento = camposRaiz("Document", "DOCUMENT");
  documento.documentColorProfile = "SRGB";
  ctx.nodes.push(documento);

  const fundoPagina = cor(
    bundle.theme.padrao === "claro"
      ? bundle.theme.claro["--page"]
      : bundle.theme.escuro["--page"],
  ) ?? {
    r: 0.11764705926179886,
    g: 0.11764705926179886,
    b: 0.11764705926179886,
    a: 1,
  };
  const pagina: Obj = {
    ...camposRaiz("Página 1", "CANVAS"),
    guid: guid(0, 1),
    parentIndex: { guid: guid(0, 0), position: "!" },
    // Neutral light canvas, like Figma's own — never the site
    // page color. With a dark canvas, any light frame whose
    // fill import fails to paint shows black-on-black (the
    // defect migrated tablet light → wide light across
    // imports, each frame semantically correct in the file).
    backgroundColor: { r: 0.898, g: 0.898, b: 0.898, a: 1 },
    backgroundOpacity: 1,
    backgroundEnabled: true,
  };
  ctx.nodes.push(pagina);
  const paginaGuid = guid(0, 1);

  // Layout das telas primeiro: a largura real das instâncias
  // decide a largura do símbolo (antes era 480 fixo e a instância
  // no grid esticava o conteúdo do componente).
  const caixasTelas = bundle.telas.map((tela) => {
    const viewport = {
      largura: tela.tamanho.largura,
      altura: tela.tamanho.altura,
    };
    return medir(tela.raiz, tela.tamanho.largura, viewport, {
      preencher: true,
    });
  });
  const largurasInstancia = new Map<string, number[]>();
  const coletarLarguras = (caixa: Caixa) => {
    for (const filho of caixa.filhos) {
      if (filho.no.componente) {
        const lista = largurasInstancia.get(filho.no.componente) ?? [];
        lista.push(filho.caixa.largura);
        largurasInstancia.set(filho.no.componente, lista);
      }
      coletarLarguras(filho.caixa);
    }
  };
  // Maior tela primeiro: é onde o layout está completo.
  [...caixasTelas]
    .sort((a, b) => b.largura - a.largura)
    .forEach(coletarLarguras);
  const larguraSimbolo = (id: string): number => {
    // Instância oculta (dialog fechado, aba escondida) mede 0:
    // fora da mediana, senão o símbolo nasce 0x0.
    const lista = [...(largurasInstancia.get(id) ?? [])]
      .filter((largura) => largura > 0)
      .sort((a, b) => a - b);
    if (!lista.length) return 360;
    return lista[Math.floor(lista.length / 2)] ?? 360;
  };

  // Theme: coleção com modos Claro/Escuro na página interna,
  // emitida ANTES de símbolos/telas que usam as variáveis:
  // conjunto definido só no fim do arquivo fez o Figma real
  // renderizar frame claro preto (tablet) com Theme=Claro.
  if (nomesVars.length) {
    // Página interna como no exportador provado (FigCraft): guid
    // da sessão de camadas (1), filha do documento logo depois
    // das páginas reais, invisível e internalOnly.
    const internaGuid = guid(1, ctx.proximoLocal++);
    const interna: Obj = {
      ...camposRaiz("Internal Only Canvas", "CANVAS"),
      guid: internaGuid,
      parentIndex: { guid: guid(0, 0), position: posicao(1) },
      visible: false,
      internalOnly: true,
    };
    ctx.nodes.push(interna);
    const modoClaro = guid(2, 1);
    const modoEscuro = guid(2, 2);
    ctx.nodes.push({
      guid: guid(1, colecaoLocal),
      phase: "CREATED",
      parentIndex: { guid: internaGuid, position: posicao(0) },
      type: "VARIABLE_SET",
      name: "Theme",
      sortPosition: posicao(0),
      variableSetModes: [
        { id: modoClaro, name: "Claro", sortPosition: posicao(0) },
        { id: modoEscuro, name: "Escuro", sortPosition: posicao(1) },
      ],
    });
    nomesVars.forEach((nome, i) => {
      const valorClaro = bundle.theme.claro[nome] ?? "";
      const valorEscuro = bundle.theme.escuro[nome] ?? "";
      const corClaro = cor(valorClaro);
      const corEscuro = cor(valorEscuro);
      const ehCor = corClaro !== null || corEscuro !== null;
      const dado = (valor: string, c: Obj | null): Obj =>
        ehCor
          ? {
              value: { colorValue: c ?? { r: 0, g: 0, b: 0, a: 1 } },
              dataType: "COLOR",
              resolvedDataType: "COLOR",
            }
          : {
              value: { textValue: valor },
              dataType: "STRING",
              resolvedDataType: "STRING",
            };
      ctx.nodes.push({
        guid: ctx.variaveis.get(nome)?.guid ?? guid(1, ctx.proximoLocal++),
        phase: "CREATED",
        parentIndex: { guid: internaGuid, position: posicao(i + 1) },
        type: "VARIABLE",
        name: nome.replace(/^--/, ""),
        sortPosition: posicao(i + 1),
        variableSetID: { guid: guid(1, colecaoLocal) },
        variableResolvedType: ehCor ? "COLOR" : "STRING",
        variableDataValues: {
          entries: [
            { modeID: modoClaro, variableData: dado(valorClaro, corClaro) },
            { modeID: modoEscuro, variableData: dado(valorEscuro, corEscuro) },
          ],
        },
        variableScopes: ["ALL_SCOPES"],
      });
    });
  }


  // Componentes primeiro (SYMBOL), instâncias apontam pra eles.
  let indicePagina = 0;
  let yComponente = 0;
  let larguraMaxSimbolo = 0;
  for (const componente of bundle.componentes) {
    // Símbolo nasce dos paints do modelo, capturado numa tela de
    // um tema só: emitir assumindo o padrão casava o título claro
    // (#18181b) com --surface escuro e deixava card branco literal
    // — invertido nos dois modos no Figma real. Tema do modelo
    // manda; bundle antigo sem proveniência infere pelas cores.
    ctx.temaAtual =
      componente.temaModelo ??
      inferirTemaModelo(
        ctx,
        componente.modelo,
        bundle.theme.padrao === "claro" ? "claro" : "escuro",
      );
    const antes = ctx.nodes.length;
    ctx.coletandoTextos = [];
    ctx.coletandoImagens = [];
    ctx.coletandoNos = [];
    ctx.caminhoAtual = `${componente.modelo.tag}.${componente.modelo.classes[0] ?? ""}`;
    const textosModelo = new Map<string, string>();
    const imagensModelo = new Map<string, No>();
    caminhosDe(
      componente.modelo,
      `${componente.modelo.tag}.${componente.modelo.classes[0] ?? ""}`,
      textosModelo,
      imagensModelo,
    );
    ctx.filaCaminhosTexto = [...textosModelo.keys()];
    ctx.filaCaminhosImagem = [...imagensModelo.keys()];
    ctx.viewport = { largura: 1366, altura: 768 };
    const largura = larguraSimbolo(componente.id);
    larguraMaxSimbolo = Math.max(larguraMaxSimbolo, largura);
    // Modelo cujas ocorrências nascem ocultas (dialog fechado, aba
    // inativa) mediria 0x0: o símbolo é a definição do componente,
    // então desoculta o clone antes de medir/emitir.
    const modelo = desocultar(componente.modelo);
    const caixaModelo = medir(modelo, largura, ctx.viewport, {
      larguraForcada: largura,
    });
    const tamanho = emitirNo(
      ctx,
      modelo,
      paginaGuid,
      indicePagina++,
      0,
      yComponente,
      caixaModelo,
      true,
    );
    const simbolo = ctx.nodes[antes];
    if (simbolo) {
      simbolo.type = "SYMBOL";
      simbolo.name = componente.nome;
      simbolo.isSymbolPublishable = true;
      simbolo.isPublishable = true;
      ctx.simbolos.set(componente.id, {
        guid: simbolo.guid as Obj,
        tamanho,
        nome: componente.nome,
        textos: ctx.coletandoTextos ?? [],
        imagens: ctx.coletandoImagens ?? [],
        nos: ctx.coletandoNos ?? [],
      });
    }
    delete ctx.coletandoTextos;
    delete ctx.coletandoImagens;
    delete ctx.coletandoNos;
    delete ctx.caminhoAtual;
    delete ctx.filaCaminhosTexto;
    delete ctx.filaCaminhosImagem;
    yComponente += tamanho.altura + 80;
  }

  let xTela = larguraMaxSimbolo + 160;
  bundle.telas.forEach((tela, indiceTela) => {
    ctx.viewport = {
      largura: tela.tamanho.largura,
      altura: tela.tamanho.altura,
    };
    const caixaRaiz = caixasTelas[indiceTela] ?? {
      largura: tela.tamanho.largura,
      altura: tela.tamanho.altura,
      filhos: [],
    };
    // Frame com a altura da página inteira, não do viewport: o
    // conteúdo não transborda pra baixo do frame.
    const alturaFrame = Math.max(tela.tamanho.altura, caixaRaiz.altura);
    // Tema da tela manda no modo explícito do frame e no fundo
    // literal de fallback: frame claro nasce claro, não escuro
    // esperando o modo padrão da coleção.
    const temaTela =
      tela.tema === "claro" || tela.tema === "escuro"
        ? tela.tema
        : tela.tamanho.nome.includes("claro")
          ? "claro"
          : tela.tamanho.nome.includes("escuro")
            ? "escuro"
            : null;
    ctx.temaAtual =
      temaTela ?? (bundle.theme.padrao === "claro" ? "claro" : "escuro");
    const fundoTela =
      (temaTela ? cor(bundle.theme[temaTela]["--page"]) : null) ??
      fundoPagina;
    const frame: Obj = {
      ...camposComuns(
        ctx,
        paginaGuid,
        indicePagina++,
        "FRAME",
        `${tela.rota} · ${tela.tamanho.nome}`,
        { largura: tela.tamanho.largura, altura: alturaFrame },
        xTela,
        0,
        true,
      ),
      // Literal screen background, never bound to --page: real
      // Figma rendered the tablet light frame black even with
      // mode Claro anchored on frame+root+every node, a light
      // literal fallback and the page alias pointing at the
      // right variable, while wide/mobile light frames were
      // correct. A themed screen is already a theme variant;
      // its background must be that theme in the file itself,
      // with no variable resolution or inheritance to trust.
      fillPaints: [paintSolido(fundoTela)],
      strokePaints: [],
      frameMaskDisabled: false,
      ...(nomesVars.length && temaTela
        ? {
            variableModeBySetMap: {
              entries: [
                {
                  variableSetID: { guid: guid(1, colecaoLocal) },
                  variableModeID: guid(2, temaTela === "claro" ? 1 : 2),
                },
              ],
            },
          }
        : {}),
      fillGeometry: [
        {
          windingRule: "NONZERO",
          commandsBlob: blob(
            ctx,
            blobRetangulo(tela.tamanho.largura, alturaFrame, 0),
          ),
          styleID: 0,
        },
      ],
    };
    ctx.nodes.push(frame);
    // Explicit literal background rectangle behind the root:
    // frame fill + this rectangle + root fill are three
    // independent literal layers of the screen theme color, so
    // no single paint resolution on import can turn a light
    // screen black (or a dark screen light).
    ctx.nodes.push({
      ...camposComuns(
        ctx,
        frame.guid as Obj,
        0,
        "RECTANGLE",
        "screen-background",
        { largura: tela.tamanho.largura, altura: alturaFrame },
        0,
        0,
        true,
      ),
      fillPaints: [paintSolido(fundoTela)],
      strokePaints: [],
      fillGeometry: [
        {
          windingRule: "NONZERO",
          commandsBlob: blob(
            ctx,
            blobRetangulo(tela.tamanho.largura, alturaFrame, 0),
          ),
          styleID: 0,
        },
      ],
    });
    const margemRaiz = margens(tela.raiz, tela.tamanho.largura);
    const antesRaiz = ctx.nodes.length;
    // A screen frame and its root never ship hidden: whatever the
    // capture marked on the root, the base screen is the visible
    // state (a hidden tablet frame in real Figma is a defect,
    // not a state). Children keep their own captured visibility.
    emitirNo(
      ctx,
      { ...tela.raiz, oculto: false },
      frame.guid as Obj,
      1,
      margemRaiz.esquerda,
      margemRaiz.topo,
      caixaRaiz,
      false,
    );
    // The root covers the whole frame, so a --page-bound root
    // fill is the visible background stack: literalize it with
    // the screen theme color for the same reason as the frame
    // fill above. Other root paints (gradient, image, a color
    // that is not the page token) stay exactly as captured.
    const rootNode = ctx.nodes[antesRaiz];
    const pageRef = ctx.variaveis.get("--page");
    if (rootNode && pageRef && Array.isArray(rootNode.fillPaints))
      rootNode.fillPaints = (rootNode.fillPaints as Obj[]).map((paint) => {
        const colorVar = paint.colorVar as Obj | undefined;
        const value = colorVar?.value as Obj | undefined;
        const alias = value?.alias as Obj | undefined;
        const aliasGuid = alias?.guid as Obj | undefined;
        const boundToPage =
          aliasGuid?.sessionID === pageRef.guid.sessionID &&
          aliasGuid?.localID === pageRef.guid.localID;
        return paint.type === "SOLID" && boundToPage
          ? paintSolido(fundoTela)
          : paint;
      });
    // Anchor the theme mode on EVERY node of the screen, not
    // only on the frame/root: with the map on frame+root alone,
    // real Figma rendered the wide dark frame with light-theme
    // content (black title on black, light cards) — mode
    // inheritance from ancestors is not honored on import, so
    // each node carries its own explicit mode. Instances too:
    // the instance mode governs its symbol content. Symbols
    // themselves stay unanchored (they are the model).
    if (nomesVars.length && temaTela)
      for (const emitido of ctx.nodes.slice(antesRaiz))
        emitido.variableModeBySetMap = {
          entries: [
            {
              variableSetID: { guid: guid(1, colecaoLocal) },
              variableModeID: guid(2, temaTela === "claro" ? 1 : 2),
            },
          ],
        };
    xTela += tela.tamanho.largura + 120;
  });

  return {
    type: "NODE_CHANGES",
    sessionID: 0,
    nodeChanges: ctx.nodes,
    blobs: ctx.blobs.map((bytes) => ({ bytes })),
  };
}

// Contexto da última conversão: gerarFig precisa dos bytes das
// imagens coletados durante bundleParaMensagem.
let ultimoContexto: Contexto | null = null;

export function gerarFig(bundle: Bundle): Uint8Array {
  const mensagem = bundleParaMensagem(bundle);
  return escreverFig(
    SCHEMA_FIG,
    "Message",
    mensagem,
    101,
    ultimoContexto?.imagens,
    bundle.projeto.nome,
  );
}

// --- .fig unido: várias páginas num arquivo só ---------------------
//
// Insight do Bruno (2026-12-26): cada lab/projeto gera o seu
// arquivo, mas dá pra unir todos num .fig só, um por página —
// o plano gratuito do Figma aceita 3 páginas por arquivo, então
// dois labs cabem num arquivo publicado em vez de dois rascunhos.
// A união é na mensagem: cada bundle vira sua página (CANVAS)
// com GUIDs remapeados pra sessão própria (sem colisão entre
// páginas), blobs deslocados, imagens unidas e UMA página
// interna só pras variáveis. Coleção de variáveis: quando os
// tokens (nome + valores claro/escuro) são os mesmos entre
// páginas, a coleção é única e os paints de todas apontam pra
// ela; quando diferem, cada página mantém a sua coleção,
// renomeada "Theme (página)" pra não conflitar no painel.

export interface FigPage {
  /** Nome da página no Figma (ex.: "lab-html"). */
  name: string;
  bundle: Bundle;
}

export interface MergedFig {
  bytes: Uint8Array;
  pages: string[];
  /** Coleções de variáveis no arquivo final. */
  collections: string[];
  warnings: string[];
}

const FREE_PAGE_LIMIT = 3;

type GuidObj = { sessionID: number; localID: number };
const isGuid = (v: unknown): v is GuidObj =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as Obj).sessionID === "number" &&
  typeof (v as Obj).localID === "number" &&
  Object.keys(v as Obj).length === 2;
const guidKey = (g: GuidObj) => `${g.sessionID}:${g.localID}`;

/** Assinatura dos tokens de um bundle (nome + par claro/escuro). */
function themeSignature(bundle: Bundle): string {
  const names = [
    ...new Set([
      ...Object.keys(bundle.theme.claro),
      ...Object.keys(bundle.theme.escuro),
    ]),
  ]
    .filter(
      (name) =>
        !bundle.theme.bibliotecaVars?.includes(name) &&
        !/^--(tw|vscode|monaco|radix)-/.test(name),
    )
    .sort();
  return names
    .map(
      (name) =>
        `${name}=${bundle.theme.claro[name] ?? ""}|${bundle.theme.escuro[name] ?? ""}`,
    )
    .join(";");
}

export function mergeFigPages(
  pages: FigPage[],
  options: { fileName?: string; pageLimit?: number } = {},
): MergedFig {
  if (!pages.length)
    throw new Error("mergeFigPages: nenhuma página pra unir");
  const limit = options.pageLimit ?? FREE_PAGE_LIMIT;
  const warnings: string[] = [];
  if (pages.length > limit)
    warnings.push(
      `${pages.length} páginas num arquivo só passa do limite de ${limit} páginas do plano gratuito do Figma: o arquivo é emitido mesmo assim, mas importar/publicar pode exigir plano pago ou dividir em arquivos de até ${limit} páginas`,
    );
  const seenNames = new Set<string>();
  for (const page of pages) {
    if (seenNames.has(page.name))
      warnings.push(
        `página duplicada "${page.name}": names iguais confundem no painel de páginas do Figma`,
      );
    seenNames.add(page.name);
  }

  // Gera a mensagem de cada página capturando as imagens dela
  // (ultimoContexto é sobrescrito a cada bundleParaMensagem).
  const sources = pages.map((page) => {
    const message = bundleParaMensagem(page.bundle);
    return {
      ...page,
      message,
      images: new Map(ultimoContexto?.imagens ?? []),
      signature: themeSignature(page.bundle),
    };
  });

  const nodes: Obj[] = [];
  const blobs: { bytes: Uint8Array }[] = [];
  const images = new Map<string, Uint8Array>();
  const collections: string[] = [];
  // Coleção compartilhada por assinatura: primeira página com
  // aqueles tokens é a dona; as seguintes reaproveitam.
  const collectionBySignature = new Map<
    string,
    { setGuid: GuidObj; vars: Map<string, GuidObj>; modes: Map<string, GuidObj> }
  >();
  let internalGuid: GuidObj | null = null;
  let internalPosition = 0;

  sources.forEach((source, index) => {
    // Sessões próprias por página: nós 10+2i, modos 11+2i.
    // Documento 0:0 é um só; página vira 0:(1+índice).
    const nodeSession = 10 + index * 2;
    const modeSession = 11 + index * 2;
    const map = new Map<string, GuidObj>();
    const remap = (g: GuidObj): GuidObj => {
      const key = guidKey(g);
      const existing = map.get(key);
      if (existing) return existing;
      let next: GuidObj;
      if (g.sessionID === 0 && g.localID === 0) next = guid(0, 0) as GuidObj;
      else if (g.sessionID === 0) next = guid(0, 1 + index) as GuidObj;
      else if (g.sessionID === 2) next = guid(modeSession, g.localID) as GuidObj;
      else next = guid(nodeSession, g.localID) as GuidObj;
      map.set(key, next);
      return next;
    };

    const changes = (source.message.nodeChanges as Obj[]) ?? [];
    const setNode = changes.find((n) => n.type === "VARIABLE_SET");
    const varNodes = changes.filter((n) => n.type === "VARIABLE");
    const shared =
      source.signature && setNode
        ? collectionBySignature.get(source.signature)
        : undefined;
    const reuses = Boolean(shared && setNode);
    if (reuses && shared && setNode) {
      // Paints/modos desta página apontam pra coleção dona.
      map.set(guidKey(setNode.guid as GuidObj), shared.setGuid);
      for (const varNode of varNodes) {
        const owner = shared.vars.get(String(varNode.name));
        if (owner) map.set(guidKey(varNode.guid as GuidObj), owner);
      }
      const modes = Array.isArray(setNode.variableSetModes)
        ? (setNode.variableSetModes as Obj[])
        : [];
      for (const mode of modes) {
        const owner = shared.modes.get(String(mode.name));
        if (owner && isGuid(mode.id)) map.set(guidKey(mode.id), owner);
      }
    }

    const blobOffset = blobs.length;
    for (const blob of (source.message.blobs as { bytes: Uint8Array }[]) ??
      [])
      blobs.push(blob);
    for (const [key, bytes] of source.images) images.set(key, bytes);

    const clone = (value: unknown, parentKey = ""): ValorKiwi => {
      if (Array.isArray(value)) return value.map((v) => clone(v, parentKey));
      if (isGuid(value)) return { ...remap(value) };
      if (typeof value === "object" && value !== null) {
        const output: Obj = {};
        for (const [key, v] of Object.entries(value as Obj))
          output[key] =
            key === "commandsBlob" && typeof v === "number"
              ? v + blobOffset
              : clone(v, key);
        return output;
      }
      return value as ValorKiwi;
    };

    for (const change of changes) {
      if (change.type === "DOCUMENT") {
        if (index === 0) nodes.push(clone(change) as Obj);
        continue;
      }
      if (change.type === "CANVAS" && change.internalOnly) {
        // Uma página interna só: a primeira fica, as outras somem
        // e as variáveis delas são reparentadas pra ela.
        if (!internalGuid) {
          const internal = clone(change) as Obj;
          internalGuid = internal.guid as GuidObj;
          internal.parentIndex = {
            guid: guid(0, 0),
            position: posicao(sources.length),
          };
          nodes.push(internal);
        } else {
          map.set(guidKey(change.guid as GuidObj), internalGuid);
        }
        continue;
      }
      if (reuses && (change.type === "VARIABLE_SET" || change.type === "VARIABLE"))
        continue;
      const node = clone(change) as Obj;
      if (node.type === "CANVAS") {
        node.name = source.name;
        node.parentIndex = { guid: guid(0, 0), position: posicao(index) };
      }
      if (node.type === "VARIABLE_SET") {
        const collectionName =
          sources.filter((f) => f.signature).length > 1 &&
          new Set(sources.map((f) => f.signature)).size > 1
            ? `Theme (${source.name})`
            : "Theme";
        node.name = collectionName;
        collections.push(collectionName);
        if (internalGuid)
          node.parentIndex = {
            guid: { ...internalGuid },
            position: posicao(internalPosition++),
          };
        if (source.signature && !collectionBySignature.has(source.signature)) {
          const vars = new Map<string, GuidObj>();
          for (const varNode of varNodes)
            vars.set(
              String(varNode.name),
              remap(varNode.guid as GuidObj),
            );
          const modes = new Map<string, GuidObj>();
          const sourceModes = Array.isArray(setNode?.variableSetModes)
            ? (setNode.variableSetModes as Obj[])
            : [];
          for (const mode of sourceModes)
            if (isGuid(mode.id))
              modes.set(String(mode.name), remap(mode.id));
          collectionBySignature.set(source.signature, {
            setGuid: node.guid as GuidObj,
            vars,
            modes,
          });
        }
      }
      if (node.type === "VARIABLE" && internalGuid)
        node.parentIndex = {
          guid: { ...internalGuid },
          position: posicao(internalPosition++),
        };
      nodes.push(node);
    }
  });

  const message: Obj = {
    type: "NODE_CHANGES",
    sessionID: 0,
    nodeChanges: nodes,
    blobs,
  };
  return {
    bytes: escreverFig(
      SCHEMA_FIG,
      "Message",
      message as never,
      101,
      images,
      options.fileName ?? "briefingjs-merged",
    ),
    pages: pages.map((p) => p.name),
    collections,
    warnings,
  };
}
