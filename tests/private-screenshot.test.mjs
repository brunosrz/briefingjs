import { expect, test } from "bun:test";
import { savePrivateScreenshot } from "../src/capture/private-screenshot.ts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNQAAAABJRU5ErkJggg==",
  "base64",
);
test("mudança de dimensão durante a captura não gera screenshot parcial disfarçado", async () => {
  let reads = 0;
  const page = {
    url: () => "http://app.test/a",
    locator: () => ({ first: () => ({ isVisible: async () => true }) }),
    evaluate: async () =>
      reads++ ? { width: 100, height: 300 } : { width: 100, height: 200 },
    screenshot: async () => png,
  };
  const result = await savePrivateScreenshot(
    page,
    new URL("http://app.test/a"),
    "main",
    new AbortController().signal,
    {
      projectRoot: process.cwd(),
      maxPixels: 100000,
      maxBytes: 100000,
      timeoutMs: 1000,
    },
  );
  if (result.ok) {
    const { rmSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    rmSync(dirname(result.path), { recursive: true, force: true });
  }
  expect(result).toMatchObject({
    ok: false,
    code: "SCREENSHOT_LAYOUT_CHANGED",
  });
  expect(result.path).toBeUndefined();
});
test("timeout e cancelamento não gravam screenshot nem expõem exceções", async () => {
  const page = {
    url: () => "http://app.test/a",
    locator: () => ({ first: () => ({ isVisible: async () => true }) }),
    evaluate: async () => ({ width: 100, height: 200 }),
    screenshot: async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return png;
    },
  };
  const request = {
    projectRoot: process.cwd(),
    maxPixels: 100000,
    maxBytes: 100000,
    timeoutMs: 20,
  };
  const timed = await savePrivateScreenshot(
    page,
    new URL("http://app.test/a"),
    "main",
    new AbortController().signal,
    request,
  );
  expect(timed).toMatchObject({ ok: false, code: "SCREENSHOT_TIMEOUT" });
  expect(timed.path).toBeUndefined();
  const abort = new AbortController();
  abort.abort();
  expect(
    await savePrivateScreenshot(
      page,
      new URL("http://app.test/a"),
      "main",
      abort.signal,
      request,
    ),
  ).toMatchObject({ ok: false, code: "SCREENSHOT_CANCELLED" });
});
