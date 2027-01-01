import type {
  NitroBuildObservation,
  ViteModuleObservation,
  ViteObservationFailure,
  ViteObservationSnapshot,
  ViteTransformObservation,
} from "../vtypes/builders.js";
import type {
  ViteBuildResult,
  ViteBuildState,
  ViteWorkerCode,
} from "../vtypes/vite-build-runner.js";

function environment(value: unknown): boolean {
  return value === null || typeof value === "string";
}
function strings(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}
function transform(value: unknown): value is ViteTransformObservation {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "environment" in value &&
    environment(value.environment) &&
    "hash" in value &&
    typeof value.hash === "string" &&
    /^[a-f0-9]{64}$/.test(value.hash) &&
    "utf16Length" in value &&
    typeof value.utf16Length === "number" &&
    Number.isSafeInteger(value.utf16Length) &&
    value.utf16Length >= 0
  );
}
function moduleRecord(value: unknown): value is ViteModuleObservation {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "environment" in value &&
    environment(value.environment) &&
    "importedIds" in value &&
    strings(value.importedIds) &&
    "dynamicallyImportedIds" in value &&
    strings(value.dynamicallyImportedIds)
  );
}
function failure(value: unknown): value is ViteObservationFailure {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    (value.code === "VITE_OBSERVATION_FAILED" ||
      value.code === "NITRO_OBSERVATION_FAILED") &&
    "stage" in value &&
    (value.stage === "transform" ||
      value.stage === "moduleParsed" ||
      value.stage === "nitro-setup" ||
      value.stage === "nitro-build-before") &&
    "id" in value &&
    typeof value.id === "string" &&
    "cause" in value &&
    (value.cause === "Error" ||
      value.cause === "TypeError" ||
      value.cause === "RangeError" ||
      value.cause === "SyntaxError" ||
      value.cause === "ReferenceError" ||
      value.cause === "OtherError")
  );
}
function handlers(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        "route" in item &&
        typeof item.route === "string" &&
        "handler" in item &&
        typeof item.handler === "string",
    )
  );
}
function nitro(value: unknown): value is NitroBuildObservation {
  return (
    typeof value === "object" &&
    value !== null &&
    "stage" in value &&
    value.stage === "build:before" &&
    "rootDir" in value &&
    typeof value.rootDir === "string" &&
    "configuredHandlers" in value &&
    handlers(value.configuredHandlers) &&
    "scannedHandlers" in value &&
    handlers(value.scannedHandlers)
  );
}
function workerCode(value: unknown): value is ViteWorkerCode {
  return (
    value === "OK" ||
    value === "VITE_NOT_INSTALLED" ||
    value === "VITE_LOAD_FAILED" ||
    value === "VITE_BUILDER_UNSUPPORTED" ||
    value === "VITE_BUILD_FAILED" ||
    value === "VITE_OBSERVATION_ABORTED_BUILD"
  );
}
function buildState(value: unknown): value is ViteBuildState {
  return (
    value === "not-started" ||
    value === "succeeded" ||
    value === "failed" ||
    value === "aborted-by-observer" ||
    value === "unknown"
  );
}

