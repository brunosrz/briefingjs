import { expect, test } from "bun:test";
import { resolveSourceInteractions } from "../src/core/interaction-resolution.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function graph(files) {
  const result = buildSourceModuleGraph(["/app/page.tsx"], {
    read(file) {
      return files[file] === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source: files[file] };
    },
    resolve(from, specifier) {
      const path = specifier === "./handlers" ? "/app/handlers.ts" : null;
      return path
        ? {
            kind: "resolved",
            engine: "builder",
            builder: "test",
            from,
            specifier,
            path,
            external: false,
          }
        : {
            kind: "unresolved",
            engine: "builder",
            builder: "test",
            from,
            specifier,
          };
    },
  });
  if (!result.ok) throw new Error(result.code);
  return result;
}

test("resolve handler importado e função inline sem inferir efeito", () => {
  const sourceGraph = graph({
    "/app/page.tsx": `import { toggle } from './handlers'; export function Page(){return <><button onClick={toggle}>Idioma</button><button onClick={()=>toggle()}/></>}`,
    "/app/handlers.ts": `export function toggle(){return 'unknown effect';}`,
  });
  const resolved = resolveSourceInteractions(sourceGraph);
  expect(resolved).toEqual([
    expect.objectContaining({
      binding: expect.objectContaining({ kind: "jsx-prop", name: "onClick" }),
      handler: expect.objectContaining({
        kind: "source-function",
        file: "/app/handlers.ts",
        identity: expect.objectContaining({ symbol: "toggle" }),
      }),
    }),
    expect.objectContaining({
      binding: expect.objectContaining({ kind: "jsx-prop", name: "onClick" }),
      handler: expect.objectContaining({
        kind: "inline-function",
        file: "/app/page.tsx",
      }),
    }),
  ]);
  expect(resolved[0].action).toBeUndefined();
});

test("parâmetro sombreado não vira import; chamada dinâmica não vira função", () => {
  const sourceGraph = graph({
    "/app/page.tsx": `import { toggle } from './handlers'; export function Page({toggle}){return <><button onClick={toggle}/><button onClick={getHandler()}/></>}`,
    "/app/handlers.ts": `export function toggle(){}`,
  });
  expect(
    resolveSourceInteractions(sourceGraph).map((item) => item.handler.kind),
  ).toEqual(["unresolved", "dynamic"]);
  expect(
    resolveSourceInteractions(sourceGraph).map((item) => item.calls),
  ).toEqual([null, null]);
});

test("expõe chamadas e atribuições do handler com proveniência sem classificá-las por nome", () => {
  const sourceGraph = graph({
    "/app/page.tsx": `export function Page(){const [theme,setTheme]=useState('dark'); return <button onClick={() => { if (theme === 'dark') setTheme('light'); else document.documentElement.dataset.theme='dark'; }}>Trocar</button>}`,
  });
  const result = resolveSourceInteractions(sourceGraph);
  expect(result).toHaveLength(1);
  expect(result[0].calls).toEqual([
    expect.objectContaining({
      callee: expect.objectContaining({ text: "setTheme" }),
      arguments: [expect.objectContaining({ kind: "literal", value: "light" })],
      context: expect.any(Array),
    }),
  ]);
  expect(result[0].writes).toEqual([
    expect.objectContaining({
      target: expect.objectContaining({
        text: "document.documentElement.dataset.theme",
      }),
      operator: "=",
      context: expect.any(Array),
    }),
  ]);
  expect(result[0].action).toBeUndefined();
  expect(result[0].calls[0].context.length).toBeGreaterThan(0);
  expect(result[0].writes[0].context.length).toBeGreaterThan(0);
});

test("não atribui ao handler chamadas de callback aninhado que não foi executado", () => {
  const sourceGraph = graph({
    "/app/page.tsx": `export function Page(){return <button onClick={() => { const later=()=>save(); schedule(later); }}>OK</button>}`,
  });
  const [interaction] = resolveSourceInteractions(sourceGraph);
  expect(interaction.calls.map((call) => call.callee.text)).toEqual([
    "schedule",
  ]);
});
