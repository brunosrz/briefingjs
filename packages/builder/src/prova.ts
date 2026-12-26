// Prova de build em .txt: pseudocódigo no espírito do CSS que o
// Figma exporta (seletor { propriedade: valor; } aninhado). Serve pra
// auditar o build sem abrir o .fig: se sair vazio, bugado ou com
// menos seções/componentes do que o site tem, o erro está provado
// aqui mesmo. Contêiner vazio e theme vazio são marcados, não
// escondidos.

import type { Bundle, No, Tela } from "./types.js";

const PROPS_LAYOUT = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "order",
  "align-self",
  "justify-self",
  "aspect-ratio",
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
  "overflow",
  "overflow-x",
  "overflow-y",
  "visibility",
  "transform",
  "object-fit",
  "fill",
  "stroke",
  "border-radius",
  "border-width",
  "border-style",
  "border-color",
  "box-shadow",
  "opacity",
];
const PROPS_COR = ["background-color", "background-image", "color"];
const PROPS_TEXTO = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-transform",
  "text-decoration",
  "font-style",
  "white-space",
];

function seletor(no: No): string {
  const id = no.id ? `#${no.id}` : "";
  const classes = no.classes.length ? `.${no.classes.join(".")}` : "";
  return `${no.tag}${id}${classes}`;
}

function contarNos(no: No): number {
  return 1 + no.filhos.reduce((s, f) => s + contarNos(f), 0);
}

function contarInstancias(no: No): number {
  return (
    (no.componente ? 1 : 0) +
    no.filhos.reduce((s, f) => s + contarInstancias(f), 0)
  );
}

function secoesDaTela(tela: Tela): string[] {
  const secoes: string[] = [];
  const andar = (no: No) => {
    if (["header", "section", "footer", "main", "dialog"].includes(no.tag)) {
      secoes.push(seletor(no));
    }
    for (const f of no.filhos) andar(f);
  };
  andar(tela.raiz);
  return secoes;
}

function textoCurto(no: No): string | null {
  if (no.texto) return no.texto;
  for (const f of no.filhos) {
    const t = textoCurto(f);
    if (t) return t;
  }
  return null;
}

interface Contexto {
  nomes: Map<string, string>; // id do componente -> nome
  expandirInstancias: boolean;
}

const FOLHAS = new Set([
  "::before",
  "::after",
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "input",
  "canvas",
  "img",
  "br",
  "hr",
  "source",
]);
const HERDADAS = new Set([
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
]);

function renderNo(
  no: No,
  nivel: number,
  ctx: Contexto,
  linhas: string[],
  paiEstilos: Record<string, string> = {},
): void {
  const ind = "  ".repeat(nivel);
  const oculto = no.oculto ? " /* oculto */" : "";
  const biblioteca = no.biblioteca
    ? ` /* biblioteca: ${no.biblioteca.origem}/${no.biblioteca.nome} */`
    : "";

  // Instância: não expande a árvore de novo, mostra o override de texto.
  if (no.componente && !ctx.expandirInstancias) {
    const nome = ctx.nomes.get(no.componente) ?? no.componente;
    const texto = textoCurto(no);
    linhas.push(
      `${ind}@instance ${nome}${texto ? ` "${texto.slice(0, 60)}"` : ""};${oculto}${biblioteca}`,
    );
    return;
  }

  const decls: string[] = [];
  if (no.retangulo) {
    decls.push(
      `width: ${Math.round(no.retangulo.largura)}px; height: ${Math.round(no.retangulo.altura)}px;`,
    );
  }
  for (const grupo of [PROPS_LAYOUT, PROPS_COR, PROPS_TEXTO]) {
    const partes = grupo
      .filter(
        (p) =>
          no.estilos[p] &&
          no.estilos[p] !== "none" &&
          // Herdada igual à do pai não repete (prova legível).
          !(HERDADAS.has(p) && paiEstilos[p] === no.estilos[p]),
      )
      .map((p) => `${p}: ${no.estilos[p]};`);
    if (partes.length) decls.push(partes.join(" "));
  }
  if (no.texto) decls.push(`content: "${no.texto.replace(/"/g, "'")}";`);

  const vazio = no.filhos.length === 0 && !no.texto && !FOLHAS.has(no.tag);
  if (vazio) {
    linhas.push(
      `${ind}${seletor(no)} { ${decls.join(" ")} } /* VAZIO */${oculto}${biblioteca}`,
    );
    return;
  }
  linhas.push(`${ind}${seletor(no)} {${oculto}${biblioteca}`);
  for (const decl of decls) linhas.push(`${ind}  ${decl}`);
  for (const filho of no.filhos)
    renderNo(filho, nivel + 1, ctx, linhas, no.estilos);
  linhas.push(`${ind}}`);
}

function blocoVariaveis(
  titulo: string,
  seletorCss: string,
  vars: Record<string, string>,
  linhas: string[],
): void {
  linhas.push(`/* ${titulo}: ${Object.keys(vars).length} variáveis */`);
  if (Object.keys(vars).length === 0) {
    linhas.push(`${seletorCss} { } /* VAZIO — theme não capturado */`);
    linhas.push("");
    return;
  }
  linhas.push(`${seletorCss} {`);
  for (const [nome, valor] of Object.entries(vars)) {
    linhas.push(`  ${nome}: ${valor};`);
  }
  linhas.push("}");
  linhas.push("");
}

