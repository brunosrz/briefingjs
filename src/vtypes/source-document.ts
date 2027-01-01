import type { ComponentDefinition, ComponentUse } from "./components.js";
import type { MarkupNode, MarkupNodeId } from "./modules.js";
import type { SourcePagePlanResult } from "./source-plan.js";

export interface SourceDocumentNode {
  readonly source: MarkupNode;
  readonly use: ComponentUse | null;
}
export interface SourceDocumentComponent {
  readonly definition: ComponentDefinition;
  readonly roots: readonly MarkupNodeId[];
  readonly nodes: readonly SourceDocumentNode[];
}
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
        | "SOURCE_USE_MISMATCH";
    }
  | {
      readonly ok: true;
      readonly plan: Extract<SourcePagePlanResult, { readonly ok: true }>;
      readonly components: readonly SourceDocumentComponent[];
    };
