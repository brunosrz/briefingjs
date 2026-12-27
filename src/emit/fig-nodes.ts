// .fig nó a nó estrutural: decodifica (lerFig, em emit.ts), casa
// cada nó do .fig com o nó do grafo/gabarito pela estrutura —
// frame da tela, símbolo do componente, filhos na ordem, nome
// seletor, texto, tipo e tamanho — e grava fig-node-map.json
// (guid -> graphId). Nó casado divergente é falha; nó que não casa
// (extra no .fig ou esperado ausente) é limitação declarada, nunca
// passe disfarçado: o gate só passa com tudo casado e igual.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null =>
  typeof v === "string" && v !== "" ? v : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

export interface FigNode {
  guid: string;
  type: string;
  name: string;
  parentGuid: string | null;
  position: string;
  width: number | null;
  height: number | null;
  x: number;
  y: number;
  visible: boolean;
  clipsContent: boolean;
  stackMode: string | null;
  text: string | null;
  raw: Obj;
}

export function guidKey(guid: unknown): string {
  if (isObj(guid)) return `${guid.sessionID ?? "?"}:${guid.localID ?? "?"}`;
  return String(guid ?? "?");
}

/** Nós planos do .fig decodificado (mensagem.nodeChanges do lerFig). */
export function figNodesOf(mensagem: unknown): FigNode[] {
  const lista =
    isObj(mensagem) && Array.isArray(mensagem.nodeChanges)
      ? mensagem.nodeChanges
      : [];
  const nodes: FigNode[] = [];
  for (const bruto of lista) {
    if (!isObj(bruto) || !bruto.guid) continue;
    const parent = isObj(bruto.parentIndex) ? bruto.parentIndex : null;
    const size = isObj(bruto.size) ? bruto.size : null;
    const textData = isObj(bruto.textData) ? bruto.textData : null;
    const transform = isObj(bruto.transform) ? bruto.transform : null;
    nodes.push({
      guid: guidKey(bruto.guid),
      type: str(bruto.type) ?? "?",
      name: str(bruto.name) ?? "",
      parentGuid: parent?.guid ? guidKey(parent.guid) : null,
      position: str(parent?.position) ?? "",
      width: num(size?.x),
      height: num(size?.y),
      x: num(transform?.m02) ?? 0,
      y: num(transform?.m12) ?? 0,
      visible: bruto.visible !== false,
      clipsContent: bruto.frameMaskDisabled === false,
      stackMode: str(bruto.stackMode),
      text: str(textData?.characters),
      raw: bruto,
    });
  }
  return nodes;
}

/**
 * Todas as strings do .fig decodificado (nome, texto, fonte,
 * variável...): é o texto que a varredura de segredo enxerga —
 * nos bytes crus ele está comprimido/codificado em Kiwi.
 */
export function extractFigStrings(mensagem: unknown): string[] {
  const strings: string[] = [];
  const andar = (v: unknown): void => {
    if (typeof v === "string") {
      if (v.length >= 4) strings.push(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) andar(item);
      return;
    }
    if (isObj(v)) for (const valor of Object.values(v)) andar(valor);
  };
  andar(mensagem);
  return strings;
}

// --- árvore esperada (gabarito/grafo) -------------------------------

interface ExpectedNode {
  id: string;
  /** Nome esperado no .fig (seletor, componente ou frame). */
  figName: string;
  tag: string | null;
  text: string | null;
  width: number | null;
  height: number | null;
  x: number | null;
  y: number | null;
  overflow: string | null;
  componentName: string | null;
  children: ExpectedNode[];
  /** Instância colapsa a subárvore no .fig (overrides, sem filhos). */
  collapses: boolean;
}

function selectorOf(no: Obj): string {
  const tag = str(no.tag) ?? "div";
  // O emissor nomeia pelo id do DOM (nomeDoNo: tag#id.classes). No
  // modelo do componente esse id mora em `id`; na tela do gabarito
  // `id` é a identidade do grafo (no:...) e o id do DOM vai em
  // atributos["data-dom-id"]. Sem isso o esperado sai sem #id e
  // todo nó com id reprova fig.name mesmo casado certo.
  const idBruto = str(no.id);
  const domId =
    str(no.domId) ??
    (isObj(no.atributos) ? str(no.atributos["data-dom-id"]) : null) ??
    (isObj(no.payload) ? str(no.payload.domId) : null) ??
    (idBruto && !/^(no|componente|frame|tela|token|asset):/.test(idBruto)
      ? idBruto
      : null);
  const classes = Array.isArray(no.classes)
    ? no.classes.filter((c): c is string => typeof c === "string")
    : [];
  return `${tag}${domId ? `#${domId}` : ""}${classes.length ? `.${classes.join(".")}` : ""}`;
}

