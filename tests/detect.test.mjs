// Testes reais de detecção: fixture por builder (config/deps no
// disco), monorepo, config inválida legível e override respeitado.
// bun test tests/detect.test.mjs
import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  detectBuilder,
  detectPackageManager,
  detectSite,
  discoverConfig,
  discoverSites,
  loadOrDiscoverInfo,
  resolveCapture,
  resolveSites,
  validateConfig,
} from "../src/detect/detect.ts";

function fixture(arquivos) {
  const root = mkdtempSync(join(tmpdir(), "briefing-detect-"));
  for (const [name, conteudo] of Object.entries(arquivos)) {
    const path = join(root, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(
      path,
      typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo),
    );
  }
  return root;
}
const pkg = (deps) => ({ name: "fixture", dependencies: deps });

describe("fixture por builder", () => {
  const casos = [
    ["html", { "index.html": "<html></html>" }],
    [
      "vite",
      {
        "vite.config.ts": "export default {}",
        "package.json": pkg({ vite: "^6" }),
      },
    ],
    ["vite", { "package.json": pkg({ vite: "^6" }) }],
    [
      "nitro",
      {
        "vite.config.ts":
          'import { nitro } from "nitro/vite"; export default { plugins: [nitro()] }',
        "package.json": pkg({ vite: "^6", nitro: "^3" }),
      },
    ],
    [
      "nitro",
      {
        "nitro.config.ts": "export default {}",
        "package.json": pkg({ nitro: "^3" }),
      },
    ],
    [
      "next",
      {
        "next.config.mjs": "export default {}",
        "package.json": pkg({ next: "^15" }),
      },
    ],
    [
      "nuxt",
      {
        "nuxt.config.ts": "export default {}",
        "package.json": pkg({ nuxt: "^4" }),
      },
    ],
    [
      "astro",
      {
        "astro.config.mjs": "export default {}",
        "package.json": pkg({ astro: "^5" }),
      },
    ],
    [
      "sveltekit",
      {
        "svelte.config.js": "export default {}",
        "package.json": pkg({ "@sveltejs/kit": "^2", svelte: "^5" }),
      },
    ],
    [
      "angular",
      { "angular.json": "{}", "package.json": pkg({ "@angular/core": "^19" }) },
    ],
    [
      "remix",
      {
        "remix.config.js": "export default {}",
        "package.json": pkg({ "@remix-run/node": "^2" }),
      },
    ],
    [
      "remix",
      {
        "vite.config.ts":
          'import { vitePlugin as remix } from "@remix-run/dev"; export default { plugins: [remix()] }',
        "package.json": pkg({ vite: "^6", "@remix-run/react": "^2" }),
      },
    ],
    [
      "solid",
      { "package.json": pkg({ "@solidjs/start": "^1", "solid-js": "^1" }) },
    ],
    [
      "solid",
      {
        "vite.config.ts":
          'import solid from "vite-plugin-solid"; export default { plugins: [solid()] }',
        "package.json": pkg({
          "solid-js": "^1",
          "vite-plugin-solid": "^2",
          vite: "^6",
        }),
      },
    ],
    [
      "qwik",
      {
        "package.json": pkg({
          "@builder.io/qwik": "^1",
          "@builder.io/qwik-city": "^1",
        }),
      },
    ],
    [
      "qwik",
      {
        "vite.config.ts":
          'import { qwikVite } from "@builder.io/qwik/optimizer"; export default { plugins: [qwikVite()] }',
        "package.json": pkg({ vite: "^6" }),
      },
    ],
    ["vinext", { "package.json": pkg({ vinext: "^0.1", next: "^15" }) }],
    [
      "vinext",
      {
        "vite.config.ts":
          'import vinext from "vinext"; export default { plugins: [vinext()] }',
        "package.json": pkg({ vite: "^6" }),
      },
    ],
    ["unknown", { "README.md": "nada aqui" }],
  ];
  for (const [expected, arquivos] of casos) {
    test(`detecta ${expected} (${Object.keys(arquivos).join(", ")})`, () => {
      const root = fixture(arquivos);
      const deteccao = detectSite(root);
      expect(deteccao.builder).toBe(expected);
      expect(detectBuilder(root)).toBe(expected);
      if (expected !== "unknown")
        expect(deteccao.evidence.length).toBeGreaterThan(0);
    });
  }

  test("remix/solid/qwik/vinext vêm com limitação nomeada, não promessa", () => {
    for (const [builder, arquivos] of [
      ["remix", { "package.json": pkg({ "@remix-run/react": "^2" }) }],
      ["solid", { "package.json": pkg({ "@solidjs/start": "^1" }) }],
      ["qwik", { "package.json": pkg({ "@builder.io/qwik": "^1" }) }],
      ["vinext", { "package.json": pkg({ vinext: "^0.1" }) }],
    ]) {
      const deteccao = detectSite(fixture(arquivos));
      expect(deteccao.builder).toBe(builder);
      expect(deteccao.limitations.join(" ")).toContain("sem encaixe provado");
    }
    const provado = detectSite(fixture({ "index.html": "<html></html>" }));
    expect(provado.limitations).toEqual([]);
  });

  test("vite puro não vira nitro/remix/qwik sem evidência", () => {
    const root = fixture({
      "vite.config.ts": "export default { plugins: [] }",
      "package.json": pkg({ vite: "^6", react: "^19" }),
    });
    expect(detectBuilder(root)).toBe("vite");
  });
});

