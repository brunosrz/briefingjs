import type { SourceSymbol } from "./components.js";
import type { MarkupNodeId, ReactWrapper, SourceSpan } from "./modules.js";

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

export interface TanStackSourceLayout {
  readonly framework: "tanstack-router";
  readonly id: "__root__";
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
      readonly layouts: readonly TanStackSourceLayout[];
      readonly limitations: readonly RouteAnalysisLimitation[];
    }
  | {
      readonly ok: false;
      readonly code: "SOURCE_FORMAT_UNSUPPORTED" | "SOURCE_SYNTAX_ERROR";
    };

export interface TanStackManifestEntry {
  readonly id: string;
  readonly fullPath: string;
  readonly specifier: string;
  readonly parentSpecifier: string | null;
  readonly origin: SourceSpan;
}

export type TanStackManifestAnalysis =
  | {
      readonly ok: false;
      readonly code: "SOURCE_FORMAT_UNSUPPORTED" | "SOURCE_SYNTAX_ERROR";
    }
  | {
      readonly ok: true;
      readonly entries: readonly TanStackManifestEntry[];
      readonly limitations: readonly {
        readonly code:
          | "ROUTE_MANIFEST_ENTRY_UNRESOLVED"
          | "ROUTE_MANIFEST_PARENT_UNRESOLVED";
        readonly origin: SourceSpan;
      }[];
    };

export interface RouteManifestLink {
  readonly parent: { readonly file: string } | null;
  readonly fullPath: string;
  readonly origin: SourceSpan;
}
export type ReconciledTanStackRoute = TanStackSourceRoute & {
  readonly manifest: RouteManifestLink | null;
};
export interface RouteReconciliationLimitation {
  readonly code:
    | "ROUTE_MANIFEST_UNMATCHED"
    | "SOURCE_ROUTE_UNMATCHED"
    | "ROUTE_MANIFEST_AMBIGUOUS"
    | "ROUTE_PARENT_UNRESOLVED";
  readonly id: string;
  readonly origin: SourceSpan;
}
export interface RouteReconciliation {
  readonly routes: readonly ReconciledTanStackRoute[];
  readonly limitations: readonly RouteReconciliationLimitation[];
}

export interface TanStackRouterCandidate {
  readonly kind: "tanstack-router-candidate";
  readonly file: string;
  readonly routeTreeImport: string;
  readonly origin: SourceSpan;
}

export type RouteVisualSource =
  | {
      readonly kind: "source-function";
      readonly file: string;
      readonly name: string | null;
      readonly origin: SourceSpan;
      readonly roots: readonly MarkupNodeId[];
      readonly identity: SourceSymbol;
      readonly wrappers: readonly ReactWrapper[];
    }
  | {
      readonly kind: "unresolved";
      readonly code:
        | "ROUTE_COMPONENT_UNRESOLVED"
        | "ROUTE_COMPONENT_AMBIGUOUS"
        | "ROUTE_COMPONENT_MARKUP_UNAVAILABLE"
        | "ROUTE_OPTIONS_UNRESOLVED";
    };
export type RouteWithVisualSource = ReconciledTanStackRoute & {
  readonly visual: RouteVisualSource;
};
