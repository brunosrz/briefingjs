// CSS sem navegador: parser de regras, cascata simplificada,
// variáveis de theme e intérprete das classes utilitárias do
// Tailwind mais comuns. Quando há navegador, quem manda é o
// computed style de verdade (browser.ts); isto aqui é o fallback.

import type { Estilos, Theme } from "./types.js";

export interface Regra {
  seletor: string;
  declaracoes: Estilos;
  ordem: number;
}

export function parseCss(css: string, ordemInicial = 0): Regra[] {
  const limpo = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]+;/g, "")
    .replace(/@charset[^;]+;/g, "");
  const regras: Regra[] = [];
  let ordem = ordemInicial;
  const andar = (texto: string) => {
    let i = 0;
    while (i < texto.length) {
      const abre = texto.indexOf("{", i);
      if (abre === -1) break;
      const seletor = texto.slice(i, abre).trim();
      let profundidade = 1;
      let j = abre + 1;
      while (j < texto.length && profundidade > 0) {
        if (texto[j] === "{") profundidade++;
        else if (texto[j] === "}") profundidade--;
        j++;
      }
      const corpo = texto.slice(abre + 1, j - 1);
      if (
        seletor.startsWith("@media") ||
        seletor.startsWith("@supports") ||
        seletor.startsWith("@layer")
      ) {
        andar(corpo);
      } else if (!seletor.startsWith("@") && seletor) {
        const declaracoes: Estilos = {};
        for (const parte of corpo.split(";")) {
          const sep = parte.indexOf(":");
          if (sep === -1) continue;
          const prop = parte.slice(0, sep).trim();
          const valor = parte
            .slice(sep + 1)
            .trim()
            .replace(/!important$/, "")
            .trim();
          if (prop && valor) declaracoes[prop] = valor;
        }
        for (const um of seletor.split(",")) {
          regras.push({ seletor: um.trim(), declaracoes, ordem: ordem++ });
        }
      } else if (seletor.startsWith("@theme")) {
        // Tailwind v4: @theme { --color-*: ... } vira variáveis :root.
        const declaracoes: Estilos = {};
        for (const parte of corpo.split(";")) {
          const sep = parte.indexOf(":");
          if (sep === -1) continue;
          const prop = parte.slice(0, sep).trim();
          if (prop.startsWith("--"))
            declaracoes[prop] = parte.slice(sep + 1).trim();
        }
        regras.push({ seletor: ":root", declaracoes, ordem: ordem++ });
      }
      i = j;
    }
  };
  andar(limpo);
  return regras;
}

