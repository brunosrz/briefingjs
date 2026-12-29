// Contratos do briefingjs — o núcleo agnóstico.
//
// O briefingjs é uma extensão dos sistemas de build: o motor do
// projeto (Nitro, Vite, Next, HTML puro...) continua buildando o
// site como sempre, intacto, e o briefingjs roda junto, na mesma
// rodada, buildando também para Figma. Estes tipos são a fronteira
// entre detect/builders (metade A) e emit/compare (metade B):
// quem emite ou compara consome BundleGraph + Gabarito, nunca o
// formato interno de um builder específico.
//
// Convenções:
// - Schema versionado: `version: 1` em todo artefato. Mudança
//   incompatível sobe a versão e vem com migração ou recusa legível.
// - Identidade estável: todo nó tem id determinístico (ver graph.ts)
//   ligando fonte, DOM capturado, bundle, .fig e comparador.
// - Proveniência em tudo: de onde veio, qual builder, qual rota.
// - Figma real nunca é vendido como provado sem importação real:
//   `figmaReal: "not-proved"` é o padrão honesto.

import type { JsonObject, JsonValue } from "../vtypes/index.js";

/** Motores de build reconhecidos. `unknown` = descoberta não achou. */
export type BuilderId =
  | "nitro"
  | "vite"
  | "next"
  | "nuxt"
  | "astro"
  | "sveltekit"
  | "angular"
  | "remix"
  | "solid"
  | "qwik"
  | "vinext"
  | "webpack"
  | "html"
  | "unknown";

export const BUILDER_IDS: readonly BuilderId[] = [
  "nitro",
  "vite",
  "next",
  "nuxt",
  "astro",
  "sveltekit",
  "angular",
  "remix",
  "solid",
  "qwik",
  "vinext",
  "webpack",
  "html",
  "unknown",
];

export function isBuilderId(value: unknown): value is BuilderId {
  return typeof value === "string" && BUILDER_IDS.includes(value as BuilderId);
}

/** Tamanho de tela capturado (breakpoint). */
export interface Breakpoint {
  name: string;
  width: number;
  height: number;
}

/** Padrão de frames do Bruno: mobile 390×844, tablet 834×1112 e wide 1440×900 (Bruno, 2026-12-28). */
export const DEFAULT_BREAKPOINTS: readonly Breakpoint[] = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "wide", width: 1440, height: 900 },
];

/**
 * Declaração de procedência de asset (sites[].assets[] no
 * briefingjs.json): o dono do projeto declara origem/licença de
 * imagem, fonte ou background que a coleta não consegue provar
 * sozinha (ex.: fonte remota, foto de banco). Sem declaração e sem
 * evidência de coleta, o gate de licença bloqueia — origem nunca é
 * inventada a partir da URL. Casa por `src`/`path`/`name` exato ou
 * por padrão glob simples (`*`) em `match`.
 */
export interface AssetDeclaration {
  /** src/path/nome exato do asset, ou glob com `*` (ex.: "https://fonts.gstatic.com/*"). */
  match: string;
  /** imagem | fonte | background | icone... (rótulo livre). */
  kind?: string;
  origin?: string;
  license?: string;
  source?: string;
  /** false = licença proíbe redistribuir: bloqueia mesmo declared. */
  redistributable?: boolean;
}

/**
 * Par de renders externos opcionais pro diff de screenshot
 * (site × export), PNGs no disco relativos à raiz do projeto.
 * Sem isso, o pipeline roda o par de determinismo da captura
 * (rotulado como determinismo, não como fidelidade ao export).
 */
export interface ScreenshotRenderDeclaration {
  /** PNG expected (site/render de referência). */
  expected: string;
  /** PNG obtido (export/render comparado). */
  obtained: string;
  route?: string;
  breakpoint?: string;
  section?: string;
  label?: string;
}

/**
 * Um site dentro do projeto. Em monorepo, `sites[]` lista cada um
 * com sua raiz; em projeto único, um site só com `root: "."`.
 * Campos omitidos herdam do nível de cima do BriefingConfig e,
 * por fim, dos padrões de descoberta.
 */
