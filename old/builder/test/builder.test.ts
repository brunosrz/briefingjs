import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { interpretarTailwind } from "../src/css.js";
import { build, detectarProjeto } from "../src/index.js";
import type { No } from "../src/types.js";

const aqui = dirname(fileURLToPath(import.meta.url));
// dist-test/test -> test/fixtures fica na raiz do pacote
const fixtures = join(aqui, "..", "..", "test", "fixtures");

// noUncheckedIndexedAccess: índice pode faltar; no teste, falta = falha.
function definido<T>(valor: T | undefined, oQue: string): T {
  assert.ok(valor !== undefined, `esperava ${oQue}`);
  return valor;
}

function achar(no: No, predicado: (n: No) => boolean): No | null {
  if (predicado(no)) return no;
  for (const filho of no.filhos) {
    const achado = achar(filho, predicado);
    if (achado) return achado;
  }
  return null;
}

test("html puro: captura ponta a ponta com theme, telas e componentes", async () => {
  const bundle = await build({
    pasta: join(fixtures, "html-puro"),
    semNavegador: true,
    tamanhos: [{ nome: "laptop", largura: 1440, altura: 900 }],
  });

  assert.equal(bundle.projeto.framework, "html");
  assert.equal(bundle.captura, "fetch");
  // Rotas descobertas dos arquivos .html
  assert.deepEqual([...new Set(bundle.telas.map((t) => t.rota))].sort(), [
    "/",
    "/sobre.html",
  ]);
  // Theme das CSS variables, claro e escuro
  assert.equal(bundle.theme.claro["--verde"], "#0a1d14");
  assert.equal(bundle.theme.escuro["--verde"], "#050f0a");

  const home = bundle.telas.find((t) => t.rota === "/");
  assert.ok(home);
  assert.equal(home.titulo, "Fixture HTML puro");
  const grade = achar(home.raiz, (n) => n.classes.includes("grade"));
  assert.equal(grade?.estilos.display, "grid");
  assert.equal(grade?.estilos.gap, "16px");
  const botao = achar(home.raiz, (n) => n.classes.includes("botao"));
  // var(--dourado) resolvida
  assert.equal(botao?.estilos["background-color"], "#d9a441");
  assert.equal(botao?.texto, "Reservar");

  // Os 3 cards repetidos viram um componente com 3 ocorrências
  const card = bundle.componentes.find((c) => c.nome === "ReservarArtigo");
  assert.ok(
    card,
    `componentes: ${bundle.componentes.map((c) => c.nome).join(",")}`,
  );
  assert.equal(card.ocorrencias, 3);
});

test("tailwind: intérprete de classes utilitárias", () => {
  const vars = { "--color-verde": "#0a1d14" };
  assert.deepEqual(interpretarTailwind("flex", vars), { display: "flex" });
  assert.deepEqual(interpretarTailwind("gap-4", vars), { gap: "16px" });
  assert.deepEqual(interpretarTailwind("px-4", vars), {
    "padding-left": "16px",
    "padding-right": "16px",
  });
  assert.deepEqual(interpretarTailwind("bg-verde", vars), {
    "background-color": "#0a1d14",
  });
  assert.deepEqual(interpretarTailwind("text-lg", vars), {
    "font-size": "18px",
    "line-height": "28px",
  });
  assert.deepEqual(interpretarTailwind("rounded-full", vars), {
    "border-radius": "9999px",
  });
  assert.equal(interpretarTailwind("hover:bg-verde", vars), null);
});

test("vite+react+tailwind: detecta, sobe o dev server e lê o theme do fonte", async () => {
  const pasta = join(fixtures, "vite-react");
  const projeto = detectarProjeto(pasta);
  assert.equal(projeto.framework, "vite");
  assert.equal(projeto.scriptDev, "dev");

  if (!existsSync(join(pasta, "node_modules"))) {
    execSync("bun install", { cwd: pasta, stdio: "inherit", timeout: 240000 });
  }

  const bundle = await build({
    pasta,
    semNavegador: true,
    rotas: ["/"],
    tamanhos: [{ nome: "laptop", largura: 1440, altura: 900 }],
  });
  assert.equal(bundle.telas.length, 1);
  assert.equal(definido(bundle.telas[0], "tela").titulo, "Fixture Vite React");
  // @theme do Tailwind v4 vira variáveis
  assert.equal(bundle.theme.claro["--color-verde"], "#0a1d14");
  assert.equal(bundle.theme.claro["--raio-card"], "20px");
  // SPA sem navegador: aviso honesto em vez de tela vazia silenciosa
  assert.ok(bundle.avisos.some((a) => a.includes("SPA")));
});

test("biblioteca: shadcn, radix e lucide reconhecidos com variante", async () => {
  const bundle = await build({
    pasta: join(fixtures, "shadcn"),
    semNavegador: true,
    tamanhos: [{ nome: "laptop", largura: 1440, altura: 900 }],
  });
  const button = bundle.biblioteca.find((c) => c.nome === "Button");
  assert.ok(button, JSON.stringify(bundle.biblioteca));
  assert.equal(button.origem, "shadcn");
  assert.deepEqual(button.variantes, ["default", "destructive", "outline"]);
  assert.deepEqual(button.tamanhos, ["default", "sm", "lg"]);
  assert.ok(
    button.usos.some((u) => u.variante === "destructive" && u.tamanho === "sm"),
  );
  assert.ok(
    bundle.biblioteca.some((c) => c.nome === "Dialog" && c.origem === "radix"),
  );
  assert.ok(
    bundle.biblioteca.some((c) => c.nome === "Slot" && c.origem === "radix"),
  );
  assert.ok(
    bundle.biblioteca.some(
      (c) => c.nome === "ChevronDown" && c.origem === "lucide",
    ),
  );
  // Nó capturado com data-slot anotado; ícone lucide pelo nome da classe.
  const home = definido(bundle.telas[0], "tela home");
  const botao = achar(
    home.raiz,
    (n) => n.atributos?.["data-slot"] === "button",
  );
  assert.equal(botao?.biblioteca?.nome, "Button");
  assert.equal(botao?.biblioteca?.origem, "shadcn");
  const icone = achar(home.raiz, (n) => n.classes.includes("lucide"));
  assert.equal(icone?.biblioteca?.nome, "ChevronDown");
});
