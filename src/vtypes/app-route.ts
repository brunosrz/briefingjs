import type { Page } from "playwright";
import type {
  PrivateScreenshotRequest,
  PrivateScreenshotResult,
} from "./private-screenshot.js";

export interface AppRouteRequest {
  readonly path: string;
  readonly marker: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}
export type AppRouteObservation =
  | {
      readonly ok: true;
      readonly page: Page;
      readonly capturePrivateScreenshot: (
        request: PrivateScreenshotRequest,
      ) => Promise<PrivateScreenshotResult>;
      readonly evidence: {
        readonly httpStatus: number;
        readonly route: "url-and-marker-observed";
        readonly authentication: "unverified";
      };
    }
  | {
      readonly ok: false;
      readonly code:
        | "APP_SERVER_SESSION_CLOSED"
        | "ROUTE_OPTIONS_INVALID"
        | "ROUTE_URL_INVALID"
        | "ROUTE_NAVIGATION_FAILED"
        | "ROUTE_NAVIGATION_TIMEOUT"
        | "ROUTE_HTTP_STATUS_REJECTED"
        | "ROUTE_URL_CHANGED"
        | "ROUTE_MARKER_NOT_OBSERVED"
        | "ROUTE_OBSERVATION_CANCELLED"
        | "ROUTE_CLEANUP_FAILED";
      readonly cleanup?: "not-proven";
    };
