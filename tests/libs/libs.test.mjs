// Lib-specific Monaco/xterm handling: detect/extract/emit,
// registry priority, and playground-editor/playground-terminal
// fixtures faithful to the collapsed capture node the labs produce.
import { describe, expect, test } from "bun:test";
import { generateFig } from "../../src/emit/fig-bundle.ts";
import { readFig } from "../../src/emit/fig-file.ts";
import {
  applyLibHandlers,
  handlerFor,
  LIB_HANDLERS,
  libKindOf,
  monacoHandler,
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
    expect(emitted.children[0].text).toBe("$ ls\nfile.txt");
    expect(emitted.children[1].classes).toContain("lib-xterm-cursor");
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
  });
});
