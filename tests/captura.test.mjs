// Testes da captura (descoberta de rotas, eixos, combinatória,
// config capture). bun test importando o TypeScript direto de src/,
// mesmo padrão de tests/briefingjs.test.mjs:
//   bun test tests/captura.test.mjs
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  briefingjsDevReload,
  buildInteractionGraph,
  canonicalizeCaptureValue,
  canonicalizeUrl,
  captureDoctor,
  captureHash,
  captureProduction,
  classifyCaptureEvents,
  discoverRoutes,
  extractLinksFromHtml,
  inventoryEngine,
  normalizeRoute,
  parseSitemapRoutes,
  planScreens,
  routesFromEngineOutput,
  screenSignature,
  serveStaticDir,
  variantUrl,
} from "../src/builders/nitro.ts";
import {
  extractConfigKeys,
  extractConfigList,
  playwrightCacheDir,
  playwrightRevision,
} from "../src/builders/capture-extras.ts";
import { existsSync, readFileSync } from "node:fs";
import {
  detectCaptureAxes,
  resolveCapture,
  resolveSites,
  validateConfig,
} from "../src/detect/detect.ts";

const bp = (name, width = 1366, height = 768) => ({ name, width, height });

function siteFalso(root, extra = {}) {
  return {
    name: "probe",
    projectRoot: root,
    root,
    builder: "html",
    routes: [],
    breakpoints: [bp("wide")],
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
      breakpoints: [bp("mobile", 420, 840), bp("wide")],
      themes: [{ name: "claro" }, { name: "escuro" }],
      locales: [{ name: "pt-BR" }, { name: "en" }],
      states: [{ name: "menu", routes: ["/"], actions: [{ type: "click", selector: "#menu" }] }],
      maxScreens: 256,
    });
    // / : 2bp×2×2×2estados=16; /sobre: 2×2×2×1=8
    expect(telas.length).toBe(24);
    const nomes = new Set(telas.map((t) => `${t.route}@${t.variantName}`));
    expect(nomes.size).toBe(24);
    expect(telas.some((t) => t.variantName === "wide·escuro·en·menu")).toBe(true);
  });

  test("variante simples mantém nome do breakpoint (compatível)", () => {
    const telas = planScreens({
      routes: ["/"],
      breakpoints: [bp("wide")],
      themes: [],
      locales: [],
      states: [],
      maxScreens: 256,
    });
    expect(telas[0].variantName).toBe("wide");
  });

  test("estado com filtro de eixos só entra nas combinações declaradas", () => {
    const telas = planScreens({
      routes: ["/"],
      breakpoints: [bp("mobile", 420, 840), bp("wide")],
      themes: [{ name: "claro" }, { name: "escuro" }],
      locales: [{ name: "pt-BR" }, { name: "en" }],
      states: [{
        name: "playground-grafo",
        breakpoints: ["mobile", "wide"],
        themes: ["claro"],
        locales: ["pt-BR"],
        actions: [{ type: "click", selector: '[data-aba="grafo"]' }],
      }],
      maxScreens: 256,
    });
    // Base 2×2×2=8 + estado só em claro/pt-BR nos 2 breakpoints.
    expect(telas.length).toBe(10);
    const doEstado = telas.filter((t) => t.state?.name === "playground-grafo");
    expect(doEstado.map((t) => t.variantName).sort()).toEqual([
      "mobile·claro·pt-BR·playground-grafo",
      "wide·claro·pt-BR·playground-grafo",
    ]);
  });

  test("filtro de eixo desconhecido falha alto, estado não some em silêncio", () => {
    expect(() =>
      planScreens({
        routes: ["/"],
        breakpoints: [bp("wide")],
        themes: [{ name: "claro" }],
        locales: [{ name: "pt-BR" }],
        states: [{
          name: "menu", breakpoints: ["tablet"],
          actions: [{ type: "click", selector: "#menu" }],
        }],
        maxScreens: 256,
      }),
    ).toThrow(/tablet/);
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
    const tela = { route: "/", breakpoint: bp("wide"), locale: { name: "en" }, variantName: "x" };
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

  test("rota descoberta não visitada não entra na captura às cegas", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captura-"));
    writeFileSync(
      join(root, "index.html"),
      '<html><body><a href="/labs/html">canonical</a></body></html>',
    );
    const servidor = await serveStaticDir(root);
    try {
      const capture = resolveCapture(root, {
        capture: { themes: [], locales: [], routes: { maxDepth: 0 } },
      });
      const descobertas = await discoverRoutes(
        siteFalso(root),
        servidor.url,
        capture,
      );
      expect(descobertas.routes).toEqual(["/"]);
      expect(descobertas.limitations.join(" ")).toContain(
        "não visitada pelo crawl",
      );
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

describe("eventos de recurso/console (classificação)", () => {
  test("CSS/JS mesma origem falho é crítico; resto é limitação nomeada", () => {
    const eventos = [
      { kind: "response", url: "http://127.0.0.1:9/app.css", status: 404, resourceType: "stylesheet" },
      { kind: "requestfailed", url: "http://127.0.0.1:9/chunk.js", resourceType: "script", failure: "net::ERR_FAILED" },
      { kind: "response", url: "http://127.0.0.1:9/foto.png", status: 404, resourceType: "image" },
      { kind: "response", url: "https://cdn.externo.test/lib.css", status: 404, resourceType: "stylesheet" },
      { kind: "console", level: "error", text: "boom" },
      { kind: "console", level: "log", text: "oi" },
      { kind: "pageerror", text: "TypeError: x" },
    ];
    const classificados = classifyCaptureEvents(eventos, "http://127.0.0.1:9", "/");
    expect(classificados.critical.length).toBe(2);
    expect(classificados.limitations.join(" ")).toContain("foto.png");
    expect(classificados.limitations.join(" ")).toContain("console.error: boom");
    expect(classificados.limitations.join(" ")).toContain("pageerror: TypeError");
    expect(classificados.limitations.join(" ")).not.toContain("oi");
    expect(classificados.counts).toEqual({
      requestfailed: 1, responseError: 3, console: 2, pageerror: 1,
    });
  });
});

describe("determinismo (canonicalização/hash/assinatura)", () => {
  test("porta e timestamp fora; conteúdo dentro", () => {
    expect(canonicalizeUrl("http://127.0.0.1:54321/sobre")).toBe(
      "http://<origem-local>/sobre",
    );
    const a = captureHash({
      geradoEm: "2026-12-26T10:00:00.000Z",
      baseUrl: "http://127.0.0.1:1111",
      telas: [{ rota: "/", texto: "oi" }],
    });
    const b = captureHash({
      geradoEm: "2027-01-01T00:00:00.000Z",
      baseUrl: "http://127.0.0.1:2222",
      telas: [{ rota: "/", texto: "oi" }],
    });
    const c = captureHash({ telas: [{ rota: "/", texto: "tchau" }] });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(canonicalizeCaptureValue({ b: 1, a: 2 })).toEqual({ a: 2, b: 1 });
  });

  test("assinatura cobre texto/imagens/fontes/animações/canvas", () => {
    const raiz = {
      tag: "body", classes: [], estilos: { "font-family": "Inter" },
      filhos: [
        { tag: "h1", classes: [], estilos: {}, texto: "Título", filhos: [] },
        {
          tag: "img", classes: [], estilos: {}, atributos: { src: "/a.png" },
          imagem: { src: "/a.png", dados: "QUJD" }, filhos: [],
        },
        {
          tag: "canvas", classes: [], estilos: {},
          imagem: { src: "canvas:1", dados: "REVG", largura: 10, altura: 20 },
          filhos: [],
        },
        {
          tag: "div", classes: [], estilos: {}, filhos: [],
          animacoes: [{ tipo: "CSSAnimation", nome: "girar", iteracoes: "infinita" }],
        },
      ],
    };
    const assinatura = screenSignature(raiz);
    expect(assinatura.textos).toBe(1);
    expect(assinatura.fontes).toEqual(["Inter"]);
    expect(assinatura.imagens.length).toBe(2);
    expect(assinatura.canvas).toEqual(["canvas:1:10x20"]);
    expect(assinatura.animacoes).toEqual(["CSSAnimation:girar:iter=infinita"]);
    expect(screenSignature(raiz).hash).toBe(assinatura.hash);
  });

  test("grafo de interação como dado (links + estados)", () => {
    const grafo = buildInteractionGraph({
      routes: ["/", "/sobre"],
      telas: [{
        rota: "/",
        raiz: {
          tag: "body", filhos: [
            { tag: "a", atributos: { href: "/sobre" }, filhos: [] },
            { tag: "a", atributos: { href: "https://externo.test/" }, filhos: [] },
          ],
        },
      }],
      states: [{ name: "menu", routes: ["/"], actions: [{ type: "click", selector: "#menu" }] }],
    });
    expect(grafo.edges).toContainEqual({ from: "rota:/", to: "rota:/sobre", kind: "link" });
    expect(grafo.edges.some((e) => e.kind === "estado" && e.detail.includes("#menu"))).toBe(true);
  });
});

describe("inventário de leitura do motor", () => {
  test("nitro scannedHandlers/options/routeRules/prerender/sitemap/sourcemap/externals", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-inventario-"));
    mkdirSync(join(root, ".output", "public"), { recursive: true });
    mkdirSync(join(root, ".output", "server"), { recursive: true });
    writeFileSync(
      join(root, "nitro.config.ts"),
      `export default {
        scannedHandlers: ["/api/users", "/api/posts"],
        routeRules: { "/api/**": { cors: true }, "/old": { redirect: "/new" } },
        prerender: { routes: ["/", "/sobre"] },
        sourcemap: true,
        externals: { external: ["sharp"] },
      };`,
    );
    writeFileSync(
      join(root, ".output", "nitro.json"),
      JSON.stringify({ preset: "node-server", framework: { name: "nitro" } }),
    );
    writeFileSync(
      join(root, ".output", "public", "sitemap.xml"),
      "<urlset><url><loc>https://site.test/</loc></url>" +
        "<url><loc>https://site.test/sobre/</loc></url></urlset>",
    );
    writeFileSync(join(root, ".output", "server", "index.mjs.map"), "{}");
    writeFileSync(
      join(root, ".output", "server", "index.mjs.nft.json"),
      JSON.stringify({ version: 1, files: ["../node_modules/sharp/index.js"] }),
    );
    const inventario = inventoryEngine(siteFalso(root, { builder: "nitro" }));
    expect(inventario.scannedHandlers).toEqual(["/api/posts", "/api/users"]);
    expect(inventario.routeRules).toEqual(["/api/**", "/old"]);
    expect(inventario.prerenderRoutes).toEqual(["/", "/sobre"]);
    expect(inventario.nitroOptions).toContain("preset");
    expect(inventario.sitemapRoutes).toEqual(["/", "/sobre"]);
    expect(inventario.sourcemap.declared).toBe("true");
    expect(inventario.sourcemap.mapFiles).toBe(1);
    expect(inventario.externals.declared).toEqual(["sharp"]);
    expect(inventario.externals.traceFiles).toBe(1);
    expect(inventario.externals.tracedFiles).toBe(1);
  });

  test("sitemap entra na descoberta; desligar respeita", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-sitemap-"));
    mkdirSync(join(root, "public"), { recursive: true });
    writeFileSync(
      join(root, "public", "sitemap.xml"),
      "<urlset><url><loc>https://x.test/blog</loc></url></urlset>",
    );
    expect(parseSitemapRoutes("<loc>https://x.test/a/</loc>")).toEqual(["/a"]);
    const com = routesFromEngineOutput(siteFalso(root));
    expect(com.routes.get("/blog")).toBe("sitemap.xml");
    const sem = routesFromEngineOutput(siteFalso(root), { sitemap: false });
    expect(sem.routes.has("/blog")).toBe(false);
  });

  test("extração de config é leitura de texto, sem executar", () => {
    const texto = 'routeRules: { "/a": {}, "/b": {} }, external: ["x", "y"]';
    expect(extractConfigKeys(texto, "routeRules")).toEqual(["/a", "/b"]);
    expect(extractConfigList(texto, "external")).toEqual(["x", "y"]);
  });

  test("doctor: revisão/cache do Playwright parseados", () => {
    const exe = "/home/u/.cache/ms-playwright/chromium-1260/chrome-linux/chrome";
    expect(playwrightRevision(exe)).toBe("1260");
    expect(playwrightCacheDir(exe)).toBe("/home/u/.cache/ms-playwright");
  });

  test("doctor lança driver de verdade (versão ou limitação nomeada)", async () => {
    const doctor = await captureDoctor();
    if (doctor.playwright.ok) {
      expect(doctor.playwright.browserVersion).toBeTruthy();
      expect(doctor.playwright.revision).toBeTruthy();
      expect(doctor.playwright.cacheEntries.length).toBeGreaterThan(0);
    } else {
      expect(doctor.playwright.limitation).toBeTruthy();
    }
  }, 30_000);
});

// Captura real (navegador) sobre site vanilla temporário.
async function capturarHtml(html, captureExtra = {}, arquivos = {}) {
  const root = mkdtempSync(join(tmpdir(), "briefing-captura-real-"));
  writeFileSync(join(root, "index.html"), html);
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(root, nome, ".."), { recursive: true });
    writeFileSync(join(root, nome), conteudo);
  }
  const servidor = await serveStaticDir(root);
  const capture = resolveCapture(root, {
    capture: { themes: [], locales: [], ...captureExtra },
  });
  const site = siteFalso(root, { routes: ["/"], capture });
  try {
    return await captureProduction(site, servidor.url);
  } finally {
    await servidor.close();
  }
}

