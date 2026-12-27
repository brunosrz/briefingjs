// Testes da área compare/security/contracts (issue #4): equivalência
// semântica entre stacks, diff de screenshot ligado a nó, gates com
// tolerância declarada, mutações extras, segurança/redistribuição e
// matriz de compatibilidade gerada de fixture com evidência.
//   bun test tests/compare-area.test.mjs
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  compareAll,
  compareStacks,
  normalizeGraph,
  normalizeTokenValue,
  semanticKey,
  diffScreenshots,
  equivalenceMutations,
  mutations,
  renderCompareMarkdown,
  renderStackEquivalenceMarkdown,
  runEquivalenceMutations,
  runExtraMutations,
} from "../src/compare/compare.ts";
import {
  checkAssetLicenses,
  redistributionGate,
  scanArtifacts,
} from "../src/core/security.ts";
import {
  generateCompatibilityMatrix,
  renderCompatibilityMarkdown,
} from "../src/core/contracts.ts";
import { idiomaDaUrl } from "../labs/tanstack/src/store.ts";

const render = (paint) => {
  const width = 400, height = 300;
  const pixels = new Uint8Array(width * height * 4).fill(255);
  paint?.(pixels, width);
  return {
    route: "/", breakpoint: "laptop", section: "projetos",
    width, height, pixels,
    nodes: [{ id: "card-1", name: "ProductCard", rect: { x: 40, y: 40, width: 320, height: 200 } }],
  };
};

describe("screenshot/diff por seção e breakpoint", () => {
  test("região divergente aponta o nó responsável", () => {
    const diff = diffScreenshots({
      expected: render(),
      obtained: render((px, width) => {
        for (let y = 40; y < 240; y++)
          for (let x = 40; x < 360; x++) {
            const i = (y * width + x) * 4;
            px[i] = 0; px[i + 1] = 0; px[i + 2] = 0;
          }
      }),
    });
    expect(diff.ok).toBe(false);
    expect(diff.regions.length).toBeGreaterThan(0);
    expect(diff.regions[0].nodeIds).toContain("card-1");
    const region = diff.findings.find((f) => f.field === "screenshot.region");
    expect(region.nodeId).toBe("card-1");
    expect(region.section).toBe("projetos");
    expect(region.breakpoint).toBe("laptop");
  });

  test("render igual passa; dimensão divergente reprova; sem render é limitação", async () => {
    expect(diffScreenshots({ expected: render(), obtained: render() }).ok).toBe(true);
    const menor = { ...render(), width: 200, pixels: new Uint8Array(200 * 300 * 4).fill(255) };
    const diff = diffScreenshots({ expected: render(), obtained: menor });
    expect(diff.ok).toBe(false);
    expect(diff.findings[0].field).toBe("screenshot.dimensions");

    const [fixture] = mutations();
    const report = await compareAll(fixture.gabarito, fixture.gabarito);
    expect(report.gates.find((g) => g.comparator === "screenshot").status).toBe("limitation");
    expect(report.figmaRealNote).toBe("Figma real: não provado nesta rodada");
    for (const gate of report.gates) {
      expect(gate.tolerance.length).toBeGreaterThan(0);
      expect(gate.justification.length).toBeGreaterThan(0);
    }
    expect(renderCompareMarkdown(report)).toContain("seção:");
  });
});

