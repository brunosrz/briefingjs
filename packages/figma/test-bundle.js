// Teste do bundle do builder no plugin, com a API do Figma mockada.
// Gera o bundle a partir da fixture HTML puro do builder (se o dist
// existir) ou usa um bundle mínimo equivalente.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// Reusa o mock: ele define global.figma e carrega code.js.
require(path.join(__dirname, "test-mock.js"));
const code = require(path.join(__dirname, "code.js"));

const card = (titulo) => ({
  tag: "article",
  classes: ["card"],
  estilos: {
    display: "flex",
    "flex-direction": "column",
    gap: "8px",
    padding: "16px",
    "padding-top": "16px",
    "padding-right": "16px",
    "padding-bottom": "16px",
    "padding-left": "16px",
    "background-color": "#ffffff",
    "border-radius": "20px",
  },
  componente: "componente-1",
  filhos: [
    {
      tag: "h2",
      classes: [],
      texto: titulo,
      estilos: { "font-size": "20px", "font-weight": "700", color: "#0a1d14" },
      filhos: [],
    },
    {
      tag: "button",
      classes: ["botao"],
      texto: "Reservar",
      estilos: {
        "background-color": "#d9a441",
        color: "#0a1d14",
        "border-radius": "999px",
        "font-weight": "600",
      },
      filhos: [],
    },
  ],
});

async function main() {
  // Espera o main() do mock assentar.
  await new Promise((r) => setTimeout(r, 600));
  const bundle = {
    versao: 1,
    geradoEm: new Date().toISOString(),
    projeto: { nome: "fixture", framework: "html" },
    captura: "fetch",
    theme: {
      claro: { "--verde": "#0a1d14", "--dourado": "#d9a441", "--raio": "20px" },
      escuro: { "--verde": "#050f0a" },
    },
    componentes: [
      {
        id: "componente-1",
        nome: "Card",
        ocorrencias: 3,
        modelo: card("Subida"),
      },
    ],
    telas: [
      {
        rota: "/",
        titulo: "Fixture",
        tamanho: { nome: "laptop", largura: 1440, altura: 900 },
        raiz: {
          tag: "body",
          classes: [],
          estilos: { display: "block", "background-color": "#f6f1e7" },
          filhos: [
            {
              tag: "main",
              classes: ["grade"],
              estilos: { display: "grid", gap: "16px" },
              filhos: [card("A"), card("B"), card("C")],
            },
          ],
        },
      },
      {
        rota: "/",
        titulo: "Fixture",
        tamanho: { nome: "mobile", largura: 390, altura: 844 },
        raiz: { tag: "body", classes: [], estilos: {}, filhos: [card("A")] },
      },
    ],
    avisos: [],
  };
  assert.equal(code.ehBundleBuilder(bundle), true);
  assert.equal(code.ehBundleBuilder({ version: 1, screens: [] }), false);

  const r = await code.importBundleBuilder(bundle, ["laptop"]);
  assert.equal(r.variaveis, 2, "só cores viram variável");
  assert.equal(r.componentes, 1);
  assert.equal(r.telas, 1, "filtro de tamanho respeitado");

  const page = figma.root.children.find((p) => p.name === "makefig");
  assert.ok(page, "página makefig criada");
  const comp = page.children.find((n) => n.type === "COMPONENT");
  assert.equal(comp.name, "Card");
  assert.equal(comp.layoutMode, "VERTICAL");
  assert.equal(comp.cornerRadius, 20);
  const tela = page.children.find((n) => n.name.startsWith("tela/"));
  assert.ok(tela);
  assert.equal(tela.width, 1440);
  const instancias = tela.findAll((n) => n.type === "INSTANCE");
  assert.equal(instancias.length, 3, "3 cards = 3 instâncias, sem duplicar");
  assert.ok(instancias.every((i) => i.mainComponent === comp));
  const grade = tela.children[0];
  assert.equal(grade.layoutWrap, "WRAP", "grid vira Auto Layout com wrap");
  const vars = figma.variables.criadas;
  const verde = vars.find((v) => v.name === "verde");
  assert.ok(verde && Object.keys(verde.valores).length === 2, "claro+escuro");
  console.log("test-bundle: OK", r);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
