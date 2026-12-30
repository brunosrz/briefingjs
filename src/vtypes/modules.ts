export interface SourceSpan {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

export type ImportBinding =
  | {
      readonly kind: "default";
      readonly local: string;
      readonly typeOnly: boolean;
    }
  | {
      readonly kind: "namespace";
      readonly local: string;
      readonly typeOnly: boolean;
    }
  | {
      readonly kind: "named";
      readonly imported: string;
      readonly local: string;
      readonly typeOnly: boolean;
    };

export interface StaticImport {
  readonly specifier: string;
  readonly bindings: readonly ImportBinding[];
  readonly sideEffect: boolean;
  readonly origin: SourceSpan;
}

export type DynamicImport =
  | {
      readonly kind: "literal";
      readonly specifier: string;
      readonly origin: SourceSpan;
    }
  | { readonly kind: "unresolved"; readonly origin: SourceSpan };

export interface JsxUse {
  readonly tag: string;
  readonly origin: SourceSpan;
  readonly functionStart: number | null;
}

export interface SourceFunction {
  readonly name: string | null;
  readonly kind: "function" | "arrow" | "method";
  readonly origin: SourceSpan;
}

export type SourceAnalysis =
  | {
      readonly ok: true;
      readonly imports: readonly StaticImport[];
      readonly dynamic: readonly DynamicImport[];
      readonly jsx: readonly JsxUse[];
      readonly functions: readonly SourceFunction[];
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_SYNTAX_ERROR";
      readonly diagnostics: readonly string[];
    };