describe("equivalência semântica entre stacks (html × tanstack)", () => {
  test("mesmo site com ids diferentes é equivalente; divergência é bug apontando nó", () => {
    const [equivalente] = equivalenceMutations();
    const ok = compareStacks(equivalente.left, equivalente.right);
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBeGreaterThan(0);
    expect(ok.gates.find((g) => g.comparator === "equivalencia-stacks").status).toBe("pass");
    expect(renderStackEquivalenceMarkdown(ok)).toContain("html × tanstack");

    const results = runEquivalenceMutations();
    expect(results.map((r) => r.id)).toEqual([
      "equivalente-passa", "texto-divergente-stacks",
      "geometria-divergente-stacks", "token-divergente-stacks",
      "no-faltando-stacks", "theme-biblioteca-stacks",
      "screenshot-regiao-divergente", "screenshot-igual-passa",
    ]);
    for (const r of results) expect(r.caught).toBe(true);
    const texto = results.find((r) => r.id === "texto-divergente-stacks");
    expect(texto.report.findings.some((f) => f.severity === "fail")).toBe(true);
    expect(
      texto.report.gates.find((g) => g.comparator === "equivalencia-stacks").status,
    ).toBe("fail");
  });

  test("mutações extras da issue são pegas apontando o nó", async () => {
    const results = await runExtraMutations();
    expect(results.map((r) => r.id)).toEqual([
      "texto-transbordando", "estilo-divergente", "estilo-ausente",
      "imagem-src-trocada", "no-faltando", "id-duplicado",
      "sobreposicao-indevida", "secao-inflada",
    ]);
    for (const r of results) {
      expect(r.caught).toBe(true);
      expect(r.failures.some((f) => f.nodeId === r.nodeId)).toBe(true);
    }
  });
});

describe("segurança: segredo em artefato e licença de asset", () => {
  test("padrões novos e binário (.fig) são varridos sem expor valor", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.assinatura123456";
    const stripe = "sk_live_" + "a".repeat(24);
    const figBytes = new TextEncoder().encode(`binario${stripe}resto`);
    const report = scanArtifacts([
      { path: "bundle.json", content: JSON.stringify({ jwt }) },
      { path: "briefing.fig", content: figBytes },
      { path: "limpo.md", content: "token: <seu-token> api_key: \"${API_KEY}\"" },
    ]);
    expect(report.ok).toBe(false);
    expect(report.redistributionBlocked).toBe(true);
    expect(report.blocking).toBeGreaterThanOrEqual(2);
    expect(report.scannedFiles).toBe(3);
    const kinds = report.findings.map((f) => f.kind);
    expect(kinds).toContain("jwt");
    expect(kinds).toContain("stripe-key");
    const tudo = JSON.stringify(report);
    expect(tudo).not.toContain(jwt);
    expect(tudo).not.toContain(stripe);
  });

  test("asset sem origem bloqueia redistribuição; origem conhecida libera", () => {
    const assets = [
      { path: "foto.png" },
      { src: "https://cdn.exemplo.com/logo.svg" },
      { path: "icone.svg", origin: "projeto", license: "MIT" },
      { path: "interno.png", origin: "projeto", redistributable: false },
      { path: "misterio.png", origin: "unknown", license: "desconhecida" },
    ];
    const gate = redistributionGate(assets);
    expect(gate.allowed).toBe(false);
    expect(gate.blockedAssets).toContain("foto.png");
    expect(gate.blockedAssets).toContain("interno.png");
    expect(gate.blockedAssets).toContain("misterio.png");
    expect(gate.blockedAssets).not.toContain("icone.svg");
    expect(checkAssetLicenses([{ path: "a.png", origin: "projeto" }])).toHaveLength(0);
    expect(redistributionGate(assets, { unknownAsset: "ignore" }).allowed).toBe(false);
  });
});

describe("matriz de compatibilidade gerada de fixture", () => {
  const fixtures = [
    {
      builder: "nitro", stack: "Vite+TanStack+Nitro", claimed: "proved",
      evidence: [{ kind: "lab-build", ref: "labs/tanstack (PR #8)", date: "2026-12-26" }],
    },
    {
      builder: "html", stack: "HTML/CSS/JS vanilla", claimed: "proved",
      evidence: [{ kind: "lab-build", ref: "labs/html (PR #8)", date: "2026-12-26" }],
    },
    {
      builder: "next", stack: "Next", claimed: "proved",
      evidence: [{ kind: "lab-build", ref: "labs/vinext", date: "2025-01-01" }],
      limitations: ["runner genérico, sem encaixe provado"],
    },
    { builder: "angular", stack: "Angular", claimed: "declared", evidence: [] },
  ];

  test("evidência velha ou ausente rebaixa a célula sozinha", () => {
    const matrix = generateCompatibilityMatrix(fixtures, {
      now: new Date("2026-12-26T12:00:00Z"),
      maxEvidenceAgeDays: 90,
    });
    const porBuilder = Object.fromEntries(matrix.rows.map((r) => [r.builder, r]));
    expect(porBuilder.nitro.level).toBe("proved");
    expect(porBuilder.html.level).toBe("proved");
    expect(porBuilder.next.level).toBe("declared");
    expect(porBuilder.next.downgradeReason).toContain("janela declarada");
    expect(porBuilder.angular.level).toBe("unproved");
    const md = renderCompatibilityMarkdown(matrix);
    expect(md).toContain("Vite+TanStack+Nitro");
    expect(md).toContain("não provado");
    expect(md).toContain("labs/tanstack (PR #8) (2026-12-26)");
  });
});


