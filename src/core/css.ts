// CSS sem navegador: parser de regras, cascata, variáveis de theme
// e intérprete das classes utilitárias do Tailwind mais comuns.
// Com navegador, quem manda é o computed style real (capture/
// browser.ts); isto é o fallback — mas fiel: @media avaliado no
// tamanho da tela, seletor completo (ancestral, atributo,
// estrutural, irmão), variável local, @layer com a prioridade da
// cascata de verdade (regra sem layer vence regra em layer — era o
// bug em que o @layer theme do Tailwind sobrescrevia o --font-sans
// do site), !important e ::before/::after como nós.

import { splitTopLevel } from "../capture/preprocess.js";
import type { StyleMap, ThemeTokens } from "./model.js";

export interface CssRule {
  selector: string;
  declarations: StyleMap;
  // Propriedades declareds com !important nesta regra.
  important?: Set<string>;
  order: number;
  // Posição da @layer na ordem de declaração (menor = declared
  // antes = menor prioridade normal). Ausente = sem layer, que
  // vence qualquer layer.
  layer?: number;
  // Nome da @layer ("theme", "properties", "utilities"...):
  // evidência de origem para separar variável de biblioteca
  // (Tailwind) de variável do projeto no theme.
  layerName?: string;
  // Esquema forçado pelo @media (prefers-color-scheme) envolvente.
  scheme?: "light" | "dark";
  // Condição @media completa que envolve a regra.
  media?: string;
}

function parseDeclarations(body: string): {
  declarations: StyleMap;
  important: Set<string>;
} {
  const declarations: StyleMap = {};
  const important = new Set<string>();
  for (const part of splitTopLevel(body, ";")) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    const rawName = part.slice(0, colon).trim();
    // Custom property é sensível a caixa; o resto não.
    const property = rawName.startsWith("--") ? rawName : rawName.toLowerCase();
    let value = part.slice(colon + 1).trim();
    if (!property || !value) continue;
    if (/!important\s*$/i.test(value)) {
      important.add(property);
      value = value.replace(/!important\s*$/i, "").trim();
    }
    declarations[property] = value;
  }
  return { declarations, important };
}

// `layers` é registro compartilhado entre folhas da mesma página:
// a ordem de declaração de @layer é global no documento, então
// quem concatena vários parseCss passa o mesmo mapa.
export function parseCss(
  css: string,
  startOrder = 0,
  layers: Map<string, number> = new Map(),
): CssRule[] {
  const clean = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]+;/g, "")
    .replace(/@charset[^;]+;/g, "");
  const rules: CssRule[] = [];
  let order = startOrder;
  let anonymousLayers = 0;

  const registerLayer = (name: string): number => {
    const existing = layers.get(name);
    if (existing !== undefined) return existing;
    const position = layers.size;
    layers.set(name, position);
    return position;
  };
  // "@layer theme, base, utilities;" solto fixa a ordem das layers
  // mesmo sem bloco.
  const registerLayerStatements = (chunk: string) => {
    for (const statement of chunk.split(";")) {
      const match = statement.trim().match(/^@layer\b\s*([\s\S]*)$/i);
      if (!match) continue;
      for (const name of (match[1] ?? "").split(",")) {
        const trimmed = name.trim();
        if (trimmed) registerLayer(trimmed);
      }
    }
  };

  interface WalkContext {
    scheme?: "light" | "dark";
    media?: string;
    layer?: number;
    layerName?: string;
  }
  const walk = (text: string, context: WalkContext) => {
    let cursor = 0;
    while (cursor < text.length) {
      const open = text.indexOf("{", cursor);
      if (open === -1) {
        registerLayerStatements(text.slice(cursor));
        break;
      }
      // O prelúdio pode trazer lixo antes (ex.: @import já resolvido).
      const preludeParts = text.slice(cursor, open).split(";");
      registerLayerStatements(preludeParts.slice(0, -1).join(";"));
      const selector = (preludeParts.at(-1) ?? "").trim();

      let braces = 1;
      let quote: string | null = null;
      let end = open + 1;
      for (; end < text.length && braces > 0; end++) {
        const char = text[end] ?? "";
        if (quote) {
          if (char === "\\") end++;
          else if (char === quote) quote = null;
          continue;
        }
        if (char === '"' || char === "'") quote = char;
        else if (char === "{") braces++;
        else if (char === "}") braces--;
      }
      const body = text.slice(open + 1, end - 1);
      cursor = end;

      const mediaRule = selector.match(/^@media\b\s*([\s\S]*)$/i);
      const layerRule = selector.match(/^@layer\b\s*([\s\S]*)$/i);
      const isGroup =
        mediaRule ||
        layerRule ||
        selector.startsWith("@supports") ||
        selector.startsWith("@container") ||
        selector.startsWith("@scope");
      if (isGroup) {
        const condition = mediaRule?.[1]?.trim();
        const schemeMatch = condition?.match(
          /prefers-color-scheme\s*:\s*(dark|light)/i,
        );
        const child: WalkContext = { ...context };
        if (schemeMatch) {
          child.scheme =
            (schemeMatch[1] ?? "").toLowerCase() === "dark" ? "dark" : "light";
        }
        if (condition) {
          child.media = context.media
            ? `${context.media} and ${condition}`
            : condition;
        }
        if (layerRule) {
          // Anônima ganha nome próprio; aninhada vira "pai.filha".
          const name =
            (layerRule[1] ?? "").trim() || `anonima-${anonymousLayers++}`;
          child.layerName = context.layerName
            ? `${context.layerName}.${name}`
            : name;
          child.layer = registerLayer(child.layerName);
        }
        walk(body, child);
        continue;
      }

      if (selector.startsWith("@theme")) {
        // Tailwind v4: @theme { --color-*: ... } vira variáveis
        // :root. Compila para @layer theme, mas na fonte quem
        // declarou foi o projeto ("@theme" ≠ camada "theme" do
        // CSS buildado, que mistura biblioteca).
        const { declarations } = parseDeclarations(body);
        const variables = Object.fromEntries(
          Object.entries(declarations).filter(([name]) =>
            name.startsWith("--"),
          ),
        );
        rules.push({
          selector: ":root",
          declarations: variables,
          order: order++,
          layer: context.layer ?? registerLayer("theme"),
          layerName: context.layerName ?? "@theme",
          ...(context.scheme ? { scheme: context.scheme } : {}),
          ...(context.media ? { media: context.media } : {}),
        });
        continue;
      }

      if (!selector.startsWith("@") && selector) {
        const { declarations, important } = parseDeclarations(body);
        for (const single of splitTopLevel(selector)) {
          rules.push({
            selector: single,
            declarations,
            ...(important.size ? { important } : {}),
            order: order++,
            ...(context.layer !== undefined ? { layer: context.layer } : {}),
            ...(context.layerName ? { layerName: context.layerName } : {}),
            ...(context.scheme ? { scheme: context.scheme } : {}),
            ...(context.media ? { media: context.media } : {}),
          });
        }
      }
    }
  };
  walk(clean, {});
  return rules;
}

