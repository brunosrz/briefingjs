// Gate proof-txt: parseia as DECLARAÇÕES da proof.txt emitida
// (cabeçalho, variáveis, @component, @tela, content, @instance) e
// confere contra o gabarito/grafo. Não regenera a prova pra
// comparar consigo mesma — se a prova mente sobre count, token
// ou texto, o gate reprova apontando a declaração. Prova ausente
// ou ilegível é limitação declared, nunca passe.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;

export interface ProofDeclarations {
  screens: number | null;
  components: number | null;
  instances: number | null;
  lightVariables: number | null;
  darkVariables: number | null;
  light: Record<string, string>;
  dark: Record<string, string>;
  declaredComponents: { name: string; occurrences: number | null }[];
  declaredScreens: {
    route: string;
    size: string;
    nos: number | null;
    instances: number | null;
  }[];
  instancesDeclaradas: { name: string; text: string | null }[];
  texts: string[];
  secoes: string[];
}

export function parseProof(prova: string): ProofDeclarations {
  const declarations: ProofDeclarations = {
    screens: null,
    components: null,
    instances: null,
    lightVariables: null,
    darkVariables: null,
    light: {},
    dark: {},
    declaredComponents: [],
    declaredScreens: [],
    instancesDeclaradas: [],
    texts: [],
    secoes: [],
  };
  const cabecalho = prova.match(
    /screens:\s*(\d+)[^\n]*components:\s*(\d+)\s*·\s*instâncias:\s*(\d+)/,
  );
  if (cabecalho) {
    declarations.screens = Number(cabecalho[1]);
    declarations.components = Number(cabecalho[2]);
    declarations.instances = Number(cabecalho[3]);
  }
  const theme = prova.match(
    /theme:\s*(\d+)\s*variáveis claras,\s*(\d+)\s*escuras/,
  );
  if (theme) {
    declarations.lightVariables = Number(theme[1]);
    declarations.darkVariables = Number(theme[2]);
  }
  // Blocos de variáveis :root[data-tema="claro|escuro"] { --x: valor; }
  for (const block of prova.matchAll(
    /:root\[data-(?:theme|tema)="(light|dark|claro|escuro)"\]\s*\{([^}]*)\}/g,
  )) {
    const destination =
      block[1] === "light" || block[1] === "claro"
        ? declarations.light
        : declarations.dark;
    for (const linha of (block[2] ?? "").split("\n")) {
      const m = linha.match(/^\s*(--[\w-]+)\s*:\s*(.+?);\s*$/);
      if (m?.[1] && m[2]) destination[m[1]] = m[2].trim();
    }
  }
  for (const m of prova.matchAll(
    /\/\*\s*@component\s+(.+?)\s+—\s+(\d+)\s+ocorrências/g,
  ))
    declarations.declaredComponents.push({
      name: (m[1] ?? "").trim(),
      occurrences: Number(m[2]),
    });
  for (const m of prova.matchAll(
    /\/\*\s*@screen\s+(\S+)\s+"[^"]*"\s+(\S+)\s+\d+×\d+\s+—\s+(\d+)\s+nós,\s+(\d+)\s+instâncias\s*\*\//g,
  ))
    declarations.declaredScreens.push({
      route: m[1] ?? "",
      size: m[2] ?? "",
      nos: Number(m[3]),
      instances: Number(m[4]),
    });
  for (const m of prova.matchAll(/@instance\s+(\S+)(?:\s+"([^"]*)")?\s*;/g))
    declarations.instancesDeclaradas.push({
      name: m[1] ?? "",
      text: m[2] ?? null,
    });
  for (const m of prova.matchAll(/content:\s*"([^"]*)"\s*;/g))
    if (m[1]) declarations.texts.push(m[1]);
  for (const m of prova.matchAll(/\/\*\s*seções:\s*([^*]*)\*\//g)) {
    const lista = (m[1] ?? "").trim();
    if (lista)
      declarations.secoes.push(
        ...lista
          .split("·")
          .map((s) => s.trim())
          .filter(Boolean),
      );
  }
  return declarations;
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
  instances: number;
  texts: string[];
} {
  let nos = 1;
  let instances = no.component || no.componentId ? 1 : 0;
  const texts: string[] = [];
  const text = str(no.text) ?? str(no.text);
  if (text) texts.push(text);
  const children = Array.isArray(no.children)
    ? no.children.filter(isObj)
    : Array.isArray(no.children)
      ? no.children.filter(isObj)
      : [];
  for (const filho of children) {
    const sub = contarArvore(filho);
    nos += sub.nos;
    instances += sub.instances;
    texts.push(...sub.texts);
  }
  return { nos, instances, texts };
}

/**
 * Confere as declarações da prova contra gabarito (telas/theme/
 * componentes) e grafo (contagens). Divergência de declaração é
 * falha; prova sem as seções esperadas é limitação.
 */
export function checkProof(
  prova: string | null | undefined,
  reference: unknown,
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
  if (!prova?.trim()) {
    findings.push({
      severity: "limitation",
      field: "proof.txt",
      expected: "proof.txt emitida e conferida contra o reference",
      obtained: "proof.txt ausente nesta rodada",
      message:
        "gate proof-txt não rodou: proof.txt ausente — declaração textual não conferida",
      nodeId: null,
      nodeName: null,
    });
    return findings;
  }
  const declarations = parseProof(prova);
  const gab = isObj(reference) ? reference : {};
  const grafo = isObj(graph) ? graph : {};
  const rawScreens = Array.isArray(gab.captureScreens)
    ? gab.captureScreens
    : gab.screens;
  const screens = Array.isArray(rawScreens) ? rawScreens.filter(isObj) : [];
  const components = Array.isArray(gab.components)
    ? gab.components.filter(isObj)
    : [];
  const theme = isObj(gab.theme)
    ? gab.theme
    : isObj(grafo.theme)
      ? grafo.theme
      : {};
  const light = isObj(theme.light) ? theme.light : {};
  const dark = isObj(theme.dark) ? theme.dark : {};
  const entities = Array.isArray(grafo.entities)
    ? grafo.entities.filter(isObj)
    : [];

  if (
    declarations.screens === null &&
    declarations.declaredScreens.length === 0
  ) {
    findings.push({
      severity: "limitation",
      field: "proof.declarations",
      expected: "cabeçalho/@screen parseáveis na proof.txt",
      obtained: "nenhuma declaração reconhecida",
      message:
        "proof.txt sem declarações reconhecíveis (cabeçalho/@screen): gate não confere o que não parseia",
      nodeId: null,
      nodeName: null,
    });
    return findings;
  }

  const totalInstancias = screens.reduce((soma, screen) => {
    const root = isObj(screen.root) ? screen.root : null;
    return soma + (root ? contarArvore(root).instances : 0);
  }, 0);
  const conferirNumero = (
    field: string,
    declared: number | null,
    expected: number,
    label: string,
  ) => {
    if (declared !== null && declared !== expected)
      falha(
        field,
        `${expected} (${label} no reference/grafo)`,
        `${declared} (declared na prova)`,
        `proof.txt declara ${declared} ${label}, reference tem ${expected}`,
      );
  };
  if (screens.length)
    conferirNumero(
      "proof.screens",
      declarations.screens,
      screens.length,
      "screens",
    );
  if (components.length || entities.length)
    conferirNumero(
      "proof.components",
      declarations.components,
      components.length ||
        entities.filter((e) => e.kind === "component").length,
      "components",
    );
  if (screens.length)
    conferirNumero(
      "proof.instances",
      declarations.instances,
      totalInstancias,
      "instâncias",
    );
  conferirNumero(
    "proof.theme.light",
    declarations.lightVariables,
    Object.keys(light).length,
    "variáveis claras",
  );
  conferirNumero(
    "proof.theme.dark",
    declarations.darkVariables,
    Object.keys(dark).length,
    "variáveis escuras",
  );

  // Variáveis declareds × theme do gabarito, valor a valor.
  for (const [mode, declared, expected] of [
    ["light", declarations.light, light],
    ["dark", declarations.dark, dark],
  ] as const) {
    for (const [name, value] of Object.entries(declared)) {
      const expectedValor = expected[name];
      if (typeof expectedValor !== "string")
        falha(
          `proof.theme.${mode}`,
          `token ${name} no theme do reference`,
          `${name}: ${value} só na prova`,
          `proof.txt declara ${name} no mode ${mode} sem correspondente no theme`,
        );
      else if (normCor(value) !== normCor(expectedValor))
        falha(
          `proof.theme.${mode}`,
          `${name}: ${expectedValor}`,
          `${name}: ${value}`,
          `value de ${name} (${mode}) na prova diverge do theme do reference`,
        );
    }
    for (const name of Object.keys(expected))
      if (!(name in declared) && Object.keys(declared).length > 0)
        falha(
          `proof.theme.${mode}`,
          `${name} declared na prova`,
          "ausente na prova",
          `theme tem ${name} (${mode}) e a proof.txt não declara`,
        );
  }

  // @tela × gabarito: rota/tamanho/count de nós e instâncias.
  const telaPorChave = new Map<string, Obj>();
  for (const screen of screens) {
    const size = isObj(screen.size) ? screen.size : {};
    telaPorChave.set(
      `${str(screen.route) ?? "/"}|${str(size.name) ?? ""}`,
      screen,
    );
  }
  for (const declared of declarations.declaredScreens) {
    const screen = telaPorChave.get(`${declared.route}|${declared.size}`);
    if (!screen) {
      if (screens.length)
        falha(
          "proof.screen",
          `screen ${declared.route} ${declared.size} no reference`,
          "só na prova",
          `proof.txt declara screen ${declared.route} (${declared.size}) que o reference não tem`,
        );
      continue;
    }
    const root = isObj(screen.root) ? screen.root : null;
    if (!root) continue;
    const count = contarArvore(root);
    if (declared.nos !== null && declared.nos !== count.nos)
      falha(
        "proof.screen.nos",
        `${count.nos} nós em ${declared.route} ${declared.size}`,
        `${declared.nos} nós declareds`,
        `proof.txt declara ${declared.nos} nós em ${declared.route} (${declared.size}), reference tem ${count.nos}`,
      );
    if (declared.instances !== null && declared.instances !== count.instances)
      falha(
        "proof.screen.instances",
        `${count.instances} instâncias em ${declared.route} ${declared.size}`,
        `${declared.instances} declareds`,
        `proof.txt declara ${declared.instances} instâncias em ${declared.route} (${declared.size}), reference tem ${count.instances}`,
      );
  }
  if (screens.length && declarations.declaredScreens.length !== screens.length)
    falha(
      "proof.screens.declareds",
      `${screens.length} declarações @screen`,
      `${declarations.declaredScreens.length} declarações`,
      "número de @screen na prova diverge das screens do reference",
    );

  // @component/@instance × componentes conhecidos.
  const nomesComponentes = new Set<string>([
    ...components.map((c) => str(c.name) ?? str(c.name) ?? ""),
    ...entities
      .filter((e) => e.kind === "component")
      .map((e) => str(e.name) ?? ""),
  ]);
  nomesComponentes.delete("");
  for (const declared of declarations.declaredComponents)
    if (nomesComponentes.size && !nomesComponentes.has(declared.name))
      falha(
        "proof.component",
        `component ${declared.name} no reference/grafo`,
        "só na prova",
        `proof.txt declara @component ${declared.name} sem correspondente no reference`,
      );
  for (const instance of declarations.instancesDeclaradas)
    if (nomesComponentes.size && !nomesComponentes.has(instance.name))
      falha(
        "proof.instance",
        `instância de component conhecido`,
        `@instance ${instance.name}`,
        `proof.txt declara @instance ${instance.name} sem component correspondente`,
      );

  // content: "..." precisa existir nos texts do gabarito
  // (multiconjunto: repetir texto que só existe uma vez também mente).
  const textsGabarito = new Map<string, number>();
  const registrarTexto = (text: string) => {
    const chave = normText(text).replace(/"/g, "'");
    textsGabarito.set(chave, (textsGabarito.get(chave) ?? 0) + 1);
  };
  for (const screen of screens) {
    const root = isObj(screen.root) ? screen.root : null;
    if (root) for (const text of contarArvore(root).texts) registrarTexto(text);
  }
  for (const comp of components) {
    const model = isObj(comp.model) ? comp.model : null;
    if (model)
      for (const text of contarArvore(model).texts) registrarTexto(text);
  }
  for (const e of entities) {
    const text = str(e.text);
    if (text) registrarTexto(text);
  }
  if (textsGabarito.size) {
    const restantes = new Map(textsGabarito);
    for (const text of declarations.texts) {
      const chave = normText(text);
      const disponivel = restantes.get(chave) ?? 0;
      // content pode vir truncado/aspas trocadas na prova: aceita
      // prefixo de texto conhecido, reprova texto inventado.
      const prefix = [...restantes.keys()].some(
        (conhecido) =>
          conhecido.startsWith(chave) && (restantes.get(conhecido) ?? 0) > 0,
      );
      if (disponivel > 0) restantes.set(chave, disponivel - 1);
      else if (!prefix)
        falha(
          "proof.content",
          "text presente no reference",
          JSON.stringify(text.slice(0, 60)),
          `proof.txt declara content que o reference não tem: "${text.slice(0, 60)}"`,
        );
    }
  }
  return findings;
}
