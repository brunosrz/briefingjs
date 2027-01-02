import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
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

function installRouterStub(root) {
  const pkg = join(root, "node_modules", "@tanstack", "react-router");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "@tanstack/react-router",
      version: "1.0.0",
      types: "index.d.ts",
    }),
  );
  writeFileSync(
    join(pkg, "index.d.ts"),
    "export declare const Outlet: () => unknown;",
  );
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

test("build e inspect sem entrada falham sem emitir ou inventar rota", () => {
  const root = fixture();
  const build = cli("build", root);
  expect(build.status).not.toBe(0);
  expect(build.stderr).toContain("ENTRY_REQUIRED");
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

test("inspect descobre entrada de roteador no projeto sem nomear arquivo ou iniciar servidor", () => {
  const root = fixture();
  writeFileSync(
    join(root, "src", "bootstrap.ts"),
    `
    import { createRouter as factory } from "@tanstack/react-router";
    import { routeTree } from "./tree";
    export const app = factory({ routeTree });
  `,
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    'import { Route } from "./route"; export const routeTree = Route;',
  );
  writeFileSync(
    join(root, "src", "route.tsx"),
    'import { createFileRoute } from "@tanstack/react-router"; export const Route = createFileRoute("/")({ component: App });',
  );
  const result = cli("inspect", root);
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.entry).toMatchObject({
    kind: "tanstack-router-candidate",
    file: join(root, "src", "bootstrap.ts"),
  });
  expect(output.routes).toEqual([expect.objectContaining({ id: "/" })]);
  expect(output.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "ROUTER_ENTRY_NOT_CONFIRMED" }),
    ]),
  );
});

test("inspect não escolhe silenciosamente entre dois roteadores diferentes", () => {
  const root = fixture();
  const source = `import { createRouter } from '@tanstack/react-router'; import { routeTree } from './tree'; export const router = createRouter({ routeTree });`;
  writeFileSync(join(root, "src", "first.ts"), source);
  writeFileSync(join(root, "src", "second.ts"), source);
  writeFileSync(join(root, "src", "tree.ts"), "export const routeTree = {}; ");
  const result = cli("inspect", root);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("ENTRY_DISCOVERY_AMBIGUOUS");
});

test("inspect informa cobertura estrutural JSX do grafo sem alegar emissão", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./view";');
  writeFileSync(
    join(root, "src", "view.tsx"),
    "export function View() { return <main><h1>Oi</h1></main>; }",
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    markupNodes: 3,
    status: "partial",
  });
});

test("inspect liga rota à função da página e mantém origem das raízes JSX", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./route";');
  writeFileSync(
    join(root, "src", "route.tsx"),
    `
    import { createFileRoute } from "@tanstack/react-router";
    export const Route = createFileRoute("/")({ component: Page });
    function Page() { return <main>Olá</main>; }
  `,
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).routes).toEqual([
    expect.objectContaining({
      id: "/",
      visual: expect.objectContaining({
        kind: "source-function",
        name: "Page",
        roots: expect.any(Array),
      }),
    }),
  ]);
});

test("inspect mantém layout raiz e origem do hook herdado sem criar rota extra", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./tree";');
  writeFileSync(
    join(root, "src", "root.tsx"),
    `
    import { createRootRouteWithContext } from '@tanstack/react-router';
    export const Route = createRootRouteWithContext()({ beforeLoad: guard, component: Root });
    function Root() { return <Outlet/>; }
  `,
  );
  writeFileSync(
    join(root, "src", "route.tsx"),
    `
    import { createFileRoute } from '@tanstack/react-router';
    export const Route = createFileRoute('/')({ component: Page }); function Page() { return <main/>; }
  `,
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    `
    import { Route as Root } from './root'; import { Route as Page } from './route';
    declare module '@tanstack/react-router' { interface FileRoutesByPath {
      '/': { id: '/'; fullPath: '/'; preLoaderRoute: typeof Page; parentRoute: typeof Root; }
    } }
  `,
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.routes).toHaveLength(1);
  expect(output.routes[0].manifest.parent.file).toBe(
    join(root, "src", "root.tsx"),
  );
  expect(output.layouts).toEqual([
    expect.objectContaining({
      id: "__root__",
      hooks: ["beforeLoad"],
      visual: expect.objectContaining({
        kind: "source-function",
        name: "Root",
      }),
    }),
  ]);
});

