// Testes da captura (descoberta de rotas, eixos, combinatória,
// config capture). bun test importando o TypeScript direto de src/,
// mesmo padrão de tests/briefingjs.test.mjs:
//   bun test tests/captura.test.mjs
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  discoverRoutes,
  extractLinksFromHtml,
  normalizeRoute,
  planScreens,
  routesFromEngineOutput,
  serveStaticDir,
  variantUrl,
} from "../src/builders/nitro.ts";
import {
  detectCaptureAxes,
  resolveCapture,
  resolveSites,
  validateConfig,
} from "../src/detect/detect.ts";

const bp = (name, width = 1440, height = 900) => ({ name, width, height });

function siteFalso(root, extra = {}) {
  return {
    name: "probe",
    projectRoot: root,
    root,
    builder: "html",
    routes: [],
    breakpoints: [bp("laptop")],
    themes: [],
    locales: [],
    outputDir: join(root, "briefing"),
    ...extra,
  };
}

describe("normalizeRoute/extractLinksFromHtml", () => {
  test("normaliza interna e rejeita externa/asset/api", () => {
    expect(normalizeRoute("/sobre/", "http://x.test")).toBe("/sobre");
    expect(normalizeRoute("/index.html", "http://x.test")).toBe("/");
    expect(normalizeRoute("pagina.html", "http://x.test/")).toBe("/pagina.html");
    expect(normalizeRoute("https://outro.test/a", "http://x.test")).toBeNull();
    expect(normalizeRoute("/logo.png", "http://x.test")).toBeNull();
    expect(normalizeRoute("/api/users", "http://x.test")).toBeNull();
    expect(normalizeRoute("/a?lang=en#topo", "http://x.test")).toBe("/a");
  });

  test("extrai links internos e hreflang do HTML servido", () => {
    const html = `
      <link rel="alternate" hreflang="pt-BR" href="https://x.test/">
      <link rel="alternate" hreflang="en" href="https://x.test/?lang=en">
      <a href="/sobre">Sobre</a><a href="contato.html">Contato</a>
      <a href="https://externo.test/">Fora</a><a href="mailto:a@b.c">Mail</a>
      <a href="#ancora">Âncora</a>`;
    const { routes, hreflangs } = extractLinksFromHtml(html, "http://x.test/");
    expect(routes.sort()).toEqual(["/contato.html", "/sobre"]);
    expect(hreflangs.sort()).toEqual(["en", "pt-BR"]);
  });
});

describe("planScreens (combinatória com teto)", () => {
  test("página por rota×breakpoint×tema×idioma×estado com variante única", () => {
    const telas = planScreens({
      routes: ["/", "/sobre"],
      breakpoints: [bp("mobile", 390, 844), bp("laptop")],
      themes: [{ name: "claro" }, { name: "escuro" }],
      locales: [{ name: "pt-BR" }, { name: "en" }],
      states: [{ name: "menu", routes: ["/"], actions: [{ type: "click", selector: "#menu" }] }],
      maxScreens: 256,
    });
    // / : 2bp×2×2×2estados=16; /sobre: 2×2×2×1=8
    expect(telas.length).toBe(24);
    const nomes = new Set(telas.map((t) => `${t.route}@${t.variantName}`));
    expect(nomes.size).toBe(24);
    expect(telas.some((t) => t.variantName === "laptop·escuro·en·menu")).toBe(true);
  });

  test("variante simples mantém nome do breakpoint (compatível)", () => {
    const telas = planScreens({
      routes: ["/"],
      breakpoints: [bp("laptop")],
      themes: [],
      locales: [],
      states: [],
      maxScreens: 256,
    });
    expect(telas[0].variantName).toBe("laptop");
  });

  test("estourar o teto falha alto com a conta", () => {
    expect(() =>
      planScreens({
        routes: Array.from({ length: 20 }, (_, i) => `/r${i}`),
        breakpoints: [bp("a"), bp("b"), bp("c"), bp("d")],
        themes: [{ name: "claro" }, { name: "escuro" }],
        locales: [{ name: "pt-BR" }, { name: "en" }],
        states: [],
        maxScreens: 256,
      }),
    ).toThrow(/320 telas > capture\.maxScreens=256/);
  });
});

describe("variantUrl", () => {
  test("idioma fora do padrão leva lang=; padrão não; query declarada ganha", () => {
    const tela = { route: "/", breakpoint: bp("laptop"), locale: { name: "en" }, variantName: "x" };
    expect(variantUrl("http://x.test", tela, false)).toBe("http://x.test/?lang=en");
    expect(variantUrl("http://x.test", tela, true)).toBe("http://x.test/");
    const declarada = { ...tela, locale: { name: "en", query: { idioma: "en-US" } } };
    expect(variantUrl("http://x.test", declarada, false)).toBe("http://x.test/?idioma=en-US");
  });
});

