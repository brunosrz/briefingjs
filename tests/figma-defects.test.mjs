import { describe, expect, test } from "bun:test";

const node = (tag, extra = {}) => ({
  tag,
  classes: [],
  styles: {},
  children: [],
  ...extra,
});
const rect = (x, y, width, height) => ({ x, y, width, height });

function screen(themeName, language) {
  const dark = themeName === "dark";
  const en = language === "en";
  const page = dark ? "rgb(17, 17, 19)" : "rgb(250, 250, 250)";
  const text = dark ? "rgb(250, 250, 250)" : "rgb(24, 24, 27)";
  const blue = "rgb(51, 153, 255)";
  return {
    route: "/",
    title: "x",
    size: { name: "wide", width: 1440, height: 900 },
    themeName,
    language,
    root: node("body", {
      rect: rect(0, 0, 1440, 1200),
      styles: { "background-color": page, color: text, display: "block" },
      children: [
        node("header", {
          rect: rect(0, 0, 1440, 64),
          styles: { display: "flex", color: text },
          children: [
            node("button", {
              id: "botao-tema",
              text: "tema",
              rect: rect(1200, 16, 32, 32),
              styles: { display: "block", color: text },
            }),
            node("button", {
              id: "seletor-idioma",
              rect: rect(1250, 16, 80, 32),
              styles: { display: "flex", color: text },
              children: [
                node("span", {
                  id: "idioma-pt",
                  text: "PT",
                  rect: rect(1254, 20, 24, 20),
                  styles: { display: "block", color: en ? text : blue },
                }),
                node("span", {
                  id: "idioma-en",
                  text: "EN",
                  rect: rect(1286, 20, 24, 20),
                  styles: { display: "block", color: en ? blue : text },
                }),
              ],
            }),
          ],
        }),
        node("div", {
          classes: ["hero"],
          rect: rect(0, 64, 1440, 300),
          styles: {
            display: "block",
            color: text,
            "background-image": `radial-gradient(circle, ${dark ? "rgba(250, 250, 250, 0.16)" : "rgba(24, 24, 27, 0.16)"} 1px, rgba(0, 0, 0, 0) 1px)`,
            "background-size": "24px 24px",
            "-webkit-mask-image":
              "linear-gradient(180deg, rgb(0,0,0) 0%, rgba(0,0,0,0) 100%)",
            "mask-image":
              "linear-gradient(180deg, rgb(0,0,0) 0%, rgba(0,0,0,0) 100%)",
          },
          children: [
            node("h1", {
              text: en ? "Hello." : "Ola.",
              rect: rect(32, 96, 300, 60),
              styles: { display: "block", color: text, "font-size": "48px" },
            }),
          ],
        }),
        node("div", {
          classes: ["monaco-editor", "vs-dark"],
          attributes: { "data-briefingjs-reconhecido": "monaco" },
          text: Array.from(
            { length: 20 },
            (_, i) =>
              `const value${i} = computeSomething(argument${i}, otherArgument);`,
          ).join("\n"),
          rect: rect(32, 400, 356, 320),
          styles: {
            display: "block",
            color: text,
            "background-color": "rgb(30,30,30)",
          },
        }),
        node("div", {
          classes: ["pdf-corpo"],
          attributes: {
            "data-briefingjs-reconhecido": "pdf",
            "data-briefingjs-lib-page": "1",
            "data-briefingjs-lib-total-pages": "4",
          },
          text: en
            ? "Previous\nPage 1 of 4\nNext\nZoom -\nZoom +"
            : "Anterior\nPagina 1 de 4\nProxima\nZoom -\nZoom +",
          rect: rect(420, 400, 500, 320),
          styles: { display: "block", color: text },
        }),
        node("canvas", {
          attributes: {
            "data-briefingjs-reconhecido": "canvas",
            "aria-label": en
              ? "Playable Snake game"
              : "Jogo da Cobrinha jogavel",
            "data-briefingjs-lib-score": "3",
          },
          rect: rect(960, 400, 320, 320),
          styles: { display: "block", color: text },
        }),
      ],
    }),
  };
}

