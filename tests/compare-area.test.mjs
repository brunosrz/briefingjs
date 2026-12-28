// Testes da área compare/security/contracts (issue #4): equivalência
// semântica entre stacks, diff de screenshot ligado a nó, gates com
// tolerância declared, mutações extras, segurança/redistribuição e
// matriz de compatibilidade gerada de fixture com evidência.
//   bun test tests/compare-area.test.mjs
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { idiomaDaUrl } from "../labs/tanstack/src/store.ts";
import {
  compareAll,
  compareGraphs,
  compareStacks,
  diffScreenshots,
  equivalenceMutations,
  mutations,
  normalizeGraph,
  normalizeTokenValue,
  renderCompareMarkdown,
  renderStackEquivalenceMarkdown,
  runEquivalenceMutations,
  runExtraMutations,
  semanticKey,
} from "../src/compare/compare.ts";
import {
  generateCompatibilityMatrix,
  renderCompatibilityMarkdown,
} from "../src/core/contracts.ts";
import {
  checkAssetLicenses,
  redistributionGate,
  scanArtifacts,
} from "../src/core/security.ts";

const render = (paint) => {
  const width = 400,
    height = 300;
  const pixels = new Uint8Array(width * height * 4).fill(255);
  paint?.(pixels, width);
  return {
    route: "/",
    breakpoint: "wide",
    section: "projetos",
    width,
    height,
    pixels,
    nodes: [
      {
        id: "card-1",
        name: "ProductCard",
        rect: { x: 40, y: 40, width: 320, height: 200 },
      },
    ],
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
            px[i] = 0;
            px[i + 1] = 0;
            px[i + 2] = 0;
          }
      }),
    });
    expect(diff.ok).toBe(false);
    expect(diff.regions.length).toBeGreaterThan(0);
    expect(diff.regions[0].nodeIds).toContain("card-1");
    const region = diff.findings.find((f) => f.field === "screenshot.region");
    expect(region.nodeId).toBe("card-1");
    expect(region.section).toBe("projetos");
    expect(region.breakpoint).toBe("wide");
  });

  test("render igual passa; dimensão divergente reprova; sem render é limitação", async () => {
    expect(diffScreenshots({ expected: render(), obtained: render() }).ok).toBe(
      true,
    );
    const menor = {
      ...render(),
      width: 200,
      pixels: new Uint8Array(200 * 300 * 4).fill(255),
    };
    const diff = diffScreenshots({ expected: render(), obtained: menor });
    expect(diff.ok).toBe(false);
    expect(diff.findings[0].field).toBe("screenshot.dimensions");

    const [fixture] = mutations();
    const report = await compareAll(fixture.reference, fixture.reference);
    expect(report.gates.find((g) => g.comparator === "screenshot").status).toBe(
      "limitation",
    );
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
    expect(
      ok.gates.find((g) => g.comparator === "equivalencia-stacks").status,
    ).toBe("pass");
    expect(renderStackEquivalenceMarkdown(ok)).toContain("html × tanstack");

    const results = runEquivalenceMutations();
    expect(results.map((r) => r.id)).toEqual([
      "equivalente-passa",
      "text-divergente-stacks",
      "geometria-divergente-stacks",
      "token-divergente-stacks",
      "no-faltando-stacks",
      "theme-library-stacks",
      "screenshot-regiao-divergente",
      "screenshot-igual-passa",
    ]);
    for (const r of results) expect(r.caught).toBe(true);
    const text = results.find((r) => r.id === "text-divergente-stacks");
    expect(text.report.findings.some((f) => f.severity === "fail")).toBe(true);
    expect(
      text.report.gates.find((g) => g.comparator === "equivalencia-stacks")
        .status,
    ).toBe("fail");
  });

  test("mutações extras da issue são pegas apontando o nó", async () => {
    const results = await runExtraMutations();
    expect(results.map((r) => r.id)).toEqual([
      "text-transbordando",
      "estilo-divergente",
      "estilo-ausente",
      "image-src-trocada",
      "no-faltando",
      "id-duplicado",
      "sobreposicao-indevida",
      "secao-inflada",
    ]);
    for (const r of results) {
      expect(r.caught).toBe(true);
      expect(r.failures.some((f) => f.nodeId === r.nodeId)).toBe(true);
    }
  });
});

