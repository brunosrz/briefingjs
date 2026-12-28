// Testes da metade B (theme/security/emit/compare).
// Escolha: bun test importando o TypeScript direto de src/ —
//   bun test tests/briefingjs.test.mjs
// Motivo: não há dist compilado do src novo (package.json/SConstruct
// fora do escopo desta metade) e o src usa specifiers .js que o
// bun resolve pra .ts; node --test sobre .mjs
// não importaria o TS sem etapa de build. bun:test roda os mesmos
// asserts; quando houver dist, trocar os imports pra dist/ e rodar
// com node --test sem mudar os casos.
import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compareAll,
  mutations,
  renderCompareMarkdown,
  runMutations,
} from "../src/compare/compare.ts";
import { checkAssetLicenses, scanArtifacts } from "../src/core/security.ts";
import {
  buildTheme,
  parseCssVariables,
  validateTheme,
} from "../src/core/theme.ts";
import { emitAll, inspectFigPaints } from "../src/emit/emit.ts";

const bundleAntigo = (theme) => ({
  version: 1,
  generatedAt: new Date().toISOString(),
  project: {
    folder: ".",
    name: "probe",
    framework: "html",
    packageManager: null,
    devScript: null,
  },
  captureMode: "browser",
  theme,
  components: [],
  library: [],
  screens: [
    {
      route: "/",
      title: "Probe",
      size: { name: "wide", width: 1366, height: 768 },
      root: {
        tag: "body",
        classes: [],
        styles: { "background-color": "var(--bg)" },
        rect: { x: 0, y: 0, width: 1366, height: 768 },
        children: [
          {
            tag: "div",
            classes: ["card"],
            text: "Ola",
            styles: { "background-color": "#ff0000", color: "var(--fg)" },
            rect: { x: 40, y: 40, width: 320, height: 200 },
            children: [],
          },
        ],
      },
    },
  ],
  warnings: [],
});

describe("theme", () => {
  test("separa project/library/sem-token a partir do CSS fonte", () => {
    const bundle = bundleAntigo({
      light: { "--bg": "#ffffff", "--fg": "#111111", "--tw-foo": "#123456" },
      dark: { "--bg": "#000000", "--fg": "#eeeeee", "--tw-foo": "#654321" },
      defaultMode: "light",
    });
    const theme = buildTheme(bundle, [
      {
        path: "src/app.css",
        css: ":root{--bg:#ffffff;--fg:#111111} .dark{--bg:#000000;--fg:#eeeeee}",
      },
      { path: "node_modules/lib/dist.css", css: ":root{--tw-foo:#123456}" },
    ]);
    const porNome = Object.fromEntries(theme.tokens.map((t) => [t.name, t]));
    expect(porNome["--bg"].origin).toBe("project");
    expect(porNome["--bg"].valueDark).toBe("#000000");
    expect(porNome["--bg"].uses).toBeGreaterThan(0);
    expect(porNome["--tw-foo"].origin).toBe("library");
    expect(porNome["literal:#ff0000"].origin).toBe("untokenized");
    expect(theme.counts.declaredProject).toBe(2);
    // Biblioteca no theme reprova a sanidade com explicação.
    expect(theme.sanity.ok).toBe(false);
    expect(theme.sanity.problems.join(" ")).toContain("library");
  });

  test("1269/1269 sem origin e sem uso reprova com explicação", () => {
    const vars = (v) =>
      Object.fromEntries(
        Array.from({ length: 1269 }, (_, i) => [`--var-${i}`, v]),
      );
    const theme = buildTheme(
      bundleAntigo({ light: vars("#ffffff"), dark: vars("#000000") }),
    );
    expect(theme.counts.light).toBe(1269);
    expect(theme.counts.dark).toBe(1269);
    expect(theme.sanity.ok).toBe(false);
    expect(theme.sanity.problems.join(" ")).toContain("1269");
    expect(theme.sanity.problems.join(" ")).toContain("sem origin comprovada");
    expect(validateTheme(theme).ok).toBe(false);
  });

  test("theme pequeno com uso e fonte passa; parseCssVariables separa modes", () => {
    const parsed = parseCssVariables(
      ":root{--a:1px} @media (prefers-color-scheme: dark){:root{--a:2px}}",
    );
    expect(parsed.light["--a"]).toBe("1px");
    expect(parsed.dark["--a"]).toBe("2px");
    const theme = buildTheme(
      bundleAntigo({
        light: { "--bg": "#fff", "--fg": "#111" },
        dark: { "--bg": "#000", "--fg": "#eee" },
      }),
      ":root{--bg:#fff;--fg:#111}.dark{--bg:#000;--fg:#eee}",
    );
    expect(theme.sanity.ok).toBe(true);
  });
});