test("pai do manifesto sem definição reconhecida é limitação nomeada", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./tree";');
  writeFileSync(
    join(root, "src", "root.ts"),
    "export const Route = unknownFactory();",
  );
  writeFileSync(
    join(root, "src", "route.tsx"),
    `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { return <main/>; }`,
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    `import { Route as Root } from './root'; import { Route as Page } from './route'; declare module '@tanstack/react-router' { interface FileRoutesByPath { '/': { id: '/'; fullPath: '/'; preLoaderRoute: typeof Page; parentRoute: typeof Root; } } }`,
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "ROUTE_PARENT_DEFINITION_UNRESOLVED",
        id: "/",
      }),
    ]),
  );
});

test("inspect inclui a composição alcançável das páginas em ordem menor-primeiro", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), 'import "./route";');
  writeFileSync(
    join(root, "src", "route.tsx"),
    `
    import { createFileRoute } from '@tanstack/react-router'; import { Button } from './button';
    export const Route = createFileRoute('/')({ component: Page }); function Page() { return <Button/>; }
  `,
  );
  writeFileSync(
    join(root, "src", "button.tsx"),
    "export function Button() { return <button>OK</button>; }",
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  const composition = JSON.parse(result.stdout).composition;
  expect(
    composition.order.map(
      (id) => composition.components.find((item) => item.id === id).name,
    ),
  ).toEqual(["Button", "Page"]);
  expect(composition.uses).toHaveLength(1);
});

test("inspect encontra entrada HTML do Vite e inclui importações anteriores ao roteador", () => {
  const root = fixture();
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ devDependencies: { vite: "^8.0.0" } }),
  );
  writeFileSync(
    join(root, "index.html"),
    `<!doctype html><html><body><!-- <script type="module" src="/missing.ts"></script> --><script type="module" src="/src/main.tsx"></script></body></html>`,
  );
  writeFileSync(
    join(root, "src", "main.tsx"),
    `import './global'; import './router';`,
  );
  writeFileSync(
    join(root, "src", "global.ts"),
    `export const globalStyle = 'present';`,
  );
  writeFileSync(
    join(root, "src", "router.tsx"),
    `import { createRouter } from '@tanstack/react-router'; import { routeTree } from './tree'; export const router = createRouter({routeTree});`,
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    `import { Route } from './route'; export const routeTree = Route;`,
  );
  writeFileSync(
    join(root, "src", "route.tsx"),
    `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({component:Page}); function Page(){return <main/>}`,
  );
  const result = cli("inspect", root);
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.entry).toMatchObject({
    kind: "vite-html-candidate",
    file: join(root, "index.html"),
    scripts: [join(root, "src", "main.tsx")],
  });
  expect(output.modules).toBe(5);
  expect(output.routes).toEqual([expect.objectContaining({ id: "/" })]);
  expect(output.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "VITE_ENTRY_NOT_CONFIRMED" }),
    ]),
  );
});

test("inspect alcança CSS relativo e inventaria tokens com origem", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), `import './theme.css';`);
  writeFileSync(
    join(root, "src", "theme.css"),
    `:root { --surface: #fff; } .card { color: var(--surface); }`,
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.stylesheets).toEqual([
    expect.objectContaining({
      file: join(root, "src", "theme.css"),
      declarations: 2,
      customProperties: [
        expect.objectContaining({
          name: "--surface",
          origin: expect.objectContaining({
            file: join(root, "src", "theme.css"),
          }),
        }),
      ],
    }),
  ]);
  expect(output.styleTokens).toMatchObject({
    coverage: "source-syntax-only",
    tokens: [{ name: "--surface", declarations: [expect.anything()] }],
    references: [
      { name: "--surface", status: "scope-unresolved", declarations: 1 },
    ],
  });
});

