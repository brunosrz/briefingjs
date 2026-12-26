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

import { escreverFig } from "./fig.js";
import type { SchemaKiwi, ValorKiwi } from "./kiwi.js";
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
    enumDef("PaintType", [["SOLID", 0]]),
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
    msgDef("Paint", [
      ["type", "PaintType", 1],
      ["color", "Color", 2],
      ["opacity", "float", 3],
      ["visible", "bool", 4],
      ["blendMode", "BlendMode", 5],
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

function px(valor: string | undefined): number | null {
  if (!valor) return null;
  const m = valor.match(/^(-?[\d.]+)px$/);
  return m ? Number(m[1]) : null;
}

function padding(no: No, lado: string, indice: number): number {
  const direto = px(no.estilos[`padding-${lado}`]);
  if (direto !== null) return direto;
  const partes = (no.estilos.padding ?? "").split(/\s+/).map(px);
  if (partes.some((p) => p === null)) return 0;
  if (partes.length === 1) return partes[0] ?? 0;
  if (partes.length === 2) return partes[indice % 2] ?? 0;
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

function ehTexto(no: No): boolean {
  return no.filhos.length === 0 && !!no.texto && TAGS_TEXTO.has(no.tag);
}

function fonte(no: No): { familia: string; estilo: string; tamanho: number } {
  const familia =
    (no.estilos["font-family"] ?? "Inter")
      .split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "") || "Inter";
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
function tamanhoEstimado(no: No, larguraDisp: number): Tamanho {
  if (no.retangulo)
    return {
      largura: Math.max(1, no.retangulo.largura),
      altura: Math.max(1, no.retangulo.altura),
    };
  const larguraCss = px(no.estilos.width);
  const alturaCss = px(no.estilos.height);
  if (ehTexto(no)) {
    const f = fonte(no);
    const texto = no.texto ?? "";
    const larguraTexto = Math.ceil(texto.length * f.tamanho * 0.55);
    const largura =
      larguraCss ?? Math.min(larguraDisp, Math.max(8, larguraTexto));
    const linhas = Math.max(1, Math.ceil(larguraTexto / Math.max(8, largura)));
    return {
      largura,
      altura: alturaCss ?? Math.ceil(linhas * f.tamanho * 1.4),
    };
  }
  const padH = padding(no, "left", 3) + padding(no, "right", 1);
  const padV = padding(no, "top", 0) + padding(no, "bottom", 2);
  const largura = larguraCss ?? Math.max(40, larguraDisp);
  const interna = Math.max(20, largura - padH);
  const gap = px(no.estilos.gap ?? no.estilos["column-gap"]) ?? 0;
  const filhos = no.filhos.map((f) => tamanhoEstimado(f, interna));
  const linha =
    no.estilos.display === "flex" && no.estilos["flex-direction"] !== "column";
  const alturaFilhos = filhos.length
    ? linha
      ? Math.max(...filhos.map((f) => f.altura))
      : filhos.reduce((s, f) => s + f.altura, 0) +
        gap * Math.max(0, filhos.length - 1)
    : 40;
  return {
    largura,
    altura: alturaCss ?? Math.max(20, alturaFilhos + padV),
  };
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
  simbolos: Map<string, { guid: Obj; tamanho: Tamanho; nome: string }>;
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
    const tamanho = tamanhoEstimado(no, larguraDisp);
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
    campos.symbolData = {
      symbolID: simbolo.guid,
      symbolOverrides: [],
      uniformScaleFactor: 1,
    };
    campos.frameMaskDisabled = true;
    ctx.nodes.push(campos);
    return tamanho;
  }

  const tamanho = tamanhoEstimado(no, larguraDisp);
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

  const fill = cor(no.estilos["background-color"]);
  const fillTexto = texto ? cor(no.estilos.color) : null;
  const paint = fillTexto ?? fill;
  campos.fillPaints = paint ? [paintSolido(paint)] : [];

  const bordaCor = cor(
    no.estilos["border-color"] ??
      no.estilos.border?.match(/#[0-9a-f]{3,8}|rgba?\([^)]+\)/i)?.[0],
  );
  const bordaLargura =
    px(no.estilos["border-width"]) ??
    px(no.estilos.border?.match(/([\d.]+)px/)?.[0]);
  if (bordaCor && bordaLargura) {
    campos.strokePaints = [paintSolido(bordaCor)];
    campos.strokeWeight = bordaLargura;
    campos.bordersTakeSpace = true;
  } else {
    campos.strokePaints = [];
  }

  const raio = px(no.estilos["border-radius"]) ?? 0;
  if (raio > 0) {
    campos.cornerRadius = raio;
    campos.rectangleTopLeftCornerRadius = raio;
    campos.rectangleTopRightCornerRadius = raio;
    campos.rectangleBottomRightCornerRadius = raio;
    campos.rectangleBottomLeftCornerRadius = raio;
  }

  if (!texto) {
    campos.frameMaskDisabled = true;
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
    const display = no.estilos.display;
    if (display === "flex" || display === "inline-flex" || display === "grid") {
      const coluna =
        display === "grid" || no.estilos["flex-direction"] === "column";
      campos.stackMode =
        display === "grid" ? "GRID" : coluna ? "VERTICAL" : "HORIZONTAL";
      campos.stackSpacing = px(no.estilos.gap ?? no.estilos["column-gap"]) ?? 0;
      campos.stackCounterSpacing = px(no.estilos["row-gap"]) ?? 0;
      campos.stackWrap =
        no.estilos["flex-wrap"] === "wrap" ? "WRAP" : "NO_WRAP";
      campos.stackHorizontalPadding = padding(no, "left", 3);
      campos.stackVerticalPadding = padding(no, "top", 0);
      campos.stackPaddingRight = padding(no, "right", 1);
      campos.stackPaddingBottom = padding(no, "bottom", 2);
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
    const lh = px(no.estilos["line-height"]);
    campos.lineHeight = lh
      ? { value: lh, units: "PIXELS" }
      : { value: 100, units: "PERCENT" };
    campos.letterSpacing = {
      value: px(no.estilos["letter-spacing"]) ?? 0,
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

  if (!texto && no.filhos.length) {
    const padL = padding(no, "left", 3);
    const padT = padding(no, "top", 0);
    const gap = px(no.estilos.gap ?? no.estilos["column-gap"]) ?? 0;
    const linha =
      no.estilos.display === "flex" &&
      no.estilos["flex-direction"] !== "column";
    let cx = padL;
    let cy = padT;
    no.filhos.forEach((filho, i) => {
      const t = emitirNo(
        ctx,
        filho,
        meuGuid,
        i,
        cx,
        cy,
        Math.max(20, tamanho.largura - padL - padding(no, "right", 1)),
        false,
      );
      if (linha) cx += t.largura + gap;
      else cy += t.altura + gap;
    });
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
  };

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
      });
    }
    yComponente += tamanho.altura + 80;
  }

  let xTela = 640;
  for (const tela of bundle.telas) {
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

export function gerarFig(bundle: Bundle): Uint8Array {
  return escreverFig(
    SCHEMA_FIG,
    "Message",
    bundleParaMensagem(bundle),
    101,
    undefined,
    bundle.projeto.nome,
  );
}
