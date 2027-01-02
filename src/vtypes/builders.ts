export interface ViteHookContext {
  readonly environment?: { readonly name: string };
}

export interface ViteModuleInfo {
  readonly id: string;
  readonly importedIds: readonly string[];
  readonly dynamicallyImportedIds: readonly string[];
}

export interface ViteTransformObservation {
  readonly id: string;
  readonly environment: string | null;
  readonly hash: string;
  readonly utf16Length: number;
}

export interface ViteModuleObservation extends ViteModuleInfo {
  readonly environment: string | null;
}

export interface ViteObservationSnapshot {
  readonly ok: boolean;
  readonly transforms: readonly ViteTransformObservation[];
  readonly modules: readonly ViteModuleObservation[];
  readonly failures: readonly ViteObservationFailure[];
  readonly nitro: readonly NitroBuildObservation[];
}

export interface ViteObservationFailure {
  readonly code: "VITE_OBSERVATION_FAILED" | "NITRO_OBSERVATION_FAILED";
  readonly stage:
    | "transform"
    | "moduleParsed"
    | "nitro-setup"
    | "nitro-build-before";
  readonly id: string;
  readonly cause:
    | "Error"
    | "TypeError"
    | "RangeError"
    | "SyntaxError"
    | "ReferenceError"
    | "OtherError";
}

export interface NitroHandlerReference {
  readonly route: string;
  readonly handler: string;
}

export interface NitroBuildContext {
  readonly options: {
    readonly rootDir: string;
    readonly handlers: readonly NitroHandlerReference[];
  };
  readonly scannedHandlers: readonly NitroHandlerReference[];
  readonly hooks: {
    readonly hook: (
      name: "build:before",
      callback: (nitro: NitroBuildContext) => void,
    ) => void;
  };
}

export interface NitroBuildObservation {
  readonly stage: "build:before";
  readonly rootDir: string;
  readonly configuredHandlers: readonly NitroHandlerReference[];
  readonly scannedHandlers: readonly NitroHandlerReference[];
}

export interface ViteObserverOptions {
  readonly failOnError?: boolean;
}

export interface ViteObserverPlugin {
  readonly name: string;
  readonly enforce: "pre";
  readonly transform: (this: ViteHookContext, code: string, id: string) => null;
  readonly moduleParsed: (this: ViteHookContext, info: ViteModuleInfo) => void;
  readonly nitro: {
    readonly setup: (this: void, nitro: NitroBuildContext) => void;
  };
}

export interface ViteObserver {
  readonly plugin: ViteObserverPlugin;
  readonly snapshot: () => ViteObservationSnapshot;
}

import type { SourceGraphEdgeKind, SourceSpan } from "./modules.js";

export interface SourceViteLink {
  readonly from: string;
  readonly target: string;
  readonly kind: SourceGraphEdgeKind;
  readonly origin: SourceSpan;
  readonly environment: string | null;
}

export interface SourceViteUnobserved extends SourceViteLink {
  readonly reason: "SOURCE_MODULE_NOT_OBSERVED" | "TARGET_NOT_OBSERVED";
}

export interface ViteOnlyLink {
  readonly from: string;
  readonly target: string;
  readonly kind: "static" | "dynamic";
  readonly environment: string | null;
}

export type SourceViteCorrelation =
  | { readonly ok: false; readonly code: "VITE_OBSERVATION_INCOMPLETE" }
  | {
      readonly ok: true;
      readonly coverage: "partial" | "matched";
      readonly confirmed: readonly SourceViteLink[];
      readonly unobserved: readonly SourceViteUnobserved[];
      readonly builderOnly: readonly ViteOnlyLink[];
      readonly modulesUnobserved: readonly string[];
      readonly modulesBuilderOnly: readonly {
        readonly id: string;
        readonly environment: string | null;
      }[];
    };

export interface ViteHtmlLimitation {
  readonly code:
    | "EXTERNAL_SCRIPT_NOT_ANALYZED"
    | "INLINE_MODULE_SCRIPT_UNSUPPORTED"
    | "ENTRY_QUERY_UNSUPPORTED"
    | "ENTRY_OUTSIDE_PROJECT"
    | "ENTRY_FILE_MISSING"
    | "ENTRY_FORMAT_UNSUPPORTED"
    | "BASE_URL_UNRESOLVED"
    | "CLASSIC_SCRIPT_NOT_ANALYZED"
    | "NO_MODULE_ENTRY";
  readonly origin: {
    readonly file: string;
    readonly start: number;
    readonly end: number;
  };
}

export type ViteHtmlEntry =
  | { readonly kind: "not-found" }
  | {
      readonly kind: "error";
      readonly code: "VITE_MANIFEST_INVALID" | "VITE_HTML_READ_FAILED";
    }
  | {
      readonly kind: "unsupported";
      readonly limitations: readonly ViteHtmlLimitation[];
    }
  | {
      readonly kind: "found";
      readonly file: string;
      readonly scripts: readonly string[];
      readonly limitations: readonly ViteHtmlLimitation[];
    };