test("inspect oferece plano estrutural único e bloqueia todas as páginas quando uma rota falha", () => {
  const root = fixture();
  installRouterStub(root);
  writeFileSync(join(root, "src", "entry.ts"), 'import "./tree";');
  writeFileSync(
    join(root, "src", "root.tsx"),
    `import { createRootRoute, Outlet } from '@tanstack/react-router'; export const Route = createRootRoute({ component: Root }); function Root() { return <div><Outlet/></div>; }`,
  );
  writeFileSync(
    join(root, "src", "page.tsx"),
    `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Page }); function Page() { return <main/>; }`,
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    `import { Route as Root } from './root'; import { Route as Page } from './page'; declare module '@tanstack/react-router' { interface FileRoutesByPath { '/': { id: '/'; fullPath: '/'; preLoaderRoute: typeof Page; parentRoute: typeof Root; } } }`,
  );
  const initial = cli("inspect", root, "--entry", "src/entry.ts");
  expect(initial.status).toBe(0);
  expect(JSON.parse(initial.stdout).sourceDocument).toMatchObject({
    ok: true,
    components: expect.arrayContaining([
      expect.objectContaining({
        definition: expect.objectContaining({ name: "Page" }),
        nodes: expect.arrayContaining([
          expect.objectContaining({
            source: expect.objectContaining({ kind: "element", tag: "main" }),
          }),
        ]),
      }),
    ]),
  });
  expect(JSON.parse(initial.stdout).sourcePlan).toMatchObject({
    ok: true,
    pages: [
      {
        path: "/",
        frames: [
          { measurement: "unmeasured" },
          { measurement: "unmeasured" },
          { measurement: "unmeasured" },
        ],
      },
    ],
  });
  mkdirSync(join(root, "export"), { recursive: true });
  const previous = join(root, "export", "briefingjs.fig");
  writeFileSync(previous, "previous artifact");
  const validBuild = cli("build", root, "--entry", "src/entry.ts");
  expect(validBuild.status).toBe(1);
  expect(validBuild.stderr).toContain("FIG_EMISSION_NOT_IMPLEMENTED");
  expect(existsSync(join(root, "briefingjs.fig"))).toBe(false);
  expect(readFileSync(previous, "utf8")).toBe("previous artifact");
  const paletteBuild = cli(
    "build",
    root,
    "--entry",
    "src/entry.ts",
    "--palette-jpg",
  );
  expect(paletteBuild.status).toBe(1);
  expect(paletteBuild.stderr).toContain("PALETTE_JPG_NOT_IMPLEMENTED");
  writeFileSync(
    join(root, "src", "page.tsx"),
    `import { createFileRoute } from '@tanstack/react-router'; export const Route = createFileRoute('/')({ component: Missing });`,
  );
  const broken = JSON.parse(
    cli("inspect", root, "--entry", "src/entry.ts").stdout,
  ).sourcePlan;
  expect(broken).toMatchObject({
    ok: false,
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_COMPONENT_UNRESOLVED" }),
    ]),
  });
  expect(broken.pages).toBeUndefined();
  const brokenBuild = cli("build", root, "--entry", "src/entry.ts");
  expect(brokenBuild.status).toBe(1);
  expect(JSON.parse(brokenBuild.stderr)).toMatchObject({
    code: "SOURCE_PLAN_INVALID",
    diagnostics: expect.arrayContaining([
      expect.objectContaining({ code: "ROUTE_COMPONENT_UNRESOLVED" }),
    ]),
  });
  expect(existsSync(join(root, "briefingjs.fig"))).toBe(false);
  expect(readFileSync(previous, "utf8")).toBe("previous artifact");
});

test("inspect lê index HTML puro sem tsconfig nem executar scripts", () => {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-html-"));
  directories.push(root);
  writeFileSync(
    join(root, "index.html"),
    '<!doctype html><link rel="stylesheet" href="site.css?v=1"><main><h1>Oi &amp; olá</h1><script>throw new Error("não executar")</script></main>',
  );
  writeFileSync(join(root, "site.css"), ":root { --brand: blue; }");
  const result = cli("inspect", root);
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output).toMatchObject({
    status: "partial",
    entry: { kind: "html-source-candidate", file: join(root, "index.html") },
    limitations: expect.arrayContaining([
      expect.objectContaining({ code: "HTML_ROUTES_UNCONFIRMED" }),
      expect.objectContaining({ code: "HTML_SCRIPT_BEHAVIOR_UNRESOLVED" }),
    ]),
  });
  expect(output.html.nodes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "text", value: "Oi & olá" }),
    ]),
  );
  expect(output.htmlStyles.links).toEqual([
    expect.objectContaining({
      href: "site.css?v=1",
      file: join(root, "site.css"),
    }),
  ]);
  expect(output.htmlScripts.scripts).toEqual([
    expect.objectContaining({
      kind: "inline",
      mode: "classic",
      analysis: expect.objectContaining({ ok: true }),
    }),
  ]);
  const build = cli("build", root);
  expect(build.status).toBe(1);
  expect(build.stderr).toContain("HTML_EMISSION_NOT_IMPLEMENTED");
  expect(build.stdout).toBe("");
  expect(existsSync(join(root, "briefingjs.fig"))).toBe(false);
});

test("inspect não segue index HTML fora da raiz do projeto", () => {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-html-"));
  const outside = mkdtempSync(join(tmpdir(), "briefingjs-other-"));
  directories.push(root, outside);
  writeFileSync(join(outside, "index.html"), "<main>fora</main>");
  symlinkSync(join(outside, "index.html"), join(root, "index.html"));
  const result = cli("inspect", root);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("HTML_ENTRY_OUTSIDE_PROJECT");
  expect(result.stdout).not.toContain("fora");
});

