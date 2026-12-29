// Componente nasce de repetição: subárvores com a mesma forma
// (tag, classe principal e forma dos filhos) aparecendo duas ou
// mais vezes viram um mestre só, e cada ocorrência vira instância.
//
// O nome é identidade semântica, nunca a tag genérica (Li, Div,
// Link, Campo...). Ele vem da captura, nesta ordem de evidência:
// biblioteca reconhecida, atributo de identidade (data-component,
// data-testid, data-slot, aria-label), id, classe semântica do
// projeto, heading/rótulo comum às ocorrências, seção ancestral,
// role — e, sem nada disso, um fallback descritivo que declara a
// própria limitação na proveniência.

import type { CaptureNode, ComponentModel, Screen } from "./model.js";
import { detectStateComponents } from "./state-diff.js";

// --- forma da subárvore ---------------------------------------------

// Assinatura estrutural com memo por nó: a mesma subárvore é
// consultada na detecção e de novo ao marcar as outras telas.
// Só a primeira classe define a forma — classe extra (um badge
// amber) é variante do mesmo componente, não outro componente.
// Filho repetido em sequência colapsa (card com um ou dois badges
// é o mesmo card) e pseudo-elemento não define forma.
type SignatureCache = Map<CaptureNode, string>;

function signature(node: CaptureNode, cache: SignatureCache): string {
  const known = cache.get(node);
  if (known !== undefined) return known;
  const childForms: string[] = [];
  for (const child of node.children) {
    if (child.tag === "::before" || child.tag === "::after") continue;
    const form = signature(child, cache);
    if (childForms[childForms.length - 1] !== form) childForms.push(form);
  }
  const result = `${node.tag}|${node.classes[0] ?? ""}|[${childForms.join(";")}]`;
  cache.set(node, result);
  return result;
}

function subtreeSize(
  node: CaptureNode,
  cache: Map<CaptureNode, number>,
): number {
  const known = cache.get(node);
  if (known !== undefined) return known;
  let size = 1;
  for (const child of node.children) size += subtreeSize(child, cache);
  cache.set(node, size);
  return size;
}

function collectClasses(
  node: CaptureNode,
  into = new Set<string>(),
): Set<string> {
  for (const name of node.classes) into.add(name);
  for (const child of node.children) collectClasses(child, into);
  return into;
}

// --- nome semântico ---------------------------------------------------

export const GENERIC_NAMES = new Set([
  "Li",
  "Div",
  "Link",
  "Campo",
  "Svg",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "Span",
  "P",
  "A",
  "Ul",
  "Ol",
  "Section",
  "Header",
  "Footer",
  "Main",
  "Nav",
  "Img",
  "Button",
  "Input",
  "Form",
  "Table",
  "Tr",
  "Td",
  "Label",
  "Item",
  "Card",
  "Box",
  "Container",
  "Wrapper",
  "Content",
  "Inner",
  "Text",
  "Icon",
  "Image",
  "Group",
  "Frame",
]);

export function isGenericName(name: string): boolean {
  // Além da lista, nome de uma ou duas letras (A, Ab) não identifica
  // componente nenhum.
  return GENERIC_NAMES.has(name) || /^[A-Z][a-z]?$/.test(name);
}

function pascalCase(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-zA-Z0-9]+/)
    .filter((part) => part !== "")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

// Papel do nó: entra como sufixo de um nome com contexto, nunca
// sozinho — é o que separa "Li" de "ProjetosItem".
const ROLE_BY_TAG: Record<string, string> = {
  li: "Item",
  a: "Link",
  button: "Botao",
  input: "Campo",
  select: "Campo",
  textarea: "Campo",
  label: "Rotulo",
  svg: "Icone",
  img: "Imagem",
  tr: "Linha",
  td: "Celula",
  th: "Celula",
  details: "Accordion",
  article: "Artigo",
  section: "Secao",
  nav: "Navegacao",
  header: "Cabecalho",
  footer: "Rodape",
  form: "Formulario",
  ul: "Lista",
  ol: "Lista",
  table: "Tabela",
  figure: "Figura",
  dialog: "Dialogo",
  h1: "Titulo",
  h2: "Titulo",
  h3: "Titulo",
  h4: "Titulo",
  h5: "Titulo",
  h6: "Titulo",
  p: "Texto",
  span: "Texto",
  div: "Bloco",
};

const MEANINGLESS_ROLES = new Set(["presentation", "none", "generic"]);

function declaredRole(node: CaptureNode): string | null {
  const role = node.attributes?.role?.trim().toLowerCase();
  return role && !MEANINGLESS_ROLES.has(role) ? role : null;
}

