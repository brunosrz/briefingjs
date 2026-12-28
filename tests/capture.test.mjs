// Testes da captura (descoberta de rotas, eixos, combinatória,
// config capture). bun test importando o TypeScript direto de src/,
// mesmo padrão de tests/briefingjs.test.mjs:
//   bun test tests/capture.test.mjs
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
  extractConfigKeys,
  extractConfigList,
  playwrightCacheDir,
  playwrightRevision,
} from "../src/builders/capture-extras.ts";
import {
  ASSENTAR_PAGINA,
  briefingjsDevReload,
  buildInteractionGraph,
  canonicalizeCaptureValue,
  canonicalizeUrl,
  captureDoctor,
  captureHash,
  captureProduction,
  classifyCaptureEvents,
  determinismReseedScript,
  discoverRoutes,
  ESPERAR_FONTES,
  extractLinksFromHtml,
  imageDivergence,
  inventoryEngine,
  normalizeRoute,
  parseSitemapRoutes,
  planScreens,
  routesFromEngineOutput,
  screenSignature,
  serveStaticDir,
  signatureDivergence,
  variantUrl,
} from "../src/builders/nitro.ts";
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
    outputDir: join(root, "briefingjs"),
    ...extra,
  };
}

describe("normalizeRoute/extractLinksFromHtml", () => {
  test("normaliza interna e rejeita externa/asset/api", () => {
    expect(normalizeRoute("/sobre/", "http://x.test")).toBe("/sobre");
    expect(normalizeRoute("/index.html", "http://x.test")).toBe("/");
    expect(normalizeRoute("pagina.html", "http://x.test/")).toBe(
      "/pagina.html",
    );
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
  test("página por route×breakpoint×themeName×language×state com variant única", () => {
    const screens = planScreens({
      routes: ["/", "/sobre"],
      breakpoints: [bp("mobile", 420, 840), bp("wide")],
      themes: [{ name: "light" }, { name: "dark" }],
      locales: [{ name: "pt-BR" }, { name: "en" }],
      states: [
        {
          name: "menu",
          routes: ["/"],
          actions: [{ type: "click", selector: "#menu" }],
        },
      ],
      maxScreens: 256,
    });
    // / : 2bp×2×2×2estados=16; /sobre: 2×2×2×1=8
    expect(screens.length).toBe(24);
    const nomes = new Set(screens.map((t) => `${t.route}@${t.variantName}`));
    expect(nomes.size).toBe(24);
    expect(screens.some((t) => t.variantName === "wide·dark·en·menu")).toBe(
      true,
    );
  });

  test("variant simples mantém name do breakpoint (compatível)", () => {
    const screens = planScreens({
      routes: ["/"],
      breakpoints: [bp("wide")],
      themes: [],
      locales: [],
      states: [],
      maxScreens: 256,
    });
    expect(screens[0].variantName).toBe("wide");
  });

  test("state com filterOf de eixos só entra nas combinações declareds", () => {
    const screens = planScreens({
      routes: ["/"],
      breakpoints: [bp("mobile", 420, 840), bp("wide")],
      themes: [{ name: "light" }, { name: "dark" }],
      locales: [{ name: "pt-BR" }, { name: "en" }],
      states: [
        {
          name: "playground-grafo",
          breakpoints: ["mobile", "wide"],
          themes: ["light"],
          locales: ["pt-BR"],
          actions: [{ type: "click", selector: '[data-aba="grafo"]' }],
        },
      ],
      maxScreens: 256,
    });
    // Base 2×2×2=8 + estado só em claro/pt-BR nos 2 breakpoints.
    expect(screens.length).toBe(10);
    const doEstado = screens.filter(
      (t) => t.state?.name === "playground-grafo",
    );
    expect(doEstado.map((t) => t.variantName).sort()).toEqual([
      "mobile·light·pt-BR·playground-grafo",
      "wide·light·pt-BR·playground-grafo",
    ]);
  });

  test("filterOf de eixo desconhecido falha alto, state não some em silêncio", () => {
    expect(() =>
      planScreens({
        routes: ["/"],
        breakpoints: [bp("wide")],
        themes: [{ name: "light" }],
        locales: [{ name: "pt-BR" }],
        states: [
          {
            name: "menu",
            breakpoints: ["tablet"],
            actions: [{ type: "click", selector: "#menu" }],
          },
        ],
        maxScreens: 256,
      }),
    ).toThrow(/tablet/);
  });

  test("estourar o teto falha alto com a conta", () => {
    expect(() =>
      planScreens({
        routes: Array.from({ length: 20 }, (_, i) => `/r${i}`),
        breakpoints: [bp("a"), bp("b"), bp("c"), bp("d")],
        themes: [{ name: "light" }, { name: "dark" }],
        locales: [{ name: "pt-BR" }, { name: "en" }],
        states: [],
        maxScreens: 256,
      }),
    ).toThrow(/320 screens > capture\.maxScreens=256/);
  });
});

describe("variantUrl", () => {
  test("language fora do padrão leva lang=; padrão não; query declared ganha", () => {
    const screen = {
      route: "/",
      breakpoint: bp("wide"),
      locale: { name: "en" },
      variantName: "x",
    };
    expect(variantUrl("http://x.test", screen, false)).toBe(
      "http://x.test/?lang=en",
    );
    expect(variantUrl("http://x.test", screen, true)).toBe("http://x.test/");
    const declared = {
      ...screen,
      locale: { name: "en", query: { language: "en-US" } },
    };
    expect(variantUrl("http://x.test", declared, false)).toBe(
      "http://x.test/?language=en-US",
    );
  });
});

describe("config capture (validação e resolução)", () => {
  test("state sem seletor / ação desconhecida / teto inválido falham legível", () => {
    const base = { sites: [{ root: "." }] };
    expect(() =>
      validateConfig({
        ...base,
        capture: { states: [{ name: "m", actions: [{ type: "click" }] }] },
      }),
    ).toThrow(/exige selector/);
    expect(() =>
      validateConfig({
        ...base,
        capture: {
          states: [
            { name: "m", actions: [{ type: "explodir", selector: "#x" }] },
          ],
        },
      }),
    ).toThrow(/type precisa ser/);
    expect(() =>
      validateConfig({ ...base, capture: { maxScreens: 0 } }),
    ).toThrow(/maxScreens/);
    expect(() =>
      validateConfig({ ...base, capture: { desconhecido: 1 } }),
    ).toThrow(/chave desconhecida/);
    expect(() =>
      validateConfig({
        ...base,
        capture: {
          themes: [
            "claro",
            { name: "escuro", attributes: { "data-tema": "escuro" } },
          ],
          locales: ["pt-BR", "en"],
          states: [
            {
              name: "menu",
              routes: ["/"],
              actions: [{ type: "click", selector: "[data-menu]" }],
            },
          ],
          stability: { windowMs: 300, strict: true },
          animation: "sample",
          animationSampleMs: 500,
          determinism: { seed: 7 },
        },
      }),
    ).not.toThrow();
  });

  test("resolveCapture aplica padrões seguros e determinismo declared", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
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
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
    writeFileSync(join(root, "index.html"), "<html></html>");
    const sites = resolveSites(root, {
      sites: [{ root: ".", builder: "html" }],
      capture: { themes: ["light", "dark"], locales: ["pt-BR", "en"] },
    });
    expect(sites[0].themes).toEqual(["light", "dark"]);
    expect(sites[0].locales).toEqual(["pt-BR", "en"]);
    expect(sites[0].capture.themes[0].colorScheme).toBe("light");
    expect(sites[0].capture.themes[1].colorScheme).toBe("dark");
  });
});

describe("detecção de eixos do site", () => {
  test("tema claro/escuro via data-tema e language via inlang", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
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
    expect(eixos.themes.map((t) => t.name)).toEqual(["light", "dark"]);
    expect(eixos.themes[0].attributes).toEqual({ "data-tema": "claro" });
    expect(eixos.locales.map((l) => l.name)).toEqual(["pt-BR", "en"]);
    expect(eixos.evidence.length).toBeGreaterThanOrEqual(2);
  });

  test("um lado só não inventa eixo", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
    writeFileSync(join(root, "index.html"), '<html data-tema="escuro"></html>');
    expect(detectCaptureAxes(root).themes).toEqual([]);
  });
});

