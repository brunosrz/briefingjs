import type { BrowserContext } from "playwright";
import type { AppRouteObservation, AppRouteRequest } from "./app-route.js";

interface AppServerCommon {
  readonly url: string;
  readonly statuses: readonly number[];
  readonly timeoutMs: number;
  readonly requestTimeoutMs: number;
  readonly pollMs: number;
  readonly signal?: AbortSignal;
}
export type AppServerRequest = AppServerCommon &
  (
    | { readonly kind: "attach" }
    | {
        readonly kind: "start";
        readonly command: string;
        readonly args: readonly string[];
        readonly cwd: string;
        readonly shutdownTimeoutMs: number;
      }
  );
export type AppServerCloseResult =
  | {
      readonly ok: true;
      readonly ownership: "external" | "owned";
      readonly processTree: "not-applicable" | "not-started" | "not-proven";
    }
  | {
      readonly ok: false;
      readonly ownership: "owned";
      readonly code: "APP_SERVER_STOP_FAILED";
      readonly processTree: "not-proven";
    };
export interface AppServerSession {
  readonly ownership: "external" | "owned";
  readonly status: number;
  readonly identity: "unverified";
  readonly authentication: "unverified";
  readonly observeRoute: (
    context: BrowserContext,
    request: AppRouteRequest,
  ) => Promise<AppRouteObservation>;
  readonly close: () => Promise<AppServerCloseResult>;
}
export type AppServerResult =
  | { readonly ok: true; readonly session: AppServerSession }
  | {
      readonly ok: false;
      readonly code:
        | "APP_SERVER_OPTIONS_INVALID"
        | "APP_SERVER_URL_INVALID"
        | "APP_SERVER_ADDRESS_IN_USE"
        | "APP_SERVER_SPAWN_FAILED"
        | "APP_SERVER_EXITED"
        | "APP_SERVER_TIMEOUT"
        | "APP_SERVER_CANCELLED";
      readonly cleanup?: AppServerCloseResult;
    };