describe("segurança: segredo em artefato e licença de asset", () => {
  test("padrões novos e binário (.fig) são varridos sem expor value", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.assinatura123456";
    const stripe = `sk_live_${"a".repeat(24)}`;
    const figBytes = new TextEncoder().encode(`binario${stripe}resto`);
    const report = scanArtifacts([
      { path: "bundle.json", content: JSON.stringify({ jwt }) },
      { path: "briefingjs.fig", content: figBytes },
      // biome-ignore lint/suspicious/noTemplateCurlyInString: fixture de segredo redigido
      { path: "limpo.md", content: 'token: <seu-token> api_key: "${API_KEY}"' },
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

  test("asset sem origin bloqueia redistribuição; origin conhecida libera", () => {
    const assets = [
      { path: "foto.png" },
      { src: "https://cdn.exemplo.com/logo.svg" },
      { path: "icone.svg", origin: "project", license: "MIT" },
      { path: "interno.png", origin: "project", redistributable: false },
      { path: "misterio.png", origin: "unknown", license: "desconhecida" },
    ];
    const gate = redistributionGate(assets);
    expect(gate.allowed).toBe(false);
    expect(gate.blockedAssets).toContain("foto.png");
    expect(gate.blockedAssets).toContain("interno.png");
    expect(gate.blockedAssets).toContain("misterio.png");
    expect(gate.blockedAssets).not.toContain("icone.svg");
    expect(
      checkAssetLicenses([{ path: "a.png", origin: "project" }]),
    ).toHaveLength(0);
    expect(redistributionGate(assets, { unknownAsset: "ignore" }).allowed).toBe(
      false,
    );
  });
});

describe("matriz de compatibilidade gerada de fixture", () => {
  const fixtures = [
    {
      builder: "nitro",
      stack: "Vite+TanStack+Nitro",
      claimed: "proved",
      evidence: [
        { kind: "lab-build", ref: "labs/tanstack (PR #8)", date: "2026-12-26" },
      ],
    },
    {
      builder: "html",
      stack: "HTML/CSS/JS vanilla",
      claimed: "proved",
      evidence: [
        { kind: "lab-build", ref: "labs/html (PR #8)", date: "2026-12-26" },
      ],
    },
    {
      builder: "next",
      stack: "Next",
      claimed: "proved",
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
    const porBuilder = Object.fromEntries(
      matrix.rows.map((r) => [r.builder, r]),
    );
    expect(porBuilder.nitro.level).toBe("proved");
    expect(porBuilder.html.level).toBe("proved");
    expect(porBuilder.next.level).toBe("declared");
    expect(porBuilder.next.downgradeReason).toContain("janela declared");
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
  id: "n1",
  tag: "div",
  classes: ["card"],
  route: "/",
  breakpoint: "wide",
  section: "projetos",
  rect: { x: 40, y: 40, width: 320, height: 200 },
  style: { display: "flex", "background-color": "#3399ff" },
  ...extra,
});
const grafo = (...nodes) => ({ nodes });

describe("identidade semântica: normalize/semanticKey/compareStacks", () => {
  test("normalize preserva tag/classes/attributes/hidden e herda seção", () => {
    const g = normalizeGraph({
      nodes: [
        {
          id: "sec",
          tag: "section",
          classes: ["secao"],
          route: "/",
          breakpoint: "wide",
          attributes: { id: "projetos" },
          children: [
            {
              id: "filho",
              tag: "button",
              classes: ["btn", "flex", "px-4"],
              text: "Abrir",
              hidden: true,
              attributes: {
                "data-testid": "abrir",
                "aria-label": "Abrir project",
              },
              rect: { x: 0, y: 0, width: 120, height: 40 },
            },
          ],
        },
      ],
    });
    const filho = g.byId.get("filho");
    expect(filho.tag).toBe("button");
    expect(filho.classes).toEqual(["btn", "flex", "px-4"]);
    expect(filho.attributes["data-testid"]).toBe("abrir");
    expect(filho.attributes["aria-label"]).toBe("Abrir project");
    expect(filho.hidden).toBe(true);
    expect(filho.section).toBe("projetos");
    // Utility fora da chave; tag/classe semântica/data/aria/seção/texto dentro.
    const chave = semanticKey(filho);
    expect(chave).toContain("button");
    expect(chave).toContain("btn");
    expect(chave).not.toContain("px-4");
    expect(chave).toContain("abrir");
    expect(chave).toContain("projetos");
    expect(chave).toContain("hidden");
  });

  test("instância sem tag/classe/text tem identidade (não some da equivalência)", () => {
    const g = normalizeGraph(
      grafo({
        id: "card-1",
        kind: "instance",
        route: "/",
        breakpoint: "wide",
        rect: { x: 40, y: 40, width: 320, height: 200 },
        token: "--token-0",
        component: { name: "ProductCard", masterId: "card-master" },
      }),
    );
    expect(semanticKey(g.byId.get("card-1"))).toContain("ProductCard");
  });

  test("token #3399ff × #39f passa (normalizeColor); token trocado reprova", () => {
    expect(normalizeTokenValue("#3399ff")).toBe(normalizeTokenValue("#39f"));
    expect(normalizeTokenValue("var(--blue)")).toBe("--blue");
    const ok = compareStacks(
      grafo(noBase({ token: "#3399ff" })),
      grafo(
        noBase({
          id: "outro",
          token: "#39f",
          style: { display: "flex", "background-color": "rgb(51, 153, 255)" },
        }),
      ),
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
      grafo(
        noBase({
          id: "outro",
          rect: { x: 40, y: 40, width: 420, height: 200 },
        }),
      ),
    );
    expect(report.ok).toBe(false);
    expect(
      report.findings.some(
        (f) => f.comparator === "geometria" && f.field === "rect.width",
      ),
    ).toBe(true);
    expect(
      report.gates.find((g) => g.comparator === "equivalencia-stacks").status,
    ).toBe("fail");
    // Dentro de ±2px continua passando.
    const dentro = compareStacks(
      grafo(noBase()),
      grafo(
        noBase({
          id: "outro",
          rect: { x: 41, y: 40, width: 322, height: 200 },
        }),
      ),
    );
    expect(dentro.ok).toBe(true);
  });

  test("hidden fora da equivalência visual, contado/declared à part", () => {
    const visivel = noBase({ tag: "button", classes: ["btn"], text: "Abrir" });
    const hidden = { ...visivel, id: "o1", hidden: true };
    // Oculto dos dois lados não é par visível nem falha: declared.
    const ok = compareStacks(grafo(hidden), grafo({ ...hidden, id: "o2" }));
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(0);
    expect(ok.hiddenDeclared.left).toBe(1);
    expect(ok.hiddenDeclared.right).toBe(1);
    expect(ok.hiddenDeclared.leftBySection.projetos).toBe(1);
    // Visível de um lado × só oculto do outro: o visível fica sem
    // equivalente (conteúdo que a outra stack não mostrou) e reprova.
    const cruzado = compareStacks(grafo(visivel), grafo(hidden));
    expect(cruzado.ok).toBe(false);
    expect(cruzado.matchedNodes).toBe(0);
    expect(cruzado.unmatchedLeft).toBe(1);
    expect(cruzado.unmatchedRight).toBe(0);
    expect(cruzado.hiddenDeclared.right).toBe(1);
    // Clone declared de loop também é oculto declared, não front.
    const clone = {
      ...visivel,
      id: "c1",
      attributes: { "data-briefing-clone": "carrossel" },
    };
    const comClone = compareStacks(
      grafo(visivel, clone),
      grafo({ ...visivel, id: "v2" }),
    );
    expect(comClone.ok).toBe(true);
    expect(comClone.hiddenDeclared.left).toBe(1);
  });

  test("screen/state ausente num lado reprova", () => {
    const base = noBase({ tag: "button", classes: ["btn"], text: "Abrir" });
    const comEstado = grafo(base, {
      ...base,
      id: "g1",
      state: "playground-grafo",
    });
    const semEstado = grafo(base);
    const report = compareStacks(comEstado, semEstado);
    expect(report.ok).toBe(false);
    expect(report.findings.some((f) => f.field === "equivalencia.screen")).toBe(
      true,
    );
    expect(report.screens).toEqual({ left: 2, right: 1, matched: 1 });
    const igual = compareStacks(comEstado, structuredClone(comEstado));
    expect(igual.ok).toBe(true);
    expect(igual.screens.matched).toBe(2);
  });

  test("recognizer casa por papel+caixa+text; text trocado reprova", () => {
    const editor = (extra = {}) =>
      noBase({
        tag: "div",
        classes: ["monaco-editor"],
        section: "playground",
        attributes: { "data-briefing-reconhecido": "monaco" },
        text: "const x = 1;",
        rect: { x: 0, y: 0, width: 800, height: 320 },
        style: { display: "block", "font-size": "13px" },
        ...extra,
      });
    // Fallback textarea de outra stack: mesmo papel, tag/estilo
    // internos diferentes não são divergência; caixa/texto são.
    const ok = compareStacks(
      grafo(editor()),
      grafo(
        editor({
          id: "fb",
          tag: "textarea",
          classes: ["editor-fallback"],
          style: { display: "block", "font-size": "14px" },
        }),
      ),
    );
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(1);
    const trocado = compareStacks(
      grafo(editor()),
      grafo(editor({ id: "fb", text: "const y = 2;" })),
    );
    expect(trocado.ok).toBe(false);
    const caixa = compareStacks(
      grafo(editor()),
      grafo(
        editor({ id: "fb", rect: { x: 0, y: 0, width: 700, height: 320 } }),
      ),
    );
    expect(caixa.ok).toBe(false);
  });

  test("ícone SVG Lucide × manual casa na seção; caixa divergente reprova", () => {
    const icone = (extra = {}) =>
      noBase({
        tag: "svg",
        classes: [],
        section: "contato",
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
      grafo(
        icone({
          id: "lucide",
          classes: ["lucide", "lucide-mail"],
          rect: { x: 10, y: 10, width: 24, height: 24 },
        }),
      ),
    );
    expect(caixa.ok).toBe(false);
  });

  test("canvas casa por seção/papel/ordem, não pelo path DOM", () => {
    const canvas = (extra = {}) =>
      noBase({
        tag: "canvas",
        classes: [],
        section: "jogo",
        attributes: { id: "jogo-canvas" },
        rect: { x: 0, y: 0, width: 560, height: 560 },
        image: {
          src: "canvas:0.3.1",
          hash: "sha256:abc",
          width: 560,
          height: 560,
        },
        ...extra,
      });
    const ok = compareStacks(
      grafo(canvas()),
      grafo(
        canvas({
          id: "wrapper-profundo",
          image: {
            src: "canvas:9.9.9.9",
            hash: "sha256:abc",
            width: 560,
            height: 560,
          },
        }),
      ),
    );
    expect(ok.ok).toBe(true);
    expect(ok.matchedNodes).toBe(1);
    // Dois canvas na seção: ordem distingue; trocar tamanhos reprova.
    const dois = (larguras) =>
      grafo(
        ...larguras.map((w, i) =>
          canvas({
            id: `c${i}`,
            attributes: { id: "palco" },
            rect: { x: i * 600, y: 0, width: w, height: 560 },
          }),
        ),
      );
    expect(compareStacks(dois([560, 320]), dois([560, 320])).ok).toBe(true);
    expect(compareStacks(dois([560, 320]), dois([320, 560])).ok).toBe(false);
    // Canvas extra numa stack reprova.
    expect(compareStacks(dois([560]), dois([560, 320])).ok).toBe(false);
  });

  test("item atual do menu Labs: equivalência intencional com evidência, sem tolerância cega", () => {
    const item = (text, atual, x) =>
      noBase({
        id: `${text}-${atual ? "atual" : "normal"}`,
        tag: "a",
        classes: ["labs-item"],
        text,
        section: "navegacao",
        state: "menu-labs",
        attributes: atual
          ? { "aria-current": "page", href: "#playground" }
          : { href: "#playground" },
        rect: { x, y: 40, width: 160, height: 36 },
        style: { display: "block", color: atual ? "#3399ff" : "#a1a1aa" },
      });
    // html marca HTML, tanstack marca TanStack: cor do indicador
    // difere nos dois itens, declared como limitação com evidência.
    const ok = compareStacks(
      grafo(item("TanStack", false, 0), item("HTML", true, 0)),
      grafo(item("TanStack", true, 0), item("HTML", false, 0)),
    );
    expect(ok.ok).toBe(true);
    const declareds = ok.findings.filter(
      (f) => f.severity === "limitation" && f.field === "style.color",
    );
    expect(declareds).toHaveLength(2);
    expect(declareds[0].message).toContain("aria-current único");
    // Sem aria-current, a mesma cor divergente reprova.
    const semEvidencia = compareStacks(
      grafo(item("TanStack", false, 0), {
        ...item("HTML", true, 0),
        attributes: { href: "#playground" },
      }),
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
    const botao = (id, x, width) =>
      noBase({
        id,
        tag: "button",
        classes: ["btn"],
        text: "Abrir",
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
      const uses = fonte.match(/color: var\(--(?:text|muted|subtle)\)/g) ?? [];
      expect(uses).toHaveLength(8);
    }
    expect(contraste("#fafafa", "#101013")).toBeGreaterThan(10);
    expect(contraste("#a1a1aa", "#151518")).toBeGreaterThan(4.5);
    expect(contraste("#9a9aa3", "#151518")).toBeGreaterThan(4.5);
  });

  test("reset único: sem preflight no tanstack, geral.css idêntico", () => {
    const styles = ler("../labs/tanstack/src/styles.css");
    expect(styles).not.toContain('@import "tailwindcss";');
    expect(styles).not.toContain("preflight.css");
    expect(styles).toContain("tailwindcss/theme.css");
    expect(styles).toContain("tailwindcss/utilities.css");
    expect(ler("../labs/tanstack/src/geral.css")).toBe(
      ler("../labs/html/css/geral.css"),
    );
  });

  test("override de especificidade só nos 4 CSS dos labs html/tanstack", () => {
    // Justificativa: os 40 warnings de noDescendingSpecificity
    // (20 por lab: 6 em geral.css + 14 em playground.css) comparam
    // seletores de subárvores disjuntas do site de referência
    // (.topo-nav > a:hover × .card a; .tabs button[aria-selected]
    // × botões de .editor-abas/.grafo-trilha/.grafo-zoom/
    // .pdf-controles; #grafo-detalhe h3/p/a × .markdown-saida e
    // .jogo-info), onde a ordem é por componente, não por
    // especificidade. Reordenar por especificidade espalharia
    // cada componente pelo arquivo e, no playground, desfaria o
    // nesting do playground.less (o playground.css do html é
    // compilado dele; o do tanstack é a cópia espelhada), além de
    // mexer na cascata onde há sobreposição real (th/td genéricos
    // × .dados-grade th/td, .tabs/.editor-abas entre geral.css e
    // playground.css). Baixar a especificidade com :where() ou
    // inflar a dos seletores fracos mudaria quem vence essas
    // disputas. Por isso a regra é desligada só nestes 4 arquivos
    // — nem global, nem labs/**/*.css: CSS novo de lab (ex.:
    // labs/tanstack/src/styles.css) continua lintado pela regra.
    const biomeConfig = JSON.parse(ler("../biome.json"));
    // Regra não desligada globalmente: preset recomendado intacto.
    expect(biomeConfig.linter.rules.preset).toBe("recommended");
    expect(
      biomeConfig.linter.rules.style.noDescendingSpecificity,
    ).toBeUndefined();
    expect(biomeConfig.overrides).toHaveLength(1);
    const [override] = biomeConfig.overrides;
    expect([...override.includes].sort()).toEqual([
      "labs/html/css/geral.css",
      "labs/html/css/playground.css",
      "labs/tanstack/src/geral.css",
      "labs/tanstack/src/playground.css",
    ]);
    // Só esta regra, só desligada: nenhuma outra regra afrouxada.
    expect(override.linter.rules).toEqual({
      style: { noDescendingSpecificity: "off" },
    });
    // Os 4 arquivos existem e seguem sendo o par espelhado.
    for (const path of override.includes)
      expect(ler(`../${path}`).length).toBeGreaterThan(0);
  });

  test("lab html sem CDN: playground local, versões iguais às do tanstack", () => {
    const index = ler("../labs/html/index.html");
    const main = ler("../labs/html/js/main.js");
    for (const fonte of [index, main]) {
      expect(fonte).not.toContain("cdn.jsdelivr.net");
      expect(fonte).not.toContain("https://cdn.");
    }
    for (const path of [
      "node_modules/@xterm/xterm/css/xterm.css",
      "node_modules/@xterm/xterm/lib/xterm.js",
      "node_modules/@xterm/addon-fit/lib/addon-fit.js",
      "node_modules/mathjs/lib/browser/math.js",
      "node_modules/monaco-editor/min/vs/loader.js",
    ])
      expect(index).toContain(path);
    for (const path of [
      "../node_modules/pdfjs-dist/build/pdf.min.mjs",
      "../node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
      "../node_modules/monaco-editor/min/",
      "../node_modules/web-tree-sitter",
      'await import("lit")',
    ])
      expect(main).toContain(path);
    const htmlDeps = JSON.parse(ler("../labs/html/package.json")).dependencies;
    const tanstackDeps = JSON.parse(
      ler("../labs/tanstack/package.json"),
    ).dependencies;
    for (const name of [
      "@gdscript-analyzer/wasm",
      "@xterm/addon-fit",
      "@xterm/xterm",
      "mathjs",
      "monaco-editor",
      "pdfjs-dist",
      "tree-sitter-wasms",
      "web-tree-sitter",
    ])
      expect(htmlDeps[name]).toBe(tanstackDeps[name]);
    expect(htmlDeps.lit).toBeDefined();
  });

  test("locale tanstack aceita ?lang=en sem quebrar pt-BR", () => {
    expect(idiomaDaUrl("?lang=en")).toBe("en");
    expect(idiomaDaUrl("?lang=pt-BR")).toBe("pt");
    expect(idiomaDaUrl("")).toBeNull();
    expect(idiomaDaUrl("?lang=fr")).toBeNull();
  });
});

describe("contagens: entidade token/asset do grafo casa com o reference", () => {
  // O grafo emitido indexa token (theme) e asset (image do nó) como
  // entidades próprias; o reference guarda token no theme e asset no
  // image do nó, sem entidade. Warning pra cada uma era ruído falso
  // (22 no lab html real) escondendo warning de verdade. Token/asset
  // inventado, sem par no reference, continua warning.
  const reference = {
    provenance: "build de produção servido",
    screens: [
      {
        route: "/",
        size: { name: "wide", width: 800, height: 600 },
        root: {
          id: "no:root",
          tag: "div",
          rect: { x: 0, y: 0, width: 800, height: 600 },
          children: [
            {
              id: "no:img",
              tag: "img",
              rect: { x: 0, y: 0, width: 40, height: 40 },
              image: { src: "imagens/vectora.svg", kind: "svg" },
              children: [],
            },
            {
              id: "no:canvas",
              tag: "canvas",
              rect: { x: 0, y: 40, width: 200, height: 100 },
              image: { src: "canvas:0.1", kind: "canvas" },
              children: [],
            },
          ],
        },
      },
    ],
    components: [],
    theme: { light: { "--amber": "#f59e0b" }, dark: {} },
  };
  const graphWith = (extraEntities) => ({
    entities: [
      {
        id: "frame:/@wide",
        kind: "screen",
        name: "/ @ wide",
        route: "/",
        breakpoint: "wide",
        rect: { x: 0, y: 0, width: 800, height: 600 },
      },
      {
        id: "no:root",
        kind: "no",
        name: "div",
        tag: "div",
        route: "/",
        breakpoint: "wide",
        parentId: "frame:/@wide",
        rect: { x: 0, y: 0, width: 800, height: 600 },
      },
      {
        id: "no:img",
        kind: "no",
        name: "img",
        tag: "img",
        route: "/",
        breakpoint: "wide",
        parentId: "no:root",
        rect: { x: 0, y: 0, width: 40, height: 40 },
        image: { src: "imagens/vectora.svg", kind: "svg" },
      },
      {
        id: "no:canvas",
        kind: "no",
        name: "canvas",
        tag: "canvas",
        route: "/",
        breakpoint: "wide",
        parentId: "no:root",
        rect: { x: 0, y: 40, width: 200, height: 100 },
        image: { src: "canvas:0.1", kind: "canvas" },
      },
      {
        id: "token:amber",
        kind: "token",
        name: "--amber",
        payload: { light: "#f59e0b", origin: "project" },
      },
      {
        id: "asset:vectora",
        kind: "asset",
        name: "vectora.svg",
        payload: { src: "imagens/vectora.svg", kind: "svg" },
      },
      {
        id: "asset:canvas",
        kind: "asset",
        name: "canvas:0.1",
        payload: { src: "canvas:0.1", kind: "canvas" },
      },
      ...extraEntities,
    ],
    theme: { light: { "--amber": "#f59e0b" }, dark: {} },
  });
  const existenceWarnings = (extraEntities) =>
    compareGraphs(reference, graphWith(extraEntities)).findings.filter(
      (finding) =>
        finding.comparator === "contagens" &&
        finding.severity === "warning" &&
        finding.field === "existência",
    );

  test("token do theme e asset de image/canvas não viram warning", () => {
    expect(existenceWarnings([])).toEqual([]);
  });

  test("token e asset inventados continuam warning", () => {
    const warnings = existenceWarnings([
      {
        id: "token:inventado",
        kind: "token",
        name: "--inventado",
        payload: { light: "#000000", origin: "project" },
      },
      {
        id: "asset:inventado",
        kind: "asset",
        name: "inventado.png",
        payload: { src: "imagens/inventado.png", kind: "image" },
      },
    ]);
    expect(warnings.map((warning) => warning.nodeId).sort()).toEqual([
      "asset:inventado",
      "token:inventado",
    ]);
  });
});
