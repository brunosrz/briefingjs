// Parser HTML enxuto para a captura sem navegador. Não segue a
// especificação inteira: cobre tags, atributos, texto, comentários,
// elementos vazios, conteúdo cru (script/style/textarea/title),
// entidades e os fechamentos implícitos mais comuns (li, p, tr...).

export interface HtmlElement {
  tag: string;
  attributes: Record<string, string>;
  children: (HtmlElement | string)[];
  parent?: HtmlElement;
}

// Elementos que nunca têm filhos nem tag de fechamento.
const VOID_TAGS = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(
    " ",
  ),
);

// Conteúdo lido como texto cru até o fechamento da própria tag.
const RAW_TAGS = new Set(["script", "style", "textarea", "title"]);

// Abrir a chave fecha as tags listadas quando estão no topo da pilha.
const IMPLIED_CLOSE: Record<string, readonly string[]> = {
  li: ["li"],
  dt: ["dt", "dd"],
  dd: ["dt", "dd"],
  p: ["p"],
  tr: ["tr", "td", "th"],
  td: ["td", "th"],
  th: ["td", "th"],
  option: ["option"],
  optgroup: ["option", "optgroup"],
  thead: ["tbody", "tfoot"],
  tbody: ["thead", "tbody", "tfoot"],
  tfoot: ["tbody"],
};

// Blocos que encerram um <p> aberto.
const CLOSES_PARAGRAPH = new Set(
  (
    "address article aside blockquote div dl fieldset figure footer form " +
    "h1 h2 h3 h4 h5 h6 header hr main nav ol pre section table ul"
  ).split(" "),
);

// Entidades nomeadas mais frequentes em página real; numéricas e
// hexadecimais são resolvidas por código, sem tabela.
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  laquo: "«",
  raquo: "»",
  middot: "·",
  bull: "•",
  deg: "°",
  plusmn: "±",
  times: "×",
  divide: "÷",
  frac12: "½",
  eacute: "é",
  Eacute: "É",
  agrave: "à",
  aacute: "á",
  acirc: "â",
  atilde: "ã",
  ccedil: "ç",
  ecirc: "ê",
  iacute: "í",
  oacute: "ó",
  ocirc: "ô",
  otilde: "õ",
  uacute: "ú",
  Agrave: "À",
  Aacute: "Á",
  Acirc: "Â",
  Atilde: "Ã",
  Ccedil: "Ç",
  Ecirc: "Ê",
  Iacute: "Í",
  Oacute: "Ó",
  Ocirc: "Ô",
  Otilde: "Õ",
  Uacute: "Ú",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  szlig: "ß",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  sbquo: "‚",
  bdquo: "„",
  dagger: "†",
  Dagger: "‡",
  permil: "‰",
  lsaquo: "‹",
  rsaquo: "›",
  infin: "∞",
  ne: "≠",
  le: "≤",
  ge: "≥",
  approx: "≈",
  minus: "−",
  lowast: "∗",
  radic: "√",
  prop: "∝",
  part: "∂",
  int: "∫",
  asymp: "≈",
  equiv: "≡",
  oplus: "⊕",
  otimes: "⊗",
  perp: "⊥",
  sdot: "⋅",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  pi: "π",
  sigma: "σ",
  tau: "τ",
  phi: "φ",
  omega: "ω",
  Alpha: "Α",
  Beta: "Β",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Omega: "Ω",
  larr: "←",
  uarr: "↑",
  rarr: "→",
  darr: "↓",
  harr: "↔",
  spades: "♠",
  clubs: "♣",
  hearts: "♥",
  diams: "♦",
  check: "✓",
  cross: "✗",
  star: "★",
  phone: "☎",
};

export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (whole, body: string) => {
      if (body.startsWith("#")) {
        const hex = body[1] === "x" || body[1] === "X";
        const code = hex ? parseInt(body.slice(2), 16) : Number(body.slice(1));
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return NAMED_ENTITIES[body] ?? whole;
    },
  );
}

// Índice do ">" que fecha a tag aberta em `start`, ignorando ">"
// dentro de aspas de atributo; -1 se a tag nunca fecha.
function tagEnd(html: string, start: number): number {
  let quote: string | null = null;
  for (let i = start + 1; i < html.length; i++) {
    const char = html[i] ?? "";
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return i;
    }
  }
  return -1;
}

function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  for (const match of source.matchAll(pattern)) {
    const name = (match[1] ?? "").toLowerCase();
    if (name) {
      attributes[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
    }
  }
  return attributes;
}

export function parseHtml(html: string): HtmlElement {
  const root: HtmlElement = { tag: "#document", attributes: {}, children: [] };
  let current = root;
  let cursor = 0;

  const pushText = (raw: string) => {
    if (raw) current.children.push(decodeEntities(raw));
  };
  // Sobe a pilha enquanto o topo estiver na lista de fechamento.
  const closeWhile = (tags: readonly string[]) => {
    while (current.parent && tags.includes(current.tag)) {
      current = current.parent;
    }
  };

  while (cursor < html.length) {
    const open = html.indexOf("<", cursor);
    if (open === -1) {
      pushText(html.slice(cursor));
      break;
    }
    pushText(html.slice(cursor, open));

    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      cursor = end === -1 ? html.length : end + 3;
      continue;
    }

    const close = tagEnd(html, open);
    if (close === -1) break;
    const inner = html.slice(open + 1, close).trim();
    cursor = close + 1;

    // Doctype, declaração e instrução de processamento não viram nó.
    if (inner.startsWith("!") || inner.startsWith("?")) continue;

    if (inner.startsWith("/")) {
      const tag = inner.slice(1).trim().toLowerCase().split(/\s/)[0] ?? "";
      let node: HtmlElement | undefined = current;
      while (node && node.tag !== tag) node = node.parent;
      if (node?.parent) current = node.parent;
      continue;
    }

    const selfClosing = inner.endsWith("/");
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const splitAt = body.search(/\s/);
    const tag = (splitAt === -1 ? body : body.slice(0, splitAt)).toLowerCase();
    if (!tag) continue;

    const implied = IMPLIED_CLOSE[tag];
    if (implied) closeWhile(implied);
    if (CLOSES_PARAGRAPH.has(tag)) closeWhile(["p"]);

    const element: HtmlElement = {
      tag,
      attributes: splitAt === -1 ? {} : parseAttributes(body.slice(splitAt)),
      children: [],
      parent: current,
    };
    current.children.push(element);

    if (RAW_TAGS.has(tag) && !selfClosing) {
      const end = html.toLowerCase().indexOf(`</${tag}`, cursor);
      const raw = end === -1 ? html.slice(cursor) : html.slice(cursor, end);
      element.children.push(
        tag === "textarea" || tag === "title" ? decodeEntities(raw) : raw,
      );
      cursor = end === -1 ? html.length : end;
      current = element;
      continue;
    }
    if (!VOID_TAGS.has(tag) && !selfClosing) current = element;
  }
  return root;
}

export function findElement(
  element: HtmlElement,
  tag: string,
): HtmlElement | null {
  if (element.tag === tag) return element;
  for (const child of element.children) {
    if (typeof child === "string") continue;
    const found = findElement(child, tag);
    if (found) return found;
  }
  return null;
}

export function textOf(element: HtmlElement): string {
  const parts: string[] = [];
  const walk = (node: HtmlElement) => {
    for (const child of node.children) {
      if (typeof child === "string") parts.push(child);
      else walk(child);
    }
  };
  walk(element);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}