export interface SiteConfig {
  /** Nome curto, usado na pasta de saída. Padrão: nome da pasta. */
  name?: string;
  /** Raiz do site, relativa à raiz do projeto (onde mora o briefingjs.json). */
  root: string;
  /** Override manual do builder. Omitido = descoberta automática. */
  builder?: BuilderId;
  /** Rotas a capturar. Omitido = descobrir do projeto. */
  routes?: string[];
  breakpoints?: Breakpoint[];
  /** Temas a capturar (ex.: ["light", "dark"]). Omitido = padrão do site. */
  themes?: string[];
  /** Idiomas a capturar (ex.: ["pt-BR", "en"]). Omitido = padrão do site. */
  locales?: string[];
  /** Override do comando de build (ex.: "bun run build"). */
  buildCommand?: string;
  /** Override do comando que sobe o artefato de produção. */
  startCommand?: string;
  /** Override da pasta do artefato de produção (relativa à raiz do site). */
  outputDir?: string;
  /** Declarações de procedência de assets (gate de licença). */
  assets?: AssetDeclaration[];
  /**
   * palette.jpg é opt-in fora do núcleo: rasterizar a paleta exige
   * navegador e não prova nada sobre o .fig. Padrão: false.
   */
  paletteJpg?: boolean;
  /** Renders externos opcionais (PNG) pro diff de screenshot. */
  screenshotRenders?: ScreenshotRenderDeclaration[];
}

/**
 * O `briefingjs.json` na raiz do projeto brifado. Na primeira
 * rodada a descoberta automática preenche e grava; depois lê daqui,
 * e o que o usuário editar na mão é respeitado (override manual).
 * Schema público: `briefingjs.schema.json` na raiz do pacote.
 */
export interface BriefingConfig {
  $schema?: string;
  version?: 1;
  sites: SiteConfig[];
  /** Pasta de saída dos artifacts Figma, relativa à raiz do projeto. */
  output?: string;
  /** Builder padrão para sites que não declaram o seu. */
  builder?: BuilderId;
  routes?: string[];
  breakpoints?: Breakpoint[];
  themes?: string[];
  locales?: string[];
  /** Declarações de assets herdadas pelos sites que não declaram as suas. */
  assets?: AssetDeclaration[];
  paletteJpg?: boolean;
  screenshotRenders?: ScreenshotRenderDeclaration[];
}

/** Site com tudo resolvido: caminhos absolutos e padrões aplicados. */
export interface ResolvedSite {
  name: string;
  /** Raiz do projeto (onde mora o briefingjs.json). */
  projectRoot: string;
  /** Raiz absoluta do site. */
  root: string;
  builder: BuilderId;
  routes: string[];
  breakpoints: Breakpoint[];
  themes: string[];
  locales: string[];
  /** Pasta absoluta de saída dos artifacts Figma deste site. */
  outputDir: string;
  buildCommand?: string;
  startCommand?: string;
  /** Override da pasta do artefato de produção, como escrito na config. */
  artifactDir?: string;
  /** Declarações de assets resolvidas (site > topo). */
  assets?: AssetDeclaration[];
  /** palette.jpg opt-in resolvido. Padrão: false. */
  paletteJpg?: boolean;
  screenshotRenders?: ScreenshotRenderDeclaration[];
}

/** De onde uma entidade veio. Sem proveniência, não entra no grafo. */
export interface Provenance {
  /** Fonte: "captura-navegador", "captura-fetch", "theme", "componentes"... */
  source: string;
  builder: BuilderId;
  route?: string;
  /** Arquivo de origem quando conhecido (relativo à raiz do site). */
  file?: string;
  detail?: string;
}

export type EntityKind = "screen" | "no" | "component" | "token" | "asset";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Entidade do grafo. Campos opcionais por kind:
 * - tela: route, breakpoint, title
 * - no: tag, text, classes, styles, rect, componentId
 * - componente: payload { ocorrencias, variantes, modelo }
 * - token: payload { claro?, escuro?, origin }
 * - asset: payload { src, tipo, largura?, altura?, hasData }
 */
export interface Entity {
  /** Id estável determinístico, prefixado pelo kind (ex.: "no:9f2c…"). */
  id: string;
  kind: EntityKind;
  name: string;
  provenance: Provenance;
  route?: string;
  breakpoint?: string;
  title?: string;
  tag?: string;
  text?: string;
  classes?: string[];
  styles?: Record<string, string>;
  rect?: Rect;
  /** Id da entidade componente da qual este nó é instância. */
  componentId?: string;
  /** Id do pai no grafo (tela ou nó), espelho da edge "contem". */
  parentId?: string;
  /** Imagem do nó, com hash dos bytes capturados quando há. */
  image?: {
    src: string;
    kind: "png" | "jpeg" | "gif" | "svg";
    width?: number;
    height?: number;
    hash?: string;
  };
  payload?: JsonObject;
  /** Marcador de componente (mestre ou instância), pro comparador. */
  component?: { name: string; masterId?: string; isMaster: boolean };
}

