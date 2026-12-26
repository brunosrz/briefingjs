// Componentes por repetição de estrutura: subárvores com a mesma
// forma (tag + classes + forma dos filhos) aparecendo 2+ vezes
// viram um componente; cada ocorrência vira instância dele.
//
// Nome é identidade semântica, nunca tag genérica (Li/Link/Div/
// Campo/Svg/H2 reprova no gate da issue #4). A derivação usa, nesta
// ordem, origem real da captura: biblioteca reconhecida,
// data-component/data-testid/data-slot/aria-label/role/id,
// classe semântica do projeto, heading/texto comum da subárvore,
// seção ancestral; sem nada disso, fallback descritivo único com
// proveniência declarada. A proveniência vai junto do nome.

import type { Componente, No, Tela } from "./types.js";

// Assinatura pela classe principal: classes extras (badge amber) são
// variante do mesmo componente, não outro componente.
function assinatura(no: No): string {
  // Repetição consecutiva colapsa: card com 1 badge e card com 2
  // badges são o mesmo componente. Pseudo-elemento não define forma.
  const formas: string[] = [];
  for (const filho of no.filhos) {
    if (filho.tag === "::before" || filho.tag === "::after") continue;
    const forma = assinatura(filho);
    if (formas.at(-1) !== forma) formas.push(forma);
  }
  return `${no.tag}.${no.classes[0] ?? ""}(${formas.join(",")})`;
}

function classesDaArvore(no: No, saida = new Set<string>()): Set<string> {
  for (const c of no.classes) saida.add(c);
  for (const f of no.filhos) classesDaArvore(f, saida);
  return saida;
}

function tamanho(no: No): number {
  return 1 + no.filhos.reduce((soma, f) => soma + tamanho(f), 0);
}

// --- nome semântico -------------------------------------------------

export const NOMES_GENERICOS = new Set([
  "Li", "Div", "Link", "Campo", "Svg", "H1", "H2", "H3", "H4", "H5",
  "H6", "Span", "P", "A", "Ul", "Ol", "Section", "Header", "Footer",
  "Main", "Nav", "Img", "Button", "Input", "Form", "Table", "Tr",
  "Td", "Label", "Item", "Card", "Box", "Container", "Wrapper",
  "Content", "Inner", "Text", "Icon", "Image", "Group", "Frame",
]);

export function ehNomeGenerico(nome: string): boolean {
  return NOMES_GENERICOS.has(nome) || /^[A-Z][a-z]?$/.test(nome);
}

function pascal(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("");
}

