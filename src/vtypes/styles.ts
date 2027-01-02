import type { SourceSpan } from "./modules.js";

export type StyleContext =
  | {
      readonly kind: "rule";
      readonly selector: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "at-rule";
      readonly name: string;
      readonly params: string;
      readonly origin: SourceSpan;
    };

export interface StyleDeclaration {
  readonly property: string;
  readonly value: string;
  readonly important: boolean;
  readonly references: readonly string[];
  readonly context: readonly StyleContext[];
  readonly origin: SourceSpan;
}

export interface StylesheetImport {
  readonly specifier: string | null;
  readonly conditions: string;
  readonly context: readonly StyleContext[];
  readonly origin: SourceSpan;
}

export type StylesheetAnalysis =
  | {
      readonly ok: true;
      readonly declarations: readonly StyleDeclaration[];
      readonly imports: readonly StylesheetImport[];
    }
  | {
      readonly ok: false;
      readonly code: "STYLESHEET_SYNTAX_ERROR" | "STYLESHEET_ANALYSIS_FAILED";
      readonly file: string;
      readonly reason: string;
    };

export interface StyleTokenIndex {
  readonly coverage: "source-syntax-only";
  readonly tokens: readonly {
    readonly name: string;
    readonly declarations: readonly {
      readonly origin: SourceSpan;
      readonly context: readonly StyleContext[];
    }[];
  }[];
  readonly references: readonly {
    readonly name: string;
    readonly origin: SourceSpan;
    readonly context: readonly StyleContext[];
    readonly index: number;
    readonly status: "scope-unresolved" | "not-in-source-index";
    readonly declarations: number;
  }[];
}