export type EdgeKind = "contem" | "instance-de" | "usa-token" | "usa-asset";

export interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
}

/** Theme como entidade do projeto: valores por mode, com origem nos tokens. */
export interface ThemeTokenPreset {
  name: string;
  valueLight: string | null;
  valueDark: string | null;
  origin: "project" | "library" | "untokenized";
  uses: number;
  originKnown: boolean;
  originEvidence: string;
}

export interface ThemeModel {
  light: Record<string, string>;
  dark: Record<string, string>;
  defaultMode?: "light" | "dark";
  /** Tokens classificados com origem e uso, quando a fonte foi lida. */
  tokens?: ThemeTokenPreset[];
  origins?: Record<string, string>;
  libraryVars?: string[];
}

export interface BundleManifest {
  builder: BuilderId;
  site: string;
  /** Só vira "proved" com importação real no Figma registrada. */
  figmaReal: "not-proved" | "proved";
  generatedAt: string;
  routes: string[];
  capture: "browser" | "fetch";
  counts: Record<EntityKind, number>;
  /** Limitações declareds desta rodada — nunca silêncio. */
  limitations: string[];
}

/**
 * O bundle-graph versionado: o que o motor entendeu do site,
 * com identidade estável e proveniência. É a entrada do emit e
 * uma das camadas do comparador — nunca gabarito de si mesmo.
 */
export interface BundleGraph {
  version: 1;
  kind: "briefingjs/bundle-graph";
  entities: Entity[];
  edges: Edge[];
  theme: ThemeModel;
  /** Contagens planas pro comparador (nodes/components/svgs/...). */
  counts: Record<string, number>;
  manifest: BundleManifest;
}

/** Alias de compatibilidade com os stubs da primeira rodada. */
export type Bundle = BundleGraph;

/**
 * Nó da captura renderizada, no formato da captura antiga
 * (CaptureNode): tag, classes, texto, computed styles e
 * retângulo real quando há navegador.
 */
export interface GabaritoNode {
  tag: string;
  id?: string;
  classes: string[];
  hidden?: boolean;
  text?: string;
  styles: Record<string, string>;
  rect?: { x: number; y: number; width: number; height: number };
  component?: string;
  attributes?: Record<string, string>;
  image?: {
    src: string;
    kind: "png" | "jpeg" | "gif" | "svg";
    width?: number;
    height?: number;
    data: string;
  };
  library?: { name: string; origin: "shadcn" | "radix" | "lucide" };
  children: GabaritoNode[];
}

export interface GabaritoScreen {
  route: string;
  breakpoint: Breakpoint;
  title: string;
  theme?: string;
  locale?: string;
  /** Estado da interface capturado (menu aberto, modal...). */
  state?: string;
  /** Campos aditivos da captura (limitações/estabilidade/assinatura). */
  limitations?: JsonValue;
  limitationsTotal?: number;
  limitationsTruncated?: number;
  stability?: { estavel: boolean; esperouMs: number };
  signature?: JsonValue;
  events?: JsonValue;
  root: GabaritoNode;
}

/**
 * Gabarito: a verdade renderizada, artefato separado, capturado
 * do artefato de produção antes da emissão. O comparador confere
 * bundle/prova/.fig contra ele — bundle não é gabarito de si mesmo.
 */
export interface Reference {
  version: 1;
  kind: "briefingjs/reference";
  /** Proveniência legível: precisa dizer que veio do build de produção. */
  provenance: string;
  capturedAt: string;
  builder: BuilderId;
  site: string;
  /** URL do artefato de produção servido durante a captura. */
  baseUrl: string;
  capture: "browser" | "fetch";
  browser?: "playwright" | "cdp";
  screens: GabaritoScreen[];
  /**
   * Mesmas telas no formato da captura antiga, com id estável do
   * grafo em cada nó — é o que o comparador casa nó a nó.
   */
  captureScreens: {
    route: string;
    title: string;
    size: { name: string; width: number; height: number };
    /** Variante capturada (tema/idioma/estado declareds). */
    themeName?: string;
    language?: string;
    state?: string;
    /** Campos aditivos da captura (limitações/estabilidade/assinatura). */
    limitations?: JsonValue;
    limitationsTotal?: number;
    limitationsTruncated?: number;
    stability?: { estavel: boolean; esperouMs: number };
    signature?: JsonValue;
    events?: JsonValue;
    root: GabaritoNode;
  }[];
  components: { id: string; name: string; model: GabaritoNode }[];
  theme: ThemeModel;
  limitations: string[];
}

