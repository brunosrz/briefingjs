// Branded IDs: same runtime string, distinct compile-time meaning,
// so a screen id can never be passed where a node guid belongs.

declare const brand: unique symbol;
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type EntityId = Brand<string, "EntityId">;
export type ScreenId = Brand<string, "ScreenId">;
export type NodeId = Brand<string, "NodeId">;
export type ComponentId = Brand<string, "ComponentId">;
export type FigGuid = Brand<string, "FigGuid">;
export type RoutePath = Brand<string, "RoutePath">;

export const entityId = (value: string): EntityId => value as EntityId;
export const screenId = (value: string): ScreenId => value as ScreenId;
export const nodeId = (value: string): NodeId => value as NodeId;
export const componentId = (value: string): ComponentId => value as ComponentId;
export const figGuid = (value: string): FigGuid => value as FigGuid;
export const routePath = (value: string): RoutePath => value as RoutePath;
