// .fig unido multipágina: um arquivo só, uma página por
// lab/rota/stack (insight do Bruno, 2026-12-26 — o plano
// gratuito do Figma aceita 3 páginas por arquivo, então dois
// labs cabem num arquivo publicado em vez de dois rascunhos).
// A fusão mora em old/builder/src/fig-bundle.ts (gerarFigUnido);
// aqui fica a conferência do arquivo unido página a página:
// relê o .fig emitido e prova páginas, frames por página,
// coleções de variáveis sem conflito e contraste por modo.

import { dirname, join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspectFigPaints, type PaintInspection } from "./emit.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export interface PaginaUnida {
  nome: string;
  bundle: unknown;
}

export interface RelatorioUnido {
  paginas: { nome: string; frames: number; componentes: number }[];
  colecoes: { nome: string; variaveis: number; modos: string[] }[];
  limitePaginasGratuito: number;
  avisos: string[];
  paints: PaintInspection;
  /** Divergências de erro da conferência (vazio = conferiu). */
  falhas: string[];
}

interface OldUnido {
  gerarFigUnido: (
    paginas: { nome: string; bundle: never }[],
    opcoes?: { nomeArquivo?: string; limitePaginas?: number },
  ) => {
    bytes: Uint8Array;
    paginas: string[];
    colecoes: string[];
    avisos: string[];
  };
  lerFig: (dados: Uint8Array, tipoRaiz?: string) => { mensagem: unknown };
}

let cache: OldUnido | null = null;
async function loadOld(): Promise<OldUnido> {
  if (cache) return cache;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../old/builder/src"),
    resolve(here, "../old/builder/src"),
    resolve(process.cwd(), "old/builder/src"),
    resolve(process.cwd(), "dist/old/builder/src"),
  ];
  const found = candidates
    .map((c) => ({
      dir: c,
      ext: existsSync(join(c, "fig-bundle.js"))
        ? "js"
        : existsSync(join(c, "fig-bundle.ts"))
          ? "ts"
          : null,
    }))
    .find((c) => c.ext);
  if (!found?.ext)
    throw new Error("base antiga não encontrada (old/builder/src)");
  const imp = async (name: string) =>
    (await import(
      pathToFileURL(join(found.dir, `${name}.${found.ext}`)).href
    )) as Record<string, unknown>;
  const [figBundle, fig] = await Promise.all([imp("fig-bundle"), imp("fig")]);
  cache = {
    gerarFigUnido: figBundle.gerarFigUnido as OldUnido["gerarFigUnido"],
    lerFig: fig.lerFig as OldUnido["lerFig"],
  };
  return cache;
}

const chaveGuid = (g: unknown): string =>
  isObj(g) ? `${g.sessionID}:${g.localID}` : "";

/**
 * Confere o .fig unido página a página relendo o arquivo:
 * páginas esperadas presentes na ordem, frames/componentes
 * contados por página (pai CANVAS), coleções sem nome repetido,
 * GUID sem duplicata, pai de todo nó existente e contraste
 * texto×fundo por modo (inspectFigPaints).
 */
