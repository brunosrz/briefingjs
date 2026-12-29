// Paleta capturada e seus formatos de exportação: os mesmos que o
// mercado entrega (figma-colors.json, adobe-swatch.aco,
// sketch.sketchpalette, palette.svg, palette.pdf e README.md;
// palette.jpg é opt-in porque rasterizar exige navegador).
// Tudo sai da captura real: variáveis do theme mais as cores que
// os nós da maior tela de cada rota realmente usam.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generatePdf, pdfRect, pdfText } from "../emit/pdf.js";
import type { CaptureBundle, CaptureNode, Screen } from "./model.js";

export interface CapturedColor {
  name: string;
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
  uses: number;
  // Variáveis do theme que declaram esta cor, quando houver.
  variables: string[];
}

export interface Palette {
  colors: CapturedColor[];
  gradients: string[];
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const clamp255 = (value: number): number =>
  Math.max(0, Math.min(255, Math.round(value)));

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

// Alfa com três casas: 0.5 continua 0.5, e o byte de um hex com
// alfa não vira dízima no JSON exportado.
const roundAlpha = (value: number): number =>
  Math.round(clamp01(value) * 1000) / 1000;

function parseAlpha(token: string | undefined): number {
  if (token === undefined) return 1;
  const value = token.endsWith("%")
    ? Number(token.slice(0, -1)) / 100
    : Number(token);
  return Number.isFinite(value) ? roundAlpha(value) : 1;
}

// Canal rgb(): número 0-255 ou porcentagem da escala cheia.
function parseChannel(token: string): number {
  return token.endsWith("%")
    ? clamp255((Number(token.slice(0, -1)) / 100) * 255)
    : clamp255(Number(token));
}

// Matiz CSS: graus por padrão, com turn/rad/grad quando declared.
function parseHue(token: string): number {
  if (token === "none") return 0;
  if (token.endsWith("turn")) return Number(token.slice(0, -4)) * 360;
  if (token.endsWith("rad"))
    return (Number(token.slice(0, -3)) * 180) / Math.PI;
  if (token.endsWith("grad")) return Number(token.slice(0, -4)) * 0.9;
  return Number(token.replace(/deg$/, ""));
}

function hslToRgb(hue: number, saturation: number, lightness: number) {
  const h = (((hue % 360) + 360) % 360) / 60;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs((h % 2) - 1));
  const sector: [number, number, number][] = [
    [chroma, x, 0],
    [x, chroma, 0],
    [0, chroma, x],
    [0, x, chroma],
    [x, 0, chroma],
    [chroma, 0, x],
  ];
  const [r, g, b]: [number, number, number] = sector[Math.floor(h) % 6] ?? [
    0, 0, 0,
  ];
  const offset = lightness - chroma / 2;
  return {
    r: clamp255((r + offset) * 255),
    g: clamp255((g + offset) * 255),
    b: clamp255((b + offset) * 255),
  };
}

