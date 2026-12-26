// Parser HTML mínimo, suficiente pra árvore de nós da captura
// sem navegador. Não é um parser de especificação: cobre tags,
// atributos, texto, comentários e elementos vazios.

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

export function parseHtml(html: string): Elemento {
  const raiz: Elemento = { tag: "#documento", atributos: {}, filhos: [] };
  let atual = raiz;
  let i = 0;
  while (i < html.length) {
    const abre = html.indexOf("<", i);
    if (abre === -1) {
      atual.filhos.push(html.slice(i));
      break;
    }
    if (abre > i) atual.filhos.push(html.slice(i, abre));

    if (html.startsWith("<!--", abre)) {
      const fim = html.indexOf("-->", abre);
      i = fim === -1 ? html.length : fim + 3;
      continue;
    }
    const fecha = html.indexOf(">", abre);
    if (fecha === -1) break;
    const dentro = html.slice(abre + 1, fecha).trim();
    i = fecha + 1;

    if (dentro.startsWith("!") || dentro.startsWith("?")) continue;
    if (dentro.startsWith("/")) {
      const tag = dentro.slice(1).trim().toLowerCase();
      let no: Elemento | undefined = atual;
      while (no && no.tag !== tag) no = no.pai;
      if (no?.pai) atual = no.pai;
      continue;
    }

    const autoFecha = dentro.endsWith("/");
    const limpo = autoFecha ? dentro.slice(0, -1) : dentro;
    const espaco = limpo.search(/\s/);
    const tag = (espaco === -1 ? limpo : limpo.slice(0, espaco)).toLowerCase();
    const atributos: Record<string, string> = {};
    if (espaco !== -1) {
      for (const m of limpo
        .slice(espaco)
        .matchAll(
          /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
        )) {
        atributos[(m[1] ?? "").toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
      }
    }
    const elemento: Elemento = { tag, atributos, filhos: [], pai: atual };
    atual.filhos.push(elemento);

    if (CRUS.has(tag) && !autoFecha) {
      const fim = html.toLowerCase().indexOf(`</${tag}`, i);
      elemento.filhos.push(fim === -1 ? html.slice(i) : html.slice(i, fim));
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