export async function conferirFigUnido(
  bytes: Uint8Array,
  paginasEsperadas: string[],
  limitePaginas = 3,
): Promise<RelatorioUnido> {
  const { lerFig } = await loadOld();
  const { mensagem } = lerFig(bytes, "Message");
  const nodes =
    isObj(mensagem) && Array.isArray(mensagem.nodeChanges)
      ? (mensagem.nodeChanges as Obj[])
      : [];
  const falhas: string[] = [];
  const avisos: string[] = [];
  if (paginasEsperadas.length > limitePaginas)
    avisos.push(
      `${paginasEsperadas.length} páginas passa do limite de ${limitePaginas} do plano gratuito do Figma`,
    );

  const porGuid = new Map<string, Obj>();
  for (const node of nodes) {
    const chave = chaveGuid(node.guid);
    if (chave && porGuid.has(chave))
      falhas.push(
        `GUID duplicado no arquivo unido: ${chave} (${String(node.name)})`,
      );
    if (chave) porGuid.set(chave, node);
  }
  for (const node of nodes) {
    const pai = isObj(node.parentIndex) ? chaveGuid(node.parentIndex.guid) : "";
    if (pai && !porGuid.has(pai))
      falhas.push(
        `nó órfão no arquivo unido: ${String(node.name)} (${String(node.type)}) aponta pai inexistente ${pai}`,
      );
  }

  const canvases = nodes.filter((n) => n.type === "CANVAS" && !n.internalOnly);
  const nomesPaginas = canvases.map((n) => String(n.name));
  if (JSON.stringify(nomesPaginas) !== JSON.stringify(paginasEsperadas))
    falhas.push(
      `páginas do arquivo unido (${nomesPaginas.join(", ")}) diferem das esperadas (${paginasEsperadas.join(", ")})`,
    );
  const paginaDe = (node: Obj): string | null => {
    let atual: Obj | undefined = node;
    for (let i = 0; i < 60 && atual; i++) {
      if (atual.type === "CANVAS" && !atual.internalOnly)
        return String(atual.name);
      atual = isObj(atual.parentIndex)
        ? porGuid.get(chaveGuid(atual.parentIndex.guid))
        : undefined;
    }
    return null;
  };
  const paginas = paginasEsperadas.map((nome) => ({
    nome,
    frames: nodes.filter((n) => n.type === "FRAME" && paginaDe(n) === nome)
      .length,
    componentes: nodes.filter(
      (n) => n.type === "SYMBOL" && paginaDe(n) === nome,
    ).length,
  }));
  for (const pagina of paginas)
    if (!pagina.frames)
      falhas.push(`página "${pagina.nome}" sem nenhum frame no arquivo unido`);

  const sets = nodes.filter((n) => n.type === "VARIABLE_SET");
  const nomesColecoes = sets.map((n) => String(n.name));
  if (new Set(nomesColecoes).size !== nomesColecoes.length)
    falhas.push(
      `coleções de variáveis com nome repetido no arquivo unido: ${nomesColecoes.join(", ")}`,
    );
  const colecoes = sets.map((set) => ({
    nome: String(set.name),
    variaveis: nodes.filter(
      (n) =>
        n.type === "VARIABLE" &&
        isObj(n.variableSetID) &&
        chaveGuid(n.variableSetID.guid) === chaveGuid(set.guid),
    ).length,
    modos: Array.isArray(set.variableSetModes)
      ? (set.variableSetModes as Obj[]).map((m) => String(m.name))
      : [],
  }));

  const paints = await inspectFigPaints(bytes);
  if (paints.error) falhas.push(`inspeção de paints falhou: ${paints.error}`);
  for (const falha of paints.contrastFailures)
    falhas.push(
      `texto invisível no modo ${falha.mode}: "${falha.text}" (${falha.textColor} sobre ${falha.background})`,
    );

  return {
    paginas,
    colecoes,
    limitePaginasGratuito: limitePaginas,
    avisos,
    paints,
    falhas,
  };
}

/** Emite o .fig unido e já confere página a página. */
export async function emitirFigUnido(
  paginas: PaginaUnida[],
  opcoes: { nomeArquivo?: string; limitePaginas?: number } = {},
): Promise<{ bytes: Uint8Array; relatorio: RelatorioUnido }> {
  const { gerarFigUnido } = await loadOld();
  const unido = gerarFigUnido(
    paginas.map((p) => ({ nome: p.nome, bundle: p.bundle as never })),
    opcoes,
  );
  const relatorio = await conferirFigUnido(
    unido.bytes,
    unido.paginas,
    opcoes.limitePaginas ?? 3,
  );
  relatorio.avisos = [
    ...unido.avisos,
    ...relatorio.avisos.filter(
      (a) => !unido.avisos.some((u) => u.includes("limite")),
    ),
  ];
  return { bytes: unido.bytes, relatorio };
}
