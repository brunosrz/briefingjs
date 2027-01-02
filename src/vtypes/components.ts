import type { ReactWrapper, SourceSpan } from "./modules.js";

declare const componentBrand: unique symbol;
declare const useBrand: unique symbol;

export type ComponentId = string & { readonly [componentBrand]: "component" };
export type ComponentUseId = string & { readonly [useBrand]: "use" };

export interface SourceSymbol {
  readonly file: string;
  readonly symbol: string;
  readonly start: number;
}

export interface ComponentDefinition {
  readonly id: ComponentId;
  readonly name: string;
  readonly origin: SourceSymbol;
}

export interface ComponentUse {
  readonly id: ComponentUseId;
  readonly owner: ComponentId;
  readonly target: ComponentId;
  readonly origin: SourceSymbol;
}

export interface ComponentGraphInput {
  readonly components: readonly ComponentDefinition[];
  readonly uses: readonly ComponentUse[];
}

export type ComponentGraphFailure =
  | {
      readonly ok: false;
      readonly code: "COMPONENT_ID_MISMATCH";
      readonly id: ComponentId;
    }
  | {
      readonly ok: false;
      readonly code: "USE_ID_MISMATCH";
      readonly id: ComponentUseId;
    }
  | {
      readonly ok: false;
      readonly code: "DUPLICATE_COMPONENT";
      readonly id: ComponentId;
    }
  | {
      readonly ok: false;
      readonly code: "DUPLICATE_USE";
      readonly id: ComponentUseId;
    }
  | {
      readonly ok: false;
      readonly code: "UNKNOWN_OWNER";
      readonly id: ComponentUseId;
    }
  | {
      readonly ok: false;
      readonly code: "UNKNOWN_TARGET";
      readonly id: ComponentUseId;
    }
  | {
      readonly ok: false;
      readonly code: "COMPOSITION_CYCLE";
      readonly blockedComponents: readonly ComponentId[];
      readonly cycles: readonly {
        readonly components: readonly ComponentId[];
        readonly uses: readonly ComponentUse[];
      }[];
    };

export interface ComponentGraphSuccess {
  readonly ok: true;
  readonly order: readonly ComponentId[];
  readonly usesByComponent: ReadonlyMap<ComponentId, readonly ComponentUse[]>;
}

export type ComponentGraphResult =
  ComponentGraphSuccess | ComponentGraphFailure;

export interface SourceCompositionLimitation {
  readonly code:
    | "COMPONENT_REFERENCE_UNRESOLVED"
    | "COMPONENT_REFERENCE_AMBIGUOUS"
    | "COMPONENT_LIBRARY_UNSUPPORTED"
    | "COMPONENT_MARKUP_UNAVAILABLE"
    | "COMPONENT_COMPOSITION_CYCLE"
    | "COMPONENT_GRAPH_INVALID";
  readonly tag: string | null;
  readonly origin: SourceSpan | null;
}
export interface SourceExternalReference {
  readonly owner: ComponentId;
  readonly tag: string;
  readonly origin: SourceSpan;
  readonly specifier: string;
  readonly exported: string;
  readonly aliases: readonly SourceSymbol[];
  readonly members: readonly string[];
  readonly wrappers: readonly ReactWrapper[];
}
export interface SourceRouteSlot {
  readonly kind: "tanstack-outlet";
  readonly owner: ComponentId;
  readonly tag: string;
  readonly origin: SourceSpan;
  readonly importOrigin: SourceSpan;
  readonly aliases: readonly SourceSymbol[];
  readonly placement: "direct" | "unresolved";
}
export interface SourceComposition {
  readonly components: readonly ComponentDefinition[];
  readonly uses: readonly ComponentUse[];
  readonly externalReferences: readonly SourceExternalReference[];
  readonly routeSlots: readonly SourceRouteSlot[];
  readonly order: readonly ComponentId[] | null;
  readonly limitations: readonly SourceCompositionLimitation[];
}