/** Validate worker records at the process boundary without importing project values into the parent. */
export class ViteReportReader {
  private header: {
    code: ViteWorkerCode;
    build: ViteBuildState;
    viteVersion: string | null;
    runtime: "bun" | "node" | "other";
  } | null = null;
  private ended = false;
  private valid = true;
  private reportedOk: boolean | null = null;
  private transforms: ViteTransformObservation[] = [];
  private modules: ViteModuleObservation[] = [];
  private failures: ViteObservationFailure[] = [];
  private nitro: NitroBuildObservation[] = [];
  accept(line: string): void {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      this.valid = false;
      return;
    }
    if (
      typeof value !== "object" ||
      value === null ||
      !("kind" in value) ||
      typeof value.kind !== "string" ||
      this.ended
    ) {
      this.valid = false;
      return;
    }
    if (value.kind === "header") {
      if (
        this.header ||
        !("code" in value) ||
        !workerCode(value.code) ||
        !("build" in value) ||
        !buildState(value.build) ||
        !("viteVersion" in value) ||
        !(
          value.viteVersion === null ||
          (typeof value.viteVersion === "string" &&
            value.viteVersion.length <= 80 &&
            /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(value.viteVersion))
        ) ||
        !("runtime" in value) ||
        !(
          value.runtime === "bun" ||
          value.runtime === "node" ||
          value.runtime === "other"
        )
      ) {
        this.valid = false;
        return;
      }
      this.header = {
        code: value.code,
        build: value.build,
        viteVersion: value.viteVersion,
        runtime: value.runtime,
      };
      return;
    }
    if (!this.header) {
      this.valid = false;
      return;
    }
    if (value.kind === "end") {
      if (!("ok" in value) || typeof value.ok !== "boolean") {
        this.valid = false;
        return;
      }
      this.reportedOk = value.ok;
      this.ended = true;
      return;
    }
    if (!("value" in value)) {
      this.valid = false;
      return;
    }
    if (value.kind === "transform" && transform(value.value)) {
      const item = value.value;
      this.transforms.push({
        id: item.id,
        environment: item.environment,
        hash: item.hash,
        utf16Length: item.utf16Length,
      });
    } else if (value.kind === "module" && moduleRecord(value.value)) {
      const item = value.value;
      this.modules.push({
        id: item.id,
        environment: item.environment,
        importedIds: [...item.importedIds],
        dynamicallyImportedIds: [...item.dynamicallyImportedIds],
      });
    } else if (value.kind === "failure" && failure(value.value)) {
      const item = value.value;
      this.failures.push({
        code: item.code,
        stage: item.stage,
        id: item.id,
        cause: item.cause,
      });
    } else if (value.kind === "nitro" && nitro(value.value)) {
      const item = value.value;
      this.nitro.push({
        stage: item.stage,
        rootDir: item.rootDir,
        configuredHandlers: item.configuredHandlers.map((h) => ({
          route: h.route,
          handler: h.handler,
        })),
        scannedHandlers: item.scannedHandlers.map((h) => ({
          route: h.route,
          handler: h.handler,
        })),
      });
    } else this.valid = false;
  }
  finish(exitCode: number | null): ViteBuildResult {
    const header = this.header;
    const build = header?.build ?? "unknown";
    if (exitCode !== 0)
      return {
        ok: false,
        code: "VITE_WORKER_FAILED",
        build,
        observation: null,
      };
    if (
      !this.valid ||
      !header ||
      !this.ended ||
      this.reportedOk !== (this.failures.length === 0)
    )
      return {
        ok: false,
        code: "VITE_REPORT_INVALID",
        build,
        observation: null,
      };
    const expected: ViteBuildState =
      header.code === "OK"
        ? "succeeded"
        : header.code === "VITE_BUILD_FAILED"
          ? "failed"
          : header.code === "VITE_OBSERVATION_ABORTED_BUILD"
            ? "aborted-by-observer"
            : "not-started";
    if (build !== expected)
      return {
        ok: false,
        code: "VITE_REPORT_INVALID",
        build: "unknown",
        observation: null,
      };
    const observation: ViteObservationSnapshot = {
      ok: this.reportedOk,
      transforms: this.transforms,
      modules: this.modules,
      failures: this.failures,
      nitro: this.nitro,
    };
    if (header.code !== "OK")
      return { ok: false, code: header.code, build, observation };
    if (!observation.ok)
      return {
        ok: false,
        code: "VITE_OBSERVATION_INCOMPLETE",
        build: "succeeded",
        observation,
      };
    return {
      ok: true,
      build: "succeeded",
      viteVersion: header.viteVersion,
      runtime: header.runtime,
      observation,
      limitations: ["PROJECT_BUILD_SCRIPT_NOT_OBSERVED"],
    };
  }
}
