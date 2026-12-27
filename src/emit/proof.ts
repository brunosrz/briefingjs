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
    stack.push(...current.children);
  }
  return total;
}

function countInstances(node: CaptureNode): number {
  let total = 0;
  const stack = [node];
  while (stack.length) {
    const current = stack.pop() as CaptureNode;
    if (current.component) total += 1;
    stack.push(...current.children);
  }
  return total;
}

function sectionsOf(screen: Screen): string[] {
  const sections: string[] = [];
  const visit = (node: CaptureNode): void => {
    if (SECTION_TAGS.has(node.tag)) sections.push(selectorOf(node));
    for (const child of node.children) visit(child);
  };
  visit(screen.root);
  return sections;
}

// Primeiro texto da subárvore, para identificar a instância.
function firstText(node: CaptureNode): string | null {
  if (node.text) return node.text;
  for (const child of node.children) {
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
  const hidden = node.hidden ? " /* hidden */" : "";
  const library = node.library
    ? ` /* library: ${node.library.origin}/${node.library.name} */`
    : "";
  return `${hidden}${library}`;
}

function declarationsOf(
  node: CaptureNode,
  parentStyles: Record<string, string>,
): string[] {
  const declarations: string[] = [];
  if (node.rect)
    declarations.push(
      `width: ${Math.round(node.rect.width)}px; ` +
        `height: ${Math.round(node.rect.height)}px;`,
    );
  for (const group of PROPERTY_GROUPS) {
    const parts = group
      .filter((property) => {
        const value = node.styles[property];
        if (!value || value === "none") return false;
        return !(INHERITED.has(property) && parentStyles[property] === value);
      })
      .map((property) => `${property}: ${node.styles[property]};`);
    if (parts.length) declarations.push(parts.join(" "));
  }
  if (node.text)
    declarations.push(`content: "${node.text.replace(/"/g, "'")}";`);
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
  if (node.component && !context.expandInstances) {
    const name = context.componentNames.get(node.component) ?? node.component;
    const text = firstText(node);
    lines.push(
      `${indent}@instance ${name}` +
        `${text ? ` "${text.slice(0, 60)}"` : ""};${suffix}`,
    );
    return;
  }

  const declarations = declarationsOf(node, parentStyles);
  const empty =
    node.children.length === 0 && !node.text && !LEAF_TAGS.has(node.tag);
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
  for (const child of node.children)
    renderNode(child, depth + 1, context, lines, node.styles);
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
    ...Object.keys(reference.styles),
    ...Object.keys(other.styles),
  ]);
  const changes = [...properties]
    .filter((property) => reference.styles[property] !== other.styles[property])
    .map((property) => `${property}: ${other.styles[property] ?? "(sem)"}`);
  if (changes.length) differences.push(`${here} { ${changes.join("; ")} }`);
  const total = Math.max(reference.children.length, other.children.length);
  for (let index = 0; index < total; index += 1) {
    const referenceChild = reference.children[index];
    const otherChild = other.children[index];
    if (referenceChild && otherChild)
      differences.push(...styleDifferences(referenceChild, otherChild, here));
    else if (otherChild)
      differences.push(
        `${here} > ${selectorOf(otherChild)} /* só neste size */`,
      );
    else if (referenceChild)
      differences.push(
        `${here} > ${selectorOf(referenceChild)} /* ausente neste size */`,
      );
  }
  return differences;
}

export function generateProof(bundle: CaptureBundle): string {
  const lines: string[] = [];
  const componentNames = new Map(
    bundle.components.map((component) => [component.id, component.name]),
  );
  const routes = [...new Set(bundle.screens.map((screen) => screen.route))];
  const totalInstances = bundle.screens.reduce(
    (sum, screen) => sum + countInstances(screen.root),
    0,
  );

  lines.push(
    "/* ============================================================",
    "   briefing — prova de build (.txt)",
    `   project: ${bundle.project.name} (${bundle.project.framework}) · ` +
      `captureMode: ${bundle.captureMode}` +
      `${bundle.browser ? ` (${bundle.browser})` : ""}`,
    `   gerado em: ${bundle.generatedAt}`,
    `   screens: ${bundle.screens.length} (${routes.length} route(s) × sizes) · ` +
      `components: ${bundle.components.length} · ` +
      `instâncias: ${totalInstances} · library: ${bundle.library.length}`,
    `   theme: ${Object.keys(bundle.theme.light).length} variáveis claras, ` +
      `${Object.keys(bundle.theme.dark).length} escuras` +
      (bundle.theme.defaultMode
        ? ` (padrão do site: ${bundle.theme.defaultMode})`
        : ""),
  );
  for (const warning of bundle.warnings) lines.push(`   aviso: ${warning}`);
  lines.push(
    "   ============================================================ */",
    "",
    "/* ---------- variáveis ---------- */",
  );
  variableBlock(
    "theme light",
    ':root[data-theme="light"]',
    bundle.theme.light,
    lines,
  );
  variableBlock(
    "theme dark",
    ':root[data-theme="dark"]',
    bundle.theme.dark,
    lines,
  );

  lines.push("/* ---------- components ---------- */");
  if (bundle.components.length === 0)
    lines.push("/* NENHUM component detectado */", "");
  for (const component of bundle.components) {
    const variants = component.variants?.length
      ? ` · variants: ${component.variants.join(", ")}`
      : "";
    lines.push(
      `/* @component ${component.name} — ${component.occurrences} ocorrências${variants} */`,
    );
    renderNode(
      component.model,
      0,
      { componentNames, expandInstances: true },
      lines,
    );
    lines.push("");
  }

  if (bundle.library.length) {
    lines.push("/* ---------- library reconhecida ---------- */");
    for (const item of bundle.library) {
      const variants = item.variants?.length
        ? ` variants=[${item.variants.join(", ")}]`
        : "";
      const sizes = item.sizes?.length
        ? ` sizes=[${item.sizes.join(", ")}]`
        : "";
      lines.push(
        `/* ${item.origin}/${item.name}${variants}${sizes} uses=${item.uses.length} */`,
      );
    }
    lines.push("");
  }

  lines.push("/* ---------- screens ---------- */");
  // Árvore completa uma vez por rota, no maior tamanho; os demais
  // entram no resumo e no diff de estilos, para a prova não virar
  // a mesma árvore repetida por tamanho.
  for (const route of routes) {
    const screens = bundle.screens.filter((screen) => screen.route === route);
    const main = screens.reduce((widest, screen) =>
      screen.size.width > widest.size.width ? screen : widest,
    );
    for (const screen of screens)
      lines.push(
        `/* @screen ${screen.route} "${screen.title}" ${screen.size.name} ` +
          `${screen.size.width}×${screen.size.height} — ` +
          `${countNodes(screen.root)} nós, ` +
          `${countInstances(screen.root)} instâncias */`,
      );
    lines.push(`/* seções: ${sectionsOf(main).join(" · ")} */`);
    renderNode(main.root, 0, { componentNames, expandInstances: false }, lines);
    for (const screen of screens) {
      if (screen === main) continue;
      const differences = styleDifferences(main.root, screen.root);
      lines.push(
        `/* @screen ${screen.route} ${screen.size.name}: ` +
          `${differences.length} nó(s) com estilo diferente do ` +
          `${main.size.name} */`,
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