export type DivergenceSeverity = "fail" | "limitation" | "warning";

/** Uma divergência acionável: nó, campo, expected, obtido, onde corrigir. */
export interface Divergence {
  comparator: string;
  severity: DivergenceSeverity;
  nodeId: string | null;
  nodeName: string | null;
  route: string | null;
  breakpoint: string | null;
  /** Seção da página quando conhecida (screenshot/equivalência). */
  section?: string | null;
  /** Tema/idioma/estado capturado quando conhecido. */
  state?: string | null;
  field: string;
  expected: string;
  obtained: string;
  /** Diferença quantificada (ex.: "+40px", "0,42% dos pixels"). */
  difference?: string | null;
  message: string;
  whereToFix: string;
}

export interface CompareGate {
  comparator: string;
  status: "pass" | "fail" | "limitation";
  findings: number;
  /** Tolerância declared do gate — nunca número mágico escondido. */
  tolerance: string;
  /** Por que essa tolerância, e o que ela não prova. */
  justification?: string;
}

/**
 * Evidência histórica de importação no Figma real: o lab html foi
 * importado e conferido em 2026-12-26 (quinta rodada, checklist da
 * issue #4). Isso prova que o formato emitido importa — não prova
 * que ESTA emissão foi reimportada. Manifesto/compare registram os
 * dois fatos separados; histórico não vira carimbo da rodada.
 */
export const FIGMA_REAL_EVIDENCE = {
  provedAt: "2026-12-26",
  scope: "lab html (labs/html), quinta rodada de importação",
  url: "https://www.figma.com/design/STRtMQtaskvWPmCr0Ul3Km/briefingjs-lab-html",
  note: "Figma real provado em 2026-12-26 no lab html; esta emissão não foi reimportada nesta rodada",
} as const;

export interface CompareReport {
  ok: boolean;
  generatedAt: string;
  figmaReal: "not-proved";
  figmaRealNote: string;
  /** Evidência histórica (lab html, 2026-12-26) ≠ reimportação desta emissão. */
  figmaRealEvidence?: typeof FIGMA_REAL_EVIDENCE;
  thisEmissionReimported?: false;
  gates: CompareGate[];
  findings: Divergence[];
  summary: {
    nodesExpected: number;
    nodesObtained: number;
    failures: number;
    limitations: number;
  };
}

/**
 * Resultado de emitAll (src/emit/emit.ts, metade B). Os bytes do
 * .fig ficam no arquivo briefingjs.fig em outDir; quem compara lê
 * de lá pra passar ao compareAll.
 */
export interface EmitResult {
  outDir: string;
  /** Manifesto da emissão (engine preservado, segurança, theme...). */
  manifest: unknown;
  /** Arquivos emitidos, relativos a outDir. */
  files: string[];
  /** Comparador rodado dentro da emissão (com reference). */
  report?: CompareReport | null;
  figNodeMap?: unknown;
  limitations?: string[];
  warnings?: string[];
}

/** Servidor do artefato de produção já respondendo. */
export interface ProductionServer {
  url: string;
  builder: BuilderId;
  /** O que está sendo servido (pasta ou entry), pra relatório. */
  artifact: string;
  /** Comando de build executado, quando houve build. */
  buildCommand?: string;
  limitations: string[];
  close: () => Promise<void>;
}

export interface BuildProductionOptions {
  /** Pula o build e serve o artefato que já existe. */
  skipBuild?: boolean;
  port?: number;
  /** Tempo máximo esperando o artefato responder. Padrão: 60s. */
  timeoutMs?: number;
  /** Recebe as linhas de saída do build/servidor. Padrão: herda stdio. */
  onOutput?: (linha: string) => void;
}

// ---------------------------------------------------------------------------
// Taxonomia de erro: código estável + mensagem legível + dica acionável.
// Erro do briefingjs nunca derruba o build normal do site sem ser pedido
// explicitamente (failOnError); ele é declared no manifesto/relatório.
// ---------------------------------------------------------------------------

