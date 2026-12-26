// Regressão: o bin global instalado é symlink para
// dist/src/cli/index.js. A guarda de entrada comparava argv[1]
// sem resolver o symlink e o bin saía 0 sem executar nada; e
// imports .ts no src quebravam a emissão sob Node compilado.
// Este teste compila, linka como o npm faz e emite de verdade.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const raiz = resolve(import.meta.dirname, "..");

test("bin compilado via symlink executa e emite .fig", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "briefingjs-bin-"));
  const dist = join(tmp, "dist");
  execFileSync(join(raiz, "node_modules/.bin/tsc"), ["-p", "tsconfig.json", "--outDir", dist], {
    cwd: raiz,
    stdio: "pipe",
  });
  const bin = join(tmp, "briefingjs");
  symlinkSync(join(dist, "src/cli/index.js"), bin);
  chmodSync(join(dist, "src/cli/index.js"), 0o755); // npm faz isso no install

  const ajuda = spawnSync(bin, ["--help"], { encoding: "utf8" });
  assert.equal(ajuda.status, 0, ajuda.stderr);
  assert.match(ajuda.stdout, /briefingjs init/);

  const { emitAll } = await import(pathToFileURL(join(dist, "src/emit/emit.js")).href);
  const bundle = {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto: { pasta: ".", nome: "probe", framework: "html", gerenciador: null, scriptDev: null },
    captura: "navegador",
    theme: { claro: { "--bg": "#ffffff" }, escuro: { "--bg": "#000000" }, padrao: "claro" },
    componentes: [],
    biblioteca: [],
    telas: [{
      rota: "/", titulo: "Probe",
      tamanho: { nome: "laptop", largura: 1440, altura: 900 },
      raiz: {
        tag: "body", classes: [], estilos: { "background-color": "var(--bg)" },
        retangulo: { x: 0, y: 0, largura: 1440, altura: 900 },
        filhos: [{
          tag: "div", classes: ["card"], texto: "Ola",
          estilos: { "background-color": "#ff0000" },
          retangulo: { x: 40, y: 40, largura: 320, altura: 200 }, filhos: [],
        }],
      },
    }],
    avisos: [],
  };
  const saida = join(tmp, "figma");
  await emitAll(bundle, { nodes: [] }, null, saida);
  assert.ok(existsSync(join(saida, "briefing.fig")), ".fig emitido pelo dist");
  assert.ok(existsSync(join(saida, "prova.txt")), "prova emitida pelo dist");
});