function rectOf(no: Obj): {
  width: number | null;
  height: number | null;
  x: number | null;
  y: number | null;
} {
  const rect = isObj(no.rect)
    ? no.rect
    : isObj(no.retangulo)
      ? no.retangulo
      : null;
  return {
    width: num(rect?.width) ?? num(rect?.largura),
    height: num(rect?.height) ?? num(rect?.altura),
    x: num(rect?.x),
    y: num(rect?.y),
  };
}

function expectedFromTree(
  no: Obj,
  componentNames: Map<string, string>,
  idPrefix: string,
): ExpectedNode {
  const filhos = Array.isArray(no.filhos)
    ? no.filhos.filter(isObj)
    : Array.isArray(no.children)
      ? no.children.filter(isObj)
      : [];
  const componenteId = str(no.componente) ?? str(no.componentId);
  const componentName =
    (isObj(no.component) ? str(no.component.name) : null) ??
    (componenteId ? (componentNames.get(componenteId) ?? null) : null) ??
    // Identidade real do grafo: a entidade do nó instância carrega
    // component.name/masterId mesmo quando a referência no
    // gabarito é o id antigo do bundle (componente-2).
    (str(no.id) ? (componentNames.get(`node:${no.id}`) ?? null) : null);
  const rect = rectOf(no);
  return {
    id: str(no.id) ?? idPrefix,
    figName: componentName ?? selectorOf(no),
    tag: str(no.tag),
    text: str(no.texto) ?? str(no.text),
    width: rect.width,
    height: rect.height,
    x: rect.x,
    y: rect.y,
    overflow:
      (isObj(no.estilos)
        ? [no.estilos.overflow, no.estilos["overflow-x"], no.estilos["overflow-y"]]
            .filter((v): v is string => typeof v === "string")
            .join(" ")
        : null) || null,
    componentName,
    children: filhos.map((filho, i) =>
      expectedFromTree(filho, componentNames, `${idPrefix}/${i}`),
    ),
    collapses: componentName !== null,
  };
}

interface ExpectedRoots {
  telas: ExpectedNode[];
  componentes: ExpectedNode[];
  tokens: Map<string, string>;
}