// ------------------------------------------------------------------
// Regressão escopo A: identidade do comparador + labs equivalentes.
// ------------------------------------------------------------------

const noBase = (extra = {}) => ({
  id: "n1", tag: "div", classes: ["card"], route: "/",
  breakpoint: "laptop", section: "projetos",
  rect: { x: 40, y: 40, width: 320, height: 200 },
  style: { display: "flex", "background-color": "#3399ff" },
  ...extra,
});
const grafo = (...nodes) => ({ nodes });

describe("identidade semântica: normalize/semanticKey/compareStacks", () => {
  test("normalize preserva tag/classes/atributos/oculto e herda seção", () => {
    const g = normalizeGraph({
      nodes: [{
        id: "sec", tag: "section", classes: ["secao"], route: "/",
        breakpoint: "laptop", atributos: { id: "projetos" },
        filhos: [{
          id: "filho", tag: "button", classes: ["btn", "flex", "px-4"],
          texto: "Abrir", oculto: true,
          atributos: { "data-testid": "abrir", "aria-label": "Abrir projeto" },
          retangulo: { x: 0, y: 0, largura: 120, altura: 40 },
        }],
      }],
    });
    const filho = g.byId.get("filho");
    expect(filho.tag).toBe("button");
    expect(filho.classes).toEqual(["btn", "flex", "px-4"]);
    expect(filho.attributes["data-testid"]).toBe("abrir");
    expect(filho.attributes["aria-label"]).toBe("Abrir projeto");
    expect(filho.hidden).toBe(true);
    expect(filho.section).toBe("projetos");
    // Utility fora da chave; tag/classe semântica/data/aria/seção/texto dentro.
    const chave = semanticKey(filho);
    expect(chave).toContain("button");
    expect(chave).toContain("btn");
    expect(chave).not.toContain("px-4");
    expect(chave).toContain("abrir");
    expect(chave).toContain("projetos");
    expect(chave).toContain("oculto");
  });

  test("instância sem tag/classe/texto tem identidade (não some da equivalência)", () => {
    const g = normalizeGraph(grafo({
      id: "card-1", kind: "instance", route: "/", breakpoint: "laptop",
      rect: { x: 40, y: 40, width: 320, height: 200 },
      token: "--token-0",
      component: { name: "ProductCard", masterId: "card-master" },
    }));
    expect(semanticKey(g.byId.get("card-1"))).toContain("ProductCard");
  });

  test("token #3399ff × #39f passa (normalizeColor); token trocado reprova", () => {
    expect(normalizeTokenValue("#3399ff")).toBe(normalizeTokenValue("#39f"));
    expect(normalizeTokenValue("var(--blue)")).toBe("--blue");
    const ok = compareStacks(
      grafo(noBase({ token: "#3399ff" })),
      grafo(noBase({
        id: "outro", token: "#39f",
        style: { display: "flex", "background-color": "rgb(51, 153, 255)" },
      })),
    );
    expect(ok.ok).toBe(true);
    const trocado = compareStacks(
      grafo(noBase({ token: "#3399ff" })),
      grafo(noBase({ id: "outro", token: "#ff0000" })),
    );
    expect(trocado.ok).toBe(false);
    expect(trocado.findings.some((f) => f.field === "token")).toBe(true);
  });

  test("geometria divergente reprova sem afrouxar tolerância", () => {
    const report = compareStacks(
      grafo(noBase()),
      grafo(noBase({
        id: "outro", rect: { x: 40, y: 40, width: 420, height: 200 },
      })),
    );
    expect(report.ok).toBe(false);
    expect(report.findings.some(
      (f) => f.comparator === "geometria" && f.field === "rect.width",
    )).toBe(true);
    expect(report.gates.find(
      (g) => g.comparator === "equivalencia-stacks").status).toBe("fail");
    // Dentro de ±2px continua passando.
    const dentro = compareStacks(
      grafo(noBase()),
      grafo(noBase({
        id: "outro", rect: { x: 41, y: 40, width: 322, height: 200 },
      })),
    );
    expect(dentro.ok).toBe(true);
  });

  test("oculto fora da equivalência visual, contado/declarado à parte", () => {
    const visivel = noBase({ tag: "button", classes: ["btn"], texto: "Abrir" });
    const oculto = { ...visivel, id: "o1", oculto: true };
    // Oculto dos dois lados não é par visível nem falha: declarado.
    const ok = compareStacks(grafo(oculto), grafo({ ...oculto, id: "o2" }));
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(0);
    expect(ok.hiddenDeclared.left).toBe(1);
    expect(ok.hiddenDeclared.right).toBe(1);
    expect(ok.hiddenDeclared.leftBySection.projetos).toBe(1);
    // Visível de um lado × só oculto do outro: o visível fica sem
    // equivalente (conteúdo que a outra stack não mostrou) e reprova.
    const cruzado = compareStacks(grafo(visivel), grafo(oculto));
    expect(cruzado.ok).toBe(false);
    expect(cruzado.matchedNodes).toBe(0);
    expect(cruzado.unmatchedLeft).toBe(1);
    expect(cruzado.unmatchedRight).toBe(0);
    expect(cruzado.hiddenDeclared.right).toBe(1);
    // Clone declarado de loop também é oculto declarado, não front.
    const clone = { ...visivel, id: "c1", atributos: { "data-briefing-clone": "carrossel" } };
    const comClone = compareStacks(grafo(visivel, clone), grafo({ ...visivel, id: "v2" }));
    expect(comClone.ok).toBe(true);
    expect(comClone.hiddenDeclared.left).toBe(1);
  });

  test("tela/estado ausente num lado reprova", () => {
    const base = noBase({ tag: "button", classes: ["btn"], texto: "Abrir" });
    const comEstado = grafo(
      base,
      { ...base, id: "g1", estado: "playground-grafo" },
    );
    const semEstado = grafo(base);
    const report = compareStacks(comEstado, semEstado);
    expect(report.ok).toBe(false);
    expect(report.findings.some((f) => f.field === "equivalencia.tela")).toBe(true);
    expect(report.screens).toEqual({ left: 2, right: 1, matched: 1 });
    const igual = compareStacks(comEstado, structuredClone(comEstado));
    expect(igual.ok).toBe(true);
    expect(igual.screens.matched).toBe(2);
  });

  test("recognizer casa por papel+caixa+texto; texto trocado reprova", () => {
    const editor = (extra = {}) => noBase({
      tag: "div", classes: ["monaco-editor"], section: "playground",
      atributos: { "data-briefing-reconhecido": "monaco" },
      texto: "const x = 1;",
      rect: { x: 0, y: 0, width: 800, height: 320 },
      style: { display: "block", "font-size": "13px" },
      ...extra,
    });
    // Fallback textarea de outra stack: mesmo papel, tag/estilo
    // internos diferentes não são divergência; caixa/texto são.
    const ok = compareStacks(
      grafo(editor()),
      grafo(editor({
        id: "fb", tag: "textarea", classes: ["editor-fallback"],
        style: { display: "block", "font-size": "14px" },
      })),
    );
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(1);
    const trocado = compareStacks(
      grafo(editor()),
      grafo(editor({ id: "fb", texto: "const y = 2;" })),
    );
    expect(trocado.ok).toBe(false);
    const caixa = compareStacks(
      grafo(editor()),
      grafo(editor({ id: "fb", rect: { x: 0, y: 0, width: 700, height: 320 } })),
    );
    expect(caixa.ok).toBe(false);
  });

  test("ícone SVG Lucide × manual casa na seção; caixa divergente reprova", () => {
    const icone = (extra = {}) => noBase({
      tag: "svg", classes: [], section: "contato",
      rect: { x: 10, y: 10, width: 18, height: 18 },
      style: { display: "block" },
      ...extra,
    });
    const ok = compareStacks(
      grafo(icone()),
      grafo(icone({ id: "lucide", classes: ["lucide", "lucide-mail"] })),
    );
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(1);
    const caixa = compareStacks(
      grafo(icone()),
      grafo(icone({ id: "lucide", classes: ["lucide", "lucide-mail"],
        rect: { x: 10, y: 10, width: 24, height: 24 } })),
    );
    expect(caixa.ok).toBe(false);
  });

  test("canvas casa por seção/papel/ordem, não pelo caminho DOM", () => {
    const canvas = (extra = {}) => noBase({
      tag: "canvas", classes: [], section: "jogo",
      atributos: { id: "jogo-canvas" },
      rect: { x: 0, y: 0, width: 560, height: 560 },
      imagem: { src: "canvas:0.3.1", hash: "sha256:abc", largura: 560, altura: 560 },
      ...extra,
    });
    const ok = compareStacks(
      grafo(canvas()),
      grafo(canvas({
        id: "wrapper-profundo",
        imagem: { src: "canvas:9.9.9.9", hash: "sha256:abc", largura: 560, altura: 560 },
      })),
    );
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(1);
    // Dois canvas na seção: ordem distingue; trocar tamanhos reprova.
    const dois = (larguras) => grafo(...larguras.map((w, i) => canvas({
      id: `c${i}`, atributos: { id: "palco" },
      rect: { x: i * 600, y: 0, width: w, height: 560 },
    })));
    expect(compareStacks(dois([560, 320]), dois([560, 320])).ok).toBe(true);
    expect(compareStacks(dois([560, 320]), dois([320, 560])).ok).toBe(false);
    // Canvas extra numa stack reprova.
    expect(compareStacks(dois([560]), dois([560, 320])).ok).toBe(false);
  });

  test("item atual do menu Labs: equivalência intencional com evidência, sem tolerância cega", () => {
    const item = (texto, atual, x) => noBase({
      id: `${texto}-${atual ? "atual" : "normal"}`,
      tag: "a", classes: ["labs-item"], texto, section: "navegacao",
      estado: "menu-labs",
      atributos: atual ? { "aria-current": "page", href: "#playground" } : { href: "#playground" },
      rect: { x, y: 40, width: 160, height: 36 },
      style: { display: "block", color: atual ? "#3399ff" : "#a1a1aa" },
    });
    // html marca HTML, tanstack marca TanStack: cor do indicador
    // difere nos dois itens, declarado como limitação com evidência.
    const ok = compareStacks(
      grafo(item("TanStack", false, 0), item("HTML", true, 0)),
      grafo(item("TanStack", true, 0), item("HTML", false, 0)),
    );
    expect(ok.ok).toBe(true);
    const declaradas = ok.findings.filter((f) => f.severity === "limitation" && f.field === "style.color");
    expect(declaradas).toHaveLength(2);
    expect(declaradas[0].message).toContain("aria-current único");
    // Sem aria-current, a mesma cor divergente reprova.
    const semEvidencia = compareStacks(
      grafo(item("TanStack", false, 0), { ...item("HTML", true, 0), atributos: { href: "#playground" } }),
      grafo(item("TanStack", false, 0), item("HTML", false, 0)),
    );
    expect(semEvidencia.ok).toBe(false);
    // Dois atuais num lado também reprova (evidência quebrada).
    const doisAtuais = compareStacks(
      grafo(item("TanStack", true, 0), item("HTML", true, 0)),
      grafo(item("TanStack", true, 0), item("HTML", false, 0)),
    );
    expect(doisAtuais.ok).toBe(false);
  });

  test("duplicados desempatam por proximidade, não pela ordem da lista", () => {
    const botao = (id, x, width) => noBase({
      id, tag: "button", classes: ["btn"], texto: "Abrir",
      rect: { x, y: 40, width, height: 40 },
    });
    const left = grafo(botao("a", 0, 100), botao("b", 500, 200));
    const right = grafo(botao("b2", 500, 200), botao("a2", 0, 100));
    const report = compareStacks(left, right);
    expect(report.ok).toBe(true);
    expect(report.matchedNodes).toBe(2);
  });
});