// Prioridade para aplicar em ordem crescente (quem aplica por
// último vence): layer declared antes perde para a de depois, e
// regra SEM layer vence qualquer layer — layer vem antes de
// especificidade.
function normalPriority(a: CssRule, b: CssRule): number {
  const layerA = a.layer ?? Number.MAX_SAFE_INTEGER;
  const layerB = b.layer ?? Number.MAX_SAFE_INTEGER;
  return (
    layerA - layerB ||
    specificity(a.selector) - specificity(b.selector) ||
    a.order - b.order
  );
}

// !important inverte a layer: importante em layer vence importante
// sem layer, e layer declared antes vence a de depois.
function importantPriority(a: CssRule, b: CssRule): number {
  const layerA = a.layer ?? Number.MAX_SAFE_INTEGER;
  const layerB = b.layer ?? Number.MAX_SAFE_INTEGER;
  return (
    layerB - layerA ||
    specificity(a.selector) - specificity(b.selector) ||
    a.order - b.order
  );
}

function specificity(selector: string): number {
  // :where() não conta; :is/:not/:has contam o argumento (aprox.).
  const withoutWhere = selector.replace(/:where\([^)]*\)/g, "");
  const ids = (withoutWhere.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (withoutWhere.match(/\.[\w-]+/g) ?? []).length +
    (withoutWhere.match(/\[[^\]]+\]/g) ?? []).length +
    (withoutWhere.match(/:(?!:)[\w-]+/g) ?? []).length;
  const tags =
    (withoutWhere.match(/(^|[\s>+~])([a-zA-Z][\w-]*)/g) ?? []).length +
    (withoutWhere.match(/::[\w-]+/g) ?? []).length;
  return ids * 100 + classes * 10 + tags;
}