function roleSuffix(node: CaptureNode): string {
  const role = declaredRole(node);
  if (role) return pascalCase(role);
  return ROLE_BY_TAG[node.tag] ?? "Bloco";
}

// Classe utilitária (Tailwind e afins: bg-zinc-900, flex, p-4,
// hover:underline, w-[320px]) descreve aparência, não identidade.
// Classe semântica do projeto (pg-card, nav-link, hero-titulo) é
// nome esperando pra ser usado.
const UTILITY_PREFIXES = [
  "bg",
  "text",
  "font",
  "leading",
  "tracking",
  "border",
  "rounded",
  "shadow",
  "ring",
  "outline",
  "divide",
  "space",
  "gap",
  "p",
  "px",
  "py",
  "pt",
  "pb",
  "pl",
  "pr",
  "m",
  "mx",
  "my",
  "mt",
  "mb",
  "ml",
  "mr",
  "w",
  "h",
  "min-w",
  "max-w",
  "min-h",
  "max-h",
  "flex",
  "grid",
  "col",
  "row",
  "items",
  "justify",
  "content",
  "self",
  "place",
  "order",
  "grow",
  "shrink",
  "basis",
  "overflow",
  "object",
  "inset",
  "top",
  "bottom",
  "left",
  "right",
  "z",
  "opacity",
  "cursor",
  "select",
  "pointer-events",
  "transition",
  "duration",
  "ease",
  "delay",
  "animate",
  "transform",
  "translate",
  "rotate",
  "scale",
  "origin",
  "fill",
  "stroke",
  "list",
  "align",
  "whitespace",
  "break",
  "truncate",
  "sr",
  "not-sr",
  "visible",
  "invisible",
  "static",
  "fixed",
  "absolute",
  "relative",
  "sticky",
  "block",
  "inline",
  "hidden",
  "table",
  "float",
  "clear",
  "box",
  "aspect",
  "columns",
  "backdrop",
  "blur",
  "brightness",
  "contrast",
  "grayscale",
  "invert",
  "sepia",
  "saturate",
  "hue",
  "drop-shadow",
  "mix-blend",
  "bg-blend",
  "decoration",
  "underline",
  "overline",
  "line-through",
  "uppercase",
  "lowercase",
  "capitalize",
  "italic",
  "antialiased",
  "subpixel",
  "container",
  "prose",
];

const UTILITY_CLASSES = new Set([
  "flex",
  "grid",
  "block",
  "inline",
  "inline-block",
  "inline-flex",
  "hidden",
  "relative",
  "absolute",
  "fixed",
  "sticky",
  "static",
  "container",
  "sr-only",
  "truncate",
  "uppercase",
  "lowercase",
  "capitalize",
  "italic",
  "underline",
  "border",
  "rounded",
  "shadow",
  "transition",
  "transform",
  "grow",
  "shrink",
  "basis-auto",
  "w-full",
  "h-full",
  "text-left",
  "text-center",
  "text-right",
  "font-bold",
  "font-medium",
  "font-semibold",
  "font-normal",
  "items-center",
  "justify-center",
  "justify-between",
  "flex-col",
  "flex-row",
  "flex-wrap",
  "overflow-hidden",
  "overflow-auto",
  "pointer-events-none",
  "select-none",
  "cursor-pointer",
  "active",
  "open",
  "closed",
  "selected",
  "disabled",
  "visible",
  "invisible",
]);

function isUtilityClass(name: string): boolean {
  if (
    name.includes(":") ||
    name.includes("[") ||
    name.includes("/") ||
    name.length < 3 ||
    UTILITY_CLASSES.has(name) ||
    /^-?\d/.test(name) ||
    /^[a-f0-9]{6,}$/i.test(name)
  ) {
    return true;
  }
  return UTILITY_PREFIXES.some((prefix) => name.startsWith(`${prefix}-`));
}