// Interpreta a cor CSS que a captura encontra: hex (3/4/6/8),
// rgb/rgba, hsl/hsla, oklch e oklab, com alfa por "/" ou vírgula
// e canais em porcentagem. O que não reconhece volta null, nunca
// uma cor inventada.
export function parseColor(
  value: string | undefined,
): { r: number; g: number; b: number; a: number } | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  const hexMatch = text.match(/^#([0-9a-f]+)$/);
  if (hexMatch) {
    let digits = hexMatch[1] ?? "";
    if (digits.length === 3 || digits.length === 4)
      digits = [...digits].map((digit) => digit + digit).join("");
    if (digits.length === 6) digits += "ff";
    if (digits.length !== 8) return null;
    const packed = Number.parseInt(digits, 16);
    return {
      r: (packed >>> 24) & 255,
      g: (packed >>> 16) & 255,
      b: (packed >>> 8) & 255,
      a: roundAlpha((packed & 255) / 255),
    };
  }

  const fnMatch = text.match(/^([a-z]+)\((.*)\)$/);
  if (!fnMatch) return null;
  const [, fn, inner] = fnMatch;
  const [body, alphaToken] = (inner ?? "")
    .split("/")
    .map((part) => part.trim());
  const args = (body ?? "").split(/[\s,]+/).filter(Boolean);
  // Forma antiga com vírgulas: o alfa é o quarto argumento.
  const alpha =
    alphaToken !== undefined
      ? parseAlpha(alphaToken)
      : args.length > 3
        ? parseAlpha(args[3])
        : 1;

  // CSS Color 4: color(srgb r g b / a), canais 0-1 ou porcentagem.
  // Outro espaco (display-p3, rec2020) nao e sRGB: null, sem chutar
  // conversao que o navegador nao declarou.
  if (fn === "color") {
    if (args[0] !== "srgb" || args.length < 4) return null;
    const channel = (token: string): number =>
      token.endsWith("%")
        ? clamp255((Number(token.slice(0, -1)) / 100) * 255)
        : clamp255(Number(token) * 255);
    const [r, g, b] = args.slice(1, 4).map(channel);
    return { r: r ?? 0, g: g ?? 0, b: b ?? 0, a: alpha };
  }
  if (fn === "rgb" || fn === "rgba") {
    if (args.length < 3) return null;
    const [r, g, b] = args.slice(0, 3).map(parseChannel);
    return { r: r ?? 0, g: g ?? 0, b: b ?? 0, a: alpha };
  }
  if (fn === "hsl" || fn === "hsla") {
    if (args.length < 3) return null;
    const [, saturation, lightness] = args;
    if (!saturation?.endsWith("%") || !lightness?.endsWith("%")) return null;
    return {
      ...hslToRgb(
        parseHue(args[0] ?? "0"),
        clamp01(Number(saturation.slice(0, -1)) / 100),
        clamp01(Number(lightness.slice(0, -1)) / 100),
      ),
      a: alpha,
    };
  }
  if (fn === "oklch" || fn === "oklab") {
    if (args.length < 3) return null;
    const lightness = parseLightness(args[0] ?? "0");
    if (fn === "oklch") {
      const chroma = parseOklabAxis(args[1] ?? "0");
      return {
        ...oklchToRgb(lightness, chroma, parseHue(args[2] ?? "0")),
        a: alpha,
      };
    }
    return {
      ...oklabToRgb(
        lightness,
        parseOklabAxis(args[1] ?? "0"),
        parseOklabAxis(args[2] ?? "0"),
      ),
      a: alpha,
    };
  }
  return null;
}

// Luminosidade OKLCH/OKLab: porcentagem, fração 0-1, ou número
// maior que 1 lido como porcentagem (forma que theme costuma usar).
function parseLightness(token: string): number {
  if (token.endsWith("%")) return Number(token.slice(0, -1)) / 100;
  const value = Number(token);
  return value > 1 ? value / 100 : value;
}

// Eixo de croma/a/b: porcentagem é fração de 0.4, como manda o CSS.
function parseOklabAxis(token: string): number {
  return token.endsWith("%")
    ? (Number(token.slice(0, -1)) / 100) * 0.4
    : Number(token);
}

// OKLab -> sRGB pelas matrizes do Björn Ottosson, com gama sRGB e
// corte para dentro do gamute no canal final.
function oklabToRgb(lightness: number, a: number, b: number) {
  const cone = [
    lightness + 0.3963377774 * a + 0.2158037573 * b,
    lightness - 0.1055613458 * a - 0.0638541728 * b,
    lightness - 0.0894841775 * a - 1.291485548 * b,
  ].map((value) => value ** 3);
  const [l, m, s] = cone as [number, number, number];
  const linear: [number, number, number] = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const encode = (value: number): number =>
    clamp255(
      (value <= 0.0031308
        ? 12.92 * value
        : 1.055 * Math.max(value, 0) ** (1 / 2.4) - 0.055) * 255,
    );
  return { r: encode(linear[0]), g: encode(linear[1]), b: encode(linear[2]) };
}

// OKLCH (l 0-1, croma, matiz em graus) -> sRGB.
export function oklchToRgb(
  lightness: number,
  chroma: number,
  hueDegrees: number,
): { r: number; g: number; b: number } {
  const hue = (hueDegrees * Math.PI) / 180;
  return oklabToRgb(lightness, chroma * Math.cos(hue), chroma * Math.sin(hue));
}