function bundle() {
  const screens = [];
  for (const theme of ["light", "dark"])
    for (const language of ["pt-BR", "en"])
      screens.push(screen(theme, language));
  return {
    version: 1,
    generatedAt: "2026-12-29T00:00:00.000Z",
    captureMode: "browser",
    project: {
      folder: "labs/html",
      name: "x",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    theme: {
      light: { "--page": "#fafafa", "--text": "#18181b", "--blue": "#3399ff" },
      dark: { "--page": "#111113", "--text": "#fafafa", "--blue": "#3399ff" },
      libraryVars: [],
    },
    components: [],
    library: [],
    screens,
    analysis: {
      meta: {},
      resources: [],
      css: {
        sheets: 1,
        rules: 1,
        hoverRules: 0,
        reducedMotion: false,
        breakpoints: [640],
        animations: [],
      },
    },
    warnings: [],
  };
}

async function figNodes() {
  const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
  const result = generateBundleFig(bundle(), undefined, { cssSources: [] });
  expect(result.failures).toEqual([]);
  const { readFig } = await import("../src/emit/fig-file.ts");
  return readFig(result.bytes, "Message").mensagem.nodeChanges;
}
const key = (g) => `${g.sessionID}:${g.localID}`;

describe("defeitos Figma tres tamanhos 2026-12-29", () => {
  test("monaco gutter estreito a esquerda, codigo depois sem sobrepor nem estourar", async () => {
    const nodes = await figNodes();
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const gutter = nodes.find(
      (n) => n.name === "div" && n.textData?.characters?.startsWith("1\n2\n3"),
    );
    expect(gutter).toBeDefined();
    expect(gutter.size.x).toBeLessThan(60);
    const siblings = nodes.filter(
      (n) =>
        n.parentIndex &&
        key(n.parentIndex.guid) === key(gutter.parentIndex.guid),
    );
    const code = siblings.find((n) => n !== gutter && n.type === "TEXT");
    expect(code).toBeDefined();
    expect(code.transform.m02).toBeGreaterThanOrEqual(
      gutter.transform.m02 + gutter.size.x,
    );
    const longest = Math.max(
      ...code.textData.characters.split("\n").map((l) => l.length),
    );
    expect(longest * 13 * 0.62).toBeLessThanOrEqual(code.size.x + 1);
    expect(byGuid.get(key(gutter.parentIndex.guid))).toBeDefined();
  });

  test("padrao degradê liga variavel de tema com alfa, seletor PT/EN liga locale", async () => {
    const nodes = await figNodes();
    const pattern = nodes.find((n) => n.name === "background-pattern");
    expect(pattern).toBeDefined();
    const stops = pattern.fillPaints[0].stopsVar ?? [];
    expect(stops.some((s) => s.colorVar)).toBe(true);
    const localeSet = nodes.find(
      (n) => n.type === "VARIABLE_SET" && n.name === "locale",
    );
    const localeVars = nodes.filter(
      (n) =>
        n.type === "VARIABLE" &&
        key(n.variableSetID.guid) === key(localeSet.guid),
    );
    const colorVars = localeVars.filter(
      (n) => n.variableResolvedType === "COLOR",
    );
    expect(colorVars.length).toBeGreaterThanOrEqual(2);
    const pt = nodes.find(
      (n) => String(n.name).includes("idioma-pt") && n.type === "TEXT",
    );
    const boundGuid = pt.fillPaints[0].colorVar?.value?.alias?.guid;
    expect(boundGuid).toBeDefined();
    expect(colorVars.some((n) => key(n.guid) === key(boundGuid))).toBe(true);
  });

  test("pdf fragmentado e canvas ligam locale, sem palavra sintetizada", async () => {
    const nodes = await figNodes();
    for (const text of ["Pagina 1 de 4", "Proxima"]) {
      const found = nodes.filter((n) => n.textData?.characters === text);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((n) => n.parameterConsumptionMap)).toBe(true);
    }
    const meta = nodes.filter((n) =>
      String(n.textData?.characters ?? "").includes("Cobrinha"),
    );
    expect(meta.length).toBeGreaterThan(0);
    expect(meta.every((n) => n.parameterConsumptionMap)).toBe(true);
    expect(
      nodes.some((n) =>
        String(n.textData?.characters ?? "").includes("pontos:"),
      ),
    ).toBe(false);
  });
});
