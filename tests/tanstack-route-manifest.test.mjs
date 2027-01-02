import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  analyzeTanStackManifest,
  reconcileTanStackRoutes,
} from "../src/frameworks/tanstack-manifest.ts";
import { analyzeTanStackRoutes } from "../src/frameworks/tanstack-routes.ts";

const tree = `
import { Route as AboutImport } from './routes/_shell/about';
import { Route as UserImport } from './routes/users/$user';
declare module '@tanstack/react-router' {
  interface FileRoutesByPath {
    '/_shell/about': { id: '/_shell/about'; fullPath: '/about'; preLoaderRoute: typeof AboutImport; };
    '/users/$user': { id: '/users/$user'; fullPath: '/users/$user'; preLoaderRoute: typeof UserImport; };
  }
}`;
function route(file, id) {
  const result = analyzeTanStackRoutes(
    file,
    `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('${id}')({ component: Page });`,
  );
  if (!result.ok) throw new Error("invalid fixture");
  return result.routes[0];
}
function edge(target, specifier) {
  return { from: "/app/tree.ts", target, specifier, kind: "import" };
}

test("associa URL declarada no grafo ao arquivo de fonte correto sem executar app", () => {
  const manifest = analyzeTanStackManifest("/app/tree.ts", tree);
  expect(manifest.ok).toBe(true);
  if (!manifest.ok) throw new Error("invalid manifest");
  expect(manifest.entries).toHaveLength(2);
  const source = [
    route("/app/routes/_shell/about.tsx", "/_shell/about"),
    route("/app/routes/users/$user.tsx", "/users/$user"),
  ];
  const result = reconcileTanStackRoutes(source, manifest.entries, [
    edge(source[0].origin.file, "./routes/_shell/about"),
    edge(source[1].origin.file, "./routes/users/$user"),
  ]);
  expect(result.routes).toEqual([
    expect.objectContaining({
      id: "/_shell/about",
      manifest: expect.objectContaining({ fullPath: "/about" }),
    }),
    expect.objectContaining({
      id: "/users/$user",
      availability: "parameterized",
      manifest: expect.objectContaining({ fullPath: "/users/$user" }),
    }),
  ]);
  expect(result.limitations).toEqual([]);
});

test("não vincula manifesto obsoleto ou import que aponta para arquivo diferente", () => {
  const manifest = analyzeTanStackManifest("/app/tree.ts", tree);
  if (!manifest.ok) throw new Error("invalid manifest");
  const source = [route("/app/routes/_shell/about.tsx", "/_shell/about")];
  const result = reconcileTanStackRoutes(source, manifest.entries, [
    edge("/app/other.tsx", "./routes/_shell/about"),
  ]);
  expect(result.routes[0].manifest).toBeNull();
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_MANIFEST_UNMATCHED" }),
      expect.objectContaining({ code: "SOURCE_ROUTE_UNMATCHED" }),
    ]),
  );
});

test("não presume URL quando mesmo arquivo e identificador têm declarações conflitantes", () => {
  const conflict = tree.replace("fullPath: '/about'", "fullPath: '/different'");
  const one = analyzeTanStackManifest("/app/tree.ts", tree);
  const two = analyzeTanStackManifest("/app/tree.ts", conflict);
  if (!one.ok || !two.ok) throw new Error("invalid manifest");
  const source = [route("/app/routes/_shell/about.tsx", "/_shell/about")];
  const result = reconcileTanStackRoutes(
    source,
    [...one.entries, ...two.entries],
    [edge(source[0].origin.file, "./routes/_shell/about")],
  );
  expect(result.routes[0].manifest).toBeNull();
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_MANIFEST_AMBIGUOUS" }),
    ]),
  );
});

test("lê evidência do manifesto real do lab sem alterar arquivo gerado", () => {
  const file = resolve("labs/tanstack/src/routeTree.gen.ts");
  const result = analyzeTanStackManifest(file, readFileSync(file, "utf8"));
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("invalid manifest");
  expect(result.entries).toEqual([
    expect.objectContaining({
      id: "/",
      fullPath: "/",
      specifier: "./routes/index",
    }),
  ]);
});

test("pai presente sem import correspondente é limitação e não vira relação inventada", () => {
  const broken = tree.replace(
    "preLoaderRoute: typeof AboutImport;",
    "preLoaderRoute: typeof AboutImport; parentRoute: typeof UnknownRoute;",
  );
  const manifest = analyzeTanStackManifest("/app/tree.ts", broken);
  expect(manifest.ok).toBe(true);
  if (!manifest.ok) throw new Error("invalid manifest");
  expect(manifest.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_MANIFEST_PARENT_UNRESOLVED" }),
    ]),
  );
});

test("pai importado cuja aresta não resolve é declarado no relatório", () => {
  const broken = tree
    .replace(
      "import { Route as AboutImport }",
      "import { Route as Root } from './root'; import { Route as AboutImport }",
    )
    .replace(
      "preLoaderRoute: typeof AboutImport;",
      "preLoaderRoute: typeof AboutImport; parentRoute: typeof Root;",
    );
  const manifest = analyzeTanStackManifest("/app/tree.ts", broken);
  if (!manifest.ok) throw new Error("invalid manifest");
  const source = [route("/app/routes/_shell/about.tsx", "/_shell/about")];
  const result = reconcileTanStackRoutes(source, manifest.entries, [
    edge(source[0].origin.file, "./routes/_shell/about"),
  ]);
  expect(result.routes[0].manifest.parent).toBeNull();
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_PARENT_UNRESOLVED" }),
    ]),
  );
});

test("resolve pai aninhado pela variável update ligada ao import", () => {
  const input = `import { Route as ParentImport } from './parent'; import { Route as ChildImport } from './child';
  const Parent = ParentImport.update({ id: '/parent' });
  declare module '@tanstack/react-router' { interface FileRoutesByPath {
    '/parent/child': { id: '/parent/child'; fullPath: '/parent/child'; preLoaderRoute: typeof ChildImport; parentRoute: typeof Parent; }
  } }`;
  const manifest = analyzeTanStackManifest("/app/tree.ts", input);
  if (!manifest.ok) throw new Error("invalid manifest");
  expect(manifest.entries[0]).toMatchObject({
    specifier: "./child",
    parentSpecifier: "./parent",
  });
  expect(manifest.limitations).toEqual([]);
});
