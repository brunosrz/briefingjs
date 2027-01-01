import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppServer } from "../src/capture/app-server.ts";

const common = {
  statuses: [200, 204],
  timeoutMs: 3000,
  requestTimeoutMs: 300,
  pollMs: 30,
};
async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}
async function freePort() {
  const server = createTcpServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

test("anexa servidor existente sem encerrá-lo nem afirmar identidade ou sessão", async () => {
  const server = createHttpServer((_req, res) => {
    res.statusCode = 204;
    res.end();
  });
  const port = await listen(server);
  try {
    const opened = await openAppServer({
      kind: "attach",
      url: `http://127.0.0.1:${port}/`,
      ...common,
    });
    expect(opened.ok).toBe(true);
    expect(opened.session).toMatchObject({
      ownership: "external",
      status: 204,
      identity: "unverified",
      authentication: "unverified",
    });
    expect(await opened.session.close()).toMatchObject({
      ok: true,
      ownership: "external",
    });
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(204);
  } finally {
    await closeServer(server);
  }
});

test("inicia comando explícito do app e encerra somente processo próprio", async () => {
  const port = await freePort();
  const opened = await openAppServer({
    kind: "start",
    url: `http://127.0.0.1:${port}/`,
    ...common,
    command: process.execPath,
    args: [
      "-e",
      `require('node:http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')`,
    ],
    cwd: process.cwd(),
    shutdownTimeoutMs: 1000,
  });
  expect(opened.ok).toBe(true);
  try {
    expect(opened.session).toMatchObject({
      ownership: "owned",
      status: 200,
      identity: "unverified",
      authentication: "unverified",
    });
  } finally {
    expect(await opened.session.close()).toMatchObject({
      ok: true,
      ownership: "owned",
    });
  }
  expect(await opened.session.close()).toMatchObject({
    ok: true,
    ownership: "owned",
  });
});

test("não inicia outro processo se endereço já responde", async () => {
  const server = createHttpServer((_req, res) => {
    res.statusCode = 404;
    res.end();
  });
  const port = await listen(server);
  const dir = mkdtempSync(join(tmpdir(), "briefing-server-"));
  const marker = join(dir, "spawned");
  try {
    const result = await openAppServer({
      kind: "start",
      url: `http://127.0.0.1:${port}/`,
      ...common,
      command: process.execPath,
      args: [
        "-e",
        `require('node:fs').writeFileSync(${JSON.stringify(marker)},'x')`,
      ],
      cwd: dir,
      shutdownTimeoutMs: 1000,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "APP_SERVER_ADDRESS_IN_USE",
    });
    expect(existsSync(marker)).toBe(false);
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404);
  } finally {
    await closeServer(server);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("falha ou expiração encerra processo próprio sem publicar logs ou credenciais", async () => {
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), "briefing-server-"));
  const marker = join(dir, "pid");
  try {
    const result = await openAppServer({
      kind: "start",
      url: `http://127.0.0.1:${port}/`,
      ...common,
      timeoutMs: 500,
      command: process.execPath,
      args: [
        "-e",
        `require('node:fs').writeFileSync(${JSON.stringify(marker)},String(process.pid));process.stderr.write('SENSITIVE-TOKEN');setInterval(()=>{},1000)`,
      ],
      cwd: dir,
      shutdownTimeoutMs: 1000,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "APP_SERVER_TIMEOUT",
      cleanup: { ok: true },
    });
    expect(JSON.stringify(result)).not.toContain("SENSITIVE-TOKEN");
    const pid = Number(readFileSync(marker, "utf8"));
    expect(() => process.kill(pid, 0)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejeita URL com credenciais antes de iniciar o comando", async () => {
  const result = await openAppServer({
    kind: "start",
    url: "http://user:secret@localhost:3000/",
    ...common,
    command: "does-not-exist",
    args: [],
    cwd: process.cwd(),
    shutdownTimeoutMs: 1000,
  });
  expect(result).toMatchObject({ ok: false, code: "APP_SERVER_URL_INVALID" });
  expect(JSON.stringify(result)).not.toContain("secret");
});

test("cancelamento interrompe espera e encerra processo iniciado", async () => {
  const port = await freePort(),
    dir = mkdtempSync(join(tmpdir(), "briefing-cancel-")),
    marker = join(dir, "pid"),
    controller = new AbortController();
  try {
    const pending = openAppServer({
      kind: "start",
      url: `http://127.0.0.1:${port}/`,
      ...common,
      signal: controller.signal,
      command: process.execPath,
      args: [
        "-e",
        `require('node:fs').writeFileSync(${JSON.stringify(marker)},String(process.pid));setInterval(()=>{},1000)`,
      ],
      cwd: dir,
      shutdownTimeoutMs: 1000,
    });
    const deadline = Date.now() + 1500;
    while (!existsSync(marker) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    expect(existsSync(marker)).toBe(true);
    controller.abort();
    const result = await pending;
    expect(result).toMatchObject({
      ok: false,
      code: "APP_SERVER_CANCELLED",
      cleanup: { ok: true },
    });
    expect(() =>
      process.kill(Number(readFileSync(marker, "utf8")), 0),
    ).toThrow();
  } finally {
    controller.abort();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("falha de spawn é declarada sem tentar encerrar servidor externo", async () => {
  const port = await freePort();
  const result = await openAppServer({
    kind: "start",
    url: `http://127.0.0.1:${port}/`,
    ...common,
    command: "/caminho/inexistente/briefing-server",
    args: [],
    cwd: process.cwd(),
    shutdownTimeoutMs: 1000,
  });
  expect(result).toMatchObject({
    ok: false,
    code: "APP_SERVER_SPAWN_FAILED",
    cleanup: { ok: true, processTree: "not-started" },
  });
});

test("verifica apenas resposta do endereço solicitado sem seguir redirecionamento", async () => {
  let hits = 0;
  const target = createHttpServer((_req, res) => {
    hits++;
    res.end("target");
  });
  const targetPort = await listen(target);
  const redirect = createHttpServer((_req, res) => {
    res.statusCode = 302;
    res.setHeader("Location", `http://127.0.0.1:${targetPort}/`);
    res.end();
  });
  const port = await listen(redirect);
  try {
    const result = await openAppServer({
      kind: "attach",
      url: `http://127.0.0.1:${port}/`,
      ...common,
      statuses: [302],
    });
    expect(result.ok).toBe(true);
    expect(result.session.status).toBe(302);
    expect(hits).toBe(0);
    await result.session.close();
  } finally {
    await closeServer(redirect);
    await closeServer(target);
  }
});

test("status não autorizado não se torna prontidão e limita opções inválidas", async () => {
  const server = createHttpServer((_req, res) => {
    res.statusCode = 401;
    res.end();
  });
  const port = await listen(server);
  try {
    expect(
      await openAppServer({
        kind: "attach",
        url: `http://127.0.0.1:${port}/`,
        ...common,
        statuses: [200],
        timeoutMs: 100,
      }),
    ).toMatchObject({ ok: false, code: "APP_SERVER_TIMEOUT" });
    expect(
      await openAppServer({
        kind: "attach",
        url: `http://127.0.0.1:${port}/`,
        ...common,
        statuses: [],
      }),
    ).toMatchObject({ ok: false, code: "APP_SERVER_OPTIONS_INVALID" });
  } finally {
    await closeServer(server);
  }
});

test("CLI verifica somente resposta HTTP do servidor existente", async () => {
  const { spawn } = await import("node:child_process");
  const server = createHttpServer((_req, res) => {
    res.statusCode = 401;
    res.end();
  });
  const port = await listen(server);
  try {
    const child = spawn(
      process.execPath,
      [
        join(process.cwd(), "src/cli/index.ts"),
        "probe-app",
        `http://127.0.0.1:${port}/`,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    expect(code).toBe(0);
    expect(JSON.parse(output)).toMatchObject({
      status: "responding",
      httpStatus: 401,
      identity: "unverified",
      authentication: "unverified",
    });
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(401);
  } finally {
    await closeServer(server);
  }
});

if (process.platform === "linux")
  test("sinaliza o grupo do processo iniciado, incluindo filho que herda o grupo", async () => {
    const port = await freePort(),
      dir = mkdtempSync(join(tmpdir(), "briefing-group-")),
      marker = join(dir, "pid");
    const script = `const c=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});require('node:fs').writeFileSync(${JSON.stringify(marker)},String(c.pid));require('node:http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')`;
    let session;
    try {
      const result = await openAppServer({
        kind: "start",
        url: `http://127.0.0.1:${port}/`,
        ...common,
        command: process.execPath,
        args: ["-e", script],
        cwd: dir,
        shutdownTimeoutMs: 1000,
      });
      expect(result.ok).toBe(true);
      session = result.session;
      const pid = Number(readFileSync(marker, "utf8"));
      expect(await session.close()).toMatchObject({
        ok: true,
        processTree: "not-proven",
      });
      const deadline = Date.now() + 1500;
      let active = true;
      while (active && Date.now() < deadline) {
        try {
          const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
          active = !/^\d+ \(.*\) Z /.test(stat);
        } catch {
          active = false;
        }
        if (active) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(active).toBe(false);
    } finally {
      if (session) await session.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

test("cancelar após prontidão encerra servidor próprio sem esperar chamada de close", async () => {
  const port = await freePort(),
    dir = mkdtempSync(join(tmpdir(), "briefing-ready-cancel-")),
    marker = join(dir, "pid"),
    controller = new AbortController();
  let session;
  try {
    const result = await openAppServer({
      kind: "start",
      url: `http://127.0.0.1:${port}/`,
      ...common,
      signal: controller.signal,
      command: process.execPath,
      args: [
        "-e",
        `require('node:fs').writeFileSync(${JSON.stringify(marker)},String(process.pid));require('node:http').createServer((q,s)=>s.end('ok')).listen(${port},'127.0.0.1')`,
      ],
      cwd: dir,
      shutdownTimeoutMs: 1000,
    });
    expect(result.ok).toBe(true);
    session = result.session;
    const pid = Number(readFileSync(marker, "utf8"));
    controller.abort();
    const deadline = Date.now() + 1200;
    let alive = true;
    while (alive && Date.now() < deadline) {
      try {
        process.kill(pid, 0);
        await new Promise((resolve) => setTimeout(resolve, 20));
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
  } finally {
    controller.abort();
    if (session) await session.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
