import { expect, test } from "bun:test";
import { createSourceFunctionResolver } from "../src/core/source-symbol-resolution.ts";
import { buildSourceModuleGraph } from "../src/parser/module-graph.ts";

function graphFor(files, targets) {
  return buildSourceModuleGraph(["/app/page.tsx"], {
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
            builder: "test",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "test",
          };
    },
  });
}

test("resolve alias importado e reexportado até a função original", () => {
  const files = {
    "/app/page.tsx": `import { Button as Save } from './barrel'; export function Page(){return <Save/>}`,
    "/app/barrel.ts": `export { Primary as Button } from './button'`,
    "/app/button.tsx": `export function Primary(){return <button/>}`,
  };
  const graph = graphFor(files, {
    "/app/page.tsx|./barrel": "/app/barrel.ts",
    "/app/barrel.ts|./button": "/app/button.tsx",
  });
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "Save", null),
  ).toMatchObject({
    kind: "resolved",
    file: "/app/button.tsx",
    definition: { name: "Primary" },
  });
});

test("símbolo local no escopo vence o import de mesmo nome", () => {
  const files = {
    "/app/page.tsx": `import { Button } from './button'; export function Page(){ function Button(){ return <i/> } return <Button/> }`,
    "/app/button.tsx": `export function Button(){return <button/>}`,
  };
  const graph = graphFor(files, {
    "/app/page.tsx|./button": "/app/button.tsx",
  });
  if (!graph.ok) throw new Error("graph");
  const module = graph.modules.find((m) => m.file === "/app/page.tsx");
  const page = module.analysis.functions.find((f) => f.name === "Page");
  expect(
    createSourceFunctionResolver(graph)(
      "/app/page.tsx",
      "Button",
      page.origin.start,
    ),
  ).toMatchObject({
    kind: "resolved",
    file: "/app/page.tsx",
    definition: { name: "Button", parentFunctionStart: page.origin.start },
  });
});

test("namespace importado resolve membro por export, símbolo ausente não vira componente", () => {
  const files = {
    "/app/page.tsx": `import * as UI from './ui'; export function Page(){return <UI.Button/>}`,
    "/app/ui.tsx": `export function Button(){return <button/>}`,
  };
  const graph = graphFor(files, { "/app/page.tsx|./ui": "/app/ui.tsx" });
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "UI.Button", null),
  ).toMatchObject({
    kind: "resolved",
    file: "/app/ui.tsx",
    definition: { name: "Button" },
  });
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "UI.Missing", null),
  ).toEqual({ kind: "unresolved" });
});

test("parâmetro ou variável local opaca impede reutilizar componente importado de mesmo nome", () => {
  const imported = `import { Button } from './button';`;
  const cases = [
    `${imported} export function Page(Button){ return <Button/> }`,
    `${imported} export function Page({ Button }){ return <Button/> }`,
    `${imported} export function Page(){ const Button = fallback; return <Button/> }`,
  ];
  for (const page of cases) {
    const graph = graphFor(
      {
        "/app/page.tsx": page,
        "/app/button.tsx": `export function Button(){return <button/>}`,
      },
      { "/app/page.tsx|./button": "/app/button.tsx" },
    );
    if (!graph.ok) throw new Error("graph");
    const module = graph.modules.find((m) => m.file === "/app/page.tsx");
    const scope = module.analysis.functions.find((f) => f.name === "Page")
      .origin.start;
    expect(
      createSourceFunctionResolver(graph)("/app/page.tsx", "Button", scope),
    ).toEqual({ kind: "unresolved" });
  }
});

test("declaração em bloco não vira componente acessível fora do bloco", () => {
  const source = `export function Page() { if (enabled) { function Button(){ return <button/> } } return <Button/>; }`;
  const graph = graphFor({ "/app/page.tsx": source }, {});
  if (!graph.ok) throw new Error("graph");
  const module = graph.modules.find((m) => m.file === "/app/page.tsx");
  const scope = module.analysis.functions.find((f) => f.name === "Page").origin
    .start;
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "Button", scope),
  ).toEqual({ kind: "unresolved" });
});

test("memo importado preserva identidade declarada e função interna", () => {
  const source = `import { memo as wrap } from 'react'; export const Sidebar = wrap(function Internal(){ return <aside/> });`;
  const graph = graphFor({ "/app/page.tsx": source }, {});
  if (!graph.ok) throw new Error("graph");
  const resolved = createSourceFunctionResolver(graph)(
    "/app/page.tsx",
    "Sidebar",
    null,
  );
  expect(resolved).toMatchObject({
    kind: "resolved",
    definition: { name: "Internal" },
    identity: { file: "/app/page.tsx", symbol: "Sidebar" },
    wrappers: ["react.memo"],
  });
});

