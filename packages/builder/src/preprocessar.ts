// Pré-processadores de estilo sem dependência: Less, SCSS e CSS
// com nesting viram CSS plano que o parser da cascata (css.ts)
// entende. Cobre o que aparece em projeto real: variáveis
// (@nome no Less, $nome no SCSS), nesting com &, mixins simples
// (.nome() / @mixin + @include), @media aninhado (borbulha pra
// fora combinando condições) e comentários //. Não é um compilador
// completo: função/mixin com argumento, @extend e interpolação
// ficam de fora — o que não entende, preserva como está.

export type TipoEstilo = "css" | "less" | "scss";

export function tipoDoEstilo(rel: string, href: string): TipoEstilo | null {
  const caminho = href.split(/[?#]/)[0]?.toLowerCase() ?? "";
  if (rel.includes("less") || caminho.endsWith(".less")) return "less";
  if (
    rel.includes("scss") ||
    rel.includes("sass") ||
    caminho.endsWith(".scss") ||
    caminho.endsWith(".sass")
  )
    return "scss";
  if (rel === "stylesheet" || caminho.endsWith(".css")) return "css";
  return null;
}

interface Bloco {
  // Prelúdio: seletor, @media ..., declaração solta ou variável.
  prelude: string;
  // Corpo entre chaves; null quando termina em ; ou é o fim.
  corpo: string | null;
}

// Divide o texto em blocos de primeiro nível respeitando strings,
// parênteses e colchetes. Comentário /* */ e // (Less/SCSS, fora
// de parênteses pra não comer url(//cdn)) saem antes.
function limparComentarios(texto: string, tipo: TipoEstilo): string {
  let saida = "";
  let i = 0;
  let aspas: string | null = null;
  let parenteses = 0;
  while (i < texto.length) {
    const c = texto[i] ?? "";
    const proximo = texto[i + 1] ?? "";
    if (aspas) {
      saida += c;
      if (c === "\\") {
        saida += proximo;
        i += 2;
        continue;
      }
      if (c === aspas) aspas = null;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      aspas = c;
      saida += c;
      i++;
      continue;
    }
    if (c === "(") parenteses++;
    if (c === ")") parenteses = Math.max(0, parenteses - 1);
    if (c === "/" && proximo === "*") {
      const fim = texto.indexOf("*/", i + 2);
      i = fim === -1 ? texto.length : fim + 2;
      saida += " ";
      continue;
    }
    if (tipo !== "css" && c === "/" && proximo === "/" && parenteses === 0) {
      const fim = texto.indexOf("\n", i);
      i = fim === -1 ? texto.length : fim;
      continue;
    }
    saida += c;
    i++;
  }
  return saida;
}

function blocos(texto: string): Bloco[] {
  const saida: Bloco[] = [];
  let i = 0;
  while (i < texto.length) {
    // Prelúdio até { ; ou } de primeiro nível.
    let j = i;
    let parenteses = 0;
    let colchetes = 0;
    let aspas: string | null = null;
    while (j < texto.length) {
      const c = texto[j] ?? "";
      if (aspas) {
        if (c === "\\") j++;
        else if (c === aspas) aspas = null;
      } else if (c === '"' || c === "'") aspas = c;
      else if (c === "(") parenteses++;
      else if (c === ")") parenteses--;
      else if (c === "[") colchetes++;
      else if (c === "]") colchetes--;
      else if (parenteses === 0 && colchetes === 0 && "{;}".includes(c)) break;
      j++;
    }
    const prelude = texto.slice(i, j).trim();
    const delimitador = texto[j];
    if (delimitador === "{") {
      let profundidade = 1;
      let k = j + 1;
      let aspasCorpo: string | null = null;
      while (k < texto.length && profundidade > 0) {
        const c = texto[k] ?? "";
        if (aspasCorpo) {
          if (c === "\\") k++;
          else if (c === aspasCorpo) aspasCorpo = null;
        } else if (c === '"' || c === "'") aspasCorpo = c;
        else if (c === "{") profundidade++;
        else if (c === "}") profundidade--;
        k++;
      }
      saida.push({ prelude, corpo: texto.slice(j + 1, k - 1) });
      i = k;
    } else {
      if (prelude) saida.push({ prelude, corpo: null });
      i = j + 1;
    }
  }
  return saida;
}

// Divide por vírgula de primeiro nível (seletores, argumentos).
export function dividirTopo(texto: string, separador = ","): string[] {
  const partes: string[] = [];
  let atual = "";
  let parenteses = 0;
  let colchetes = 0;
  let aspas: string | null = null;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i] ?? "";
    if (aspas) {
      atual += c;
      if (c === "\\") atual += texto[++i] ?? "";
      else if (c === aspas) aspas = null;
      continue;
    }
    if (c === '"' || c === "'") aspas = c;
    else if (c === "(") parenteses++;
    else if (c === ")") parenteses--;
    else if (c === "[") colchetes++;
    else if (c === "]") colchetes--;
    if (c === separador && parenteses === 0 && colchetes === 0) {
      partes.push(atual.trim());
      atual = "";
    } else atual += c;
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

interface Contexto {
  tipo: TipoEstilo;
  variaveis: Map<string, string>;
  mixins: Map<string, string>;
}

const RE_VAR_LESS = /^@([\w-]+)\s*:\s*([\s\S]+)$/;
const RE_VAR_SCSS = /^\$([\w-]+)\s*:\s*([\s\S]+)$/;
const RE_MIXIN_LESS = /^([.#][\w-]+)\s*\([^)]*\)$/;
const RE_CHAMADA_LESS = /^([.#][\w-]+)\s*(?:\([^)]*\))?$/;
const RE_AT_REGRA =
  /^@(media|supports|layer|container|document|scope)\b\s*([\s\S]*)$/i;

function substituirVariaveis(valor: string, ctx: Contexto): string {
  let resultado = valor;
  // Less é preguiçoso e variável pode apontar pra outra: repete.
  for (let volta = 0; volta < 5; volta++) {
    const antes = resultado;
    resultado = resultado.replace(
      ctx.tipo === "scss" ? /\$([\w-]+)/g : /@([\w-]+)/g,
      (inteiro, nome: string) => ctx.variaveis.get(nome) ?? inteiro,
    );
    if (resultado === antes) break;
  }
  return resultado;
}

function combinarSeletores(pais: string[], filhos: string[]): string[] {
  if (pais.length === 0) return filhos;
  const saida: string[] = [];
  for (const pai of pais) {
    for (const filho of filhos) {
      saida.push(
        filho.includes("&")
          ? filho.replaceAll("&", pai)
          : `${pai} ${filho}`,
      );
    }
  }
  return saida;
}

// Achata um corpo: declarações do seletor atual vão pra `declaracoes`,
// regras aninhadas e at-regras viram CSS plano em `saida`.
function achatarCorpo(
  corpo: string,
  seletores: string[],
  condicoes: string[],
  ctx: Contexto,
  saida: string[],
): string[] {
  const declaracoes: string[] = [];
  for (const bloco of blocos(corpo)) {
    const { prelude } = bloco;
    if (!prelude) continue;

    if (bloco.corpo === null) {
      // Variável de pré-processador (global, simplificação).
      const varLess = ctx.tipo === "less" ? prelude.match(RE_VAR_LESS) : null;
      const varScss = ctx.tipo === "scss" ? prelude.match(RE_VAR_SCSS) : null;
      const variavel = varLess ?? varScss;
      if (variavel?.[1] && variavel[2] !== undefined) {
        ctx.variaveis.set(variavel[1], variavel[2].trim());
        continue;
      }
      // Chamada de mixin: entra o corpo dele no lugar.
      const chamadaLess =
        ctx.tipo === "less" ? prelude.match(RE_CHAMADA_LESS) : null;
      const chamadaScss =
        ctx.tipo === "scss" ? prelude.match(/^@include\s+([\w-]+)/) : null;
      const nomeMixin = chamadaLess?.[1] ?? chamadaScss?.[1];
      if (nomeMixin && ctx.mixins.has(nomeMixin)) {
        declaracoes.push(
          ...achatarCorpo(
            ctx.mixins.get(nomeMixin) ?? "",
            seletores,
            condicoes,
            ctx,
            saida,
          ),
        );
        continue;
      }
      if (prelude.startsWith("@")) {
        // @import/@charset/@extend etc.: preserva pra quem resolve
        // import depois; o parser da cascata ignora o resto.
        if (/^@import\b/i.test(prelude)) saida.push(`${prelude};`);
        continue;
      }
      declaracoes.push(prelude);
      continue;
    }

    // Com corpo: at-regra, mixin ou seletor aninhado.
    const atRegra = prelude.match(RE_AT_REGRA);
    if (atRegra?.[1]) {
      const condicao = `@${atRegra[1].toLowerCase()} ${(atRegra[2] ?? "").trim()}`;
      const internas: string[] = [];
      const decls = achatarCorpo(
        bloco.corpo,
        seletores,
        [...condicoes, condicao],
        ctx,
        internas,
      );
      const miolo = [
        ...(decls.length && seletores.length
          ? [`${seletores.join(", ")} { ${decls.join("; ")}; }`]
          : []),
        ...internas,
      ];
      if (miolo.length) saida.push(`${condicao} { ${miolo.join("\n")} }`);
      continue;
    }
    if (ctx.tipo === "scss" && /^@mixin\s+([\w-]+)/.test(prelude)) {
      const nome = prelude.match(/^@mixin\s+([\w-]+)/)?.[1];
      if (nome) ctx.mixins.set(nome, bloco.corpo);
      continue;
    }
    const mixinLess =
      ctx.tipo === "less" ? prelude.match(RE_MIXIN_LESS) : null;
    if (mixinLess?.[1]) {
      ctx.mixins.set(mixinLess[1], bloco.corpo);
      continue;
    }
    if (prelude.startsWith("@")) {
      // @font-face, @keyframes, @theme, @page: emite como veio,
      // com variáveis substituídas no corpo.
      saida.push(
        `${prelude} { ${substituirVariaveis(bloco.corpo, ctx)} }`,
      );
      continue;
    }
    const filhos = dividirTopo(prelude);
    const combinados = combinarSeletores(seletores, filhos);
    const internas: string[] = [];
    const decls = achatarCorpo(bloco.corpo, combinados, condicoes, ctx, internas);
    if (decls.length)
      saida.push(`${combinados.join(", ")} { ${decls.join("; ")}; }`);
    saida.push(...internas);
  }
  return declaracoes.map((d) => substituirVariaveis(d, ctx));
}

export function achatarEstilos(texto: string, tipo: TipoEstilo): string {
  const ctx: Contexto = { tipo, variaveis: new Map(), mixins: new Map() };
  const limpo = limparComentarios(texto, tipo);
  // Primeira passada só pra variáveis/mixins definidos depois do uso
  // (Less resolve preguiçoso; SCSS normalmente define antes).
  for (const bloco of blocos(limpo)) {
    if (bloco.corpo === null) {
      const variavel =
        (tipo === "less" ? bloco.prelude.match(RE_VAR_LESS) : null) ??
        (tipo === "scss" ? bloco.prelude.match(RE_VAR_SCSS) : null);
      if (variavel?.[1] && variavel[2] !== undefined)
        ctx.variaveis.set(variavel[1], variavel[2].trim());
    } else if (tipo === "less") {
      const mixin = bloco.prelude.match(RE_MIXIN_LESS);
      if (mixin?.[1]) ctx.mixins.set(mixin[1], bloco.corpo);
    } else if (tipo === "scss") {
      const mixin = bloco.prelude.match(/^@mixin\s+([\w-]+)/);
      if (mixin?.[1]) ctx.mixins.set(mixin[1], bloco.corpo);
    }
  }
  const saida: string[] = [];
  achatarCorpo(limpo, [], [], ctx, saida);
  return saida.join("\n");
}
