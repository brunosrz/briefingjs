// Contrato de dados do briefingjs.
//
// A captura produz um CaptureBundle serializável; a emissão só conhece
// este contrato, nunca a origem (navegador, fetch ou builder). Os nomes
// de campo são estáveis porque são o JSON do bundle; a organização
// interna é livre: primitivos compartilhados na base, estruturas
// compostas por cima deles.

// ---------------------------------------------------------------------
// Vocabulário fechado
// ---------------------------------------------------------------------

export type ThemeMode = "light" | "dark";
export type ImageKind = "png" | "jpeg" | "gif" | "svg";
export type LibraryOrigin = "shadcn" | "radix" | "lucide";
export type FrameworkKind = "vite" | "next" | "astro" | "html";
export type PackageManager = "bun" | "pnpm" | "yarn" | "npm";
export type CaptureMode = "browser" | "fetch";
export type BrowserKind = "playwright" | "cdp";

/** Versão atual do formato serializado do bundle. */
export const BUNDLE_VERSION = 1 as const;

/** Modos de tema aceitos, na ordem em que a emissão os percorre. */
export const THEME_MODES: readonly ThemeMode[] = Object.freeze([
  "light",
  "dark",
]);

/** Verifica se um valor desconhecido é um modo de tema válido. */
export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark";
}

// ---------------------------------------------------------------------
// Primitivos geométricos e de referência
// ---------------------------------------------------------------------

/** Mapa de declarações CSS já resolvidas: propriedade → valor. */
export type StyleMap = Record<string, string>;

/** Dimensões em pixels CSS. */
export interface Size {
  width: number;
  height: number;
}

/** Posição em pixels CSS, relativa à origem da tela capturada. */
export interface Point {
  x: number;
  y: number;
}

/** Caixa de um elemento na tela: posição mais dimensões. */
export interface Rect extends Point, Size {}

/** Um tamanho de frame com nome próprio (mobile, tablet, wide…). */
export interface NamedSize extends Size {
  name: string;
}

/**
 * Imagem embutida no bundle. As dimensões são as intrínsecas, quando a
 * captura conseguiu medi-las; `data` carrega o conteúdo codificado.
 */
export interface ImageRef {
  src: string;
  kind: ImageKind;
  width?: number;
  height?: number;
  data: string;
}

/** Referência a um componente de biblioteca externa reconhecido. */
export interface LibraryRef {
  name: string;
  origin: LibraryOrigin;
}

/** Variantes (cva e afins) declaradas por um componente. */
export interface VariantSet {
  variants?: string[];
}

// ---------------------------------------------------------------------
// Árvore capturada
// ---------------------------------------------------------------------

/** Identidade de um elemento: o que ele é no documento de origem. */
export interface NodeIdentity {
  tag: string;
  id?: string;
  classes: string[];
  attributes?: Record<string, string>;
}

/** Apresentação de um elemento: estilos resolvidos e onde ele caiu. */
export interface NodePresentation {
  styles: StyleMap;
  // Props de cor com o mesmo valor literal nos dois temas: cor
  // constante do elemento, não token de tema.
  constantColors?: string[];
  rect?: Rect;
}

/** Conteúdo e vínculos de um elemento dentro da captura. */
export interface NodeContent {
  // display:none / hidden na captura: o nó existe (estado fechado),
  // mas não está visível na tela.
  hidden?: boolean;
  text?: string;
  /** Nome do componente do projeto ao qual o nó pertence, se houver. */
  component?: string;
  image?: ImageRef;
  library?: LibraryRef;
}

/**
 * Nó da árvore capturada de uma tela ou do modelo de um componente.
 * A recursão fica só nos filhos; todo o resto vem dos primitivos.
 */
export interface CaptureNode
  extends NodeIdentity,
    NodePresentation,
    NodeContent {
  children: CaptureNode[];
}

/** Cria um nó vazio, sem classes, estilos nem filhos. */
export function emptyNode(tag = "div"): CaptureNode {
  return { tag, classes: [], styles: {}, children: [] };
}

/** Um nó conta como visível quando não foi marcado como oculto. */
export function isVisibleNode(node: CaptureNode): boolean {
  return node.hidden !== true;
}

// ---------------------------------------------------------------------
// Componentes, telas e tema
// ---------------------------------------------------------------------

export type ComponentKind =
  | "tab-bar"
  | "tab-panels"
  | "state-region"
  | "repeated"
  | "landmark"
  | "library";

export interface ComponentVariantModel {
  name: string;
  label?: string;
  model: CaptureNode;
  state?: string;
}