describe("discoverSites / config", () => {
  test("monorepo: children sites descobertos, name duplicado desambiguado", () => {
    const root = fixture({
      "apps/web/package.json": { name: "web", dependencies: { next: "^15" } },
      "apps/web/next.config.mjs": "export default {}",
      "apps/docs/package.json": { name: "web", dependencies: { astro: "^5" } },
      "apps/docs/astro.config.mjs": "export default {}",
      "apps/vazio/README.md": "sem site",
    });
    const sites = discoverSites(root);
    expect(sites.map((s) => s.builder).sort()).toEqual(["astro", "next"]);
    expect(new Set(sites.map((s) => s.name)).size).toBe(2);
  });

  test("primeira rodada grava; override manual é respeitado depois", () => {
    const root = fixture({ "index.html": "<html></html>" });
    const primeira = loadOrDiscoverInfo(root);
    expect(primeira.created).toBe(true);
    expect(existsSync(join(root, "briefingjs.json"))).toBe(true);
    const gravado = JSON.parse(
      readFileSync(join(root, "briefingjs.json"), "utf8"),
    );
    gravado.sites[0].builder = "vite";
    gravado.sites[0].routes = ["/so-esta"];
    writeFileSync(join(root, "briefingjs.json"), JSON.stringify(gravado));
    const segunda = loadOrDiscoverInfo(root);
    expect(segunda.created).toBe(false);
    expect(segunda.config.sites[0].builder).toBe("vite");
    expect(segunda.config.sites[0].routes).toEqual(["/so-esta"]);
  });

  test("nenhum site reconhecido falha legível", () => {
    const root = fixture({ "README.md": "x" });
    expect(() => discoverConfig(root)).toThrow(/nenhum site reconhecido/);
  });

  test("config inválida lista problemas (builder novo válido, lixo não)", () => {
    expect(() =>
      validateConfig({ sites: [{ root: ".", builder: "remix" }] }),
    ).not.toThrow();
    expect(() =>
      validateConfig({ sites: [{ root: ".", builder: "solid" }] }),
    ).not.toThrow();
    expect(() =>
      validateConfig({ sites: [{ root: ".", builder: "qwik" }] }),
    ).not.toThrow();
    expect(() =>
      validateConfig({ sites: [{ root: ".", builder: "vinext" }] }),
    ).not.toThrow();
    expect(() =>
      validateConfig({ sites: [{ root: ".", builder: "wordpress" }] }),
    ).toThrow(/builder "wordpress" desconhecido/);
    expect(() => validateConfig({ sites: [] })).toThrow(/pelo menos um site/);
    expect(() => validateConfig({ sites: [{ root: "." }], lixo: 1 })).toThrow(
      /chave desconhecida "lixo"/,
    );
  });

  test("resolveSites: builder detectado quando omitido, saída por site", () => {
    const root = fixture({
      "a/package.json": pkg({ "@builder.io/qwik": "^1" }),
      "b/index.html": "<html></html>",
    });
    const sites = resolveSites(root, {
      sites: [{ root: "a" }, { root: "b" }],
    });
    expect(sites[0].builder).toBe("qwik");
    expect(sites[1].builder).toBe("html");
    expect(sites[0].outputDir).not.toBe(sites[1].outputDir);
  });

  test("detectPackageManager pelos lockfiles", () => {
    expect(detectPackageManager(fixture({ "bun.lock": "" }))).toBe("bun");
    expect(detectPackageManager(fixture({ "pnpm-lock.yaml": "" }))).toBe(
      "pnpm",
    );
    expect(detectPackageManager(fixture({ "yarn.lock": "" }))).toBe("yarn");
    expect(detectPackageManager(fixture({ "package-lock.json": "{}" }))).toBe(
      "npm",
    );
    expect(detectPackageManager(fixture({}))).toBeNull();
  });
});

