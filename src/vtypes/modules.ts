import type { SourceSymbol } from "./components.js";
import type {
  SourceCall,
  SourceEventBinding,
  SourceWrite,
} from "./interactions.js";
import type { SourcePairCall } from "./states.js";
import type { StylesheetAnalysis } from "./styles.js";

export interface SourceSpan {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

export type ResolutionOrigin =
  | { readonly engine: "typescript"; readonly config: string }
  | { readonly engine: "typescript-inferred"; readonly root: string }
  | { readonly engine: "builder"; readonly builder: string }
  | {
      readonly engine: "source";
      readonly format: "css-relative" | "html-relative";
    };

export type ModuleResolution = ResolutionOrigin &
  (
    | {
        readonly kind: "resolved";
        readonly path: string;
        readonly specifier: string;
        readonly from: string;
        readonly external: boolean;
      }
    | {
        readonly kind: "unresolved";
        readonly specifier: string;
        readonly from: string;
      }
  );

export type TypeScriptResolver =
  | {
      readonly ok: true;
      readonly files: readonly string[];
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

declare const markupBrand: unique symbol;
export type MarkupNodeId = string & { readonly [markupBrand]: "markup" };

export type MarkupAttribute =
  | {
      readonly kind: "boolean";
      readonly name: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "literal";
      readonly name: string;
      readonly value: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "expression";
      readonly name: string;
      readonly expression: MarkupNodeId;
      readonly origin: SourceSpan;
    }
  | { readonly kind: "spread"; readonly origin: SourceSpan };

interface MarkupNodeBase {
  readonly id: MarkupNodeId;
  readonly parent: MarkupNodeId | null;
  readonly origin: SourceSpan;
  readonly functionStart: number | null;
  readonly context: SourceSpan | null;
  readonly returnOrigin: SourceSpan | null;
}

export type MarkupNode = MarkupNodeBase &
  (
    | {
        readonly kind: "element";
        readonly tag: string;
        readonly attributes: readonly MarkupAttribute[];
      }
    | { readonly kind: "fragment" }
    | { readonly kind: "text"; readonly raw: string }
    | { readonly kind: "expression"; readonly placement: "child" | "attribute" }
  );

export interface SourceBinding {
  readonly name: string;
  readonly scopeStart: number | null;
  readonly functionStart: number | null;
  readonly reference: string | null;
  readonly wrappers: readonly ReactWrapper[];
  readonly origin: SourceSpan;
}

export type ReactWrapper = "react.memo" | "react.forwardRef";

export interface SourceFunction {
  readonly name: string | null;
  readonly kind: "function" | "arrow" | "method";
  readonly parentFunctionStart: number | null;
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
      readonly eventBindings: readonly SourceEventBinding[];
      readonly calls: readonly SourceCall[];
      readonly pairCalls: readonly SourcePairCall[];
      readonly writes: readonly SourceWrite[];
      readonly imports: readonly StaticImport[];
      readonly dynamic: readonly DynamicImport[];
      readonly typeImports: readonly TypeImport[];
      readonly markup: readonly MarkupNode[];
      readonly functions: readonly SourceFunction[];
      readonly bindings: readonly SourceBinding[];
      readonly exports: readonly SourceExport[];
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_SYNTAX_ERROR";
      readonly diagnostics: readonly string[];
    };

export type SourceReadResult =
  | { readonly kind: "source"; readonly file: string; readonly source: string }
  | {
      readonly kind: "read-error";
      readonly file: string;
      readonly reason: string;
    };

export interface SourceGraphServices {
  readonly onSource?: (
    file: string,
    source: string,
    analysis: Extract<SourceAnalysis, { readonly ok: true }>,
  ) => void;
  readonly read: (file: string) => SourceReadResult;
  readonly resolve: (from: string, specifier: string) => ModuleResolution;
}

export type SourceGraphEdgeKind =
  | "import"
  | "type-import"
  | "dynamic-import"
  | "reexport"
  | "type-reexport"
  | "stylesheet-import";

export interface SourceGraphEdge {
  readonly kind: SourceGraphEdgeKind;
  readonly from: string;
  readonly target: string;
  readonly specifier: string;
  readonly origin: SourceSpan;
  readonly resolution: Extract<ModuleResolution, { readonly kind: "resolved" }>;
}

export type SourceGraphLimitation =
  | {
      readonly code: "MODULE_UNRESOLVED";
      readonly from: string;
      readonly specifier: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly code: "STYLESHEET_IMPORT_UNRESOLVED";
      readonly from: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly code: "DYNAMIC_SPECIFIER_UNRESOLVED";
      readonly from: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly code: "TYPE_SPECIFIER_UNRESOLVED";
      readonly from: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly code: "EXTERNAL_MODULE_NOT_ANALYZED";
      readonly from: string;
      readonly specifier: string;
      readonly target: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly code: "SOURCE_FORMAT_UNSUPPORTED";
      readonly from: string;
      readonly specifier: string;
      readonly target: string;
      readonly origin: SourceSpan;
    };

export type SourceModuleGraph =
  | { readonly ok: false; readonly code: "NO_ENTRY" }
  | {
      readonly ok: false;
      readonly code: "SOURCE_IDENTITY_MISMATCH";
      readonly file: string;
      readonly received: string;
    }
  | {
      readonly ok: false;
      readonly code: "RESOLUTION_IDENTITY_MISMATCH";
      readonly file: string;
      readonly specifier: string;
    }
  | {
      readonly ok: true;
      readonly modules: readonly {
        readonly file: string;
        readonly analysis: Extract<SourceAnalysis, { readonly ok: true }>;
      }[];
      readonly stylesheets: readonly {
        readonly file: string;
        readonly analysis: Extract<StylesheetAnalysis, { readonly ok: true }>;
      }[];
      readonly edges: readonly SourceGraphEdge[];
      readonly limitations: readonly SourceGraphLimitation[];
    }
  | {
      readonly ok: false;
      readonly code: "STYLESHEET_SYNTAX_ERROR" | "STYLESHEET_ANALYSIS_FAILED";
      readonly file: string;
      readonly reason: string;
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_READ_FAILED";
      readonly file: string;
      readonly reason: string;
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_SYNTAX_ERROR";
      readonly file: string;
      readonly diagnostics: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_FORMAT_UNSUPPORTED";
      readonly file: string;
    };

export type SourceFunctionResolution =
  | {
      readonly kind: "resolved";
      readonly file: string;
      readonly definition: SourceFunction;
      readonly identity: SourceSymbol;
      readonly wrappers: readonly ReactWrapper[];
    }
  | {
      readonly kind: "external";
      readonly specifier: string;
      readonly exported: string;
      readonly origin: SourceSpan;
      readonly aliases: readonly SourceSymbol[];
      readonly members: readonly string[];
      readonly wrappers: readonly ReactWrapper[];
    }
  | { readonly kind: "ambiguous" }
  | { readonly kind: "unresolved" };
export type SourceFunctionResolver = (
  file: string,
  name: string,
  scopeStart: number | null,
) => SourceFunctionResolution;
