// Lib-specific Monaco/xterm handling: detect/extract/emit,
// registry priority, and playground-editor/playground-terminal
// fixtures faithful to the collapsed capture node the labs produce.
import { describe, expect, test } from "bun:test";
import { generateFig } from "../../src/emit/fig-bundle.ts";
import { readFig } from "../../src/emit/fig-file.ts";
import { buildFigNodeMap, figNodesOf } from "../../src/emit/fig-nodes.ts";
import {
  applyLibHandlers,
  handlerFor,
  LIB_HANDLERS,
  libKindOf,
  monacoHandler,
  radixHandler,
  xtermHandler,
} from "../../src/libs/index.ts";

const node = (extra = {}) => ({
  tag: "div",
  classes: [],
  styles: {},
  children: [],
  ...extra,
});

// playground-editor: Monaco collapsed by capture (text extracted,
// role + lib state in attributes).
const playgroundEditor = () =>
  node({
    classes: ["monaco-editor", "vs-dark"],
    rect: { x: 0, y: 0, width: 640, height: 320 },
    attributes: {
      "data-briefing-reconhecido": "monaco",
      "data-briefing-lib-language": "typescript",
      "data-briefing-lib-theme": "vs-dark",
      "data-briefing-lib-selection": "1,1,1,6",
    },
    text: "const answer = 42;\nconsole.log(answer);",
  });

// playground-terminal: xterm collapsed by capture.
const playgroundTerminal = () =>
  node({
    classes: ["xterm"],
    rect: { x: 0, y: 0, width: 640, height: 240 },
    attributes: {
      "data-briefing-reconhecido": "xterm",
      "data-briefing-lib-cursor-row": "1",
      "data-briefing-lib-cursor-column": "8",
    },
    text: "$ ls\nfile.txt",
  });

describe("monaco handler", () => {
  test("detect/extract playground-editor state", () => {
    const editor = playgroundEditor();
    expect(monacoHandler.detect(editor)).toBe(true);
    expect(monacoHandler.extract(editor)).toEqual({
      kind: "monaco",
      code: "const answer = 42;\nconsole.log(answer);",
      language: "typescript",
      theme: "vs-dark",
      selection: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 6 },
    });
  });

  test("emit faithful frame: gutter + selectable code", () => {
    const emitted = applyLibHandlers(playgroundEditor());
    expect(emitted.attributes["data-briefing-lib"]).toBe("monaco");
    expect(emitted.children).toHaveLength(2);
    expect(emitted.children[0].text).toBe("1\n2");
    expect(emitted.children[1].text).toContain("const answer = 42;");
    expect(emitted.children[1].styles["font-family"]).toBe("monospace");
  });

  test("fallback editor and class-only detection", () => {
    expect(monacoHandler.detect(node({ classes: ["editor-fallback"] }))).toBe(
      true,
    );
    expect(monacoHandler.extract(node({ text: "x" })).language).toBe(
      "plaintext",
    );
  });
});

describe("xterm handler", () => {
  test("detect/extract playground-terminal state", () => {
    const terminal = playgroundTerminal();
    expect(xtermHandler.detect(terminal)).toBe(true);
    expect(xtermHandler.extract(terminal)).toEqual({
      kind: "xterm",
      lines: ["$ ls", "file.txt"],
      cursorRow: 1,
      cursorColumn: 8,
      theme: null,
    });
  });

  test("emit faithful frame: screen text + cursor", () => {
    const emitted = applyLibHandlers(playgroundTerminal());
    expect(emitted.attributes["data-briefing-lib"]).toBe("xterm");
    // Cursor embutido na linha/coluna, sem span irmão sem rect
    // caindo em linha nova (terminal embaralhado no Figma).
    expect(emitted.children).toHaveLength(1);
    expect(emitted.children[0].text).toBe("$ ls\nfile.txt█");
  });
});

