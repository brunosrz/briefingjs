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

export interface PdfState {
  kind: "pdf";
  title: string | null;
  page: number | null;
  totalPages: number | null;
  zoom: number | null;
  text: string;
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

export type LibState =
  | MonacoState
  | XtermState
  | RechartsState
  | GraphState
  | PdfState
  | MarkdownState
  | CarouselState
  | CanvasState;
export type LibKind = LibState["kind"];
