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
    msgDef("VariableID", [["guid", "GUID", 1]]),
    msgDef("VariableSetID", [["guid", "GUID", 1]]),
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
function paintGradiente(imagem: string): Obj | null {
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
  const stops: { cor: Obj; posicao: number | null }[] = [];
  for (const bruto of brutos) {
    const stop = bruto
      .trim()
      .match(
        /^([\s\S]+?)(?:\s+(-?[\d.]+)(%|px|rem|em)(?:\s+-?[\d.]+(?:%|px|rem|em))?)?$/,
      );
    if (!stop?.[1]) return null;
    const c = corCompleta(stop[1].trim());
    if (!c) return null;
    // Posição em px/rem é absoluta; sem o tamanho da caixa, aproxima
    // em fração de 100px (padrão de pontinhos do hero etc.).
    const posicao =
      stop[2] === undefined
        ? null
        : stop[3] === "%"
          ? Number(stop[2]) / 100
          : Math.min(1, (Number(stop[2]) * (stop[3] === "px" ? 1 : 16)) / 100);
    stops.push({ cor: c, posicao });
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
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?[\d.]+(?:e-?\d+)?/g) ?? [];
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
      return comandosDePontos(
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ],
        true,
      );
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

function padding(no: No, lado: string, indice: number, base = 0): number {
  const ctx: ContextoMedida = { base };
  const direto = px(no.estilos[`padding-${lado}`], ctx);
  if (direto !== null) return direto;
  const partes = (no.estilos.padding ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((v) => px(v, ctx));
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

// A pilha do CSS não é a fonte do Figma: o primeiro nome costuma
// ser genérico/de sistema (-apple-system, ui-monospace, system-ui)
// e o Figma marca "fonte ausente" — foi o print do lab/tanstack.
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
  ["helvetica neue", "Inter"],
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
  const estilo =
    peso === "bold" || Number(peso) >= 700
      ? "Bold"
      : Number(peso) >= 600
        ? "Semi Bold"
        : Number(peso) >= 500
          ? "Medium"
          : "Regular";
  return { familia, estilo, tamanho: px(no.estilos["font-size"]) ?? 16 };
}

interface Tamanho {
  largura: number;
  altura: number;
}

// Sem captura de navegador não há retângulo: estima pelo conteúdo
// (texto pela fonte, contêiner somando os filhos na direção do flex).
function tamanhoEstimado(
  no: No,
  larguraDisp: number,
  viewport: { largura: number; altura: number } = {
    largura: 1440,
    altura: 900,
  },
): Tamanho {
  if (no.retangulo)
    return {
      largura: Math.max(1, no.retangulo.largura),
      altura: Math.max(1, no.retangulo.altura),
    };
  const ctxLargura: ContextoMedida = {
    base: larguraDisp,
    larguraViewport: viewport.largura,
    alturaViewport: viewport.altura,
  };
  const ctxAltura: ContextoMedida = { ...ctxLargura, base: viewport.altura };
  let larguraCss = px(no.estilos.width, ctxLargura);
  const alturaCss = px(no.estilos.height, ctxAltura);
  const maxLargura = px(no.estilos["max-width"], ctxLargura);
  const minLargura = px(no.estilos["min-width"], ctxLargura);
  if (larguraCss !== null && maxLargura !== null)
    larguraCss = Math.min(larguraCss, maxLargura);
  if (larguraCss !== null && minLargura !== null)
    larguraCss = Math.max(larguraCss, minLargura);
  // Imagem sem CSS: tamanho natural (limitado ao disponível).
  if (no.tag === "img" && no.imagem?.largura && larguraCss === null) {
    larguraCss = Math.min(no.imagem.largura, larguraDisp);
  }
  const proporcao = no.estilos["aspect-ratio"]?.match(
    /^([\d.]+)\s*\/\s*([\d.]+)$/,
  );
  if (ehTexto(no)) {
    const f = fonte(no);
    const texto = no.texto ?? "";
    const larguraTexto = Math.ceil(texto.length * f.tamanho * 0.55);
    const largura =
      larguraCss ?? Math.min(larguraDisp, Math.max(8, larguraTexto));
    const linhas = Math.max(1, Math.ceil(larguraTexto / Math.max(8, largura)));
    const lh = px(no.estilos["line-height"], { fonte: f.tamanho });
    const alturaLinha =
      lh !== null && lh > 0 ? (lh < 4 ? lh * f.tamanho : lh) : f.tamanho * 1.4;
    return {
      largura,
      altura: alturaCss ?? Math.ceil(linhas * alturaLinha),
    };
  }
  const padH =
    padding(no, "left", 3, larguraDisp) + padding(no, "right", 1, larguraDisp);
  const padV =
    padding(no, "top", 0, larguraDisp) + padding(no, "bottom", 2, larguraDisp);
  let largura = larguraCss ?? Math.max(40, larguraDisp);
  if (maxLargura !== null) largura = Math.min(largura, maxLargura);
  if (minLargura !== null) largura = Math.max(largura, minLargura);
  const interna = Math.max(20, largura - padH);
  const gap = px(no.estilos.gap ?? no.estilos["column-gap"], ctxLargura) ?? 0;
  const filhos = no.filhos.map((f) => tamanhoEstimado(f, interna, viewport));
  const linha =
    no.estilos.display === "flex" && no.estilos["flex-direction"] !== "column";
  const alturaFilhos = filhos.length
    ? linha
      ? Math.max(...filhos.map((f) => f.altura))
      : filhos.reduce((s, f) => s + f.altura, 0) +
        gap * Math.max(0, filhos.length - 1)
    : 40;
  let altura = alturaCss ?? Math.max(20, alturaFilhos + padV);
  if (alturaCss === null && proporcao?.[1] && proporcao[2]) {
    altura = Math.max(
      20,
      (largura * Number(proporcao[2])) / Number(proporcao[1]),
    );
  }
  if (
    alturaCss === null &&
    no.tag === "img" &&
    no.imagem?.largura &&
    no.imagem.altura
  ) {
    altura = Math.max(20, (largura * no.imagem.altura) / no.imagem.largura);
  }
  const minAltura = px(no.estilos["min-height"], ctxAltura);
  const maxAltura = px(no.estilos["max-height"], ctxAltura);
  if (minAltura !== null) altura = Math.max(altura, minAltura);
  if (maxAltura !== null) altura = Math.min(altura, maxAltura);
  return { largura, altura };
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
    }
  >;
  coletandoTextos?: { guid: Obj; caminho: string; caracteres: string }[];
  coletandoImagens?: { guid: Obj; caminho: string; src: string }[];
  filaCaminhosTexto?: string[];
  filaCaminhosImagem?: string[];
  viewport: { largura: number; altura: number };
  imagens: Map<string, Uint8Array>;
  escalaSvgAtual?: number;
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

function paintSolido(c: Obj): Obj {
  const alfa = typeof c.a === "number" ? c.a : 1;
  return {
    type: "SOLID",
    color: { ...c, a: 1 },
    opacity: alfa,
    visible: true,
    blendMode: "NORMAL",
  };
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
  const viewBox = (no.atributos?.viewbox ?? "").trim().split(/\s+/).map(Number);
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
): void {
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
    );
  });
}