test("função homônima não importada de React não é tratada como memo", () => {
  const source = `function memo(value){ return value } export const Sidebar = memo(function Internal(){ return <aside/> });`;
  const graph = graphFor({ "/app/page.tsx": source }, {});
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "Sidebar", null),
  ).toEqual({ kind: "unresolved" });
});

test("reconhece memo e forwardRef encadeados por namespace React", () => {
  const source = `import * as React from 'react'; export const Field = React.memo(React.forwardRef(function Inner(){ return <input/> }));`;
  const graph = graphFor({ "/app/page.tsx": source }, {});
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "Field", null),
  ).toMatchObject({
    kind: "resolved",
    identity: { symbol: "Field" },
    definition: { name: "Inner" },
    wrappers: ["react.memo", "react.forwardRef"],
  });
});

test("alias de primitivo Radix preserva a biblioteca e o componente de origem", () => {
  const files = {
    "/app/page.tsx": `import { Sheet } from './sheet'; export function Page(){ return <Sheet/> }`,
    "/app/sheet.tsx": `import * as DialogPrimitive from '@radix-ui/react-dialog'; export const Sheet = DialogPrimitive.Root;`,
  };
  const graph = buildSourceModuleGraph(["/app/page.tsx"], {
    read(file) {
      return files[file] === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source: files[file] };
    },
    resolve(from, specifier) {
      const external = specifier === "@radix-ui/react-dialog";
      const path = external
        ? "/deps/radix/index.d.ts"
        : specifier === "./sheet"
          ? "/app/sheet.tsx"
          : null;
      return path
        ? {
            kind: "resolved",
            from,
            specifier,
            path,
            external,
            engine: "builder",
            builder: "test",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "test",
          };
    },
  });
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "Sheet", null),
  ).toMatchObject({
    kind: "external",
    specifier: "@radix-ui/react-dialog",
    exported: "Root",
    aliases: [
      expect.objectContaining({ file: "/app/sheet.tsx", symbol: "Sheet" }),
    ],
  });
});

test("reexport de primitivo externo mantém nome público do projeto", () => {
  const files = {
    "/app/page.tsx": `import { Sheet } from './barrel'; export function Page(){return <Sheet/>}`,
    "/app/barrel.ts": `export { Root as Sheet } from '@radix-ui/react-dialog'`,
  };
  const graph = buildSourceModuleGraph(["/app/page.tsx"], {
    read(file) {
      return files[file] === undefined
        ? { kind: "read-error", file, reason: "missing" }
        : { kind: "source", file, source: files[file] };
    },
    resolve(from, specifier) {
      const external = specifier === "@radix-ui/react-dialog";
      const path = external
        ? "/deps/radix/index.d.ts"
        : specifier === "./barrel"
          ? "/app/barrel.ts"
          : null;
      return path
        ? {
            kind: "resolved",
            from,
            specifier,
            path,
            external,
            engine: "builder",
            builder: "test",
          }
        : {
            kind: "unresolved",
            from,
            specifier,
            engine: "builder",
            builder: "test",
          };
    },
  });
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "Sheet", null),
  ).toMatchObject({
    kind: "external",
    specifier: "@radix-ui/react-dialog",
    exported: "Root",
    aliases: [
      expect.objectContaining({ file: "/app/barrel.ts", symbol: "Sheet" }),
    ],
  });
});

test("preserva acesso a membro de import nomeado externo sem inventar implementação", () => {
  const source = `import { motion } from 'motion/react'; export function Page(){ return <motion.div/>; }`;
  const graph = buildSourceModuleGraph(["/app/page.tsx"], {
    read(file) {
      return file === "/app/page.tsx"
        ? { kind: "source", file, source }
        : { kind: "read-error", file, reason: "missing" };
    },
    resolve(from, specifier) {
      return {
        kind: "resolved",
        from,
        specifier,
        path: "/deps/motion/index.js",
        external: true,
        engine: "builder",
        builder: "test",
      };
    },
  });
  if (!graph.ok) throw new Error("graph");
  expect(
    createSourceFunctionResolver(graph)("/app/page.tsx", "motion.div", null),
  ).toMatchObject({
    kind: "external",
    specifier: "motion/react",
    exported: "motion",
    members: ["div"],
  });
});
