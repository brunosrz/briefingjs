export interface SourceSpan {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

export type ModuleResolution =
  | {
      readonly kind: "resolved";
      readonly engine: "typescript";
      readonly config: string;
      readonly path: string;
      readonly specifier: string;
      readonly from: string;
      readonly external: boolean;
    }
  | {
      readonly kind: "unresolved";
      readonly engine: "typescript";
      readonly config: string;
      readonly specifier: string;
      readonly from: string;
    };

export type TypeScriptResolver =
  | {
      readonly ok: true;
      readonly resolve: (from: string, specifier: string) => ModuleResolution;
    }
  | {
      readonly ok: false;
      readonly code: "CONFIG_INVALID";
      readonly diagnostics: readonly string[];
    };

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

export type TypeImport =
  | {
      readonly kind: "literal";
      readonly specifier: string;
      readonly typeOf: boolean;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "unresolved";
      readonly typeOf: boolean;
      readonly origin: SourceSpan;
    };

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

export type SourceExport =
  | {
      readonly kind: "named";
      readonly local: string;
      readonly exported: string;
      readonly from: string | null;
      readonly typeOnly: boolean;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "all";
      readonly from: string;
      readonly alias: string | null;
      readonly typeOnly: boolean;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "declaration";
      readonly local: string | null;
      readonly exported: string;
      readonly typeOnly: boolean;
      readonly ambient: boolean;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "assignment";
      readonly exported: "default" | "commonjs";
      readonly origin: SourceSpan;
    };

export type SourceAnalysis =
  | {
      readonly ok: false;
      readonly code: "SOURCE_FORMAT_UNSUPPORTED";
      readonly file: string;
    }
  | {
      readonly ok: true;
      readonly imports: readonly StaticImport[];
      readonly dynamic: readonly DynamicImport[];
      readonly typeImports: readonly TypeImport[];
      readonly jsx: readonly JsxUse[];
      readonly functions: readonly SourceFunction[];
      readonly exports: readonly SourceExport[];
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_SYNTAX_ERROR";
      readonly diagnostics: readonly string[];
    };
