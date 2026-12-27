// .fig unido multipágina (insight do Bruno, 2026-12-26): um
// arquivo só, uma página por lab/rota/stack, coleção única
// quando os tokens são os mesmos, coleções separadas sem
// conflito quando diferem, aviso ao passar de 3 páginas
// (limite do plano gratuito do Figma) e conferência do arquivo
// relido página a página.
import { describe, expect, test } from "bun:test";
import { mergeFigPages } from "../old/builder/src/fig-bundle.ts";
import { lerFig } from "../old/builder/src/fig.ts";
import { verifyMergedFig, emitMergedFig } from "../src/emit/merged.ts";

const node = (tag, extra = {}) => ({
  tag,
  classes: [],
  estilos: {},
  filhos: [],
  ...extra,
});

const bundle = (name, theme, text) => ({
  versao: 1,
  geradoEm: "2026-12-26T00:00:00.000Z",
  projeto: {
    pasta: ".",
    nome: name,
    framework: "html",
    gerenciador: null,
    scriptDev: null,
  },
  captura: "navegador",
  theme,
  componentes: [],
  biblioteca: [],
  telas: [
    {
      rota: "/",
      titulo: name,
      tamanho: { nome: "laptop·claro·pt-BR", largura: 1440, altura: 900 },
      tema: "claro",
      raiz: node("body", {
        estilos: {
          "background-color": theme.claro["--page"],
          color: theme.claro["--text"],
        },
        retangulo: { x: 0, y: 0, largura: 1440, altura: 900 },
        filhos: [
          node("h1", {
            texto: text,
            estilos: { color: theme.claro["--text"], "font-size": "40px" },
            retangulo: { x: 40, y: 40, largura: 600, altura: 60 },
          }),
        ],
      }),
    },
  ],
  avisos: [],
});

const themeA = {
  claro: { "--page": "#fafafa", "--text": "#18181b" },
  escuro: { "--page": "#111113", "--text": "#fafafa" },
  padrao: "escuro",
};
const themeB = {
  claro: { "--page": "#ffffff", "--text": "#111111", "--accent": "#2563eb" },
  escuro: { "--page": "#000000", "--text": "#eeeeee", "--accent": "#60a5fa" },
  padrao: "escuro",
};

const nodesOf = (bytes) => lerFig(bytes, "Message").mensagem.nodeChanges;

describe("merged multi-page .fig", () => {
  test("two labs, same tokens: 2 pages and a single collection", async () => {
    const { bytes, report } = await emitMergedFig([
      { name: "lab-html", bundle: bundle("html", themeA, "Hello html") },
      {
        name: "lab-tanstack",
        bundle: bundle("tanstack", themeA, "Hello tanstack"),
      },
    ]);
    expect(report.failures).toEqual([]);
    expect(report.pages.map((p) => p.name)).toEqual([
      "lab-html",
      "lab-tanstack",
    ]);
    expect(report.pages.every((p) => p.frames >= 1)).toBe(true);
    expect(report.pages[0].frames).toBe(report.pages[1].frames);
    expect(report.collections).toHaveLength(1);
    expect(report.collections[0].name).toBe("Theme");
    expect(report.collections[0].variables).toBe(2);
    expect(report.collections[0].modes).toEqual(["Claro", "Escuro"]);
    // Uma página interna só pras variáveis.
    const internalPages = nodesOf(bytes).filter(
      (n) => n.type === "CANVAS" && n.internalOnly,
    );
    expect(internalPages).toHaveLength(1);
    expect(report.warnings).toEqual([]);
  });

  test("different tokens: separate renamed collections, no conflict", async () => {
    const { report } = await emitMergedFig([
      { name: "lab-html", bundle: bundle("html", themeA, "Hello html") },
      { name: "outro", bundle: bundle("outro", themeB, "Hello outro") },
    ]);
    expect(report.failures).toEqual([]);
    expect(report.collections.map((c) => c.name)).toEqual([
      "Theme (lab-html)",
      "Theme (outro)",
    ]);
    expect(report.collections[1].variables).toBe(3);
  });

  test("more than 3 pages warns about the free-plan limit", () => {
    const pages = ["a", "b", "c", "d"].map((name) => ({
      name,
      bundle: bundle(name, themeA, `Hello ${name}`),
    }));
    const merged = mergeFigPages(pages);
    expect(merged.pages).toHaveLength(4);
    expect(merged.warnings.some((a) => a.includes("limite de 3 páginas"))).toBe(
      true,
    );
  });

  test("verification catches a missing expected page", async () => {
    const { bytes } = await emitMergedFig([
      { name: "lab-html", bundle: bundle("html", themeA, "Hello") },
      { name: "lab-tanstack", bundle: bundle("tanstack", themeA, "Hello") },
    ]);
    const report = await verifyMergedFig(bytes, ["lab-html", "sumiu"]);
    expect(report.failures.length).toBeGreaterThan(0);
  });
});
