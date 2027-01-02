export interface PrivateScreenshotRequest {
  readonly projectRoot: string;
  readonly maxPixels: number;
  readonly maxBytes: number;
  readonly timeoutMs: number;
}
export type PrivateScreenshotResult =
  | {
      readonly ok: true;
      readonly path: string;
      readonly visibility: "private-unreviewed";
      readonly scope: "full-page";
    }
  | {
      readonly ok: false;
      readonly code:
        | "SCREENSHOT_OPTIONS_INVALID"
        | "SCREENSHOT_PRIVATE_STORAGE_UNSUPPORTED"
        | "SCREENSHOT_PRIVATE_LOCATION_INVALID"
        | "SCREENSHOT_ROUTE_CHANGED"
        | "SCREENSHOT_MARKER_NOT_OBSERVED"
        | "SCREENSHOT_PIXEL_LIMIT"
        | "SCREENSHOT_BYTES_LIMIT"
        | "SCREENSHOT_LAYOUT_CHANGED"
        | "SCREENSHOT_CAPTURE_FAILED"
        | "SCREENSHOT_TIMEOUT"
        | "SCREENSHOT_CANCELLED"
        | "SCREENSHOT_STORAGE_FAILED"
        | "SCREENSHOT_CLEANUP_FAILED";
    };