describe("captura real: recursos críticos e console", () => {
  test("CSS crítico 404 derruba (padrão), nunca gabarito degradado", async () => {
    await expect(
      capturarHtml(
        '<html><head><link rel="stylesheet" href="/sumiu.css"></head><body><h1>Oi</h1></body></html>',
      ),
    ).rejects.toThrow(/recurso crítico falhou.*sumiu\.css/);
  }, 60_000);

  test("strict=false registra limitação nomeada e captura", async () => {
    const resultado = await capturarHtml(
      '<html><head><link rel="stylesheet" href="/sumiu.css"></head>' +
        "<body><h1>Oi</h1><script>console.error('erro proposital')</script></body></html>",
      { resources: { strict: false } },
    );
    expect(resultado.captura.resources.critical.join(" ")).toContain("sumiu.css");
    expect(resultado.captura.limitations.join(" ")).toContain("limitação nomeada");
    expect(resultado.captura.limitations.join(" ")).toContain("console.error");
    expect(resultado.captura.captureHash).toMatch(/^[0-9a-f]{64}$/);
    expect(resultado.captura.limitationMap.gate.comparator).toBe("captura-limitacoes");
    expect(resultado.captura.gabarito).toBe(true);
  }, 60_000);

  test("Less que não compila é limitação nomeada (strict=false)", async () => {
    const resultado = await capturarHtml(
      '<html><head><link rel="stylesheet/less" type="text/less" href="/estilo.less">' +
        "<script>window.less = { pageLoadFinished: Promise.resolve() }</script></head>" +
        "<body><h1>Less</h1></body></html>",
      { resources: { strict: false } },
      { "estilo.less": "@cor: red; h1 { color: @cor; }" },
    );
    expect(resultado.captura.limitations.join(" ")).toContain("Less não compilou");
    expect(resultado.captura.limitations.join(" ")).toContain("/estilo.less");
  }, 60_000);

  test("Less que compila e remove o link não vira pendência fantasma", async () => {
    const resultado = await capturarHtml(
      '<html><head><link rel="stylesheet/less" type="text/less" href="/estilo.less">' +
        "<script>window.less = { pageLoadFinished: new Promise((resolve) => " +
        "setTimeout(() => { document.querySelector('link[type=\"text/less\"]').remove(); " +
        "const style = document.createElement('style'); style.id = 'less:estilo'; " +
        "style.textContent = 'h1 { color: red; }'; document.head.appendChild(style); " +
        "resolve(); }, 400)) }</script></head>" +
        "<body><h1>Less</h1></body></html>",
      { resources: { strict: true } },
      { "estilo.less": "@cor: red; h1 { color: @cor; }" },
    );
    expect(resultado.captura.limitations.join(" ")).not.toContain(
      "Less não compilou",
    );
  }, 60_000);
});

