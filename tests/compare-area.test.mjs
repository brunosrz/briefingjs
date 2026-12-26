// Testes da área compare/security/contracts (issue #4): equivalência
// semântica entre stacks, diff de screenshot ligado a nó, gates com
// tolerância declarada, mutações extras, segurança/redistribuição e
// matriz de compatibilidade gerada de fixture com evidência.
//   bun test tests/compare-area.test.mjs
import { describe, expect, test } from "bun:test";
import {
  compareAll,
  compareStacks,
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
