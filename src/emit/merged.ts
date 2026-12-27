// .fig unido multipágina: um arquivo só, uma página por
// lab/rota/stack (insight do Bruno, 2026-12-26 — o plano
// gratuito do Figma aceita 3 páginas por arquivo, então dois
// labs cabem num arquivo publicado em vez de dois rascunhos).
// A fusão mora em ./fig-bundle.ts (mergeFigPages);
// aqui fica a conferência do arquivo unido página a página:
// relê o .fig emitido e prova páginas, frames por página,
// coleções de variáveis sem conflito e contraste por mode.

import type { CaptureBundle } from "../core/model.js";
import {
  type FigGuid,
  type FigNodeChange,
  figGuid,
  isJsonObject,
} from "../vtypes/index.js";
import { inspectFigPaints, type PaintInspection } from "./emit.js";
import { mergeFigPages } from "./fig-bundle.js";
import { readFig } from "./fig-file.js";

const isObj = isJsonObject;

export interface MergedPage {
  name: string;
  bundle: unknown;
}

export interface MergedReport {
  pages: { name: string; frames: number; components: number }[];
  collections: { name: string; variables: number; modes: string[] }[];
  freePageLimit: number;
  warnings: string[];
  paints: PaintInspection;
  /** Divergências de erro da conferência (vazio = conferiu). */
  failures: string[];
}

const guidKey = (g: unknown): FigGuid =>
  figGuid(isObj(g) ? `${g.sessionID}:${g.localID}` : "");

/**
 * Confere o .fig unido página a página relendo o arquivo:
 * páginas esperadas presentes na ordem, frames/componentes
 * contados por página (pai CANVAS), coleções sem nome repetido,
 * GUID sem duplicata, pai de todo nó existente e contraste
 * texto×fundo por mode (inspectFigPaints).
 */
export async function verifyMergedFig(
  bytes: Uint8Array,
  expectedPages: string[],
  pageLimit = 3,
): Promise<MergedReport> {
  const { mensagem: message } = readFig(bytes, "Message");
  const nodes =
    isObj(message) && Array.isArray(message.nodeChanges)
      ? (message.nodeChanges as FigNodeChange[])
      : [];
  const failures: string[] = [];
  const warnings: string[] = [];
  if (expectedPages.length > pageLimit)
    warnings.push(
      `${expectedPages.length} páginas passa do limite de ${pageLimit} do plano gratuito do Figma`,
    );

  const byGuid = new Map<FigGuid, FigNodeChange>();
  for (const node of nodes) {
    const key = guidKey(node.guid);
    if (key && byGuid.has(key))
      failures.push(
        `GUID duplicado no file unido: ${key} (${String(node.name)})`,
      );
    if (key) byGuid.set(key, node);
  }
  for (const node of nodes) {
    const parentKey = isObj(node.parentIndex)
      ? guidKey(node.parentIndex.guid)
      : "";
    if (parentKey && !byGuid.has(parentKey))
      failures.push(
        `nó órfão no file unido: ${String(node.name)} (${String(node.type)}) aponta pai inexistente ${parentKey}`,
      );
  }

  const canvases = nodes.filter((n) => n.type === "CANVAS" && !n.internalOnly);
  const pageNames = canvases.map((n) => String(n.name));
  if (JSON.stringify(pageNames) !== JSON.stringify(expectedPages))
    failures.push(
      `páginas do file unido (${pageNames.join(", ")}) diferem das esperadas (${expectedPages.join(", ")})`,
    );
  const pageOf = (node: FigNodeChange): string | null => {
    let current: FigNodeChange | undefined = node;
    for (let i = 0; i < 60 && current; i++) {
      if (current.type === "CANVAS" && !current.internalOnly)
        return String(current.name);
      current = isObj(current.parentIndex)
        ? byGuid.get(guidKey(current.parentIndex.guid))
        : undefined;
    }
    return null;
  };
  const pages = expectedPages.map((name) => ({
    name,
    frames: nodes.filter((n) => n.type === "FRAME" && pageOf(n) === name)
      .length,
    components: nodes.filter((n) => n.type === "SYMBOL" && pageOf(n) === name)
      .length,
  }));
  for (const page of pages)
    if (!page.frames)
      failures.push(`página "${page.name}" sem nenhum frame no file unido`);

  const sets = nodes.filter((n) => n.type === "VARIABLE_SET");
  const collectionNames = sets.map((n) => String(n.name));
  if (new Set(collectionNames).size !== collectionNames.length)
    failures.push(
      `coleções de variáveis com name repetido no file unido: ${collectionNames.join(", ")}`,
    );
  const collections = sets.map((set) => ({
    name: String(set.name),
    variables: nodes.filter(
      (n) =>
        n.type === "VARIABLE" &&
        isObj(n.variableSetID) &&
        guidKey(n.variableSetID.guid) === guidKey(set.guid),
    ).length,
    modes: Array.isArray(set.variableSetModes)
      ? (set.variableSetModes as FigNodeChange[]).map((m) => String(m.name))
      : [],
  }));

  const paints = await inspectFigPaints(bytes);
  if (paints.error) failures.push(`inspeção de paints falhou: ${paints.error}`);
  for (const failure of paints.contrastFailures)
    failures.push(
      `text invisível no mode ${failure.mode}: "${failure.text}" (${failure.textColor} sobre ${failure.background})`,
    );

  return {
    pages,
    collections,
    freePageLimit: pageLimit,
    warnings,
    paints,
    failures,
  };
}

/** Emite o .fig unido e já confere página a página. */
export async function emitMergedFig(
  pages: MergedPage[],
  options: { fileName?: string; pageLimit?: number } = {},
): Promise<{ bytes: Uint8Array; report: MergedReport }> {
  const merged = mergeFigPages(
    pages.map((p) => ({ name: p.name, bundle: p.bundle as CaptureBundle })),
    options,
  );
  const report = await verifyMergedFig(
    merged.bytes,
    merged.pages,
    options.pageLimit ?? 3,
  );
  report.warnings = [
    ...merged.warnings,
    ...report.warnings.filter(
      (_a) => !merged.warnings.some((u) => u.includes("limite")),
    ),
  ];
  return { bytes: merged.bytes, report };
}
