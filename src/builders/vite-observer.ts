import { createHash } from "node:crypto";
import type {
  ViteModuleObservation,
  ViteObservationFailure,
  ViteObserver,
  ViteObserverOptions,
  ViteTransformObservation,
} from "../vtypes/builders.js";

// A fresh observer belongs to one analysis execution. Hooks never change code.
export function createViteObserver(
  options: ViteObserverOptions = {},
): ViteObserver {
  const transforms: ViteTransformObservation[] = [];
  const modules: ViteModuleObservation[] = [];
  const failures: ViteObservationFailure[] = [];
  const report = (
    error: Error,
    stage: ViteObservationFailure["stage"],
    id: string,
  ) => {
    failures.push({
      code: "VITE_OBSERVATION_FAILED",
      stage,
      id,
      cause: error.name,
    });
    if (options.failOnError) throw error;
  };
  return {
    plugin: {
      name: "briefingjs:observe-source",
      enforce: "pre",
      transform(code, id) {
        try {
          transforms.push({
            id,
            environment: this.environment?.name ?? null,
            hash: createHash("sha256").update(code).digest("hex"),
            utf16Length: code.length,
          });
        } catch (error) {
          report(
            error instanceof Error
              ? error
              : new Error("VITE_OBSERVATION_FAILED"),
            "transform",
            id,
          );
        }
        return null;
      },
      moduleParsed(info) {
        let observedId = "<unavailable>";
        try {
          observedId = info.id;
          modules.push({
            id: observedId,
            environment: this.environment?.name ?? null,
            importedIds: [...info.importedIds].sort(),
            dynamicallyImportedIds: [...info.dynamicallyImportedIds].sort(),
          });
        } catch (error) {
          report(
            error instanceof Error
              ? error
              : new Error("VITE_OBSERVATION_FAILED"),
            "moduleParsed",
            observedId,
          );
        }
      },
    },
    snapshot() {
      return {
        ok: failures.length === 0,
        transforms: transforms.map((item) => ({ ...item })),
        modules: modules.map((item) => ({
          ...item,
          importedIds: [...item.importedIds],
          dynamicallyImportedIds: [...item.dynamicallyImportedIds],
        })),
        failures: failures.map((failure) => ({ ...failure })),
      };
    },
  };
}
