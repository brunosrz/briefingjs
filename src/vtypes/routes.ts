import type { SourceSpan } from "./modules.js";

export type RouteComponent =
  | {
      readonly kind: "reference";
      readonly name: string;
      readonly origin: SourceSpan;
    }
  | { readonly kind: "expression"; readonly origin: SourceSpan }
  | { readonly kind: "absent" };

export interface TanStackSourceRoute {
  readonly framework: "tanstack-router";
  /** File-route identifier from source, not necessarily its final URL. */
  readonly id: string;
  readonly availability: "static-id" | "parameterized";
  readonly parameters: readonly string[];
  readonly component: RouteComponent;
  readonly hooks: readonly ("beforeLoad" | "loader")[];
  readonly origin: SourceSpan;
}

export interface RouteAnalysisLimitation {
  readonly code: "ROUTE_ID_UNRESOLVED" | "ROUTE_OPTIONS_UNRESOLVED";
  readonly origin: SourceSpan;
}

export type TanStackRouteAnalysis =
  | {
      readonly ok: true;
      readonly routes: readonly TanStackSourceRoute[];
      readonly limitations: readonly RouteAnalysisLimitation[];
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_FORMAT_UNSUPPORTED" | "SOURCE_SYNTAX_ERROR";
    };
