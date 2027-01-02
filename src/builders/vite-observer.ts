import { createHash } from "node:crypto";
import type {
  NitroBuildContext,
  NitroBuildObservation,
  ViteModuleObservation,
  ViteObservationFailure,
  ViteObserver,
  ViteObserverOptions,
  ViteTransformObservation,
} from "../vtypes/builders.js";

function safeErrorName(error: Error): ViteObservationFailure["cause"] {
  try {
    const name = error.name;
    return name === "Error" ||
      name === "TypeError" ||
      name === "RangeError" ||
      name === "SyntaxError" ||
      name === "ReferenceError"
      ? name
      : "OtherError";
  } catch {
    return "OtherError";
  }
}

// A fresh observer belongs to one analysis execution. Hooks never change code.
export function createViteObserver(
  options: ViteObserverOptions = {},
): ViteObserver {
  const transforms: ViteTransformObservation[] = [];
  const modules: ViteModuleObservation[] = [];
  const nitro: NitroBuildObservation[] = [];
  const registeredNitro = new WeakSet<NitroBuildContext>();
  const failures: ViteObservationFailure[] = [];
  const report = (
    error: Error,
    stage: ViteObservationFailure["stage"],
    id: string,
  ) => {
    failures.push({
      code:
        stage === "nitro-setup" || stage === "nitro-build-before"
          ? "NITRO_OBSERVATION_FAILED"
          : "VITE_OBSERVATION_FAILED",
      stage,
      id,
      cause: safeErrorName(error),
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
      nitro: {
        setup(context) {
          try {
            if (registeredNitro.has(context)) return;
            context.hooks.hook("build:before", (current) => {
              try {
                nitro.push({
                  stage: "build:before",
                  rootDir: current.options.rootDir,
                  configuredHandlers: current.options.handlers.map(
                    ({ route, handler }) => ({ route, handler }),
                  ),
                  scannedHandlers: current.scannedHandlers.map(
                    ({ route, handler }) => ({ route, handler }),
                  ),
                });
              } catch (error) {
                report(
                  error instanceof Error
                    ? error
                    : new Error("NITRO_OBSERVATION_FAILED"),
                  "nitro-build-before",
                  "<nitro>",
                );
              }
            });
            registeredNitro.add(context);
          } catch (error) {
            report(
              error instanceof Error
                ? error
                : new Error("NITRO_OBSERVATION_FAILED"),
              "nitro-setup",
              "<nitro>",
            );
          }
        },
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
        nitro: nitro.map((item) => ({
          ...item,
          configuredHandlers: item.configuredHandlers.map((handler) => ({
            ...handler,
          })),
          scannedHandlers: item.scannedHandlers.map((handler) => ({
            ...handler,
          })),
        })),
      };
    },
  };
}
