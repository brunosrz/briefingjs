import type { ViteObservationSnapshot } from "./builders.js";
export interface ViteBuildRequest {
  readonly root: string;
  readonly maxReportBytes: number;
  readonly failOnError?: boolean;
  readonly signal?: AbortSignal;
}
export type ViteBuildState =
  "not-started" | "succeeded" | "failed" | "aborted-by-observer" | "unknown";
export type ViteBuildError =
  | "VITE_PROJECT_INVALID"
  | "VITE_OPTIONS_INVALID"
  | "VITE_NOT_INSTALLED"
  | "VITE_LOAD_FAILED"
  | "VITE_BUILDER_UNSUPPORTED"
  | "VITE_BUILD_FAILED"
  | "VITE_OBSERVATION_ABORTED_BUILD"
  | "VITE_OBSERVATION_INCOMPLETE"
  | "VITE_WORKER_FAILED"
  | "VITE_REPORT_INVALID"
  | "VITE_REPORT_LIMIT"
  | "VITE_BUILD_CANCELLED";
export type ViteBuildResult =
  | {
      readonly ok: true;
      readonly build: "succeeded";
      readonly viteVersion: string | null;
      readonly runtime: "bun" | "node" | "other";
      readonly observation: ViteObservationSnapshot;
      readonly limitations: readonly ["PROJECT_BUILD_SCRIPT_NOT_OBSERVED"];
    }
  | {
      readonly ok: false;
      readonly code: ViteBuildError;
      readonly build: ViteBuildState;
      readonly observation: ViteObservationSnapshot | null;
    };
export type ViteWorkerCode =
  | "OK"
  | "VITE_NOT_INSTALLED"
  | "VITE_LOAD_FAILED"
  | "VITE_BUILDER_UNSUPPORTED"
  | "VITE_BUILD_FAILED"
  | "VITE_OBSERVATION_ABORTED_BUILD";
