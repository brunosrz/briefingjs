import { type ChildProcess, spawn } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import type {
  ViteBuildRequest,
  ViteBuildResult,
} from "../vtypes/vite-build-runner.js";
import { ViteReportReader } from "./vite-report.js";

/** Run the project's Vite entry in its own cwd; extra package-script steps are not observed. */
export async function runObservedViteBuild(
  request: ViteBuildRequest,
): Promise<ViteBuildResult> {
  if (
    !Number.isSafeInteger(request.maxReportBytes) ||
    request.maxReportBytes <= 0 ||
    request.maxReportBytes > 64 * 1024 * 1024
  )
    return {
      ok: false,
      code: "VITE_OPTIONS_INVALID",
      build: "not-started",
      observation: null,
    };
  if (request.signal?.aborted)
    return {
      ok: false,
      code: "VITE_BUILD_CANCELLED",
      build: "not-started",
      observation: null,
    };
  let root: string;
  try {
    root = realpathSync(request.root);
    if (!statSync(root).isDirectory())
      return {
        ok: false,
        code: "VITE_PROJECT_INVALID",
        build: "not-started",
        observation: null,
      };
  } catch {
    return {
      ok: false,
      code: "VITE_PROJECT_INVALID",
      build: "not-started",
      observation: null,
    };
  }
  const extension = import.meta.url.endsWith(".ts") ? ".ts" : ".js";
  const worker = fileURLToPath(
    new URL(`./vite-build-worker${extension}`, import.meta.url),
  );
  return await new Promise<ViteBuildResult>((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(
        process.execPath,
        [worker, request.failOnError ? "1" : "0"],
        {
          cwd: root,
          detached: process.platform !== "win32",
          stdio: ["inherit", "pipe", "inherit", "pipe"],
        },
      );
    } catch {
      resolve({
        ok: false,
        code: "VITE_WORKER_FAILED",
        build: "not-started",
        observation: null,
      });
      return;
    }
    child.stdout?.pipe(process.stderr, { end: false });
    const report = child.stdio[3];
    const reader = new ViteReportReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let buffer = "",
      bytes = 0,
      invalid = false,
      tooLarge = false,
      cancelled = false,
      settled = false,
      spawnError = false;
    let forceTimer: ReturnType<typeof setTimeout> | null = null;
    function stop(signal: NodeJS.Signals): void {
      try {
        if (process.platform === "win32") child.kill(signal);
        else if (child.pid !== undefined) process.kill(-child.pid, signal);
      } catch {
        /* Exit is checked by close. */
      }
    }
    const abort = () => {
      if (cancelled) return;
      cancelled = true;
      stop("SIGTERM");
      forceTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null)
          stop("SIGKILL");
      }, 2000);
    };
    request.signal?.addEventListener("abort", abort, { once: true });
    if (request.signal?.aborted) abort();
    if (report instanceof Readable) {
      report.on("data", (chunk: unknown) => {
        if (tooLarge || invalid) return;
        if (!(chunk instanceof Uint8Array)) {
          invalid = true;
          return;
        }
        bytes += chunk.byteLength;
        if (bytes > request.maxReportBytes) {
          tooLarge = true;
          buffer = "";
          return;
        }
        try {
          buffer += decoder.decode(chunk, { stream: true });
        } catch {
          invalid = true;
          return;
        }
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          reader.accept(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
      });
      report.on("error", () => {
        invalid = true;
      });
    } else invalid = true;
    child.on("error", () => {
      spawnError = true;
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      request.signal?.removeEventListener("abort", abort);
      if (forceTimer) clearTimeout(forceTimer);
      if (cancelled) {
        resolve({
          ok: false,
          code: "VITE_BUILD_CANCELLED",
          build: "unknown",
          observation: null,
        });
        return;
      }
      if (spawnError) {
        resolve({
          ok: false,
          code: "VITE_WORKER_FAILED",
          build: "not-started",
          observation: null,
        });
        return;
      }
      if (tooLarge) {
        resolve({
          ok: false,
          code: "VITE_REPORT_LIMIT",
          build: "unknown",
          observation: null,
        });
        return;
      }
      try {
        buffer += decoder.decode();
      } catch {
        invalid = true;
      }
      if (invalid || buffer.length) {
        resolve({
          ok: false,
          code: "VITE_REPORT_INVALID",
          build: "unknown",
          observation: null,
        });
        return;
      }
      resolve(reader.finish(code));
    });
  });
}