describe("capture config nova (end/resources/repeat/opt-ins)", () => {
  test("valida e resolve padrões seguros", () => {
    const root = fixture({ "index.html": "<html></html>" });
    const defaultMode = resolveCapture(root, {});
    expect(defaultMode.animation).toBe("freeze");
    expect(defaultMode.resourcesStrict).toBe(true);
    expect(defaultMode.inventory).toBe(true);
    expect(defaultMode.outputFigma).toBe(false);
    expect(defaultMode.devReload).toBe(false);
    expect(defaultMode.interactionGraph).toBe(true);
    expect(defaultMode.sitemapRoutes).toBe(true);
    expect(defaultMode.renderedCrawl).toBe(false);
    expect(defaultMode.determinism.repeat).toBe(false);

    const optIn = resolveCapture(root, {
      capture: {
        animation: "end",
        resources: { strict: false },
        inventory: false,
        outputFigma: true,
        devReload: true,
        routes: { sitemap: false, renderedCrawl: true },
        determinism: { repeat: true },
      },
    });
    expect(optIn.animation).toBe("end");
    expect(optIn.resourcesStrict).toBe(false);
    expect(optIn.outputFigma).toBe(true);
    expect(optIn.devReload).toBe(true);
    expect(optIn.sitemapRoutes).toBe(false);
    expect(optIn.renderedCrawl).toBe(true);
    expect(optIn.determinism.repeat).toBe(true);
  });

  test("valores inválidos falham legível", () => {
    const base = { sites: [{ root: "." }] };
    expect(() =>
      validateConfig({ ...base, capture: { animation: "rewind" } }),
    ).toThrow(/capture\.animation/);
    expect(() =>
      validateConfig({ ...base, capture: { resources: { strict: "sim" } } }),
    ).toThrow(/resources\.strict/);
    expect(() =>
      validateConfig({ ...base, capture: { outputFigma: "sim" } }),
    ).toThrow(/capture\.outputFigma/);
    expect(() =>
      validateConfig({ ...base, capture: { routes: { renderedCrawl: 1 } } }),
    ).toThrow(/renderedCrawl/);
    expect(() =>
      validateConfig({ ...base, capture: { determinism: { repeat: "sim" } } }),
    ).toThrow(/determinism\.repeat/);
    expect(() =>
      validateConfig({
        ...base,
        capture: { animation: "end", resources: { strict: false } },
      }),
    ).not.toThrow();
  });
});