function emitirNo(
  ctx: Contexto,
  no: No,
  pai: Obj,
  indice: number,
  x: number,
  y: number,
  larguraDisp: number,
  expandir: boolean,
): Tamanho {
  const simbolo = no.componente ? ctx.simbolos.get(no.componente) : undefined;
  if (simbolo && !expandir) {
    const tamanho = tamanhoEstimado(no, larguraDisp, ctx.viewport);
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
    caminhosDe(
      no,
      `${no.tag}.${no.classes[0] ?? ""}`,
      textosInstancia,
      imagensInstancia,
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
    campos.symbolData = {
      symbolID: simbolo.guid,
      symbolOverrides: [...porGuid.values()],
      uniformScaleFactor: 1,
    };
    campos.frameMaskDisabled = true;
    ctx.nodes.push(campos);
    return tamanho;
  }

  const tamanho = tamanhoEstimado(no, larguraDisp, ctx.viewport);
  const texto = ehTexto(no);
  const campos = camposComuns(
    ctx,
    pai,
    indice,
    texto ? "TEXT" : "FRAME",
    nomeDoNo(no),
    tamanho,
    x,
    y,
    !no.oculto,
  );
  const opacidade = Number(no.estilos.opacity);
  if (Number.isFinite(opacidade)) campos.opacity = opacidade;

  const corAtual = corCompleta(no.estilos.color);
  const fillBruto = no.estilos["background-color"];
  const fill =
    fillBruto?.trim().toLowerCase() === "currentcolor"
      ? corAtual
      : corCompleta(fillBruto);
  const fillSvg =
    no.estilos.fill?.trim().toLowerCase() === "none"
      ? null
      : no.estilos.fill?.trim().toLowerCase() === "currentcolor"
        ? corAtual
        : corCompleta(no.estilos.fill);
  const gradiente = no.estilos["background-image"]
    ? paintGradiente(no.estilos["background-image"])
    : null;
  const paintImagem = no.imagem ? paintDeImagem(ctx, no) : null;
  if (paintImagem && ctx.coletandoImagens)
    ctx.coletandoImagens.push({
      guid: campos.guid as Obj,
      caminho: ctx.filaCaminhosImagem?.shift() ?? "",
      src: no.imagem?.src ?? "",
    });
  if (texto) {
    campos.fillPaints = corAtual ? [paintSolido(corAtual)] : [];
  } else if (paintImagem) {
    campos.fillPaints = [paintImagem];
  } else if (gradiente) {
    campos.fillPaints = [gradiente, ...(fill ? [paintSolido(fill)] : [])];
  } else {
    const paint = fillSvg ?? fill;
    campos.fillPaints = paint ? [paintSolido(paint)] : [];
  }

  const bordaCor =
    corCompleta(no.estilos["border-color"]) ??
    (no.estilos.stroke?.trim().toLowerCase() === "currentcolor"
      ? corAtual
      : corCompleta(no.estilos.stroke));
  const bordaLargura =
    px(no.estilos["border-width"]) ?? px(no.estilos["stroke-width"]);
  if (bordaCor && bordaLargura) {
    campos.strokePaints = [paintSolido(bordaCor)];
    campos.strokeWeight = bordaLargura;
    campos.bordersTakeSpace = true;
  } else {
    campos.strokePaints = [];
  }

  const raio =
    px((no.estilos["border-radius"] ?? "").split(/\s+/)[0], {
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
    campos.frameMaskDisabled = true;
    const geometria = geometriaSvg(no);
    campos.fillGeometry = [
      {
        windingRule:
          no.atributos?.["fill-rule"] === "evenodd" ? "ODD" : "NONZERO",
        commandsBlob: blob(
          ctx,
          geometria
            ? blobComandos(geometria, escalaSvg(ctx, no, tamanho))
            : blobRetangulo(tamanho.largura, tamanho.altura, raio),
        ),
        styleID: 0,
      },
    ];
    if (geometria && bordaCor && bordaLargura) {
      campos.strokeGeometry = campos.fillGeometry;
    }
    const display = no.estilos.display;
    if (display === "flex" || display === "inline-flex" || display === "grid") {
      const coluna =
        display === "grid" || no.estilos["flex-direction"] === "column";
      campos.stackMode =
        display === "grid" ? "GRID" : coluna ? "VERTICAL" : "HORIZONTAL";
      campos.stackSpacing =
        px(no.estilos.gap ?? no.estilos["column-gap"], {
          base: tamanho.largura,
        }) ?? 0;
      campos.stackCounterSpacing =
        px(no.estilos["row-gap"], { base: tamanho.largura }) ?? 0;
      campos.stackWrap =
        no.estilos["flex-wrap"] === "wrap" ? "WRAP" : "NO_WRAP";
      campos.stackHorizontalPadding = padding(no, "left", 3, tamanho.largura);
      campos.stackVerticalPadding = padding(no, "top", 0, tamanho.largura);
      campos.stackPaddingRight = padding(no, "right", 1, tamanho.largura);
      campos.stackPaddingBottom = padding(no, "bottom", 2, tamanho.largura);
      const justify = no.estilos["justify-content"];
      campos.stackPrimaryAlignItems =
        justify === "center"
          ? "CENTER"
          : justify === "flex-end" || justify === "end"
            ? "MAX"
            : justify === "space-between"
              ? "SPACE_BETWEEN"
              : justify === "space-around"
                ? "SPACE_AROUND"
                : justify === "space-evenly"
                  ? "SPACE_EVENLY_CSS"
                  : "MIN";
      const align = no.estilos["align-items"];
      campos.stackCounterAlignItems =
        align === "center"
          ? "CENTER"
          : align === "flex-end" || align === "end"
            ? "MAX"
            : align === "baseline"
              ? "BASELINE"
              : "MIN";
      campos.stackPrimarySizing = "FIXED";
      campos.stackCounterSizing = "FIXED";
      campos.stackCounterAlignContent = "AUTO";
      campos.stackLayoutVersion = 1;
    }
  } else {
    const f = fonte(no);
    const caracteres = (no.texto ?? "").replaceAll("\0", "");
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
    campos.textAutoResize = "NONE";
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
    campos.textData = {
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
  }

  ctx.nodes.push(campos);
  const meuGuid = campos.guid as Obj;

  if (!texto) {
    // Texto misto (label "Nome" + input, botão + svg): o texto
    // direto vira nó TEXT filho, senão some no .fig.
    const filhos: No[] = [...no.filhos];
    if (no.texto && no.tag !== "img" && no.tag !== "input") {
      filhos.unshift({
        tag: "span",
        classes: [],
        estilos: { ...no.estilos },
        texto: no.texto,
        filhos: [],
      });
    } else if ((no.tag === "input" || no.tag === "textarea") && no.texto) {
      filhos.unshift({
        tag: "span",
        classes: [],
        estilos: { ...no.estilos },
        texto: no.texto,
        filhos: [],
      });
    }
    const padL = padding(no, "left", 3, tamanho.largura);
    const padT = padding(no, "top", 0, tamanho.largura);
    const gap =
      px(no.estilos.gap ?? no.estilos["column-gap"], {
        base: tamanho.largura,
      }) ?? 0;
    const linha =
      no.estilos.display === "flex" &&
      no.estilos["flex-direction"] !== "column";
    const escalaFilhos = no.tag === "svg" ? escalaSvg(ctx, no, tamanho) : 1;
    const escalaAnterior = ctx.escalaSvgAtual;
    if (no.tag === "svg") ctx.escalaSvgAtual = escalaFilhos;
    let cx = padL;
    let cy = padT;
    filhos.forEach((filho, i) => {
      const absoluto =
        filho.estilos.position === "absolute" ||
        filho.estilos.position === "fixed";
      const ctxMedida: ContextoMedida = {
        base: tamanho.largura,
        larguraViewport: ctx.viewport.largura,
        alturaViewport: ctx.viewport.altura,
      };
      const fx = absoluto
        ? (px(filho.estilos.left, ctxMedida) ??
          (filho.atributos?.x ? Number(filho.atributos.x) * escalaFilhos : cx))
        : filho.atributos?.x && no.tag === "svg"
          ? Number(filho.atributos.x) * escalaFilhos
          : cx;
      const fy = absoluto
        ? (px(filho.estilos.top, {
            ...ctxMedida,
            base: tamanho.altura,
          }) ??
          (filho.atributos?.y ? Number(filho.atributos.y) * escalaFilhos : cy))
        : filho.atributos?.y && no.tag === "svg"
          ? Number(filho.atributos.y) * escalaFilhos
          : cy;
      const t = emitirNo(
        ctx,
        filho,
        meuGuid,
        i,
        fx,
        fy,
        Math.max(
          20,
          tamanho.largura - padL - padding(no, "right", 1, tamanho.largura),
        ),
        false,
      );
      if (!absoluto) {
        if (linha) cx += t.largura + gap;
        else cy += t.altura + gap;
      }
    });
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

export function bundleParaMensagem(bundle: Bundle): Obj {
  const ctx: Contexto = {
    nodes: [],
    blobs: [],
    blobIndice: new Map(),
    proximoLocal: 1,
    simbolos: new Map(),
    viewport: { largura: 1440, altura: 900 },
    imagens: new Map(),
  };
  ultimoContexto = ctx;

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
    backgroundColor: { ...fundoPagina, a: 1 },
    backgroundOpacity: 1,
    backgroundEnabled: true,
  };
  ctx.nodes.push(pagina);
  const paginaGuid = guid(0, 1);

  // Componentes primeiro (SYMBOL), instâncias apontam pra eles.
  let indicePagina = 0;
  let yComponente = 0;
  for (const componente of bundle.componentes) {
    const antes = ctx.nodes.length;
    ctx.coletandoTextos = [];
    ctx.coletandoImagens = [];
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
    const tamanho = emitirNo(
      ctx,
      componente.modelo,
      paginaGuid,
      indicePagina++,
      0,
      yComponente,
      480,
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
      });
    }
    delete ctx.coletandoTextos;
    delete ctx.coletandoImagens;
    delete ctx.filaCaminhosTexto;
    delete ctx.filaCaminhosImagem;
    yComponente += tamanho.altura + 80;
  }

  let xTela = 640;
  for (const tela of bundle.telas) {
    ctx.viewport = {
      largura: tela.tamanho.largura,
      altura: tela.tamanho.altura,
    };
    const frame: Obj = {
      ...camposComuns(
        ctx,
        paginaGuid,
        indicePagina++,
        "FRAME",
        `${tela.rota} · ${tela.tamanho.nome}`,
        { largura: tela.tamanho.largura, altura: tela.tamanho.altura },
        xTela,
        0,
        true,
      ),
      fillPaints: [paintSolido(fundoPagina)],
      strokePaints: [],
      frameMaskDisabled: true,
      stackMode: "VERTICAL",
      stackSpacing: 0,
      stackCounterSpacing: 0,
      stackWrap: "NO_WRAP",
      stackHorizontalPadding: 0,
      stackVerticalPadding: 0,
      stackPaddingRight: 0,
      stackPaddingBottom: 0,
      stackPrimaryAlignItems: "MIN",
      stackCounterAlignItems: "MIN",
      stackPrimarySizing: "FIXED",
      stackCounterSizing: "FIXED",
      stackCounterAlignContent: "AUTO",
      stackLayoutVersion: 1,
      fillGeometry: [
        {
          windingRule: "NONZERO",
          commandsBlob: blob(
            ctx,
            blobRetangulo(tela.tamanho.largura, tela.tamanho.altura, 0),
          ),
          styleID: 0,
        },
      ],
    };
    ctx.nodes.push(frame);
    emitirNo(
      ctx,
      tela.raiz,
      frame.guid as Obj,
      0,
      0,
      0,
      tela.tamanho.largura,
      false,
    );
    xTela += tela.tamanho.largura + 120;
  }

  // Theme: coleção com modos Claro/Escuro na página interna.
  const nomesVars = [
    ...new Set([
      ...Object.keys(bundle.theme.claro),
      ...Object.keys(bundle.theme.escuro),
    ]),
  ].sort();
  if (nomesVars.length) {
    const interna: Obj = {
      ...camposRaiz("Internal Only Canvas", "CANVAS"),
      guid: guid(0, 2),
      parentIndex: { guid: guid(0, 0), position: "~" },
      visible: false,
      internalOnly: true,
    };
    ctx.nodes.push(interna);
    const internaGuid = guid(0, 2);
    const modoClaro = guid(2, 1);
    const modoEscuro = guid(2, 2);
    const colecaoLocal = ctx.proximoLocal++;
    ctx.nodes.push({
      guid: guid(1, colecaoLocal),
      phase: "CREATED",
      parentIndex: { guid: internaGuid, position: posicao(0) },
      type: "VARIABLE_SET",
      name: "Theme",
      sortPosition: posicao(0),
      visible: false,
      locked: true,
      variableSetModes: [
        { id: modoClaro, name: "Claro", sortPosition: "!" },
        { id: modoEscuro, name: "Escuro", sortPosition: '"' },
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
        guid: guid(1, ctx.proximoLocal++),
        phase: "CREATED",
        parentIndex: { guid: internaGuid, position: posicao(i + 1) },
        type: "VARIABLE",
        name: nome.replace(/^--/, ""),
        sortPosition: posicao(i + 1),
        visible: false,
        locked: true,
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
