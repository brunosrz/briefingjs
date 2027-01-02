import type {
  ResolvedSourceInteraction,
  SourceExpressionRef,
} from "./interactions.js";
import type { SourceSpan } from "./modules.js";

declare const stateBrand: unique symbol;
export type StateId = string & { readonly [stateBrand]: "state" };
export type StateValue =
  | {
      readonly kind: "string";
      readonly value: string;
      readonly origin: SourceSpan;
    }
  | { readonly kind: "expression"; readonly origin: SourceSpan }
  | { readonly kind: "missing" };
export interface SourcePairCall {
  readonly value: { readonly name: string; readonly origin: SourceSpan };
  readonly setter: { readonly name: string; readonly origin: SourceSpan };
  readonly callee: SourceExpressionRef;
  readonly scopeStart: number | null;
  readonly initial: StateValue;
}
export interface ReactState {
  readonly id: StateId;
  readonly framework: "react";
  readonly valueName: string;
  readonly setterName: string;
  readonly setterOrigin: SourceSpan;
  readonly hookOrigin: SourceSpan;
  readonly initial: StateValue;
}
export interface SourceStateUpdate {
  readonly state: StateId;
  readonly origin: SourceSpan;
  readonly argument: StateValue;
}
export interface SourceStateDiscovery {
  readonly states: readonly ReactState[];
  readonly updates: readonly SourceStateUpdate[];
}
export interface StateSourceInteraction extends ResolvedSourceInteraction {
  readonly stateUpdates: readonly SourceStateUpdate[] | null;
}
