// Pipeline em duas etapas (correção de arquitetura do Bruno,
// 2026-12-26): o principal é o build, Chromium é secundário.
//
// Etapa 1 — parser/build, sem Chromium: HTML/CSS/JS vanilla com
// parser próprio (parseHtml + parseCss com @media avaliado por
// breakpoint) e TanStack+Nitro pelo motor do Nitro (artefato de
// produção já buildado e servido; rotas/render vêm dele). Antes do
// Chromium tudo já está deduzido do código: conteúdo, imagens,
// fonte, paleta, regras de CSS/Tailwind, flex/coluna/proporções e
// media queries por dispositivo — o componente declara no CSS
// como reage a cada tamanho de tela.
//
// Etapa 2 — Chromium como gabarito + preview + polimento: abre o
// site buildado no Chromium (janela mobile 390×844, tablet 834×1112, wide
// 1440×900), compara com a primeira versão, detecta divergência
// e a geometria final é corrigida pelo gabarito. Build em duas
// etapas, automatizado — Chromium nunca é a fonte primária.

import { captureViaFetch, cssFromSource } from "../capture/capture.js";
import type { Breakpoint, ResolvedSite } from "../core/contracts.js";

export interface StageOneScreen {
  route: string;
  breakpoint: string;
  width: number;
  height: number;
  nodeCount: number;
  title: string;
}

export interface StageOneResult {
  screens: StageOneScreen[];
  themeTokens: { light: number; dark: number };
  limitations: string[];
}

export function countTreeNodes(node: { children?: unknown[] }): number {
  return (
    1 +
    (node.children ?? []).reduce<number>(
      (sum, child) => sum + countTreeNodes(child as { children?: unknown[] }),
      0,
    )
  );
}

/**
 * Etapa 1: primeira versão completa sem Chromium. Para cada rota
 * e breakpoint, o parser próprio avalia o CSS (media queries do
 * dispositivo incluídas) sobre o HTML do artefato buildado pelo
 * motor. Falha aqui é limitação nomeada, nunca silêncio: a etapa
 * 2 ainda roda e o relatório diz o que a etapa 1 não deduziu.
 */
export async function runStageOneParserBuild(
  site: ResolvedSite,
  baseUrl: string,
  routes: string[],
  breakpoints: Breakpoint[],
): Promise<StageOneResult> {
  const screens: StageOneScreen[] = [];
  const limitations: string[] = [];
  let themeTokens = { light: 0, dark: 0 };
  let cssSource = "";
  try {
    cssSource = cssFromSource(site.root);
  } catch {
    limitations.push(
      "etapa 1: CSS do fonte não lido; parser segue com o CSS da página",
    );
  }
  for (const route of routes.length ? routes : ["/"]) {
    try {
      const captures = await captureViaFetch(
        baseUrl,
        route,
        cssSource,
        breakpoints.map((bp) => ({ width: bp.width, height: bp.height })),
      );
      captures.forEach((capture, index) => {
        const bp = breakpoints[index];
        if (!bp) return;
        screens.push({
          route,
          breakpoint: bp.name,
          width: bp.width,
          height: bp.height,
          nodeCount: countTreeNodes(capture.root),
          title: capture.title,
        });
        themeTokens = {
          light: Math.max(
            themeTokens.light,
            Object.keys(capture.theme.light ?? {}).length,
          ),
          dark: Math.max(
            themeTokens.dark,
            Object.keys(capture.theme.dark ?? {}).length,
          ),
        };
      });
    } catch (error) {
      limitations.push(
        `etapa 1 (parser): route ${route} não deduziu sem Chromium (${error instanceof Error ? error.message : String(error)}); etapa 2 corrige pelo reference`,
      );
    }
  }
  return { screens, themeTokens, limitations };
}

export interface PolishReport {
  stageOneScreens: number;
  gabaritoScreens: number;
  corrections: string[];
}

/**
 * Etapa 2 (polimento): compara a primeira versão do parser com o
 * gabarito do Chromium e nomeia as correções aplicadas na
 * geometria final (que nasce do gabarito, por breakpoint real).
 */
export function polishAgainstGabarito(
  stageOne: StageOneResult,
  gabaritoScreens: { breakpoint: string; nodeCount: number }[],
): PolishReport {
  const corrections: string[] = [];
  for (const screen of stageOne.screens) {
    const match = gabaritoScreens.find(
      (g) => g.breakpoint === screen.breakpoint,
    );
    if (!match) {
      corrections.push(
        `${screen.breakpoint}: etapa 1 deduziu ${screen.nodeCount} nós sem screen correspondente no reference`,
      );
    } else if (Math.abs(match.nodeCount - screen.nodeCount) > 0) {
      corrections.push(
        `${screen.breakpoint}: parser ${screen.nodeCount} nós × reference Chromium ${match.nodeCount} nós — geometria final corrigida pelo reference`,
      );
    }
  }
  return {
    stageOneScreens: stageOne.screens.length,
    gabaritoScreens: gabaritoScreens.length,
    corrections,
  };
}