/** Modelo deduplicado de um componente do projeto e suas ocorrências. */
export interface ComponentModel extends VariantSet {
  id: string;
  name: string;
  /** Nome base da instancia quando o simbolo e variante (Name/variant). */
  instanceName?: string;
  /** Variante inicial do set: e ela que a instancia da pagina mostra. */
  initialVariant?: boolean;
  /** De onde o nome veio (arquivo, export, inferência…). */
  nameProvenance?: string;
  occurrences: number;
  occurrencesPerScreen?: number;
  componentKind?: ComponentKind;
  /** Eixo de estado compartilhado (barra e painel do mesmo widget). */
  stateAxis?: string;
  variantModels?: ComponentVariantModel[];
  /** Componentes menores compostos dentro deste (menor-primeiro). */
  nested?: string[];
  evidence?: string[];
  /** Tema em que o modelo foi capturado, quando isso importa. */
  modelTheme?: ThemeMode;
  model: CaptureNode;
}

/** Contexto em que uma tela foi capturada, além da rota e do tamanho. */
export interface ScreenContext {
  themeName?: string;
  language?: string;
  /** Estado da interface (menu aberto, modal, aba ativa…). */
  state?: string;
}

/** Uma tela capturada: rota, frame e a árvore renderizada nela. */
export interface Screen extends ScreenContext {
  route: string;
  title: string;
  size: NamedSize;
  root: CaptureNode;
}

/**
 * Tokens de tema separados por modo: cada modo é um mapa de
 * variável → valor, e o restante descreve procedência e padrão.
 */
export type ThemeTokens = Record<ThemeMode, StyleMap> & {
  defaultMode?: ThemeMode;
  /** Origem de cada token (arquivo ou folha que o declarou). */
  origins?: Record<string, string>;
  /** Variáveis vindas de biblioteca, não do tema do projeto. */
  libraryVars?: string[];
};

// ---------------------------------------------------------------------
// Projeto e biblioteca
// ---------------------------------------------------------------------

/** O que a inspeção da pasta descobriu sobre o projeto capturado. */
export interface ProjectInfo {
  folder: string;
  name: string;
  framework: FrameworkKind;
  packageManager: PackageManager | null;
  devScript: string | null;
}

/** Um uso concreto de componente de biblioteca num arquivo do projeto. */
export interface LibraryUse {
  file: string;
  variant?: string;
  size?: string;
  part?: string;
}

/** Componente de biblioteca externa e todos os usos dele no projeto. */
export interface LibraryComponent extends LibraryRef, VariantSet {
  file?: string;
  sizes?: string[];
  uses: LibraryUse[];
}

// ---------------------------------------------------------------------
// Análise da captura
// ---------------------------------------------------------------------

/** Recurso carregado pela página durante a captura. */
export interface ResourceEntry {
  name: string;
  kind: string;
  bytes: number;
}

/** Resumo do CSS encontrado: folhas, regras, movimento e quebras. */
export interface CssAnalysis {
  sheets: number;
  rules: number;
  hoverRules: number;
  reducedMotion: boolean;
  breakpoints: number[];
  animations: string[];
}

/** Diagnóstico que acompanha o bundle, sem fazer parte das telas. */
export interface CaptureAnalysis {
  meta: Record<string, string>;
  resources: ResourceEntry[];
  css: CssAnalysis;
}

// ---------------------------------------------------------------------
// Bundle e opções de build
// ---------------------------------------------------------------------

/** Cabeçalho do bundle: versão do formato e como ele foi gerado. */
export interface BundleHeader {
  version: typeof BUNDLE_VERSION;
  generatedAt: string;
  captureMode: CaptureMode;
  browser?: BrowserKind;
}

/**
 * O artefato completo de uma captura: projeto, tema, componentes,
 * biblioteca, telas e avisos, pronto para serializar e emitir.
 */
export interface CaptureBundle extends BundleHeader {
  project: ProjectInfo;
  theme: ThemeTokens;
  components: ComponentModel[];
  library: LibraryComponent[];
  screens: Screen[];
  analysis?: CaptureAnalysis;
  warnings: string[];
}

/** Preferências de captura que quem chama o build pode ajustar. */
export interface CapturePreferences {
  routes?: string[];
  sizes?: NamedSize[];
  noBrowser?: boolean;
  requireBrowser?: boolean;
}

/** Entrada do build: onde está o projeto e onde o resultado vai. */
export interface BuildOptions extends CapturePreferences {
  folder: string;
  output?: string;
}

// ---------------------------------------------------------------------
// Frames padrão
// ---------------------------------------------------------------------

/**
 * Frames padrão de captura: mobile 390×844, tablet 834×1112 e
 * wide 1440×900. Congelados — quem precisar mexer, copia antes.
 */
export const DEFAULT_SIZES: readonly NamedSize[] = Object.freeze(
  [
    { name: "mobile", width: 390, height: 844 },
    { name: "tablet", width: 834, height: 1112 },
    { name: "wide", width: 1440, height: 900 },
  ].map((size) => Object.freeze(size)),
);

/** Cópia mutável dos frames padrão, para quem vai ajustar a lista. */
export function copyDefaultSizes(): NamedSize[] {
  return DEFAULT_SIZES.map((size) => ({ ...size }));
}
