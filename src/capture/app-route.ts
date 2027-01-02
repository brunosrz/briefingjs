import type { BrowserContext, Page } from "playwright";
import type {
  AppRouteObservation,
  AppRouteRequest,
} from "../vtypes/app-route.js";
import { savePrivateScreenshot } from "./private-screenshot.js";

type Failure = Extract<AppRouteObservation, { readonly ok: false }>;
/** Observe an explicitly selected route in the caller's browser context, without reading or seeding credentials. */
export async function observeAppRoute(
  context: BrowserContext,
  base: URL,
  request: AppRouteRequest,
  sessionSignal: AbortSignal,
): Promise<AppRouteObservation> {
  if (
    !Number.isSafeInteger(request.timeoutMs) ||
    request.timeoutMs <= 0 ||
    request.timeoutMs > 30000 ||
    !request.marker ||
    request.marker.length > 1024 ||
    !request.path.startsWith("/")
  )
    return { ok: false, code: "ROUTE_OPTIONS_INVALID" };
  let target: URL;
  try {
    target = new URL(request.path, base);
  } catch {
    return { ok: false, code: "ROUTE_URL_INVALID" };
  }
  if (target.origin !== base.origin || target.username || target.password)
    return { ok: false, code: "ROUTE_URL_INVALID" };
  if (request.signal?.aborted || sessionSignal.aborted)
    return { ok: false, code: "ROUTE_OBSERVATION_CANCELLED" };
  const state: { page: Page | null } = { page: null };
  let interrupted = false;
  let phase: "creating" | "navigating" | "marker" = "creating";
  let cancel!: () => void;
  const stop = new Promise<Failure>((resolve) => {
    cancel = () => {
      interrupted = true;
      resolve({ ok: false, code: "ROUTE_OBSERVATION_CANCELLED" });
    };
  });
  request.signal?.addEventListener("abort", cancel, { once: true });
  sessionSignal.addEventListener("abort", cancel, { once: true });
  if (request.signal?.aborted || sessionSignal.aborted) cancel();
  let timeoutResolve!: (value: Failure) => void;
  const timedOut = new Promise<Failure>((resolve) => {
    timeoutResolve = resolve;
  });
  const timer = setTimeout(() => {
    interrupted = true;
    let changed = false;
    try {
      changed =
        state.page !== null &&
        phase === "marker" &&
        new URL(state.page.url()).href !== target.href;
    } catch {
      changed = false;
    }
    timeoutResolve({
      ok: false,
      code: changed
        ? "ROUTE_URL_CHANGED"
        : phase === "marker"
          ? "ROUTE_MARKER_NOT_OBSERVED"
          : "ROUTE_NAVIGATION_TIMEOUT",
    });
  }, request.timeoutMs);
  const run = async (): Promise<AppRouteObservation> => {
    try {
      const created = await context.newPage();
      if (interrupted) {
        await created.close().catch(() => {});
        return { ok: false, code: "ROUTE_OBSERVATION_CANCELLED" };
      }
      state.page = created;
      phase = "navigating";
      const response = await created.goto(target.href, {
        waitUntil: "domcontentloaded",
        timeout: request.timeoutMs,
      });
      if (new URL(created.url()).href !== target.href)
        return { ok: false, code: "ROUTE_URL_CHANGED" };
      const status = response?.status();
      if (status === undefined || status < 200 || status >= 300)
        return { ok: false, code: "ROUTE_HTTP_STATUS_REJECTED" };
      phase = "marker";
      await created
        .locator(request.marker)
        .first()
        .waitFor({ state: "visible", timeout: request.timeoutMs });
      if (new URL(created.url()).href !== target.href)
        return { ok: false, code: "ROUTE_URL_CHANGED" };
      return {
        ok: true,
        page: created,
        capturePrivateScreenshot: (options) =>
          savePrivateScreenshot(
            created,
            target,
            request.marker,
            sessionSignal,
            options,
          ),
        evidence: {
          httpStatus: status,
          route: "url-and-marker-observed",
          authentication: "unverified",
        },
      };
    } catch {
      if (phase === "marker" && state.page) {
        try {
          if (new URL(state.page.url()).href !== target.href)
            return { ok: false, code: "ROUTE_URL_CHANGED" };
        } catch {
          /* no valid navigation observed */
        }
        return { ok: false, code: "ROUTE_MARKER_NOT_OBSERVED" };
      }
      return { ok: false, code: "ROUTE_NAVIGATION_FAILED" };
    }
  };
  const result = await Promise.race([run(), stop, timedOut]);
  clearTimeout(timer);
  request.signal?.removeEventListener("abort", cancel);
  sessionSignal.removeEventListener("abort", cancel);
  if (!result.ok && state.page) {
    let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
    const closed = await Promise.race([
      state.page.close().then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        cleanupTimer = setTimeout(() => resolve(false), 2000);
      }),
    ]);
    if (cleanupTimer) clearTimeout(cleanupTimer);
    if (!closed) return { ok: false, code: "ROUTE_CLEANUP_FAILED" };
  }
  if (!result.ok && !state.page && interrupted && phase === "creating")
    return { ...result, cleanup: "not-proven" };
  return result;
}
