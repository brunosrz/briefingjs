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
