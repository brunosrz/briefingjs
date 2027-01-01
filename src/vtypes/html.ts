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

export type HtmlScriptMode = "classic" | "module";
export type HtmlScriptSource =
  | {
      readonly kind: "external";
      readonly node: HtmlNodeId;
      readonly mode: HtmlScriptMode;
      readonly src: string;
      readonly file: string;
      readonly origin: SourceSpan | null;
    }
  | {
      readonly kind: "inline";
      readonly node: HtmlNodeId;
      readonly mode: HtmlScriptMode;
      readonly contentOrigin: SourceSpan;
      readonly virtualFile: string;
      readonly analysis: import("./modules.js").SourceAnalysis;
    };
export interface HtmlScriptLimitation {
  readonly code:
    | "HTML_SCRIPT_EXTERNAL"
    | "HTML_SCRIPT_URL_UNSUPPORTED"
    | "HTML_SCRIPT_OUTSIDE_PROJECT"
    | "HTML_SCRIPT_NOT_FOUND"
    | "HTML_SCRIPT_FORMAT_UNSUPPORTED"
    | "HTML_SCRIPT_BASE_UNRESOLVED"
    | "HTML_IMPORT_MAP_UNRESOLVED"
    | "HTML_CLASSIC_SCRIPT_SCOPE_UNRESOLVED"
    | "HTML_INLINE_SCRIPT_ORIGIN_UNAVAILABLE"
    | "HTML_INLINE_SCRIPT_PARSE_FAILED"
    | "HTML_INLINE_IMPORTS_UNRESOLVED";
  readonly origin: SourceSpan | null;
}
export interface HtmlScriptAnalysis {
  readonly scripts: readonly HtmlScriptSource[];
  readonly limitations: readonly HtmlScriptLimitation[];
  readonly graph: import("./modules.js").SourceModuleGraph | null;
  readonly interactions: readonly import("./interactions.js").ResolvedSourceInteraction[];
}
