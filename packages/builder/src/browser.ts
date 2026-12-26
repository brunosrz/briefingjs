// Captura com navegador de verdade via CDP (Chrome DevTools
// Protocol), sem dependência: sobe o Chromium/Chrome headless que
// estiver na máquina e avalia o extrator na página. Sem navegador
// utilizável, quem chama cai pro fetch+parse (capture.ts).

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { CapturaRota } from "./capture.js";
import { PROPRIEDADES } from "./css.js";
import { portaLivre } from "./server.js";
import type { No } from "./types.js";

const CANDIDATOS = [
  process.env.MAKEFIG_CHROME,
  process.env.CHROME_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

export function acharNavegador(): string | null {
  for (const candidato of CANDIDATOS) {
    if (candidato && existsSync(candidato)) return candidato;
  }
  return null;
}

const EXTRATOR = `(() => {
  const props = ${JSON.stringify(PROPRIEDADES)};
  const ignorar = new Set(["script","style","link","meta","noscript","head","title"]);
  function converter(el) {
    if (ignorar.has(el.tagName.toLowerCase())) return null;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return null;
    const estilos = {};
    for (const p of props) estilos[p] = cs.getPropertyValue(p);
    const r = el.getBoundingClientRect();
    const texto = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent)
      .join(" ").replace(/\\s+/g, " ").trim();
    const no = {
      tag: el.tagName.toLowerCase(),
      classes: [...el.classList],
      estilos,
      retangulo: { x: r.x, y: r.y, largura: r.width, altura: r.height },
      filhos: [...el.children].map(converter).filter(Boolean),
    };
    if (texto) no.texto = texto;
    const data = {};
    for (const a of el.attributes) if (a.name.startsWith("data-")) data[a.name] = a.value;
    if (Object.keys(data).length) no.atributos = data;
    return no;
  }
  const vars = (seletor) => {
    const el = document.querySelector(seletor);
    const saida = {};
    if (!el) return saida;
    const cs = getComputedStyle(el);
    for (const nome of cs) if (nome.startsWith("--")) saida[nome] = cs.getPropertyValue(nome).trim();
    return saida;
  };
  return {
    titulo: document.title,
    raiz: converter(document.body),
    theme: { claro: vars(":root"), escuro: vars(".dark") },
  };
})()`;

interface MensagemCdp {
  id?: number;
  result?: Record<string, unknown>;
  error?: { message: string };
}

export class Navegador {
  private processo: ChildProcess;
  private ws: WebSocket;
  private proximoId = 1;
  private pendentes = new Map<number, (m: MensagemCdp) => void>();

  private constructor(processo: ChildProcess, ws: WebSocket) {
    this.processo = processo;
    this.ws = ws;
    ws.addEventListener("message", (evento) => {
      const mensagem = JSON.parse(String(evento.data)) as MensagemCdp;
      if (mensagem.id && this.pendentes.has(mensagem.id)) {
        this.pendentes.get(mensagem.id)?.(mensagem);
        this.pendentes.delete(mensagem.id);
      }
    });
  }

  static async abrir(binario: string): Promise<Navegador> {
    const porta = await portaLivre();
    const processo = spawn(
      binario,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        `--remote-debugging-port=${porta}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    const fim = Date.now() + 15000;
    let wsUrl: string | null = null;
    while (Date.now() < fim && !wsUrl) {
      try {
        const lista = (await (
          await fetch(`http://127.0.0.1:${porta}/json/list`)
        ).json()) as { webSocketDebuggerUrl?: string }[];
        wsUrl = lista[0]?.webSocketDebuggerUrl ?? null;
      } catch {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    if (!wsUrl) {
      processo.kill();
      throw new Error("navegador não abriu a porta de depuração");
    }
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener(
        "error",
        () => reject(new Error("CDP não conectou")),
        { once: true },
      );
    });
    const navegador = new Navegador(processo, ws);
    await navegador.enviar("Page.enable");
    return navegador;
  }

  private enviar(
    metodo: string,
    params: Record<string, unknown> = {},
  ): Promise<MensagemCdp> {
    const id = this.proximoId++;
    return new Promise((resolve) => {
      this.pendentes.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method: metodo, params }));
    });
  }

  async capturar(
    url: string,
    tamanho: { largura: number; altura: number },
  ): Promise<CapturaRota> {
    await this.enviar("Emulation.setDeviceMetricsOverride", {
      width: tamanho.largura,
      height: tamanho.altura,
      deviceScaleFactor: 1,
      mobile: tamanho.largura < 600,
    });
    await this.enviar("Page.navigate", { url });
    // Espera a página assentar (rede e renderização).
    await new Promise((r) => setTimeout(r, 1200));
    const resposta = await this.enviar("Runtime.evaluate", {
      expression: EXTRATOR,
      returnByValue: true,
    });
    const resultado = resposta.result?.result as
      | { value?: CapturaRota }
      | undefined;
    if (!resultado?.value?.raiz) {
      throw new Error(`captura vazia em ${url}`);
    }
    return resultado.value as CapturaRota & { raiz: No };
  }

  fechar(): void {
    this.ws.close();
    this.processo.kill();
  }
}