describe("security", () => {
  test("segredo plantado é pego sem expor o value", () => {
    const aws = "AKIA" + "1234567890ABCDEF";
    const gh = `ghp_${"a".repeat(36)}`;
    const report = scanArtifacts([
      {
        path: "bundle-graph.json",
        content: JSON.stringify({
          a: aws,
          b: gh,
          url: "https://user:s3nh4secreta@exemplo.com/x",
          h: "Bearer abcdefghijklmnopqrstuvwxyz0123456789",
        }),
      },
      { path: ".env", content: "DATABASE_PASSWORD=nao-pode-vazar\n" },
      { path: "proof.txt", content: "-----BEGIN PRIVATE KEY-----\nxyz\n" },
      {
        path: "limpo.txt",
        // biome-ignore lint/suspicious/noTemplateCurlyInString: fixture de segredo redigido
        content: 'api_key: "<sua-chave>" token=${TOKEN} Bearer curto',
      },
    ]);
    expect(report.ok).toBe(false);
    const kinds = report.findings.map((f) => f.kind);
    expect(kinds).toContain("aws-access-key");
    expect(kinds).toContain("github-token");
    expect(kinds).toContain("password-in-url");
    expect(kinds).toContain("bearer-token");
    expect(kinds).toContain("env-leak");
    expect(kinds).toContain("private-key");
    const tudo = JSON.stringify(report);
    expect(tudo).not.toContain(aws);
    expect(tudo).not.toContain(gh);
    expect(tudo).not.toContain("s3nh4secreta");
    expect(tudo).not.toContain("nao-pode-vazar");
    expect(report.findings.every((f) => f.line === null || f.line >= 1)).toBe(
      true,
    );
  });

  test("asset sem origin é bloqueante configurável", () => {
    const assets = [
      { path: "foto.png" },
      { path: "logo.svg", origin: "project", license: "MIT" },
    ];
    expect(checkAssetLicenses(assets)).toHaveLength(1);
    expect(checkAssetLicenses(assets)[0].severity).toBe("blocking");
    expect(
      checkAssetLicenses(assets, { unknownAsset: "warning" })[0].severity,
    ).toBe("warning");
    expect(checkAssetLicenses(assets, { unknownAsset: "ignore" })).toHaveLength(
      0,
    );
  });
});

