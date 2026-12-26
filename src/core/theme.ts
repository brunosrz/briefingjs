// Theme como entidade: tokens com origem, uso e modos — não um saco
// de variáveis contadas. A sanidade não é teto mágico: a contagem
// precisa bater com o declarado na fonte (CSS do projeto), com
// dedupe por nome e com uso real nos nós. 1269/1269 sem origem
// comprovada e sem uso reprova com explicação (issue #4).
// Tipos estruturais locais: contracts.ts nasce em paralelo; aqui
// aceitamos qualquer objeto compatível (bundle antigo, grafo, gabarito).

export type TokenOrigin = "project" | "library" | "untokenized";
export type ThemeMode = "light" | "dark";

export interface ThemeToken {
  name: string;
  valueLight: string | null;
  valueDark: string | null;
  origin: TokenOrigin;
  uses: number;
  modes: ThemeMode[];
  originKnown: boolean;
  originEvidence: string;
}

export interface ThemeCounts {
  total: number;
  project: number;
  library: number;
  untokenized: number;
  light: number;
  dark: number;
  used: number;
  unused: number;
  declaredProject: number | null;
  declaredLibrary: number | null;
  /** Variáveis de biblioteca separadas na captura (fora do theme,
   * contadas com evidência) — não confundir com `library`, que é
   * biblioteca que entrou no theme e reprova a sanidade. */
  librarySeparated: number;
}

export interface ThemeSanity {
  ok: boolean;
  problems: string[];
  limitations: string[];
}

export interface ThemeEntity {
  tokens: ThemeToken[];
  counts: ThemeCounts;
  sanity: ThemeSanity;
}

export interface CssSource {
  path?: string;
  css: string;
  origin?: "project" | "library";
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const strMap = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (isObj(v))
    for (const [k, val] of Object.entries(v))
      if (typeof val === "string") out[k] = val;
  return out;
};

/** Declarações --nome: valor, separando escuro (.dark,
 * [data-theme=dark], prefers-color-scheme: dark) do claro. */
export function parseCssVariables(css: string): {
  light: Record<string, string>;
  dark: Record<string, string>;
} {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let i = 0;
  while (i < limpo.length) {
    const abre = limpo.indexOf("{", i);
    if (abre < 0) break;
    const seletor = limpo.slice(i, abre).trim();
    let prof = 1;
    let j = abre + 1;
    while (j < limpo.length && prof > 0) {
      if (limpo[j] === "{") prof++;
      else if (limpo[j] === "}") prof--;
      j++;
    }
    const corpo = limpo.slice(abre + 1, j - 1);
    i = j;
    // CSS buildado passado como fonte: @layer theme/properties é
    // gerada por biblioteca (Tailwind) e não conta como declaração
    // do projeto; @theme na fonte conta (quem declarou foi o projeto).
    if (/^@layer\s+(theme|properties)\b/.test(seletor)) continue;
    const escuro =
      /\.dark\b|data-theme\s*=\s*["']?dark|data-tema\s*=\s*["']?escuro|prefers-color-scheme\s*:\s*dark/.test(
        seletor,
      );
    if (corpo.includes("{")) {
      const internos = parseCssVariables(corpo);
      Object.assign(escuro ? dark : light, internos.light);
      Object.assign(dark, internos.dark);
      continue;
    }
    for (const m of corpo.matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g))
      if (m[1] && m[2]?.trim())
        (escuro ? dark : light)[m[1]] = m[2].trim();
  }
  return { light, dark };
}

function inferOrigin(src: CssSource): "project" | "library" {
  if (src.origin) return src.origin;
  return /(^|\/)node_modules\//.test((src.path ?? "").replace(/\\/g, "/"))
    ? "library"
    : "project";
}

export function normalizeColor(value: string): string | null {
  const v = value.trim().toLowerCase();
  const hex = v.match(/^#([0-9a-f]{3,8})$/);
  if (hex?.[1]) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
    if (h.length === 8 && h.endsWith("ff")) h = h.slice(0, 6);
    return `#${h}`;
  }
  const rgb = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,/\s]+([\d.]+%?))?\s*\)$/);
  if (rgb) {
    const parte = (n: string | undefined) =>
      Math.max(0, Math.min(255, Number(n ?? 0))).toString(16).padStart(2, "0");
    const base = `#${parte(rgb[1])}${parte(rgb[2])}${parte(rgb[3])}`;
    const a = rgb[4];
    if (a && a !== "1" && a !== "100%") {
      const alfa = a.endsWith("%") ? Number(a.slice(0, -1)) / 100 : Number(a);
      return `${base}${parte(String(Math.round(alfa * 255)))}`;
    }
    return base;
  }
  return null;
}

