// Servidor local da captura: HTML puro é servido por um estático
// próprio; framework sobe pelo script de dev do próprio projeto,
// do jeito que ele já sobe na máquina de quem desenvolve. Nos dois
// casos a captura conversa com 127.0.0.1 numa porta livre.

import { type ChildProcess, spawn } from "node:child_process";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import type { ProjectInfo } from "./model.js";

export interface RunningServer {
  url: string;
  close: () => Promise<void>;
}

// Porta efêmera do sistema operacional: abre, lê o número e fecha
// pra quem for usar de verdade ocupar em seguida.
export function freePort(): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (typeof address !== "object" || address === null) {
        probe.close(() => reject(new Error("porta livre não identificada")));
        return;
      }
      const { port } = address;
      probe.close(() => resolvePromise(port));
    });
  });
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".pdf": "application/pdf",
  ".wasm": "application/wasm",
};

function startStaticServer(
  project: ProjectInfo,
  port: number,
  url: string,
): Promise<RunningServer> {
  const root = resolve(project.folder);
  const server: Server = createServer((request, response) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url ?? "/", url).pathname);
    } catch {
      response.writeHead(400).end("requisição inválida");
      return;
    }
    // A URL nunca escapa da pasta do projeto: caminho resolvido
    // fora da raiz (../ codificado, prefixo parecido) é 404.
    let file = resolve(root, `.${pathname}`);
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(404).end("não encontrado");
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) {
      file = join(file, "index.html");
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end("não encontrado");
      return;
    }
    response.writeHead(200, {
      "content-type":
        CONTENT_TYPES[extname(file).toLowerCase()] ??
        "application/octet-stream",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(file).pipe(response);
  });
  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      resolvePromise({
        url,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            // Conexão keep-alive ociosa não pode segurar o fechamento.
            server.closeIdleConnections();
          }),
      });
    });
  });
}

// Mata o grupo inteiro: gerenciador de pacotes gera shell, que gera
// o dev server; matar só o pai deixaria o neto ocupando a porta.
function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolvePromise(true);
    });
  });
}

async function stopChild(child: ChildProcess): Promise<void> {
  // Sem pid o processo nem nasceu (gerenciador ausente, por exemplo).
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  signalGroup(child, "SIGTERM");
  if (await waitForExit(child, 3000)) return;
  signalGroup(child, "SIGKILL");
  await waitForExit(child, 1000);
}

interface DevServerState {
  output: string;
  failure: Error | null;
  exited: boolean;
}

// Espera o dev server responder de verdade (status abaixo de 500:
// redirect e 404 de rota ainda provam que ele subiu). Processo que
// morre ou nem spawna falha na hora, sem esperar o timeout inteiro.
async function waitUntilResponding(
  url: string,
  state: DevServerState,
  timeoutMs = 60000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    if (state.failure) throw state.failure;
    if (state.exited) {
      throw new Error("dev server encerrou antes de responder");
    }
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(3000),
      });
      // Drena o corpo pra conexão não ficar pendurada no pool.
      await response.arrayBuffer().catch(() => undefined);
      if (response.status < 500) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((tick) => setTimeout(tick, 400));
  }
  throw new Error(`dev server não respondeu em ${url}: ${String(lastError)}`);
}

async function startDevServer(
  project: ProjectInfo,
  port: number,
  url: string,
): Promise<RunningServer> {
  const manager = project.packageManager ?? "npm";
  const script = project.devScript as string;
  // npm só repassa flag pro script depois do "--"; os outros
  // gerenciadores aceitam a flag direto no run.
  const args =
    manager === "npm"
      ? ["run", script, "--", "--port", String(port), "--host", "127.0.0.1"]
      : ["run", script, "--port", String(port), "--host", "127.0.0.1"];
  const child = spawn(manager, args, {
    cwd: project.folder,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      BROWSER: "none",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });

  const state: DevServerState = { output: "", failure: null, exited: false };
  const collect = (chunk: Buffer): void => {
    // Só a cauda interessa pro diagnóstico; dev server falante não
    // pode crescer a memória sem teto durante a captura.
    state.output = (state.output + chunk.toString()).slice(-8000);
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  child.once("error", (error) => {
    state.failure = error;
  });
  child.once("exit", () => {
    state.exited = true;
  });

  try {
    await waitUntilResponding(url, state);
  } catch (error) {
    await stopChild(child);
    throw new Error(
      `${String(error)}\nsaída do dev server:\n${state.output.slice(-2000)}`,
    );
  }

  let closing: Promise<void> | null = null;
  return {
    url,
    close: () => {
      closing ??= stopChild(child);
      return closing;
    },
  };
}

export async function startServer(
  project: ProjectInfo,
): Promise<RunningServer> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  // Sem script de dev não há o que subir: serve a pasta como está.
  if (project.framework === "html" || !project.devScript) {
    return startStaticServer(project, port, url);
  }
  return startDevServer(project, port, url);
}