function diferencasDeEstilo(a: No, b: No, caminho = ""): string[] {
  const aqui = caminho ? `${caminho} > ${seletor(b)}` : seletor(b);
  const saida: string[] = [];
  const props = new Set([...Object.keys(a.estilos), ...Object.keys(b.estilos)]);
  const mudancas = [...props]
    .filter((p) => a.estilos[p] !== b.estilos[p])
    .map((p) => `${p}: ${b.estilos[p] ?? "(sem)"}`);
  if (mudancas.length) saida.push(`${aqui} { ${mudancas.join("; ")} }`);
  const total = Math.max(a.filhos.length, b.filhos.length);
  for (let i = 0; i < total; i++) {
    const fa = a.filhos[i];
    const fb = b.filhos[i];
    if (fa && fb) saida.push(...diferencasDeEstilo(fa, fb, aqui));
    else if (fb) saida.push(`${aqui} > ${seletor(fb)} /* só neste tamanho */`);
    else if (fa)
      saida.push(`${aqui} > ${seletor(fa)} /* ausente neste tamanho */`);
  }
  return saida;
}

export function gerarProva(bundle: Bundle): string {
  const linhas: string[] = [];
  const nomes = new Map(bundle.componentes.map((c) => [c.id, c.nome]));
  const rotas = [...new Set(bundle.telas.map((t) => t.rota))];
  const totalInstancias = bundle.telas.reduce(
    (s, t) => s + contarInstancias(t.raiz),
    0,
  );

  linhas.push(
    "/* ============================================================",
  );
  linhas.push("   briefing — prova de build (.txt)");
  linhas.push(
    `   projeto: ${bundle.projeto.nome} (${bundle.projeto.framework}) · captura: ${bundle.captura}${bundle.navegador ? ` (${bundle.navegador})` : ""}`,
  );
  linhas.push(`   gerado em: ${bundle.geradoEm}`);
  linhas.push(
    `   telas: ${bundle.telas.length} (${rotas.length} rota(s) × tamanhos) · ` +
      `componentes: ${bundle.componentes.length} · instâncias: ${totalInstancias} · ` +
      `biblioteca: ${bundle.biblioteca.length}`,
  );
  linhas.push(
    `   theme: ${Object.keys(bundle.theme.claro).length} variáveis claras, ` +
      `${Object.keys(bundle.theme.escuro).length} escuras` +
      (bundle.theme.padrao ? ` (padrão do site: ${bundle.theme.padrao})` : ""),
  );
  for (const aviso of bundle.avisos) linhas.push(`   aviso: ${aviso}`);
  linhas.push(
    "   ============================================================ */",
  );
  linhas.push("");

  linhas.push("/* ---------- variáveis ---------- */");
  blocoVariaveis(
    "theme claro",
    ':root[data-tema="claro"]',
    bundle.theme.claro,
    linhas,
  );
  blocoVariaveis(
    "theme escuro",
    ':root[data-tema="escuro"]',
    bundle.theme.escuro,
    linhas,
  );

  linhas.push("/* ---------- componentes ---------- */");
  if (bundle.componentes.length === 0) {
    linhas.push("/* NENHUM componente detectado */");
    linhas.push("");
  }
  for (const componente of bundle.componentes) {
    const variantes = componente.variantes?.length
      ? ` · variantes: ${componente.variantes.join(", ")}`
      : "";
    linhas.push(
      `/* @component ${componente.nome} — ${componente.ocorrencias} ocorrências${variantes} */`,
    );
    renderNo(componente.modelo, 0, { nomes, expandirInstancias: true }, linhas);
    linhas.push("");
  }

  if (bundle.biblioteca.length) {
    linhas.push("/* ---------- biblioteca reconhecida ---------- */");
    for (const item of bundle.biblioteca) {
      const variantes = item.variantes?.length
        ? ` variantes=[${item.variantes.join(", ")}]`
        : "";
      const tamanhos = item.tamanhos?.length
        ? ` tamanhos=[${item.tamanhos.join(", ")}]`
        : "";
      linhas.push(
        `/* ${item.origem}/${item.nome}${variantes}${tamanhos} usos=${item.usos.length} */`,
      );
    }
    linhas.push("");
  }

  linhas.push("/* ---------- telas ---------- */");
  // Árvore completa uma vez por rota (no maior tamanho); os demais
  // tamanhos entram no resumo com contagem, pra prova não virar
  // repetição da mesma árvore 4 vezes.
  for (const rota of rotas) {
    const daRota = bundle.telas.filter((t) => t.rota === rota);
    const principal = daRota.reduce((a, b) =>
      b.tamanho.largura > a.tamanho.largura ? b : a,
    );
    for (const tela of daRota) {
      linhas.push(
        `/* @tela ${tela.rota} "${tela.titulo}" ${tela.tamanho.nome} ` +
          `${tela.tamanho.largura}×${tela.tamanho.altura} — ` +
          `${contarNos(tela.raiz)} nós, ${contarInstancias(tela.raiz)} instâncias */`,
      );
    }
    linhas.push(`/* seções: ${secoesDaTela(principal).join(" · ")} */`);
    renderNo(principal.raiz, 0, { nomes, expandirInstancias: false }, linhas);
    // Outros tamanhos: só o que muda de estilo em relação ao
    // principal (@media de verdade), sem repetir a árvore inteira.
    for (const tela of daRota) {
      if (tela === principal) continue;
      const diferencas = diferencasDeEstilo(principal.raiz, tela.raiz);
      linhas.push(
        `/* @tela ${tela.rota} ${tela.tamanho.nome}: ${diferencas.length} nó(s) com estilo diferente do ${principal.tamanho.nome} */`,
      );
      for (const diferenca of diferencas.slice(0, 80))
        linhas.push(`/*   ${diferenca} */`);
      if (diferencas.length > 80)
        linhas.push(`/*   ... e mais ${diferencas.length - 80} */`);
    }
    linhas.push("");
  }

  return `${linhas.join("\n")}\n`;
}