describe("radix handler", () => {
  test("collapsed trigger emits only the captured label, no meta overflow", () => {
    // Trigger de aba do lab tanstack: caixa de 85px, rótulo
    // "Terminal". Meta sintética + texto duplicado vazava da
    // caixa e os gates fig.scrollClip/fig.textGrowthBounds
    // reprovavam o build-check.
    const trigger = node({
      tag: "button",
      rect: { x: 94, y: 5802, width: 85, height: 34 },
      styles: { "font-size": "12.48px", padding: "7px 13px" },
      attributes: {
        role: "tab",
        "data-state": "inactive",
        "data-radix-collection-item": "",
      },
      text: "Terminal",
    });
    const emitted = radixHandler.emit(trigger, radixHandler.extract(trigger));
    expect(emitted.children).toHaveLength(1);
    expect(emitted.children[0].text).toBe("Terminal");
    expect(emitted.children[0].classes).toContain("lib-radix-text");
    expect(emitted.attributes["data-state"]).toBe("inactive");
  });
});

describe("registry", () => {
  test("declared priority order, monaco before xterm", () => {
    expect(
      LIB_HANDLERS.map((handler) => handler.kind).filter((kind) =>
        [
          "monaco",
          "xterm",
          "recharts",
          "graph",
          "pdf",
          "markdown",
          "carousel",
          "canvas",
        ].includes(kind),
      ),
    ).toEqual([
      "monaco",
      "xterm",
      "recharts",
      "graph",
      "pdf",
      "markdown",
      "carousel",
      "canvas",
    ]);
    const both = node({ classes: ["monaco-editor", "xterm"] });
    expect(handlerFor(both)?.kind).toBe("monaco");
    expect(libKindOf(node())).toBeNull();
  });

  test("recurses into children and is idempotent", () => {
    const tree = node({ children: [playgroundEditor(), playgroundTerminal()] });
    const once = applyLibHandlers(tree);
    expect(
      once.children.map((child) => child.attributes["data-briefing-lib"]),
    ).toEqual(["monaco", "xterm"]);
    expect(applyLibHandlers(once)).toEqual(once);
  });
});

describe("fig emission integration", () => {
  test("playground states emit selectable text into .fig", () => {
    const bundle = {
      version: 1,
      generatedAt: new Date().toISOString(),
      project: {
        folder: ".",
        name: "p",
        framework: "html",
        packageManager: null,
        devScript: null,
      },
      captureMode: "browser",
      theme: { light: {}, dark: {} },
      components: [],
      library: [],
      screens: [
        {
          route: "/playground",
          title: "playground",
          size: { name: "wide", width: 1366, height: 768 },
          root: node({ children: [playgroundEditor(), playgroundTerminal()] }),
        },
      ],
      warnings: [],
    };
    const message = readFig(generateFig(bundle), "Message").mensagem;
    const texts = JSON.stringify(message);
    expect(texts).toContain("const answer = 42;");
    expect(texts).toContain("file.txt");
    expect(texts).not.toContain("lib-frame");
  });

  test("decoded .fig lib node name mirrors captured selector", () => {
    // Regressão do CI do #13: classes sintéticas lib-* do handler
    // ficam fora do nome no .fig, que espelha o seletor capturado.
    // Com o sufixo, todo editor/terminal reprova fig.name.
    const guid = (localID) => ({ sessionID: 1, localID });
    const figNode = (localID, type, name, parent, w, h) => ({
      guid: guid(localID),
      type,
      name,
      parentIndex: { guid: guid(parent), position: String(localID) },
      transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 },
      size: { x: w, y: h },
      visible: true,
    });
    const nodes = [
      figNode(0, "DOCUMENT", "Document", 0, 0, 0),
      figNode(1, "CANVAS", "Page 1", 0, 0, 0),
      figNode(2, "FRAME", "/ · wide", 1, 1366, 768),
      figNode(3, "FRAME", "body", 2, 1366, 768),
      figNode(4, "FRAME", "div.monaco-editor.vs-dark", 3, 640, 320),
    ];
    const reference = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 1366, height: 768 },
          root: {
            id: "no:body",
            tag: "body",
            classes: [],
            rect: { x: 0, y: 0, width: 1366, height: 768 },
            children: [
              {
                id: "no:editor",
                tag: "div",
                classes: ["monaco-editor", "vs-dark"],
                attributes: { "data-briefing-reconhecido": "monaco" },
                rect: { x: 0, y: 0, width: 640, height: 320 },
                children: [],
              },
            ],
          },
        },
      ],
      components: [],
    };
    const { findings } = buildFigNodeMap(
      figNodesOf({ nodeChanges: nodes }),
      null,
      reference,
    );
    expect(
      findings.filter(
        (finding) =>
          finding.severity === "fail" && finding.field === "fig.name",
      ),
    ).toEqual([]);
  });
});

