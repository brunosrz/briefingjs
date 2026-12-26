import { type ChildProcess, spawn } from "node:child_process";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import type { Projeto } from "./types.js";

export async function portaLivre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const servidor = createServer();
    servidor.once("error", reject);
    servidor.listen(0, "127.0.0.1", () => {
      const endereco = servidor.address();
      const porta =
        typeof endereco === "object" && endereco ? endereco.port : 0;
      servidor.close(() => resolve(porta));
    });
  });
}

async function esperarResponder(url: string, timeoutMs = 60000): Promise<void> {
  const fim = Date.now() + timeoutMs;
  let ultimoErro: unknown = null;
  while (Date.now() < fim) {
    try {
      const resposta = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (resposta.status < 500) return;
      ultimoErro = new Error(`HTTP ${resposta.status}`);
    } catch (erro) {
      ultimoErro = erro;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`dev server não respondeu em ${url}: ${String(ultimoErro)}`);
}

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

export interface Servidor {
  url: string;
  fechar: () => Promise<void>;
}

// HTML puro: servidor estático próprio. Framework: sobe o dev server
// do próprio projeto, do jeito que ele já sobe.
export async function subirServidor(projeto: Projeto): Promise<Servidor> {
  const porta = await portaLivre();
  const url = `http://127.0.0.1:${porta}`;

  if (projeto.framework === "html" || !projeto.scriptDev) {
    const servidor = createServer((req, res) => {
      const caminho = normalize(
        decodeURIComponent(new URL(req.url ?? "/", url).pathname),
      );
      let arquivo = join(
        projeto.pasta,
        caminho === "/" ? "index.html" : caminho,
      );
      if (existsSync(arquivo) && statSync(arquivo).isDirectory()) {
        arquivo = join(arquivo, "index.html");
      }
      if (!arquivo.startsWith(projeto.pasta) || !existsSync(arquivo)) {
        res.writeHead(404).end("não encontrado");
        return;
      }
      res.writeHead(200, {
        "content-type": TIPOS[extname(arquivo)] ?? "application/octet-stream",
      });
      createReadStream(arquivo).pipe(res);
    });
    await new Promise<void>((resolve) =>
      servidor.listen(porta, "127.0.0.1", resolve),
    );
    return {
      url,
      fechar: () => new Promise((resolve) => servidor.close(() => resolve())),
    };
  }

  const gerenciador = projeto.gerenciador ?? "npm";
  const args =
    gerenciador === "npm"
      ? [
          "run",
          projeto.scriptDev,
          "--",
          "--port",
          String(porta),
          "--host",
          "127.0.0.1",
        ]
      : [
          "run",
          projeto.scriptDev,
          "--port",
          String(porta),
          "--host",
          "127.0.0.1",
        ];
  const processo: ChildProcess = spawn(gerenciador, args, {
    cwd: projeto.pasta,
    env: {
      ...process.env,
      PORT: String(porta),
      HOST: "127.0.0.1",
      BROWSER: "none",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let saida = "";
  processo.stdout?.on("data", (d) => {
    saida += d;
  });
  processo.stderr?.on("data", (d) => {
    saida += d;
  });

  try {
    await esperarResponder(url);
  } catch (erro) {
    matar(processo);
    throw new Error(
      `${String(erro)}\nsaída do dev server:\n${saida.slice(-2000)}`,
    );
  }

  return {
    url,
    fechar: async () => matar(processo),
  };
}

function matar(processo: ChildProcess): void {
  if (!processo.pid) return;
  try {
    process.kill(-processo.pid, "SIGTERM");
  } catch {
    processo.kill("SIGTERM");
  }
}
