import type { SourceSpan } from "./modules.js";

declare const htmlNodeBrand: unique symbol;
export type HtmlNodeId = string & { readonly [htmlNodeBrand]: "html-node" };

export interface HtmlAttribute {
  readonly name: string;
  readonly value: string;
  readonly namespace: string | null;
  readonly prefix: string | null;
  readonly origin: SourceSpan | null;
}
interface HtmlNodeBase {
  readonly id: HtmlNodeId;
  readonly parent: HtmlNodeId | null;
  readonly origin: SourceSpan | null;
  readonly inert: boolean;
}
export type HtmlSourceNode = HtmlNodeBase &
  (
    | {
        readonly kind: "element";
        readonly tag: string;
        readonly namespace: string;
        readonly attributes: readonly HtmlAttribute[];
      }
    | { readonly kind: "text"; readonly value: string }
  );
export interface HtmlParseError {
  readonly code: string;
  readonly origin: SourceSpan;
}
export interface HtmlAnalysis {
  readonly file: string;
  readonly nodes: readonly HtmlSourceNode[];
  readonly errors: readonly HtmlParseError[];
}

export interface HtmlStylesheetLink {
  readonly node: HtmlNodeId;
  readonly href: string;
  readonly file: string;
  readonly origin: SourceSpan | null;
}
export interface HtmlStylesheetLimitation {
  readonly code:
    | "HTML_STYLESHEET_EXTERNAL"
    | "HTML_STYLESHEET_OUTSIDE_PROJECT"
    | "HTML_STYLESHEET_NOT_FOUND"
    | "HTML_STYLESHEET_URL_UNSUPPORTED"
    | "HTML_STYLESHEET_FORMAT_UNSUPPORTED"
    | "HTML_BASE_URL_UNRESOLVED"
    | "HTML_INLINE_STYLE_NOT_ANALYZED";
  readonly origin: SourceSpan | null;
}
export interface HtmlStyleAnalysis {
  readonly links: readonly HtmlStylesheetLink[];
  readonly limitations: readonly HtmlStylesheetLimitation[];
  readonly graph: import("./modules.js").SourceModuleGraph | null;
}
