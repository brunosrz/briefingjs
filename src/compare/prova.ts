// Gate prova-txt: parseia as DECLARAÇÕES da prova.txt emitida
// (cabeçalho, variáveis, @component, @tela, content, @instance) e
// confere contra o gabarito/grafo. Não regenera a prova pra
// comparar consigo mesma — se a prova mente sobre contagem, token
// ou texto, o gate reprova apontando a declaração. Prova ausente
// ou ilegível é limitação declarada, nunca passe.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;

export interface ProvaDeclarations {
  telas: number | null;
  componentes: number | null;
  instancias: number | null;
  variaveisClaras: number | null;
  variaveisEscuras: number | null;
  claro: Record<string, string>;
  escuro: Record<string, string>;
  componentesDeclarados: { nome: string; ocorrencias: number | null }[];
  telasDeclaradas: {
    rota: string;
    tamanho: string;
    nos: number | null;
    instancias: number | null;
  }[];
  instanciasDeclaradas: { nome: string; texto: string | null }[];
  textos: string[];
  secoes: string[];
}

export function parseProva(prova: string): ProvaDeclarations {
  const decl: ProvaDeclarations = {
    telas: null,
    componentes: null,
    instancias: null,
    variaveisClaras: null,
    variaveisEscuras: null,
    claro: {},
    escuro: {},
    componentesDeclarados: [],
    telasDeclaradas: [],
    instanciasDeclaradas: [],
    textos: [],
    secoes: [],
  };
  const cabecalho = prova.match(
    /telas:\s*(\d+)[^\n]*componentes:\s*(\d+)\s*·\s*instâncias:\s*(\d+)/,
  );
  if (cabecalho) {
    decl.telas = Number(cabecalho[1]);
    decl.componentes = Number(cabecalho[2]);
    decl.instancias = Number(cabecalho[3]);
  }
  const theme = prova.match(
    /theme:\s*(\d+)\s*variáveis claras,\s*(\d+)\s*escuras/,
  );
  if (theme) {
    decl.variaveisClaras = Number(theme[1]);
    decl.variaveisEscuras = Number(theme[2]);
  }
  // Blocos de variáveis :root[data-tema="claro|escuro"] { --x: valor; }
  for (const bloco of prova.matchAll(
    /:root\[data-tema="(claro|escuro)"\]\s*\{([^}]*)\}/g,
  )) {
    const destino = bloco[1] === "claro" ? decl.claro : decl.escuro;
    for (const linha of (bloco[2] ?? "").split("\n")) {
      const m = linha.match(/^\s*(--[\w-]+)\s*:\s*(.+?);\s*$/);
      if (m?.[1] && m[2]) destino[m[1]] = m[2].trim();
    }
  }
  for (const m of prova.matchAll(
    /\/\*\s*@component\s+(.+?)\s+—\s+(\d+)\s+ocorrências/g,
  ))
    decl.componentesDeclarados.push({
      nome: (m[1] ?? "").trim(),
      ocorrencias: Number(m[2]),
    });
  for (const m of prova.matchAll(
    /\/\*\s*@tela\s+(\S+)\s+"[^"]*"\s+(\S+)\s+\d+×\d+\s+—\s+(\d+)\s+nós,\s+(\d+)\s+instâncias\s*\*\//g,
  ))
    decl.telasDeclaradas.push({
      rota: m[1] ?? "",
      tamanho: m[2] ?? "",
      nos: Number(m[3]),
      instancias: Number(m[4]),
    });
  for (const m of prova.matchAll(/@instance\s+(\S+)(?:\s+"([^"]*)")?\s*;/g))
    decl.instanciasDeclaradas.push({
      nome: m[1] ?? "",
      texto: m[2] ?? null,
    });
  for (const m of prova.matchAll(/content:\s*"([^"]*)"\s*;/g))
    if (m[1]) decl.textos.push(m[1]);
  for (const m of prova.matchAll(/\/\*\s*seções:\s*([^*]*)\*\//g)) {
    const lista = (m[1] ?? "").trim();
    if (lista)
      decl.secoes.push(
        ...lista
          .split("·")
          .map((s) => s.trim())
          .filter(Boolean),
      );
  }
  return decl;
}

export interface ProvaFinding {
  severity: "fail" | "limitation";
  field: string;
  expected: string;
  obtained: string;
  message: string;
  nodeId: string | null;
  nodeName: string | null;
}

const normText = (t: string) => t.replace(/\s+/g, " ").trim();
const normCor = (v: string) => v.trim().toLowerCase();

function contarArvore(no: Obj): {
  nos: number;
  instancias: number;
  textos: string[];
} {
  let nos = 1;
  let instancias = no.componente || no.componentId ? 1 : 0;
  const textos: string[] = [];
  const texto = str(no.texto) ?? str(no.text);
  if (texto) textos.push(texto);
  const filhos = Array.isArray(no.filhos)
    ? no.filhos.filter(isObj)
    : Array.isArray(no.children)
      ? no.children.filter(isObj)
      : [];
  for (const filho of filhos) {
    const sub = contarArvore(filho);
    nos += sub.nos;
    instancias += sub.instancias;
    textos.push(...sub.textos);
  }
  return { nos, instancias, textos };
}

/**
 * Confere as declarações da prova contra gabarito (telas/theme/
 * componentes) e grafo (contagens). Divergência de declaração é
 * falha; prova sem as seções esperadas é limitação.
 */
export function checkProva(
  prova: string | null | undefined,
  gabarito: unknown,
  graph: unknown,
): ProvaFinding[] {
  const findings: ProvaFinding[] = [];
  const falha = (
    field: string,
    expected: string,
    obtained: string,
    message: string,
  ) =>
    findings.push({
      severity: "fail",
      field,
      expected,
      obtained,
      message,
      nodeId: null,
      nodeName: null,
    });
  if (!prova || !prova.trim()) {
    findings.push({
      severity: "limitation",
      field: "prova.txt",
      expected: "prova.txt emitida e conferida contra o gabarito",
      obtained: "prova.txt ausente nesta rodada",
      message:
        "gate prova-txt não rodou: prova.txt ausente — declaração textual não conferida",
      nodeId: null,
      nodeName: null,
    });
    return findings;
  }
  const decl = parseProva(prova);
  const gab = isObj(gabarito) ? gabarito : {};
  const grafo = isObj(graph) ? graph : {};
  const telas = Array.isArray(gab.telas) ? gab.telas.filter(isObj) : [];
  const componentes = Array.isArray(gab.componentes)
    ? gab.componentes.filter(isObj)
    : [];
  const theme = isObj(gab.theme)
    ? gab.theme
    : isObj(grafo.theme)
      ? grafo.theme
      : {};
  const claro = isObj(theme.claro) ? theme.claro : {};
  const escuro = isObj(theme.escuro) ? theme.escuro : {};
  const entities = Array.isArray(grafo.entities)
    ? grafo.entities.filter(isObj)
    : [];

  if (decl.telas === null && decl.telasDeclaradas.length === 0) {
    findings.push({
      severity: "limitation",
      field: "prova.declaracoes",
      expected: "cabeçalho/@tela parseáveis na prova.txt",
      obtained: "nenhuma declaração reconhecida",
      message:
        "prova.txt sem declarações reconhecíveis (cabeçalho/@tela): gate não confere o que não parseia",
      nodeId: null,
      nodeName: null,
    });
    return findings;
  }

  const totalInstancias = telas.reduce((soma, tela) => {
    const raiz = isObj(tela.raiz) ? tela.raiz : null;
    return soma + (raiz ? contarArvore(raiz).instancias : 0);
  }, 0);
  const conferirNumero = (
    field: string,
    declarado: number | null,
    esperado: number,
    rotulo: string,
  ) => {
    if (declarado !== null && declarado !== esperado)
      falha(
        field,
        `${esperado} (${rotulo} no gabarito/grafo)`,
        `${declarado} (declarado na prova)`,
        `prova.txt declara ${declarado} ${rotulo}, gabarito tem ${esperado}`,
      );
  };
  if (telas.length)
    conferirNumero("prova.telas", decl.telas, telas.length, "telas");
  if (componentes.length || entities.length)
    conferirNumero(
      "prova.componentes",
      decl.componentes,
      componentes.length ||
        entities.filter((e) => e.kind === "componente").length,
      "componentes",
    );
  if (telas.length)
    conferirNumero(
      "prova.instancias",
      decl.instancias,
      totalInstancias,
      "instâncias",
    );
  conferirNumero(
    "prova.theme.claro",
    decl.variaveisClaras,
    Object.keys(claro).length,
    "variáveis claras",
  );
  conferirNumero(
    "prova.theme.escuro",
    decl.variaveisEscuras,
    Object.keys(escuro).length,
    "variáveis escuras",
  );

  // Variáveis declaradas × theme do gabarito, valor a valor.
  for (const [modo, declarado, esperado] of [
    ["claro", decl.claro, claro],
    ["escuro", decl.escuro, escuro],
  ] as const) {
    for (const [nome, valor] of Object.entries(declarado)) {
      const esperadoValor = esperado[nome];
      if (typeof esperadoValor !== "string")
        falha(
          `prova.theme.${modo}`,
          `token ${nome} no theme do gabarito`,
          `${nome}: ${valor} só na prova`,
          `prova.txt declara ${nome} no modo ${modo} sem correspondente no theme`,
        );
      else if (normCor(valor) !== normCor(esperadoValor))
        falha(
          `prova.theme.${modo}`,
          `${nome}: ${esperadoValor}`,
          `${nome}: ${valor}`,
          `valor de ${nome} (${modo}) na prova diverge do theme do gabarito`,
        );
    }
    for (const nome of Object.keys(esperado))
      if (!(nome in declarado) && Object.keys(declarado).length > 0)
        falha(
          `prova.theme.${modo}`,
          `${nome} declarado na prova`,
          "ausente na prova",
          `theme tem ${nome} (${modo}) e a prova.txt não declara`,
        );
  }

  // @tela × gabarito: rota/tamanho/contagem de nós e instâncias.
  const telaPorChave = new Map<string, Obj>();
  for (const tela of telas) {
    const tamanho = isObj(tela.tamanho) ? tela.tamanho : {};
    telaPorChave.set(
      `${str(tela.rota) ?? "/"}|${str(tamanho.nome) ?? ""}`,
      tela,
    );
  }
  for (const declarada of decl.telasDeclaradas) {
    const tela = telaPorChave.get(`${declarada.rota}|${declarada.tamanho}`);
    if (!tela) {
      if (telas.length)
        falha(
          "prova.tela",
          `tela ${declarada.rota} ${declarada.tamanho} no gabarito`,
          "só na prova",
          `prova.txt declara tela ${declarada.rota} (${declarada.tamanho}) que o gabarito não tem`,
        );
      continue;
    }
    const raiz = isObj(tela.raiz) ? tela.raiz : null;
    if (!raiz) continue;
    const contagem = contarArvore(raiz);
    if (declarada.nos !== null && declarada.nos !== contagem.nos)
      falha(
        "prova.tela.nos",
        `${contagem.nos} nós em ${declarada.rota} ${declarada.tamanho}`,
        `${declarada.nos} nós declarados`,
        `prova.txt declara ${declarada.nos} nós em ${declarada.rota} (${declarada.tamanho}), gabarito tem ${contagem.nos}`,
      );
    if (
      declarada.instancias !== null &&
      declarada.instancias !== contagem.instancias
    )
      falha(
        "prova.tela.instancias",
        `${contagem.instancias} instâncias em ${declarada.rota} ${declarada.tamanho}`,
        `${declarada.instancias} declaradas`,
        `prova.txt declara ${declarada.instancias} instâncias em ${declarada.rota} (${declarada.tamanho}), gabarito tem ${contagem.instancias}`,
      );
  }
  if (telas.length && decl.telasDeclaradas.length !== telas.length)
    falha(
      "prova.telas.declaradas",
      `${telas.length} declarações @tela`,
      `${decl.telasDeclaradas.length} declarações`,
      "número de @tela na prova diverge das telas do gabarito",
    );

  // @component/@instance × componentes conhecidos.
  const nomesComponentes = new Set<string>([
    ...componentes.map((c) => str(c.nome) ?? str(c.name) ?? ""),
    ...entities
      .filter((e) => e.kind === "componente")
      .map((e) => str(e.name) ?? ""),
  ]);
  nomesComponentes.delete("");
  for (const declarado of decl.componentesDeclarados)
    if (nomesComponentes.size && !nomesComponentes.has(declarado.nome))
      falha(
        "prova.componente",
        `componente ${declarado.nome} no gabarito/grafo`,
        "só na prova",
        `prova.txt declara @component ${declarado.nome} sem correspondente no gabarito`,
      );
  for (const instancia of decl.instanciasDeclaradas)
    if (nomesComponentes.size && !nomesComponentes.has(instancia.nome))
      falha(
        "prova.instance",
        `instância de componente conhecido`,
        `@instance ${instancia.nome}`,
        `prova.txt declara @instance ${instancia.nome} sem componente correspondente`,
      );

  // content: "..." precisa existir nos textos do gabarito
  // (multiconjunto: repetir texto que só existe uma vez também mente).
  const textosGabarito = new Map<string, number>();
  const registrarTexto = (texto: string) => {
    const chave = normText(texto).replace(/"/g, "'");
    textosGabarito.set(chave, (textosGabarito.get(chave) ?? 0) + 1);
  };
  for (const tela of telas) {
    const raiz = isObj(tela.raiz) ? tela.raiz : null;
    if (raiz)
      for (const texto of contarArvore(raiz).textos) registrarTexto(texto);
  }
  for (const comp of componentes) {
    const modelo = isObj(comp.modelo) ? comp.modelo : null;
    if (modelo)
      for (const texto of contarArvore(modelo).textos) registrarTexto(texto);
  }
  for (const e of entities) {
    const texto = str(e.text);
    if (texto) registrarTexto(texto);
  }
  if (textosGabarito.size) {
    const restantes = new Map(textosGabarito);
    for (const texto of decl.textos) {
      const chave = normText(texto);
      const disponivel = restantes.get(chave) ?? 0;
      // content pode vir truncado/aspas trocadas na prova: aceita
      // prefixo de texto conhecido, reprova texto inventado.
      const prefixo = [...restantes.keys()].some(
        (conhecido) =>
          conhecido.startsWith(chave) && (restantes.get(conhecido) ?? 0) > 0,
      );
      if (disponivel > 0) restantes.set(chave, disponivel - 1);
      else if (!prefixo)
        falha(
          "prova.content",
          "texto presente no gabarito",
          JSON.stringify(texto.slice(0, 60)),
          `prova.txt declara content que o gabarito não tem: "${texto.slice(0, 60)}"`,
        );
    }
  }
  return findings;
}
