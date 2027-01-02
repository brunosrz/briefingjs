import type {
  ComponentId,
  SourceComposition,
  SourceCompositionLimitation,
} from "./components.js";
import type { SourceModuleGraph, SourceSpan } from "./modules.js";
import type {
  RouteVisualSource,
  RouteWithVisualSource,
  TanStackSourceLayout,
} from "./routes.js";

export interface SourcePagePlanInput {
  readonly routes: readonly RouteWithVisualSource[];
  readonly layouts: readonly (TanStackSourceLayout & {
    readonly visual: RouteVisualSource;
  })[];
  readonly composition: SourceComposition;
  readonly graph: Extract<SourceModuleGraph, { readonly ok: true }>;
}
export interface SourcePlanDiagnostic {
  readonly code:
    | "ROUTE_URL_UNRESOLVED"
    | "ROUTE_COMPONENT_UNRESOLVED"
    | "ROUTE_COMPONENT_NOT_IN_GRAPH"
    | "ROUTE_COMPONENT_ID_MISMATCH"
    | "ROUTE_MARKUP_ID_MISMATCH"
    | "ROUTE_PATH_AMBIGUOUS"
    | "ROUTE_PARENT_UNRESOLVED"
    | "ROUTE_PARENT_CYCLE"
    | "ROUTE_OUTLET_UNRESOLVED"
    | "ROUTE_OUTLET_SOURCE_MISMATCH"
    | "COMPONENT_GRAPH_INCOMPLETE"
    | "COMPONENT_SOURCE_MISMATCH"
    | "COMPONENT_USE_SOURCE_MISMATCH"
    | "NO_CONCRETE_ROUTES"
    | SourceCompositionLimitation["code"];
  readonly route: string | null;
  readonly origin: SourceSpan | null;
  readonly subject?: string | null;
}
export interface SourceFramePlan {
  readonly breakpoint: "mobile" | "tablet" | "wide";
  readonly width: 390 | 834 | 1440;
  readonly measurement: "unmeasured";
}
export interface SourcePagePlan {
  readonly id: string;
  readonly path: string;
  readonly origin: SourceSpan;
  readonly component: ComponentId;
  readonly layouts: readonly ComponentId[];
  readonly layoutSlots: readonly {
    readonly owner: ComponentId;
    readonly target: ComponentId;
    readonly origin: SourceSpan;
  }[];
  readonly frames: readonly SourceFramePlan[];
}
export interface DynamicRoutePattern {
  readonly id: string;
  readonly path: string;
  readonly origin: SourceSpan;
}
export type SourcePagePlanResult =
  | {
      readonly ok: false;
      readonly diagnostics: readonly SourcePlanDiagnostic[];
    }
  | {
      readonly ok: true;
      readonly pages: readonly SourcePagePlan[];
      readonly dynamicPatterns: readonly DynamicRoutePattern[];
      readonly componentOrder: readonly ComponentId[];
    };