describe("labs: contraste da janela, reset único e locale", () => {
  const ler = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const luminancia = (hex) => {
    const canal = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
  };
  const contraste = (a, b) => {
    const [hi, lo] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  test("aba do editor legível nos dois labs, valores idênticos", () => {
    const less = ler("../labs/html/css/playground.less");
    const css = ler("../labs/tanstack/src/playground.css");
    for (const fonte of [less, css]) {
      // Selecionada/hover/fallback #fafafa, não selecionada #a1a1aa.
      expect(fonte).toContain("color: #fafafa");
      expect(fonte).toContain("color: #a1a1aa");
      expect(fonte).toContain("color: #9a9aa3");
      // Só .tabs (fora da janela) e .markdown-saida (fundo do tema)
      // mantêm var(--text/muted/subtle): 8 usos de cor nos dois.
      const usos = fonte.match(/color: var\(--(?:text|muted|subtle)\)/g) ?? [];
      expect(usos).toHaveLength(8);
    }
    expect(contraste("#fafafa", "#101013")).toBeGreaterThan(10);
    expect(contraste("#a1a1aa", "#151518")).toBeGreaterThan(4.5);
    expect(contraste("#9a9aa3", "#151518")).toBeGreaterThan(4.5);
  });

  test("reset único: sem preflight no tanstack, geral.css idêntico", () => {
    const styles = ler("../labs/tanstack/src/styles.css");
    expect(styles).not.toContain('@import "tailwindcss";');
    expect(styles).not.toContain("preflight.css");
    expect(styles).toContain('tailwindcss/theme.css');
    expect(styles).toContain('tailwindcss/utilities.css');
    expect(ler("../labs/tanstack/src/geral.css"))
      .toBe(ler("../labs/html/css/geral.css"));
  });

  test("lab html sem CDN: playground local, versões iguais às do tanstack", () => {
    const index = ler("../labs/html/index.html");
    const main = ler("../labs/html/js/main.js");
    for (const fonte of [index, main]) {
      expect(fonte).not.toContain("cdn.jsdelivr.net");
      expect(fonte).not.toContain("https://cdn.");
    }
    for (const caminho of [
      "node_modules/@xterm/xterm/css/xterm.css",
      "node_modules/@xterm/xterm/lib/xterm.js",
      "node_modules/@xterm/addon-fit/lib/addon-fit.js",
      "node_modules/mathjs/lib/browser/math.js",
      "node_modules/monaco-editor/min/vs/loader.js",
    ]) expect(index).toContain(caminho);
    for (const caminho of [
      "../node_modules/pdfjs-dist/build/pdf.min.mjs",
      "../node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
      "../node_modules/monaco-editor/min/",
      "../node_modules/web-tree-sitter",
      'await import("lit")',
    ]) expect(main).toContain(caminho);
    const htmlDeps = JSON.parse(ler("../labs/html/package.json")).dependencies;
    const tanstackDeps = JSON.parse(ler("../labs/tanstack/package.json")).dependencies;
    for (const nome of [
      "@gdscript-analyzer/wasm", "@xterm/addon-fit", "@xterm/xterm",
      "mathjs", "monaco-editor", "pdfjs-dist",
      "tree-sitter-wasms", "web-tree-sitter",
    ]) expect(htmlDeps[nome]).toBe(tanstackDeps[nome]);
    expect(htmlDeps.lit).toBeDefined();
  });

  test("locale tanstack aceita ?lang=en sem quebrar pt-BR", () => {
    expect(idiomaDaUrl("?lang=en")).toBe("en");
    expect(idiomaDaUrl("?lang=pt-BR")).toBe("pt");
    expect(idiomaDaUrl("")).toBeNull();
    expect(idiomaDaUrl("?lang=fr")).toBeNull();
  });
});