function expectedRoots(graph: unknown, gabarito: unknown): ExpectedRoots {
  const g = isObj(graph) ? graph : {};
  const entities = Array.isArray(g.entities) ? g.entities.filter(isObj) : [];
  const componentNames = new Map<string, string>();
  for (const e of entities) {
    if (e.kind === "componente" && str(e.id))
      componentNames.set(e.id as string, str(e.name) ?? (e.id as string));
    // Nó instância do grafo: id do nó -> nome do componente. É a
    // identidade que a emissão usou pra gerar o INSTANCE; a tela
    // do gabarito referencia o id antigo do bundle (componente-2),
    // que não existe como entidade.
    if (
      e.kind === "no" &&
      str(e.id) &&
      isObj(e.component) &&
      e.component.isMaster !== true &&
      str(e.component.name)
    )
      componentNames.set(`node:${e.id}`, e.component.name as string);
  }
  // Gabarito: componentes[].id é o id do grafo (componente:hash),
  // mas telas/modelo referenciam o id do bundle guardado em
  // modelo.componente (componente-1). Mapear os dois pro nome.
  const gabComp = isObj(gabarito) ? gabarito : {};
  if (Array.isArray(gabComp.componentes))
    for (const comp of gabComp.componentes.filter(isObj)) {
      const nome = str(comp.nome) ?? str(comp.name);
      if (!nome) continue;
      if (str(comp.id)) componentNames.set(comp.id as string, nome);
      const modelo = isObj(comp.modelo) ? comp.modelo : null;
      const refAntiga = modelo ? str(modelo.componente) : null;
      if (refAntiga) componentNames.set(refAntiga, nome);
    }
  const tokens = new Map<string, string>();
  for (const e of entities)
    if (e.kind === "token" && str(e.name) && str(e.id))
      tokens.set((e.name as string).replace(/^--/, ""), e.id as string);

  const gab = isObj(gabarito) ? gabarito : {};
  const telas: ExpectedNode[] = [];
  if (Array.isArray(gab.telas)) {
    for (const tela of gab.telas.filter(isObj)) {
      const tamanho = isObj(tela.tamanho) ? tela.tamanho : {};
      const rota = str(tela.rota) ?? "/";
      const nomeTamanho = str(tamanho.nome) ?? "";
      const raiz = isObj(tela.raiz) ? tela.raiz : null;
      telas.push({
        id: `frame:${rota}@${nomeTamanho}`,
        figName: `${rota} · ${nomeTamanho}`,
        tag: null,
        text: null,
        width: num(tamanho.largura),
        // Altura do frame = altura da página capturada (raiz), nunca
        // só o viewport: rodapé cortado reprova aqui.
        height: raiz ? rectOf(raiz).height : null,
        x: 0,
        y: 0,
        overflow: null,
        componentName: null,
        children: raiz
          ? [
              expectedFromTree(
                raiz,
                componentNames,
                `frame:${rota}@${nomeTamanho}/raiz`,
              ),
            ]
          : [],
        collapses: false,
      });
    }
  } else if (entities.length) {
    const byParent = new Map<string, Obj[]>();
    for (const e of entities) {
      const pai = str(e.parentId);
      if (!pai) continue;
      const lista = byParent.get(pai) ?? [];
      lista.push(e);
      byParent.set(pai, lista);
    }
    const montar = (e: Obj): ExpectedNode => {
      const filhos = (byParent.get(e.id as string) ?? []).filter(
        (f) => f.kind === "no",
      );
      const base = expectedFromTree(
        { ...e, filhos: [] },
        componentNames,
        e.id as string,
      );
      return { ...base, children: filhos.map(montar) };
    };
    for (const e of entities.filter((x) => x.kind === "tela")) {
      const rota = str(e.route) ?? "/";
      const bp = str(e.breakpoint) ?? "";
      telas.push({
        id: e.id as string,
        figName: `${rota} · ${bp}`,
        tag: null,
        text: null,
        width: rectOf(e).width,
        height: null,
        x: 0,
        y: 0,
        overflow: null,
        componentName: null,
        children: (byParent.get(e.id as string) ?? [])
          .filter((f) => f.kind === "no")
          .map(montar),
        collapses: false,
      });
    }
  }

  const componentes: ExpectedNode[] = [];
  const gabComponentes = Array.isArray(gab.componentes)
    ? gab.componentes.filter(isObj)
    : [];
  if (gabComponentes.length) {
    for (const comp of gabComponentes) {
      const id = str(comp.id) ?? `componente:${str(comp.nome) ?? "?"}`;
      const nome = str(comp.nome) ?? str(comp.name) ?? id;
      const modelo = isObj(comp.modelo) ? comp.modelo : null;
      componentes.push({
        id,
        figName: nome,
        tag: modelo ? str(modelo.tag) : null,
        text: modelo ? (str(modelo.texto) ?? str(modelo.text)) : null,
        width: null, // símbolo nasce na mediana das instâncias
        height: modelo ? rectOf(modelo).height : null,
        x: modelo ? rectOf(modelo).x : null,
        y: modelo ? rectOf(modelo).y : null,
        overflow: null,
        componentName: nome,
        children: modelo
          ? (Array.isArray(modelo.filhos)
              ? modelo.filhos.filter(isObj)
              : []
            ).map((filho, i) =>
              expectedFromTree(filho, componentNames, `${id}#modelo/${i}`),
            )
          : [],
        collapses: false,
      });
    }
  } else {
    for (const e of entities.filter((x) => x.kind === "componente")) {
      const modelo =
        isObj(e.payload) && isObj(e.payload.modelo) ? e.payload.modelo : null;
      componentes.push({
        id: e.id as string,
        figName: str(e.name) ?? (e.id as string),
        tag: modelo ? str(modelo.tag) : null,
        text: modelo ? (str(modelo.texto) ?? str(modelo.text)) : null,
        width: null,
        height: modelo ? rectOf(modelo).height : null,
        x: modelo ? rectOf(modelo).x : null,
        y: modelo ? rectOf(modelo).y : null,
        overflow: null,
        componentName: str(e.name),
        children: modelo
          ? (Array.isArray(modelo.filhos)
              ? modelo.filhos.filter(isObj)
              : []
            ).map((filho, i) =>
              expectedFromTree(filho, componentNames, `${e.id}#modelo/${i}`),
            )
          : [],
        collapses: false,
      });
    }
  }
  return { telas, componentes, tokens };
}

// --- casamento estrutural -------------------------------------------