// sRGB -> OKLab numérico; base do texto oklch() e da busca do
// vizinho Tailwind, que comparam em OKLab.
function rgbToOklab(color: { r: number; g: number; b: number }) {
  const [r, g, b] = [color.r, color.g, color.b].map((channel) => {
    const scaled = channel / 255;
    return scaled <= 0.04045
      ? scaled / 12.92
      : ((scaled + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    lightness: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

// sRGB -> texto oklch(), no formato "oklch(87.1% 0.005 286.3)".
export function rgbToOklch(color: {
  r: number;
  g: number;
  b: number;
  a?: number;
}): string {
  const { lightness, a, b } = rgbToOklab(color);
  const chroma = Math.hypot(a, b);
  let hue = (Math.atan2(b, a) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const alpha = color.a !== undefined && color.a < 1 ? ` / ${color.a}` : "";
  return (
    `oklch(${(lightness * 100).toFixed(1)}% ${chroma.toFixed(3)} ` +
    `${hue.toFixed(1)}${alpha})`
  );
}

// Paleta do Tailwind em OKLCH (família, depois tom/L%/croma/matiz
// por entrada), para achar o vizinho mais próximo em OKLab.
// São os valores públicos do theme do Tailwind, guardados compactos
// porque a tabela é grande e só serve para essa busca.
const TAILWIND_DATA = [
  "red 50/97.1/.013/17.38 100/93.6/.032/17.717 200/88.5/.062/18.334 300/80.8/.114/19.571 400/70.4/.191/22.216 500/63.7/.237/25.331 600/57.7/.245/27.325 700/50.5/.213/27.518 800/44.4/.177/26.899 900/39.6/.141/25.723 950/25.8/.092/26.042",
  "orange 50/98/.016/73.684 100/95.4/.038/75.164 200/90.1/.076/70.697 300/83.7/.128/66.29 400/75/.183/55.934 500/70.5/.213/47.604 600/64.6/.222/41.116 700/55.3/.195/38.402 800/47/.157/37.304 900/40.8/.123/38.172 950/26.6/.079/36.259",
  "amber 50/98.7/.022/95.277 100/96.2/.059/95.617 200/92.4/.12/95.746 300/87.9/.169/91.605 400/82.8/.189/84.429 500/76.9/.188/70.08 600/66.6/.179/58.318 700/55.5/.163/48.998 800/47.3/.137/46.201 900/41.4/.112/45.904 950/27.9/.077/45.635",
  "yellow 50/98.7/.026/102.212 100/97.3/.071/103.193 200/94.5/.129/101.54 300/90.5/.182/98.111 400/85.2/.199/91.936 500/79.5/.184/86.047 600/68.1/.162/75.834 700/55.4/.135/66.442 800/47.6/.114/61.907 900/42.1/.095/57.708 950/28.6/.066/53.813",
  "lime 50/98.6/.031/120.757 100/96.7/.067/122.328 200/93.8/.127/124.321 300/89.7/.196/126.665 400/84.1/.238/128.85 500/76.8/.233/130.85 600/64.8/.2/131.684 700/53.2/.157/131.589 800/45.3/.124/130.933 900/40.5/.101/131.063 950/27.4/.072/132.109",
  "green 50/98.2/.018/155.826 100/96.2/.044/156.743 200/92.5/.084/155.995 300/87.1/.15/154.449 400/79.2/.209/151.711 500/72.3/.219/149.579 600/62.7/.194/149.214 700/52.7/.154/150.069 800/44.8/.119/151.328 900/39.3/.095/152.535 950/26.6/.065/152.934",
  "emerald 50/97.9/.021/166.113 100/95/.052/163.051 200/90.5/.093/164.15 300/84.5/.143/164.978 400/76.5/.177/163.223 500/69.6/.17/162.48 600/59.6/.145/163.225 700/50.8/.118/165.612 800/43.2/.095/166.913 900/37.8/.077/168.94 950/26.2/.051/172.552",
  "teal 50/98.4/.014/180.72 100/95.3/.051/180.801 200/91/.096/180.426 300/85.5/.138/181.071 400/77.7/.152/181.912 500/70.4/.14/182.503 600/60/.118/184.704 700/51.1/.096/186.391 800/43.7/.078/188.216 900/38.6/.063/188.416 950/27.7/.046/192.524",
  "cyan 50/98.4/.019/200.873 100/95.6/.045/203.388 200/91.7/.08/205.041 300/86.5/.127/207.078 400/78.9/.154/211.53 500/71.5/.143/215.221 600/60.9/.126/221.723 700/52/.105/223.128 800/45/.085/224.283 900/39.8/.07/227.392 950/30.2/.056/229.695",
  "sky 50/97.7/.013/236.62 100/95.1/.026/236.824 200/90.1/.058/230.902 300/82.8/.111/230.318 400/74.6/.16/232.661 500/68.5/.169/237.323 600/58.8/.158/241.966 700/50/.134/242.749 800/44.3/.11/240.79 900/39.1/.09/240.876 950/29.3/.066/243.157",
  "blue 50/97/.014/254.604 100/93.2/.032/255.585 200/88.2/.059/254.128 300/80.9/.105/251.813 400/70.7/.165/254.624 500/62.3/.214/259.815 600/54.6/.245/262.881 700/48.8/.243/264.376 800/42.4/.199/265.638 900/37.9/.146/265.522 950/28.2/.091/267.935",
  "indigo 50/96.2/.018/272.314 100/93/.034/272.788 200/87/.065/274.039 300/78.5/.115/274.713 400/67.3/.182/276.935 500/58.5/.233/277.117 600/51.1/.262/276.966 700/45.7/.24/277.023 800/39.8/.195/277.366 900/35.9/.144/278.697 950/25.7/.09/281.288",
  "violet 50/96.9/.016/293.756 100/94.3/.029/294.588 200/89.4/.057/293.283 300/81.1/.111/293.571 400/70.2/.183/293.541 500/60.6/.25/292.717 600/54.1/.281/293.009 700/49.1/.27/292.581 800/43.2/.232/292.759 900/38/.189/293.745 950/28.3/.141/291.089",
  "purple 50/97.7/.014/308.299 100/94.6/.033/307.174 200/90.2/.063/306.703 300/82.7/.119/306.383 400/71.4/.203/305.504 500/62.7/.265/303.9 600/55.8/.288/302.321 700/49.6/.265/301.924 800/43.8/.218/303.724 900/38.1/.176/304.987 950/29.1/.149/302.717",
  "fuchsia 50/97.7/.017/320.058 100/95.2/.037/318.852 200/90.3/.076/319.62 300/83.3/.145/321.434 400/74/.238/322.16 500/66.7/.295/322.15 600/59.1/.293/322.896 700/51.8/.253/323.949 800/45.2/.211/324.591 900/40.1/.17/325.612 950/29.3/.136/325.661",
  "pink 50/97.1/.014/343.198 100/94.8/.028/342.258 200/89.9/.061/343.231 300/82.3/.12/346.018 400/71.8/.202/349.761 500/65.6/.241/354.308 600/59.2/.249/0.584 700/52.5/.223/3.958 800/45.9/.187/3.815 900/40.8/.153/2.432 950/28.4/.109/3.907",
  "rose 50/96.9/.015/12.422 100/94.1/.03/12.58 200/89.2/.058/10.001 300/81/.117/11.638 400/71.2/.194/13.428 500/64.5/.246/16.439 600/58.6/.253/17.585 700/51.4/.222/16.935 800/45.5/.188/13.697 900/41/.159/10.272 950/27.1/.105/12.094",
  "slate 50/98.4/.003/247.858 100/96.8/.007/247.896 200/92.9/.013/255.508 300/86.9/.022/252.894 400/70.4/.04/256.788 500/55.4/.046/257.417 600/44.6/.043/257.281 700/37.2/.044/257.287 800/27.9/.041/260.031 900/20.8/.042/265.755 950/12.9/.042/264.695",
  "gray 50/98.5/.002/247.839 100/96.7/.003/264.542 200/92.8/.006/264.531 300/87.2/.01/258.338 400/70.7/.022/261.325 500/55.1/.027/264.364 600/44.6/.03/256.802 700/37.3/.034/259.733 800/27.8/.033/256.848 900/21/.034/264.665 950/13/.028/261.692",
  "zinc 100/96.7/.001/286.375 200/92/.004/286.32 300/87.1/.006/286.286 400/70.5/.015/286.067 500/55.2/.016/285.938 600/44.2/.017/285.786 700/37/.013/285.805 800/27.4/.006/286.033 900/21/.006/285.885 950/14.1/.005/285.823",
  "stone 50/98.5/.001/106.423 100/97/.001/106.424 200/92.3/.003/48.717 300/86.9/.005/56.366 400/70.9/.01/56.259 500/55.3/.013/58.071 600/44.4/.011/73.639 700/37.4/.01/67.558 800/26.8/.007/34.298 900/21.6/.006/56.043 950/14.7/.004/49.25",
  "mauve 100/96/.003/325.6 200/92.2/.005/325.62 300/86.5/.012/325.68 400/71.1/.019/323.02 500/54.2/.034/322.5 600/43.5/.029/321.78 700/36.4/.029/323.89 800/26.3/.024/320.12 900/21.2/.019/322.12 950/14.5/.008/326",
  "olive 50/98.8/.003/106.5 100/96.6/.005/106.5 200/93/.007/106.5 300/88/.011/106.6 400/73.7/.021/106.9 500/58/.031/107.3 600/46.6/.025/107.3 700/39.4/.023/107.4 800/28.6/.016/107.4 900/22.8/.013/107.4 950/15.3/.006/107.1",
  "mist 50/98.7/.002/197.1 100/96.3/.002/197.1 200/92.5/.005/214.3 300/87.2/.007/219.6 400/72.3/.014/214.4 500/56/.021/213.5 600/45/.017/213.2 700/37.8/.015/216 800/27.5/.011/216.9 900/21.8/.008/223.9 950/14.8/.004/228.8",
  "taupe 50/98.6/.002/67.8 100/96/.002/17.2 200/92.2/.005/34.3 300/86.8/.007/39.5 400/71.4/.014/41.2 500/54.7/.021/43.1 600/43.8/.017/39.3 700/36.7/.016/35.7 800/26.8/.011/36.5 900/21.4/.009/43.1 950/14.7/.004/49.3",
];

interface TailwindEntry {
  name: string;
  lightness: number;
  a: number;
  b: number;
}

let tailwindEntries: TailwindEntry[] | null = null;

function loadTailwind(): TailwindEntry[] {
  if (tailwindEntries) return tailwindEntries;
  tailwindEntries = [];
  for (const familyLine of TAILWIND_DATA) {
    const [family, ...shades] = familyLine.split(" ");
    for (const shade of shades) {
      const [step, lightness, chroma, hue] = shade.split("/").map(Number);
      const radians = ((hue ?? 0) * Math.PI) / 180;
      tailwindEntries.push({
        name: `${family}-${step}`,
        lightness: (lightness ?? 0) / 100,
        a: (chroma ?? 0) * Math.cos(radians),
        b: (chroma ?? 0) * Math.sin(radians),
      });
    }
  }
  return tailwindEntries;
}

// Nome Tailwind mais próximo da cor, por distância em OKLab. O
// alvo é quantizado na mesma precisão do texto oklch() exportado
// (L com uma casa de %, croma com três, matiz com uma), para o
// vizinho publicado bater com o valor publicado ao lado dele.
export function nearestTailwind(color: {
  r: number;
  g: number;
  b: number;
}): string {
  const exact = rgbToOklab(color);
  const lightness = Math.round(exact.lightness * 1000) / 1000;
  const chroma = Math.round(Math.hypot(exact.a, exact.b) * 1000) / 1000;
  let hue = (Math.atan2(exact.b, exact.a) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  hue = Math.round(hue * 10) / 10;
  const radians = (hue * Math.PI) / 180;
  const target = {
    lightness,
    a: chroma * Math.cos(radians),
    b: chroma * Math.sin(radians),
  };
  let best = "";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const entry of loadTailwind()) {
    const distance =
      (target.lightness - entry.lightness) ** 2 +
      (target.a - entry.a) ** 2 +
      (target.b - entry.b) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = entry.name;
    }
  }
  return best;
}

const COLOR_PROPERTIES = [
  "color",
  "background-color",
  "border-color",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "outline-color",
  "fill",
  "stroke",
  "text-decoration-color",
  "caret-color",
];

// Cores embutidas em gradiente/sombra, em qualquer notação que o
// parseColor entende.
const EMBEDDED_COLOR =
  /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab)\([^)]*\)/gi;

function toHex(color: Rgba): string {
  const byte = (value: number): string => value.toString(16).padStart(2, "0");
  const base = `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`;
  return color.a < 1 ? `${base}${byte(clamp255(color.a * 255))}` : base;
}

// Coleta as cores únicas da captura, ordenadas por uso: primeiro
// as variáveis do theme (claro e escuro, marcando de onde veio),
// depois as cores dos nós da maior tela de cada rota — tela menor
// repetiria a mesma árvore e inflaria a count.
export function collectPalette(bundle: CaptureBundle): Palette {
  const byHex = new Map<string, CapturedColor>();
  const register = (value: string | undefined, variable?: string): void => {
    const color = parseColor(value);
    if (!color || color.a === 0) return;
    const hex = toHex(color);
    const known = byHex.get(hex);
    if (known) {
      known.uses += 1;
      if (variable && !known.variables.includes(variable))
        known.variables.push(variable);
      return;
    }
    byHex.set(hex, {
      name: "",
      ...color,
      hex,
      uses: 1,
      variables: variable ? [variable] : [],
    });
  };

  for (const theme of [bundle.theme.light, bundle.theme.dark])
    for (const [name, value] of Object.entries(theme)) register(value, name);

  const largestByRoute = new Map<string, Screen>();
  for (const screen of bundle.screens) {
    const known = largestByRoute.get(screen.route);
    if (!known || screen.size.width > known.size.width)
      largestByRoute.set(screen.route, screen);
  }

  const gradients = new Set<string>();
  // Pilha explícita em pré-ordem: árvore de DOM funda não estoura
  // a pilha de chamadas, e a ordem de visita é a do documento.
  const stack: { node: CaptureNode; insideSvg: boolean }[] = [
    ...largestByRoute.values(),
  ]
    .reverse()
    .map((screen) => ({ node: screen.root, insideSvg: false }));
  while (stack.length) {
    const { node, insideSvg } = stack.pop() as {
      node: CaptureNode;
      insideSvg: boolean;
    };
    // fill/stroke fora de SVG é o preto padrão do computed style,
    // e border-color sem borda é só o currentColor repetido: os
    // dois entrariam como cor "usada" sem ser.
    const borderStyle = node.styles["border-style"];
    const hasBorder =
      borderStyle !== undefined &&
      borderStyle !== "none" &&
      borderStyle !== "hidden";
    for (const property of COLOR_PROPERTIES) {
      if (
        (property === "fill" || property === "stroke") &&
        !insideSvg &&
        node.tag !== "svg"
      )
        continue;
      if (property.startsWith("border") && !hasBorder) continue;
      register(node.styles[property]);
    }
    const background = node.styles["background-image"];
    if (background?.includes("gradient")) {
      gradients.add(background);
      for (const match of background.matchAll(EMBEDDED_COLOR))
        register(match[0]);
    }
    const shadow = node.styles["box-shadow"];
    if (shadow)
      for (const match of shadow.matchAll(EMBEDDED_COLOR)) register(match[0]);
    const childInsideSvg = insideSvg || node.tag === "svg";
    for (let index = node.children.length - 1; index >= 0; index -= 1) {
      const child = node.children[index];
      if (child) stack.push({ node: child, insideSvg: childInsideSvg });
    }
  }

  const colors = [...byHex.values()].sort((a, b) => b.uses - a.uses);
  colors.forEach((color, index) => {
    color.name =
      `color-${String(index + 1).padStart(3, "0")}-` +
      color.hex.slice(1, 7).toUpperCase();
  });
  return { colors, gradients: [...gradients] };
}

export function figmaColorsJson(palette: Palette, source: string): string {
  const document = {
    generatedAt: new Date().toISOString(),
    source,
    colors: palette.colors.map((color) => ({
      name: color.name,
      hex: color.hex,
      rgb: { r: color.r, g: color.g, b: color.b, a: color.a },
      oklch: rgbToOklch(color),
      tailwindNearest: nearestTailwind(color),
    })),
    gradients: palette.gradients,
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function sketchPalette(palette: Palette): string {
  const unit = (channel: number): number =>
    Math.round((channel / 255) * 10000) / 10000;
  const document = {
    compatibleVersion: "2.0",
    pluginVersion: "2.21",
    colors: palette.colors.map((color) => ({
      red: unit(color.r),
      green: unit(color.g),
      blue: unit(color.b),
      alpha: color.a,
      name: color.name,
    })),
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

// .aco do Photoshop/Illustrator: seção v1 sem nome e v2 com nome
// em UTF-16BE terminado em \0; canal RGB em 16 bits (valor × 257).
export function adobeSwatch(palette: Palette): Buffer {
  const chunks: Buffer[] = [];
  for (const version of [1, 2]) {
    const header = Buffer.alloc(4);
    header.writeUInt16BE(version, 0);
    header.writeUInt16BE(palette.colors.length, 2);
    chunks.push(header);
    for (const color of palette.colors) {
      const entry = Buffer.alloc(10);
      // Espaço de cor 0 = RGB; quarto canal não usado.
      entry.writeUInt16BE(color.r * 257, 2);
      entry.writeUInt16BE(color.g * 257, 4);
      entry.writeUInt16BE(color.b * 257, 6);
      chunks.push(entry);
      if (version === 2) {
        const name = `${color.name}\0`;
        const length = Buffer.alloc(4);
        length.writeUInt32BE(name.length, 0);
        chunks.push(length, Buffer.from(name, "utf16le").swap16());
      }
    }
  }
  return Buffer.concat(chunks);
}

// Grade visual compartilhada por SVG e PDF: 6 colunas de células
// 160×120, margem 36 e cabeçalho com título e fonte.
const GRID = {
  columns: 6,
  cellWidth: 160,
  cellHeight: 120,
  margin: 36,
  top: 116,
};

function gridSize(count: number): { width: number; height: number } {
  const rows = Math.max(1, Math.ceil(count / GRID.columns));
  return {
    width: GRID.margin * 2 + GRID.columns * GRID.cellWidth,
    height: GRID.top + rows * GRID.cellHeight + 64,
  };
}

function hslOf(color: CapturedColor): { h: number; s: number; l: number } {
  const [r, g, b] = [color.r / 255, color.g / 255, color.b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };
  const delta = max - min;
  const saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === r) hue = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
  else if (max === g) hue = ((b - r) / delta + 2) * 60;
  else hue = ((r - g) / delta + 4) * 60;
  return { h: hue, s: saturation, l: lightness };
}

// Ordem de leitura da grade: cromáticas por matiz primeiro,
// neutras por luminosidade depois.
function visualOrder(colors: CapturedColor[]): CapturedColor[] {
  return colors
    .map((color) => ({ color, hsl: hslOf(color) }))
    .sort((left, right) => {
      const leftChromatic = left.hsl.s > 0.12;
      const rightChromatic = right.hsl.s > 0.12;
      if (leftChromatic !== rightChromatic) return leftChromatic ? -1 : 1;
      if (leftChromatic)
        return left.hsl.h - right.hsl.h || right.hsl.l - left.hsl.l;
      return right.hsl.l - left.hsl.l;
    })
    .map(({ color }) => color);
}

// Cor do rótulo sobre a célula: escura em cor clara, branca no resto.
function labelColor(color: CapturedColor): string {
  const luminance = (0.299 * color.r + 0.587 * color.g + 0.114 * color.b) / 255;
  return luminance > 0.55 ? "#0f172a" : "#ffffff";
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function paletteSvg(palette: Palette, source: string): string {
  const { width, height } = gridSize(palette.colors.length);
  const sans = "system-ui, sans-serif";
  const mono = "ui-monospace, Menlo, monospace";
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
      `viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#fafafa"/>`,
    `<text x="${GRID.margin}" y="64" font-family="${sans}" font-size="22" ` +
      `font-weight="700" fill="#0f172a">Color Palette</text>`,
    `<text x="${GRID.margin}" y="88" font-family="${sans}" font-size="12" ` +
      `fill="#64748b">Captured from ${escapeXml(source)} · ` +
      `${palette.colors.length} colors</text>`,
  ];
  visualOrder(palette.colors).forEach((color, index) => {
    const x = GRID.margin + (index % GRID.columns) * GRID.cellWidth;
    const y = GRID.top + Math.floor(index / GRID.columns) * GRID.cellHeight;
    const label = labelColor(color);
    const opacity = color.a < 1 ? ` fill-opacity="${color.a}"` : "";
    parts.push(
      `<rect x="${x}" y="${y}" width="${GRID.cellWidth}" ` +
        `height="${GRID.cellHeight}" fill="rgb(${color.r},${color.g},${color.b})"${opacity}/>`,
      `<text x="${x + 12}" y="${y + 22}" font-family="${sans}" font-size="10" ` +
        `font-weight="500" fill="${label}" opacity="0.7">` +
        `RGB ${color.r}, ${color.g}, ${color.b}</text>`,
      `<text x="${x + 12}" y="${y + GRID.cellHeight - 14}" ` +
        `font-family="${mono}" font-size="13" font-weight="700" ` +
        `fill="${label}">${color.hex.toUpperCase()}</text>`,
    );
  });
  parts.push(
    `<text x="${GRID.margin}" y="${height - 28}" font-family="${sans}" ` +
      `font-size="12" font-weight="700" fill="#0f172a">briefingjs</text>`,
    "</svg>",
  );
  return `${parts.join("")}\n`;
}

export function palettePdf(palette: Palette, source: string): Buffer {
  const { width, height } = gridSize(palette.colors.length);
  const unit = (hex: string) => {
    const color = parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 };
    return { r: color.r / 255, g: color.g / 255, b: color.b / 255 };
  };
  let content = pdfRect(height, 0, 0, width, height, unit("#fafafa"));
  content += pdfText(
    height,
    GRID.margin,
    64,
    22,
    unit("#0f172a"),
    "Color Palette",
  );
  content += pdfText(
    height,
    GRID.margin,
    88,
    11,
    unit("#64748b"),
    `Captured from ${source} - ${palette.colors.length} colors`,
  );
  visualOrder(palette.colors).forEach((color, index) => {
    const x = GRID.margin + (index % GRID.columns) * GRID.cellWidth;
    const y = GRID.top + Math.floor(index / GRID.columns) * GRID.cellHeight;
    const label = unit(labelColor(color));
    content += pdfRect(height, x, y, GRID.cellWidth, GRID.cellHeight, {
      r: color.r / 255,
      g: color.g / 255,
      b: color.b / 255,
    });
    content += pdfText(
      height,
      x + 12,
      y + 22,
      9,
      label,
      `RGB ${color.r}, ${color.g}, ${color.b}`,
    );
    content += pdfText(
      height,
      x + 12,
      y + GRID.cellHeight - 14,
      13,
      label,
      color.hex.toUpperCase(),
    );
  });
  content += pdfText(
    height,
    GRID.margin,
    height - 28,
    12,
    unit("#0f172a"),
    "briefingjs",
  );
  return generatePdf([{ width, height, content }]);
}

function paletteReadme(
  palette: Palette,
  source: string,
  jpgWritten: boolean,
): string {
  const lines = [
    "# Color palette export",
    "",
    `Captured from \`${source}\` via the briefingjs builder.`,
    "",
    `- **${palette.colors.length}** unique colors`,
    `- **${palette.gradients.length}** unique gradients`,
    "",
    "## Files",
    "",
    "### `palette.svg`",
    "Vector color palette grid with HEX + RGB labels. Open in any",
    "browser or Illustrator/Figma. Resolution-independent.",
    "",
    "### `palette.pdf`",
    "Vector PDF version of the palette grid. Print-ready.",
  ];
  if (jpgWritten)
    lines.push(
      "",
      "### `palette.jpg`",
      "Raster JPG of the palette (opt-in), handy for previews and",
      "sharing in Slack/Notion.",
    );
  lines.push(
    "",
    "### `figma-colors.json`",
    "JSON with all colors and gradients. Drop into Figma using a",
    'plugin like "Figma JSON to Variables", or read it manually.',
    "",
    "### `adobe-swatch.aco`",
    "Adobe Color Swatch (Photoshop/Illustrator). Load it via",
    "`Window → Swatches → menu → Load Swatches`.",
    "",
    "### `sketch.sketchpalette`",
    "Sketch palette file. With the Sketch Palettes plugin installed:",
    "`Plugins → Sketch Palettes → Load Palette`.",
    "",
  );
  return lines.join("\n");
}

// JPG é raster da grade: renderiza o SVG no Playwright, o mesmo
// navegador da captura. Sem navegador disponível, devolve false e
// quem chamou avisa — os outros formatos não dependem dele.
async function writePaletteJpg(svg: string, path: string): Promise<boolean> {
  try {
    const specifier = "playwright";
    const playwright = (await import(specifier)) as {
      chromium: {
        launch(options: { args: string[]; executablePath?: string }): Promise<{
          newPage(options: {
            viewport: { width: number; height: number };
            deviceScaleFactor: number;
          }): Promise<{
            setContent(html: string): Promise<void>;
            screenshot(options: {
              path: string;
              type: "jpeg";
              quality: number;
            }): Promise<void>;
          }>;
          close(): Promise<void>;
        }>;
      };
    };
    const size = svg.match(/width="(\d+)" height="(\d+)"/);
    const executable = process.env.BRIEFING_CHROME ?? process.env.CHROME_PATH;
    const browser = await playwright.chromium.launch({
      args: ["--no-sandbox", "--disable-gpu"],
      ...(executable ? { executablePath: executable } : {}),
    });
    try {
      const page = await browser.newPage({
        viewport: {
          width: Number(size?.[1] ?? 1032),
          height: Number(size?.[2] ?? 1150),
        },
        deviceScaleFactor: 2,
      });
      await page.setContent(
        `<!doctype html><html><body style="margin:0">${svg}</body></html>`,
      );
      await page.screenshot({ path, type: "jpeg", quality: 90 });
    } finally {
      await browser.close();
    }
    return true;
  } catch {
    return false;
  }
}

// Grava a paleta na pasta (criando se preciso) e devolve os nomes
// gravados e os avisos. O JPG só entra com opt-in explícito, e o
// README só anuncia o arquivo que realmente foi gerado.
export async function exportPalette(
  bundle: CaptureBundle,
  folder: string,
  source: string,
  options: { jpg?: boolean } = {},
): Promise<{ files: string[]; warnings: string[] }> {
  const palette = collectPalette(bundle);
  mkdirSync(folder, { recursive: true });
  const svg = paletteSvg(palette, source);
  const files: string[] = [];
  const outputs: [string, string | Buffer][] = [
    ["figma-colors.json", figmaColorsJson(palette, source)],
    ["adobe-swatch.aco", adobeSwatch(palette)],
    ["sketch.sketchpalette", sketchPalette(palette)],
    ["palette.svg", svg],
    ["palette.pdf", palettePdf(palette, source)],
  ];
  for (const [name, content] of outputs) {
    writeFileSync(join(folder, name), content);
    files.push(name);
  }
  const warnings: string[] = [];
  let jpgWritten = false;
  if (options.jpg) {
    jpgWritten = await writePaletteJpg(svg, join(folder, "palette.jpg"));
    if (jpgWritten) files.push("palette.jpg");
    else
      warnings.push(
        "palette.jpg não gerado (opt-in ligado): " +
          "Playwright/Chromium indisponível para rasterizar a grade",
      );
  }
  writeFileSync(
    join(folder, "README.md"),
    paletteReadme(palette, source, jpgWritten),
  );
  files.push("README.md");
  return { files, warnings };
}
