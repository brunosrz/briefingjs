import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Paridade de conteúdo entre labs: o mesmo site de referência em
// html (régua) e tanstack tem que gerar o mesmo front visível.
// Divergência de texto vira altura de card/seção diferente e
// cascata de rect.y na equivalência (11.018 falhas em 2026-12-28:
// card hotel 301,5px × 250,3px e leitura da trajetória mais curta
// no tanstack deslocando tudo abaixo).
const root = join(import.meta.dir, "..");
const read = (path) => readFileSync(join(root, path), "utf8");

const HOTEL_PT =
  "Projeto de 2022 para o Casa Grande Hotel: design no Figma, primeira versão em WordPress e agora refeito em HTML/CSS responsivo, com SEO completo.";
const HOTEL_EN =
  "2022 project for Casa Grande Hotel: designed in Figma, first version in WordPress and now rebuilt in responsive HTML/CSS, with complete SEO.";
const LEITURA_PT =
  "Comecei em 2020 com Java, publiquei jogo no GameMaker, trabalhei com WordPress, aprendi Godot, passei por FlutterFlow, WeWeb e Figma e em 2024 passei a programar sites com Next.js e Hono; hoje meu foco é a interseção entre engenharia de engines e agentes de IA. As barras são proporcionais ao tempo, de 2020 até hoje, e as frentes seguem em paralelo. Clique numa frente — ela fica salva pra quando você voltar.";
const LEITURA_EN =
  "I started in 2020 with Java, published a game in GameMaker, worked with WordPress, learned Godot, went through FlutterFlow, WeWeb and Figma and in 2024 started programming websites with Next.js and Hono; today my focus is the intersection of engine engineering and AI agents. The bars are proportional to time, from 2020 to today, and the fronts run in parallel. Click a front — it stays saved for when you come back.";

describe("paridade de conteudo html x tanstack", () => {
  test("texto do hotel identico nos dois labs (pt e en)", () => {
    expect(read("labs/html/js/main.js")).toContain(HOTEL_PT);
    expect(read("labs/tanstack/src/data.ts")).toContain(HOTEL_PT);
    const traducoes = JSON.parse(read("labs/tanstack/src/traducoes.json"));
    expect(traducoes[HOTEL_PT]).toBe(HOTEL_EN);
  });

  test("leitura da trajetoria identica nos dois labs (pt e en)", () => {
    expect(read("labs/tanstack/src/components/pagina.tsx")).toContain(
      LEITURA_PT,
    );
    const traducoes = JSON.parse(read("labs/tanstack/src/traducoes.json"));
    expect(traducoes[LEITURA_PT]).toBe(LEITURA_EN);
  });

  test("tabela de repos: mesma ordem default e nome de exibicao", () => {
    const pagina = read("labs/tanstack/src/components/pagina.tsx");
    // Ordem default do html (repos em main.js), não a de projetos.
    expect(pagina).toContain(
      '"AbilitySystem",\n    "bau-de-berries",\n    "hotel",\n    "briefingjs",\n    "Vectora",\n    "Vectora Bot"',
    );
    // Nome de exibição (Vectora), não o slug do repo (vectora).
    expect(pagina).toContain("<td>{p.nome}</td>");
    expect(pagina).not.toContain("<td>{p.repo}</td>");
  });

  test("grafico: opacity na mesma propriedade dos dois labs", () => {
    const pagina = read("labs/tanstack/src/components/pagina.tsx");
    // Html põe opacity no rect; fillOpacity computa style.opacity=1
    // e divergia em 5 das 6 barras.
    expect(pagina).not.toContain("fillOpacity");
    expect(pagina).toContain("opacity={0.45 + (0.55 * l.repos) / 8}");
  });
});

describe("paridade markdown por idioma", () => {
  test("padrao en existe e estado e por idioma como no html", () => {
    const data = read("labs/tanstack/src/data.ts");
    expect(data).toContain("**Code ⇄ Figma**, without redesigning.");
    expect(data).toContain("> A promise is not delivery: we measure.");
    const playground = read("labs/tanstack/src/components/playground.tsx");
    expect(playground).toContain("markdown[idioma] ?? markdownPadrao[idioma]");
  });
});
