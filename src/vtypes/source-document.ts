import type {
  ComponentDefinition,
  ComponentGraphFailure,
  ComponentId,
  ComponentUse,
  SourceCompositionLimitation,
  SourceExternalReference,
  SourceRouteSlot,
  SourceSymbol,
} from "./components.js";
import type { MarkupNode, MarkupNodeId, SourceSpan } from "./modules.js";
import type { SourcePagePlanResult } from "./source-plan.js";

export type SourceTransparentGroup =
  | { readonly kind: "jsx-fragment" }
  | {
      readonly kind: "react-fragment";
      readonly importOrigin: SourceSpan;
      readonly aliases: readonly SourceSymbol[];
      readonly form: "named-or-namespace" | "default-member";
    };

export interface SourceDocumentNode {
  readonly source: MarkupNode;
  readonly use: ComponentUse | null;
  readonly external: SourceExternalReference | null;
  readonly transparent: SourceTransparentGroup | null;
  readonly routeSlot: SourceRouteSlot | null;
}
export interface SourceDocumentComponent {
  readonly definition: ComponentDefinition;
  readonly roots: readonly MarkupNodeId[];
  readonly nodes: readonly SourceDocumentNode[];
}
export type SourceComponentInventoryResult =
  | {
      readonly ok: false;
      readonly code: "SOURCE_COMPONENT_GRAPH_INVALID";
      readonly graph: Exclude<
        ComponentGraphFailure,
        { readonly code: "COMPOSITION_CYCLE" }
      >;
    }
  | {
      readonly ok: false;
      readonly code:
        | "SOURCE_MARKUP_MISMATCH"
        | "SOURCE_USE_MISMATCH"
        | "SOURCE_EXTERNAL_REFERENCE_MISMATCH"
        | "SOURCE_ROUTE_SLOT_MISMATCH";
    }
  | {
      readonly ok: true;
      readonly coverage: "source-syntax-only";
      readonly components: readonly (
        | ({ readonly kind: "source" } & SourceDocumentComponent)
        | {
            readonly kind: "unresolved";
            readonly definition: ComponentDefinition;
            readonly code:
              | "SOURCE_COMPONENT_UNRESOLVED"
              | "SOURCE_MARKUP_MISMATCH";
          }
      )[];
      readonly order: readonly ComponentId[] | null;
      readonly cycles: Extract<
        ComponentGraphFailure,
        { readonly code: "COMPOSITION_CYCLE" }
      >["cycles"];
      readonly limitations: readonly SourceCompositionLimitation[];
    };
export type SourceDocumentResult =
  | {
      readonly ok: false;
      readonly code: "SOURCE_PLAN_INVALID";
      readonly plan: Extract<SourcePagePlanResult, { readonly ok: false }>;
    }
  | {
      readonly ok: false;
      readonly code:
        | "SOURCE_COMPONENT_UNRESOLVED"
        | "SOURCE_MARKUP_MISMATCH"
        | "SOURCE_USE_MISMATCH"
        | "SOURCE_EXTERNAL_REFERENCE_MISMATCH"
        | "SOURCE_ROUTE_SLOT_MISMATCH";
    }
  | {
      readonly ok: true;
      readonly plan: Extract<SourcePagePlanResult, { readonly ok: true }>;
      readonly components: readonly SourceDocumentComponent[];
    };
