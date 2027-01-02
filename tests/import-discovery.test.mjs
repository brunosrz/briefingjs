import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { analyzeSource } from "../src/parser/source.ts";

describe("descoberta de imports na fonte", () => {
  test("preserva pacote, alias, fronteira de tipo e side effect", () => {
    const source = [
      'import DefaultThing, { Root as LocalRoot, type Options } from "@radix-ui/react-tabs";',
      'import * as Tabs from "@radix-ui/react-tabs";',
      'import type { Foo } from "./types";',
      'import "./theme.css";',
      'const text = "import Fake from \\"ignored\\"";',
      '// import Fake from "commented";',
    ].join("\n");
    const result = analyzeSource("src/feature.tsx", source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.imports).toHaveLength(4);
    expect(result.imports[0]).toMatchObject({
      specifier: "@radix-ui/react-tabs",
      bindings: [
        { kind: "default", local: "DefaultThing", typeOnly: false },
        {
          kind: "named",
          imported: "Root",
          local: "LocalRoot",
          typeOnly: false,
        },
        {
          kind: "named",
          imported: "Options",
          local: "Options",
          typeOnly: true,
        },
      ],
    });
    expect(result.imports[1].bindings).toEqual([
      { kind: "namespace", local: "Tabs", typeOnly: false },
    ]);
    expect(result.imports[2].bindings[0].typeOnly).toBe(true);
    expect(result.imports[3].bindings).toEqual([]);
    expect(result.imports[3].sideEffect).toBe(true);
    expect(result.imports[0].origin.file).toBe("src/feature.tsx");
    expect(
      source.slice(
        result.imports[0].origin.start,
        result.imports[0].origin.end,
      ),
    ).toContain("LocalRoot");
  });

  test("declara import dinâmico em vez de inventar destino", () => {
    const result = analyzeSource(
      "src/load.ts",
      'import("./fixed"); import(path);',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.dynamic).toEqual([
      expect.objectContaining({ kind: "literal", specifier: "./fixed" }),
      expect.objectContaining({ kind: "unresolved" }),
    ]);
  });

  test("erro de sintaxe não vira inventário completo vazio", () => {
    const result = analyzeSource(
      "src/broken.tsx",
      'import { Broken from "lib";',
    );
    expect(result).toMatchObject({ ok: false, code: "SOURCE_SYNTAX_ERROR" });
  });

  test("registra usos JSX com identidade de origem, sem inventar componente por nome", () => {
    const source = [
      'const example = "<Fake />";',
      "export function Panel() {",
      "  return <main><Tabs.Root><Button /><Button /></Tabs.Root></main>;",
      "}",
    ].join("\n");
    const result = analyzeSource("src/panel.tsx", source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(
      result.markup
        .filter((node) => node.kind === "element")
        .map((entry) => entry.tag),
    ).toEqual(["main", "Tabs.Root", "Button", "Button"]);
    const buttons = result.markup
      .filter((node) => node.kind === "element")
      .filter((entry) => entry.tag === "Button");
    expect(buttons[0].origin.start).not.toBe(buttons[1].origin.start);
    for (const entry of result.markup.filter(
      (node) => node.kind === "element",
    )) {
      expect(source.slice(entry.origin.start, entry.origin.end)).toContain(
        entry.tag,
      );
      expect(entry.origin.file).toBe("src/panel.tsx");
    }
  });

  test("associa marcação JSX ao escopo da função mais próxima", () => {
    const source = [
      "function Panel() {",
      "  const render = () => <span />;",
      "  return <main>{render()}<Button /></main>;",
      "}",
      "const outside = <section />;",
    ].join("\n");
    const result = analyzeSource("src/panel.tsx", source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    const panel = result.functions.find((entry) => entry.name === "Panel");
    const render = result.functions.find((entry) => entry.name === "render");
    expect(panel).toBeDefined();
    expect(render).toBeDefined();
    expect(
      result.markup
        .filter((node) => node.kind === "element")
        .find((entry) => entry.tag === "span").functionStart,
    ).toBe(render.origin.start);
    expect(
      result.markup
        .filter((node) => node.kind === "element")
        .find((entry) => entry.tag === "Button").functionStart,
    ).toBe(panel.origin.start);
    expect(
      result.markup
        .filter((node) => node.kind === "element")
        .find((entry) => entry.tag === "section").functionStart,
    ).toBeNull();
  });

  test("preserva exports e reexports com origem, aliases e fronteira de tipo", () => {
    const source = [
      'export { Button as Save, type ButtonProps } from "./button";',
      'export * as Icons from "./icons";',
      'export * from "./common";',
      "export { Panel as default };",
      "export const Panel = () => <div />;",
      "export default function App() { return <Panel />; }",
    ].join("\n");
    const result = analyzeSource("src/index.tsx", source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.exports).toEqual([
      expect.objectContaining({
        kind: "named",
        local: "Button",
        exported: "Save",
        from: "./button",
        typeOnly: false,
      }),
      expect.objectContaining({
        kind: "named",
        local: "ButtonProps",
        exported: "ButtonProps",
        from: "./button",
        typeOnly: true,
      }),
      expect.objectContaining({ kind: "all", alias: "Icons", from: "./icons" }),
      expect.objectContaining({ kind: "all", alias: null, from: "./common" }),
      expect.objectContaining({
        kind: "named",
        local: "Panel",
        exported: "default",
        from: null,
      }),
      expect.objectContaining({
        kind: "declaration",
        local: "Panel",
        exported: "Panel",
      }),
      expect.objectContaining({
        kind: "declaration",
        local: "App",
        exported: "default",
      }),
    ]);
    for (const entry of result.exports)
      expect(entry.origin.file).toBe("src/index.tsx");
  });

  test("declara exports obtidos por desestruturação sem perder aliases locais", () => {
    const result = analyzeSource(
      "src/index.ts",
      "export const {x: local, nested: { inner }} = values;",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.exports.map((entry) => entry.exported)).toEqual([
      "local",
      "inner",
    ]);
  });

  test("não declara exports ambientais como valores garantidos em execução", () => {
    const result = analyzeSource(
      "src/types.ts",
      "export declare const external: string; export interface Props {}",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.exports).toEqual([
      expect.objectContaining({
        exported: "external",
        typeOnly: false,
        ambient: true,
      }),
      expect.objectContaining({ exported: "Props", typeOnly: true }),
    ]);
  });

  test("declarações em arquivo .d.ts são ambientais sem exigir declare explícito", () => {
    const result = analyzeSource(
      "src/entry.d.ts",
      "export function run(): void;",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.exports[0]).toMatchObject({ exported: "run", ambient: true });
  });

  test("não interpreta arquivo Vue como se fosse fonte TypeScript", () => {
    expect(
      analyzeSource("src/View.vue", "<template><div /></template>"),
    ).toMatchObject({ ok: false, code: "SOURCE_FORMAT_UNSUPPORTED" });
  });

  test("separa import de tipo do import dinâmico executável no terminal TanStack", () => {
    const file = "labs/tanstack/src/components/terminal.tsx";
    const result = analyzeSource(file, readFileSync(file, "utf8"));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Unexpected syntax error");
    expect(result.typeImports).toContainEqual(
      expect.objectContaining({
        specifier: "mathjs",
        typeOf: true,
        origin: expect.objectContaining({ file }),
      }),
    );
    expect(result.dynamic).toContainEqual(
      expect.objectContaining({
        kind: "literal",
        specifier: "mathjs",
      }),
    );
  });
});

test("estrutura JSX preserva composição, texto, propriedades e expressões com proveniência", () => {
  const source = `function Card({ title, image, active }) {
    return <article className="p-4" {...props}><h2>{title}</h2><img src={image} />Texto {active && <Badge />}</article>;
  }`;
  const result = analyzeSource("src/card.tsx", source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("invalid fixture");
  const nodes = result.markup;
  const article = nodes.find(
    (node) => node.kind === "element" && node.tag === "article",
  );
  const heading = nodes.find(
    (node) => node.kind === "element" && node.tag === "h2",
  );
  const image = nodes.find(
    (node) => node.kind === "element" && node.tag === "img",
  );
  const badge = nodes.find(
    (node) => node.kind === "element" && node.tag === "Badge",
  );
  expect(article.parent).toBeNull();
  expect(heading.parent).toBe(article.id);
  expect(image.parent).toBe(article.id);
  expect(article.attributes).toEqual([
    expect.objectContaining({
      kind: "literal",
      name: "className",
      value: "p-4",
    }),
    expect.objectContaining({ kind: "spread" }),
  ]);
  expect(image.attributes).toEqual([
    expect.objectContaining({ kind: "expression", name: "src" }),
  ]);
  expect(nodes).toContainEqual(
    expect.objectContaining({
      kind: "text",
      raw: "Texto ",
      parent: article.id,
    }),
  );
  const expression = nodes.find((node) => node.id === badge.parent);
  expect(expression).toMatchObject({ kind: "expression", parent: article.id });
  expect(
    source.slice(expression.origin.start, expression.origin.end),
  ).toContain("active &&");
  expect(badge.functionStart).toBe(article.functionStart);
  expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length);
});

test("preserva fragmentos e conteúdo JSX de atributo sem tratá-lo como filho visual", () => {
  const source = `const render = () => <><Panel slot={<Badge />} /><p>Hello</p></>;`;
  const result = analyzeSource("src/panel.tsx", source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("invalid fixture");
  const fragment = result.markup.find((node) => node.kind === "fragment");
  const panel = result.markup.find(
    (node) => node.kind === "element" && node.tag === "Panel",
  );
  const badge = result.markup.find(
    (node) => node.kind === "element" && node.tag === "Badge",
  );
  const expression = result.markup.find((node) => node.id === badge.parent);
  expect(panel.parent).toBe(fragment.id);
  expect(expression).toMatchObject({
    kind: "expression",
    parent: panel.id,
    placement: "attribute",
  });
  expect(panel.attributes).toEqual([
    expect.objectContaining({
      kind: "expression",
      name: "slot",
      expression: expression.id,
    }),
  ]);
});

test("ramos condicionais na raiz mantêm contexto sem escolher estado", () => {
  const source = `function Page() { return ready ? <View /> : <Login />; }`;
  const result = analyzeSource("src/page.tsx", source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("invalid fixture");
  const roots = result.markup.filter(
    (node) => node.kind === "element" && node.parent === null,
  );
  expect(roots.map((node) => node.tag)).toEqual(["View", "Login"]);
  for (const root of roots)
    expect(source.slice(root.context.start, root.context.end)).toContain(
      "ready ?",
    );
});

test("espaços JSX preservam intervalo próprio e não duplicam identidade do próximo elemento", () => {
  const source = `function Page(){ return <main>\n  <Header />\n  <section />\n</main>; }`;
  const result = analyzeSource("src/page.tsx", source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("invalid fixture");
  const ids = result.markup.map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  const whitespace = result.markup.filter((node) => node.kind === "text");
  expect(whitespace.length).toBeGreaterThan(0);
  for (const node of whitespace) {
    expect(node.origin.end).toBeGreaterThan(node.origin.start);
    expect(source.slice(node.origin.start, node.origin.end)).toBe(node.raw);
  }
});

test("escopo léxico distingue componente de rota de função homônima aninhada", () => {
  const source = `function Page() { function Child() { return <span/> } return <Child/> }`;
  const result = analyzeSource("src/page.tsx", source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("invalid fixture");
  const page = result.functions.find((item) => item.name === "Page");
  const child = result.functions.find((item) => item.name === "Child");
  expect(page.parentFunctionStart).toBeNull();
  expect(child.parentFunctionStart).toBe(page.origin.start);
});
