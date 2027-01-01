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
});