describe("captura real: animação, reconhecedores, repetição", () => {
  test("animation end + metadados por nó + infinita limitação", async () => {
    const resultado = await capturarHtml(
      `<html><head><style>
        @keyframes crescer { from { opacity: 0 } to { opacity: 1 } }
        @keyframes girar { from { transform: rotate(0) } to { transform: rotate(360deg) } }
        .finita { animation: crescer 2s ease-in 0.5s 3 forwards; }
        .infinita { animation: girar 1s linear infinite; }
      </style></head><body>
        <div class="finita">finita</div><div class="infinita">infinita</div>
      </body></html>`,
      { animation: "end" },
    );
    expect(resultado.captura.animations.total).toBeGreaterThanOrEqual(2);
    expect(resultado.captura.animations.infinite).toBeGreaterThanOrEqual(1);
    const tela = resultado.bundle.telas[0];
    const comAnimacao = [];
    const andar = (no) => {
      if (no.animacoes) comAnimacao.push(no);
      for (const filho of no.filhos ?? []) andar(filho);
    };
    andar(tela.raiz);
    const finita = comAnimacao.find((n) =>
      n.animacoes.some((a) => a.nome === "crescer"),
    );
    expect(finita).toBeTruthy();
    const meta = finita.animacoes.find((a) => a.nome === "crescer");
    expect(meta.tipo).toBe("CSSAnimation");
    expect(meta.duracao).toBe(2000);
    expect(meta.delay).toBe(500);
    expect(meta.iteracoes).toBe(3);
    expect(meta.fill).toBe("forwards");
    expect(meta.easing).toContain("ease-in");
    expect(meta.keyframes.length).toBeGreaterThanOrEqual(2);
    expect(finita.estilos["animation-iteration-count"]).toBe("3");
    expect(
      tela.limitacoes.some(
        (l) => l.feature === "animation" && l.status === "limitacao",
      ),
    ).toBe(true);
    expect(tela.limitacoesTotal).toBeGreaterThanOrEqual(tela.limitacoes.length);
    expect(tela.limitacoesTruncadas).toBe(
      tela.limitacoesTotal - tela.limitacoes.length,
    );
  }, 60_000);

  test("Monaco/xterm/PDF colapsam, extraem texto, limitação aproximado", async () => {
    const resultado = await capturarHtml(
      `<html><body>
        <div class="monaco-editor"><div class="view-lines"><div>const x = 1;</div><div>const y = 2;</div></div></div>
        <div class="xterm"><div class="xterm-rows"><div>$ ls</div><div>arquivo.txt</div></div><textarea></textarea></div>
        <div class="react-pdf__Document"><div class="page"><div class="textLayer">Texto do PDF</div><canvas width="10" height="10"></canvas></div></div>
      </body></html>`,
    );
    expect(resultado.captura.recognizers).toEqual({ monaco: 1, xterm: 1, pdf: 1, grafico: 0 });
    const tela = resultado.bundle.telas[0];
    const reconhecidos = [];
    const andar = (no) => {
      if (no.atributos?.["data-briefing-reconhecido"]) reconhecidos.push(no);
      for (const filho of no.filhos ?? []) andar(filho);
    };
    andar(tela.raiz);
    expect(reconhecidos.length).toBe(3);
    for (const no of reconhecidos) expect(no.filhos.length).toBe(0);
    expect(reconhecidos.map((n) => n.texto).join(" ")).toContain("const x = 1;");
    expect(reconhecidos.map((n) => n.texto).join(" ")).toContain("arquivo.txt");
    expect(reconhecidos.map((n) => n.texto).join(" ")).toContain("Texto do PDF");
    for (const feature of ["monaco", "xterm", "pdf"])
      expect(
        tela.limitacoes.some(
          (l) => l.feature === feature && l.status === "aproximado",
        ),
      ).toBe(true);
  }, 60_000);

  test("determinism.repeat compara assinatura e passa no estável", async () => {
    const resultado = await capturarHtml(
      "<html><body><h1>Estável</h1><p>mesmo texto</p></body></html>",
      { determinism: { repeat: true } },
    );
    expect(resultado.captura.determinismRepeat.checked).toBe(1);
    expect(resultado.captura.determinismRepeat.divergences).toEqual([]);
    const assinatura = Object.values(resultado.captura.signatures)[0];
    expect(assinatura.hash).toMatch(/^[0-9a-f]{64}$/);
  }, 60_000);

  test("crawl renderizado (opt-in) acha rota só no DOM", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-rendered-"));
    writeFileSync(
      join(root, "index.html"),
      '<html><body><div id="app"></div><script>' +
        'document.getElementById("app").innerHTML = \'<a href="/rota-\' + \'spa">SPA</a>\';' +
        "</script></body></html>",
    );
    // Sem arquivo da rota: fonte/fetch não acham; fallback SPA serve.
    const servidor = await serveStaticDir(root, { spaFallback: true });
    const capture = resolveCapture(root, {
      capture: { themes: [], locales: [], routes: { renderedCrawl: true } },
    });
    try {
      const resultado = await captureProduction(
        siteFalso(root, { capture }),
        servidor.url,
      );
      expect(resultado.captura.routes).toContain("/rota-spa");
      expect(
        resultado.captura.routeSources["/rota-spa"].join(" "),
      ).toContain("crawl renderizado");
    } finally {
      await servidor.close();
    }
  }, 60_000);

  test("dev reload opt-in grava rotulado não-gabarito", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-devreload-"));
    writeFileSync(join(root, "index.html"), "<html><body><h1>Dev</h1></body></html>");
    const servidor = await serveStaticDir(root);
    try {
      const plugin = briefingjsDevReload({ url: servidor.url, root });
      expect(plugin.apply).toBe("serve");
      await plugin.handleHotUpdate({ file: join(root, "index.html") });
      const gravado = JSON.parse(
        readFileSync(join(root, "export", "site", "dev-capture.json"), "utf8"),
      );
      expect(gravado.gabarito).toBe(false);
      expect(gravado.rotulo).toContain("NÃO é gabarito");
      expect(existsSync(join(root, "export", "site", "dev-capture.json"))).toBe(true);
    } finally {
      await servidor.close();
    }
  }, 60_000);
});