// O :root nem sempre é o claro: site dark-first declara o escuro
// no :root e o claro em html[data-tema="claro"]. Cada regra é
// classificada pelo marcador explícito (data-tema/data-theme/
// data-mode, classe .dark/.light/.claro/.escuro ou @media
// prefers-color-scheme); o :root sem marcador é a base, e a base
// pertence ao esquema que NÃO tem override explícito.
const LIGHT_MARKER =
  /\[data-(?:tema|theme|mode|color-scheme)\s*=\s*["']?(?:claro|light)["']?\]|\.(?:light|claro)\b/i;
const DARK_MARKER =
  /\[data-(?:tema|theme|mode|color-scheme)\s*=\s*["']?(?:escuro|dark)["']?\]|\.(?:dark|escuro)\b/i;

// Origem de variável de theme: biblioteca não é theme do projeto.
// Evidência, nesta ordem: namespace de biblioteca (--tw-* Tailwind,
// --vscode-*/--monaco-* Monaco, --radix-* Radix); camada gerada
// por biblioteca (@layer theme/properties do Tailwind v4 no CSS
// buildado); o resto é projeto — :root sem layer, @theme declared
// na fonte, camada própria. Override do projeto (sem layer) sobre
// variável de biblioteca promove a variável a projeto.
const LIBRARY_PREFIX = /^--(tw|vscode|monaco|radix)-/;
const LIBRARY_LAYER = /^(theme|properties)(\.|$)/;

export function variableOrigin(
  name: string,
  layerName: string | undefined,
): { origin: "project" | "library"; evidence: string } {
  if (LIBRARY_PREFIX.test(name)) {
    return {
      origin: "library",
      evidence: `namespace de library (${name.split("-").slice(0, 3).join("-")}-*)`,
    };
  }
  if (layerName && LIBRARY_LAYER.test(layerName)) {
    return {
      origin: "library",
      evidence: `@layer ${layerName} (gerada por library no CSS buildado)`,
    };
  }
  if (layerName === "@theme") {
    return {
      origin: "project",
      evidence: "@theme declared no CSS fonte do project",
    };
  }
  if (layerName) {
    return {
      origin: "project",
      evidence: `@layer ${layerName} do CSS capturado`,
    };
  }
  return { origin: "project", evidence: ":root sem layer no CSS capturado" };
}

export function extractTheme(rules: CssRule[]): ThemeTokens {
  interface Declaration {
    target: "base" | "light" | "dark";
    value: string;
    origin: "project" | "library";
    evidence: string;
  }
  const byVariable = new Map<string, Declaration[]>();
  const record = (name: string, declaration: Declaration) => {
    const list = byVariable.get(name) ?? [];
    list.push(declaration);
    byVariable.set(name, list);
  };

  // Declarações já na prioridade da cascata (quem aplica por
  // último vence): @layer theme do Tailwind não sobrescreve
  // variável que o site declarou sem layer.
  for (const rule of [...rules].sort(normalPriority)) {
    const variables = Object.entries(rule.declarations).filter(([name]) =>
      name.startsWith("--"),
    );
    if (variables.length === 0) continue;
    const target =
      rule.scheme === "light" || LIGHT_MARKER.test(rule.selector)
        ? "light"
        : rule.scheme === "dark" || DARK_MARKER.test(rule.selector)
          ? "dark"
          : rule.selector === ":root" ||
              rule.selector === "html" ||
              rule.selector === ":host"
            ? "base"
            : null;
    for (const [name, value] of variables) {
      const { origin, evidence } = variableOrigin(name, rule.layerName);
      if (!target) {
        // @layer properties declara --tw-* em `*,:before,...`, fora
        // do :root: não entra no theme, mas conta como biblioteca
        // separada para a count bater com a fonte.
        if (origin === "library") {
          record(name, { target: "base", value, origin, evidence });
        }
        continue;
      }
      record(name, { target, value, origin, evidence });
    }
  }

  const base: Record<string, string> = {};
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  const origins: Record<string, string> = {};
  const libraryVars: string[] = [];
  let hasLight = false;
  let hasDark = false;
  for (const [name, declarations] of byVariable) {
    const fromProject = declarations.filter((d) => d.origin === "project");
    if (fromProject.length === 0) {
      libraryVars.push(name);
      continue;
    }
    // Só declaração do projeto entra no theme; valor de biblioteca
    // da mesma variável é o default que o projeto sobrescreveu.
    for (const declaration of fromProject) {
      if (declaration.target === "light") {
        light[name] = declaration.value;
        hasLight = true;
      } else if (declaration.target === "dark") {
        dark[name] = declaration.value;
        hasDark = true;
      } else {
        base[name] = declaration.value;
      }
    }
    const last = fromProject.at(-1);
    origins[name] = declarations.some((d) => d.origin === "library")
      ? `${last?.evidence}; sobrescreve default de library`
      : (last?.evidence ?? "CSS capturado");
  }
  libraryVars.sort();
  const extras = {
    ...(Object.keys(origins).length ? { origins } : {}),
    ...(libraryVars.length ? { libraryVars } : {}),
  };
  // Override herda da base o que não redefine. A base é o padrão
  // do site: se só o claro tem override, o padrão é escuro, e
  // vice-versa.
  if (hasLight && !hasDark) {
    return {
      light: { ...base, ...light },
      dark: { ...base },
      defaultMode: "dark",
      ...extras,
    };
  }
  if (hasDark && !hasLight) {
    return {
      light: { ...base },
      dark: { ...base, ...dark },
      defaultMode: "light",
      ...extras,
    };
  }
  if (hasLight && hasDark) {
    return {
      light: { ...base, ...light },
      dark: { ...base, ...dark },
      defaultMode: "light",
      ...extras,
    };
  }
  return { light: { ...base }, dark: {}, defaultMode: "light", ...extras };
}

// var(--x, reserva com parênteses) resolvido com balanceamento —
// color-mix(in srgb, var(--blue, #3399ff) 10%, transparent) não
// pode quebrar na primeira vírgula/parêntese.
export function resolveVars(
  value: string,
  vars: Record<string, string>,
  depth = 0,
): string {
  if (depth > 8 || !value.includes("var(")) return value;
  let output = "";
  let cursor = 0;
  while (cursor < value.length) {
    const start = value.indexOf("var(", cursor);
    if (start === -1) {
      output += value.slice(cursor);
      break;
    }
    output += value.slice(cursor, start);
    let level = 1;
    let end = start + 4;
    for (; end < value.length && level > 0; end++) {
      if (value[end] === "(") level++;
      else if (value[end] === ")") level--;
    }
    const parts = splitTopLevel(value.slice(start + 4, end - 1));
    const name = (parts[0] ?? "").trim();
    const fallback = parts.slice(1).join(", ").trim();
    output += resolveVars(vars[name] ?? fallback, vars, depth + 1);
    cursor = end;
  }
  return output;
}

export interface SimpleElement {
  tag: string;
  classes: string[];
  id?: string;
  attributes?: Record<string, string>;
  parent?: SimpleElement;
  // Irmão elemento imediatamente anterior (combinadores + e ~).
  previous?: SimpleElement;
  children?: SimpleElement[];
  // Posição entre irmãos elemento (0-based) e total; idem por tag.
  index?: number;
  siblingCount?: number;
  typeIndex?: number;
  typeCount?: number;
  empty?: boolean;
}

function matchesAttribute(body: string, element: SimpleElement): boolean {
  const match = body.match(
    /^([\w-]+)(?:\s*([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?\s*([is])?$/i,
  );
  if (!match) return false;
  const name = (match[1] ?? "").toLowerCase();
  const current =
    name === "id"
      ? element.id
      : name === "class"
        ? element.classes.join(" ")
        : element.attributes?.[name];
  if (current === undefined) return false;
  const operator = match[2];
  if (!operator) return true;
  let expected = match[3] ?? match[4] ?? match[5] ?? "";
  let value = current;
  if ((match[6] ?? "").toLowerCase() === "i") {
    expected = expected.toLowerCase();
    value = value.toLowerCase();
  }
  switch (operator) {
    case "=":
      return value === expected;
    case "~=":
      return value.split(/\s+/).includes(expected);
    case "|=":
      return value === expected || value.startsWith(`${expected}-`);
    case "^=":
      return expected !== "" && value.startsWith(expected);
    case "$=":
      return expected !== "" && value.endsWith(expected);
    case "*=":
      return expected !== "" && value.includes(expected);
    default:
      return false;
  }
}

function nthMatches(formula: string, position: number): boolean {
  const clean = formula.replace(/\s+/g, "").toLowerCase();
  if (clean === "odd") return position % 2 === 1;
  if (clean === "even") return position % 2 === 0;
  const match = clean.match(/^([+-]?\d*)n([+-]\d+)?$/);
  if (!match) return position === Number(clean);
  const a =
    match[1] === "" || match[1] === "+"
      ? 1
      : match[1] === "-"
        ? -1
        : Number(match[1]);
  const b = Number(match[2] ?? 0);
  if (a === 0) return position === b;
  const n = (position - b) / a;
  return Number.isInteger(n) && n >= 0;
}

// Pseudo de estado de interação (hover, focus, active...) não
// existe na captura base: cai no default de matchesPseudo.

function matchesPseudo(
  name: string,
  argument: string | undefined,
  element: SimpleElement,
): boolean {
  const index = element.index ?? 0;
  const siblings = element.siblingCount ?? 1;
  const typeIndex = element.typeIndex ?? 0;
  const typeSiblings = element.typeCount ?? 1;
  const nthArgument = (argument ?? "").split(/\s+of\s+/i)[0] ?? "";
  switch (name) {
    case "root":
    case "scope":
      return element.tag === "html";
    case "empty":
      return element.empty === true;
    case "first-child":
      return index === 0;
    case "last-child":
      return index === siblings - 1;
    case "only-child":
      return siblings === 1;
    case "first-of-type":
      return typeIndex === 0;
    case "last-of-type":
      return typeIndex === typeSiblings - 1;
    case "only-of-type":
      return typeSiblings === 1;
    case "nth-child":
      return nthMatches(nthArgument, index + 1);
    case "nth-last-child":
      return nthMatches(nthArgument, siblings - index);
    case "nth-of-type":
      return nthMatches(argument ?? "", typeIndex + 1);
    case "nth-last-of-type":
      return nthMatches(argument ?? "", typeSiblings - typeIndex);
    case "not":
      return !splitTopLevel(argument ?? "").some((selector) =>
        matchesSelector(selector, element),
      );
    case "is":
    case "where":
    case "matches":
      return splitTopLevel(argument ?? "").some((selector) =>
        matchesSelector(selector, element),
      );
    case "has": {
      const descendants: SimpleElement[] = [];
      const collect = (node: SimpleElement) => {
        for (const child of node.children ?? []) {
          descendants.push(child);
          collect(child);
        }
      };
      collect(element);
      return splitTopLevel(argument ?? "").some((selector) => {
        const childOnly = selector.trim().startsWith(">");
        const inner = selector.replace(/^\s*>\s*/, "");
        const candidates = childOnly ? (element.children ?? []) : descendants;
        return candidates.some((candidate) =>
          matchesSelector(inner, candidate),
        );
      });
    }
    case "checked":
      return (
        element.attributes?.checked !== undefined ||
        element.attributes?.selected !== undefined
      );
    case "disabled":
      return element.attributes?.disabled !== undefined;
    case "enabled":
      return element.attributes?.disabled === undefined;
    case "required":
      return element.attributes?.required !== undefined;
    case "read-only":
      return element.attributes?.readonly !== undefined;
    case "link":
      return element.tag === "a" && element.attributes?.href !== undefined;
    case "any-link":
      return element.attributes?.href !== undefined;
    default:
      // Dinâmica ou desconhecida: não casa na captura base.
      return false;
  }
}

// Um composto: tag.classe#id[attr]:pseudo sem combinador.
function matchesCompound(selector: string, element: SimpleElement): boolean {
  let rest = selector.trim();
  if (!rest) return false;
  // Pseudo-elemento não casa com o elemento (quem chama separa).
  if (/::[\w-]+/.test(rest)) return false;
  const tag = rest.match(/^(\*|[a-zA-Z][\w-]*)/);
  if (tag?.[1] && tag[1] !== "*" && element.tag !== tag[1].toLowerCase()) {
    return false;
  }
  rest = rest.slice(tag?.[0].length ?? 0);
  while (rest.length) {
    const classMatch = rest.match(/^\.([\w-]+)/);
    if (classMatch?.[1]) {
      if (!element.classes.includes(classMatch[1])) return false;
      rest = rest.slice(classMatch[0].length);
      continue;
    }
    const idMatch = rest.match(/^#([\w-]+)/);
    if (idMatch?.[1]) {
      if (element.id !== idMatch[1]) return false;
      rest = rest.slice(idMatch[0].length);
      continue;
    }
    if (rest.startsWith("[")) {
      const end = rest.indexOf("]");
      if (end === -1) return false;
      if (!matchesAttribute(rest.slice(1, end), element)) return false;
      rest = rest.slice(end + 1);
      continue;
    }
    const pseudo = rest.match(/^:([\w-]+)/);
    if (pseudo?.[1]) {
      rest = rest.slice(pseudo[0].length);
      let argument: string | undefined;
      if (rest.startsWith("(")) {
        let level = 1;
        let end = 1;
        for (; end < rest.length && level > 0; end++) {
          if (rest[end] === "(") level++;
          else if (rest[end] === ")") level--;
        }
        argument = rest.slice(1, end - 1);
        rest = rest.slice(end);
      }
      if (!matchesPseudo(pseudo[1].toLowerCase(), argument, element)) {
        return false;
      }
      continue;
    }
    return false;
  }
  return true;
}

interface SelectorPart {
  compound: string;
  // Relação com a parte anterior.
  combinator: " " | ">" | "+" | "~" | null;
}

function selectorParts(selector: string): SelectorPart[] {
  const parts: SelectorPart[] = [];
  let current = "";
  let combinator: SelectorPart["combinator"] = null;
  let depth = 0;
  let quote: string | null = null;
  const flush = () => {
    if (current.trim()) {
      parts.push({ compound: current.trim(), combinator });
      current = "";
      combinator = " ";
    }
  };
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i] ?? "";
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if (depth === 0) {
      if (char === ">" || char === "+" || char === "~") {
        flush();
        combinator = char;
        continue;
      }
      if (/\s/.test(char)) {
        flush();
        continue;
      }
    }
    current += char;
  }
  flush();
  return parts;
}

export function matchesSelector(
  selector: string,
  element: SimpleElement,
): boolean {
  const parts = selectorParts(selector);
  const matchFrom = (index: number, node: SimpleElement): boolean => {
    const part = parts[index];
    if (!part || !matchesCompound(part.compound, node)) return false;
    if (index === 0) return true;
    switch (part.combinator) {
      case ">":
        return node.parent ? matchFrom(index - 1, node.parent) : false;
      case "+":
        return node.previous ? matchFrom(index - 1, node.previous) : false;
      case "~": {
        let sibling = node.previous;
        while (sibling) {
          if (matchFrom(index - 1, sibling)) return true;
          sibling = sibling.previous;
        }
        return false;
      }
      default: {
        let ancestor = node.parent;
        while (ancestor) {
          if (matchFrom(index - 1, ancestor)) return true;
          ancestor = ancestor.parent;
        }
        return false;
      }
    }
  };
  return parts.length > 0 && matchFrom(parts.length - 1, element);
}

// --- @media avaliado no tamanho da tela ---

export interface Viewport {
  width: number;
  height: number;
  scheme?: "light" | "dark";
}

function mediaLength(value: string): number | null {
  const match = value.trim().match(/^(-?[\d.]+)(px|em|rem)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  return match[2] === "em" || match[2] === "rem" ? amount * 16 : amount;
}

function mediaCondition(condition: string, viewport: Viewport): boolean {
  const clean = condition.trim().toLowerCase();
  const range = clean.match(
    /^([\d.]+(?:px|em|rem)?)\s*(<=|<)\s*(width|height)\s*(<=|<)\s*([\d.]+(?:px|em|rem)?)$/,
  );
  if (range?.[3]) {
    const actual = range[3] === "width" ? viewport.width : viewport.height;
    const min = mediaLength(range[1] ?? "") ?? 0;
    const max = mediaLength(range[5] ?? "") ?? Infinity;
    const aboveMin = range[2] === "<=" ? actual >= min : actual > min;
    const belowMax = range[4] === "<=" ? actual <= max : actual < max;
    return aboveMin && belowMax;
  }
  const comparison = clean.match(
    /^(width|height)\s*(>=|<=|>|<|=)\s*([\d.]+(?:px|em|rem)?)$/,
  );
  if (comparison?.[1]) {
    const actual = comparison[1] === "width" ? viewport.width : viewport.height;
    const target = mediaLength(comparison[3] ?? "") ?? 0;
    switch (comparison[2]) {
      case ">=":
        return actual >= target;
      case "<=":
        return actual <= target;
      case ">":
        return actual > target;
      case "<":
        return actual < target;
      default:
        return actual === target;
    }
  }
  const colon = clean.indexOf(":");
  const name = (colon === -1 ? clean : clean.slice(0, colon)).trim();
  const value = colon === -1 ? "" : clean.slice(colon + 1).trim();
  switch (name) {
    case "min-width":
      return viewport.width >= (mediaLength(value) ?? Infinity);
    case "max-width":
      return viewport.width <= (mediaLength(value) ?? -Infinity);
    case "width":
      return viewport.width === mediaLength(value);
    case "min-height":
      return viewport.height >= (mediaLength(value) ?? Infinity);
    case "max-height":
      return viewport.height <= (mediaLength(value) ?? -Infinity);
    case "height":
      return viewport.height === mediaLength(value);
    case "orientation":
      return value === "portrait"
        ? viewport.height >= viewport.width
        : viewport.width > viewport.height;
    case "prefers-color-scheme":
      return (
        (value === "dark" ? "dark" : "light") === (viewport.scheme ?? "light")
      );
    case "prefers-reduced-motion":
      return value === "no-preference";
    case "hover":
      return value === "hover" || value === "";
    case "pointer":
      return value === "fine";
    case "display-mode":
      return value === "browser";
    default:
      // Condição desconhecida não pode inventar layout: fora.
      return false;
  }
}

export function mediaMatches(
  media: string | undefined,
  viewport: Viewport | undefined,
): boolean {
  if (!media) return true;
  if (!viewport) return true; // sem size, não filtra (compat)
  // Lista separada por vírgula é OU.
  return splitTopLevel(media).some((query) => {
    let rest = query.trim().toLowerCase();
    let negate = false;
    if (rest.startsWith("not ")) {
      negate = true;
      rest = rest.slice(4).trim();
    }
    if (rest.startsWith("only ")) rest = rest.slice(5).trim();
    // Tipo de mídia antes do primeiro parêntese.
    const open = rest.indexOf("(");
    const type = (open === -1 ? rest : rest.slice(0, open))
      .replace(/\band\b/g, "")
      .trim();
    if (type && type !== "screen" && type !== "all") return negate;
    const conditions = [...rest.matchAll(/\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)]
      .map((match) => match[1] ?? "")
      .filter(Boolean);
    const result = conditions.every((condition) =>
      mediaCondition(condition, viewport),
    );
    return negate ? !result : result;
  });
}

// Propriedades que importam para o Figma (layout, cor, tipografia).
// FONTE ÚNICA dos três caminhos de captura (extrator do nitro,
// extrator de capture/browser.ts e cascata sem navegador daqui):
// lista extra num caminho só fazia o vidro/ellipsis/alinhamento
// sumirem nos outros em silêncio (equivalência).
export const CSS_PROPERTIES = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "order",
  "align-items",
  "align-self",
  "justify-content",
  "justify-self",
  "place-items",
  "justify-items",
  "align-content",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "gap",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-column",
  "grid-row",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "aspect-ratio",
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
  "margin-inline",
  "margin-inline-start",
  "margin-inline-end",
  "margin-block",
  "margin-block-start",
  "margin-block-end",
  "padding-inline",
  "padding-inline-start",
  "padding-inline-end",
  "padding-block",
  "padding-block-start",
  "padding-block-end",
  "grid-area",
  "color",
  "accent-color",
  "background-color",
  "background-image",
  // Grade de pontinhos: sem size/position/repeat o radial-gradient
  // repetido vira um gradiente único esticado na caixa inteira.
  "background-size",
  "background-position",
  "background-repeat",
  // Fade da grade do hero (mask-image linear black->transparent):
  // sem capturar, os pontos saem com forca constante ate embaixo.
  "mask-image",
  "-webkit-mask-image",
  // Texto com gradiente (background-clip:text + fill transparente)
  // e glow (text-shadow): sem capturar, titulo vira branco solido.
  "background-clip",
  "-webkit-background-clip",
  "-webkit-text-fill-color",
  "text-shadow",
  "transform-origin",
  "opacity",
  "visibility",
  "transform",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "text-decoration",
  "white-space",
  "overflow-wrap",
  "word-break",
  "text-overflow",
  "border-radius",
  // Raio por canto (aba 7px 7px 0 0, blockquote 0 8px 8px 0):
  // sem os longhands, canto declarado sozinho sumia na captura.
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "border-width",
  "border-color",
  "border-style",
  // Borda por lado (border-bottom do header, border-top do
  // footer): sem os longhands, o computed "0px 0px 1px" perdia o
  // lado na emissão e a borda sumia ou virava os 4 lados.
  "border-top-width",
  "border-top-style",
  "border-top-color",
  "border-right-width",
  "border-right-style",
  "border-right-color",
  "border-bottom-width",
  "border-bottom-style",
  "border-bottom-color",
  "border-left-width",
  "border-left-style",
  "border-left-color",
  "box-shadow",
  "overflow",
  "overflow-x",
  "overflow-y",
  "object-fit",
  "object-position",
  "box-sizing",
  // Vidro/efeito e recorte: sem capturar, backdrop blur dos labs
  // (16px/6px) e filter sumiam fora do extrator do nitro.
  "filter",
  "backdrop-filter",
  "-webkit-backdrop-filter",
  "clip-path",
  "mix-blend-mode",
  "background-blend-mode",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "transition-property",
  "transition-duration",
  "transition-timing-function",
  "transition-delay",
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-direction",
  "animation-fill-mode",
  "animation-iteration-count",
  "animation-play-state",
  "cursor",
];

const INHERITED_PROPERTIES = [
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
  "overflow-wrap",
  "word-break",
  "visibility",
  "fill",
  "stroke",
];

// Shorthand que o Figma precisa expandido: background/border/font
// na forma curta são o comum em CSS puro (sem isso o card perde o
// fill e a borda na captura).
function expandShorthand(property: string, value: string): [string, string][] {
  if (property === "background") {
    // Camadas por vírgula: gradiente/url é imagem; a camada de cor
    // pura (última, no CSS) é background-color.
    const layers = splitTopLevel(value);
    const images = layers.filter((layer) => /gradient\(|url\(/.test(layer));
    const colors = layers.filter((layer) => !/gradient\(|url\(/.test(layer));
    const expanded: [string, string][] = [];
    if (images.length) expanded.push(["background-image", images.join(", ")]);
    // Posição/tamanho/repetição da camada de imagem na forma
    // `imagem posição / tamanho repeat`: sem expandir, a grade de
    // pontinhos declarada no shorthand perdia o passo.
    const sized = images
      .map((layer) =>
        layer
          .match(/\/\s*([\d.]+(?:px|rem|em)(?:\s+[\d.]+(?:px|rem|em))?)/)?.[1]
          ?.trim(),
      )
      .find(Boolean);
    if (sized) expanded.push(["background-size", sized]);
    const repeated = images
      .map(
        (layer) =>
          layer.match(
            /\b(repeat-x|repeat-y|no-repeat|repeat|space|round)\b/,
          )?.[1],
      )
      .find(Boolean);
    if (repeated) expanded.push(["background-repeat", repeated]);
    const color = colors
      .at(-1)
      ?.match(
        /#[0-9a-f]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\)|color-mix\([\s\S]+\)|[a-z]+/i,
      )?.[0];
    if (color && color !== "none") {
      expanded.push(["background-color", color]);
    }
    return expanded;
  }
  const borderSide = property.match(/^border-(top|right|bottom|left)$/)?.[1];
  if (property === "border" || borderSide) {
    // Shorthand de um lado expande só pros longhands daquele lado:
    // virar border-width/style/color genérico pintava os 4 lados.
    // O shorthand geral expande pros 4 lados também: o emissor e o
    // auditor preferem o longhand do lado, então border-bottom de
    // regra anterior sobrevivia a um border posterior (fundo
    // 2px vermelho com border: 1px solid blue depois) e um
    // border: 0 posterior não apagava o lado já declarado. O
    // computed do navegador guarda genérico e lados coerentes.
    const prefixes = borderSide
      ? [`border-${borderSide}`]
      : [
          "border",
          "border-top",
          "border-right",
          "border-bottom",
          "border-left",
        ];
    if (value === "0" || value === "none" || value === "0px") {
      return prefixes.flatMap((prefix): [string, string][] => [
        [`${prefix}-width`, "0px"],
        [`${prefix}-style`, "none"],
        [`${prefix}-color`, "currentcolor"],
      ]);
    }
    const width = value.match(/([\d.]+(?:px|rem|em)|thin|medium|thick)/)?.[1];
    const style = value.match(
      /\b(solid|dashed|dotted|double|groove|ridge|inset|outset)\b/,
    )?.[1];
    const color = value
      .replace(width ?? "", "")
      .replace(style ?? "", "")
      .trim();
    // Sem cor declarada a borda é currentColor (regra do CSS);
    // sem registrar, a emissão descartava a borda por falta de cor.
    // Largura/estilo omitidos voltam ao padrão do shorthand
    // (medium/none): sem registrar, o lado anterior sobrevivia.
    return prefixes.flatMap((prefix): [string, string][] => [
      [`${prefix}-width`, width ?? "medium"],
      [`${prefix}-style`, style ?? "none"],
      [`${prefix}-color`, color || "currentcolor"],
    ]);
  }
  const borderBox = property.match(/^border-(width|style|color)$/)?.[1];
  if (borderBox) {
    // border-width/style/color são shorthands de caixa
    // (topo/direita/baixo/esquerda): sem expandir, longhand de
    // lado anterior vencia a lista posterior no emissor.
    const values = splitTopLevel(value, " ").filter(Boolean);
    const [first = "", second = first, third = first, fourth = second] = values;
    const sides = [first, second, third, fourth];
    const names = ["top", "right", "bottom", "left"];
    return [
      [property, value],
      ...names.map((side, index): [string, string] => [
        `border-${side}-${borderBox}`,
        sides[index] ?? first,
      ]),
    ];
  }
  const logical = property.match(
    /^(margin|padding)-(inline|block)(-start|-end)?$/,
  );
  if (logical) {
    const [, base, axis, end] = logical;
    const values = splitTopLevel(value, " ").filter(Boolean);
    const first = values[0] ?? "0";
    const second = values[1] ?? first;
    const sides = axis === "inline" ? ["left", "right"] : ["top", "bottom"];
    if (end === "-start") return [[`${base}-${sides[0]}`, first]];
    if (end === "-end") return [[`${base}-${sides[1]}`, first]];
    return [
      [`${base}-${sides[0]}`, first],
      [`${base}-${sides[1]}`, second],
    ];
  }
  if (property === "inset") {
    // inset: 0 calc(50% - 50vw) — partir por espaço cru truncava
    // o calc( no meio e o full-bleed do hero perdia right/left.
    const [top, right = top, bottom = top, left = right] = splitTopLevel(
      value,
      " ",
    ).filter(Boolean);
    return [
      ["top", top ?? "auto"],
      ["right", right ?? "auto"],
      ["bottom", bottom ?? "auto"],
      ["left", left ?? "auto"],
    ];
  }
  if (property === "flex") {
    if (value === "none") {
      return [
        ["flex-grow", "0"],
        ["flex-shrink", "0"],
        ["flex-basis", "auto"],
      ];
    }
    // flex: 0 0 min(340px, 85vw) — partir por espaço cru truncava
    // o basis no meio do min( e o card perdia a largura.
    const values = splitTopLevel(value, " ").filter(Boolean);
    const numbers = values.filter((part) => /^-?[\d.]+$/.test(part));
    const basis = values.find((part) => !/^-?[\d.]+$/.test(part));
    const expanded: [string, string][] = [];
    if (numbers[0]) expanded.push(["flex-grow", numbers[0]]);
    if (numbers[1]) expanded.push(["flex-shrink", numbers[1]]);
    if (basis) expanded.push(["flex-basis", basis]);
    else if (numbers.length === 1) expanded.push(["flex-basis", "0%"]);
    return expanded;
  }
  if (property === "font" && value !== "inherit") {
    const expanded: [string, string][] = [];
    const size = value.match(
      /([\d.]+(?:px|rem|em|%))(?:\/([\d.]+(?:px|rem|em)?))?/,
    );
    if (size?.[1]) {
      expanded.push(["font-size", size[1]]);
      if (size[2]) expanded.push(["line-height", size[2]]);
      const family = value
        .slice(value.indexOf(size[0]) + size[0].length)
        .trim();
      if (family) expanded.push(["font-family", family]);
    }
    const weight = value.match(/\b([1-9]00|bold|bolder|lighter)\b/)?.[1];
    if (weight) expanded.push(["font-weight", weight]);
    if (/\bitalic\b/.test(value)) expanded.push(["font-style", "italic"]);
    return expanded;
  }
  if (
    property === "margin" ||
    property === "padding" ||
    property === "gap" ||
    property === "overflow" ||
    property === "border-radius" ||
    property === "place-items"
  ) {
    // Shorthand e longhands estão os dois em CSS_PROPERTIES e o
    // computed do navegador guarda os dois coerentes. Sem expandir,
    // longhand de regra anterior sobrevivia ao shorthand posterior
    // (margin-bottom velho com margin novo depois) e o emissor,
    // que prefere o longhand, pintava o valor velho. Expandir na
    // ordem da declaração faz shorthand e longhand se vencerem
    // como no CSS; o shorthand continua capturado.
    const values = splitTopLevel(value, " ").filter(Boolean);
    const box = (parts: string[]): [string, string, string, string] => {
      const [first = "0", second = first, third = first, fourth = second] =
        parts;
      return [first, second, third, fourth];
    };
    if (property === "margin" || property === "padding") {
      const [top, right, bottom, left] = box(values);
      return [
        [property, value],
        [`${property}-top`, top],
        [`${property}-right`, right],
        [`${property}-bottom`, bottom],
        [`${property}-left`, left],
      ];
    }
    if (property === "gap") {
      const [row = "normal", column = row] = values;
      return [
        [property, value],
        ["row-gap", row],
        ["column-gap", column],
      ];
    }
    if (property === "overflow") {
      const [x = "visible", y = x] = values;
      return [
        [property, value],
        ["overflow-x", x],
        ["overflow-y", y],
      ];
    }
    if (property === "place-items") {
      const [align = "normal", justify = align] = values;
      return [
        [property, value],
        ["align-items", align],
        ["justify-items", justify],
      ];
    }
    // border-radius: horizontal [/ vertical], cada lista na ordem
    // topo-esquerda, topo-direita, baixo-direita, baixo-esquerda;
    // longhand elíptico é "horizontal vertical".
    const [horizontal = "", vertical] = splitTopLevel(value, "/");
    const corners = box(splitTopLevel(horizontal, " ").filter(Boolean));
    const verticalCorners = vertical
      ? box(splitTopLevel(vertical, " ").filter(Boolean))
      : null;
    const names = [
      "border-top-left-radius",
      "border-top-right-radius",
      "border-bottom-right-radius",
      "border-bottom-left-radius",
    ];
    return [
      [property, value],
      ...names.map((name, index): [string, string] => [
        name,
        verticalCorners
          ? `${corners[index]} ${verticalCorners[index]}`
          : (corners[index] ?? "0"),
      ]),
    ];
  }
  if (property === "transition" || property === "animation") {
    // Movimento nos labs é declarado só no shorthand; sem expandir,
    // a cascata sem navegador descartava (shorthand fora de
    // CSS_PROPERTIES) e o relatório de movimento saía vazio,
    // enquanto o computed do navegador guarda os longhands.
    // Cada camada vira uma entrada por longhand, com o padrão do
    // computed preenchido pra as listas alinharem por camada.
    const timingKeywords = new Set([
      "ease",
      "linear",
      "ease-in",
      "ease-out",
      "ease-in-out",
      "step-start",
      "step-end",
    ]);
    const isTime = (token: string): boolean => /^-?[\d.]+m?s$/.test(token);
    const isTiming = (token: string): boolean =>
      timingKeywords.has(token) || /^(cubic-bezier|steps|linear)\(/.test(token);
    const layers = splitTopLevel(value).map((layer) =>
      splitTopLevel(layer, " ").filter(Boolean),
    );
    if (property === "transition") {
      const properties: string[] = [];
      const durations: string[] = [];
      const timings: string[] = [];
      const delays: string[] = [];
      for (const tokens of layers) {
        const times = tokens.filter(isTime);
        properties.push(
          tokens.find((token) => !isTime(token) && !isTiming(token)) ?? "all",
        );
        durations.push(times[0] ?? "0s");
        timings.push(tokens.find(isTiming) ?? "ease");
        delays.push(times[1] ?? "0s");
      }
      return [
        ["transition-property", properties.join(", ")],
        ["transition-duration", durations.join(", ")],
        ["transition-timing-function", timings.join(", ")],
        ["transition-delay", delays.join(", ")],
      ];
    }
    const directions = new Set([
      "normal",
      "reverse",
      "alternate",
      "alternate-reverse",
    ]);
    const fillModes = new Set(["forwards", "backwards", "both"]);
    const names: string[] = [];
    const durations: string[] = [];
    const timings: string[] = [];
    const delays: string[] = [];
    const iterations: string[] = [];
    const directionList: string[] = [];
    const fillList: string[] = [];
    const playStates: string[] = [];
    for (const tokens of layers) {
      const times = tokens.filter(isTime);
      let name = "none";
      let iteration = "1";
      let direction = "normal";
      let fill = "none";
      let playState = "running";
      for (const token of tokens) {
        if (isTime(token) || isTiming(token)) continue;
        else if (token === "infinite" || /^[\d.]+$/.test(token))
          iteration = token;
        else if (directions.has(token)) direction = token;
        else if (fillModes.has(token)) fill = token;
        else if (token === "running" || token === "paused") playState = token;
        else name = token;
      }
      names.push(name);
      durations.push(times[0] ?? "0s");
      timings.push(tokens.find(isTiming) ?? "ease");
      delays.push(times[1] ?? "0s");
      iterations.push(iteration);
      directionList.push(direction);
      fillList.push(fill);
      playStates.push(playState);
    }
    return [
      ["animation-name", names.join(", ")],
      ["animation-duration", durations.join(", ")],
      ["animation-timing-function", timings.join(", ")],
      ["animation-delay", delays.join(", ")],
      ["animation-iteration-count", iterations.join(", ")],
      ["animation-direction", directionList.join(", ")],
      ["animation-fill-mode", fillList.join(", ")],
      ["animation-play-state", playStates.join(", ")],
    ];
  }
  return [[property, value]];
}

export interface CascadeOptions {
  viewport?: Viewport;
  // Variáveis customizadas herdadas do pai (escopo local).
  parentVars?: Record<string, string>;
}

function applicableRules(
  element: SimpleElement,
  rules: CssRule[],
  options: CascadeOptions,
  pseudo?: "before" | "after",
): CssRule[] {
  return rules
    .filter((rule) => {
      if (!mediaMatches(rule.media, options.viewport)) return false;
      if (
        rule.scheme &&
        options.viewport?.scheme &&
        rule.scheme !== options.viewport.scheme
      ) {
        return false;
      }
      const pseudoMatch = rule.selector.match(/::?(before|after)\s*$/i);
      if (pseudo) {
        if (!pseudoMatch || (pseudoMatch[1] ?? "").toLowerCase() !== pseudo) {
          return false;
        }
        const base = rule.selector.slice(0, pseudoMatch.index).trim() || "*";
        return matchesSelector(base, element);
      }
      if (pseudoMatch) return false;
      return matchesSelector(rule.selector, element);
    })
    .sort(normalPriority);
}

// Variáveis customizadas do elemento: theme + escopo herdado +
// regras que casam + inline. É o que resolve var(--inicio) local.
export function elementVariables(
  element: SimpleElement,
  rules: CssRule[],
  themeVars: Record<string, string>,
  inline: StyleMap,
  options: CascadeOptions = {},
): Record<string, string> {
  const vars = { ...themeVars, ...(options.parentVars ?? {}) };
  for (const rule of applicableRules(element, rules, options)) {
    for (const [property, value] of Object.entries(rule.declarations)) {
      if (property.startsWith("--")) vars[property] = value;
    }
  }
  for (const [property, value] of Object.entries(inline)) {
    if (property.startsWith("--")) {
      vars[property] = value.replace(/!important\s*$/i, "").trim();
    }
  }
  // Variável apontando para outra resolve no uso; aqui só achata
  // referência simples para quem lê o mapa direto.
  for (const [name, value] of Object.entries(vars)) {
    if (value.includes("var(")) vars[name] = resolveVars(value, vars);
  }
  return vars;
}

export function computeStyles(
  element: SimpleElement,
  rules: CssRule[],
  vars: Record<string, string>,
  inline: StyleMap,
  parentStyles: StyleMap,
  options: CascadeOptions = {},
  pseudo?: "before" | "after",
): StyleMap {
  const applicable = applicableRules(element, rules, options, pseudo);
  const styles: StyleMap = {};
  // Herda do pai; pseudo herda do elemento que o gera (quem chama
  // passa os estilos do elemento como parentStyles).
  for (const property of INHERITED_PROPERTIES) {
    const inherited = parentStyles[property];
    if (inherited) styles[property] = inherited;
  }
  const apply = (
    declarations: StyleMap,
    onlyImportant: boolean,
    important?: Set<string>,
  ) => {
    for (const [property, rawValue] of Object.entries(declarations)) {
      if (property.startsWith("--")) continue;
      const isImportant =
        important?.has(property) ?? /!important\s*$/i.test(rawValue);
      if (isImportant !== onlyImportant) continue;
      const value = rawValue.replace(/!important\s*$/i, "").trim();
      for (const [expanded, expandedValue] of expandShorthand(
        property,
        resolveVars(value, vars),
      )) {
        if (
          CSS_PROPERTIES.includes(expanded) ||
          (pseudo && expanded === "content")
        ) {
          styles[expanded] = expandedValue.replace(/\s+/g, " ").trim();
        }
      }
    }
  };
  for (const rule of applicable)
    apply(rule.declarations, false, rule.important);
  // Classes utilitárias do Tailwind (quando o CSS gerado não veio
  // na página).
  if (!pseudo) {
    for (const className of element.classes) {
      const declarations = interpretTailwind(className, vars);
      if (declarations) Object.assign(styles, declarations);
    }
    apply(inline, false);
  }
  // !important por último: regra importante vence inline normal;
  // inline importante vence tudo. Entre importantes, a layer
  // inverte (importantPriority).
  for (const rule of [...applicable].sort(importantPriority)) {
    apply(rule.declarations, true, rule.important);
  }
  if (!pseudo) apply(inline, true);
  // inherit/initial/unset não são valor de layout.
  for (const [property, value] of Object.entries(styles)) {
    if (value === "inherit" && parentStyles[property]) {
      styles[property] = parentStyles[property];
    } else if (["initial", "unset", "revert"].includes(value)) {
      delete styles[property];
    }
  }
  return styles;
}

// --- Tailwind: utilitárias mais comuns -> declarações ---

const DEFAULT_COLORS: Record<string, string> = {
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

function tailwindColor(
  name: string,
  vars: Record<string, string>,
): string | null {
  return vars[`--color-${name}`] ?? DEFAULT_COLORS[name] ?? null;
}

function spacingValue(value: string): string | null {
  if (value === "px") return "1px";
  if (value === "full") return "100%";
  if (value === "auto") return "auto";
  if (value === "0") return "0px";
  const fraction = value.match(/^(\d+)\/(\d+)$/);
  if (fraction) {
    return `${(Number(fraction[1]) / Number(fraction[2])) * 100}%`;
  }
  const amount = Number(value);
  return Number.isNaN(amount) ? null : `${amount * 4}px`;
}

const TEXT_SIZES: Record<string, [string, string]> = {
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

const FONT_WEIGHTS: Record<string, string> = {
  thin: "100",
  light: "300",
  normal: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
  extrabold: "800",
};

const BORDER_RADII: Record<string, string> = {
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

const FIXED_UTILITIES: Record<string, StyleMap> = {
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

const SPACING_UTILITIES: Record<string, string[]> = {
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

export function interpretTailwind(
  className: string,
  vars: Record<string, string>,
): StyleMap | null {
  // Variantes (hover:, md:, dark:) ficam fora da captura base.
  if (className.includes(":")) return null;
  const arbitrary = className.match(/^([\w-]+)-\[(.+)\]$/);
  const name = arbitrary?.[1] ?? className;
  const rawValue = arbitrary?.[2]?.replace(/_/g, " ");

  const fixed = FIXED_UTILITIES[name];
  if (fixed) return fixed;

  const match = name.match(/^([a-z-]+)-(.+)$/);
  if (!match) return null;
  const prefix = match[1] ?? "";
  const rest = match[2] ?? "";

  const spacingProperties = SPACING_UTILITIES[prefix];
  if (spacingProperties) {
    const measure = rawValue ?? spacingValue(rest);
    if (!measure) return null;
    return Object.fromEntries(
      spacingProperties.map((property) => [property, measure]),
    );
  }
  if (prefix === "bg") {
    const color = rawValue ?? tailwindColor(rest, vars);
    return color ? { "background-color": color } : null;
  }
  if (prefix === "text") {
    const size = TEXT_SIZES[rest];
    if (size?.[0] && size[1]) {
      return { "font-size": size[0], "line-height": size[1] };
    }
    const color = rawValue ?? tailwindColor(rest, vars);
    return color ? { color } : null;
  }
  if (prefix === "font") {
    const weight = FONT_WEIGHTS[rest];
    return weight ? { "font-weight": weight } : null;
  }
  if (prefix === "rounded") {
    const radius = rawValue ?? BORDER_RADII[rest];
    return radius ? { "border-radius": radius } : null;
  }
  if (prefix === "border") {
    const color = tailwindColor(rest, vars);
    if (color) return { "border-color": color };
    if (/^\d+$/.test(rest)) {
      return { "border-width": `${rest}px`, "border-style": "solid" };
    }
    return null;
  }
  if (prefix === "grid-cols" && /^\d+$/.test(rest)) {
    return { "grid-template-columns": `repeat(${rest}, minmax(0, 1fr))` };
  }
  if (prefix === "opacity" && /^\d+$/.test(rest)) {
    return { opacity: String(Number(rest) / 100) };
  }
  if (prefix === "leading") {
    const measure = spacingValue(rest);
    return measure ? { "line-height": measure } : null;
  }
  return null;
}
