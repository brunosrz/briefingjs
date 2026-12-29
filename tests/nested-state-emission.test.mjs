import { describe, expect, test } from "bun:test";

const node = (tag, extra = {}) => ({
  tag,
  classes: [],
  styles: {},
  children: [],
  ...extra,
});
const rect = (x, y, width, height) => ({ x, y, width, height });
const FILES = ["alpha", "beta", "gamma"];

function screen(
  sizeName,
  width,
  themeName,
  language,
  outer = "editor",
  file = "alpha",
) {
  const dark = themeName === "dark";
  const page = dark ? "rgb(17, 17, 19)" : "rgb(250, 250, 250)";
  const text = dark ? "rgb(250, 250, 250)" : "rgb(24, 24, 27)";
  const tab = (value, selected, x, y) =>
    node("button", {
      attributes: {
        role: "tab",
        "data-value": value,
        "aria-selected": String(selected),
      },
      text: value,
      rect: rect(x, y, 90, 32),
      styles: { display: "block", color: text },
    });
  const panel = (value) =>
    node("div", {
      attributes: { role: "tabpanel", "data-value": value },
      ...(value !== outer ? { hidden: true } : {}),
      rect: rect(32, 200, width - 64, value === "editor" ? 360 : 200),
      styles: { display: value === outer ? "block" : "none", color: text },
      children:
        value === "editor"
          ? [
              node("p", {
                text: "window title",
                rect: rect(48, 216, 200, 24),
                styles: { display: "block", color: text },
              }),
              node("div", {
                attributes: { role: "tablist", "aria-label": "Files" },
                rect: rect(48, 252, 300, 36),
                styles: { display: "flex", color: text },
                children: FILES.map((f, i) =>
                  tab(f, f === file, 48 + i * 100, 252),
                ),
              }),
              node("div", {
                classes: ["content-region"],
                rect: rect(48, 300, width - 96, 220),
                styles: { display: "block", color: text },
                children: [
                  node("pre", {
                    text: `code ${file}`,
                    rect: rect(64, 316, 300, 80),
                    styles: { display: "block", color: text },
                  }),
                  node("p", {
                    text: `output ${file}`,
                    rect: rect(64, 412, 300, 24),
                    styles: { display: "block", color: text },
                  }),
                ],
              }),
            ]
          : [
              node("p", {
                text: "other panel",
                rect: rect(48, 216, 200, 24),
                styles: { display: "block", color: text },
              }),
            ],
    });
  return {
    route: "/",
    title: "generic",
    size: { name: sizeName, width, height: 900 },
    themeName,
    language,
    root: node("body", {
      rect: rect(0, 0, width, 900),
      styles: { "background-color": page, color: text, display: "block" },
      children: [
        node("main", {
          rect: rect(0, 0, width, 900),
          styles: { display: "block", color: text },
          children: [
            node("section", {
              rect: rect(32, 64, width - 64, 560),
              styles: { display: "block", color: text },
              children: [
                node("h2", {
                  text: language === "en" ? "Widget" : "Componente",
                  rect: rect(32, 80, 300, 36),
                  styles: {
                    display: "block",
                    color: text,
                    "font-size": "28px",
                  },
                }),
                node("div", {
                  attributes: { role: "tablist", "aria-label": "Outer" },
                  rect: rect(32, 132, 220, 40),
                  styles: { display: "flex", color: text },
                  children: ["editor", "other"].map((value, i) =>
                    tab(value, value === outer, 32 + i * 100, 132),
                  ),
                }),
                panel("editor"),
                panel("other"),
              ],
            }),
          ],
        }),
      ],
    }),
  };
}

function bundle() {
  const screens = [];
  for (const [size, width] of [
    ["mobile", 390],
    ["tablet", 834],
    ["wide", 1440],
  ])
    for (const theme of ["light", "dark"])
      for (const language of ["pt-BR", "en"])
        screens.push(screen(size, width, theme, language));
  const add = (state, outer, file, language = "pt-BR") => {
    const s = screen("wide", 1440, "dark", language, outer, file);
    s.state = state;
    s.size = { ...s.size, name: `wide·dark·${language}·${state}` };
    screens.push(s);
  };
  add("outer-other", "other", "alpha");
  add("outer-other", "other", "alpha", "en");
  for (const file of FILES.slice(1)) {
    add(`file-${file}`, "editor", file);
    add(`file-${file}`, "editor", file, "en");
  }
  return {
    version: 1,
    generatedAt: "2026-12-29T00:00:00.000Z",
    captureMode: "browser",
    project: {
      folder: "labs/html",
      name: "briefingjs",
      framework: "html",
      packageManager: null,
      devScript: null,
    },
    theme: {
      light: { "--page": "#fafafa", "--text": "#18181b" },
      dark: { "--page": "#111113", "--text": "#fafafa" },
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
        rules: 10,
        hoverRules: 0,
        reducedMotion: false,
        breakpoints: [640],
        animations: [],
      },
    },
    warnings: [],
  };
}