export interface FigNodeMap {
  version: 1;
  /** guid ("sessionID:localID") -> graphId */
  map: Record<string, string>;
  unmatchedFig: { guid: string; type: string; name: string; reason: string }[];
  unmatchedExpected: { id: string; name: string; reason: string }[];
  containers: { guid: string; type: string; name: string }[];
  counts: {
    figNodes: number;
    matched: number;
    unmatchedFig: number;
    unmatchedExpected: number;
  };
}

export interface FigStructuralFinding {
  severity: "fail" | "limitation";
  field: string;
  expected: string;
  obtained: string;
  message: string;
  nodeId: string | null;
  nodeName: string | null;
}

const normText = (t: string) => t.replace(/\s+/g, " ").trim();

function score(fig: FigNode, exp: ExpectedNode): number {
  let pontos = 0;
  if (fig.name === exp.figName) pontos += 4;
  else if (exp.componentName && fig.name === exp.componentName) pontos += 4;
  else if (exp.tag && fig.name.startsWith(exp.tag)) pontos += 1;
  if (fig.text && exp.text && normText(fig.text) === normText(exp.text))
    pontos += 3;
  if (fig.type === "INSTANCE" && exp.componentName) pontos += 2;
  if (fig.type === "TEXT" && exp.text && exp.children.length === 0) pontos += 1;
  if (
    fig.width !== null &&
    exp.width !== null &&
    Math.abs(fig.width - exp.width) <= Math.max(8, exp.width * 0.1)
  )
    pontos += 1;
  return pontos;
}

