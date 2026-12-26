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

/** Motores de build reconhecidos. `unknown` = descoberta não achou. */
export type BuilderId =
  | "nitro"
  | "vite"
  | "next"
  | "nuxt"
  | "astro"
  | "sveltekit"
  | "angular"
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
  "html",
  "unknown",
];

export function isBuilderId(valor: unknown): valor is BuilderId {
  return typeof valor === "string" && BUILDER_IDS.includes(valor as BuilderId);
}

/** Tamanho de tela capturado (breakpoint). */
export interface Breakpoint {
  name: string;
  width: number;
  height: number;
}

/** Mesmos tamanhos da base antiga (old/builder TAMANHOS_PADRAO). */
export const DEFAULT_BREAKPOINTS: readonly Breakpoint[] = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "widescreen", width: 1920, height: 1080 },
];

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
  /** Pasta de saída dos artefatos Figma, relativa à raiz do projeto. */
  output?: string;
  /** Builder padrão para sites que não declaram o seu. */
  builder?: BuilderId;
  routes?: string[];
  breakpoints?: Breakpoint[];
  themes?: string[];
  locales?: string[];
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
  /** Pasta absoluta de saída dos artefatos Figma deste site. */
  outputDir: string;
  buildCommand?: string;
  startCommand?: string;
  /** Override da pasta do artefato de produção, como escrito na config. */
  artifactDir?: string;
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

export type EntityKind = "tela" | "no" | "componente" | "token" | "asset";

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
  imagem?: {
    src: string;
    tipo: "png" | "jpeg" | "gif" | "svg";
    largura?: number;
    altura?: number;
    hash?: string;
  };
  payload?: Record<string, unknown>;
  /** Marcador de componente (mestre ou instância), pro comparador. */
  component?: { name: string; masterId?: string; isMaster: boolean };
}

export type EdgeKind = "contem" | "instancia-de" | "usa-token" | "usa-asset";

export interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
}

/** Theme como entidade do projeto: valores por modo, com origem nos tokens. */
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
  claro: Record<string, string>;
  escuro: Record<string, string>;
  padrao?: "claro" | "escuro";
  /** Tokens classificados com origem e uso, quando a fonte foi lida. */
  tokens?: ThemeTokenPreset[];
}

export interface BundleManifest {
  builder: BuilderId;
  site: string;
  /** Só vira "proved" com importação real no Figma registrada. */
  figmaReal: "not-proved" | "proved";
  generatedAt: string;
  routes: string[];
  capture: "navegador" | "fetch";
  counts: Record<EntityKind, number>;
  /** Limitações declaradas desta rodada — nunca silêncio. */
  limitations: string[];
}

/**
 * O bundle-grafo versionado: o que o motor entendeu do site,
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
 * (old/builder No): tag, classes, texto, computed styles e
 * retângulo real quando há navegador.
 */
export interface GabaritoNode {
  tag: string;
  id?: string;
  classes: string[];
  oculto?: boolean;
  texto?: string;
  estilos: Record<string, string>;
  retangulo?: { x: number; y: number; largura: number; altura: number };
  componente?: string;
  atributos?: Record<string, string>;
  imagem?: {
    src: string;
    tipo: "png" | "jpeg" | "gif" | "svg";
    largura?: number;
    altura?: number;
    dados: string;
  };
  biblioteca?: { nome: string; origem: "shadcn" | "radix" | "lucide" };
  filhos: GabaritoNode[];
}

export interface GabaritoScreen {
  route: string;
  breakpoint: Breakpoint;
  title: string;
  theme?: string;
  locale?: string;
  root: GabaritoNode;
}

/**
 * Gabarito: a verdade renderizada, artefato separado, capturado
 * do artefato de produção antes da emissão. O comparador confere
 * bundle/prova/.fig contra ele — bundle não é gabarito de si mesmo.
 */
export interface Gabarito {
  version: 1;
  kind: "briefingjs/gabarito";
  /** Proveniência legível: precisa dizer que veio do build de produção. */
  provenance: string;
  capturedAt: string;
  builder: BuilderId;
  site: string;
  /** URL do artefato de produção servido durante a captura. */
  baseUrl: string;
  capture: "navegador" | "fetch";
  browser?: "playwright" | "cdp";
  screens: GabaritoScreen[];
  /**
   * Mesmas telas no formato da captura antiga, com id estável do
   * grafo em cada nó — é o que o comparador casa nó a nó.
   */
  telas: {
    rota: string;
    titulo: string;
    tamanho: { nome: string; largura: number; altura: number };
    raiz: GabaritoNode;
  }[];
  componentes: { id: string; nome: string; modelo: GabaritoNode }[];
  theme: ThemeModel;
  limitations: string[];
}

export type DivergenceSeverity = "fail" | "limitation" | "warning";

/** Uma divergência acionável: nó, campo, esperado, obtido, onde corrigir. */
export interface Divergence {
  comparator: string;
  severity: DivergenceSeverity;
  nodeId: string | null;
  nodeName: string | null;
  route: string | null;
  breakpoint: string | null;
  field: string;
  expected: string;
  obtained: string;
  message: string;
  whereToFix: string;
}

export interface CompareGate {
  comparator: string;
  status: "pass" | "fail" | "limitation";
  findings: number;
  tolerance: string;
}

export interface CompareReport {
  ok: boolean;
  generatedAt: string;
  figmaReal: "not-proved";
  figmaRealNote: string;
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
 * .fig ficam no arquivo briefing.fig em outDir; quem compara lê
 * de lá pra passar ao compareAll.
 */
export interface EmitResult {
  outDir: string;
  /** Manifesto da emissão (engine preservado, segurança, theme...). */
  manifest: unknown;
  /** Arquivos emitidos, relativos a outDir. */
  files: string[];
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
// explicitamente (failOnError); ele é declarado no manifesto/relatório.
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
