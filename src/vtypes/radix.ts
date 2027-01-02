import type { SourceSymbol } from "./components.js";
import type { SourceSpan } from "./modules.js";

export type RadixEntryResult =
  | { readonly ok: true; readonly exports: readonly RadixExport[] }
  | {
      readonly ok: false;
      readonly code:
        | "RADIX_SOURCE_INVALID"
        | "RADIX_EXPORT_UNRESOLVED"
        | "RADIX_EXPORT_AMBIGUOUS";
    };
export interface RadixExport {
  readonly name: string;
  readonly definition: SourceSymbol;
  readonly origin: SourceSpan;
}

export interface RadixSourceEvidence extends RadixExport {
  readonly exported: string;
  readonly specifier: string;
  readonly packageRoot: string;
  readonly version: string;
  readonly entry: string;
  readonly uses: readonly import("./components.js").SourceExternalReference[];
}
export interface RadixSourceLimitation {
  readonly code:
    | "RADIX_PACKAGE_UNAVAILABLE"
    | "RADIX_MEMBER_UNSUPPORTED"
    | "RADIX_SOURCE_INVALID"
    | "RADIX_EXPORT_UNRESOLVED"
    | "RADIX_EXPORT_AMBIGUOUS";
  readonly specifier: string;
  readonly packageRoot: string | null;
  readonly exported: string;
}
export interface RadixSourceInventory {
  readonly exports: readonly RadixSourceEvidence[];
  readonly limitations: readonly RadixSourceLimitation[];
}

export type RadixGraphResult =
  | {
      readonly ok: false;
      readonly code: "RADIX_REFERENCE_MISMATCH" | "RADIX_DEFINITION_MISMATCH";
    }
  | {
      readonly ok: false;
      readonly code: "RADIX_GRAPH_INVALID";
      readonly graph: import("./components.js").ComponentGraphFailure;
    }
  | {
      readonly ok: true;
      readonly coverage: "library-inventory-only";
      readonly components: readonly import("./components.js").ComponentDefinition[];
      readonly uses: readonly import("./components.js").ComponentUse[];
      readonly order: readonly import("./components.js").ComponentId[] | null;
      readonly cycles: Extract<
        import("./components.js").ComponentGraphFailure,
        { readonly code: "COMPOSITION_CYCLE" }
      >["cycles"];
      readonly remainingExternalReferences: readonly import("./components.js").SourceExternalReference[];
    };
