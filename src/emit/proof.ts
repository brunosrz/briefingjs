// Prova de build em .txt: pseudocódigo no espírito do CSS que o
// Figma exporta (seletor { propriedade: valor; } aninhado). Serve
// para auditar o build sem abrir o .fig — se sair vazio, bugado
// ou com menos seções/componentes do que o site tem, o erro está
// provado aqui. Contêiner vazio e theme vazio são marcados, não
// escondidos. Os marcadores (@tela, @component, @instance, theme)
// são formato lido pelo gate de comparação: não mudar à toa.

import type { CaptureBundle, CaptureNode, Screen } from "../core/model.js";

// Propriedades que a prova mostra, agrupadas na ordem de leitura:
// layout, cor e texto. O resto do computed style é ruído aqui.
const LAYOUT_PROPERTIES = [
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
const COLOR_PROPERTIES = ["background-color", "background-image", "color"];
const TEXT_PROPERTIES = [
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
const PROPERTY_GROUPS = [LAYOUT_PROPERTIES, COLOR_PROPERTIES, TEXT_PROPERTIES];

// Herdada igual à do pai não repete: a prova continua legível e a
// mudança de verdade aparece onde acontece.
const INHERITED = new Set([
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "text-align",
]);

// Folha por natureza: sem filho e sem texto não é contêiner vazio.
const LEAF_TAGS = new Set([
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

const SECTION_TAGS = new Set(["header", "section", "footer", "main", "dialog"]);

function selectorOf(node: CaptureNode): string {
  const id = node.id ? `#${node.id}` : "";
  const classes = node.classes.length ? `.${node.classes.join(".")}` : "";
  return `${node.tag}${id}${classes}`;
}

function countNodes(node: CaptureNode): number {
  let total = 0;
  const stack = [node];
  while (stack.length) {
    const current = stack.pop() as CaptureNode;
    total += 1;
    stack.push(...current.filhos);
  }
  return total;
}

function countInstances(node: CaptureNode): number {
  let total = 0;
  const stack = [node];
  while (stack.length) {
    const current = stack.pop() as CaptureNode;
    if (current.componente) total += 1;
    stack.push(...current.filhos);
  }
  return total;
}

function sectionsOf(screen: Screen): string[] {
  const sections: string[] = [];
  const visit = (node: CaptureNode): void => {
    if (SECTION_TAGS.has(node.tag)) sections.push(selectorOf(node));
    for (const child of node.filhos) visit(child);
  };
  visit(screen.raiz);
  return sections;
}

// Primeiro texto da subárvore, para identificar a instância.
function firstText(node: CaptureNode): string | null {
  if (node.texto) return node.texto;
  for (const child of node.filhos) {
    const text = firstText(child);
    if (text) return text;
  }
  return null;
}

interface RenderContext {
  componentNames: Map<string, string>;
  expandInstances: boolean;
}

function nodeSuffix(node: CaptureNode): string {
  const hidden = node.oculto ? " /* oculto */" : "";
  const library = node.biblioteca
    ? ` /* biblioteca: ${node.biblioteca.origem}/${node.biblioteca.nome} */`
    : "";
  return `${hidden}${library}`;
}

function declarationsOf(
  node: CaptureNode,
  parentStyles: Record<string, string>,
): string[] {
  const declarations: string[] = [];
  if (node.retangulo)
    declarations.push(
      `width: ${Math.round(node.retangulo.largura)}px; ` +
        `height: ${Math.round(node.retangulo.altura)}px;`,
    );
  for (const group of PROPERTY_GROUPS) {
    const parts = group
      .filter((property) => {
        const value = node.estilos[property];
        if (!value || value === "none") return false;
        return !(INHERITED.has(property) && parentStyles[property] === value);
      })
      .map((property) => `${property}: ${node.estilos[property]};`);
    if (parts.length) declarations.push(parts.join(" "));
  }
  if (node.texto)
    declarations.push(`content: "${node.texto.replace(/"/g, "'")}";`);
  return declarations;
}

function renderNode(
  node: CaptureNode,
  depth: number,
  context: RenderContext,
  lines: string[],
  parentStyles: Record<string, string> = {},
): void {
  const indent = "  ".repeat(depth);
  const suffix = nodeSuffix(node);

  // Instância não expande a árvore de novo: o modelo já foi
  // impresso na seção de componentes; aqui vai o override de texto.
  if (node.componente && !context.expandInstances) {
    const name = context.componentNames.get(node.componente) ?? node.componente;
    const text = firstText(node);
    lines.push(
      `${indent}@instance ${name}` +
        `${text ? ` "${text.slice(0, 60)}"` : ""};${suffix}`,
    );
    return;
  }

  const declarations = declarationsOf(node, parentStyles);
  const empty =
    node.filhos.length === 0 && !node.texto && !LEAF_TAGS.has(node.tag);
  if (empty) {
    lines.push(
      `${indent}${selectorOf(node)} { ${declarations.join(" ")} }` +
        ` /* VAZIO */${suffix}`,
    );
    return;
  }
  lines.push(`${indent}${selectorOf(node)} {${suffix}`);
  for (const declaration of declarations)
    lines.push(`${indent}  ${declaration}`);
  for (const child of node.filhos)
    renderNode(child, depth + 1, context, lines, node.estilos);
  lines.push(`${indent}}`);
}

function variableBlock(
  title: string,
  cssSelector: string,
  variables: Record<string, string>,
  lines: string[],
): void {
  const entries = Object.entries(variables);
  lines.push(`/* ${title}: ${entries.length} variáveis */`);
  if (entries.length === 0) {
    lines.push(`${cssSelector} { } /* VAZIO — theme não capturado */`, "");
    return;
  }
  lines.push(`${cssSelector} {`);
  for (const [name, value] of entries) lines.push(`  ${name}: ${value};`);
  lines.push("}", "");
}

// O que muda de estilo entre o tamanho principal e outro tamanho,
// nó a nó na mesma posição: é o @media de verdade da rota.
function styleDifferences(
  reference: CaptureNode,
  other: CaptureNode,
  path = "",
): string[] {
  const here = path ? `${path} > ${selectorOf(other)}` : selectorOf(other);
  const differences: string[] = [];
  const properties = new Set([
    ...Object.keys(reference.estilos),
    ...Object.keys(other.estilos),
  ]);
  const changes = [...properties]
    .filter(
      (property) => reference.estilos[property] !== other.estilos[property],
    )
    .map((property) => `${property}: ${other.estilos[property] ?? "(sem)"}`);
  if (changes.length) differences.push(`${here} { ${changes.join("; ")} }`);
  const total = Math.max(reference.filhos.length, other.filhos.length);
  for (let index = 0; index < total; index += 1) {
    const referenceChild = reference.filhos[index];
    const otherChild = other.filhos[index];
    if (referenceChild && otherChild)
      differences.push(...styleDifferences(referenceChild, otherChild, here));
    else if (otherChild)
      differences.push(
        `${here} > ${selectorOf(otherChild)} /* só neste tamanho */`,
      );
    else if (referenceChild)
      differences.push(
        `${here} > ${selectorOf(referenceChild)} /* ausente neste tamanho */`,
      );
  }
  return differences;
}

export function generateProof(bundle: CaptureBundle): string {
  const lines: string[] = [];
  const componentNames = new Map(
    bundle.componentes.map((component) => [component.id, component.nome]),
  );
  const routes = [...new Set(bundle.telas.map((screen) => screen.rota))];
  const totalInstances = bundle.telas.reduce(
    (sum, screen) => sum + countInstances(screen.raiz),
    0,
  );

  lines.push(
    "/* ============================================================",
    "   briefing — prova de build (.txt)",
    `   projeto: ${bundle.projeto.nome} (${bundle.projeto.framework}) · ` +
      `captura: ${bundle.captura}` +
      `${bundle.navegador ? ` (${bundle.navegador})` : ""}`,
    `   gerado em: ${bundle.geradoEm}`,
    `   telas: ${bundle.telas.length} (${routes.length} rota(s) × tamanhos) · ` +
      `componentes: ${bundle.componentes.length} · ` +
      `instâncias: ${totalInstances} · biblioteca: ${bundle.biblioteca.length}`,
    `   theme: ${Object.keys(bundle.theme.claro).length} variáveis claras, ` +
      `${Object.keys(bundle.theme.escuro).length} escuras` +
      (bundle.theme.padrao ? ` (padrão do site: ${bundle.theme.padrao})` : ""),
  );
  for (const warning of bundle.avisos) lines.push(`   aviso: ${warning}`);
  lines.push(
    "   ============================================================ */",
    "",
    "/* ---------- variáveis ---------- */",
  );
  variableBlock(
    "theme claro",
    ':root[data-tema="claro"]',
    bundle.theme.claro,
    lines,
  );
  variableBlock(
    "theme escuro",
    ':root[data-tema="escuro"]',
    bundle.theme.escuro,
    lines,
  );

  lines.push("/* ---------- componentes ---------- */");
  if (bundle.componentes.length === 0)
    lines.push("/* NENHUM componente detectado */", "");
  for (const component of bundle.componentes) {
    const variants = component.variantes?.length
      ? ` · variantes: ${component.variantes.join(", ")}`
      : "";
    lines.push(
      `/* @component ${component.nome} — ${component.ocorrencias} ocorrências${variants} */`,
    );
    renderNode(
      component.modelo,
      0,
      { componentNames, expandInstances: true },
      lines,
    );
    lines.push("");
  }

  if (bundle.biblioteca.length) {
    lines.push("/* ---------- biblioteca reconhecida ---------- */");
    for (const item of bundle.biblioteca) {
      const variants = item.variantes?.length
        ? ` variantes=[${item.variantes.join(", ")}]`
        : "";
      const sizes = item.tamanhos?.length
        ? ` tamanhos=[${item.tamanhos.join(", ")}]`
        : "";
      lines.push(
        `/* ${item.origem}/${item.nome}${variants}${sizes} usos=${item.usos.length} */`,
      );
    }
    lines.push("");
  }

  lines.push("/* ---------- telas ---------- */");
  // Árvore completa uma vez por rota, no maior tamanho; os demais
  // entram no resumo e no diff de estilos, para a prova não virar
  // a mesma árvore repetida por tamanho.
  for (const route of routes) {
    const screens = bundle.telas.filter((screen) => screen.rota === route);
    const main = screens.reduce((widest, screen) =>
      screen.tamanho.largura > widest.tamanho.largura ? screen : widest,
    );
    for (const screen of screens)
      lines.push(
        `/* @tela ${screen.rota} "${screen.titulo}" ${screen.tamanho.nome} ` +
          `${screen.tamanho.largura}×${screen.tamanho.altura} — ` +
          `${countNodes(screen.raiz)} nós, ` +
          `${countInstances(screen.raiz)} instâncias */`,
      );
    lines.push(`/* seções: ${sectionsOf(main).join(" · ")} */`);
    renderNode(main.raiz, 0, { componentNames, expandInstances: false }, lines);
    for (const screen of screens) {
      if (screen === main) continue;
      const differences = styleDifferences(main.raiz, screen.raiz);
      lines.push(
        `/* @tela ${screen.rota} ${screen.tamanho.nome}: ` +
          `${differences.length} nó(s) com estilo diferente do ` +
          `${main.tamanho.nome} */`,
      );
      for (const difference of differences.slice(0, 80))
        lines.push(`/*   ${difference} */`);
      if (differences.length > 80)
        lines.push(`/*   ... e mais ${differences.length - 80} */`);
    }
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}
