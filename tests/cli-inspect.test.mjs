import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const directories = [];
afterEach(() => {
  for (const path of directories.splice(0))
    rmSync(path, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-cli-"));
  directories.push(root);
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { module: "ESNext", moduleResolution: "Bundler" },
      include: ["src"],
    }),
  );
  writeFileSync(
    join(root, "src", "entry.ts"),
    'import { value } from "./child"; console.log(value);',
  );
  writeFileSync(join(root, "src", "child.ts"), "export const value = 1;");
  return root;
}

function cli(...args) {
  return spawnSync("bun", [resolve("src/cli/index.ts"), ...args], {
    encoding: "utf8",
  });
}

test("inspect percorre fonte com limitações declaradas, sem escrever no projeto", () => {
  const root = fixture();
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    status: "partial",
    modules: 2,
    edges: 1,
    limitations: expect.arrayContaining([
      expect.objectContaining({ code: "BUILDER_NOT_OBSERVED" }),
    ]),
  });
  expect(existsSync(join(root, "briefingjs.fig"))).toBe(false);
});

test("build ausente falha sem emitir e inspect sem entrada não inventa rota", () => {
  const root = fixture();
  const build = cli("build", root);
  expect(build.status).not.toBe(0);
  expect(build.stderr).toContain("BUILD_NOT_IMPLEMENTED");
  expect(existsSync(join(root, "briefingjs.fig"))).toBe(false);
  const inspect = cli("inspect", root);
  expect(inspect.status).not.toBe(0);
  expect(inspect.stderr).toContain("ENTRY_REQUIRED");
});

test("inspect inventaria declaração de rota alcançável sem executar a aplicação", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./route";');
  writeFileSync(
    join(root, "src", "route.tsx"),
    `
    import { createFileRoute } from "@tanstack/react-router";
    export const Route = createFileRoute("/session/$threadId")({ component: Session, beforeLoad: guard });
    function Session() { return <main />; }
  `,
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    routes: [
      expect.objectContaining({
        id: "/session/$threadId",
        availability: "parameterized",
        hooks: ["beforeLoad"],
      }),
    ],
    limitations: expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_URLS_NOT_CONFIRMED" }),
    ]),
  });
});

test("inspect associa rota ao manifesto alcançável pelo grafo, sem tomar ID como URL", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./tree";');
  writeFileSync(
    join(root, "src", "route.tsx"),
    `
    import { createFileRoute } from "@tanstack/react-router";
    export const Route = createFileRoute("/_shell/about")({ component: Page });
    function Page() { return <main />; }
  `,
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    `
    import { Route as AboutRoute } from "./route";
    declare module "@tanstack/react-router" {
      interface FileRoutesByPath {
        "/_shell/about": { id: "/_shell/about"; fullPath: "/about"; preLoaderRoute: typeof AboutRoute }
      }
    }
  `,
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).routes).toEqual([
    expect.objectContaining({
      id: "/_shell/about",
      manifest: expect.objectContaining({ fullPath: "/about" }),
    }),
  ]);
});