/** Referências var(--x) e cores literais nos estilos de qualquer
 * formato conhecido (telas/raiz/filhos; nodes/children; entities). */
function collectUsage(input: unknown): {
  varUses: Map<string, number>;
  literalColors: Map<string, number>;
} {
  const varUses = new Map<string, number>();
  const literalColors = new Map<string, number>();
  const seen = new Set<unknown>();
  const walk = (v: unknown, inStyles: boolean) => {
    if ((!isObj(v) && !Array.isArray(v)) || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) walk(item, false);
      return;
    }
    for (const [k, val] of Object.entries(v)) {
      const styles = k === "estilos" || k === "style" || k === "styles";
      if (typeof val === "string" && (inStyles || styles)) {
        for (const m of val.matchAll(/var\(\s*(--[\w-]+)/g))
          if (m[1]) varUses.set(m[1], (varUses.get(m[1]) ?? 0) + 1);
        if (
          /^(color|background|background-color|border.*color|fill|stroke|outline-color)$/.test(k) &&
          !val.includes("var(")
        ) {
          const cor = normalizeColor(val);
          if (cor) literalColors.set(cor, (literalColors.get(cor) ?? 0) + 1);
        }
      } else walk(val, styles);
    }
  };
  walk(input, false);
  return { varUses, literalColors };
}

// Namespace de biblioteca reconhecível sem fonte: Tailwind,
// Monaco, Radix. Token de projeto não nasce nesses namespaces.
const LIBRARY_PREFIX = /^--(tw|vscode|monaco|radix)-/;

function rawTheme(input: unknown): {
  light: Record<string, string>;
  dark: Record<string, string>;
  preset: ThemeToken[] | null;
  origens: Record<string, string>;
  bibliotecaVars: string[];
} {
  const root = isObj(input) ? input : {};
  const theme = isObj(root.theme) ? root.theme : root;
  if (Array.isArray(theme.tokens)) {
    const preset: ThemeToken[] = [];
    for (const t of theme.tokens) {
      if (!isObj(t) || typeof t.name !== "string") continue;
      const valueLight =
        typeof t.valueLight === "string" ? t.valueLight
        : typeof t.value === "string" && t.mode !== "dark" ? t.value : null;
      const valueDark =
        typeof t.valueDark === "string" ? t.valueDark
        : typeof t.value === "string" && t.mode === "dark" ? t.value : null;
      preset.push({
        name: t.name,
        valueLight,
        valueDark,
        origin: t.origin === "library" || t.origin === "untokenized" ? t.origin : "project",
        uses: typeof t.uses === "number" ? t.uses : 0,
        modes: [
          ...(valueLight !== null ? (["light"] as const) : []),
          ...(valueDark !== null ? (["dark"] as const) : []),
        ],
        originKnown: t.originKnown === true || typeof t.origin === "string",
        originEvidence:
          typeof t.originEvidence === "string" ? t.originEvidence : "origem declarada na entrada",
      });
    }
    return { light: {}, dark: {}, preset, origens: {}, bibliotecaVars: [] };
  }
  return {
    light: strMap(theme.claro ?? theme.light),
    dark: strMap(theme.escuro ?? theme.dark),
    preset: null,
    origens: strMap(theme.origens),
    bibliotecaVars: Array.isArray(theme.bibliotecaVars)
      ? theme.bibliotecaVars.filter((v): v is string => typeof v === "string")
      : [],
  };
}

/**
 * Monta a entidade theme do bundle/grafo + CSS fonte.
 * Com CSS: declarado no projeto = project; só em biblioteca, ou no
 * bundle e ausente de todo CSS fornecido = library (contaminação
 * presumida, com evidência). Sem CSS: presumido project,
 * originKnown=false — a sanidade decide se basta (não basta pra
 * 1269 sem uso). Cor literal sem var() vira token untokenized.
 */
