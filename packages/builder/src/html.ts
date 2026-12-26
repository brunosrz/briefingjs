// Parser HTML mínimo, suficiente pra árvore de nós da captura
// sem navegador. Não é um parser de especificação: cobre tags,
// atributos, texto, comentários, elementos vazios, entidades e
// fechamento implícito básico (li/p/tr/td/option...).

export interface Elemento {
  tag: string;
  atributos: Record<string, string>;
  filhos: (Elemento | string)[];
  pai?: Elemento;
}

const VAZIOS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const CRUS = new Set(["script", "style", "textarea", "title"]);

// Abrir a tag da esquerda fecha implicitamente as da direita
// quando estão abertas no topo (HTML real omite esses fechamentos).
const FECHA_IMPLICITO: Record<string, string[]> = {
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
const FECHA_P = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "div",
  "dl",
  "fieldset",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "main",
  "nav",
  "ol",
  "pre",
  "section",
  "table",
  "ul",
]);

const ENTIDADES: Record<string, string> = {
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

export function decodificarEntidades(texto: string): string {
  if (!texto.includes("&")) return texto;
  return texto.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (inteiro, corpo: string) => {
      if (corpo.startsWith("#x") || corpo.startsWith("#X")) {
        const codigo = parseInt(corpo.slice(2), 16);
        return Number.isFinite(codigo) ? String.fromCodePoint(codigo) : inteiro;
      }
      if (corpo.startsWith("#")) {
        const codigo = Number(corpo.slice(1));
        return Number.isFinite(codigo) ? String.fromCodePoint(codigo) : inteiro;
      }
      return ENTIDADES[corpo] ?? inteiro;
    },
  );
}

export function parseHtml(html: string): Elemento {
  const raiz: Elemento = { tag: "#documento", atributos: {}, filhos: [] };
  let atual = raiz;
  let i = 0;
  const empurrarTexto = (texto: string) => {
    if (texto) atual.filhos.push(decodificarEntidades(texto));
  };
  while (i < html.length) {
    const abre = html.indexOf("<", i);
    if (abre === -1) {
      empurrarTexto(html.slice(i));
      break;
    }
    if (abre > i) empurrarTexto(html.slice(i, abre));

    if (html.startsWith("<!--", abre)) {
      const fim = html.indexOf("-->", abre);
      i = fim === -1 ? html.length : fim + 3;
      continue;
    }
    // Acha o > respeitando aspas de atributo (alt="a > b").
    let fecha = -1;
    let aspas: string | null = null;
    for (let j = abre + 1; j < html.length; j++) {
      const c = html[j] ?? "";
      if (aspas) {
        if (c === aspas) aspas = null;
      } else if (c === '"' || c === "'") aspas = c;
      else if (c === ">") {
        fecha = j;
        break;
      }
    }
    if (fecha === -1) break;
    const dentro = html.slice(abre + 1, fecha).trim();
    i = fecha + 1;

    if (dentro.startsWith("!") || dentro.startsWith("?")) continue;
    if (dentro.startsWith("/")) {
      const tag = dentro.slice(1).trim().toLowerCase().split(/\s/)[0] ?? "";
      let no: Elemento | undefined = atual;
      while (no && no.tag !== tag) no = no.pai;
      if (no?.pai) atual = no.pai;
      continue;
    }

    const autoFecha = dentro.endsWith("/");
    const limpo = autoFecha ? dentro.slice(0, -1) : dentro;
    const espaco = limpo.search(/\s/);
    const tag = (espaco === -1 ? limpo : limpo.slice(0, espaco)).toLowerCase();
    if (!tag) continue;
    const atributos: Record<string, string> = {};
    if (espaco !== -1) {
      for (const m of limpo
        .slice(espaco)
        .matchAll(
          /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
        )) {
        atributos[(m[1] ?? "").toLowerCase()] = decodificarEntidades(
          m[2] ?? m[3] ?? m[4] ?? "",
        );
      }
    }
    // Fechamento implícito antes de abrir.
    const fechaQuais = FECHA_IMPLICITO[tag];
    if (fechaQuais) {
      while (atual.pai && fechaQuais.includes(atual.tag)) atual = atual.pai;
    }
    if (FECHA_P.has(tag)) {
      while (atual.pai && atual.tag === "p") atual = atual.pai;
    }
    const elemento: Elemento = { tag, atributos, filhos: [], pai: atual };
    atual.filhos.push(elemento);

    if (CRUS.has(tag) && !autoFecha) {
      const fim = html.toLowerCase().indexOf(`</${tag}`, i);
      const bruto = fim === -1 ? html.slice(i) : html.slice(i, fim);
      elemento.filhos.push(
        tag === "textarea" || tag === "title"
          ? decodificarEntidades(bruto)
          : bruto,
      );
      i = fim === -1 ? html.length : fim;
      atual = elemento;
      continue;
    }
    if (!VAZIOS.has(tag) && !autoFecha) atual = elemento;
  }
  return raiz;
}

export function achar(elemento: Elemento, tag: string): Elemento | null {
  if (elemento.tag === tag) return elemento;
  for (const filho of elemento.filhos) {
    if (typeof filho !== "string") {
      const achado = achar(filho, tag);
      if (achado) return achado;
    }
  }
  return null;
}

export function textoDe(elemento: Elemento): string {
  return elemento.filhos
    .map((f) => (typeof f === "string" ? f : textoDe(f)))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