describe("config capture (validação e resolução)", () => {
  test("estado sem seletor / ação desconhecida / teto inválido falham legível", () => {
    const base = { sites: [{ root: "." }] };
    expect(() =>
      validateConfig({ ...base, capture: { states: [{ name: "m", actions: [{ type: "click" }] }] } }),
    ).toThrow(/exige selector/);
    expect(() =>
      validateConfig({ ...base, capture: { states: [{ name: "m", actions: [{ type: "explodir", selector: "#x" }] }] } }),
    ).toThrow(/type precisa ser/);
    expect(() => validateConfig({ ...base, capture: { maxScreens: 0 } })).toThrow(/maxScreens/);
    expect(() => validateConfig({ ...base, capture: { desconhecido: 1 } })).toThrow(/chave desconhecida/);
    expect(() =>
      validateConfig({
        ...base,
        capture: {
          themes: ["claro", { name: "escuro", attributes: { "data-tema": "escuro" } }],
          locales: ["pt-BR", "en"],
          states: [{ name: "menu", routes: ["/"], actions: [{ type: "click", selector: "[data-menu]" }] }],
          stability: { windowMs: 300, strict: true },
          animation: "sample",
          animationSampleMs: 500,
          determinism: { seed: 7 },
        },
      }),
    ).not.toThrow();
  });

  test("resolveCapture aplica padrões seguros e determinismo declarado", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    const capture = resolveCapture(root, {});
    expect(capture.maxScreens).toBe(256);
    expect(capture.maxRoutes).toBe(50);
    expect(capture.animation).toBe("freeze");
    expect(capture.determinism.now).toBe("2026-01-01T12:00:00.000Z");
    expect(capture.determinism.seed).toBe(42);
    expect(capture.stability.windowMs).toBe(400);
    const desligado = resolveCapture(root, { capture: { determinism: false } });
    expect(desligado.determinism.now).toBeNull();
    expect(desligado.determinism.seed).toBeNull();
  });

  test("resolveSites espelha eixos resolvidos em themes/locales", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    writeFileSync(join(root, "index.html"), "<html></html>");
    const sites = resolveSites(root, {
      sites: [{ root: ".", builder: "html" }],
      capture: { themes: ["claro", "escuro"], locales: ["pt-BR", "en"] },
    });
    expect(sites[0].themes).toEqual(["claro", "escuro"]);
    expect(sites[0].locales).toEqual(["pt-BR", "en"]);
    expect(sites[0].capture.themes[0].colorScheme).toBe("light");
    expect(sites[0].capture.themes[1].colorScheme).toBe("dark");
  });
});

describe("detecção de eixos do site", () => {
  test("tema claro/escuro via data-tema e idioma via inlang", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    mkdirSync(join(root, "css"));
    mkdirSync(join(root, "project.inlang"));
    writeFileSync(
      join(root, "css", "geral.css"),
      ':root{--bg:#000} [data-tema="claro"]{--bg:#fff} [data-tema="escuro"]{--bg:#000}',
    );
    writeFileSync(
      join(root, "project.inlang", "settings.json"),
      JSON.stringify({ baseLocale: "pt-BR", locales: ["pt-BR", "en"] }),
    );
    const eixos = detectCaptureAxes(root);
    expect(eixos.themes.map((t) => t.name)).toEqual(["claro", "escuro"]);
    expect(eixos.themes[0].attributes).toEqual({ "data-tema": "claro" });
    expect(eixos.locales.map((l) => l.name)).toEqual(["pt-BR", "en"]);
    expect(eixos.evidence.length).toBeGreaterThanOrEqual(2);
  });

  test("um lado só não inventa eixo", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    writeFileSync(join(root, "index.html"), '<html data-tema="escuro"></html>');
    expect(detectCaptureAxes(root).themes).toEqual([]);
  });
});

describe("descoberta de rotas", () => {
  test("vanilla: crawl de links internos do HTML servido", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    writeFileSync(
      join(root, "index.html"),
      '<html><head><link rel="alternate" hreflang="pt-BR" href="/">' +
        '<link rel="alternate" hreflang="en" href="/?lang=en"></head>' +
        '<body><a href="/sobre.html">Sobre</a><a href="/sumiu.html">Sumiu</a></body></html>',
    );
    writeFileSync(
      join(root, "sobre.html"),
      '<html><body><a href="/">Início</a><a href="/equipe.html">Equipe</a></body></html>',
    );
    writeFileSync(join(root, "equipe.html"), "<html><body>Equipe</body></html>");
    const servidor = await serveStaticDir(root);
    try {
      const capture = resolveCapture(root, { capture: { themes: [], locales: [] } });
      const descobertas = await discoverRoutes(siteFalso(root), servidor.url, capture);
      expect(descobertas.routes).toEqual(["/", "/equipe.html", "/sobre.html"]);
      expect(descobertas.sources["/sobre.html"].join(" ")).toContain("crawl");
      expect(descobertas.localesFromHtml.sort()).toEqual(["en", "pt-BR"]);
      expect(descobertas.limitations.join(" ")).toContain("HTTP 404");
    } finally {
      await servidor.close();
    }
  });

  test("override de rotas desliga a descoberta", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    const capture = resolveCapture(root, {});
    const descobertas = await discoverRoutes(
      siteFalso(root, { routes: ["/so-esta"] }),
      "http://127.0.0.1:9",
      capture,
    );
    expect(descobertas.routes).toEqual(["/so-esta"]);
    expect(descobertas.sources["/so-esta"]).toEqual(["override (config/--rotas)"]);
  });

  test("motor: prerender .output/public + routeTree TanStack, dinâmica declarada", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    mkdirSync(join(root, ".output", "public", "sobre"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, ".output", "public", "index.html"), "<html></html>");
    writeFileSync(join(root, ".output", "public", "sobre", "index.html"), "<html></html>");
    writeFileSync(join(root, ".output", "public", "404.html"), "<html></html>");
    writeFileSync(
      join(root, "src", "routeTree.gen.ts"),
      "const a={fullPath:'/'};const b={fullPath:'/blog'};const c={fullPath:'/blog/$slug'};",
    );
    const { routes, limitations } = routesFromEngineOutput(
      siteFalso(root, { builder: "nitro" }),
    );
    expect([...routes.keys()].sort()).toEqual(["/", "/blog", "/sobre"]);
    expect(routes.get("/sobre")).toContain("nitro-prerender");
    expect(routes.get("/blog")).toContain("tanstack");
    expect(limitations.join(" ")).toContain("dinâmica");
  });
});