describe("meta handlers preserve structured children (icon glyph regression)", () => {
  const iconPath = () =>
    node({
      tag: "path",
      rect: { x: 3, y: 3, width: 14, height: 14 },
      attributes: { d: "M3 12h14M12 3v14" },
      styles: { stroke: "currentColor", fill: "none" },
    });
  test("iconify svg keeps its path, no synthetic span", () => {
    const svg = node({
      tag: "svg",
      classes: ["iconify"],
      attributes: { "data-icon": "lucide:home", viewBox: "0 0 24 24" },
      rect: { x: 0, y: 0, width: 20, height: 20 },
      children: [iconPath()],
    });
    const emitted = applyLibHandlers(svg);
    expect(emitted.children.map((c) => c.tag)).toEqual(["path"]);
  });
  test("tailwind button keeps svg icon and text structure", () => {
    const button = node({
      tag: "button",
      classes: ["flex", "items-center", "gap-2", "rounded-full"],
      rect: { x: 0, y: 0, width: 120, height: 40 },
      children: [
        node({
          tag: "svg",
          classes: ["lucide", "lucide-home"],
          attributes: { viewBox: "0 0 24 24" },
          rect: { x: 8, y: 10, width: 20, height: 20 },
          children: [iconPath()],
        }),
        node({ tag: "span", text: "Home", children: [] }),
      ],
    });
    const emitted = applyLibHandlers(button);
    expect(emitted.children.map((c) => c.tag)).toEqual(["svg", "span"]);
    expect(emitted.children[0].children.map((c) => c.tag)).toEqual(["path"]);
  });
});

describe("detect boundaries and declared-only handlers (audit)", () => {
  const plain = (classes, extra = {}) =>
    node({ classes, text: "hello", children: [], ...extra });
  test("prefix without boundary does not steal nodes", () => {
    expect(libKindOf(plain(["river"]))).not.toBe("rive");
    expect(libKindOf(plain(["slate-gray", "bg-slate-500"]))).not.toBe("slate");
    expect(libKindOf(plain(["v-custom-widget"]))).not.toBe("vuetify");
    expect(libKindOf(plain(["q-custom-widget"]))).not.toBe("quasar");
    expect(libKindOf(plain(["p-custom-widget"]))).not.toBe("primevue");
    expect(libKindOf(plain(["p-custom-widget"]))).not.toBe("primereact");
    expect(libKindOf(plain(["p-custom-widget"]))).not.toBe("primeng");
  });
  test("known component classes still detect", () => {
    expect(libKindOf(plain(["v-btn"]))).toBe("vuetify");
    expect(libKindOf(plain(["q-btn"]))).toBe("quasar");
    expect(libKindOf(plain(["p-button"]))).toBe("primevue");
  });
  test("declared-only state libs: plain node untouched, declared keeps text", () => {
    const untouched = plain(["card"]);
    expect(applyLibHandlers(untouched)).toBe(untouched);
    const declared = plain([], {
      attributes: { "data-briefing-reconhecido": "zustand" },
      children: [node({ tag: "span", text: "count 3", children: [] })],
    });
    const emitted = applyLibHandlers(declared);
    expect(emitted.attributes["data-briefing-lib"]).toBe("zustand");
    expect(emitted.children.map((c) => c.tag)).toEqual(["span"]);
    expect(emitted.children[0].text).toBe("count 3");
  });
});