test("inspect liga JSX ao handler declarado e não infere a ação pelo rótulo", () => {
  const root = fixture();
  writeFileSync(join(root, "src", "entry.ts"), `import './view';`);
  writeFileSync(
    join(root, "src", "view.tsx"),
    `function toggle(){ return 1 } export function View(){return <button onClick={toggle}>Tema</button>}`,
  );
  const output = JSON.parse(
    cli("inspect", root, "--entry", "src/entry.ts").stdout,
  );
  expect(output.eventBindings).toEqual([
    expect.objectContaining({
      kind: "jsx-prop",
      name: "onClick",
      handler: expect.objectContaining({ kind: "reference", name: "toggle" }),
    }),
  ]);
  expect(output.interactions).toEqual([
    expect.objectContaining({
      handler: expect.objectContaining({
        kind: "source-function",
        identity: expect.objectContaining({ symbol: "toggle" }),
      }),
    }),
  ]);
  expect(output.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "INTERACTION_EFFECTS_UNRESOLVED" }),
    ]),
  );
});

test("inspect liga atualização direta de useState React ao handler", () => {
  const root = fixture();
  const react = join(root, "node_modules", "react");
  mkdirSync(react, { recursive: true });
  writeFileSync(
    join(react, "package.json"),
    '{"name":"react","types":"index.d.ts"}',
  );
  writeFileSync(
    join(react, "index.d.ts"),
    "export declare function useState<T>(v: T): [T, (v:T)=>void];",
  );
  writeFileSync(
    join(root, "src", "view.tsx"),
    `import {useState} from 'react'; export function View(){const [value,setValue]=useState('a');return <button onClick={()=>setValue('b')}/>}`,
  );
  const result = cli("inspect", root, "--entry", "src/view.tsx");
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.reactState.states).toHaveLength(1);
  expect(output.interactions[0].stateUpdates[0].state).toBe(
    output.reactState.states[0].id,
  );
  expect(output.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "REACT_STATE_EFFECTS_UNRESOLVED" }),
    ]),
  );
});

test("inspect lê geometria Lucide instalada sem declarar tradução Figma", () => {
  const root = fixture();
  const pkg = join(root, "node_modules", "lucide-react");
  mkdirSync(join(pkg, "dist", "esm", "icons"), { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "lucide-react",
      version: "1.0.0",
      main: "dist/index.cjs",
      module: "dist/esm/index.mjs",
      types: "dist/index.d.ts",
    }),
  );
  writeFileSync(join(pkg, "dist", "index.cjs"), "module.exports = {}; ");
  writeFileSync(
    join(pkg, "dist", "index.d.ts"),
    "export declare const Search: () => unknown;",
  );
  writeFileSync(
    join(pkg, "dist", "esm", "index.mjs"),
    "export { default as Search } from './icons/search.mjs';",
  );
  writeFileSync(
    join(pkg, "dist", "esm", "icons", "search.mjs"),
    "import createLucideIcon from '../createLucideIcon.mjs'; const data={name:'search',size:24,node:[['path',{d:'M1 2',key:'x'}]]}; const Search=createLucideIcon(data); export {Search as default};",
  );
  // A composição é alcançada a partir de uma rota declarada.
  writeFileSync(join(root, "src", "entry.ts"), "import './view';");
  writeFileSync(
    join(root, "src", "view.tsx"),
    "import {Search} from 'lucide-react'; import {createFileRoute} from '@tanstack/react-router'; export const Route=createFileRoute('/')({component:View}); function View(){return <Search/>}",
  );
  const result = cli("inspect", root, "--entry", "src/entry.ts");
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.lucide.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        exported: "Search",
        icon: expect.objectContaining({ name: "search" }),
      }),
    ]),
  );
  expect(output.lucideComponents).toMatchObject({
    ok: true,
    components: [
      expect.objectContaining({
        definition: expect.objectContaining({ name: "search" }),
      }),
    ],
    uses: [
      expect.objectContaining({
        origin: expect.objectContaining({ symbol: "Search" }),
      }),
    ],
    unresolved: [],
  });
  expect(output.lucideGraph).toMatchObject({
    ok: true,
    components: expect.arrayContaining([
      expect.objectContaining({ name: "search" }),
    ]),
    uses: [
      expect.objectContaining({
        origin: expect.objectContaining({ symbol: "Search" }),
      }),
    ],
  });
  expect(output.composition.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "COMPONENT_LIBRARY_UNSUPPORTED" }),
    ]),
  );
});