describe("captura real: .output/figma opt-in", () => {
  test("sem opt-in não toca; com opt-in espelha .fig/manifesto", async () => {
    const { buildFigmaArtifacts } = await import("../src/builders/nitro.ts");
    for (const outputFigma of [false, true]) {
      const root = mkdtempSync(join(tmpdir(), "briefing-output-figma-"));
      mkdirSync(join(root, ".output", "public"), { recursive: true });
      writeFileSync(join(root, "index.html"), "<html><body><h1>Oi</h1></body></html>");
      writeFileSync(join(root, ".output", "public", "index.html"), "<html><body><h1>Oi</h1></body></html>");
      const servidor = await serveStaticDir(root);
      const capture = resolveCapture(root, {
        capture: { themes: [], locales: [], outputFigma },
      });
      const site = siteFalso(root, { routes: ["/"], capture });
      try {
        const resultado = await buildFigmaArtifacts(
          site,
          { ...servidor, builder: "html", artifact: root, limitations: [] },
          { outDir: join(root, "briefing") },
        );
        const espelho = join(root, "figma", "briefing.fig");
        // engineOutputDir(root) = root (vanilla): espelho em figma/
        expect(existsSync(espelho)).toBe(outputFigma);
        const manifesto = JSON.parse(readFileSync(resultado.manifestPath, "utf8"));
        expect(manifesto.run.captureHash).toMatch(/^[0-9a-f]{64}$/);
        expect(manifesto.run.canonicalUrl).toBe("http://<origem-local>");
        expect(manifesto.run.capture.limitationMap.gate.comparator).toBe(
          "captura-limitacoes",
        );
      } finally {
        await servidor.close();
      }
    }
  }, 120_000);
});
