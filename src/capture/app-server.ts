import { type ChildProcess, spawn } from "node:child_process";
import { isAbsolute } from "node:path";
import { performance } from "node:perf_hooks";
import type {
  AppServerCloseResult,
  AppServerRequest,
  AppServerResult,
} from "../vtypes/app-server.js";
import { observeAppRoute } from "./app-route.js";

async function probe(
  url: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<number | null> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) return null;
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(cancel, timeoutMs);
  try {
    const result = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
    });
    await result.body?.cancel();
    return result.status;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
async function delay(
  ms: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
    if (signal?.aborted) finish();
  });
}
function exited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}
async function waitExit(
  child: ChildProcess,
  timeoutMs: number,
): Promise<boolean> {
  if (exited(child)) return true;
  return new Promise<boolean>((resolve) => {
    const done = () => finish(true);
    const timer = setTimeout(() => finish(exited(child)), timeoutMs);
    function finish(value: boolean): void {
      clearTimeout(timer);
      child.removeListener("exit", done);
      resolve(value);
    }
    child.once("exit", done);
    if (exited(child)) finish(true);
  });
}
function termination(
  child: ChildProcess,
  timeoutMs: number,
): () => Promise<AppServerCloseResult> {
  let pending: Promise<AppServerCloseResult> | null = null;
  return () => {
    if (pending) return pending;
    pending = (async (): Promise<AppServerCloseResult> => {
      if (child.pid === undefined)
        return { ok: true, ownership: "owned", processTree: "not-started" };
      if (exited(child))
        return { ok: true, ownership: "owned", processTree: "not-proven" };
      function send(signal: NodeJS.Signals): void {
        try {
          if (process.platform === "win32") child.kill(signal);
          else if (child.pid !== undefined) process.kill(-child.pid, signal);
        } catch {
          /* Exit is checked separately. */
        }
      }
      send("SIGTERM");
      if (!(await waitExit(child, timeoutMs))) {
        send("SIGKILL");
        if (!(await waitExit(child, timeoutMs)))
          return {
            ok: false,
            ownership: "owned",
            code: "APP_SERVER_STOP_FAILED",
            processTree: "not-proven",
          };
      }
      return { ok: true, ownership: "owned", processTree: "not-proven" };
    })();
    return pending;
  };
}

/** Reach the application's own server; HTTP readiness does not prove identity, session or route content. */
export async function openAppServer(
  request: AppServerRequest,
): Promise<AppServerResult> {
  const timing = [request.timeoutMs, request.requestTimeoutMs, request.pollMs];
  if (
    !timing.every(
      (value) => Number.isSafeInteger(value) && value > 0 && value <= 300000,
    ) ||
    !request.statuses.length ||
    !request.statuses.every(
      (status) => Number.isInteger(status) && status >= 100 && status <= 599,
    ) ||
    (request.kind === "start" &&
      (!request.command ||
        !isAbsolute(request.cwd) ||
        !Number.isSafeInteger(request.shutdownTimeoutMs) ||
        request.shutdownTimeoutMs <= 0 ||
        request.shutdownTimeoutMs > 30000))
  )
    return { ok: false, code: "APP_SERVER_OPTIONS_INVALID" };
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return { ok: false, code: "APP_SERVER_URL_INVALID" };
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return { ok: false, code: "APP_SERVER_URL_INVALID" };
  if (request.signal?.aborted)
    return { ok: false, code: "APP_SERVER_CANCELLED" };
  const started = performance.now();
  let child: ChildProcess | null = null;
  let spawnFailed = false;
  if (request.kind === "start") {
    const initial = await probe(
      url.href,
      Math.min(request.requestTimeoutMs, request.timeoutMs),
      request.signal,
    );
    if (request.signal?.aborted)
      return { ok: false, code: "APP_SERVER_CANCELLED" };
    if (initial !== null)
      return { ok: false, code: "APP_SERVER_ADDRESS_IN_USE" };
    if (performance.now() - started >= request.timeoutMs)
      return { ok: false, code: "APP_SERVER_TIMEOUT" };
    try {
      child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        shell: false,
        detached: process.platform !== "win32",
        stdio: "ignore",
      });
      child.on("error", () => {
        spawnFailed = true;
      });
    } catch {
      return { ok: false, code: "APP_SERVER_SPAWN_FAILED" };
    }
  }
  const close =
    request.kind === "start" && child
      ? termination(child, request.shutdownTimeoutMs)
      : async (): Promise<AppServerCloseResult> => ({
          ok: true,
          ownership: "external",
          processTree: "not-applicable",
        });
  async function failure(
    code:
      | "APP_SERVER_CANCELLED"
      | "APP_SERVER_SPAWN_FAILED"
      | "APP_SERVER_EXITED"
      | "APP_SERVER_TIMEOUT",
  ): Promise<AppServerResult> {
    return child
      ? { ok: false, code, cleanup: await close() }
      : { ok: false, code };
  }
  while (true) {
    if (request.signal?.aborted) return failure("APP_SERVER_CANCELLED");
    if (spawnFailed) return failure("APP_SERVER_SPAWN_FAILED");
    if (child && exited(child)) return failure("APP_SERVER_EXITED");
    const remaining = request.timeoutMs - (performance.now() - started);
    if (remaining <= 0) return failure("APP_SERVER_TIMEOUT");
    const status = await probe(
      url.href,
      Math.max(1, Math.min(request.requestTimeoutMs, remaining)),
      request.signal,
    );
    if (request.signal?.aborted) return failure("APP_SERVER_CANCELLED");
    if (spawnFailed) return failure("APP_SERVER_SPAWN_FAILED");
    if (child && exited(child)) return failure("APP_SERVER_EXITED");
    if (status !== null && request.statuses.includes(status)) {
      const routeController = new AbortController();
      let closed = false;
      const onAbort = () => {
        void sessionClose();
      };
      const sessionClose = (): Promise<AppServerCloseResult> => {
        closed = true;
        routeController.abort();
        request.signal?.removeEventListener("abort", onAbort);
        return close();
      };
      if (child && request.signal) {
        request.signal.addEventListener("abort", onAbort, { once: true });
        if (request.signal.aborted) {
          await sessionClose();
          return failure("APP_SERVER_CANCELLED");
        }
      }
      return {
        ok: true,
        session: {
          ownership: child ? "owned" : "external",
          status,
          identity: "unverified",
          authentication: "unverified",
          observeRoute: (context, route) =>
            closed
              ? Promise.resolve({
                  ok: false,
                  code: "APP_SERVER_SESSION_CLOSED",
                })
              : observeAppRoute(context, url, route, routeController.signal),
          close: sessionClose,
        },
      };
    }
    const left = request.timeoutMs - (performance.now() - started);
    if (left > 0) await delay(Math.min(request.pollMs, left), request.signal);
  }
}