describe("descoberta de routes", () => {
  test("vanilla: crawl de links internos do HTML servido", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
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
    writeFileSync(
      join(root, "equipe.html"),
      "<html><body>Equipe</body></html>",
    );
    const servidor = await serveStaticDir(root);
    try {
      const capture = resolveCapture(root, {
        capture: { themes: [], locales: [] },
      });
      const descobertas = await discoverRoutes(
        siteFalso(root),
        servidor.url,
        capture,
      );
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

  test("override de routes desliga a descoberta", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
    const capture = resolveCapture(root, {});
    const descobertas = await discoverRoutes(
      siteFalso(root, { routes: ["/so-esta"] }),
      "http://127.0.0.1:9",
      capture,
    );
    expect(descobertas.routes).toEqual(["/so-esta"]);
    expect(descobertas.sources["/so-esta"]).toEqual([
      "override (config/--routes)",
    ]);
  });

  test("motor: prerender .output/public + routeTree TanStack, dinâmica declared", () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-"));
    mkdirSync(join(root, ".output", "public", "sobre"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(
      join(root, ".output", "public", "index.html"),
      "<html></html>",
    );
    writeFileSync(
      join(root, ".output", "public", "sobre", "index.html"),
      "<html></html>",
    );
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

describe("events de recurso/console (classificação)", () => {
  test("CSS/JS mesma origin falho é crítico; resto é limitação nomeada", () => {
    const events = [
      {
        kind: "response",
        url: "http://127.0.0.1:9/app.css",
        status: 404,
        resourceType: "stylesheet",
      },
      {
        kind: "requestfailed",
        url: "http://127.0.0.1:9/chunk.js",
        resourceType: "script",
        failure: "net::ERR_FAILED",
      },
      {
        kind: "response",
        url: "http://127.0.0.1:9/foto.png",
        status: 404,
        resourceType: "image",
      },
      {
        kind: "response",
        url: "https://cdn.externo.test/lib.css",
        status: 404,
        resourceType: "stylesheet",
      },
      { kind: "console", level: "error", text: "boom" },
      { kind: "console", level: "log", text: "oi" },
      { kind: "pageerror", text: "TypeError: x" },
    ];
    const classificados = classifyCaptureEvents(
      events,
      "http://127.0.0.1:9",
      "/",
    );
    expect(classificados.critical.length).toBe(2);
    expect(classificados.limitations.join(" ")).toContain("foto.png");
    expect(classificados.limitations.join(" ")).toContain(
      "console.error: boom",
    );
    expect(classificados.limitations.join(" ")).toContain(
      "pageerror: TypeError",
    );
    expect(classificados.limitations.join(" ")).not.toContain("oi");
    expect(classificados.counts).toEqual({
      requestfailed: 1,
      responseError: 3,
      console: 2,
      pageerror: 1,
    });
  });
});

describe("determinismo (canonicalização/hash/signature)", () => {
  test("porta e timestamp fora; conteúdo dentro", () => {
    expect(canonicalizeUrl("http://127.0.0.1:54321/sobre")).toBe(
      "http://<origin-local>/sobre",
    );
    const a = captureHash({
      generatedAt: "2026-12-26T10:00:00.000Z",
      baseUrl: "http://127.0.0.1:1111",
      screens: [{ route: "/", text: "oi" }],
    });
    const b = captureHash({
      generatedAt: "2027-01-01T00:00:00.000Z",
      baseUrl: "http://127.0.0.1:2222",
      screens: [{ route: "/", text: "oi" }],
    });
    const c = captureHash({ screens: [{ route: "/", text: "tchau" }] });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(canonicalizeCaptureValue({ b: 1, a: 2 })).toEqual({ a: 2, b: 1 });
  });

  test("signature cobre text/imagens/fontes/animações/canvas", () => {
    const root = {
      tag: "body",
      classes: [],
      styles: { "font-family": "Inter" },
      children: [
        { tag: "h1", classes: [], styles: {}, text: "Título", children: [] },
        {
          tag: "img",
          classes: [],
          styles: {},
          attributes: { src: "/a.png" },
          image: { src: "/a.png", data: "QUJD" },
          children: [],
        },
        {
          tag: "canvas",
          classes: [],
          styles: {},
          image: { src: "canvas:1", data: "REVG", width: 10, height: 20 },
          children: [],
        },
        {
          tag: "div",
          classes: [],
          styles: {},
          children: [],
          animations: [
            { kind: "CSSAnimation", name: "girar", iterations: "infinita" },
          ],
        },
      ],
    };
    const signature = screenSignature(root);
    expect(signature.texts).toBe(1);
    expect(signature.fontes).toEqual(["Inter"]);
    expect(signature.imagens.length).toBe(2);
    expect(signature.canvas).toEqual(["canvas:1:10x20"]);
    expect(signature.animations).toEqual(["CSSAnimation:girar:iter=infinita"]);
    expect(screenSignature(root).hash).toBe(signature.hash);
    expect(signature.partes.arvore).toMatch(/^[0-9a-f]{64}$/);
  });

  test("divergência de signature nomeia a parte que mudou", () => {
    const base = {
      tag: "body",
      classes: [],
      styles: {},
      children: [
        { tag: "h1", classes: [], styles: {}, text: "Título", children: [] },
        {
          tag: "canvas",
          classes: [],
          styles: {},
          image: { src: "canvas:1", data: "QUJD", width: 10, height: 20 },
          children: [],
        },
      ],
    };
    const canvasMudou = structuredClone(base);
    canvasMudou.children[1].image.data = "REVG";
    // Canvas redesenhado (fonte fallback × real): diverge
    // imagens+arvore, texto/fontes intactos — causa nomeada.
    expect(
      signatureDivergence(screenSignature(base), screenSignature(canvasMudou)),
    ).toEqual(["imagens", "arvore"]);
    const textoMudou = structuredClone(base);
    textoMudou.children[0].text = "Outro";
    expect(
      signatureDivergence(screenSignature(base), screenSignature(textoMudou)),
    ).toEqual(["texts", "arvore"]);
    expect(
      signatureDivergence(screenSignature(base), screenSignature(base)),
    ).toEqual([]);
    // E nomeia a imagem dona da divergência (canvas × chart ×
    // arquivo), não só a parte "imagens".
    expect(
      imageDivergence(screenSignature(base), screenSignature(canvasMudou)),
    ).toEqual(["canvas:1"]);
    expect(
      imageDivergence(screenSignature(base), screenSignature(base)),
    ).toEqual([]);
  });

  test("fonte travada não pendura assentar/pré-carregar (teto no fonts.ready)", async () => {
    // CI do PR #34: build-check estourou o timeout de 30min com a
    // screen 8/35 (menu-mobile) da equivalência nunca terminando.
    // ESPERAR_FONTES tinha teto de 5s na corrida das cargas, mas
    // depois aguardava document.fonts.ready sem teto — e
    // face.load() de fonte com rede travada mantém o ready
    // pendente pra sempre. ASSENTAR_PAGINA idem. Aqui a fonte
    // nunca carrega e o ready nunca resolve; setTimeout falso
    // dispara na hora e registra os tetos pedidos.
    const tetos = [];
    const setTimeoutFalso = (fn, ms) => {
      tetos.push(ms);
      return setTimeout(fn, 0);
    };
    const nunca = new Promise(() => {});
    const combosPedidos = [];
    const documentFalso = {
      fonts: Object.assign(
        [
          {
            load: () => nunca,
            family: '"JetBrains Mono"',
            weight: "700",
            style: "normal",
          },
          {
            load: () => Promise.resolve(),
            family: '"JetBrains Mono"',
            weight: "500",
            style: "normal",
          },
        ],
        {
          ready: nunca,
          load: (combo, amostra) => {
            combosPedidos.push([combo, amostra]);
            return Promise.resolve([]);
          },
        },
      ),
      documentElement: { scrollHeight: 100 },
    };
    const windowFalsa = { innerHeight: 800, scrollTo: () => {} };
    const rodar = (script) =>
      new Function("document", "window", "setTimeout", `return ${script}`)(
        documentFalso,
        windowFalsa,
        setTimeoutFalso,
      );
    const fontes = await rodar(ESPERAR_FONTES);
    expect(fontes).toEqual({ total: 2, carregadas: 1, completo: false });
    // Preload por família/peso com amostra: força o subset
    // unicode-range que o canvas usa (face.load sozinho não).
    expect(combosPedidos.map(([combo]) => combo)).toEqual([
      'normal 700 16px "JetBrains Mono"',
      'normal 500 16px "JetBrains Mono"',
    ]);
    expect(combosPedidos[0][1]).toContain("ç");
    await rodar(ASSENTAR_PAGINA);
    // Todo teto pedido é finito e nenhum passa de 5s.
    expect(tetos.length).toBeGreaterThan(0);
    expect(Math.max(...tetos)).toBeLessThanOrEqual(5000);
  });

  test("re-semeia Math.random antes do estado (consumo assíncrono não muda o conteúdo)", () => {
    // Flake playground-jogo (CI #42, wide): canvas divergiu
    // (imagens+árvore) sem aviso de fonte. O tabuleiro nasce no
    // clique a partir de Math.random semeado no init, mas libs
    // assíncronas (Monaco/Lit) consomem random em tempo variável
    // antes do clique — original e repetida chegavam ao clique
    // em pontos diferentes da sequência. Re-semear imediatamente
    // antes das ações de estado torna o conteúdo do estado
    // função só da semente declared.
    const rodar = (script, math) =>
      new Function("Math", `return ${script}`)(math);
    const mathFalso = { imul: Math.imul, random: Math.random };
    rodar(determinismReseedScript(42), mathFalso);
    const sequenciaLimpa = [mathFalso.random(), mathFalso.random()];
    // Consumo variável antes do clique (init assíncrono):
    rodar(determinismReseedScript(42), mathFalso);
    mathFalso.random();
    mathFalso.random();
    mathFalso.random();
    // Re-semeadura pré-estado volta ao início da sequência:
    expect(rodar(determinismReseedScript(42), mathFalso)).toBe(true);
    expect([mathFalso.random(), mathFalso.random()]).toEqual(sequenciaLimpa);
    // Sem semente declared, não toca no Math.random do site:
    const original = mathFalso.random;
    expect(rodar(determinismReseedScript(null), mathFalso)).toBe(false);
    expect(mathFalso.random).toBe(original);
  });

  test("grafo de interação como dado (links + states)", () => {
    const grafo = buildInteractionGraph({
      routes: ["/", "/sobre"],
      screens: [
        {
          route: "/",
          root: {
            tag: "body",
            children: [
              { tag: "a", attributes: { href: "/sobre" }, children: [] },
              {
                tag: "a",
                attributes: { href: "https://externo.test/" },
                children: [],
              },
            ],
          },
        },
      ],
      states: [
        {
          name: "menu",
          routes: ["/"],
          actions: [{ type: "click", selector: "#menu" }],
        },
      ],
    });
    expect(grafo.edges).toContainEqual({
      from: "route:/",
      to: "route:/sobre",
      kind: "link",
    });
    expect(
      grafo.edges.some((e) => e.kind === "state" && e.detail.includes("#menu")),
    ).toBe(true);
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

  test("extração de config é leitura de text, sem executar", () => {
    const text = 'routeRules: { "/a": {}, "/b": {} }, external: ["x", "y"]';
    expect(extractConfigKeys(text, "routeRules")).toEqual(["/a", "/b"]);
    expect(extractConfigList(text, "external")).toEqual(["x", "y"]);
  });

  test("doctor: revisão/cache do Playwright parseados", () => {
    const exe =
      "/home/u/.cache/ms-playwright/chromium-1260/chrome-linux/chrome";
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
  const root = mkdtempSync(join(tmpdir(), "briefing-captureMode-real-"));
  writeFileSync(join(root, "index.html"), html);
  for (const [name, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), conteudo);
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

describe("captureMode real: resources críticos e console", () => {
  test("CSS crítico 404 derruba (padrão), nunca reference degradado", async () => {
    await expect(
      capturarHtml(
        '<html><head><link rel="stylesheet" href="/sumiu.css"></head><body><h1>Oi</h1></body></html>',
      ),
    ).rejects.toThrow(/recurso crítico falhou.*sumiu\.css/);
  }, 60_000);

  test("strict=false registra limitação nomeada e captureMode", async () => {
    const resultado = await capturarHtml(
      '<html><head><link rel="stylesheet" href="/sumiu.css"></head>' +
        "<body><h1>Oi</h1><script>console.error('erro proposital')</script></body></html>",
      { resources: { strict: false } },
    );
    expect(resultado.captureMode.resources.critical.join(" ")).toContain(
      "sumiu.css",
    );
    expect(resultado.captureMode.limitations.join(" ")).toContain(
      "limitação nomeada",
    );
    expect(resultado.captureMode.limitations.join(" ")).toContain(
      "console.error",
    );
    expect(resultado.captureMode.captureHash).toMatch(/^[0-9a-f]{64}$/);
    expect(resultado.captureMode.limitationMap.gate.comparator).toBe(
      "captureMode-limitations",
    );
    expect(resultado.captureMode.reference).toBe(true);
  }, 60_000);

  test("Less que não compila é limitação nomeada (strict=false)", async () => {
    const resultado = await capturarHtml(
      '<html><head><link rel="stylesheet/less" type="text/less" href="/estilo.less">' +
        "<script>window.less = { pageLoadFinished: Promise.resolve() }</script></head>" +
        "<body><h1>Less</h1></body></html>",
      { resources: { strict: false } },
      { "estilo.less": "@color: red; h1 { color: @color; }" },
    );
    expect(resultado.captureMode.limitations.join(" ")).toContain(
      "Less não compilou",
    );
    expect(resultado.captureMode.limitations.join(" ")).toContain(
      "/estilo.less",
    );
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
    expect(resultado.captureMode.limitations.join(" ")).not.toContain(
      "Less não compilou",
    );
  }, 60_000);
});

describe("captureMode real: animação, reconhecedores, repetição", () => {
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
    expect(resultado.captureMode.animations.total).toBeGreaterThanOrEqual(2);
    expect(resultado.captureMode.animations.infinite).toBeGreaterThanOrEqual(1);
    const screen = resultado.bundle.screens[0];
    const comAnimacao = [];
    const walk = (no) => {
      if (no.animations) comAnimacao.push(no);
      for (const filho of no.children ?? []) walk(filho);
    };
    walk(screen.root);
    const finita = comAnimacao.find((n) =>
      n.animations.some((a) => a.name === "crescer"),
    );
    expect(finita).toBeTruthy();
    const meta = finita.animations.find((a) => a.name === "crescer");
    expect(meta.kind).toBe("CSSAnimation");
    expect(meta.duracao).toBe(2000);
    expect(meta.delay).toBe(500);
    expect(meta.iterations).toBe(3);
    expect(meta.fill).toBe("forwards");
    expect(meta.easing).toContain("ease-in");
    expect(meta.keyframes.length).toBeGreaterThanOrEqual(2);
    expect(finita.styles["animation-iteration-count"]).toBe("3");
    expect(
      screen.limitations.some(
        (l) => l.feature === "animation" && l.status === "limitacao",
      ),
    ).toBe(true);
    expect(screen.limitationsTotal).toBeGreaterThanOrEqual(
      screen.limitations.length,
    );
    expect(screen.limitationsTruncated).toBe(
      screen.limitationsTotal - screen.limitations.length,
    );
  }, 60_000);

  test("Monaco/xterm/PDF colapsam, extraem text, limitação aproximado", async () => {
    const resultado = await capturarHtml(
      `<html><body>
        <div class="monaco-editor"><div class="view-lines"><div>const x = 1;</div><div>const y = 2;</div></div></div>
        <div class="xterm"><div class="xterm-rows"><div>$ ls</div><div>file.txt</div></div><textarea></textarea></div>
        <div class="react-pdf__Document"><div class="page"><div class="textLayer">Texto do PDF</div><canvas width="10" height="10"></canvas></div></div>
      </body></html>`,
    );
    expect(resultado.captureMode.recognizers).toEqual({
      monaco: 1,
      xterm: 1,
      pdf: 1,
      grafico: 0,
    });
    const screen = resultado.bundle.screens[0];
    const reconhecidos = [];
    const walk = (no) => {
      if (no.attributes?.["data-briefing-reconhecido"]) reconhecidos.push(no);
      for (const filho of no.children ?? []) walk(filho);
    };
    walk(screen.root);
    expect(reconhecidos.length).toBe(3);
    for (const no of reconhecidos) expect(no.children.length).toBe(0);
    expect(reconhecidos.map((n) => n.text).join(" ")).toContain("const x = 1;");
    expect(reconhecidos.map((n) => n.text).join(" ")).toContain("file.txt");
    expect(reconhecidos.map((n) => n.text).join(" ")).toContain("Texto do PDF");
    for (const feature of ["monaco", "xterm", "pdf"])
      expect(
        screen.limitations.some(
          (l) => l.feature === feature && l.status === "aproximado",
        ),
      ).toBe(true);
  }, 60_000);

  test("Monaco: texto declarado legado vence view-lines truncada", async () => {
    // Regressão da equivalência html×tanstack (25 falhas de texto):
    // o lab declara o modelo inteiro em data-briefing-texto e a
    // view-lines só tem a janela virtualizada. Se o nome legado
    // sair do extrator, o texto truncado volta e este teste reprova.
    const declaredText = "const alpha = 1;\nconst beta = 2;\nconst gamma = 3;";
    const resultado = await capturarHtml(
      `<html><body>
        <div data-briefing-texto="${declaredText.replaceAll("\n", "&#10;")}">
          <div class="monaco-editor"><div class="view-lines"><div>const alpha = 1;</div></div></div>
        </div>
      </body></html>`,
    );
    const screen = resultado.bundle.screens[0];
    const recognized = [];
    const walk = (no) => {
      if (no.attributes?.["data-briefing-reconhecido"]) recognized.push(no);
      for (const filho of no.children ?? []) walk(filho);
    };
    walk(screen.root);
    expect(recognized.length).toBe(1);
    expect(recognized[0].text).toBe(declaredText);
  }, 60_000);

  test("determinism.repeat compara signature e passa no estável", async () => {
    const resultado = await capturarHtml(
      "<html><body><h1>Estável</h1><p>mesmo text</p></body></html>",
      { determinism: { repeat: true } },
    );
    expect(resultado.captureMode.determinismRepeat.checked).toBe(1);
    expect(resultado.captureMode.determinismRepeat.divergences).toEqual([]);
    const signature = Object.values(resultado.captureMode.signatures)[0];
    expect(signature.hash).toMatch(/^[0-9a-f]{64}$/);
  }, 60_000);

  test("crawl renderizado (opt-in) acha route só no DOM", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-rendered-"));
    writeFileSync(
      join(root, "index.html"),
      '<html><body><div id="app"></div><script>' +
        "document.getElementById(\"app\").innerHTML = '<a href=\"/route-' + 'spa\">SPA</a>';" +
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
      expect(resultado.captureMode.routes).toContain("/route-spa");
      expect(
        resultado.captureMode.routeSources["/route-spa"].join(" "),
      ).toContain("crawl renderizado");
    } finally {
      await servidor.close();
    }
  }, 60_000);

  test("dev reload opt-in grava rotulado não-reference", async () => {
    const root = mkdtempSync(join(tmpdir(), "briefing-devreload-"));
    writeFileSync(
      join(root, "index.html"),
      "<html><body><h1>Dev</h1></body></html>",
    );
    const servidor = await serveStaticDir(root);
    try {
      const plugin = briefingjsDevReload({ url: servidor.url, root });
      expect(plugin.apply).toBe("serve");
      await plugin.handleHotUpdate({ file: join(root, "index.html") });
      const gravado = JSON.parse(
        readFileSync(join(root, "export", "site", "dev-capture.json"), "utf8"),
      );
      expect(gravado.reference).toBe(false);
      expect(gravado.label).toContain("NÃO é reference");
      expect(existsSync(join(root, "export", "site", "dev-capture.json"))).toBe(
        true,
      );
    } finally {
      await servidor.close();
    }
  }, 60_000);
});

describe("captureMode real: .output/figma opt-in", () => {
  test("sem opt-in não toca; com opt-in espelha .fig/manifesto", async () => {
    const { buildFigmaArtifacts } = await import("../src/builders/nitro.ts");
    for (const outputFigma of [false, true]) {
      const root = mkdtempSync(join(tmpdir(), "briefing-output-figma-"));
      mkdirSync(join(root, ".output", "public"), { recursive: true });
      writeFileSync(
        join(root, "index.html"),
        "<html><body><h1>Oi</h1></body></html>",
      );
      writeFileSync(
        join(root, ".output", "public", "index.html"),
        "<html><body><h1>Oi</h1></body></html>",
      );
      const servidor = await serveStaticDir(root);
      const capture = resolveCapture(root, {
        capture: { themes: [], locales: [], outputFigma },
      });
      const site = siteFalso(root, { routes: ["/"], capture });
      try {
        const resultado = await buildFigmaArtifacts(
          site,
          { ...servidor, builder: "html", artifact: root, limitations: [] },
          { outDir: join(root, "briefingjs") },
        );
        const espelho = join(root, "figma", "briefingjs.fig");
        // engineOutputDir(root) = root (vanilla): espelho em figma/
        expect(existsSync(espelho)).toBe(outputFigma);
        const manifesto = JSON.parse(
          readFileSync(resultado.manifestPath, "utf8"),
        );
        expect(manifesto.run.captureHash).toMatch(/^[0-9a-f]{64}$/);
        expect(manifesto.run.canonicalUrl).toBe("http://<origin-local>");
        expect(manifesto.run.capture.limitationMap.gate.comparator).toBe(
          "captureMode-limitations",
        );
      } finally {
        await servidor.close();
      }
    }
  }, 120_000);
});