describe("estado aninhado na emissao", () => {
  test("arquivos viram sets proprios e instancia dentro da variante externa", async () => {
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundle());
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(result.bytes, "Message").mensagem.nodeChanges;
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const childrenOf = (parent) =>
      nodes.filter(
        (n) => n.parentIndex && key(n.parentIndex.guid) === key(parent.guid),
      );
    const subtree = (root) => {
      const out = [root];
      for (const child of childrenOf(root)) out.push(...subtree(child));
      return out;
    };
    for (const name of ["FilesTabs", "FilesPanels"]) {
      const set = nodes.find((n) => n.isStateGroup && n.name === name);
      expect(set).toBeDefined();
      expect(set.stateGroupPropertyValueOrders[0].values).toEqual(FILES);
    }
    const outerSet = nodes.find(
      (n) => n.isStateGroup && n.name === "OuterPanels",
    );
    const editorVariant = childrenOf(outerSet).find(
      (n) => n.name === "tab=editor",
    );
    const nestedInstances = subtree(editorVariant).filter(
      (n) => n.type === "INSTANCE",
    );
    const nestedSets = nestedInstances.map((instance) => {
      const symbol = byGuid.get(key(instance.symbolData.symbolID));
      return byGuid.get(key(symbol.parentIndex.guid))?.name;
    });
    expect(nestedSets.sort()).toEqual(["FilesPanels", "FilesTabs"]);
    for (const instance of nestedInstances) {
      const entries = instance.variableConsumptionMap?.entries ?? [];
      expect(
        entries.some((e) => e.variableField === "VARIANT_PROPERTIES"),
      ).toBe(true);
    }
    const fileSet = nodes.find(
      (n) => n.type === "VARIABLE_SET" && n.name === "state/files",
    );
    expect(fileSet).toBeDefined();
    expect(fileSet.variableSetModes.map((m) => m.name)).toEqual(FILES);
    const hotspots = nodes.filter((n) =>
      ["tab-hotspot-beta", "tab-hotspot-gamma"].includes(n.name),
    );
    expect(hotspots.length).toBeGreaterThan(0);
    for (const hotspot of hotspots) {
      const actions = hotspot.prototypeInteractions.flatMap((i) => i.actions);
      expect(actions[0].connectionType).toBe("SET_VARIABLE_MODE");
      expect(key(actions[0].targetVariableSetID.guid)).toBe(key(fileSet.guid));
    }
  });

  test("painel externo vira instancia na pagina e derived alcanca hotspot aninhado", async () => {
    // Figma real 2026-12-29: clique tudo morto. A variante menor
    // (other, 200px, menos nos) era emitida primeiro pela ordem
    // menor-primeiro e registrava o id base do componente; a
    // instancia da pagina comparava o tamanho com ela, nao com a
    // variante inicial (editor, 360px), e o painel nascia inline
    // sem instancia pra trocar. E o derived da instancia externa
    // nao alcancava o hotspot dentro da instancia aninhada.
    const { generateBundleFig } = await import("../src/emit/plan-fig.ts");
    const result = generateBundleFig(bundle());
    expect(result.ok).toBe(true);
    const { readFig } = await import("../src/emit/fig-file.ts");
    const nodes = readFig(result.bytes, "Message").mensagem.nodeChanges;
    const key = (g) => `${g.sessionID}:${g.localID}`;
    const byGuid = new Map(nodes.map((n) => [key(n.guid), n]));
    const pc = nodes.find((n) => n.name === "/ pc");
    expect(pc).toBeDefined();
    const inPc = (node) => {
      let current = node;
      while (current) {
        if (current === pc) return true;
        current = current.parentIndex
          ? byGuid.get(key(current.parentIndex.guid))
          : undefined;
      }
      return false;
    };
    const panelInstance = nodes.find(
      (n) => n.type === "INSTANCE" && n.name === "OuterPanels" && inPc(n),
    );
    expect(panelInstance).toBeDefined();
    const symbol = byGuid.get(key(panelInstance.symbolData.symbolID));
    expect(symbol.name).toBe("tab=editor");
    const derivedPaths = (panelInstance.derivedSymbolData ?? []).map((entry) =>
      entry.guidPath.guids.map(key),
    );
    const nestedHotspots = nodes.filter(
      (n) =>
        ["tab-hotspot-beta", "tab-hotspot-gamma"].includes(n.name) &&
        byGuid.get(key(n.parentIndex.guid))?.name === "tab=alpha",
    );
    expect(nestedHotspots.length).toBeGreaterThan(0);
    for (const hotspot of nestedHotspots) {
      expect(
        derivedPaths.some(
          (path) => path.length === 2 && path[1] === key(hotspot.guid),
        ),
      ).toBe(true);
    }
  });
});