export type BriefingErrorCode =
  | "USAGE"
  | "CONFIG_INVALID"
  | "BUILDER_UNKNOWN"
  | "BUILDER_UNSUPPORTED"
  | "BUILD_FAILED"
  | "SERVE_FAILED"
  | "SERVE_TIMEOUT"
  | "BROWSER_MISSING"
  | "CAPTURE_FAILED"
  | "ARTIFACT_MISSING"
  | "EMIT_FAILED"
  | "COMPARE_FAILED"
  | "IO_ERROR";

export class BriefingError extends Error {
  readonly code: BriefingErrorCode;
  readonly hint?: string;

  constructor(
    code: BriefingErrorCode,
    message: string,
    options?: { hint?: string; cause?: unknown },
  ) {
    super(
      message,
      options?.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = "BriefingError";
    this.code = code;
    if (options?.hint !== undefined) this.hint = options.hint;
  }

  /** Linha legível pra CLI/relatório: "[CODIGO] mensagem — dica". */
  describe(): string {
    return `[${this.code}] ${this.message}${this.hint ? ` — ${this.hint}` : ""}`;
  }
}

export function isBriefingError(erro: unknown): erro is BriefingError {
  return erro instanceof BriefingError;
}

/** Normaliza qualquer erro lançado numa linha legível com código. */
export function describeError(erro: unknown): string {
  if (isBriefingError(erro)) return erro.describe();
  return erro instanceof Error ? erro.message : String(erro);
}

// ---------------------------------------------------------------------------
// Equivalência entre stacks e screenshot: contratos das entradas que o
// comparador (src/compare/compare.ts) consome. O mesmo site em stacks
// diferentes (labs html × tanstack) tem que gerar bundle equivalente —
// divergência é bug do briefingjs, não "jeito de cada framework".
// Screenshot é referência visual por seção/breakpoint, nunca gabarito
// sozinho: região divergente precisa apontar o nó responsável.
// ---------------------------------------------------------------------------

/** Render reproduzível de uma tela/seção, pixels RGBA crus. */
export interface ScreenshotRender {
  route: string;
  breakpoint: string;
  section?: string;
  theme?: string;
  locale?: string;
  state?: string;
  width: number;
  height: number;
  /** RGBA, width*height*4 bytes, na ordem das linhas. */
  pixels?: Uint8Array;
  /** PNG cru do render (decoder próprio decodifica no diff). */
  png?: Uint8Array;
  /** Origem do par: determinismo da captura ou render externo. */
  origin?: "determinism" | "external" | "site-export";
  /** Nós conhecidos neste render, pra ligar região divergente a nó. */
  nodes?: { id: string; name: string; rect: Rect }[];
}

export interface ScreenshotPair {
  label?: string;
  expected: ScreenshotRender;
  obtained: ScreenshotRender;
}

export interface ScreenshotRegion {
  rect: Rect;
  diffPixels: number;
  nodeIds: string[];
  nodeNames: string[];
}

// ---------------------------------------------------------------------------
// Matriz de compatibilidade gerada de fixture, com evidência (issue #4
// §8): compatibilidade declared precisa de evidência atual, não de
// memória. Célula sem prova recente desce de nível sozinha — "proved"
// sem evidência dentro da janela vira "declared", e sem evidência
// nenhuma vira "unproved". Quem gera a matriz é esta função, a partir
// de fixtures declareds; docs/COMPATIBILIDADE.md é o retrato gerado,
// não uma lista editada na mão fingindo suporte.
// ---------------------------------------------------------------------------

export type CompatibilityLevel = "proved" | "declared" | "unproved";

export interface CompatibilityEvidence {
  /** Tipo da prova: "lab-build", "fixture", "teste", "manual"... */
  kind: string;
  /** Onde a prova mora: arquivo, teste, PR, artefato salvo. */
  ref: string;
  /** Data ISO (yyyy-mm-dd) em que a prova rodou. Sem data, não sustenta "proved". */
  date?: string;
  commit?: string;
}

export interface CompatibilityFixture {
  builder: BuilderId | string;
  /** Stack/framework exercitado (ex.: "Vite+TanStack+Nitro"). */
  stack: string;
  /** Nível reivindicado pela fixture; a matriz pode rebaixar. */
  claimed: CompatibilityLevel;
  evidence: CompatibilityEvidence[];
  limitations?: string[];
}

export interface CompatibilityRow {
  builder: string;
  stack: string;
  claimed: CompatibilityLevel;
  /** Nível depois da regra de evidência — é este que vale. */
  level: CompatibilityLevel;
  /** Por que desceu de nível, quando desceu. */
  downgradeReason: string | null;
  evidence: CompatibilityEvidence[];
  limitations: string[];
}

export interface CompatibilityMatrix {
  generatedAt: string;
  /** Janela de validade da evidência, em dias, declared. */
  maxEvidenceAgeDays: number;
  rows: CompatibilityRow[];
}

const LEVEL_RANK: Record<CompatibilityLevel, number> = {
  unproved: 0,
  declared: 1,
  proved: 2,
};

export function generateCompatibilityMatrix(
  fixtures: CompatibilityFixture[],
  opts: { now?: Date; maxEvidenceAgeDays?: number } = {},
): CompatibilityMatrix {
  const now = opts.now ?? new Date();
  const maxAge = opts.maxEvidenceAgeDays ?? 90;
  const rows = fixtures.map((fixture): CompatibilityRow => {
    const evidence = fixture.evidence.filter(
      (e) => typeof e.ref === "string" && e.ref.trim() !== "",
    );
    let level = fixture.claimed;
    let downgradeReason: string | null = null;
    const dated = evidence
      .map((e) => (e.date ? Date.parse(e.date) : Number.NaN))
      .filter((t) => Number.isFinite(t));
    const freshest = dated.length ? Math.max(...dated) : null;
    const ageDays =
      freshest === null
        ? null
        : Math.floor((now.getTime() - freshest) / 86_400_000);
    if (level === "proved" && evidence.length === 0) {
      level = "unproved";
      downgradeReason =
        "reivindicado provado sem nenhuma evidência: compatibilidade sem prova é memória";
    } else if (level === "proved" && ageDays === null) {
      level = "declared";
      downgradeReason =
        "evidência sem data não sustenta 'proved': datar a prova ou rebaixar a reivindicação";
    } else if (level === "proved" && ageDays !== null && ageDays > maxAge) {
      level = "declared";
      downgradeReason = `evidência mais recente tem ${ageDays} dias (janela declared: ${maxAge}): rodar a fixture de novo`;
    } else if (level === "declared" && evidence.length === 0) {
      level = "unproved";
      downgradeReason = "declared sem evidência nenhuma";
    }
    if (LEVEL_RANK[level] > LEVEL_RANK[fixture.claimed])
      level = fixture.claimed;
    return {
      builder: String(fixture.builder),
      stack: fixture.stack,
      claimed: fixture.claimed,
      level,
      downgradeReason,
      evidence,
      limitations: fixture.limitations ?? [],
    };
  });
  rows.sort(
    (a, b) =>
      LEVEL_RANK[b.level] - LEVEL_RANK[a.level] ||
      a.builder.localeCompare(b.builder) ||
      a.stack.localeCompare(b.stack),
  );
  return { generatedAt: now.toISOString(), maxEvidenceAgeDays: maxAge, rows };
}

export function renderCompatibilityMarkdown(
  matrix: CompatibilityMatrix,
): string {
  const label: Record<CompatibilityLevel, string> = {
    proved: "provado",
    declared: "declared (sem prova recente)",
    unproved: "não provado",
  };
  const lines = [
    `Matriz gerada em ${matrix.generatedAt.slice(0, 10)} por \`generateCompatibilityMatrix\` (janela de evidência: ${matrix.maxEvidenceAgeDays} dias; célula sem prova recente desce de nível sozinha).`,
    "",
    "| Motor | Stack | Nível | Evidência | Limitações |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const row of matrix.rows) {
    const evidence = row.evidence.length
      ? row.evidence
          .map(
            (e) =>
              `${e.kind}: ${e.ref}${e.date ? ` (${e.date})` : " (sem data)"}`,
          )
          .join("; ")
      : "(nenhuma)";
    const limitations = [
      ...(row.downgradeReason
        ? [`rebaixado de ${row.claimed}: ${row.downgradeReason}`]
        : []),
      ...row.limitations,
    ].join("; ");
    lines.push(
      `| ${row.builder} | ${row.stack} | ${label[row.level]} | ${evidence} | ${limitations || "-"} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}