export function buildTheme(input: unknown, cssSources?: CssSource[] | string): ThemeEntity {
  const sources: CssSource[] =
    typeof cssSources === "string" ? [{ css: cssSources, origin: "project" }] : (cssSources ?? []);
  const declared = {
    project: { light: {} as Record<string, string>, dark: {} as Record<string, string> },
    library: { light: {} as Record<string, string>, dark: {} as Record<string, string> },
  };
  for (const src of sources) {
    const vars = parseCssVariables(src.css);
    const bucket = declared[inferOrigin(src)];
    Object.assign(bucket.light, vars.light);
    Object.assign(bucket.dark, vars.dark);
  }
  const hasSource = sources.length > 0;
  const { light, dark, preset, origens, bibliotecaVars } = rawTheme(input);
  const { varUses, literalColors } = collectUsage(input);
  const tokens: ThemeToken[] = [];

  if (preset) {
    const porNome = new Map<string, ThemeToken>();
    for (const t of preset) {
      const existente = porNome.get(t.name);
      if (!existente) {
        porNome.set(t.name, { ...t, uses: Math.max(t.uses, varUses.get(t.name) ?? 0) });
        continue;
      }
      existente.valueLight ??= t.valueLight;
      existente.valueDark ??= t.valueDark;
      existente.uses = Math.max(existente.uses, t.uses);
      existente.modes = [
        ...(existente.valueLight !== null ? (["light"] as const) : []),
        ...(existente.valueDark !== null ? (["dark"] as const) : []),
      ];
    }
    tokens.push(...porNome.values());
  } else {
    const names = new Set([
      ...Object.keys(light),
      ...Object.keys(dark),
      ...Object.keys(declared.project.light),
      ...Object.keys(declared.project.dark),
    ]);
    for (const name of [...names].sort()) {
      const inProject = name in declared.project.light || name in declared.project.dark;
      const inLibrary = name in declared.library.light || name in declared.library.dark;
      const valueLight = light[name] ?? declared.project.light[name] ?? declared.library.light[name] ?? null;
      const valueDark = dark[name] ?? declared.project.dark[name] ?? declared.library.dark[name] ?? null;
      let origin: TokenOrigin, originKnown: boolean, originEvidence: string;
      if (LIBRARY_PREFIX.test(name) && !inProject) {
        origin = "library"; originKnown = true;
        originEvidence = "namespace de biblioteca (Tailwind/Monaco/Radix) dentro do theme";
      } else if (origens[name] && !hasSource) {
        origin = "project"; originKnown = true;
        originEvidence = origens[name];
      } else if (!hasSource) {
        origin = "project"; originKnown = false;
        originEvidence = "sem CSS fonte fornecido: origem presumida do bundle, não comprovada";
      } else if (inProject) {
        origin = "project"; originKnown = true;
        originEvidence = "declarado no CSS fonte do projeto";
      } else if (inLibrary) {
        origin = "library"; originKnown = true;
        originEvidence = "declarado apenas em CSS de biblioteca";
      } else {
        origin = "library"; originKnown = true;
        originEvidence = "presente no bundle e ausente de todo CSS fonte fornecido (contaminação presumida)";
      }
      tokens.push({
        name, valueLight, valueDark, origin,
        uses: varUses.get(name) ?? 0,
        modes: [
          ...(valueLight !== null ? (["light"] as const) : []),
          ...(valueDark !== null ? (["dark"] as const) : []),
        ],
        originKnown, originEvidence,
      });
    }
  }

  const tokenValues = new Set<string>();
  for (const t of tokens)
    for (const v of [t.valueLight, t.valueDark]) {
      const c = v ? normalizeColor(v) : null;
      if (c) tokenValues.add(c);
    }
  for (const [cor, uses] of [...literalColors].sort()) {
    if (tokenValues.has(cor)) continue;
    tokens.push({
      name: `literal:${cor}`, valueLight: cor, valueDark: cor,
      origin: "untokenized", uses, modes: ["light", "dark"],
      originKnown: true,
      originEvidence: "cor literal em estilo de nó, sem var() correspondente",
    });
  }

  const entity: ThemeEntity = {
    tokens,
    counts: countTheme(tokens, hasSource ? declared : null, bibliotecaVars),
    sanity: { ok: true, problems: [], limitations: [] },
  };
  entity.sanity = validateTheme(entity);
  return entity;
}

