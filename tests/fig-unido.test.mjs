// .fig unido multipágina (insight do Bruno, 2026-12-26): um
// arquivo só, uma página por lab/rota/stack, coleção única
// quando os tokens são os mesmos, coleções separadas sem
// conflito quando diferem, aviso ao passar de 3 páginas
// (limite do plano gratuito do Figma) e conferência do arquivo
// relido página a página.
import { describe, expect, test } from "bun:test";
import { gerarFigUnido } from "../old/builder/src/fig-bundle.ts";
import { lerFig } from "../old/builder/src/fig.ts";
import { conferirFigUnido, emitirFigUnido } from "../src/emit/unido.ts";

const no = (tag, extra = {}) => ({
  tag,
  classes: [],
  estilos: {},
  filhos: [],
  ...extra,
});

const bundle = (nome, theme, texto) => ({
  versao: 1,
  geradoEm: "2026-12-26T00:00:00.000Z",
  projeto: {
    pasta: ".",
    nome,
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
      titulo: nome,
      tamanho: { nome: "laptop·claro·pt-BR", largura: 1440, altura: 900 },
      tema: "claro",
      raiz: no("body", {
        estilos: {
          "background-color": theme.claro["--page"],
          color: theme.claro["--text"],
        },
        retangulo: { x: 0, y: 0, largura: 1440, altura: 900 },
        filhos: [
          no("h1", {
            texto,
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

const nodesDe = (bytes) => lerFig(bytes, "Message").mensagem.nodeChanges;

describe(".fig unido multipágina", () => {
  test("dois labs, tokens iguais: 2 páginas e coleção única", async () => {
    const { bytes, relatorio } = await emitirFigUnido([
      { nome: "lab-html", bundle: bundle("html", themeA, "Olá html") },
      {
        nome: "lab-tanstack",
        bundle: bundle("tanstack", themeA, "Olá tanstack"),
      },
    ]);
    expect(relatorio.falhas).toEqual([]);
    expect(relatorio.paginas.map((p) => p.nome)).toEqual([
      "lab-html",
      "lab-tanstack",
    ]);
    expect(relatorio.paginas.every((p) => p.frames >= 1)).toBe(true);
    expect(relatorio.paginas[0].frames).toBe(relatorio.paginas[1].frames);
    expect(relatorio.colecoes).toHaveLength(1);
    expect(relatorio.colecoes[0].nome).toBe("Theme");
    expect(relatorio.colecoes[0].variaveis).toBe(2);
    expect(relatorio.colecoes[0].modos).toEqual(["Claro", "Escuro"]);
    // Uma página interna só pras variáveis.
    const internas = nodesDe(bytes).filter(
      (n) => n.type === "CANVAS" && n.internalOnly,
    );
    expect(internas).toHaveLength(1);
    expect(relatorio.avisos).toEqual([]);
  });

  test("tokens diferentes: coleções separadas renomeadas, sem conflito", async () => {
    const { relatorio } = await emitirFigUnido([
      { nome: "lab-html", bundle: bundle("html", themeA, "Olá html") },
      { nome: "outro", bundle: bundle("outro", themeB, "Olá outro") },
    ]);
    expect(relatorio.falhas).toEqual([]);
    expect(relatorio.colecoes.map((c) => c.nome)).toEqual([
      "Theme (lab-html)",
      "Theme (outro)",
    ]);
    expect(relatorio.colecoes[1].variaveis).toBe(3);
  });

  test("mais de 3 páginas avisa do limite do plano gratuito", () => {
    const paginas = ["a", "b", "c", "d"].map((nome) => ({
      nome,
      bundle: bundle(nome, themeA, `Olá ${nome}`),
    }));
    const unido = gerarFigUnido(paginas);
    expect(unido.paginas).toHaveLength(4);
    expect(unido.avisos.some((a) => a.includes("limite de 3 páginas"))).toBe(
      true,
    );
  });

  test("conferência pega página esperada ausente", async () => {
    const { bytes } = await emitirFigUnido([
      { nome: "lab-html", bundle: bundle("html", themeA, "Olá") },
      { nome: "lab-tanstack", bundle: bundle("tanstack", themeA, "Olá") },
    ]);
    const relatorio = await conferirFigUnido(bytes, ["lab-html", "sumiu"]);
    expect(relatorio.falhas.length).toBeGreaterThan(0);
  });
});
