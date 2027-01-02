import { afterAll, beforeAll, expect, test } from "bun:test";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { openAppServer } from "../src/capture/app-server.ts";

let server, browser, origin;
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/denied") {
      res.writeHead(403, { "content-type": "text/html" });
      res.end('<main data-route="private">Denied</main>');
      return;
    }
    if (req.url?.startsWith("/private")) {
      if (!req.headers.cookie?.includes("session=ok")) {
        res.writeHead(302, { location: "/login?private=secret" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        '<main data-route="private" style="height: 1800px">Private</main>',
      );
      return;
    }
    if (req.url === "/spa") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end('<script>location.replace("/login?private=secret")</script>');
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<main data-route="login">Login</main>');
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
});
async function session() {
  return await openAppServer({
    kind: "attach",
    url: origin,
    statuses: [200],
    timeoutMs: 1500,
    requestTimeoutMs: 500,
    pollMs: 20,
  });
}
const request = {
  path: "/private",
  marker: '[data-route="private"]',
  timeoutMs: 3000,
};
test("usa o contexto autenticado emprestado e só afirma a evidência do marcador", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    await context.addCookies([{ name: "session", value: "ok", url: origin }]);
    const result = await app.session.observeRoute(context, request);
    expect(result.ok).toBe(true);
    expect(result.evidence).toEqual({
      httpStatus: 200,
      route: "url-and-marker-observed",
      authentication: "unverified",
    });
    expect(await result.page.locator(request.marker).count()).toBe(1);
    await result.page.close();
    expect(
      (await context.cookies()).find((x) => x.name === "session").value,
    ).toBe("ok");
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("redirecionamento HTTP e cliente não viram página protegida nem vazam URL", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    for (const path of ["/private", "/spa"]) {
      const result = await app.session.observeRoute(context, {
        ...request,
        path,
        timeoutMs: 600,
      });
      expect(result).toMatchObject({ ok: false, code: "ROUTE_URL_CHANGED" });
      expect(JSON.stringify(result)).not.toContain("secret");
      expect(context.pages()).toHaveLength(0);
    }
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("bloqueia destino de outra origem e não usa sessão encerrada", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    expect(
      await app.session.observeRoute(context, {
        ...request,
        path: "//example.com/private",
      }),
    ).toMatchObject({ ok: false, code: "ROUTE_URL_INVALID" });
    await app.session.close();
    expect(await app.session.observeRoute(context, request)).toMatchObject({
      ok: false,
      code: "APP_SERVER_SESSION_CLOSED",
    });
    expect(context.pages()).toHaveLength(0);
  } finally {
    await context.close();
  }
});
test("sem marcador não afirma identidade e não fecha o contexto emprestado", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    const result = await app.session.observeRoute(context, {
      path: "/login",
      marker: '[data-route="private"]',
      timeoutMs: 300,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "ROUTE_MARKER_NOT_OBSERVED",
    });
    expect(context.pages()).toHaveLength(0);
    const page = await context.newPage();
    await page.close();
  } finally {
    await app.session.close();
    await context.close();
  }
});