function countTheme(
  tokens: ThemeToken[],
  declared: { project: { light: object; dark: object }; library: { light: object; dark: object } } | null,
  bibliotecaVars: string[] = [],
): ThemeCounts {
  const of = (o: TokenOrigin) => tokens.filter((t) => t.origin === o).length;
  const real = tokens.filter((t) => t.origin !== "untokenized");
  const declaredCount = (b: { light: object; dark: object }) =>
    new Set([...Object.keys(b.light), ...Object.keys(b.dark)]).size;
  return {
    total: tokens.length,
    project: of("project"),
    library: of("library"),
    untokenized: of("untokenized"),
    light: real.filter((t) => t.valueLight !== null).length,
    dark: real.filter((t) => t.valueDark !== null).length,
    used: tokens.filter((t) => t.uses > 0).length,
    unused: tokens.filter((t) => t.uses === 0).length,
    declaredProject: declared ? declaredCount(declared.project) : null,
    declaredLibrary: declared ? declaredCount(declared.library) : null,
    // Separada de verdade = fora dos tokens do theme; nome que
    // aparece nos dois lados é contaminação, não separação.
    librarySeparated: bibliotecaVars.filter(
      (nome) => !tokens.some((t) => t.name === nome),
    ).length,
  };
}

/**
 * Sanidade. Reprova: nome duplicado; project != declarados na fonte;
 * biblioteca contada no theme; origem não comprovada sem uso que
 * sustente a contagem (caso 1269/1269); modos light/dark
 * desencontrados em massa. Limitação: sem CSS fonte mas com uso;
 * cores untokenized.
 */
export function validateTheme(theme: ThemeEntity): ThemeSanity {
  const problems: string[] = [];
  const limitations: string[] = [];
  const { tokens, counts } = theme;
  const real = tokens.filter((t) => t.origin !== "untokenized");

  const seen = new Map<string, number>();
  for (const t of tokens) seen.set(t.name, (seen.get(t.name) ?? 0) + 1);
  const dupes = [...seen].filter(([, n]) => n > 1).map(([n]) => n);
  if (dupes.length)
    problems.push(`dedupe quebrado: ${dupes.length} nome(s) duplicado(s) (${dupes.slice(0, 5).join(", ")}${dupes.length > 5 ? ", …" : ""})`);

  if (counts.declaredProject !== null && counts.project !== counts.declaredProject)
    problems.push(`contagem não bate com a fonte: ${counts.project} token(s) project contra ${counts.declaredProject} declarado(s) no CSS do projeto`);

  if (counts.library > 0)
    problems.push(`${counts.library} token(s) de biblioteca/sem declaração na fonte entraram no theme (ex.: ${tokens.find((t) => t.origin === "library")?.name}); biblioteca não é theme do projeto — separar antes de emitir`);

  const unproven = real.filter((t) => !t.originKnown);
  const unusedReal = real.filter((t) => t.uses === 0);
  if (unproven.length > 0 && real.length > 0) {
    if (unusedReal.length === real.length)
      problems.push(`theme ${counts.light} claras / ${counts.dark} escuras sem origem comprovada e sem nenhum uso real nos nós: contagem não bate com declarados (fonte ausente), dedupe nem uso — varredura de variável de biblioteca não é sistema de design`);
    else if (unusedReal.length > real.length / 2)
      problems.push(`theme ${counts.light} claras / ${counts.dark} escuras sem origem comprovada: só ${real.length - unusedReal.length} de ${real.length} token(s) têm uso real; o resto não bate com uso nem com declarados (fonte ausente)`);
    else
      limitations.push("origem dos tokens não comprovada (CSS fonte não fornecido); uso real sustenta a contagem, mas a separação projeto/biblioteca não foi provada");
  }

  // Modo único é design legítimo (só claro ou só escuro); o que
  // reprova é os dois modos existirem desencontrados em massa.
  if (
    real.length > 0 && counts.light > 0 && counts.dark > 0 &&
    Math.abs(counts.light - counts.dark) > real.length / 2
  )
    problems.push(`modos desencontrados: ${counts.light} claras contra ${counts.dark} escuras sem explicação (token de um modo só em massa)`);

  if (counts.librarySeparated > 0)
    limitations.push(`${counts.librarySeparated} variável(is) de biblioteca separada(s) na captura e fora do theme (contagem por origem, com evidência na coleta)`);

  if (counts.untokenized > 0)
    limitations.push(`${counts.untokenized} cor(es) literal(is) sem token (untokenized): trocar o modo não recolore esses nós`);

  return { ok: problems.length === 0, problems, limitations };
}

/** Compat com o stub anterior: só token de projeto é theme. */
export function saneTokens(tokens: ThemeToken[]): ThemeToken[] {
  return tokens.filter((t) => t.origin === "project");
}
