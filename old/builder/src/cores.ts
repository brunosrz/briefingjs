// Exportação da paleta capturada nos formatos que o mercado usa
// (o zip do Export to Figma que o Bruno mandou é a régua):
// figma-colors.json, adobe-swatch.aco, sketch.sketchpalette,
// palette.svg, palette.pdf e README.md (palette.jpg é opt-in fora
// do núcleo: rasterizar exige navegador e não prova o .fig) — mesmos
// nomes e estrutura, gerados da captura real do builder.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gerarPdf, retanguloPdf, textoPdf } from "./pdf.js";
import type { Bundle, No } from "./types.js";

export interface CorCapturada {
  nome: string;
  r: number;
  g: number;
  b: number;
  a: number;
  hex: string;
  usos: number;
  // Variáveis do theme que declaram esta cor, quando houver.
  variaveis: string[];
}

export interface Paleta {
  cores: CorCapturada[];
  gradientes: string[];
}

const clamp255 = (v: number): number =>
  Math.max(0, Math.min(255, Math.round(v)));

export function parseCor(
  valor: string | undefined,
): { r: number; g: number; b: number; a: number } | null {
  if (!valor) return null;
  const texto = valor.trim().toLowerCase();
  if (texto === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = texto.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    let h = hex[1] ?? "";
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length === 6) h += "ff";
    if (h.length !== 8) return null;
    const n = parseInt(h, 16);
    return {
      r: (n >>> 24) & 255,
      g: (n >>> 16) & 255,
      b: (n >>> 8) & 255,
      a: Math.round(((n & 255) / 255) * 100) / 100,
    };
  }
  const rgb = texto.match(
    /^rgba?\(\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?(?:\s*[,/]\s*([\d.]+)%?)?\s*\)$/,
  );
  if (rgb) {
    const canal = (bruto: string | undefined): number =>
      clamp255(Number(bruto ?? 0));
    return {
      r: canal(rgb[1]),
      g: canal(rgb[2]),
      b: canal(rgb[3]),
      a: rgb[4] === undefined ? 1 : Math.round(Number(rgb[4]) * 100) / 100,
    };
  }
  const hsl = texto.match(
    /^hsla?\(\s*([\d.]+)(?:deg)?\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+))?\s*\)$/,
  );
  if (hsl) {
    const h = Number(hsl[1]) / 360;
    const s = Number(hsl[2]) / 100;
    const l = Number(hsl[3]) / 100;
    const f = (p: number, q: number, t: number): number => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
      r: clamp255(f(p, q, h + 1 / 3) * 255),
      g: clamp255(f(p, q, h) * 255),
      b: clamp255(f(p, q, h - 1 / 3) * 255),
      a: hsl[4] === undefined ? 1 : Number(hsl[4]),
    };
  }
  const oklch = texto.match(
    /^oklch\(\s*([\d.]+)%?\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/,
  );
  if (oklch) {
    const brutoL = Number(oklch[1]);
    const l = brutoL > 1 ? brutoL / 100 : brutoL;
    const rgbOklch = oklchParaRgb(l, Number(oklch[2]), Number(oklch[3]));
    return { ...rgbOklch, a: oklch[4] === undefined ? 1 : Number(oklch[4]) };
  }
  return null;
}