export function extrairTheme(regras: Regra[]): Theme {
  const theme: Theme = { claro: {}, escuro: {} };
  for (const regra of regras) {
    const vars = Object.entries(regra.declaracoes).filter(([k]) =>
      k.startsWith("--"),
    );
    if (vars.length === 0) continue;
    if (regra.seletor === ":root" || regra.seletor === "html") {
      for (const [k, v] of vars) theme.claro[k] = v;
    } else if (/\.dark\b|\[data-theme=.?dark/.test(regra.seletor)) {
      for (const [k, v] of vars) theme.escuro[k] = v;
    }
  }
  return theme;
}

function resolverVars(
  valor: string,
  vars: Record<string, string>,
  profundidade = 0,
): string {
  if (profundidade > 5) return valor;
  return valor.replace(
    /var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g,
    (_, nome, reserva) => {
      const achado = vars[nome] ?? reserva ?? "";
      return resolverVars(achado.trim(), vars, profundidade + 1);
    },
  );
}

interface ElementoSimples {
  tag: string;
  classes: string[];
  id?: string;
  pai?: ElementoSimples;
}

function casaSimples(seletor: string, el: ElementoSimples): boolean {
  if (seletor === ":root") return el.tag === "html";
  if (seletor.includes(":")) return false; // pseudo: fora da cascata simples
  const partes = seletor.match(/([.#]?[\w-]+|\*|\[[^\]]+\])/g) ?? [];
  for (const parte of partes) {
    if (parte === "*") continue;
    if (parte.startsWith(".")) {
      if (!el.classes.includes(parte.slice(1))) return false;
    } else if (parte.startsWith("#")) {
      if (el.id !== parte.slice(1)) return false;
    } else if (parte.startsWith("[")) {
      return false;
    } else if (el.tag !== parte.toLowerCase()) {
      return false;
    }
  }
  return partes.length > 0;
}

function especificidade(seletor: string): number {
  const ids = (seletor.match(/#/g) ?? []).length;
  const classes = (seletor.match(/\./g) ?? []).length;
  const tags = seletor.split(/[\s>]+/).filter((p) => /^[a-z]/i.test(p)).length;
  return ids * 100 + classes * 10 + tags;
}

function casa(seletor: string, el: ElementoSimples): boolean {
  const partes = seletor.split(/\s*>\s*|\s+/).filter(Boolean);
  if (partes.length === 0 || !casaSimples(partes[partes.length - 1], el))
    return false;
  let atual: ElementoSimples | undefined = el.pai;
  for (let i = partes.length - 2; i >= 0; i--) {
    while (atual && !casaSimples(partes[i], atual)) atual = atual.pai;
    if (!atual) return false;
    atual = atual.pai;
  }
  return true;
}

// Propriedades que importam pro Figma (layout, cor, tipografia).
export const PROPRIEDADES = [
  "display",
  "flex-direction",
  "flex-wrap",
  "align-items",
  "justify-content",
  "gap",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "color",
  "background-color",
  "background-image",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "border-radius",
  "border-width",
  "border-color",
  "border-style",
  "box-shadow",
  "overflow",
];

const HERDADAS = [
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
];

export function computarEstilos(
  el: ElementoSimples,
  regras: Regra[],
  vars: Record<string, string>,
  inline: Estilos,
  paiEstilos: Estilos,
): Estilos {
  const aplicaveis = regras
    .filter((r) => casa(r.seletor, el))
    .sort(
      (a, b) =>
        especificidade(a.seletor) - especificidade(b.seletor) ||
        a.ordem - b.ordem,
    );

  const estilos: Estilos = {};
  for (const prop of HERDADAS) {
    if (paiEstilos[prop]) estilos[prop] = paiEstilos[prop];
  }
  for (const regra of aplicaveis) {
    for (const [prop, valor] of Object.entries(regra.declaracoes)) {
      if (PROPRIEDADES.includes(prop))
        estilos[prop] = resolverVars(valor, vars);
    }
  }
  // Classes utilitárias do Tailwind (quando o CSS gerado não veio na página).
  for (const classe of el.classes) {
    const decl = interpretarTailwind(classe, vars);
    if (decl)
      for (const [prop, valor] of Object.entries(decl)) estilos[prop] = valor;
  }
  for (const [prop, valor] of Object.entries(inline)) {
    if (PROPRIEDADES.includes(prop)) estilos[prop] = resolverVars(valor, vars);
  }
  return estilos;
}

// --- Tailwind: utilitárias mais comuns -> declarações ---

const CORES_PADRAO: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  transparent: "transparent",
  "slate-50": "#f8fafc",
  "slate-100": "#f1f5f9",
  "slate-500": "#64748b",
  "slate-900": "#0f172a",
  "gray-100": "#f3f4f6",
  "gray-500": "#6b7280",
  "gray-900": "#111827",
  "zinc-100": "#f4f4f5",
  "zinc-500": "#71717a",
  "zinc-900": "#18181b",
  "red-500": "#ef4444",
  "red-600": "#dc2626",
  "green-500": "#22c55e",
  "blue-500": "#3b82f6",
  "blue-600": "#2563eb",
  "amber-400": "#fbbf24",
  "amber-500": "#f59e0b",
};

function cor(nome: string, vars: Record<string, string>): string | null {
  return vars[`--color-${nome}`] ?? CORES_PADRAO[nome] ?? null;
}

function espaco(valor: string): string | null {
  if (valor === "px") return "1px";
  if (valor === "full") return "100%";
  if (valor === "auto") return "auto";
  if (valor === "0") return "0px";
  const fracao = valor.match(/^(\d+)\/(\d+)$/);
  if (fracao) return `${(Number(fracao[1]) / Number(fracao[2])) * 100}%`;
  const numero = Number(valor);
  if (!Number.isNaN(numero)) return `${numero * 4}px`;
  return null;
}

const TEXTO: Record<string, [string, string]> = {
  xs: ["12px", "16px"],
  sm: ["14px", "20px"],
  base: ["16px", "24px"],
  lg: ["18px", "28px"],
  xl: ["20px", "28px"],
  "2xl": ["24px", "32px"],
  "3xl": ["30px", "36px"],
  "4xl": ["36px", "40px"],
  "5xl": ["48px", "1"],
  "6xl": ["60px", "1"],
};

const PESO: Record<string, string> = {
  thin: "100",
  light: "300",
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  extrabold: "800",
};

const RAIO: Record<string, string> = {
  none: "0px",
  sm: "2px",
  "": "4px",
  md: "6px",
  lg: "8px",
  xl: "12px",
  "2xl": "16px",
  "3xl": "24px",
  full: "9999px",
};

export function interpretarTailwind(
  classe: string,
  vars: Record<string, string>,
): Estilos | null {
  // Variantes (hover:, md:, dark:) ficam fora da captura base.
  if (classe.includes(":")) return null;
  const arbitraria = classe.match(/^([\w-]+)-\[(.+)\]$/);
  const nome = arbitraria ? arbitraria[1] : classe;
  const valorBruto = arbitraria?.[2]?.replace(/_/g, " ");

  const fixas: Record<string, Estilos> = {
    flex: { display: "flex" },
    "inline-flex": { display: "inline-flex" },
    grid: { display: "grid" },
    block: { display: "block" },
    "inline-block": { display: "inline-block" },
    hidden: { display: "none" },
    "flex-col": { "flex-direction": "column" },
    "flex-row": { "flex-direction": "row" },
    "flex-wrap": { "flex-wrap": "wrap" },
    "items-center": { "align-items": "center" },
    "items-start": { "align-items": "flex-start" },
    "items-end": { "align-items": "flex-end" },
    "items-stretch": { "align-items": "stretch" },
    "justify-center": { "justify-content": "center" },
    "justify-between": { "justify-content": "space-between" },
    "justify-start": { "justify-content": "flex-start" },
    "justify-end": { "justify-content": "flex-end" },
    "text-center": { "text-align": "center" },
    "text-left": { "text-align": "left" },
    "text-right": { "text-align": "right" },
    uppercase: { "text-transform": "uppercase" },
    lowercase: { "text-transform": "lowercase" },
    "overflow-hidden": { overflow: "hidden" },
    "overflow-auto": { overflow: "auto" },
    border: { "border-width": "1px", "border-style": "solid" },
    "w-full": { width: "100%" },
    "h-full": { height: "100%" },
    "min-h-screen": { "min-height": "100vh" },
  };
  if (fixas[nome]) return fixas[nome];

  const m = nome.match(/^([a-z-]+)-(.+)$/);
  if (!m) return null;
  const [, prefixo, resto] = m;

  const espacamentos: Record<string, string[]> = {
    p: ["padding"],
    px: ["padding-left", "padding-right"],
    py: ["padding-top", "padding-bottom"],
    pt: ["padding-top"],
    pr: ["padding-right"],
    pb: ["padding-bottom"],
    pl: ["padding-left"],
    m: ["margin"],
    mx: ["margin-left", "margin-right"],
    my: ["margin-top", "margin-bottom"],
    mt: ["margin-top"],
    mr: ["margin-right"],
    mb: ["margin-bottom"],
    ml: ["margin-left"],
    gap: ["gap"],
    "gap-x": ["column-gap"],
    "gap-y": ["row-gap"],
    w: ["width"],
    h: ["height"],
    "min-w": ["min-width"],
    "max-w": ["max-width"],
    "min-h": ["min-height"],
    "max-h": ["max-height"],
  };
  if (espacamentos[prefixo]) {
    const medida = valorBruto ?? espaco(resto);
    if (!medida) return null;
    return Object.fromEntries(espacamentos[prefixo].map((p) => [p, medida]));
  }
  if (prefixo === "bg") {
    const c = valorBruto ?? cor(resto, vars);
    return c ? { "background-color": c } : null;
  }
  if (prefixo === "text") {
    if (TEXTO[resto])
      return { "font-size": TEXTO[resto][0], "line-height": TEXTO[resto][1] };
    const c = valorBruto ?? cor(resto, vars);
    return c ? { color: c } : null;
  }
  if (prefixo === "font" && PESO[resto]) return { "font-weight": PESO[resto] };
  if (prefixo === "rounded") {
    const r = valorBruto ?? RAIO[resto];
    return r ? { "border-radius": r } : null;
  }
  if (nome === "rounded") return { "border-radius": RAIO[""] };
  if (prefixo === "border") {
    const c = cor(resto, vars);
    if (c) return { "border-color": c };
    if (/^\d+$/.test(resto))
      return { "border-width": `${resto}px`, "border-style": "solid" };
    return null;
  }
  if (prefixo === "grid-cols" && /^\d+$/.test(resto)) {
    return { "grid-template-columns": `repeat(${resto}, minmax(0, 1fr))` };
  }
  if (prefixo === "opacity" && /^\d+$/.test(resto)) {
    return { opacity: String(Number(resto) / 100) };
  }
  if (prefixo === "leading") {
    const medida = espaco(resto);
    return medida ? { "line-height": medida } : null;
  }
  return null;
}