// A melhor classe semântica: nome composto (nav-link,
// pg-card-projeto) vale mais que palavra solta, e palavra longa
// vale mais que curta.
function semanticClassName(classes: string[]): string | null {
  let best: string | null = null;
  let bestScore = -1;
  for (const name of classes) {
    if (isUtilityClass(name)) continue;
    const candidate = pascalCase(name);
    if (!candidate || isGenericName(candidate)) continue;
    const parts = name.split(/[-_]/).filter((part) => part.length > 1);
    const score = parts.length * 10 + Math.min(name.length, 24);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

// Primeiro texto curto da subárvore nas tags pedidas, em ordem de
// leitura. Texto longo é conteúdo, não nome.
function shortText(
  node: CaptureNode,
  tags: Set<string>,
  maxWords: number,
): string | null {
  if (tags.has(node.tag) && node.text?.trim()) {
    const text = node.text.trim().replace(/\s+/g, " ");
    if (text.split(" ").length <= maxWords && /[a-zA-ZÀ-ÿ]/.test(text)) {
      return text;
    }
  }
  for (const child of node.children) {
    const found = shortText(child, tags, maxWords);
    if (found) return found;
  }
  return null;
}

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const LABEL_TAGS = new Set(["button", "a", "strong", "summary", "label", "th"]);
const LANDMARK_TAGS = new Set([
  "header",
  "footer",
  "nav",
  "section",
  "article",
  "aside",
  "form",
]);

const SECTION_TAGS = new Set([
  "section",
  "article",
  "aside",
  "nav",
  "header",
  "footer",
  "main",
  "form",
]);

interface NameEvidence {
  name: string;
  provenance: string;
}

// Contexto da seção ancestral, da mais próxima pra mais distante:
// rótulo, id, classe semântica ou heading da seção nomeiam o que
// se repete dentro dela.
function ancestorContext(ancestors: CaptureNode[]): NameEvidence | null {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const ancestor = ancestors[i];
    if (!ancestor || ancestor.tag === "body" || ancestor.tag === "html") {
      continue;
    }
    const label =
      ancestor.attributes?.["aria-label"] ??
      ancestor.attributes?.["data-component"] ??
      ancestor.attributes?.["data-testid"];
    if (label) {
      const name = pascalCase(label);
      if (name && !isGenericName(name)) {
        return {
          name,
          provenance: `seção ancestral <${ancestor.tag}> rotulada`,
        };
      }
    }
    if (ancestor.id && !/^\d+$/.test(ancestor.id)) {
      const name = pascalCase(ancestor.id);
      if (name) {
        return { name, provenance: `seção ancestral #${ancestor.id}` };
      }
    }
    const className = semanticClassName(ancestor.classes);
    if (className) {
      return {
        name: className,
        provenance: `classe da seção ancestral <${ancestor.tag}>`,
      };
    }
    if (SECTION_TAGS.has(ancestor.tag)) {
      const heading = shortText(ancestor, HEADING_TAGS, 4);
      if (heading && pascalCase(heading)) {
        return {
          name: pascalCase(heading),
          provenance: `heading da seção ancestral <${ancestor.tag}>`,
        };
      }
    }
  }
  return null;
}

export interface ComponentName {
  name: string;
  provenance: string;
}

// Atributos que o próprio projeto usa pra identificar o pedaço, em
// ordem de força de identidade.
const IDENTITY_ATTRIBUTES = [
  "data-component",
  "data-testid",
  "data-test",
  "data-slot",
  "data-name",
  "aria-label",
];

/**
 * Nome semântico de um componente detectado. `occurrences` são as
 * instâncias do grupo (texto igual em todas é identidade; texto
 * que varia é conteúdo) e `ancestors` a cadeia do modelo até a
 * raiz. Nunca devolve nome genérico puro — biblioteca reconhecida
 * é a única exceção, porque ali o nome é o da biblioteca.
 */
export function nameComponent(
  node: CaptureNode,
  occurrences: CaptureNode[] = [node],
  ancestors: CaptureNode[] = [],
  index = 0,
): ComponentName {
  if (node.library) {
    return {
      name: node.library.name,
      provenance: `library reconhecida (${node.library.origin})`,
    };
  }

  const attributes = node.attributes ?? {};
  for (const key of IDENTITY_ATTRIBUTES) {
    const value = attributes[key]?.trim();
    if (!value) continue;
    const name = pascalCase(value);
    if (name && !isGenericName(name)) {
      return { name, provenance: `atributo ${key}="${value}"` };
    }
  }
  if (node.id && !/^\d+$/.test(node.id)) {
    const name = pascalCase(node.id);
    if (name && !isGenericName(name)) {
      return { name, provenance: `id #${node.id}` };
    }
  }

  // Landmark semantico e identidade: header.topo e o Header do
  // site, footer sem classe e o Footer — nao "Topo" nem fallback
  // descritivo (Bruno, 2026-12-28: componente com nome lixo).
  if (node.tag === "header") {
    return { name: "Header", provenance: "landmark <header>" };
  }
  if (node.tag === "footer") {
    return { name: "Footer", provenance: "landmark <footer>" };
  }

  const className = semanticClassName(node.classes);
  if (className) {
    return {
      name: className,
      provenance: `classe semântica do project (.${node.classes.join(".")})`,
    };
  }

  const commonText = (tags: Set<string>): string | null => {
    const texts = occurrences.map((occurrence) =>
      shortText(occurrence, tags, 4),
    );
    const first = texts[0];
    return first && texts.every((text) => text === first) ? first : null;
  };
  const heading = commonText(HEADING_TAGS) ?? commonText(LABEL_TAGS);
  const suffix = roleSuffix(node);
  if (heading) {
    const base = pascalCase(heading);
    if (base && !isGenericName(base)) {
      return {
        name: base.endsWith(suffix) ? base : `${base}${suffix}`,
        provenance: `heading/rótulo comum da subárvore ("${heading}")`,
      };
    }
  }

  const context = ancestorContext(ancestors);
  if (context) {
    const name = context.name.endsWith(suffix)
      ? context.name
      : `${context.name}${suffix}`;
    if (!isGenericName(name)) {
      return { name, provenance: context.provenance };
    }
  }

  const role = declaredRole(node);
  if (role) {
    return {
      name: `${pascalCase(role)}Bloco`,
      provenance: `role="${attributes.role?.trim()}" sem outro marcador`,
    };
  }

  // Landmark repetido sem marcador é a região da página (rodapé,
  // cabeçalho, navegação): o papel sozinho é a identidade, forma
  // dos filhos + índice (RodapeComBloco6) não nomeia nada.
  if (LANDMARK_TAGS.has(node.tag)) {
    return {
      name: suffix,
      provenance: `landmark <${node.tag}> sem outro marcador`,
    };
  }

  // Sem evidência nenhuma: papel + forma dos filhos + índice do
  // grupo, com a limitação declared em vez de fingir identidade.
  const childRoles = [...new Set(node.children.map(roleSuffix))]
    .slice(0, 2)
    .join("");
  return {
    name: `${suffix}${childRoles ? `Com${childRoles}` : ""}${index + 1}`,
    provenance:
      "fallback descritivo: captureMode sem data-component/aria-label/classe semântica/heading/seção rotulada",
  };
}

// Nome semantico do componente a partir do modelo capturado, nao
// do rotulo que a deteccao antiga gravou: main inteiro ("Inicio2")
// e container de acessibilidade fora da tela nao sao componente;
// Landmark generico nomeia pelo papel (header/footer/dialog);
// nenhum nome/classe de site entra aqui (issue #55: automatizador
// generico, especializacao so por lib/framework/builder).
export function semanticComponentName(model: CaptureNode): string | null {
  if (model.tag === "main" || model.tag === "body" || model.tag === "html") {
    return null;
  }
  if (model.classes.some((name) => name.includes("aria-container"))) {
    return null;
  }
  if (model.rect && (model.rect.x < -1000 || model.rect.y < -1000)) {
    return null;
  }
  if (model.tag === "header") return "Header";
  if (model.tag === "footer") return "Footer";
  if (model.tag === "dialog") return "Dialog";
  return null;
}

// --- detecção ---------------------------------------------------------

// Marca instâncias nas demais telas (outros tamanhos, temas e
// idiomas da mesma rota) pela assinatura do mestre de cada
// componente. Quem já é instância continua sendo.
export function applyComponents(
  screens: Screen[],
  components: ComponentModel[],
): void {
  const cache: SignatureCache = new Map();
  const idBySignature = new Map<string, string>();
  for (const component of components) {
    idBySignature.set(signature(component.model, cache), component.id);
  }
  const visit = (node: CaptureNode): void => {
    const id = idBySignature.get(signature(node, cache));
    if (id && !node.component) node.component = id;
    for (const child of node.children) visit(child);
  };
  for (const screen of screens) visit(screen.root);
}

interface Occurrence {
  node: CaptureNode;
  ancestors: CaptureNode[];
  screenIndex: number;
  theme?: "light" | "dark";
  state?: string;
}

const COLOR_PROPERTIES = [
  "color",
  "background-color",
  "border-color",
  "fill",
  "stroke",
];

// Cor com o mesmo valor literal nos dois temas é cor constante,
// não token: ligar num token inverteria no outro mode (fundo
// branco de textarea/input é o caso clássico). Anota comparando
// com a ocorrência do outro tema, filho a filho por assinatura
// (tag/id/classes), nunca por índice: miolo inicializado só num
// estado desloca os irmãos e índice anotaria o nó errado.
// Descendente sem par herda a constância só pela cadeia de
// herança: cor igual à do ancestral constante sem intermediário
// de cor própria diferente (texto do miolo na janela escura).
// Mesma cor com origem diferente não herda.
//
// Nó sem par nenhum na base do outro tema (React/Radix só monta
// o painel ativo: a base light não tem casca do painel do estado
// dark) ainda pode ter prova: uma testemunha na base, no mesmo
// contexto estrutural (tag+classes dos ancestrais e do nó — o
// contexto de seletor que decide o estilo, sem id nem nome), com
// o mesmo valor literal já provado constante entre os temas.
// Painel irmão de aba é a testemunha da janela; badge de mesma
// classe em outro contexto não transfere, e testemunha com o
// mesmo valor sem constância provada veta a transferência.
interface ConstantWitness {
  styles: CaptureNode["styles"];
  constantColors: string[];
}

type WitnessIndex = Map<string, ConstantWitness[]>;

function contextKeyOf(node: CaptureNode, ancestors: CaptureNode[]): string {
  return [...ancestors, node]
    .map((entry) => `${entry.tag}|${entry.classes.join(".")}`)
    .join(">");
}

function witnessIndexOf(root: CaptureNode): WitnessIndex {
  const index: WitnessIndex = new Map();
  const visit = (node: CaptureNode, ancestors: CaptureNode[]): void => {
    const key = contextKeyOf(node, ancestors);
    const witnesses = index.get(key) ?? [];
    // Snapshot: a anotação do estado também marca a base, e a
    // prova transferida é a que existia antes deste pareamento,
    // nunca a que ele mesmo acabou de criar.
    witnesses.push({
      styles: node.styles,
      constantColors: [...(node.constantColors ?? [])],
    });
    index.set(key, witnesses);
    for (const child of node.children) visit(child, [...ancestors, node]);
  };
  visit(root, []);
  return index;
}

function markConstant(node: CaptureNode, property: string): void {
  node.constantColors = [
    ...new Set([...(node.constantColors ?? []), property]),
  ];
}

// Subárvore sem par no outro tema: constância só por testemunha
// de mesmo contexto ou pela cadeia de herança do ancestral
// constante. Cor própria diferente quebra a cadeia pros filhos,
// mas filho ainda pode ter testemunha própria no contexto dele.
function annotateUnmatched(
  node: CaptureNode,
  shouldMark: boolean,
  inheritedColor: string | null,
  witnesses: WitnessIndex | undefined,
  ancestors: CaptureNode[],
): void {
  if (shouldMark && witnesses) {
    const candidates = witnesses.get(contextKeyOf(node, ancestors)) ?? [];
    for (const property of COLOR_PROPERTIES) {
      const value = node.styles[property];
      if (!value || value.includes("var(")) continue;
      const proven = candidates.some(
        (candidate) =>
          candidate.styles[property] === value &&
          candidate.constantColors.includes(property),
      );
      const vetoed = candidates.some(
        (candidate) =>
          candidate.styles[property] === value &&
          !candidate.constantColors.includes(property),
      );
      if (proven && !vetoed) markConstant(node, property);
    }
  }
  const color = node.styles.color;
  let chain: string | null;
  if (color && node.constantColors?.includes("color")) {
    chain = color;
  } else if (!color) {
    chain = inheritedColor;
  } else if (color === inheritedColor) {
    if (shouldMark && !color.includes("var(")) markConstant(node, "color");
    chain = inheritedColor;
  } else {
    chain = null;
  }
  for (const child of node.children)
    annotateUnmatched(child, shouldMark, chain, witnesses, [
      ...ancestors,
      node,
    ]);
}

function annotateConstantPair(
  a: CaptureNode,
  b: CaptureNode,
  markA: boolean,
  markB: boolean,
  inherited: { a: string | null; b: string | null },
  witness?: { index: WitnessIndex; ancestors: CaptureNode[] },
): void {
  const mark = markConstant;
  for (const property of COLOR_PROPERTIES) {
    const mine = a.styles[property];
    if (mine && mine === b.styles[property] && !mine.includes("var(")) {
      if (markA) mark(a, property);
      if (markB) mark(b, property);
    }
  }
  // Heranca e cadeia, nao igualdade solta: so herda a constancia
  // quem recebe a cor do ancestral constante sem intermediario
  // com cor propria diferente. Badge branco dentro de card de
  // cor escura tem a mesma cor da janela, mas origem propria
  // (token) — marcar por igualdade congelaria o token.
  const chainColor = (
    node: CaptureNode,
    inheritedColor: string | null,
  ): string | null => {
    const color = node.styles.color;
    if (node.constantColors?.includes("color") && color) return color;
    if (!color) return inheritedColor;
    return color === inheritedColor ? inheritedColor : null;
  };
  const chain = {
    a: chainColor(a, inherited.a),
    b: chainColor(b, inherited.b),
  };
  const keyOf = (node: CaptureNode): string =>
    `${node.tag}|${node.id ?? ""}|${node.classes.join(".")}`;
  const queues = new Map<string, CaptureNode[]>();
  for (const child of b.children) {
    const queue = queues.get(keyOf(child)) ?? [];
    queue.push(child);
    queues.set(keyOf(child), queue);
  }
  const pairedB = new Set<CaptureNode>();
  for (const child of a.children) {
    const counterpart = queues.get(keyOf(child))?.shift();
    if (counterpart) {
      pairedB.add(counterpart);
      annotateConstantPair(
        child,
        counterpart,
        markA,
        markB,
        chain,
        witness
          ? { index: witness.index, ancestors: [...witness.ancestors, a] }
          : undefined,
      );
    } else {
      annotateUnmatched(
        child,
        markA,
        chain.a,
        witness?.index,
        witness ? [...witness.ancestors, a] : [],
      );
    }
  }
  // Lado da base nao recebe testemunha: ele e a fonte da prova,
  // e o estado nao prova constancia da base.
  for (const child of b.children)
    if (!pairedB.has(child))
      annotateUnmatched(child, markB, chain.b, undefined, []);
}

function markConstantColors(master: CaptureNode, other: CaptureNode): void {
  annotateConstantPair(master, other, true, false, { a: null, b: null });
}

// Constância de cor em toda tela: par claro/escuro do mesmo
// estado e, pro estado capturado num tema só (abas do Playground
// só dark), pareando com a base do outro tema — sem capturar
// tela nova e explodir o bundle. A casca do painel na base
// light prova que a janela é escura constante; o miolo que só
// existe inicializado no estado dark herda essa constância em
// vez de ligar no token de texto e inverter no Claro. Sem casca
// na base (só o painel ativo no DOM), a prova vem da testemunha
// de mesmo contexto estrutural já constante na base — o painel
// irmão ativo nos dois temas.
//
// Controle com cor própria dentro de pai de outra cor (botão de
// zoom branco dentro do span muted, output branco dentro do
// label muted) não tem cadeia nem testemunha: computado sozinho
// não distingue literal de var(--text) no escuro. Pra ele a
// prova é direta — tela de prova do mesmo estado com o tema
// virado na mesma página (fora do bundle, só cores): literal
// fica, token inverte. Prova direta veta testemunha e base:
// cor que inverteu na prova não vira constante por transferência.
export function annotateConstantColors(
  screens: Screen[],
  proofScreens: Screen[] = [],
): void {
  const breakpointOf = (screen: Screen): string =>
    screen.size.name.split("·")[0] ?? screen.size.name;
  const themeOf = (screen: Screen): "light" | "dark" | null =>
    screen.themeName === "light" || screen.themeName === "claro"
      ? "light"
      : screen.themeName === "dark" || screen.themeName === "escuro"
        ? "dark"
        : null;
  const pairKey = (screen: Screen): string =>
    `${screen.route}|${breakpointOf(screen)}|${screen.language ?? ""}|${screen.state ?? ""}`;
  const groups = new Map<string, Screen[]>();
  for (const screen of screens) {
    const group = groups.get(pairKey(screen)) ?? [];
    group.push(screen);
    groups.set(pairKey(screen), group);
  }
  const paired = new Set<Screen>();
  for (const group of groups.values()) {
    const light = group.find((screen) => themeOf(screen) === "light");
    const dark = group.find((screen) => themeOf(screen) === "dark");
    if (light && dark) {
      annotateConstantPair(dark.root, light.root, true, true, {
        a: null,
        b: null,
      });
      paired.add(light);
      paired.add(dark);
    }
  }
  for (const proof of proofScreens) {
    if (!proof.state) continue;
    const theme = themeOf(proof);
    if (!theme) continue;
    const screen = screens.find(
      (candidate) =>
        !paired.has(candidate) &&
        candidate.state === proof.state &&
        pairKey(candidate) === pairKey(proof) &&
        themeOf(candidate) !== null &&
        themeOf(candidate) !== theme,
    );
    if (!screen) continue;
    // Só a tela real recebe marca; a de prova é descartada.
    annotateConstantPair(screen.root, proof.root, true, false, {
      a: null,
      b: null,
    });
    paired.add(screen);
  }
  for (const screen of screens) {
    if (paired.has(screen) || !screen.state) continue;
    const theme = themeOf(screen);
    if (!theme) continue;
    const base = screens.find(
      (candidate) =>
        !candidate.state &&
        candidate.route === screen.route &&
        breakpointOf(candidate) === breakpointOf(screen) &&
        (candidate.language ?? "") === (screen.language ?? "") &&
        themeOf(candidate) !== null &&
        themeOf(candidate) !== theme,
    );
    if (base)
      annotateConstantPair(
        screen.root,
        base.root,
        true,
        true,
        { a: null, b: null },
        { index: witnessIndexOf(base.root), ancestors: [] },
      );
  }
}

export function detectComponents(screens: Screen[]): ComponentModel[] {
  const signatures: SignatureCache = new Map();
  const sizes = new Map<CaptureNode, number>();
  const groups = new Map<string, Occurrence[]>();

  const visit = (
    node: CaptureNode,
    ancestors: CaptureNode[],
    screenIndex: number,
    theme: Occurrence["theme"],
    state: string | undefined,
  ): void => {
    if (
      subtreeSize(node, sizes) >= 3 &&
      node.tag !== "body" &&
      node.tag !== "html" &&
      node.tag !== "main" &&
      // Svg e glifo/asset folha, nao componente de UI: icone de
      // biblioteca repetido inflava instancias entre stacks.
      node.tag !== "svg"
    ) {
      const key = signature(node, signatures);
      const group = groups.get(key) ?? [];
      group.push({
        node,
        ancestors,
        screenIndex,
        ...(theme ? { theme } : {}),
        ...(state ? { state } : {}),
      });
      groups.set(key, group);
    }
    for (const child of node.children) {
      visit(child, [...ancestors, node], screenIndex, theme, state);
    }
  };
  screens.forEach((screen, screenIndex) => {
    visit(
      screen.root,
      [],
      screenIndex,
      screen.themeName === "light" || screen.themeName === "claro"
        ? "light"
        : screen.themeName === "dark" || screen.themeName === "escuro"
          ? "dark"
          : undefined,
      screen.state,
    );
  });

  const components: ComponentModel[] = [];
  const componentByNode = new Map<CaptureNode, string>();
  const usedNames = new Set<string>();
  const uniqueName = (name: string): string => {
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
    let index = 2;
    while (usedNames.has(`${name}${index}`)) index++;
    const unique = `${name}${index}`;
    usedNames.add(unique);
    return unique;
  };

  // Bloco 1 (issue #55): sinal de estado primeiro — barra e painel
  // nascem do diff, menores que a secao que os contem.
  for (const draft of detectStateComponents(screens)) {
    const id = `component-${components.length + 1}`;
    for (const node of draft.nodes) {
      node.component = id;
      componentByNode.set(node, id);
    }
    components.push({
      id,
      name: uniqueName(draft.name),
      nameProvenance: draft.nameProvenance,
      occurrences: draft.occurrences,
      componentKind: draft.componentKind,
      stateAxis: draft.stateAxis,
      variantModels: draft.variantModels,
      variants: draft.variantModels.map((variant) => variant.name),
      evidence: ["state-diff"],
      modelTheme: draft.modelTheme ?? "dark",
      model: draft.model,
    });
  }

  const identityOf = (node: CaptureNode): string | null => {
    if (node.id && !/^\d+$/.test(node.id)) return `${node.tag}#${node.id}`;
    const className = semanticClassName(node.classes);
    return className ? `${node.tag}.${className}` : null;
  };
  const candidates = [...groups.values()].filter((group) => group.length >= 2);
  const mergedCandidates: Occurrence[][] = [];
  const byIdentity = new Map<string, Occurrence[]>();
  for (const group of candidates) {
    const first = group[0]?.node;
    const identity = first ? identityOf(first) : null;
    const existing = identity ? byIdentity.get(identity) : undefined;
    if (identity && existing) existing.push(...group);
    else {
      if (identity) byIdentity.set(identity, group);
      mergedCandidates.push(group);
    }
  }
  // Bloco 2: menor-primeiro. O pequeno aceito nao e apagado pelo
  // pai; o pai compoe instancias dele (nested).
  mergedCandidates.sort(
    (a, b) =>
      subtreeSize(a[0]?.node as CaptureNode, sizes) -
      subtreeSize(b[0]?.node as CaptureNode, sizes),
  );

  const perScreenMax = (group: Occurrence[]): number => {
    const counts = new Map<number, number>();
    for (const occurrence of group) {
      counts.set(
        occurrence.screenIndex,
        (counts.get(occurrence.screenIndex) ?? 0) + 1,
      );
    }
    return Math.max(0, ...counts.values());
  };
  const independentEvidence = (node: CaptureNode): boolean =>
    (node.id !== undefined && !/^\d+$/.test(node.id)) ||
    node.library !== undefined ||
    semanticComponentName(node) !== null ||
    declaredRole(node) !== null ||
    IDENTITY_ATTRIBUTES.some((attribute) =>
      node.attributes?.[attribute]?.trim(),
    );

  for (const group of mergedCandidates) {
    const first = group[0]?.node as CaptureNode;
    if (group.every(({ node }) => componentByNode.has(node))) continue;
    // Teto anti-fragmentacao: fragmento que so existe dentro de um
    // mesmo pai repetido, sem evidencia independente, e parte do
    // pai — nao vira componente por div.
    // Pai pela identidade (tag+classe/id), nao assinatura
    // inteira: estado/tema muda a assinatura do pai entre telas
    // e o fragmento escapava do teto numa stack so.
    const parentSignatures = new Set(
      group.map(({ ancestors }) => {
        const parent = ancestors[ancestors.length - 1];
        return parent
          ? (identityOf(parent) ?? signature(parent, signatures))
          : "";
      }),
    );
    const nestedOnly =
      parentSignatures.size === 1 &&
      group.every(({ ancestors }) => ancestors.length > 0);
    if (
      nestedOnly &&
      !independentEvidence(first) &&
      perScreenMax(group) <=
        Math.max(
          1,
          ...mergedCandidates
            .filter(
              (other) =>
                other !== group &&
                (identityOf(other[0]?.node as CaptureNode) ??
                  signature(other[0]?.node as CaptureNode, signatures)) ===
                  [...parentSignatures][0],
            )
            .map(perScreenMax),
        )
    ) {
      continue;
    }
    // Singleton por tela so com identidade/landmark; repeticao de
    // verdade e >=2 na mesma tela ou identidade forte entre telas.
    if (
      perScreenMax(group) < 2 &&
      !independentEvidence(first) &&
      !identityOf(first)
    ) {
      continue;
    }

    const id = `component-${components.length + 1}`;
    const nested = new Set<string>();
    for (const { node } of group) {
      if (!componentByNode.has(node)) {
        node.component = id;
        componentByNode.set(node, id);
      }
      const walk = (entry: CaptureNode): void => {
        const childId = componentByNode.get(entry);
        if (childId && childId !== id) nested.add(childId);
        for (const child of entry.children) walk(child);
      };
      walk(node);
    }

    // Mestre na mediana das larguras visiveis (issue #55): o
    // extremo largo estica a instancia e o oculto 0x0 da base
    // nasce casca. Alvo global, pool em camadas (dark/base
    // primeiro pra ancorar o mode), ocorrencia real mais
    // proxima do alvo — rect/filhos/texto da mesma ocorrencia.
    const visible = group.filter(
      (occurrence) =>
        occurrence.node.hidden !== true &&
        (occurrence.node.rect?.width ?? 0) > 0,
    );
    const visibleWidths = visible
      .map((occurrence) => occurrence.node.rect?.width ?? 0)
      .sort((a, b) => a - b);
    const targetWidth =
      visibleWidths[Math.floor(visibleWidths.length / 2)] ?? 0;
    const pools: Occurrence[][] = [
      visible.filter((o) => o.state === undefined && o.theme === "dark"),
      visible.filter((o) => o.theme === "dark"),
      visible.filter((o) => o.state === undefined),
      visible,
    ];
    const pool = pools.find((entries) => entries.length > 0);
    const master = pool
      ? ([...pool].sort(
          (a, b) =>
            Math.abs((a.node.rect?.width ?? 0) - targetWidth) -
              Math.abs((b.node.rect?.width ?? 0) - targetWidth) ||
            subtreeSize(b.node, sizes) - subtreeSize(a.node, sizes) ||
            a.screenIndex - b.screenIndex,
        )[0] as Occurrence)
      : ([...group].sort(
          (a, b) => (a.node.rect?.width ?? 0) - (b.node.rect?.width ?? 0),
        )[Math.floor(group.length / 2)] as Occurrence);
    const named = nameComponent(
      master.node,
      group.map(({ node }) => node),
      master.ancestors,
      components.length,
    );
    const masterClasses = collectClasses(master.node);
    const variants = new Set<string>();
    for (const { node } of group) {
      for (const className of collectClasses(node)) {
        if (!masterClasses.has(className)) variants.add(className);
      }
    }
    const otherTheme = group.find(
      (occurrence) =>
        occurrence.theme && master.theme && occurrence.theme !== master.theme,
    );
    if (otherTheme) markConstantColors(master.node, otherTheme.node);

    components.push({
      id,
      name: uniqueName(named.name),
      nameProvenance: named.provenance,
      occurrences: group.length,
      occurrencesPerScreen: perScreenMax(group),
      componentKind:
        semanticComponentName(master.node) !== null
          ? "landmark"
          : master.node.library
            ? "library"
            : "repeated",
      ...(nested.size > 0 ? { nested: [...nested] } : {}),
      evidence: [
        perScreenMax(group) >= 2 ? "repetition-per-screen" : "identity",
      ],
      ...(master.theme ? { modelTheme: master.theme } : {}),
      ...(variants.size > 0 ? { variants: [...variants].sort() } : {}),
      model: master.node,
    });
  }
  return components;
}