// OKLCH -> sRGB (matrizes do Björn Ottosson).
export function oklchParaRgb(
  l: number,
  c: number,
  hGraus: number,
): { r: number; g: number; b: number } {
  const h = (hGraus * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l_ ** 3;
  const m3 = m_ ** 3;
  const s3 = s_ ** 3;
  const linear = [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
  const gama = (v: number): number =>
    clamp255(
      (v <= 0.0031308
        ? 12.92 * v
        : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055) * 255,
    );
  return {
    r: gama(linear[0] ?? 0),
    g: gama(linear[1] ?? 0),
    b: gama(linear[2] ?? 0),
  };
}

// sRGB -> OKLCH, no formato do zip: oklch(87.1% 0.005 286.3).
export function rgbParaOklch(cor: {
  r: number;
  g: number;
  b: number;
  a?: number;
}): string {
  const linear = [cor.r, cor.g, cor.b].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const [r, g, b] = linear as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  const alfa = cor.a !== undefined && cor.a < 1 ? ` / ${cor.a}` : "";
  return `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${H.toFixed(1)}${alfa})`;
}

// Paleta do Tailwind (nome, L%, C, H do theme.css) pra achar o
// vizinho mais próximo em OKLab, igual ao tailwindNearest do zip.
const TAILWIND: [string, number, number, number][] = [
  ["red-50", 97.1, 0.013, 17.38],
  ["red-100", 93.6, 0.032, 17.717],
  ["red-200", 88.5, 0.062, 18.334],
  ["red-300", 80.8, 0.114, 19.571],
  ["red-400", 70.4, 0.191, 22.216],
  ["red-500", 63.7, 0.237, 25.331],
  ["red-600", 57.7, 0.245, 27.325],
  ["red-700", 50.5, 0.213, 27.518],
  ["red-800", 44.4, 0.177, 26.899],
  ["red-900", 39.6, 0.141, 25.723],
  ["red-950", 25.8, 0.092, 26.042],
  ["orange-50", 98, 0.016, 73.684],
  ["orange-100", 95.4, 0.038, 75.164],
  ["orange-200", 90.1, 0.076, 70.697],
  ["orange-300", 83.7, 0.128, 66.29],
  ["orange-400", 75, 0.183, 55.934],
  ["orange-500", 70.5, 0.213, 47.604],
  ["orange-600", 64.6, 0.222, 41.116],
  ["orange-700", 55.3, 0.195, 38.402],
  ["orange-800", 47, 0.157, 37.304],
  ["orange-900", 40.8, 0.123, 38.172],
  ["orange-950", 26.6, 0.079, 36.259],
  ["amber-50", 98.7, 0.022, 95.277],
  ["amber-100", 96.2, 0.059, 95.617],
  ["amber-200", 92.4, 0.12, 95.746],
  ["amber-300", 87.9, 0.169, 91.605],
  ["amber-400", 82.8, 0.189, 84.429],
  ["amber-500", 76.9, 0.188, 70.08],
  ["amber-600", 66.6, 0.179, 58.318],
  ["amber-700", 55.5, 0.163, 48.998],
  ["amber-800", 47.3, 0.137, 46.201],
  ["amber-900", 41.4, 0.112, 45.904],
  ["amber-950", 27.9, 0.077, 45.635],
  ["yellow-50", 98.7, 0.026, 102.212],
  ["yellow-100", 97.3, 0.071, 103.193],
  ["yellow-200", 94.5, 0.129, 101.54],
  ["yellow-300", 90.5, 0.182, 98.111],
  ["yellow-400", 85.2, 0.199, 91.936],
  ["yellow-500", 79.5, 0.184, 86.047],
  ["yellow-600", 68.1, 0.162, 75.834],
  ["yellow-700", 55.4, 0.135, 66.442],
  ["yellow-800", 47.6, 0.114, 61.907],
  ["yellow-900", 42.1, 0.095, 57.708],
  ["yellow-950", 28.6, 0.066, 53.813],
  ["lime-50", 98.6, 0.031, 120.757],
  ["lime-100", 96.7, 0.067, 122.328],
  ["lime-200", 93.8, 0.127, 124.321],
  ["lime-300", 89.7, 0.196, 126.665],
  ["lime-400", 84.1, 0.238, 128.85],
  ["lime-500", 76.8, 0.233, 130.85],
  ["lime-600", 64.8, 0.2, 131.684],
  ["lime-700", 53.2, 0.157, 131.589],
  ["lime-800", 45.3, 0.124, 130.933],
  ["lime-900", 40.5, 0.101, 131.063],
  ["lime-950", 27.4, 0.072, 132.109],
  ["green-50", 98.2, 0.018, 155.826],
  ["green-100", 96.2, 0.044, 156.743],
  ["green-200", 92.5, 0.084, 155.995],
  ["green-300", 87.1, 0.15, 154.449],
  ["green-400", 79.2, 0.209, 151.711],
  ["green-500", 72.3, 0.219, 149.579],
  ["green-600", 62.7, 0.194, 149.214],
  ["green-700", 52.7, 0.154, 150.069],
  ["green-800", 44.8, 0.119, 151.328],
  ["green-900", 39.3, 0.095, 152.535],
  ["green-950", 26.6, 0.065, 152.934],
  ["emerald-50", 97.9, 0.021, 166.113],
  ["emerald-100", 95, 0.052, 163.051],
  ["emerald-200", 90.5, 0.093, 164.15],
  ["emerald-300", 84.5, 0.143, 164.978],
  ["emerald-400", 76.5, 0.177, 163.223],
  ["emerald-500", 69.6, 0.17, 162.48],
  ["emerald-600", 59.6, 0.145, 163.225],
  ["emerald-700", 50.8, 0.118, 165.612],
  ["emerald-800", 43.2, 0.095, 166.913],
  ["emerald-900", 37.8, 0.077, 168.94],
  ["emerald-950", 26.2, 0.051, 172.552],
  ["teal-50", 98.4, 0.014, 180.72],
  ["teal-100", 95.3, 0.051, 180.801],
  ["teal-200", 91, 0.096, 180.426],
  ["teal-300", 85.5, 0.138, 181.071],
  ["teal-400", 77.7, 0.152, 181.912],
  ["teal-500", 70.4, 0.14, 182.503],
  ["teal-600", 60, 0.118, 184.704],
  ["teal-700", 51.1, 0.096, 186.391],
  ["teal-800", 43.7, 0.078, 188.216],
  ["teal-900", 38.6, 0.063, 188.416],
  ["teal-950", 27.7, 0.046, 192.524],
  ["cyan-50", 98.4, 0.019, 200.873],
  ["cyan-100", 95.6, 0.045, 203.388],
  ["cyan-200", 91.7, 0.08, 205.041],
  ["cyan-300", 86.5, 0.127, 207.078],
  ["cyan-400", 78.9, 0.154, 211.53],
  ["cyan-500", 71.5, 0.143, 215.221],
  ["cyan-600", 60.9, 0.126, 221.723],
  ["cyan-700", 52, 0.105, 223.128],
  ["cyan-800", 45, 0.085, 224.283],
  ["cyan-900", 39.8, 0.07, 227.392],
  ["cyan-950", 30.2, 0.056, 229.695],
  ["sky-50", 97.7, 0.013, 236.62],
  ["sky-100", 95.1, 0.026, 236.824],
  ["sky-200", 90.1, 0.058, 230.902],
  ["sky-300", 82.8, 0.111, 230.318],
  ["sky-400", 74.6, 0.16, 232.661],
  ["sky-500", 68.5, 0.169, 237.323],
  ["sky-600", 58.8, 0.158, 241.966],
  ["sky-700", 50, 0.134, 242.749],
  ["sky-800", 44.3, 0.11, 240.79],
  ["sky-900", 39.1, 0.09, 240.876],
  ["sky-950", 29.3, 0.066, 243.157],
  ["blue-50", 97, 0.014, 254.604],
  ["blue-100", 93.2, 0.032, 255.585],
  ["blue-200", 88.2, 0.059, 254.128],
  ["blue-300", 80.9, 0.105, 251.813],
  ["blue-400", 70.7, 0.165, 254.624],
  ["blue-500", 62.3, 0.214, 259.815],
  ["blue-600", 54.6, 0.245, 262.881],
  ["blue-700", 48.8, 0.243, 264.376],
  ["blue-800", 42.4, 0.199, 265.638],
  ["blue-900", 37.9, 0.146, 265.522],
  ["blue-950", 28.2, 0.091, 267.935],
  ["indigo-50", 96.2, 0.018, 272.314],
  ["indigo-100", 93, 0.034, 272.788],
  ["indigo-200", 87, 0.065, 274.039],
  ["indigo-300", 78.5, 0.115, 274.713],
  ["indigo-400", 67.3, 0.182, 276.935],
  ["indigo-500", 58.5, 0.233, 277.117],
  ["indigo-600", 51.1, 0.262, 276.966],
  ["indigo-700", 45.7, 0.24, 277.023],
  ["indigo-800", 39.8, 0.195, 277.366],
  ["indigo-900", 35.9, 0.144, 278.697],
  ["indigo-950", 25.7, 0.09, 281.288],
  ["violet-50", 96.9, 0.016, 293.756],
  ["violet-100", 94.3, 0.029, 294.588],
  ["violet-200", 89.4, 0.057, 293.283],
  ["violet-300", 81.1, 0.111, 293.571],
  ["violet-400", 70.2, 0.183, 293.541],
  ["violet-500", 60.6, 0.25, 292.717],
  ["violet-600", 54.1, 0.281, 293.009],
  ["violet-700", 49.1, 0.27, 292.581],
  ["violet-800", 43.2, 0.232, 292.759],
  ["violet-900", 38, 0.189, 293.745],
  ["violet-950", 28.3, 0.141, 291.089],
  ["purple-50", 97.7, 0.014, 308.299],
  ["purple-100", 94.6, 0.033, 307.174],
  ["purple-200", 90.2, 0.063, 306.703],
  ["purple-300", 82.7, 0.119, 306.383],
  ["purple-400", 71.4, 0.203, 305.504],
  ["purple-500", 62.7, 0.265, 303.9],
  ["purple-600", 55.8, 0.288, 302.321],
  ["purple-700", 49.6, 0.265, 301.924],
  ["purple-800", 43.8, 0.218, 303.724],
  ["purple-900", 38.1, 0.176, 304.987],
  ["purple-950", 29.1, 0.149, 302.717],
  ["fuchsia-50", 97.7, 0.017, 320.058],
  ["fuchsia-100", 95.2, 0.037, 318.852],
  ["fuchsia-200", 90.3, 0.076, 319.62],
  ["fuchsia-300", 83.3, 0.145, 321.434],
  ["fuchsia-400", 74, 0.238, 322.16],
  ["fuchsia-500", 66.7, 0.295, 322.15],
  ["fuchsia-600", 59.1, 0.293, 322.896],
  ["fuchsia-700", 51.8, 0.253, 323.949],
  ["fuchsia-800", 45.2, 0.211, 324.591],
  ["fuchsia-900", 40.1, 0.17, 325.612],
  ["fuchsia-950", 29.3, 0.136, 325.661],
  ["pink-50", 97.1, 0.014, 343.198],
  ["pink-100", 94.8, 0.028, 342.258],
  ["pink-200", 89.9, 0.061, 343.231],
  ["pink-300", 82.3, 0.12, 346.018],
  ["pink-400", 71.8, 0.202, 349.761],
  ["pink-500", 65.6, 0.241, 354.308],
  ["pink-600", 59.2, 0.249, 0.584],
  ["pink-700", 52.5, 0.223, 3.958],
  ["pink-800", 45.9, 0.187, 3.815],
  ["pink-900", 40.8, 0.153, 2.432],
  ["pink-950", 28.4, 0.109, 3.907],
  ["rose-50", 96.9, 0.015, 12.422],
  ["rose-100", 94.1, 0.03, 12.58],
  ["rose-200", 89.2, 0.058, 10.001],
  ["rose-300", 81, 0.117, 11.638],
  ["rose-400", 71.2, 0.194, 13.428],
  ["rose-500", 64.5, 0.246, 16.439],
  ["rose-600", 58.6, 0.253, 17.585],
  ["rose-700", 51.4, 0.222, 16.935],
  ["rose-800", 45.5, 0.188, 13.697],
  ["rose-900", 41, 0.159, 10.272],
  ["rose-950", 27.1, 0.105, 12.094],
  ["slate-50", 98.4, 0.003, 247.858],
  ["slate-100", 96.8, 0.007, 247.896],
  ["slate-200", 92.9, 0.013, 255.508],
  ["slate-300", 86.9, 0.022, 252.894],
  ["slate-400", 70.4, 0.04, 256.788],
  ["slate-500", 55.4, 0.046, 257.417],
  ["slate-600", 44.6, 0.043, 257.281],
  ["slate-700", 37.2, 0.044, 257.287],
  ["slate-800", 27.9, 0.041, 260.031],
  ["slate-900", 20.8, 0.042, 265.755],
  ["slate-950", 12.9, 0.042, 264.695],
  ["gray-50", 98.5, 0.002, 247.839],
  ["gray-100", 96.7, 0.003, 264.542],
  ["gray-200", 92.8, 0.006, 264.531],
  ["gray-300", 87.2, 0.01, 258.338],
  ["gray-400", 70.7, 0.022, 261.325],
  ["gray-500", 55.1, 0.027, 264.364],
  ["gray-600", 44.6, 0.03, 256.802],
  ["gray-700", 37.3, 0.034, 259.733],
  ["gray-800", 27.8, 0.033, 256.848],
  ["gray-900", 21, 0.034, 264.665],
  ["gray-950", 13, 0.028, 261.692],
  ["zinc-100", 96.7, 0.001, 286.375],
  ["zinc-200", 92, 0.004, 286.32],
  ["zinc-300", 87.1, 0.006, 286.286],
  ["zinc-400", 70.5, 0.015, 286.067],
  ["zinc-500", 55.2, 0.016, 285.938],
  ["zinc-600", 44.2, 0.017, 285.786],
  ["zinc-700", 37, 0.013, 285.805],
  ["zinc-800", 27.4, 0.006, 286.033],
  ["zinc-900", 21, 0.006, 285.885],
  ["zinc-950", 14.1, 0.005, 285.823],
  ["stone-50", 98.5, 0.001, 106.423],
  ["stone-100", 97, 0.001, 106.424],
  ["stone-200", 92.3, 0.003, 48.717],
  ["stone-300", 86.9, 0.005, 56.366],
  ["stone-400", 70.9, 0.01, 56.259],
  ["stone-500", 55.3, 0.013, 58.071],
  ["stone-600", 44.4, 0.011, 73.639],
  ["stone-700", 37.4, 0.01, 67.558],
  ["stone-800", 26.8, 0.007, 34.298],
  ["stone-900", 21.6, 0.006, 56.043],
  ["stone-950", 14.7, 0.004, 49.25],
  ["mauve-100", 96, 0.003, 325.6],
  ["mauve-200", 92.2, 0.005, 325.62],
  ["mauve-300", 86.5, 0.012, 325.68],
  ["mauve-400", 71.1, 0.019, 323.02],
  ["mauve-500", 54.2, 0.034, 322.5],
  ["mauve-600", 43.5, 0.029, 321.78],
  ["mauve-700", 36.4, 0.029, 323.89],
  ["mauve-800", 26.3, 0.024, 320.12],
  ["mauve-900", 21.2, 0.019, 322.12],
  ["mauve-950", 14.5, 0.008, 326],
  ["olive-50", 98.8, 0.003, 106.5],
  ["olive-100", 96.6, 0.005, 106.5],
  ["olive-200", 93, 0.007, 106.5],
  ["olive-300", 88, 0.011, 106.6],
  ["olive-400", 73.7, 0.021, 106.9],
  ["olive-500", 58, 0.031, 107.3],
  ["olive-600", 46.6, 0.025, 107.3],
  ["olive-700", 39.4, 0.023, 107.4],
  ["olive-800", 28.6, 0.016, 107.4],
  ["olive-900", 22.8, 0.013, 107.4],
  ["olive-950", 15.3, 0.006, 107.1],
  ["mist-50", 98.7, 0.002, 197.1],
  ["mist-100", 96.3, 0.002, 197.1],
  ["mist-200", 92.5, 0.005, 214.3],
  ["mist-300", 87.2, 0.007, 219.6],
  ["mist-400", 72.3, 0.014, 214.4],
  ["mist-500", 56, 0.021, 213.5],
  ["mist-600", 45, 0.017, 213.2],
  ["mist-700", 37.8, 0.015, 216],
  ["mist-800", 27.5, 0.011, 216.9],
  ["mist-900", 21.8, 0.008, 223.9],
  ["mist-950", 14.8, 0.004, 228.8],
  ["taupe-50", 98.6, 0.002, 67.8],
  ["taupe-100", 96, 0.002, 17.2],
  ["taupe-200", 92.2, 0.005, 34.3],
  ["taupe-300", 86.8, 0.007, 39.5],
  ["taupe-400", 71.4, 0.014, 41.2],
  ["taupe-500", 54.7, 0.021, 43.1],
  ["taupe-600", 43.8, 0.017, 39.3],
  ["taupe-700", 36.7, 0.016, 35.7],
  ["taupe-800", 26.8, 0.011, 36.5],
  ["taupe-900", 21.4, 0.009, 43.1],
  ["taupe-950", 14.7, 0.004, 49.3],
];

export function tailwindMaisProximo(cor: {
  r: number;
  g: number;
  b: number;
}): string {
  const alvo = rgbParaOklch(cor).match(/oklch\(([\d.]+)% ([\d.]+) ([\d.]+)/);
  const l = Number(alvo?.[1] ?? 0) / 100;
  const c = Number(alvo?.[2] ?? 0);
  const h = (Number(alvo?.[3] ?? 0) * Math.PI) / 180;
  const ax = c * Math.cos(h);
  const ay = c * Math.sin(h);
  let melhor = "";
  let menor = Infinity;
  for (const [nome, tl, tc, th] of TAILWIND) {
    const rad = (th * Math.PI) / 180;
    const d =
      (l - tl / 100) ** 2 +
      (ax - tc * Math.cos(rad)) ** 2 +
      (ay - tc * Math.sin(rad)) ** 2;
    if (d < menor) {
      menor = d;
      melhor = nome;
    }
  }
  return melhor;
}

const PROPRIEDADES_COR = [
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

function hexDe(cor: { r: number; g: number; b: number; a: number }): string {
  const parte = (v: number): string => v.toString(16).padStart(2, "0");
  const base = `#${parte(cor.r)}${parte(cor.g)}${parte(cor.b)}`;
  return cor.a < 1 ? `${base}${parte(clamp255(cor.a * 255))}` : base;
}

// Coleta as cores únicas da captura: variáveis do theme (claro e
// escuro) + cores usadas nos nós da maior tela de cada rota,
// ordenadas por uso. Gradientes vêm do background-image.
export function coletarPaleta(bundle: Bundle): Paleta {
  const porHex = new Map<string, CorCapturada>();
  const registrar = (valor: string | undefined, variavel?: string): void => {
    const cor = parseCor(valor);
    if (!cor || cor.a === 0) return;
    const hex = hexDe(cor);
    const existente = porHex.get(hex);
    if (existente) {
      existente.usos += 1;
      if (variavel && !existente.variaveis.includes(variavel))
        existente.variaveis.push(variavel);
    } else {
      porHex.set(hex, {
        nome: "",
        ...cor,
        hex,
        usos: 1,
        variaveis: variavel ? [variavel] : [],
      });
    }
  };
  for (const [nome, valor] of Object.entries(bundle.theme.claro))
    registrar(valor, nome);
  for (const [nome, valor] of Object.entries(bundle.theme.escuro))
    registrar(valor, nome);

  const gradientes = new Set<string>();
  const maiorPorRota = [...new Set(bundle.telas.map((t) => t.rota))].map(
    (rota) =>
      bundle.telas
        .filter((t) => t.rota === rota)
        .reduce((a, b) => (b.tamanho.largura > a.tamanho.largura ? b : a)),
  );
  const andar = (no: No, dentroSvg = false): void => {
    // fill/stroke computed é preto default em tudo que não é SVG;
    // border-color sem borda é só o currentColor repetido.
    const temBorda =
      no.estilos["border-style"] &&
      !["none", "hidden"].includes(no.estilos["border-style"]);
    for (const prop of PROPRIEDADES_COR) {
      if (
        (prop === "fill" || prop === "stroke") &&
        !dentroSvg &&
        no.tag !== "svg"
      )
        continue;
      if (prop.startsWith("border") && !temBorda) continue;
      registrar(no.estilos[prop]);
    }
    const fundo = no.estilos["background-image"];
    if (fundo?.includes("gradient")) {
      gradientes.add(fundo);
      for (const trecho of fundo.matchAll(/#[0-9a-f]{3,8}|rgba?\([^)]+\)/gi))
        registrar(trecho[0]);
    }
    const sombra = no.estilos["box-shadow"];
    if (sombra)
      for (const trecho of sombra.matchAll(/#[0-9a-f]{3,8}|rgba?\([^)]+\)/gi))
        registrar(trecho[0]);
    for (const filho of no.filhos) andar(filho, dentroSvg || no.tag === "svg");
  };
  for (const tela of maiorPorRota) if (tela) andar(tela.raiz);

  const cores = [...porHex.values()].sort((a, b) => b.usos - a.usos);
  cores.forEach((cor, i) => {
    cor.nome = `color-${String(i + 1).padStart(3, "0")}-${cor.hex
      .slice(1, 7)
      .toUpperCase()}`;
  });
  return { cores, gradientes: [...gradientes] };
}

export function figmaColorsJson(paleta: Paleta, fonte: string): string {
  return `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      source: fonte,
      colors: paleta.cores.map((cor) => ({
        name: cor.nome,
        hex: cor.hex,
        rgb: { r: cor.r, g: cor.g, b: cor.b, a: cor.a },
        oklch: rgbParaOklch(cor),
        tailwindNearest: tailwindMaisProximo(cor),
      })),
      gradients: paleta.gradientes,
    },
    null,
    2,
  )}\n`;
}

export function sketchPalette(paleta: Paleta): string {
  const canal = (v: number): number => Math.round((v / 255) * 10000) / 10000;
  return `${JSON.stringify(
    {
      compatibleVersion: "2.0",
      pluginVersion: "2.21",
      colors: paleta.cores.map((cor) => ({
        red: canal(cor.r),
        green: canal(cor.g),
        blue: canal(cor.b),
        alpha: cor.a,
        name: cor.nome,
      })),
    },
    null,
    2,
  )}\n`;
}

// .aco: seção v1 (sem nome) + v2 (nome UTF-16BE com \0), RGB em
// 16 bits por canal (valor * 257), igual ao arquivo do zip.
export function adobeSwatch(paleta: Paleta): Buffer {
  const partes: Buffer[] = [];
  for (const versao of [1, 2]) {
    const cabecalho = Buffer.alloc(4);
    cabecalho.writeUInt16BE(versao, 0);
    cabecalho.writeUInt16BE(paleta.cores.length, 2);
    partes.push(cabecalho);
    for (const cor of paleta.cores) {
      const entrada = Buffer.alloc(10);
      entrada.writeUInt16BE(0, 0); // espaço de cor RGB
      entrada.writeUInt16BE(cor.r * 257, 2);
      entrada.writeUInt16BE(cor.g * 257, 4);
      entrada.writeUInt16BE(cor.b * 257, 6);
      entrada.writeUInt16BE(0, 8);
      partes.push(entrada);
      if (versao === 2) {
        const nome = `${cor.nome}\0`;
        const tamanho = Buffer.alloc(4);
        tamanho.writeUInt32BE(nome.length, 0);
        partes.push(tamanho, Buffer.from(nome, "utf16le").swap16());
      }
    }
  }
  return Buffer.concat(partes);
}

// Grade da paleta (SVG e PDF compartilham o layout do zip:
// 6 colunas de 160x120, margem 36, cabeçalho com título/fonte).
const COLUNAS = 6;
const CELULA_L = 160;
const CELULA_A = 120;
const MARGEM = 36;
const TOPO_GRADE = 116;

function dimensoesPaleta(quantidade: number): {
  largura: number;
  altura: number;
} {
  const linhas = Math.max(1, Math.ceil(quantidade / COLUNAS));
  return {
    largura: MARGEM * 2 + COLUNAS * CELULA_L,
    altura: TOPO_GRADE + linhas * CELULA_A + 64,
  };
}

// Cromáticas primeiro (por matiz), neutras depois (por luz) —
// é a ordem visual do palette.svg do zip.
function ordemVisual(cores: CorCapturada[]): CorCapturada[] {
  const hsl = (cor: CorCapturada): { h: number; s: number; l: number } => {
    const r = cor.r / 255;
    const g = cor.g / 255;
    const b = cor.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return { h, s, l };
  };
  return [...cores].sort((a, b) => {
    const ha = hsl(a);
    const hb = hsl(b);
    const cromaticaA = ha.s > 0.12;
    const cromaticaB = hb.s > 0.12;
    if (cromaticaA !== cromaticaB) return cromaticaA ? -1 : 1;
    if (cromaticaA) return ha.h - hb.h || hb.l - ha.l;
    return hb.l - ha.l;
  });
}

function textoSobre(cor: CorCapturada): string {
  const luminancia = (0.299 * cor.r + 0.587 * cor.g + 0.114 * cor.b) / 255;
  return luminancia > 0.55 ? "#0f172a" : "#ffffff";
}

export function paletteSvg(paleta: Paleta, fonte: string): string {
  const { largura, altura } = dimensoesPaleta(paleta.cores.length);
  const fonteSans = "Inter, system-ui, sans-serif";
  const fonteMono = "'SF Mono', ui-monospace, Menlo, monospace";
  let svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" ` +
    `viewBox="0 0 ${largura} ${altura}">` +
    `<rect width="${largura}" height="${altura}" fill="#fafafa"/>` +
    `<text x="${MARGEM}" y="64" font-family="${fonteSans}" font-size="22" font-weight="700" fill="#0f172a">Color Palette</text>` +
    `<text x="${MARGEM}" y="88" font-family="${fonteSans}" font-size="12" fill="#64748b">` +
    `Captured from ${fonte} · ${paleta.cores.length} colors</text>`;
  ordemVisual(paleta.cores).forEach((cor, i) => {
    const x = MARGEM + (i % COLUNAS) * CELULA_L;
    const y = TOPO_GRADE + Math.floor(i / COLUNAS) * CELULA_A;
    const texto = textoSobre(cor);
    svg +=
      `<rect x="${x}" y="${y}" width="${CELULA_L}" height="${CELULA_A}" ` +
      `fill="rgb(${cor.r},${cor.g},${cor.b})"${cor.a < 1 ? ` fill-opacity="${cor.a}"` : ""}/>` +
      `<text x="${x + 12}" y="${y + 22}" font-family="${fonteSans}" font-size="10" ` +
      `font-weight="500" fill="${texto}" opacity="0.7">RGB ${cor.r}, ${cor.g}, ${cor.b}</text>` +
      `<text x="${x + 12}" y="${y + CELULA_A - 14}" font-family="${fonteMono}" font-size="13" ` +
      `font-weight="700" fill="${texto}">${cor.hex.toUpperCase()}</text>`;
  });
  svg +=
    `<text x="${MARGEM}" y="${altura - 28}" font-family="${fonteSans}" font-size="12" ` +
    `font-weight="700" fill="#0f172a">briefingjs</text></svg>\n`;
  return svg;
}

export function palettePdf(paleta: Paleta, fonte: string): Buffer {
  const { largura, altura } = dimensoesPaleta(paleta.cores.length);
  const rgb = (hex: string): { r: number; g: number; b: number } => {
    const cor = parseCor(hex) ?? { r: 0, g: 0, b: 0, a: 1 };
    return { r: cor.r / 255, g: cor.g / 255, b: cor.b / 255 };
  };
  let conteudo = retanguloPdf(altura, 0, 0, largura, altura, rgb("#fafafa"));
  conteudo += textoPdf(altura, MARGEM, 64, 22, rgb("#0f172a"), "Color Palette");
  conteudo += textoPdf(
    altura,
    MARGEM,
    88,
    11,
    rgb("#64748b"),
    `Captured from ${fonte} - ${paleta.cores.length} colors`,
  );
  ordemVisual(paleta.cores).forEach((cor, i) => {
    const x = MARGEM + (i % COLUNAS) * CELULA_L;
    const y = TOPO_GRADE + Math.floor(i / COLUNAS) * CELULA_A;
    const texto = rgb(textoSobre(cor));
    conteudo += retanguloPdf(altura, x, y, CELULA_L, CELULA_A, {
      r: cor.r / 255,
      g: cor.g / 255,
      b: cor.b / 255,
    });
    conteudo += textoPdf(
      altura,
      x + 12,
      y + 22,
      9,
      texto,
      `RGB ${cor.r}, ${cor.g}, ${cor.b}`,
    );
    conteudo += textoPdf(
      altura,
      x + 12,
      y + CELULA_A - 14,
      13,
      texto,
      cor.hex.toUpperCase(),
    );
  });
  conteudo += textoPdf(
    altura,
    MARGEM,
    altura - 28,
    12,
    rgb("#0f172a"),
    "briefingjs",
  );
  return gerarPdf([{ largura, altura, conteudo }]);
}

function readmePaleta(
  paleta: Paleta,
  fonte: string,
  jpgGerado: boolean,
): string {
  return `# Color palette export

Captured from \`${fonte}\` via the briefingjs builder.

- **${paleta.cores.length}** unique colors
- **${paleta.gradientes.length}** unique gradients

## Files

### \`palette.svg\`
A printable, vector-based color palette grid with HEX + RGB labels.
Open in any browser or Illustrator/Figma. Resolution-independent.

### \`palette.pdf\`
Vector PDF version of the palette grid. Print-ready.
${
  jpgGerado
    ? `
### \`palette.jpg\`
Raster JPG of the palette (opt-in) — handy for previews, Slack/Notion sharing.
`
    : ""
}
### \`figma-colors.json\`
JSON with all colors and gradients. Drop into Figma using a plugin like
"Figma JSON to Variables" or read manually.

### \`adobe-swatch.aco\`
Adobe Color Swatch (Photoshop/Illustrator). Open via
\`Window → Swatches → ⛗ menu → Load Swatches\`.

### \`sketch.sketchpalette\`
Sketch palette file. Install the [Sketch Palettes plugin](https://github.com/andrewfiorillo/sketch-palettes) then:
\`Plugins → Sketch Palettes → Load Palette\`.
`;
}

// JPG é raster da grade: renderiza o SVG no Playwright (o mesmo
// navegador da captura). Sem Playwright, avisa e pula — os outros
// formatos não dependem dele.
async function paletteJpg(svg: string, caminho: string): Promise<boolean> {
  try {
    const especificacao = "playwright";
    const modulo = (await import(especificacao)) as {
      chromium: {
        launch(opcoes: { args: string[]; executablePath?: string }): Promise<{
          newPage(opcoes: {
            viewport: { width: number; height: number };
            deviceScaleFactor: number;
          }): Promise<{
            setContent(html: string): Promise<void>;
            screenshot(opcoes: {
              path: string;
              type: "jpeg";
              quality: number;
            }): Promise<void>;
          }>;
          close(): Promise<void>;
        }>;
      };
    };
    const dimensoes = svg.match(/width="(\d+)" height="(\d+)"/);
    const largura = Number(dimensoes?.[1] ?? 1032);
    const altura = Number(dimensoes?.[2] ?? 1150);
    const executavel = process.env.BRIEFING_CHROME ?? process.env.CHROME_PATH;
    const navegador = await modulo.chromium.launch({
      args: ["--no-sandbox", "--disable-gpu"],
      ...(executavel ? { executablePath: executavel } : {}),
    });
    try {
      const pagina = await navegador.newPage({
        viewport: { width: largura, height: altura },
        deviceScaleFactor: 2,
      });
      await pagina.setContent(
        `<!doctype html><html><body style="margin:0">${svg}</body></html>`,
      );
      await pagina.screenshot({ path: caminho, type: "jpeg", quality: 90 });
    } finally {
      await navegador.close();
    }
    return true;
  } catch {
    return false;
  }
}

export async function exportarPaleta(
  bundle: Bundle,
  pasta: string,
  fonte: string,
  opcoes: { jpg?: boolean } = {},
): Promise<{ arquivos: string[]; avisos: string[] }> {
  const paleta = coletarPaleta(bundle);
  mkdirSync(pasta, { recursive: true });
  const svg = paletteSvg(paleta, fonte);
  const arquivos: [string, string | Buffer][] = [
    ["figma-colors.json", figmaColorsJson(paleta, fonte)],
    ["adobe-swatch.aco", adobeSwatch(paleta)],
    ["sketch.sketchpalette", sketchPalette(paleta)],
    ["palette.svg", svg],
    ["palette.pdf", palettePdf(paleta, fonte)],
  ];
  const gravados: string[] = [];
  for (const [nome, conteudo] of arquivos) {
    writeFileSync(join(pasta, nome), conteudo);
    gravados.push(nome);
  }
  const avisos: string[] = [];
  // JPG fora do núcleo: só com opt-in explícito, e o README só
  // anuncia o arquivo que realmente foi gerado.
  let jpgGerado = false;
  if (opcoes.jpg) {
    if (await paletteJpg(svg, join(pasta, "palette.jpg"))) {
      gravados.push("palette.jpg");
      jpgGerado = true;
    } else
      avisos.push(
        "palette.jpg não gerado (opt-in ligado): Playwright/Chromium indisponível pra rasterizar a grade",
      );
  }
  writeFileSync(
    join(pasta, "README.md"),
    readmePaleta(paleta, fonte, jpgGerado),
  );
  gravados.push("README.md");
  return { arquivos: gravados, avisos };
}
