import { expect, test } from "bun:test";
import { bindRouteSources } from "../src/core/route-source-binding.ts";
import { analyzeTanStackRoutes } from "../src/frameworks/tanstack-routes.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function graphFor(files, targets) {
  return buildSourceModuleGraph(["/app/route.tsx"], {
    read(file) {
      return files[file] === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source: files[file] };
    },
    resolve(from, specifier) {
      const path = targets[`${from}|${specifier}`];
      return path
        ? {
            kind: "resolved",
            from,
            specifier,
            path,
            external: false,
            engine: "builder",
            builder: "fixture",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "fixture",
          };
    },
  });
}
function route(file, source) {
  const result = analyzeTanStackRoutes(file, source);
  if (!result.ok) throw new Error("invalid fixture");
  return result.routes[0];
}

test("associa rota à função e às raízes JSX sem executar guard ou escolher estado", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/')({ component: Page, beforeLoad: guard });
function Page() { return ready ? <Main/> : <Fallback/>; }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  const [binding] = bindRouteSources([route(file, content)], graph);
  expect(binding.visual).toMatchObject({
    kind: "source-function",
    file,
    name: "Page",
  });
  expect(binding.visual.roots).toHaveLength(2);
  const module = graph.modules.find((item) => item.file === file);
  for (const id of binding.visual.roots)
    expect(module.analysis.markup.some((node) => node.id === id)).toBe(true);
});

test("segue import e reexport nomeados para a definição original", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; import { Screen as Page } from './barrel'; export const Route = createFileRoute('/')({ component: Page });`;
  const files = {
    [file]: content,
    "/app/barrel.ts": `export { View as Screen } from './view';`,
    "/app/view.tsx": `export function View() { return <main>Hello</main> }`,
  };
  const graph = graphFor(files, {
    "/app/route.tsx|./barrel": "/app/barrel.ts",
    "/app/barrel.ts|./view": "/app/view.tsx",
  });
  if (!graph.ok) throw new Error("invalid graph");
  const [binding] = bindRouteSources([route(file, content)], graph);
  expect(binding.visual).toMatchObject({
    kind: "source-function",
    file: "/app/view.tsx",
    name: "View",
  });
  expect(binding.visual.roots).toHaveLength(1);
});

test("função aninhada homônima não vira componente da rota", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Outer() { function Page(){ return <main/> } return null; }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  expect(
    bindRouteSources([route(file, content)], graph)[0].visual,
  ).toMatchObject({ kind: "unresolved", code: "ROUTE_COMPONENT_UNRESOLVED" });
});

test("não inventa JSX para função que retorna lógica não analisada", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { return renderDynamic(); }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  expect(
    bindRouteSources([route(file, content)], graph)[0].visual,
  ).toMatchObject({
    kind: "unresolved",
    code: "ROUTE_COMPONENT_MARKUP_UNAVAILABLE",
  });
});

test("opções espalhadas impedem afirmar componente efetivo da rota", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page, ...options }); function Page(){ return <main/>; }`;
  const analysis = analyzeTanStackRoutes(file, content);
  if (!analysis.ok) throw new Error("invalid fixture");
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  const [result] = bindRouteSources(
    analysis.routes,
    graph,
    analysis.limitations,
  );
  expect(result.visual).toEqual({
    kind: "unresolved",
    code: "ROUTE_OPTIONS_UNRESOLVED",
  });
});

test("JSX local não retornado não vira raiz visual da página", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { const unused = <Unused/>; return <Main/>; }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  const [result] = bindRouteSources([route(file, content)], graph);
  expect(result.visual.kind).toBe("source-function");
  const module = graph.modules.find((item) => item.file === file);
  const roots = module.analysis.markup.filter((node) =>
    result.visual.roots.includes(node.id),
  );
  expect(roots.map((node) => node.tag)).toEqual(["Main"]);
});

test("retorno por variável sem análise do fluxo não vira conteúdo inventado", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { const value = <Main/>; return value; }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  expect(bindRouteSources([route(file, content)], graph)[0].visual).toEqual({
    kind: "unresolved",
    code: "ROUTE_COMPONENT_MARKUP_UNAVAILABLE",
  });
});

test("JSX passado a função opaca não é presumido como retorno visual", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { return opaque(<Main/>); }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  expect(bindRouteSources([route(file, content)], graph)[0].visual).toEqual({
    kind: "unresolved",
    code: "ROUTE_COMPONENT_MARKUP_UNAVAILABLE",
  });
});

test("JSX usado como condição não é confundido com ramo retornado", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { return <Condition/> ? <Main/> : <Fallback/>; }`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  const [result] = bindRouteSources([route(file, content)], graph);
  const module = graph.modules.find((item) => item.file === file);
  const roots = module.analysis.markup.filter((node) =>
    result.visual.roots.includes(node.id),
  );
  expect(roots.map((node) => node.tag)).toEqual(["Main", "Fallback"]);
});

test("imports repetidos do mesmo módulo mantêm resolução única do componente", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; import { Page } from './view'; import { helper } from './view'; export const Route = createFileRoute('/')({ component: Page });`;
  const files = {
    [file]: content,
    "/app/view.tsx": `export function Page(){ return <main/> } export const helper = 1;`,
  };
  const graph = graphFor(files, { "/app/route.tsx|./view": "/app/view.tsx" });
  if (!graph.ok) throw new Error("invalid graph");
  expect(
    bindRouteSources([route(file, content)], graph)[0].visual,
  ).toMatchObject({ kind: "source-function", file: "/app/view.tsx" });
});

test("componente de rota com memo preserva a identidade exportada", () => {
  const file = "/app/route.tsx";
  const content = `import { createFileRoute } from '@tanstack/react-router'; import { memo } from 'react'; export const Route = createFileRoute('/')({ component: Page }); const Page = memo(function Inner(){ return <main/> });`;
  const graph = graphFor({ [file]: content }, {});
  if (!graph.ok) throw new Error("invalid graph");
  expect(
    bindRouteSources([route(file, content)], graph)[0].visual,
  ).toMatchObject({
    kind: "source-function",
    identity: { symbol: "Page" },
    name: "Inner",
    wrappers: ["react.memo"],
  });
});
