import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  createInferredTypeScriptResolver,
  createTypeScriptResolver,
} from "../src/parser/module-resolution.ts";

const directories = [];
afterEach(() => {
  for (const path of directories.splice(0))
    rmSync(path, { recursive: true, force: true });
});

test("resolução inferida acompanha import relativo sem inventar alias", () => {
  const root = project("{}");
  const resolver = createInferredTypeScriptResolver(root);
  expect(resolver.ok).toBe(true);
  const from = join(root, "src", "page.tsx");
  expect(resolver.resolve(from, "./ui/button")).toMatchObject({
    kind: "resolved",
    engine: "typescript-inferred",
    root,
    path: join(root, "src", "ui", "button.tsx"),
  });
  expect(resolver.resolve(from, "@/ui/button")).toMatchObject({
    kind: "unresolved",
    engine: "typescript-inferred",
  });
});

function project(config) {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-resolution-"));
  directories.push(root);
  mkdirSync(join(root, "src", "ui"), { recursive: true });
  writeFileSync(join(root, "tsconfig.json"), config);
  writeFileSync(
    join(root, "src", "page.tsx"),
    'import Button from "@/ui/button";',
  );
  writeFileSync(
    join(root, "src", "ui", "button.tsx"),
    "export default function Button() { return null; }",
  );
  return root;
}

describe("resolução TypeScript com proveniência", () => {
  test("resolve alias por configuração e mantém ausente como não resolvido", () => {
    const root = project(
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: { "@/*": ["src/*"] },
          module: "ESNext",
          moduleResolution: "Bundler",
        },
      }),
    );
    const resolver = createTypeScriptResolver(join(root, "tsconfig.json"));
    expect(resolver.ok).toBe(true);
    if (!resolver.ok) throw new Error("Expected valid config");
    expect(
      resolver.resolve(join(root, "src", "page.tsx"), "@/ui/button"),
    ).toMatchObject({
      kind: "resolved",
      path: join(root, "src", "ui", "button.tsx"),
      engine: "typescript",
    });
    expect(
      resolver.resolve(join(root, "src", "page.tsx"), "@/ui/missing"),
    ).toMatchObject({
      kind: "unresolved",
      specifier: "@/ui/missing",
      engine: "typescript",
    });
  });

  test("não transforma configuração inválida em projeto vazio", () => {
    const root = project("{ invalid }");
    expect(createTypeScriptResolver(join(root, "tsconfig.json"))).toMatchObject(
      {
        ok: false,
        code: "CONFIG_INVALID",
      },
    );
  });

  test("resolve import real da rota TanStack e identifica a configuração usada", () => {
    const config = resolve("labs/tanstack/tsconfig.json");
    const resolver = createTypeScriptResolver(config);
    expect(resolver.ok).toBe(true);
    if (!resolver.ok) throw new Error("Expected valid lab config");
    expect(
      resolver.resolve(
        resolve("labs/tanstack/src/routes/index.tsx"),
        "../components/pagina",
      ),
    ).toMatchObject({
      kind: "resolved",
      path: resolve("labs/tanstack/src/components/pagina.tsx"),
      config,
      engine: "typescript",
    });
  });
});

test("resolve CSS relativo exato sem depender da resolução de tipos", () => {
  const root = project(
    JSON.stringify({
      compilerOptions: { module: "ESNext", moduleResolution: "Bundler" },
    }),
  );
  writeFileSync(join(root, "src", "theme.css"), ":root { --fg: #fff; }");
  const resolver = createTypeScriptResolver(join(root, "tsconfig.json"));
  if (!resolver.ok) throw new Error("config");
  expect(
    resolver.resolve(join(root, "src", "page.tsx"), "./theme.css"),
  ).toMatchObject({
    kind: "resolved",
    engine: "source",
    format: "css-relative",
    path: join(root, "src", "theme.css"),
    external: false,
  });
  expect(
    resolver.resolve(join(root, "src", "page.tsx"), "./missing.css"),
  ).toMatchObject({ kind: "unresolved" });
  expect(
    resolver.resolve(join(root, "src", "page.tsx"), "./theme.css?inline"),
  ).toMatchObject({ kind: "unresolved" });
});