describe("emit", () => {
  test("emitAll grava tudo lado a lado com o build normal preservado", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-emit-"));
    const engineOut = join(dir, "dist");
    mkdirSync(engineOut, { recursive: true });
    writeFileSync(join(engineOut, "index.html"), "<h1>site buildado</h1>");
    const outDir = join(dir, "figma");
    const bundle = bundleAntigo({
      light: { "--bg": "#ffffff", "--fg": "#111111" },
      dark: { "--bg": "#000000", "--fg": "#eeeeee" },
      defaultMode: "light",
    });
    const reference = { provenance: "build-output", nodes: [] };
    const result = await emitAll(bundle, { nodes: [] }, reference, outDir, {
      engine: {
        builder: "nitro",
        command: "nitro build",
        outputDir: engineOut,
      },
      cssSources:
        ":root{--bg:#ffffff;--fg:#111111}.dark{--bg:#000000;--fg:#eeeeee}",
    });
    for (const f of [
      "bundle-graph.json",
      "reference.json",
      "theme.json",
      "proof.txt",
      "briefingjs.fig",
      "report.md",
      "report.pdf",
      "briefingjs-manifest.json",
      "palette/figma-colors.json",
    ])
      expect(existsSync(join(outDir, f))).toBe(true);
    const manifest = JSON.parse(
      readFileSync(join(outDir, "briefingjs-manifest.json"), "utf8"),
    );
    expect(manifest.figmaReal).toBe("not-proved");
    expect(manifest.figmaRealNote).toBe("Figma real: não provado nesta rodada");
    expect(manifest.engine.preserved).toBe(true);
    expect(manifest.engine.builder).toBe("nitro");
    expect(manifest.engine.artifacts.map((a) => a.path)).toContain(
      "index.html",
    );
    expect(manifest.artifacts.every((a) => a.sha256.length === 64)).toBe(true);
    // Paints: schema atual não liga a variável — manifesto diz a verdade.
    expect(manifest.paints.total).toBeGreaterThan(0);
    expect(manifest.paints.boundToVariable).toBeGreaterThan(0);
    expect(manifest.paints.literal).toBeGreaterThan(0);
    expect(result.files).toContain("briefingjs.fig");
    // Build normal intacto.
    expect(readFileSync(join(engineOut, "index.html"), "utf8")).toContain(
      "site buildado",
    );
  });

  test("emitAll remove nomes legados em português do export", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-emit-legacy-"));
    const outDir = join(dir, "figma");
    // Resíduo de emissão antiga: pasta/arquivos em português ao lado
    // dos atuais em inglês (print do Bruno: paleta/ + palette/).
    mkdirSync(join(outDir, "paleta"), { recursive: true });
    writeFileSync(join(outDir, "paleta", "palette.svg"), "<svg/>");
    for (const legacy of [
      "prova.txt",
      "relatorio.md",
      "relatorio.pdf",
      "briefing.fig",
    ])
      writeFileSync(join(outDir, legacy), "legado");
    await emitAll(
      bundleAntigo({
        light: { "--bg": "#ffffff" },
        dark: { "--bg": "#000000" },
      }),
      { nodes: [] },
      null,
      outDir,
      {},
    );
    const names = readdirSync(outDir);
    for (const legacy of [
      "paleta",
      "prova.txt",
      "relatorio.md",
      "relatorio.pdf",
      "briefing.fig",
    ])
      expect(names).not.toContain(legacy);
    expect(names).toContain("palette");
    expect(names).toContain("proof.txt");
    expect(names).toContain("report.md");
  });

  test("emitAll recusa escrever dentro da saída do motor", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-emit2-"));
    await expect(
      emitAll(
        bundleAntigo({ light: {}, dark: {} }),
        { nodes: [] },
        null,
        join(dir, "dist", "figma"),
        {
          engine: { builder: "vite", outputDir: join(dir, "dist") },
        },
      ),
    ).rejects.toThrow("sem substituir");
  });

  test("inspectFigPaints decodifica o .fig emitido", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-fig-"));
    const { manifest } = await emitAll(
      bundleAntigo({
        light: { "--bg": "#ffffff" },
        dark: { "--bg": "#000000" },
      }),
      { nodes: [] },
      null,
      dir,
    );
    const bytes = readFileSync(join(dir, "briefingjs.fig"));
    const paints = await inspectFigPaints(bytes);
    expect(paints.error).toBeNull();
    expect(paints.nodes).toBe(manifest.paints.nodes);
    expect(paints.literal).toBe(manifest.paints.literal);
  });
});

describe("compare + mutações", () => {
  test("golden passa (só limitação Figma real) e relatório é acionável", async () => {
    const [fixture] = mutations();
    const report = await compareAll(fixture.reference, fixture.reference);
    expect(report.ok).toBe(true);
    expect(report.figmaReal).toBe("not-proved");
    expect(report.gates.find((g) => g.comparator === "figma-real").status).toBe(
      "limitation",
    );
    const md = renderCompareMarkdown(report);
    expect(md).toContain("Figma real: não provado nesta rodada");
    expect(md).toContain("Onde corrigir");
  });

  test("todas as mutações obrigatórias são pegas apontando o nó", async () => {
    const results = await runMutations();
    expect(results.map((r) => r.id)).toEqual([
      "card-esticado",
      "text-trocado",
      "token-trocado",
      "count-absurda-1269",
      "name-generico",
      "image-trocada",
      "frame-vazando",
      "mestre-fixo",
    ]);
    for (const r of results) {
      expect(r.caught).toBe(true);
      if (r.nodeId)
        expect(r.failures.some((f) => f.nodeId === r.nodeId)).toBe(true);
    }
  });

  test("compare com .fig registra paints literais como limitação", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-cmp-"));
    await emitAll(
      bundleAntigo({
        light: { "--bg": "#ffffff" },
        dark: { "--bg": "#000000" },
      }),
      { nodes: [] },
      null,
      dir,
    );
    const figBytes = readFileSync(join(dir, "briefingjs.fig"));
    const [fixture] = mutations();
    const report = await compareAll(
      fixture.reference,
      fixture.reference,
      figBytes,
    );
    const figGate = report.gates.find(
      (g) => g.comparator === "fig-decodificado",
    );
    expect(figGate.status).toBe("limitation");
    // Estrutural nó a nó: .fig de outro bundle não casa com este
    // gabarito — limitação nomeada de não-casado (não round-trip
    // genérico); paints literais também seguem limitação.
    expect(report.findings.some((f) => f.field === "fig.nodeMap")).toBe(true);
  });
});
