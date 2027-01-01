import { expect, test } from "bun:test";
import { resolveSourceInteractions } from "../src/core/interaction-resolution.ts";
import { attachStateUpdates } from "../src/core/state-interactions.ts";
import { discoverReactState } from "../src/frameworks/react-state.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function sourceGraph(source) {
  const file = "/app/page.tsx";
  const graph = buildSourceModuleGraph([file], {
    read(path) {
      return path === file
        ? { kind: "source", file: path, source }
        : { kind: "read-error", file: path, reason: "missing" };
    },
    resolve(from, specifier) {
      return specifier === "react"
        ? {
            kind: "resolved",
            engine: "builder",
            builder: "test",
            from,
            specifier,
            path: "/external/react.js",
            external: true,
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
  if (!graph.ok) throw new Error(graph.code);
  return graph;
}

test("liga handler e chamada do setter ao estado React comprovado pelo import", () => {
  const graph = sourceGraph(
    `import {useState as state} from 'react'; export function Page(){const [mode,setMode]=state('dark');return <button onClick={()=>setMode('light')}>Idioma</button>}`,
  );
  const result = discoverReactState(graph);
  expect(result.states).toEqual([
    expect.objectContaining({
      framework: "react",
      valueName: "mode",
      setterName: "setMode",
      initial: expect.objectContaining({ kind: "string", value: "dark" }),
    }),
  ]);
  expect(result.updates).toEqual([
    expect.objectContaining({
      state: result.states[0].id,
      argument: expect.objectContaining({ kind: "string", value: "light" }),
    }),
  ]);
  const interactions = attachStateUpdates(
    resolveSourceInteractions(graph),
    result,
  );
  expect(interactions).toEqual([
    expect.objectContaining({
      stateUpdates: [expect.objectContaining({ state: result.states[0].id })],
    }),
  ]);
  expect(interactions[0].action).toBeUndefined();
});

test("import falso e hook sombreado não viram estado React", () => {
  const fake = sourceGraph(
    `function useState(x){return [x,()=>{}]} export function Page(){const [mode,setMode]=useState('dark');return <button onClick={()=>setMode('light')}/>}`,
  );
  expect(discoverReactState(fake).states).toEqual([]);
  const shadow = sourceGraph(
    `import {useState} from 'react'; export function Page(useState){const [mode,setMode]=useState('dark');return <button onClick={()=>setMode('light')}/>}`,
  );
  expect(discoverReactState(shadow).states).toEqual([]);
});

test("setter sombreado não atualiza o estado homônimo", () => {
  const graph = sourceGraph(
    `import * as React from 'react'; export function Page(){const [mode,setMode]=React.useState('dark');return <button onClick={(setMode)=>setMode('light')}/>}`,
  );
  const result = discoverReactState(graph);
  expect(result.states).toHaveLength(1);
  expect(result.updates).toEqual([]);
  expect(
    attachStateUpdates(resolveSourceInteractions(graph), result)[0]
      .stateUpdates,
  ).toEqual([]);
});