test("inspect preserva componente recursivo como inventário, com gate fechado", () => {
  const root = fixture();
  writeFileSync(
    join(root, "src", "recursive.tsx"),
    `import {createFileRoute} from '@tanstack/react-router'; export const Route=createFileRoute('/')({component:Page}); function Page(){return <main>{items.map(item=><Page key={item.id}/>)}</main>}`,
  );
  const result = cli("inspect", root, "--entry", "src/recursive.tsx");
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.sourceComponentInventory).toMatchObject({
    ok: true,
    coverage: "source-syntax-only",
    order: null,
    cycles: [
      expect.objectContaining({
        components: expect.any(Array),
        uses: expect.any(Array),
      }),
    ],
  });
  expect(output.sourceDocument).toMatchObject({
    ok: false,
    code: "SOURCE_PLAN_INVALID",
  });
});

test("inspect liga primitivas Radix instaladas ao grafo sem afirmar emissão", () => {
  const root = fixture();
  const pkg = join(root, "node_modules", "@radix-ui", "react-dialog");
  mkdirSync(join(pkg, "dist"), { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "@radix-ui/react-dialog",
      version: "1.3.1",
      main: "dist/index.cjs",
      module: "dist/index.mjs",
      types: "dist/index.d.ts",
    }),
  );
  writeFileSync(join(pkg, "dist", "index.cjs"), "throw Error('não executar')");
  writeFileSync(
    join(pkg, "dist", "index.d.ts"),
    "export declare const Root: () => unknown;",
  );
  writeFileSync(
    join(pkg, "dist", "index.mjs"),
    "var Dialog=()=>null; export {Dialog as Root};",
  );
  writeFileSync(
    join(root, "src", "view.tsx"),
    "import * as Dialog from '@radix-ui/react-dialog'; import {createFileRoute} from '@tanstack/react-router'; export const Route=createFileRoute('/')({component:View}); function View(){return <Dialog.Root/>}",
  );
  const result = cli("inspect", root, "--entry", "src/view.tsx");
  expect(result.status).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.radix.exports).toEqual([
    expect.objectContaining({
      exported: "Root",
      definition: expect.objectContaining({ symbol: "Dialog" }),
    }),
  ]);
  expect(output.radixGraph).toMatchObject({
    ok: true,
    coverage: "library-inventory-only",
    uses: [
      expect.objectContaining({
        origin: expect.objectContaining({ symbol: "Dialog.Root" }),
      }),
    ],
  });
  expect(output.composition.limitations).toContainEqual(
    expect.objectContaining({ code: "COMPONENT_LIBRARY_UNSUPPORTED" }),
  );
});

test("plano preserva Fragment importado do React sem inventar componente visual", () => {
  const root = fixture();
  installRouterStub(root);
  const pkg = join(root, "node_modules", "react");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({ name: "react", version: "19.0.0", types: "index.d.ts" }),
  );
  writeFileSync(
    join(pkg, "index.d.ts"),
    "export declare const Fragment: unique symbol;",
  );
  writeFileSync(join(root, "src", "entry.ts"), "import './tree';");
  writeFileSync(
    join(root, "src", "root.tsx"),
    "import {createRootRoute, Outlet} from '@tanstack/react-router'; export const Route=createRootRoute({component:Root}); function Root(){return <div><Outlet/></div>}",
  );
  writeFileSync(
    join(root, "src", "page.tsx"),
    "import {createFileRoute} from '@tanstack/react-router'; import {Fragment} from 'react'; export const Route=createFileRoute('/')({component:Page}); function Page(){return <Fragment><h1>A</h1><p>B</p></Fragment>}",
  );
  writeFileSync(
    join(root, "src", "tree.ts"),
    "import {Route as Root} from './root'; import {Route as Page} from './page'; declare module '@tanstack/react-router' { interface FileRoutesByPath { '/': {id:'/';fullPath:'/';preLoaderRoute:typeof Page;parentRoute:typeof Root;} } }",
  );
  const inspected = cli("inspect", root, "--entry", "src/entry.ts");
  expect(inspected.status).toBe(0);
  const data = JSON.parse(inspected.stdout);
  expect(data.sourcePlan.ok).toBe(true);
  const page = data.sourceDocument.components.find(
    (x) => x.definition.name === "Page",
  );
  expect(page.nodes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        transparent: expect.objectContaining({ kind: "react-fragment" }),
      }),
    ]),
  );
  expect(cli("build", root, "--entry", "src/entry.ts").stderr).toContain(
    "FIG_EMISSION_NOT_IMPLEMENTED",
  );
});
