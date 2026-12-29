// Lib-specific capture state: discriminated union, one variant
// per lib, never a generic bag. Labs html/tanstack inventory:
// Monaco, xterm, Recharts/manual SVG chart, graph (custom SVG
// force layout, not reagraph), pdfjs, react-markdown, Embla
// carousel, canvas (Cobrinha). Radix/Motion/Virtual/Lit/mathjs/
// lucide render plain DOM/SVG the generic capture already keeps
// faithful, so they need no handler (see src/libs/README.md).

export interface TextSelection {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface MonacoState {
  kind: "monaco";
  code: string;
  language: string;
  theme: string | null;
  selection: TextSelection | null;
}

export interface XtermState {
  kind: "xterm";
  lines: string[];
  cursorRow: number;
  cursorColumn: number;
  theme: string | null;
}

export interface ChartDatum {
  label: string;
  value: number;
}

export interface RechartsState {
  kind: "recharts";
  title: string | null;
  series: ChartDatum[];
  maxValue: number;
}

export interface GraphState {
  kind: "graph";
  title: string | null;
  nodeCount: number;
  edgeCount: number;
  labels: string[];
  focusedLabel: string | null;
  zoom: number | null;
}

/** Retangulo medido na captura, relativo ao corpo do PDF. */
export interface LibRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfState {
  kind: "pdf";
  title: string | null;
  page: number | null;
  totalPages: number | null;
  zoom: number | null;
  text: string;
  // Geometria interna medida na captura (canvas da pagina e
  // barra de controles dentro do corpo): o colapso do
  // reconhecido apaga os filhos, sem isto a pagina nascia
  // encostada a esquerda e a toolbar em 0,0 coberta.
  pageRect: LibRect | null;
  controlsRect: LibRect | null;
  controlsVisible: boolean | null;
}

export type MarkdownBlockKind =
  "heading" | "paragraph" | "list-item" | "quote" | "code" | "text";

export interface MarkdownBlock {
  block: MarkdownBlockKind;
  level: number;
  text: string;
}

export interface MarkdownState {
  kind: "markdown";
  source: string | null;
  blocks: MarkdownBlock[];
}

export interface CarouselSlide {
  title: string;
  text: string;
}

export interface CarouselState {
  kind: "carousel";
  slides: CarouselSlide[];
  activeIndex: number;
}

export interface CanvasState {
  kind: "canvas";
  label: string | null;
  width: number;
  height: number;
  score: number | null;
  phase: string | null;
  hasBitmap: boolean;
}

export interface EchartsState {
  kind: "echarts";
  title: string | null;
  series: ChartDatum[];
  maxValue: number;
  renderer: "canvas" | "svg" | null;
}

export interface SwiperState {
  kind: "swiper";
  slides: CarouselSlide[];
  activeIndex: number;
  loop: boolean;
}

export interface GsapState {
  kind: "gsap";
  targets: string[];
  durationSeconds: number | null;
  easing: string | null;
  progress: number | null;
}

export interface PrimeVueState {
  kind: "primevue";
  component: string;
  label: string | null;
  expanded: boolean | null;
  text: string;
}

export interface VuetifyState {
  kind: "vuetify";
  component: string;
  label: string | null;
  expanded: boolean | null;
  text: string;
}

export interface RadixState {
  kind: "radix";
  role: string;
  label: string | null;
  state: string | null;
  text: string;
}

export interface MotionState {
  kind: "motion";
  label: string | null;
  transform: string | null;
  opacity: number | null;
  text: string;
}

export interface LucideState {
  kind: "lucide";
  icon: string;
  label: string | null;
}

export interface IconifyState {
  kind: "iconify";
  icon: string;
  label: string | null;
}

export interface TailwindState {
  kind: "tailwind";
  utilities: string[];
  variants: string[];
  text: string;
}

// Category bases for the full planned inventory (docs/
// STACKS-DE-TESTE.md + docs/COMPATIBILIDADE.md + lab
// package.json): every lib gets a typed variant, including
// non-visual ones (state/validation/data/i18n/dates), because
// they change what the Figma frame shows.

export interface ComponentLibStateBase {
  component: string;
  label: string | null;
  expanded: boolean | null;
  text: string;
}
export interface IconLibStateBase {
  icon: string;
  label: string | null;
}
export interface AnimationLibStateBase {
  label: string | null;
  progress: number | null;
  durationSeconds: number | null;
  text: string;
}
export interface EditorLibStateBase {
  title: string | null;
  language: string | null;
  text: string;
}
export interface ChartLibStateBase {
  title: string | null;
  series: ChartDatum[];
  maxValue: number;
}
export interface MapLibStateBase {
  center: string | null;
  zoom: number | null;
  markers: string[];
  text: string;
}
export interface Canvas3dLibStateBase {
  label: string | null;
  objects: string[];
  text: string;
}
export interface DragLibStateBase {
  activeId: string | null;
  items: string[];
  text: string;
}
export interface StyleLibStateBase {
  utilities: string[];
  variants: string[];
  text: string;
}
export interface StoreLibStateBase {
  store: string | null;
  keys: string[];
  text: string;
}
export interface DataLibStateBase {
  status: string | null;
  columns: string[];
  rowCount: number | null;
  text: string;
}
export interface FormLibStateBase {
  fields: string[];
  errors: string[];
  text: string;
}
export interface I18nLibStateBase {
  locale: string | null;
  keys: string[];
  text: string;
}
export interface UtilLibStateBase {
  detail: string | null;
  text: string;
}
export interface DesignLibStateBase {
  source: string | null;
  tokens: string[];
  text: string;
}

export interface ShadcnUiState extends ComponentLibStateBase {
  kind: "shadcn-ui";
}
export interface BaseUiState extends ComponentLibStateBase {
  kind: "base-ui";
}
export interface ReactAriaState extends ComponentLibStateBase {
  kind: "react-aria";
}
export interface HeadlessUiState extends ComponentLibStateBase {
  kind: "headless-ui";
}
export interface ArkUiState extends ComponentLibStateBase {
  kind: "ark-ui";
}
export interface MuiState extends ComponentLibStateBase {
  kind: "mui";
}
export interface ChakraState extends ComponentLibStateBase {
  kind: "chakra";
}
export interface MantineState extends ComponentLibStateBase {
  kind: "mantine";
}
export interface AntDesignState extends ComponentLibStateBase {
  kind: "ant-design";
}
export interface PrimereactState extends ComponentLibStateBase {
  kind: "primereact";
}
export interface PrimengState extends ComponentLibStateBase {
  kind: "primeng";
}
export interface DaisyuiState extends ComponentLibStateBase {
  kind: "daisyui";
}
export interface FlowbiteState extends ComponentLibStateBase {
  kind: "flowbite";
}
export interface QuasarState extends ComponentLibStateBase {
  kind: "quasar";
}
export interface BitsUiState extends ComponentLibStateBase {
  kind: "bits-ui";
}
export interface QwikUiState extends ComponentLibStateBase {
  kind: "qwik-ui";
}
export interface HeroiconsState extends IconLibStateBase {
  kind: "heroicons";
}
export interface PhosphorState extends IconLibStateBase {
  kind: "phosphor";
}
export interface TablerState extends IconLibStateBase {
  kind: "tabler";
}
export interface ReactIconsState extends IconLibStateBase {
  kind: "react-icons";
}
export interface ReactSymbolsState extends IconLibStateBase {
  kind: "react-symbols";
}
export interface LucideSolidState extends IconLibStateBase {
  kind: "lucide-solid";
}
export interface LucideSvelteState extends IconLibStateBase {
  kind: "lucide-svelte";
}
export interface ReactSpringState extends AnimationLibStateBase {
  kind: "react-spring";
}
export interface AutoanimateState extends AnimationLibStateBase {
  kind: "autoanimate";
}
export interface LottieState extends AnimationLibStateBase {
  kind: "lottie";
}
export interface RiveState extends AnimationLibStateBase {
  kind: "rive";
}
export interface MotionOneState extends AnimationLibStateBase {
  kind: "motion-one";
}
export interface SvelteMotionState extends AnimationLibStateBase {
  kind: "svelte-motion";
}
export interface TiptapState extends EditorLibStateBase {
  kind: "tiptap";
}
export interface LexicalState extends EditorLibStateBase {
  kind: "lexical";
}
export interface SlateState extends EditorLibStateBase {
  kind: "slate";
}
export interface SyntaxHighlighterState extends EditorLibStateBase {
  kind: "syntax-highlighter";
}
export interface ChartjsState extends ChartLibStateBase {
  kind: "chartjs";
}
export interface D3State extends ChartLibStateBase {
  kind: "d3";
}
export interface MaplibreState extends MapLibStateBase {
  kind: "maplibre";
}
export interface LeafletState extends MapLibStateBase {
  kind: "leaflet";
}
export interface ThreeState extends Canvas3dLibStateBase {
  kind: "three";
}
export interface ReactThreeFiberState extends Canvas3dLibStateBase {
  kind: "react-three-fiber";
}
export interface DndKitState extends DragLibStateBase {
  kind: "dnd-kit";
}
export interface SolidDndState extends DragLibStateBase {
  kind: "solid-dnd";
}
export interface SvelteDndActionState extends DragLibStateBase {
  kind: "svelte-dnd-action";
}
export interface CdkDragDropState extends DragLibStateBase {
  kind: "cdk-drag-drop";
}
export interface ReagraphState extends ChartLibStateBase {
  kind: "reagraph";
}
export interface MarkdownItState extends EditorLibStateBase {
  kind: "markdown-it";
}
export interface NgxMarkdownState extends EditorLibStateBase {
  kind: "ngx-markdown";
}
export interface SolidMarkdownState extends EditorLibStateBase {
  kind: "solid-markdown";
}
export interface SvelteMarkdownState extends EditorLibStateBase {
  kind: "svelte-markdown";
}
export interface Ng2PdfViewerState extends EditorLibStateBase {
  kind: "ng2-pdf-viewer";
}
export interface NgxMonacoEditorState extends EditorLibStateBase {
  kind: "ngx-monaco-editor";
}
export interface UnocssState extends StyleLibStateBase {
  kind: "unocss";
}
export interface EmotionState extends StyleLibStateBase {
  kind: "emotion";
}
export interface StyledComponentsState extends StyleLibStateBase {
  kind: "styled-components";
}
export interface VanillaExtractState extends StyleLibStateBase {
  kind: "vanilla-extract";
}
export interface ScssState extends StyleLibStateBase {
  kind: "scss";
}
export interface LessState extends StyleLibStateBase {
  kind: "less";
}
export interface CssModulesState extends StyleLibStateBase {
  kind: "css-modules";
}
export interface TailwindTypographyState extends StyleLibStateBase {
  kind: "tailwind-typography";
}
export interface TailwindcssAnimateState extends AnimationLibStateBase {
  kind: "tailwindcss-animate";
}
export interface ZustandState extends StoreLibStateBase {
  kind: "zustand";
}
export interface PiniaState extends StoreLibStateBase {
  kind: "pinia";
}
export interface ReduxState extends StoreLibStateBase {
  kind: "redux";
}
export interface JotaiState extends StoreLibStateBase {
  kind: "jotai";
}
export interface NgrxState extends StoreLibStateBase {
  kind: "ngrx";
}
export interface RxjsState extends StoreLibStateBase {
  kind: "rxjs";
}
export interface TanstackQueryState extends DataLibStateBase {
  kind: "tanstack-query";
}
export interface TanstackTableState extends DataLibStateBase {
  kind: "tanstack-table";
}
export interface TanstackFormState extends FormLibStateBase {
  kind: "tanstack-form";
}
export interface TanstackVirtualState extends DataLibStateBase {
  kind: "tanstack-virtual";
}
export interface TanstackRouterState extends DataLibStateBase {
  kind: "tanstack-router";
}
export interface ReactHookFormState extends FormLibStateBase {
  kind: "react-hook-form";
}
export interface FormikState extends FormLibStateBase {
  kind: "formik";
}
export interface ZodState extends FormLibStateBase {
  kind: "zod";
}
export interface ImmerState extends StoreLibStateBase {
  kind: "immer";
}
export interface ClsxState extends StyleLibStateBase {
  kind: "clsx";
}
export interface CvaState extends StyleLibStateBase {
  kind: "cva";
}
export interface TailwindMergeState extends StyleLibStateBase {
  kind: "tailwind-merge";
}
export interface NextThemesState extends StyleLibStateBase {
  kind: "next-themes";
}
export interface ParaglideState extends I18nLibStateBase {
  kind: "paraglide";
}
export interface DateFnsState extends UtilLibStateBase {
  kind: "date-fns";
}
export interface MathjsState extends UtilLibStateBase {
  kind: "mathjs";
}
export interface TreeSitterState extends UtilLibStateBase {
  kind: "tree-sitter";
}
export interface GdscriptState extends UtilLibStateBase {
  kind: "gdscript";
}
export interface StorybookState extends DesignLibStateBase {
  kind: "storybook";
}
export interface StyleDictionaryState extends DesignLibStateBase {
  kind: "style-dictionary";
}

export type LibState =
  | MonacoState
  | XtermState
  | RechartsState
  | EchartsState
  | GraphState
  | PdfState
  | MarkdownState
  | CarouselState
  | SwiperState
  | CanvasState
  | PrimeVueState
  | VuetifyState
  | RadixState
  | GsapState
  | MotionState
  | LucideState
  | IconifyState
  | TailwindState
  | ShadcnUiState
  | BaseUiState
  | ReactAriaState
  | HeadlessUiState
  | ArkUiState
  | MuiState
  | ChakraState
  | MantineState
  | AntDesignState
  | PrimereactState
  | PrimengState
  | DaisyuiState
  | FlowbiteState
  | QuasarState
  | BitsUiState
  | QwikUiState
  | HeroiconsState
  | PhosphorState
  | TablerState
  | ReactIconsState
  | ReactSymbolsState
  | LucideSolidState
  | LucideSvelteState
  | ReactSpringState
  | AutoanimateState
  | LottieState
  | RiveState
  | MotionOneState
  | SvelteMotionState
  | TiptapState
  | LexicalState
  | SlateState
  | SyntaxHighlighterState
  | ChartjsState
  | D3State
  | MaplibreState
  | LeafletState
  | ThreeState
  | ReactThreeFiberState
  | DndKitState
  | SolidDndState
  | SvelteDndActionState
  | CdkDragDropState
  | ReagraphState
  | MarkdownItState
  | NgxMarkdownState
  | SolidMarkdownState
  | SvelteMarkdownState
  | Ng2PdfViewerState
  | NgxMonacoEditorState
  | UnocssState
  | EmotionState
  | StyledComponentsState
  | VanillaExtractState
  | ScssState
  | LessState
  | CssModulesState
  | TailwindTypographyState
  | TailwindcssAnimateState
  | ZustandState
  | PiniaState
  | ReduxState
  | JotaiState
  | NgrxState
  | RxjsState
  | TanstackQueryState
  | TanstackTableState
  | TanstackFormState
  | TanstackVirtualState
  | TanstackRouterState
  | ReactHookFormState
  | FormikState
  | ZodState
  | ImmerState
  | ClsxState
  | CvaState
  | TailwindMergeState
  | NextThemesState
  | ParaglideState
  | DateFnsState
  | MathjsState
  | TreeSitterState
  | GdscriptState
  | StorybookState
  | StyleDictionaryState;
export type LibKind = LibState["kind"];
