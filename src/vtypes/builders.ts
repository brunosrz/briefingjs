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
}

export interface ViteObservationFailure {
  readonly code: "VITE_OBSERVATION_FAILED";
  readonly stage: "transform" | "moduleParsed";
  readonly id: string;
  readonly cause: string;
}

export interface ViteObserverOptions {
  readonly failOnError?: boolean;
}

export interface ViteObserverPlugin {
  readonly name: string;
  readonly enforce: "pre";
  readonly transform: (this: ViteHookContext, code: string, id: string) => null;
  readonly moduleParsed: (this: ViteHookContext, info: ViteModuleInfo) => void;
}

export interface ViteObserver {
  readonly plugin: ViteObserverPlugin;
  readonly snapshot: () => ViteObservationSnapshot;
}