export function buildFigNodeMap(
  nodes: FigNode[],
  graph: unknown,
  gabarito: unknown,
): { nodeMap: FigNodeMap; findings: FigStructuralFinding[] } {
  const roots = expectedRoots(graph, gabarito);
  const byGuid = new Map(nodes.map((n) => [n.guid, n]));
  const childrenOf = new Map<string, FigNode[]>();
  for (const node of nodes) {
    if (!node.parentGuid) continue;
    const lista = childrenOf.get(node.parentGuid) ?? [];
    lista.push(node);
    childrenOf.set(node.parentGuid, lista);
  }
  for (const lista of childrenOf.values())
    // position é base-94 de largura fixa (posicao() do emissor):
    // ordem é a lexicográfica por code unit. localeCompare ordena
    // pontuação por regra de locale e embaralha os irmãos
    // (seções/carrossel fora de ordem -> DP casa vizinho errado).
    lista.sort((a, b) =>
      a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
    );

  const map: Record<string, string> = {};
  const unmatchedFig: FigNodeMap["unmatchedFig"] = [];
  const unmatchedExpected: FigNodeMap["unmatchedExpected"] = [];
  const containers: FigNodeMap["containers"] = [];
  const findings: FigStructuralFinding[] = [];
  const casados = new Set<string>();
  const matchedPairs: { fig: FigNode; exp: ExpectedNode }[] = [];

  const divergencia = (
    exp: ExpectedNode,
    fig: FigNode,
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
      nodeId: exp.id,
      nodeName: exp.figName,
    });

  const conferirPar = (fig: FigNode, exp: ExpectedNode): void => {
    matchedPairs.push({ fig, exp });
    // Instância expandida por fidelidade (tamanho capturado difere
    // do símbolo, ex. mobile × wide): FRAME com nome seletor é o
    // componente na geometria daquela tela, não divergência.
    const expandedInstance =
      exp.componentName !== null && fig.type === "FRAME";
    if (fig.name !== exp.figName && !expandedInstance)
      divergencia(
        exp,
        fig,
        "fig.name",
        exp.figName,
        fig.name,
        `nó do .fig com nome divergente do grafo: esperado "${exp.figName}", obtido "${fig.name}" (${fig.guid})`,
      );
    if (fig.type === "INSTANCE" && !exp.componentName)
      divergencia(
        exp,
        fig,
        "fig.type",
        "nó comum (FRAME/TEXT)",
        "INSTANCE",
        `instância no .fig sem componente correspondente no grafo: ${exp.figName}`,
      );
    if (
      exp.componentName &&
      fig.type !== "INSTANCE" &&
      fig.type !== "SYMBOL" &&
      fig.type !== "FRAME" &&
      !exp.id.includes("#modelo")
    )
      divergencia(
        exp,
        fig,
        "fig.type",
        `INSTANCE de ${exp.componentName}`,
        fig.type,
        `componente ${exp.componentName} não virou instância/símbolo no .fig`,
      );
    if (
      fig.type === "TEXT" &&
      exp.text !== null &&
      normText(fig.text ?? "") !== normText(exp.text)
    )
      divergencia(
        exp,
        fig,
        "fig.text",
        JSON.stringify(exp.text),
        JSON.stringify(fig.text),
        `texto do .fig divergente do gabarito em ${exp.figName}`,
      );
    for (const [campo, figValor, expValor] of [
      ["width", fig.width, exp.width],
      ["height", fig.height, exp.height],
    ] as const) {
      if (figValor === null || expValor === null || expValor === 0) continue;
      const tolerancia = 2;
      if (Math.abs(figValor - expValor) > tolerancia)
        divergencia(
          exp,
          fig,
          `fig.size.${campo}`,
          `${Math.round(expValor)}px`,
          `${Math.round(figValor)}px`,
          `tamanho do .fig divergente em ${exp.figName}: ${campo} esperado ${Math.round(expValor)}px, obtido ${Math.round(figValor)}px (tolerância ${tolerancia}px)`,
        );
    }
  };

  const casarFilhos = (fig: FigNode, exp: ExpectedNode): void => {
    const figFilhos = childrenOf.get(fig.guid) ?? [];
    if (exp.collapses && fig.type === "INSTANCE") {
      // Instância: subárvore DOM vira override, não nó filho.
      for (const filho of figFilhos) {
        unmatchedFig.push({
          guid: filho.guid,
          type: filho.type,
          name: filho.name,
          reason: `filho de instância ${exp.figName}: estrutura interna não é nó do grafo`,
        });
        casados.add(filho.guid);
      }
      return;
    }
    // Texto com fundo próprio: FRAME + TEXT filho de mesmo nome —
    // os dois são o mesmo nó do grafo.
    const restantes = [...figFilhos];
    if (
      fig.type === "FRAME" &&
      exp.text &&
      exp.children.length === 0 &&
      restantes.length === 1 &&
      restantes[0]?.type === "TEXT" &&
      restantes[0].name === exp.figName
    ) {
      const texto = restantes[0];
      map[texto.guid] = exp.id;
      casados.add(texto.guid);
      if (normText(texto.text ?? "") !== normText(exp.text))
        divergencia(
          exp,
          texto,
          "fig.text",
          JSON.stringify(exp.text),
          JSON.stringify(texto.text),
          `texto do .fig divergente do gabarito em ${exp.figName}`,
        );
      return;
    }
    // Texto direto de nó que não é TEXT (input/textarea com
    // placeholder/valor, label/botão com texto misto, pseudo): a
    // emissão sintetiza um span TEXT como primeiro filho
    // (filhosDe). Ele é o texto do próprio nó esperado — casa com
    // o mesmo id e o texto é conferido; divergente reprova, não
    // vira "não casado". Sem o span, o texto sumiu da emissão.
    if (fig.type === "FRAME" && exp.text) {
      const sintetico = restantes[0];
      if (sintetico?.type === "TEXT" && sintetico.name === "span") {
        map[sintetico.guid] = exp.id;
        casados.add(sintetico.guid);
        if (normText(sintetico.text ?? "") !== normText(exp.text))
          divergencia(
            exp,
            sintetico,
            "fig.text",
            JSON.stringify(exp.text),
            JSON.stringify(sintetico.text),
            `texto do .fig divergente do gabarito em ${exp.figName}`,
          );
        restantes.shift();
      } else if (
        exp.children.length > 0 ||
        (exp.tag !== null &&
          ["input", "textarea", "select", "::before", "::after"].includes(
            exp.tag,
          ))
      ) {
        divergencia(
          exp,
          fig,
          "fig.text",
          JSON.stringify(exp.text),
          "(sem nó de texto no .fig)",
          `texto do gabarito ausente no .fig em ${exp.figName}`,
        );
      }
    }
    // Alinhamento por sequência com pontuação (extra/ausente não
    // desloca o resto da árvore).
    const expFilhos = exp.children;
    const dp: number[][] = Array.from({ length: restantes.length + 1 }, () =>
      new Array<number>(expFilhos.length + 1).fill(0),
    );
    for (let i = restantes.length - 1; i >= 0; i--)
      for (let j = expFilhos.length - 1; j >= 0; j--) {
        const figFilho = restantes[i] as FigNode;
        const expFilho = expFilhos[j] as ExpectedNode;
        const casar =
          score(figFilho, expFilho) > 0
            ? score(figFilho, expFilho) + (dp[i + 1]?.[j + 1] ?? 0)
            : -Infinity;
        dp[i]![j] = Math.max(casar, dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0);
      }
    let i = 0;
    let j = 0;
    while (i < restantes.length || j < expFilhos.length) {
      const figFilho = restantes[i];
      const expFilho = expFilhos[j];
      if (
        figFilho &&
        expFilho &&
        score(figFilho, expFilho) > 0 &&
        (dp[i]?.[j] ?? 0) ===
          score(figFilho, expFilho) + (dp[i + 1]?.[j + 1] ?? 0)
      ) {
        map[figFilho.guid] = expFilho.id;
        casados.add(figFilho.guid);
        conferirPar(figFilho, expFilho);
        casarFilhos(figFilho, expFilho);
        i++;
        j++;
      } else if (figFilho && (dp[i]?.[j] ?? 0) === (dp[i + 1]?.[j] ?? 0)) {
        unmatchedFig.push({
          guid: figFilho.guid,
          type: figFilho.type,
          name: figFilho.name,
          reason: `sem correspondente entre os filhos de ${exp.figName} no grafo/gabarito`,
        });
        casados.add(figFilho.guid);
        // Descendentes do não-casado também não casam.
        const pilha = [...(childrenOf.get(figFilho.guid) ?? [])];
        while (pilha.length) {
          const neto = pilha.pop() as FigNode;
          if (casados.has(neto.guid)) continue;
          casados.add(neto.guid);
          unmatchedFig.push({
            guid: neto.guid,
            type: neto.type,
            name: neto.name,
            reason: `descendente de nó não casado (${figFilho.name})`,
          });
          pilha.push(...(childrenOf.get(neto.guid) ?? []));
        }
        i++;
      } else if (expFilho) {
        unmatchedExpected.push({
          id: expFilho.id,
          name: expFilho.figName,
          reason: `nó do grafo/gabarito sem correspondente no .fig (filho de ${exp.figName})`,
        });
        j++;
      } else break;
    }
  };

  // Raízes: símbolos e frames de tela na página; variáveis na
  // página interna; documento/canvas/coleção são contêineres.
  const telasPorNome = new Map(roots.telas.map((t) => [t.figName, t]));
  const componentesPorNome = new Map(
    roots.componentes.map((c) => [c.figName, c]),
  );
  const telasUsadas = new Set<string>();
  const componentesUsados = new Set<string>();
  for (const node of nodes) {
    if (
      node.type === "DOCUMENT" ||
      node.type === "CANVAS" ||
      node.type === "VARIABLE_SET"
    ) {
      containers.push({ guid: node.guid, type: node.type, name: node.name });
      casados.add(node.guid);
      continue;
    }
    if (node.type === "VARIABLE") {
      const tokenId = roots.tokens.get(node.name);
      if (tokenId) map[node.guid] = tokenId;
      else
        unmatchedFig.push({
          guid: node.guid,
          type: node.type,
          name: node.name,
          reason: "variável do .fig sem token correspondente no grafo",
        });
      casados.add(node.guid);
      continue;
    }
    const pai = node.parentGuid ? byGuid.get(node.parentGuid) : undefined;
    if (pai?.type !== "CANVAS") continue; // filho: casa pela recursão
    if (node.type === "SYMBOL") {
      const exp = componentesPorNome.get(node.name);
      if (exp && !componentesUsados.has(exp.id)) {
        componentesUsados.add(exp.id);
        map[node.guid] = exp.id;
        casados.add(node.guid);
        conferirPar(node, exp);
        casarFilhos(node, exp);
      }
      continue;
    }
    if (node.type === "FRAME") {
      const exp = telasPorNome.get(node.name);
      if (exp && !telasUsadas.has(exp.id)) {
        telasUsadas.add(exp.id);
        map[node.guid] = exp.id;
        casados.add(node.guid);
        conferirPar(node, exp);
        casarFilhos(node, exp);
      }
    }
  }
  for (const node of nodes) {
    if (casados.has(node.guid)) continue;
    unmatchedFig.push({
      guid: node.guid,
      type: node.type,
      name: node.name,
      reason: "nó do .fig sem correspondente estrutural no grafo/gabarito",
    });
  }
  for (const tela of roots.telas)
    if (!telasUsadas.has(tela.id))
      unmatchedExpected.push({
        id: tela.id,
        name: tela.figName,
        reason: "tela do gabarito sem frame correspondente no .fig",
      });
  for (const comp of roots.componentes)
    if (!componentesUsados.has(comp.id))
      unmatchedExpected.push({
        id: comp.id,
        name: comp.figName,
        reason: "componente do grafo sem símbolo correspondente no .fig",
      });


  // --- geometria renderizada -------------------------------------
  // O olho do Bruno pegou o que o comparador não via: posição no
  // .fig nunca era conferida. Rect absoluto (transform acumulado
  // até o frame) × rect do gabarito, tolerância de 2px; sobrepo-
  // sição de textos, contenção no frame, ocupação e Auto Layout
  // (relayout no import) viram falha de erro.
  const figAbs = (node: FigNode): { x: number; y: number } => {
    let x = 0;
    let y = 0;
    let atual: FigNode | undefined = node;
    const vistos = new Set<string>();
    while (atual && !vistos.has(atual.guid)) {
      vistos.add(atual.guid);
      const pai: FigNode | undefined = atual.parentGuid
        ? byGuid.get(atual.parentGuid)
        : undefined;
      if (!pai || pai.type === "CANVAS") break;
      x += atual.x;
      y += atual.y;
      atual = pai;
    }
    return { x, y };
  };
  const frameOf = (node: FigNode): FigNode | null => {
    let atual: FigNode | undefined = node;
    const vistos = new Set<string>();
    while (atual && !vistos.has(atual.guid)) {
      vistos.add(atual.guid);
      const pai: FigNode | undefined = atual.parentGuid
        ? byGuid.get(atual.parentGuid)
        : undefined;
      if (!pai || pai.type === "CANVAS") return atual;
      atual = pai;
    }
    return null;
  };
  const expById = new Map<string, ExpectedNode>();
  const indexExp = (exp: ExpectedNode): void => {
    if (!expById.has(exp.id)) expById.set(exp.id, exp);
    for (const filho of exp.children) indexExp(filho);
  };
  for (const root of [...roots.telas, ...roots.componentes]) indexExp(root);
  const rootExpOf = (exp: ExpectedNode): ExpectedNode | null => {
    for (const root of roots.telas) {
      let achou = false;
      const andar = (n: ExpectedNode): void => {
        if (n === exp) achou = true;
        for (const f of n.children) andar(f);
      };
      andar(root);
      if (achou) return root;
    }
    return null;
  };
  const textRects: {
    fig: FigNode;
    exp: ExpectedNode;
    x: number;
    y: number;
    w: number;
    h: number;
    frame: string;
  }[] = [];
  for (const { fig, exp } of matchedPairs) {
    if (fig.stackMode && fig.stackMode !== "NONE")
      divergencia(
        exp,
        fig,
        "fig.autoLayout",
        "geometria absoluta capturada, sem Auto Layout",
        `stackMode ${fig.stackMode}`,
        `Auto Layout no .fig relayouta no import e descarta a geometria capturada em ${exp.figName}`,
      );
    const root = rootExpOf(exp);
    if (!root || exp === root) continue;
    if (exp.x === null || exp.y === null) continue;
    const abs = figAbs(fig);
    // Gabarito: rect absoluto da página. Raiz da tela nasce em 0,0.
    for (const [campo, figValor, expValor] of [
      ["x", abs.x, exp.x],
      ["y", abs.y, exp.y],
    ] as const) {
      if (Math.abs(figValor - expValor) > 2)
        divergencia(
          exp,
          fig,
          `fig.rect.${campo}`,
          `${Math.round(expValor)}px`,
          `${Math.round(figValor)}px`,
          `posição do .fig divergente em ${exp.figName}: ${campo} esperado ${Math.round(expValor)}px, obtido ${Math.round(figValor)}px`,
        );
    }
    const frame = frameOf(fig);
    if (
      frame &&
      fig.visible &&
      fig.width !== null &&
      fig.height !== null &&
      frame.width !== null &&
      frame.height !== null
    ) {
      const leakRight = abs.x + fig.width - frame.width;
      const leakBottom = abs.y + fig.height - frame.height;
      const expLeakRight =
        exp.x + (exp.width ?? 0) - (root.width ?? frame.width);
      const expLeakBottom =
        exp.y + (exp.height ?? 0) - (root.height ?? frame.height);
      if (leakRight - Math.max(0, expLeakRight) > 2 || -abs.x - Math.max(0, -(exp.x ?? 0)) > 2)
        divergencia(
          exp,
          fig,
          "fig.containment.x",
          `dentro do frame ${frame.name}`,
          `x ${Math.round(abs.x)}..${Math.round(abs.x + fig.width)} em frame de ${Math.round(frame.width)}px`,
          `nó vazando do frame no .fig: ${exp.figName}`,
        );
      if (leakBottom - Math.max(0, expLeakBottom) > 2 || -abs.y - Math.max(0, -(exp.y ?? 0)) > 2)
        divergencia(
          exp,
          fig,
          "fig.containment.y",
          `dentro do frame ${frame.name} (rodapé visível)`,
          `y ${Math.round(abs.y)}..${Math.round(abs.y + fig.height)} em frame de ${Math.round(frame.height)}px`,
          `nó cortado pelo frame no .fig: ${exp.figName}`,
        );
    }
    if (
      exp.overflow &&
      /hidden|clip|auto|scroll/.test(exp.overflow) &&
      !fig.clipsContent &&
      fig.type === "FRAME"
    )
      divergencia(
        exp,
        fig,
        "fig.clip",
        `clip do overflow (${exp.overflow})`,
        "frameMaskDisabled (sem clip)",
        `overflow do gabarito sem clip no .fig: ${exp.figName} vaza no Figma`,
      );
    if (fig.type === "TEXT" && fig.visible && fig.width && fig.height)
      textRects.push({
        fig,
        exp,
        x: abs.x,
        y: abs.y,
        w: fig.width,
        h: fig.height,
        frame: frame?.guid ?? "",
      });
  }
  for (let a = 0; a < textRects.length; a++)
    for (let b = a + 1; b < textRects.length; b++) {
      const A = textRects[a] as (typeof textRects)[number];
      const B = textRects[b] as (typeof textRects)[number];
      if (A.frame !== B.frame) continue;
      const overlapX = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      const overlapY = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (overlapX <= 2 || overlapY <= 2) continue;
      const area = overlapX * overlapY;
      const menor = Math.min(A.w * A.h, B.w * B.h);
      if (area <= menor * 0.04) continue;
      // Isenção só pelo delta: sobreposição que já existia no
      // gabarito, na mesma magnitude, não é erro novo.
      const expOverlapX =
        Math.min(
          (A.exp.x ?? 0) + (A.exp.width ?? 0),
          (B.exp.x ?? 0) + (B.exp.width ?? 0),
        ) - Math.max(A.exp.x ?? 0, B.exp.x ?? 0);
      const expOverlapY =
        Math.min(
          (A.exp.y ?? 0) + (A.exp.height ?? 0),
          (B.exp.y ?? 0) + (B.exp.height ?? 0),
        ) - Math.max(A.exp.y ?? 0, B.exp.y ?? 0);
      const expArea = Math.max(0, expOverlapX) * Math.max(0, expOverlapY);
      if (area <= expArea * 1.1 + 4) continue;
      divergencia(
        A.exp,
        A.fig,
        "fig.textOverlap",
        "textos sem sobreposição nova",
        `"${A.exp.figName}" sobre "${B.exp.figName}" (${Math.round(overlapX)}×${Math.round(overlapY)}px)`,
        `textos sobrepostos no .fig: ${A.exp.figName} × ${B.exp.figName}`,
      );
    }

  if (unmatchedFig.length || unmatchedExpected.length)
    findings.push({
      severity: "limitation",
      field: "fig.nodeMap",
      expected:
        "todo nó do .fig casado com o grafo/gabarito (fig-node-map.json)",
      obtained:
        `${Object.keys(map).length} casados, ${unmatchedFig.length} nó(s) do .fig sem par, ` +
        `${unmatchedExpected.length} nó(s) esperado(s) ausente(s)`,
      message:
        "casamento estrutural .fig × grafo incompleto: " +
        [
          ...unmatchedFig
            .slice(0, 5)
            .map((u) => `.fig ${u.type} "${u.name}" (${u.guid})`),
          ...unmatchedExpected
            .slice(0, 5)
            .map((u) => `esperado "${u.name}" (${u.id})`),
        ].join("; ") +
        (unmatchedFig.length + unmatchedExpected.length > 5 ? "; ..." : ""),
      nodeId: null,
      nodeName: null,
    });

  return {
    nodeMap: {
      version: 1,
      map,
      unmatchedFig,
      unmatchedExpected,
      containers,
      counts: {
        figNodes: nodes.length,
        matched: Object.keys(map).length,
        unmatchedFig: unmatchedFig.length,
        unmatchedExpected: unmatchedExpected.length,
      },
    },
    findings,
  };
}
