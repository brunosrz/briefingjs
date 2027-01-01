import type { MarkupNodeId, SourceSpan } from "./modules.js";

export type SourceHandler =
  | {
      readonly kind: "reference";
      readonly name: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "inline";
      readonly functionStart: number;
      readonly origin: SourceSpan;
    }
  | { readonly kind: "dynamic"; readonly origin: SourceSpan }
  | { readonly kind: "missing" };
export type SourceEventName =
  | {
      readonly kind: "literal";
      readonly value: string;
      readonly origin: SourceSpan;
    }
  | { readonly kind: "dynamic"; readonly origin: SourceSpan }
  | { readonly kind: "missing" };
export type SourceEventBinding =
  | {
      readonly kind: "jsx-prop";
      readonly name: string;
      readonly element: MarkupNodeId;
      readonly handler: SourceHandler;
      readonly origin: SourceSpan;
      readonly scopeStart: number | null;
    }
  | {
      readonly kind: "listener-call";
      readonly receiver: { readonly text: string; readonly origin: SourceSpan };
      readonly event: SourceEventName;
      readonly handler: SourceHandler;
      readonly options: SourceSpan | null;
      readonly origin: SourceSpan;
      readonly scopeStart: number | null;
    };

export type EventHandlerResolution =
  | {
      readonly kind: "source-function";
      readonly file: string;
      readonly identity: import("./components.js").SourceSymbol;
      readonly origin: SourceSpan;
      readonly wrappers: readonly import("./modules.js").ReactWrapper[];
    }
  | {
      readonly kind: "inline-function";
      readonly file: string;
      readonly origin: SourceSpan;
    }
  | {
      readonly kind: "external";
      readonly specifier: string;
      readonly exported: string;
      readonly members: readonly string[];
      readonly aliases: readonly import("./components.js").SourceSymbol[];
      readonly wrappers: readonly import("./modules.js").ReactWrapper[];
      readonly origin: SourceSpan;
    }
  | { readonly kind: "unresolved" | "ambiguous" | "dynamic" | "missing" };
export interface ResolvedSourceInteraction {
  readonly binding: SourceEventBinding;
  readonly handler: EventHandlerResolution;
}