test("cancelar observação ou fechar servidor encerra só a página criada", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    const pending = app.session.observeRoute(context, {
      path: "/login",
      marker: '[data-never="yes"]',
      timeoutMs: 5000,
    });
    const deadline = Date.now() + 2000;
    while (!context.pages().length && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 10));
    expect(context.pages()).toHaveLength(1);
    await app.session.close();
    expect(await pending).toMatchObject({
      ok: false,
      code: "ROUTE_OBSERVATION_CANCELLED",
    });
    expect(context.pages()).toHaveLength(0);
    const existing = await context.newPage();
    await existing.close();
  } finally {
    await context.close();
  }
});
test("cancelamento antes de abrir não toca no navegador", async () => {
  const context = await browser.newContext();
  const app = await session();
  const abort = new AbortController();
  abort.abort();
  try {
    expect(
      await app.session.observeRoute(context, {
        ...request,
        signal: abort.signal,
      }),
    ).toMatchObject({ ok: false, code: "ROUTE_OBSERVATION_CANCELLED" });
    expect(context.pages()).toHaveLength(0);
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("status proibido não vira sucesso mesmo com marcador presente", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    expect(
      await app.session.observeRoute(context, { ...request, path: "/denied" }),
    ).toMatchObject({ ok: false, code: "ROUTE_HTTP_STATUS_REJECTED" });
    expect(context.pages()).toHaveLength(0);
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("página criada depois do timeout é fechada sem atingir o contexto emprestado", async () => {
  const context = await browser.newContext();
  const app = await session();
  const delayed = {
    newPage: async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return context.newPage();
    },
  };
  try {
    expect(
      await app.session.observeRoute(delayed, { ...request, timeoutMs: 40 }),
    ).toMatchObject({
      ok: false,
      code: "ROUTE_NAVIGATION_TIMEOUT",
      cleanup: "not-proven",
    });
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(context.pages()).toHaveLength(0);
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("falha de limpeza é explícita e não divulga exceção", async () => {
  const app = await session();
  const context = {
    newPage: async () => ({
      goto: async () => {
        throw Error("secret");
      },
      close: async () => {
        throw Error("secret");
      },
    }),
  };
  try {
    const result = await app.session.observeRoute(context, request);
    expect(result).toMatchObject({ ok: false, code: "ROUTE_CLEANUP_FAILED" });
    expect(JSON.stringify(result)).not.toContain("secret");
  } finally {
    await app.session.close();
  }
});

test("salva screenshot privado antes dos gates e mantém arquivo após falha não relacionada", async () => {
  const { readFileSync, statSync, rmSync, existsSync } = await import(
    "node:fs"
  );
  const { dirname } = await import("node:path");
  const context = await browser.newContext({
    viewport: { width: 390, height: 600 },
  });
  const app = await session();
  let dir;
  try {
    await context.addCookies([{ name: "session", value: "ok", url: origin }]);
    const observed = await app.session.observeRoute(context, request);
    expect(observed.ok).toBe(true);
    const saved = await observed.capturePrivateScreenshot({
      projectRoot: process.cwd(),
      maxPixels: 2000000,
      maxBytes: 4000000,
      timeoutMs: 3000,
    });
    if (saved.ok) dir = dirname(saved.path);
    expect(saved.ok).toBe(true);
    expect(saved.visibility).toBe("private-unreviewed");
    expect(saved.path.startsWith(`${process.cwd()}/`)).toBe(false);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(saved.path).mode & 0o777).toBe(0o600);
    expect(readFileSync(saved.path).subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect(readFileSync(saved.path).readUInt32BE(20)).toBeGreaterThan(600);
    const { planSourcePages } = await import("../src/core/source-page-plan.ts");
    const gate = planSourcePages({
      graph: {
        ok: true,
        modules: [],
        stylesheets: [],
        edges: [],
        limitations: [],
      },
      routes: [],
      layouts: [],
      composition: {
        components: [],
        uses: [],
        externalReferences: [],
        routeSlots: [],
        order: [],
        limitations: [],
      },
    });
    expect(gate.ok).toBe(false);
    expect(gate.diagnostics).toContainEqual(
      expect.objectContaining({ code: "NO_CONCRETE_ROUTES" }),
    );
    await observed.page.close();
    await app.session.close();
    expect(existsSync(saved.path)).toBe(true);
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
    await context.close();
  }
});
test("não captura rota redirecionada após observação e não expõe URL", async () => {
  const context = await browser.newContext();
  const app = await session();
  try {
    await context.addCookies([{ name: "session", value: "ok", url: origin }]);
    const observed = await app.session.observeRoute(context, request);
    await observed.page.goto(`${origin}/login?token=secret`);
    const result = await observed.capturePrivateScreenshot({
      projectRoot: process.cwd(),
      maxPixels: 2000000,
      maxBytes: 4000000,
      timeoutMs: 3000,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "SCREENSHOT_ROUTE_CHANGED",
    });
    expect(JSON.stringify(result)).not.toContain("secret");
    await observed.page.close();
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("nega screenshot acima dos limites sem entregar arquivo", async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 600 },
  });
  const app = await session();
  try {
    await context.addCookies([{ name: "session", value: "ok", url: origin }]);
    const observed = await app.session.observeRoute(context, request);
    const result = await observed.capturePrivateScreenshot({
      projectRoot: process.cwd(),
      maxPixels: 100,
      maxBytes: 4000000,
      timeoutMs: 3000,
    });
    expect(result).toMatchObject({ ok: false, code: "SCREENSHOT_PIXEL_LIMIT" });
    expect(result.path).toBeUndefined();
    await observed.page.close();
  } finally {
    await app.session.close();
    await context.close();
  }
});
test("não grava em pasta temporária dentro do projeto nem entrega PNG acima do limite", async () => {
  const { tmpdir } = await import("node:os");
  const context = await browser.newContext({
    viewport: { width: 390, height: 600 },
  });
  const app = await session();
  try {
    await context.addCookies([{ name: "session", value: "ok", url: origin }]);
    const observed = await app.session.observeRoute(context, request);
    const settings = {
      projectRoot: tmpdir(),
      maxPixels: 2000000,
      maxBytes: 4000000,
      timeoutMs: 3000,
    };
    expect(await observed.capturePrivateScreenshot(settings)).toMatchObject({
      ok: false,
      code: "SCREENSHOT_PRIVATE_LOCATION_INVALID",
    });
    expect(
      await observed.capturePrivateScreenshot({
        ...settings,
        projectRoot: process.cwd(),
        maxBytes: 16,
      }),
    ).toMatchObject({ ok: false, code: "SCREENSHOT_BYTES_LIMIT" });
    await observed.page.close();
  } finally {
    await app.session.close();
    await context.close();
  }
});
