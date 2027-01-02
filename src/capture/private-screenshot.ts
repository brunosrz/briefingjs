import { lstat, mkdtemp, open, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import type { Page } from "playwright";
import type {
  PrivateScreenshotRequest,
  PrivateScreenshotResult,
} from "../vtypes/private-screenshot.js";

type Failure = Extract<PrivateScreenshotResult, { readonly ok: false }>;
type Image = { readonly ok: true; readonly bytes: Buffer } | Failure;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function within(root: string, child: string): boolean {
  const rel = relative(root, child);
  return (
    rel === "" ||
    (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))
  );
}
/** Save only in a private temporary directory. The result is not reviewed for publication. */
export async function savePrivateScreenshot(
  page: Page,
  target: URL,
  marker: string,
  signal: AbortSignal,
  request: PrivateScreenshotRequest,
): Promise<PrivateScreenshotResult> {
  if (
    !isAbsolute(request.projectRoot) ||
    !Number.isSafeInteger(request.maxPixels) ||
    request.maxPixels < 1 ||
    request.maxPixels > 20000000 ||
    !Number.isSafeInteger(request.maxBytes) ||
    request.maxBytes < 1 ||
    request.maxBytes > 64000000 ||
    !Number.isSafeInteger(request.timeoutMs) ||
    request.timeoutMs < 1 ||
    request.timeoutMs > 30000
  )
    return { ok: false, code: "SCREENSHOT_OPTIONS_INVALID" };
  if (process.platform === "win32" || typeof process.getuid !== "function")
    return { ok: false, code: "SCREENSHOT_PRIVATE_STORAGE_UNSUPPORTED" };
  if (signal.aborted) return { ok: false, code: "SCREENSHOT_CANCELLED" };
  const matches = (): boolean => {
    try {
      return new URL(page.url()).href === target.href;
    } catch {
      return false;
    }
  };
  if (!matches()) return { ok: false, code: "SCREENSHOT_ROUTE_CHANGED" };
  let cancel!: () => void;
  const interrupted = new Promise<Failure>((resolve) => {
    cancel = () => resolve({ ok: false, code: "SCREENSHOT_CANCELLED" });
  });
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Failure>((resolve) => {
    timer = setTimeout(
      () => resolve({ ok: false, code: "SCREENSHOT_TIMEOUT" }),
      request.timeoutMs,
    );
  });
  const capture = async (): Promise<Image> => {
    try {
      if (!(await page.locator(marker).first().isVisible()))
        return { ok: false, code: "SCREENSHOT_MARKER_NOT_OBSERVED" };
      const measure = () =>
        page.evaluate(() => ({
          width: Math.max(
            document.documentElement.scrollWidth,
            document.body?.scrollWidth ?? 0,
            window.innerWidth,
          ),
          height: Math.max(
            document.documentElement.scrollHeight,
            document.body?.scrollHeight ?? 0,
            window.innerHeight,
          ),
        }));
      const size = await measure();
      if (
        !Number.isSafeInteger(size.width) ||
        !Number.isSafeInteger(size.height) ||
        size.width < 1 ||
        size.height < 1 ||
        size.width > request.maxPixels / size.height
      )
        return { ok: false, code: "SCREENSHOT_PIXEL_LIMIT" };
      const bytes = await page.screenshot({
        type: "png",
        fullPage: true,
        clip: { x: 0, y: 0, width: size.width, height: size.height },
        scale: "css",
        timeout: request.timeoutMs,
      });
      if (!matches()) return { ok: false, code: "SCREENSHOT_ROUTE_CHANGED" };
      if (!(await page.locator(marker).first().isVisible()))
        return { ok: false, code: "SCREENSHOT_MARKER_NOT_OBSERVED" };
      const after = await measure();
      if (after.width !== size.width || after.height !== size.height)
        return { ok: false, code: "SCREENSHOT_LAYOUT_CHANGED" };
      if (bytes.byteLength > request.maxBytes)
        return { ok: false, code: "SCREENSHOT_BYTES_LIMIT" };
      if (
        bytes.byteLength < 24 ||
        !bytes.subarray(0, 8).equals(png) ||
        bytes.toString("ascii", 12, 16) !== "IHDR"
      )
        return { ok: false, code: "SCREENSHOT_CAPTURE_FAILED" };
      const width = bytes.readUInt32BE(16),
        height = bytes.readUInt32BE(20);
      if (!width || !height || width > request.maxPixels / height)
        return { ok: false, code: "SCREENSHOT_PIXEL_LIMIT" };
      if (width !== size.width || height !== size.height)
        return { ok: false, code: "SCREENSHOT_LAYOUT_CHANGED" };
      return { ok: true, bytes };
    } catch {
      return { ok: false, code: "SCREENSHOT_CAPTURE_FAILED" };
    }
  };
  const image = await Promise.race([capture(), interrupted, timeout]);
  if (timer) clearTimeout(timer);
  signal.removeEventListener("abort", cancel);
  if (!image.ok) return image;
  if (signal.aborted) return { ok: false, code: "SCREENSHOT_CANCELLED" };
  let directory: string | null = null;
  try {
    const project = await realpath(request.projectRoot),
      temp = await realpath(tmpdir());
    if (!(await stat(project)).isDirectory() || within(project, temp))
      return { ok: false, code: "SCREENSHOT_PRIVATE_LOCATION_INVALID" };
    directory = await mkdtemp(join(temp, "briefingjs-private-"));
    const dirInfo = await lstat(directory);
    if (
      !dirInfo.isDirectory() ||
      dirInfo.isSymbolicLink() ||
      (dirInfo.mode & 0o077) !== 0 ||
      dirInfo.uid !== process.getuid() ||
      within(project, directory)
    )
      throw Error("PRIVATE_DIRECTORY_INVALID");
    if (signal.aborted) throw Error("CANCELLED");
    const path = join(directory, "screen.png");
    const handle = await open(path, "wx", 0o600);
    try {
      const info = await handle.stat();
      if (
        !info.isFile() ||
        (info.mode & 0o077) !== 0 ||
        info.uid !== process.getuid()
      )
        throw Error("PRIVATE_FILE_INVALID");
      await handle.writeFile(image.bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (signal.aborted) throw Error("CANCELLED");
    if (!matches()) {
      await rm(directory, { recursive: true, force: true });
      return { ok: false, code: "SCREENSHOT_ROUTE_CHANGED" };
    }
    return {
      ok: true,
      path,
      visibility: "private-unreviewed",
      scope: "full-page",
    };
  } catch {
    if (directory) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch {
        return { ok: false, code: "SCREENSHOT_CLEANUP_FAILED" };
      }
    }
    return {
      ok: false,
      code: signal.aborted
        ? "SCREENSHOT_CANCELLED"
        : "SCREENSHOT_STORAGE_FAILED",
    };
  }
}
