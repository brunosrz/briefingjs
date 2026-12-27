// Pré-processadores de estilo sem dependência: Less, SCSS e CSS com
// nesting viram CSS plano para o parser da cascata (core/css.ts).
// Cobre variáveis (@nome no Less, $nome no SCSS), nesting com &,
// mixins simples (.nome() / @mixin + @include), at-regras aninhadas
// (@media borbulha combinando) e comentários //. Função/mixin com
// argumento, @extend e interpolação ficam de fora: o que não é
// entendido é preservado ou ignorado, nunca inventado.

export type StyleKind = "css" | "less" | "scss";

export function styleKindOf(rel: string, href: string): StyleKind | null {
  const path = (href.split(/[?#]/)[0] ?? "").toLowerCase();
  if (rel.includes("less") || path.endsWith(".less")) return "less";
  if (
    rel.includes("scss") ||
    rel.includes("sass") ||
    path.endsWith(".scss") ||
    path.endsWith(".sass")
  ) {
    return "scss";
  }
  if (rel === "stylesheet" || path.endsWith(".css")) return "css";
  return null;
}

// Divide pelo separador só no nível de cima: parênteses, colchetes
// e strings protegem o separador que está dentro deles.
export function splitTopLevel(text: string, separator = ","): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (quote) {
      current += char;
      if (char === "\\") current += text[++i] ?? "";
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if (char === separator && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

interface Block {
  // Seletor, at-regra, declaração solta ou variável.
  prelude: string;
  // Corpo entre chaves; null quando termina em ";" ou no fim.
  body: string | null;
}

// Remove /* */ sempre e // fora de parênteses (para não comer
// url(//cdn)) nos pré-processadores.
function stripComments(text: string, kind: StyleKind): string {
  let output = "";
  let quote: string | null = null;
  let parens = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    const next = text[i + 1] ?? "";
    if (quote) {
      output += char;
      if (char === "\\") output += text[++i] ?? "";
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      output += char;
      continue;
    }
    if (char === "(") parens++;
    else if (char === ")") parens = Math.max(0, parens - 1);
    if (char === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 1;
      output += " ";
      continue;
    }
    if (kind !== "css" && char === "/" && next === "/" && parens === 0) {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end - 1;
      continue;
    }
    output += char;
  }
  return output;
}

// Blocos de primeiro nível: prelúdio até "{", ";" ou "}" de cima,
// com o corpo balanceado quando há chaves.
function topBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let start = 0;
  while (start < text.length) {
    let depth = 0;
    let quote: string | null = null;
    let end = start;
    for (; end < text.length; end++) {
      const char = text[end] ?? "";
      if (quote) {
        if (char === "\\") end++;
        else if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") quote = char;
      else if (char === "(" || char === "[") depth++;
      else if (char === ")" || char === "]") depth--;
      else if (depth === 0 && "{;}".includes(char)) break;
    }
    const prelude = text.slice(start, end).trim();
    if (text[end] !== "{") {
      if (prelude) blocks.push({ prelude, body: null });
      start = end + 1;
      continue;
    }
    let braces = 1;
    let bodyQuote: string | null = null;
    let cursor = end + 1;
    for (; cursor < text.length && braces > 0; cursor++) {
      const char = text[cursor] ?? "";
      if (bodyQuote) {
        if (char === "\\") cursor++;
        else if (char === bodyQuote) bodyQuote = null;
        continue;
      }
      if (char === '"' || char === "'") bodyQuote = char;
      else if (char === "{") braces++;
      else if (char === "}") braces--;
    }
    blocks.push({ prelude, body: text.slice(end + 1, cursor - 1) });
    start = cursor;
  }
  return blocks;
}

interface FlattenContext {
  kind: StyleKind;
  variables: Map<string, string>;
  mixins: Map<string, string>;
}

const LESS_VARIABLE = /^@([\w-]+)\s*:\s*([\s\S]+)$/;
const SCSS_VARIABLE = /^\$([\w-]+)\s*:\s*([\s\S]+)$/;
const LESS_MIXIN_DEFINITION = /^([.#][\w-]+)\s*\([^)]*\)$/;
const LESS_MIXIN_CALL = /^([.#][\w-]+)\s*(?:\([^)]*\))?$/;
const SCSS_MIXIN_DEFINITION = /^@mixin\s+([\w-]+)/;
const SCSS_MIXIN_CALL = /^@include\s+([\w-]+)/;
const GROUP_AT_RULE =
  /^@(media|supports|layer|container|document|scope)\b\s*([\s\S]*)$/i;

function variableDeclaration(
  prelude: string,
  kind: StyleKind,
): [string, string] | null {
  const match =
    kind === "less"
      ? prelude.match(LESS_VARIABLE)
      : kind === "scss"
        ? prelude.match(SCSS_VARIABLE)
        : null;
  return match?.[1] && match[2] !== undefined
    ? [match[1], match[2].trim()]
    : null;
}

function mixinDefinition(prelude: string, kind: StyleKind): string | undefined {
  if (kind === "less") return prelude.match(LESS_MIXIN_DEFINITION)?.[1];
  if (kind === "scss") return prelude.match(SCSS_MIXIN_DEFINITION)?.[1];
  return undefined;
}

// Variável pode apontar para outra (Less resolve preguiçoso):
// repete a substituição até estabilizar, com teto de voltas.
function substituteVariables(value: string, context: FlattenContext): string {
  const pattern = context.kind === "scss" ? /\$([\w-]+)/g : /@([\w-]+)/g;
  let result = value;
  for (let pass = 0; pass < 5; pass++) {
    const replaced = result.replace(
      pattern,
      (whole, name: string) => context.variables.get(name) ?? whole,
    );
    if (replaced === result) break;
    result = replaced;
  }
  return result;
}

function combineSelectors(parents: string[], children: string[]): string[] {
  if (parents.length === 0) return children;
  const combined: string[] = [];
  for (const parent of parents) {
    for (const child of children) {
      combined.push(
        child.includes("&")
          ? child.replaceAll("&", parent)
          : `${parent} ${child}`,
      );
    }
  }
  return combined;
}

// Achata um corpo: declarações do seletor atual são devolvidas,
// regras aninhadas e at-regras viram CSS plano em `output`.
function flattenBody(
  body: string,
  selectors: string[],
  context: FlattenContext,
  output: string[],
): string[] {
  const declarations: string[] = [];
  for (const block of topBlocks(body)) {
    const { prelude } = block;
    if (!prelude) continue;

    if (block.body === null) {
      const variable = variableDeclaration(prelude, context.kind);
      if (variable) {
        context.variables.set(variable[0], variable[1]);
        continue;
      }
      const callName =
        context.kind === "less"
          ? prelude.match(LESS_MIXIN_CALL)?.[1]
          : context.kind === "scss"
            ? prelude.match(SCSS_MIXIN_CALL)?.[1]
            : undefined;
      const mixinBody = callName ? context.mixins.get(callName) : undefined;
      if (mixinBody !== undefined) {
        declarations.push(
          ...flattenBody(mixinBody, selectors, context, output),
        );
        continue;
      }
      if (prelude.startsWith("@")) {
        // Só @import sobrevive (quem resolve import vem depois);
        // @charset/@extend e afins não têm efeito na cascata.
        if (/^@import\b/i.test(prelude)) output.push(`${prelude};`);
        continue;
      }
      declarations.push(prelude);
      continue;
    }

    const group = prelude.match(GROUP_AT_RULE);
    if (group?.[1]) {
      const condition = `@${group[1].toLowerCase()} ${(group[2] ?? "").trim()}`;
      const inner: string[] = [];
      const own = flattenBody(block.body, selectors, context, inner);
      const pieces = [
        ...(own.length && selectors.length
          ? [`${selectors.join(", ")} { ${own.join("; ")}; }`]
          : []),
        ...inner,
      ];
      if (pieces.length) output.push(`${condition} { ${pieces.join("\n")} }`);
      continue;
    }

    const mixinName = mixinDefinition(prelude, context.kind);
    if (mixinName) {
      context.mixins.set(mixinName, block.body);
      continue;
    }

    if (prelude.startsWith("@")) {
      // @font-face, @keyframes, @theme, @page: emite como veio,
      // só com as variáveis substituídas no corpo.
      output.push(`${prelude} { ${substituteVariables(block.body, context)} }`);
      continue;
    }

    const combined = combineSelectors(selectors, splitTopLevel(prelude));
    const inner: string[] = [];
    const own = flattenBody(block.body, combined, context, inner);
    if (own.length)
      output.push(`${combined.join(", ")} { ${own.join("; ")}; }`);
    output.push(...inner);
  }
  return declarations.map((declaration) =>
    substituteVariables(declaration, context),
  );
}

export function flattenStyles(text: string, kind: StyleKind): string {
  const context: FlattenContext = {
    kind,
    variables: new Map(),
    mixins: new Map(),
  };
  const clean = stripComments(text, kind);
  // Primeira passada registra variáveis e mixins de primeiro nível
  // definidos depois do uso (Less é preguiçoso; SCSS, nem sempre).
  for (const block of topBlocks(clean)) {
    if (block.body === null) {
      const variable = variableDeclaration(block.prelude, kind);
      if (variable) context.variables.set(variable[0], variable[1]);
    } else {
      const mixinName = mixinDefinition(block.prelude, kind);
      if (mixinName) context.mixins.set(mixinName, block.body);
    }
  }
  const output: string[] = [];
  flattenBody(clean, [], context, output);
  return output.join("\n");
}