// Papel da tag/role: só entra como sufixo de um nome com contexto,
// nunca sozinho (é o que separava "Li" de "ProjetosItem").
const PAPEL_POR_TAG: Record<string, string> = {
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

function papel(no: No): string {
  const role = no.atributos?.role?.trim().toLowerCase();
  if (role && !["presentation", "none", "generic"].includes(role))
    return pascal(role);
  return PAPEL_POR_TAG[no.tag] ?? "Bloco";
}

// Classe utilitária (Tailwind e afins) não é nome de componente:
// bg-zinc-900, flex, p-4, hover:underline, w-[320px]... Classe
// semântica do projeto (pg-card, nav-link, hero-titulo) é.
const PREFIXO_UTILITARIO =
  /^(bg|text|font|leading|tracking|border|rounded|shadow|ring|outline|divide|space|gap|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|w|h|min-w|max-w|min-h|max-h|flex|grid|col|row|items|justify|content|self|place|order|grow|shrink|basis|overflow|object|inset|top|bottom|left|right|z|opacity|cursor|select|pointer-events|transition|duration|ease|delay|animate|transform|translate|rotate|scale|origin|fill|stroke|list|align|whitespace|break|truncate|sr|not-sr|visible|invisible|static|fixed|absolute|relative|sticky|block|inline|hidden|table|float|clear|box|aspect|columns|backdrop|blur|brightness|contrast|grayscale|invert|sepia|saturate|hue|drop-shadow|mix-blend|bg-blend|decoration|underline|overline|line-through|uppercase|lowercase|capitalize|italic|antialiased|subpixel|container|prose)-/;
const CLASSE_UTILITARIA =
  /^(flex|grid|block|inline|inline-block|inline-flex|hidden|relative|absolute|fixed|sticky|static|container|sr-only|truncate|uppercase|lowercase|capitalize|italic|underline|border|rounded|shadow|transition|transform|grow|shrink|basis-auto|w-full|h-full|text-left|text-center|text-right|font-bold|font-medium|font-semibold|font-normal|items-center|justify-center|justify-between|flex-col|flex-row|flex-wrap|overflow-hidden|overflow-auto|pointer-events-none|select-none|cursor-pointer|active|open|closed|selected|disabled|visible|invisible)$/;

function classeSemantica(classes: string[]): string | null {
  let melhor: string | null = null;
  let melhorNota = -1;
  for (const classe of classes) {
    if (
      classe.includes(":") ||
      classe.includes("[") ||
      classe.includes("/") ||
      classe.length < 3 ||
      CLASSE_UTILITARIA.test(classe) ||
      PREFIXO_UTILITARIO.test(classe) ||
      /^-?\d/.test(classe) ||
      /^[a-f0-9]{6,}$/i.test(classe)
    )
      continue;
    const nome = pascal(classe);
    if (!nome || ehNomeGenerico(nome)) continue;
    // Hífen com partes de verdade (nav-link, pg-card-projeto) vale
    // mais que palavra solta; palavra longa vale mais que curta.
    const partes = classe.split(/[-_]/).filter((p) => p.length > 1);
    const nota = partes.length * 10 + Math.min(classe.length, 24);
    if (nota > melhorNota) {
      melhorNota = nota;
      melhor = nome;
    }
  }
  return melhor;
}

function textoDe(no: No, tags: Set<string> | null, maxPalavras = 5): string | null {
  if ((!tags || tags.has(no.tag)) && no.texto?.trim()) {
    const texto = no.texto.trim().replace(/\s+/g, " ");
    if (texto.split(" ").length <= maxPalavras && /[a-zA-ZÀ-ÿ]/.test(texto))
      return texto;
  }
  for (const filho of no.filhos) {
    const achado = textoDe(filho, tags, maxPalavras);
    if (achado) return achado;
  }
  return null;
}

const TAGS_HEADING = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const TAGS_ROTULO = new Set(["button", "a", "strong", "summary", "label", "th"]);

function contextoAncestral(ancestrais: No[]): { nome: string; via: string } | null {
  // Do ancestral mais próximo pro mais distante: seção com
  // id/aria-label/classe semântica/heading manda no contexto.
  for (let i = ancestrais.length - 1; i >= 0; i--) {
    const ancestral = ancestrais[i];
    if (!ancestral || ancestral.tag === "body" || ancestral.tag === "html")
      continue;
    const rotulo =
      ancestral.atributos?.["aria-label"] ??
      ancestral.atributos?.["data-component"] ??
      ancestral.atributos?.["data-testid"];
    if (rotulo && pascal(rotulo) && !ehNomeGenerico(pascal(rotulo)))
      return { nome: pascal(rotulo), via: `seção ancestral <${ancestral.tag}> rotulada` };
    if (ancestral.id && pascal(ancestral.id) && !/^\d+$/.test(ancestral.id))
      return { nome: pascal(ancestral.id), via: `seção ancestral #${ancestral.id}` };
    const classe = classeSemantica(ancestral.classes);
    if (classe) return { nome: classe, via: `classe da seção ancestral <${ancestral.tag}>` };
    if (["section", "article", "aside", "nav", "header", "footer", "main", "form"].includes(ancestral.tag)) {
      const heading = textoDe(ancestral, TAGS_HEADING, 4);
      if (heading && pascal(heading))
        return { nome: pascal(heading), via: `heading da seção ancestral <${ancestral.tag}>` };
    }
  }
  return null;
}

export interface NomeComponente {
  nome: string;
  proveniencia: string;
}

/**
 * Nome semântico de um componente detectado. `ocorrencias` são as
 * outras instâncias do grupo (texto comum entre elas é identidade;
 * texto que varia é conteúdo, não nome) e `ancestrais` a cadeia do
 * modelo até a raiz. Nunca devolve nome genérico puro.
 */
export function nomearComponente(
  no: No,
  ocorrencias: No[] = [no],
  ancestrais: No[] = [],
  indice = 0,
): NomeComponente {
  if (no.biblioteca)
    return {
      nome: no.biblioteca.nome,
      proveniencia: `biblioteca reconhecida (${no.biblioteca.origem})`,
    };

  const atributos = no.atributos ?? {};
  for (const chave of ["data-component", "data-testid", "data-test", "data-slot", "data-name", "aria-label"]) {
    const valor = atributos[chave]?.trim();
    if (valor && pascal(valor) && !ehNomeGenerico(pascal(valor)))
      return { nome: pascal(valor), proveniencia: `atributo ${chave}="${valor}"` };
  }
  if (no.id && pascal(no.id) && !/^\d+$/.test(no.id) && !ehNomeGenerico(pascal(no.id)))
    return { nome: pascal(no.id), proveniencia: `id #${no.id}` };

  const classe = classeSemantica(no.classes);
  if (classe)
    return { nome: classe, proveniencia: `classe semântica do projeto (.${no.classes.join(".")})` };

  // Heading/rótulo igual em todas as ocorrências é identidade;
  // variando, é conteúdo da instância e não nomeia o mestre.
  const comum = (tags: Set<string>): string | null => {
    const textos = ocorrencias.map((o) => textoDe(o, tags, 4));
    const primeiro = textos[0];
    return primeiro && textos.every((t) => t === primeiro) ? primeiro : null;
  };
  const heading = comum(TAGS_HEADING) ?? comum(TAGS_ROTULO);
  const contexto = contextoAncestral(ancestrais);
  if (heading && pascal(heading) && !ehNomeGenerico(pascal(heading))) {
    const base = pascal(heading);
    return {
      nome: base.endsWith(papel(no)) ? base : `${base}${papel(no)}`,
      proveniencia: `heading/rótulo comum da subárvore ("${heading}")`,
    };
  }
  if (contexto) {
    const nome = contexto.nome.endsWith(papel(no))
      ? contexto.nome
      : `${contexto.nome}${papel(no)}`;
    if (!ehNomeGenerico(nome))
      return { nome, proveniencia: contexto.via };
  }
  const role = atributos.role?.trim();
  if (role && !["presentation", "none", "generic"].includes(role.toLowerCase())) {
    const nome = `${pascal(role)}${papel(no) === pascal(role) ? "Bloco" : papel(no)}`;
    if (!ehNomeGenerico(nome))
      return { nome, proveniencia: `role="${role}" sem outro marcador` };
  }
  // Fallback descritivo único: papel + forma da subárvore + índice
  // do grupo, com a limitação declarada na proveniência.
  const filhos = [...new Set(no.filhos.map((f) => papel(f)))].slice(0, 2).join("");
  return {
    nome: `${papel(no)}${filhos ? `Com${filhos}` : ""}${indice + 1}`,
    proveniencia:
      "fallback descritivo: captura sem data-component/aria-label/classe semântica/heading/seção rotulada",
  };
}

// Marca instâncias nas demais telas (outros tamanhos da mesma rota).
export function aplicarComponentes(
  telas: Tela[],
  componentes: Componente[],
): void {
  const porAssinatura = new Map(
    componentes.map((c) => [assinatura(c.modelo), c.id]),
  );
  const visitar = (no: No) => {
    const id = porAssinatura.get(assinatura(no));
    if (id && !no.componente) no.componente = id;
    for (const filho of no.filhos) visitar(filho);
  };
  for (const tela of telas) visitar(tela.raiz);
}

export function detectarComponentes(telas: Tela[]): Componente[] {
  const grupos = new Map<
    string,
    { no: No; ancestrais: No[]; tema?: "claro" | "escuro" }[]
  >();
  const visitar = (
    no: No,
    ancestrais: No[],
    tema: "claro" | "escuro" | undefined,
  ) => {
    if (tamanho(no) >= 3 && no.tag !== "body" && no.tag !== "html") {
      const chave = assinatura(no);
      const grupo = grupos.get(chave) ?? [];
      grupo.push({ no, ancestrais, ...(tema ? { tema } : {}) });
      grupos.set(chave, grupo);
    }
    for (const filho of no.filhos) visitar(filho, [...ancestrais, no], tema);
  };
  for (const tela of telas)
    visitar(
      tela.raiz,
      [],
      tela.tema === "claro" || tela.tema === "escuro" ? tela.tema : undefined,
    );

  const componentes: Componente[] = [];
  const candidatos = [...grupos.values()]
    .filter((grupo) => grupo.length >= 2)
    .sort((a, b) => tamanho(b[0]?.no as No) - tamanho(a[0]?.no as No));

  // Maiores primeiro; subárvore já dentro de um componente não vira outro.
  const jaDentro = new Set<No>();
  const marcar = (no: No) => {
    jaDentro.add(no);
    for (const filho of no.filhos) marcar(filho);
  };
  for (const grupo of candidatos) {
    if (grupo.some(({ no }) => jaDentro.has(no))) continue;
    const id = `componente-${componentes.length + 1}`;
    for (const { no } of grupo) {
      no.componente = id;
      for (const filho of no.filhos) marcar(filho);
    }
    // Mestre na mediana das larguras reais das instâncias: primeiro
    // do grupo pode ser o breakpoint maior e fingir sistema fixo.
    const ordenado = [...grupo].sort(
      (a, b) => (a.no.retangulo?.largura ?? 0) - (b.no.retangulo?.largura ?? 0),
    );
    const primeiro = ordenado[Math.floor(ordenado.length / 2)] as {
      no: No;
      ancestrais: No[];
      tema?: "claro" | "escuro";
    };
    const { nome: nomeBase, proveniencia } = nomearComponente(
      primeiro.no,
      grupo.map((g) => g.no),
      primeiro.ancestrais,
      componentes.length,
    );
    let nome = nomeBase;
    if (componentes.some((c) => c.nome === nome)) {
      const repetidos = componentes.filter((c) =>
        c.nome.startsWith(nomeBase),
      ).length;
      nome = `${nomeBase}${repetidos + 1}`;
    }
    const doModelo = classesDaArvore(primeiro.no);
    const variantes = new Set<string>();
    for (const { no } of grupo)
      for (const c of classesDaArvore(no))
        if (!doModelo.has(c)) variantes.add(c);
    // Cor constante entre temas: mesma prop, mesmo valor literal
    // na ocorrência do outro tema = não é token (fundo branco UA
    // de textarea/input nos dois modos). Anota no modelo pra
    // emissão não ligar em variável e inverter no outro modo.
    const outraTema = grupo.find(
      (g) => g.tema && primeiro.tema && g.tema !== primeiro.tema,
    );
    if (outraTema) {
      const comparar = (modelo: No, outra: No) => {
        for (const prop of [
          "color", "background-color", "border-color", "fill", "stroke",
        ]) {
          const a = modelo.estilos[prop];
          const b = outra.estilos[prop];
          if (a && a === b && !a.includes("var("))
            modelo.coresConstantes = [
              ...new Set([...(modelo.coresConstantes ?? []), prop]),
            ];
        }
        modelo.filhos.forEach((filho, i) => {
          const par = outra.filhos[i];
          if (par) comparar(filho, par);
        });
      };
      comparar(primeiro.no, outraTema.no);
    }
    componentes.push({
      id,
      nome,
      nomeProveniencia: proveniencia,
      ocorrencias: grupo.length,
      ...(primeiro.tema ? { temaModelo: primeiro.tema } : {}),
      ...(variantes.size ? { variantes: [...variantes].sort() } : {}),
      modelo: primeiro.no,
    });
  }
  return componentes;
}
