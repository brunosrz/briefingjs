// Escopo B: segurança decodificada/quarentena, licença por
// evidência, gate prova-txt, .fig nó a nó, screenshot PNG,
// palette.jpg opt-in e evidência Figma real separada da emissão.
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
import { deflateSync } from "node:zlib";
import {
  assertScannedPaths,
  checkAssetLicenses,
  classifyAsset,
  redactSecrets,
  scanArtifacts,
} from "../src/core/security.ts";
import { decodePng } from "../src/core/png.ts";
import { bundleToGraph, gabaritoFromBundle } from "../src/core/graph.ts";
import {
  decodeFigNodes,
  emitAll,
  inspectFigPaints,
  SecurityBlockedError,
} from "../src/emit/emit.ts";
import { buildFigNodeMap } from "../src/emit/fig-nodes.ts";
import { gerarFig } from "../old/builder/src/fig-bundle.ts";
import { collectAssets } from "../src/emit/assets.ts";
import { compareAll, diffScreenshots } from "../src/compare/compare.ts";
import { checkProva, parseProva } from "../src/compare/prova.ts";
import { resolveSites, validateConfig } from "../src/detect/detect.ts";
import { main } from "../src/cli/index.ts";

const bundleAntigo = (extra = {}) => ({
  versao: 1,
  geradoEm: "2026-12-26T00:00:00.000Z",
  projeto: {
    pasta: ".",
    nome: "probe",
    framework: "html",
    gerenciador: null,
    scriptDev: null,
  },
  captura: "navegador",
  theme: {
    claro: { "--bg": "#ffffff", "--fg": "#111111" },
    escuro: { "--bg": "#000000", "--fg": "#eeeeee" },
    padrao: "claro",
  },
  componentes: [],
  biblioteca: [],
  telas: [
    {
      rota: "/",
      titulo: "Probe",
      tamanho: { nome: "laptop", largura: 1440, altura: 900 },
      raiz: {
        tag: "body",
        classes: [],
        estilos: { "background-color": "#ffffff" },
        retangulo: { x: 0, y: 0, largura: 1440, altura: 900 },
        filhos: [
          {
            tag: "div",
            classes: ["card"],
            texto: "Ola mundo",
            estilos: { color: "#111111", "font-family": "Inter, sans-serif" },
            retangulo: { x: 40, y: 40, largura: 320, altura: 200 },
            filhos: [],
          },
        ],
      },
    },
  ],
  avisos: [],
  ...extra,
});

const grafoEGabarito = (bundle) => ({
  graph: bundleToGraph(bundle, { builder: "html", site: "probe" }),
  gabarito: gabaritoFromBundle(bundle, {
    builder: "html",
    site: "probe",
    baseUrl: "http://127.0.0.1:1/",
  }),
});

function pngRgb(width, height, rgb) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (tipo, dados) => {
    const cab = Buffer.alloc(8);
    cab.writeUInt32BE(dados.length, 0);
    cab.write(tipo, 4, "ascii");
    const rodape = Buffer.alloc(4);
    rodape.writeUInt32BE(crc(Buffer.concat([cab.subarray(4), dados])), 0);
    return Buffer.concat([cab, dados, rodape]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const linhas = [];
  for (let y = 0; y < height; y++) {
    const linha = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) linha.set(rgb, 1 + x * 3);
    linhas.push(linha);
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(Buffer.concat(linhas))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

describe("varredura enxerga decodificado", () => {
  const segredo = "ghp_" + "a".repeat(36);
  test(".aco UTF-16BE, PDF Tj quebrado/escapado, JPG metadado e fonte", () => {
    // .aco v2 com nome = segredo em UTF-16BE
    const nome = `${segredo}\0`;
    const aco = Buffer.concat([
      Buffer.from([0, 2, 0, 1, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0]),
      (() => {
        const b = Buffer.alloc(4);
        b.writeUInt32BE(nome.length);
        return b;
      })(),
      Buffer.from(nome, "utf16le").swap16(),
    ]);
    const pdf = new TextEncoder().encode(
      `%PDF-1.4\nBT (ghp_${"a".repeat(20)}) Tj (${"a".repeat(16)}) Tj ET\n` +
        `BT (Bearer abcdefghijklmnop\\(qrst) Tj ET\n%%EOF`,
    );
    const comentario = Buffer.from(`token: "${segredo}"`, "latin1");
    const jpg = new Uint8Array(
      Buffer.concat([
        Buffer.from([0xff, 0xd8, 0xff, 0xfe]),
        (() => {
          const b = Buffer.alloc(2);
          b.writeUInt16BE(comentario.length + 2);
          return b;
        })(),
        comentario,
        Buffer.from([0xff, 0xd9]),
      ]),
    );
    const report = scanArtifacts([
      { path: "paleta/adobe-swatch.aco", content: new Uint8Array(aco) },
      { path: "relatorio.pdf", content: pdf },
      {
        path: "paleta/palette.jpg",
        content: jpg,
        sourceText: `<svg>${segredo}</svg>`,
      },
      {
        path: "briefing.fig",
        content: new Uint8Array([1, 2, 3]),
        decodedTexts: [`nome ${segredo}`],
      },
    ]);
    expect(report.ok).toBe(false);
    expect(report.scannedPaths).toEqual([
      "briefing.fig",
      "paleta/adobe-swatch.aco",
      "paleta/palette.jpg",
      "relatorio.pdf",
    ]);
    const vias = new Set(report.findings.map((f) => f.via));
    expect(vias.has("decoded")).toBe(true);
    expect(JSON.stringify(report)).not.toContain(segredo);
    expect(() => assertScannedPaths(report, ["briefing.fig"])).toThrow(
      "varrido sem emitir",
    );
    expect(() =>
      assertScannedPaths(report, [
        ...report.scannedPaths,
        "briefingjs-manifest.json",
      ]),
    ).toThrow("fora da varredura: briefingjs-manifest.json");
  });

  test("redactSecrets não republica valor", () => {
    const texto = redactSecrets(
      `Bearer ${"x".repeat(24)} e ${segredo} API_KEY=valor-secreto-123`,
    );
    expect(texto).not.toContain(segredo);
    expect(texto).not.toContain("valor-secreto-123");
    expect(texto).toContain("[redigido]");
  });
});

describe("licença por evidência, sem inventar origem", () => {
  test("remoto bloqueia, declarado passa, fonte é aviso, project-file passa", () => {
    expect(
      classifyAsset({ src: "https://cdn.exemplo.com/foto.png" }).classification,
    ).toBe("remote");
    expect(
      checkAssetLicenses([{ src: "https://cdn.exemplo.com/foto.png" }])[0]
        .severity,
    ).toBe("blocking");
    expect(
      checkAssetLicenses([
        {
          src: "https://cdn.exemplo.com/foto.png",
          origin: "banco X",
          license: "uso comercial",
        },
      ]),
    ).toHaveLength(0);
    const fonte = checkAssetLicenses([
      { name: "FonteRara", kind: "fonte", embedded: false },
    ]);
    expect(fonte[0].severity).toBe("warning");
    expect(
      checkAssetLicenses([
        {
          src: "imagens/logo.svg",
          classification: "project-file",
          evidence: "arquivo dentro do projeto: /projeto/imagens/logo.svg",
        },
      ]),
    ).toHaveLength(0);
    expect(checkAssetLicenses([{ src: "canvas:0.1" }])).toHaveLength(0);
  });

  test("coleta background-image e fontes do bundle/CSS", () => {
    const bundle = bundleAntigo();
    bundle.telas[0].raiz.filhos[0].estilos["background-image"] =
      "url(https://cdn.exemplo.com/fundo.png)";
    const assets = collectAssets(bundle, null, {
      cssSources: [
        {
          path: "/projeto/src/app.css",
          css: "@font-face{font-family:'MinhaFonte';src:url(https://fonts.exemplo.com/m.woff2)}",
        },
      ],
    });
    const fundo = assets.find((a) => a.kind === "background");
    expect(fundo.classification).toBe("remote");
    expect(assets.some((a) => a.kind === "fonte" && a.name === "Inter")).toBe(
      true,
    );
    expect(
      assets.some((a) => a.kind === "fonte" && a.name === "MinhaFonte"),
    ).toBe(true);
    const declarados = collectAssets(bundle, null, {
      declarations: [{ match: "https://cdn.exemplo.com/*", license: "CC0" }],
    });
    expect(declarados.find((a) => a.kind === "background").classification).toBe(
      "declared",
    );
  });

  test("config sites[].assets[]/paletteJpg/screenshotRenders valida e resolve", () => {
    const config = validateConfig({
      version: 1,
      sites: [
        {
          root: ".",
          builder: "html",
          paletteJpg: true,
          assets: [
            { match: "https://fonts.gstatic.com/*", license: "OFL-1.1" },
          ],
          screenshotRenders: [
            { expected: "a.png", obtained: "b.png", route: "/" },
          ],
        },
      ],
    });
    const [site] = resolveSites("/tmp/projeto", config);
    expect(site.paletteJpg).toBe(true);
    expect(site.assets[0].license).toBe("OFL-1.1");
    expect(site.screenshotRenders).toHaveLength(1);
    expect(() =>
      validateConfig({
        sites: [{ root: ".", assets: [{ match: "x.png" }] }],
      }),
    ).toThrow("não declara nada");
    expect(() =>
      validateConfig({
        sites: [{ root: ".", chaveInventada: 1 }],
      }),
    ).toThrow("chave desconhecida");
  });
});

describe("emissão em quarentena + conjunto completo", () => {
  test("segredo bloqueia e destino não recebe artefato", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-quarentena-"));
    const outDir = join(dir, "figma");
    const bundle = bundleAntigo();
    bundle.telas[0].raiz.filhos[0].texto = "ghp_" + "b".repeat(36);
    const { graph, gabarito } = grafoEGabarito(bundle);
    await expect(
      emitAll(bundle, graph, gabarito, outDir),
    ).rejects.toBeInstanceOf(SecurityBlockedError);
    expect(existsSync(outDir)).toBe(false);
  });

  test("asset remoto bloqueia; declaração libera; manifesto registra tudo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-licenca-"));
    const bundle = bundleAntigo();
    bundle.telas[0].raiz.filhos[0].imagem = {
      src: "https://cdn.exemplo.com/foto.png",
      tipo: "png",
      dados: "",
    };
    const { graph, gabarito } = grafoEGabarito(bundle);
    await expect(
      emitAll(bundle, graph, gabarito, join(dir, "bloqueado")),
    ).rejects.toThrow("sem origem/licença conhecida");
    expect(existsSync(join(dir, "bloqueado"))).toBe(false);

    const outDir = join(dir, "figma");
    const resultado = await emitAll(bundle, graph, gabarito, outDir, {
      assetDeclarations: [
        {
          match: "https://cdn.exemplo.com/*",
          origin: "banco X",
          license: "uso comercial",
        },
      ],
      extraArtifacts: [
        { path: "bundle.json", content: `${JSON.stringify(bundle)}\n` },
        { path: "bundle-graph.json", content: `${JSON.stringify(graph)}\n` },
      ],
    });
    const manifesto = resultado.manifest;
    for (const esperado of [
      "briefingjs-manifest.json",
      "bundle.json",
      "bundle-graph.json",
      "bundle-grafo.json",
      "gabarito.json",
      "compare-report.json",
      "fig-node-map.json",
      "briefing.fig",
      "paleta/adobe-swatch.aco",
      "paleta/palette.pdf",
      "prova.txt",
    ])
      expect(manifesto.security.scannedPaths).toContain(esperado);
    expect(manifesto.security.ok).toBe(true);
    expect(manifesto.figmaRealEvidence.provedAt).toBe("2026-12-26");
    expect(manifesto.figmaRealEvidence.url).toContain("figma.com/design/");
    expect(manifesto.thisEmissionReimported).toBe(false);
    expect(resultado.report.figmaRealEvidence.provedAt).toBe("2026-12-26");
    expect(resultado.report.thisEmissionReimported).toBe(false);
    // JPG fora do núcleo por padrão, README condicional, aviso propagado.
    expect(existsSync(join(outDir, "paleta/palette.jpg"))).toBe(false);
    expect(
      readFileSync(join(outDir, "paleta/README.md"), "utf8"),
    ).not.toContain("palette.jpg");
    expect(manifesto.avisos.join(" ")).toContain("palette.jpg fora da emissão");
    expect(manifesto.palette).toEqual({ jpgOptIn: false, jpgGenerated: false });
  });

  test("paletteJpg opt-in tenta gerar e README acompanha o resultado", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-jpg-"));
    const bundle = bundleAntigo();
    const { graph, gabarito } = grafoEGabarito(bundle);
    const resultado = await emitAll(bundle, graph, gabarito, dir, {
      paletteJpg: true,
    });
    expect(resultado.manifest.palette.jpgOptIn).toBe(true);
    const readme = readFileSync(join(dir, "paleta/README.md"), "utf8");
    expect(readme.includes("palette.jpg")).toBe(
      resultado.manifest.palette.jpgGenerated,
    );
    if (!resultado.manifest.palette.jpgGenerated)
      expect(resultado.manifest.avisos.join(" ")).toContain(
        "palette.jpg não gerado",
      );
  });
});

describe("gate prova-txt e .fig nó a nó", () => {
  test("prova emitida passa; declaração adulterada reprova; ausência é limitação", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-prova-"));
    const bundle = bundleAntigo();
    const { graph, gabarito } = grafoEGabarito(bundle);
    const resultado = await emitAll(bundle, graph, gabarito, dir);
    const provaGate = resultado.report.gates.find(
      (g) => g.comparator === "prova-txt",
    );
    expect(provaGate.status).toBe("pass");
    const prova = readFileSync(join(dir, "prova.txt"), "utf8");
    expect(parseProva(prova).telas).toBe(1);
    expect(checkProva(prova, gabarito, graph)).toHaveLength(0);
    const adulterada = prova
      .replace("telas: 1", "telas: 7")
      .replace('content: "Ola mundo"', 'content: "Texto inventado"');
    const achados = checkProva(adulterada, gabarito, graph);
    expect(
      achados.some((a) => a.severity === "fail" && a.field === "prova.telas"),
    ).toBe(true);
    expect(achados.some((a) => a.field === "prova.content")).toBe(true);
    const semProva = await compareAll(gabarito, graph);
    expect(
      semProva.gates.find((g) => g.comparator === "prova-txt").status,
    ).toBe("limitation");
  });

  test("fig-node-map casa frame/nós/token; gate estrutural sem limitação de mapa", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-figmap-"));
    const bundle = bundleAntigo();
    const { graph, gabarito } = grafoEGabarito(bundle);
    const resultado = await emitAll(bundle, graph, gabarito, dir);
    const mapa = JSON.parse(
      readFileSync(join(dir, "fig-node-map.json"), "utf8"),
    );
    expect(Object.values(mapa.map)).toContain("frame:/@laptop");
    expect(mapa.counts.matched).toBeGreaterThanOrEqual(3);
    expect(mapa.unmatchedFig).toHaveLength(0);
    expect(mapa.unmatchedExpected).toHaveLength(0);
    const figGate = resultado.report.gates.find(
      (g) => g.comparator === "fig-decodificado",
    );
    expect(figGate.status).not.toBe("fail");
    expect(
      resultado.report.findings.some((f) => f.field === "fig.nodeMap"),
    ).toBe(false);
  });
});

describe("screenshot PNG no pipeline", () => {
  test("decoder próprio + diff determinismo rotulado + externo", () => {
    const vermelho = pngRgb(32, 32, [255, 0, 0]);
    const azul = pngRgb(32, 32, [0, 0, 255]);
    const decodificado = decodePng(vermelho);
    expect(decodificado.width).toBe(32);
    expect([...decodificado.pixels.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    const base = {
      route: "/",
      breakpoint: "laptop",
      width: 32,
      height: 32,
      origin: "determinism",
      nodes: [
        {
          id: "no:1",
          name: "card",
          rect: { x: 0, y: 0, width: 32, height: 32 },
        },
      ],
    };
    const igual = diffScreenshots({
      expected: { ...base, png: vermelho },
      obtained: { ...base, png: vermelho },
    });
    expect(igual.ok).toBe(true);
    const divergente = diffScreenshots({
      expected: { ...base, png: vermelho },
      obtained: { ...base, png: azul },
    });
    expect(divergente.ok).toBe(false);
    expect(divergente.findings[0].message).toContain("determinismo");
    expect(divergente.regions[0].nodeIds).toContain("no:1");
  });
});

describe("CLI validate sai 1 por segurança", () => {
  test("artefato com segredo bloqueia mesmo com comparador ok", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-cli-"));
    const bundle = bundleAntigo();
    const { graph, gabarito } = grafoEGabarito(bundle);
    writeFileSync(
      join(dir, "briefingjs.json"),
      JSON.stringify({
        version: 1,
        output: "briefing",
        sites: [{ root: ".", builder: "html" }],
      }),
    );
    await emitAll(bundle, graph, gabarito, join(dir, "briefing"));
    writeFileSync(
      join(dir, "briefing", "prova.txt"),
      `${readFileSync(join(dir, "briefing", "prova.txt"), "utf8")}\n${"ghp_" + "c".repeat(36)}\n`,
    );
    expect(await main(["validate", dir])).toBe(1);
  });
});

describe("integração lab: alinhamento .fig, contagens, contraste, limitações", () => {
  // Regressão 2026-12-26 (lab html, 241 falhas): position base-94
  // ordenada por localeCompare embaralhava irmãos de mesmo nome;
  // seletor esperado sem #id do modelo; instância referenciada
  // pelo id antigo (componente-2) não casava com componente:hash;
  // span sintético de input ficava não-casado.
  test("buildFigNodeMap casa instância, #id, sequência e span sintético", () => {
    const posicao = (i) => {
      const chars = [33, 33, 33, 33];
      let v = i;
      for (let k = 3; k >= 0; k--) {
        chars[k] = 33 + (v % 94);
        v = Math.floor(v / 94);
      }
      return String.fromCharCode(...chars);
    };
    const itens = Array.from({ length: 12 }, (_, i) => ({
      tag: "article",
      classes: ["item"],
      retangulo: { x: 0, y: i * 40, largura: 300, altura: 40 },
      filhos: [
        {
          tag: "h3",
          classes: [],
          texto: `item-${i}`,
          retangulo: { x: 0, y: i * 40, largura: 300, altura: 20 },
          filhos: [],
        },
      ],
    }));
    const gabarito = {
      telas: [
        {
          rota: "/",
          tamanho: { nome: "laptop", largura: 1440, altura: 900 },
          limitacoes: [
            { caminho: "0", tag: "header", feature: "filter", status: "aproximado" },
          ],
          limitacoesTotal: 1,
          limitacoesTruncadas: 0,
          raiz: {
            tag: "body",
            classes: [],
            id: "no:body",
            retangulo: { x: 0, y: 0, largura: 1440, altura: 900 },
            filhos: [
              {
                tag: "header",
                classes: ["topo"],
                id: "no:topo",
                componente: "componente-2",
                retangulo: { x: 0, y: 0, largura: 1440, altura: 73 },
                filhos: [],
              },
            ],
          },
        },
      ],
      componentes: [
        {
          id: "componente:abc123",
          nome: "Topo",
          modelo: {
            tag: "header",
            classes: ["topo"],
            componente: "componente-2",
            retangulo: { x: 0, y: 0, largura: 1440, altura: 73 },
            filhos: [
              {
                tag: "section",
                classes: ["secao"],
                id: "projetos",
                retangulo: { x: 0, y: 0, largura: 1092, altura: 500 },
                filhos: [
                  {
                    tag: "input",
                    classes: [],
                    id: "busca",
                    texto: "Buscar no grafo",
                    retangulo: { x: 0, y: 0, largura: 200, altura: 32 },
                    filhos: [],
                  },
                  ...itens,
                ],
              },
            ],
          },
        },
      ],
    };
    let local = 0;
    const figNo = (type, name, parentGuid, indice, extra = {}) => ({
      guid: `1:${local++}`,
      type,
      name,
      parentGuid,
      position: posicao(indice),
      width: extra.width ?? 300,
      height: extra.height ?? 40,
      text: extra.text ?? null,
      raw: {},
    });
    const nodes = [];
    const doc = figNo("DOCUMENT", "Document", null, 0);
    const canvas = figNo("CANVAS", "Página 1", doc.guid, 0);
    const simbolo = figNo("SYMBOL", "Topo", canvas.guid, 0, {
      width: 1440,
      height: 73,
    });
    const secao = figNo("FRAME", "section#projetos.secao", simbolo.guid, 0, {
      width: 1092,
      height: 500,
    });
    const input = figNo("FRAME", "input#busca", secao.guid, 0, {
      width: 200,
      height: 32,
    });
    const span = figNo("TEXT", "span", input.guid, 0, {
      text: "Buscar no grafo",
    });
    nodes.push(doc, canvas, simbolo, secao, input, span);
    itens.forEach((item, i) => {
      const artigo = figNo("FRAME", "article.item", secao.guid, i + 1);
      const h3 = figNo("TEXT", "h3", artigo.guid, 0, {
        text: `item-${i}`,
        height: 20,
      });
      nodes.push(artigo, h3);
    });
    const frame = figNo("FRAME", "/ · laptop", canvas.guid, 1, {
      width: 1440,
      height: 900,
    });
    const body = figNo("FRAME", "body", frame.guid, 0, {
      width: 1440,
      height: 900,
    });
    const instancia = figNo("INSTANCE", "Topo", body.guid, 0, {
      width: 1440,
      height: 73,
    });
    nodes.push(frame, body, instancia);

    const { nodeMap, findings } = buildFigNodeMap(nodes, { entities: [] }, gabarito);
    expect(findings).toEqual([]);
    expect(nodeMap.unmatchedFig).toEqual([]);
    expect(nodeMap.unmatchedExpected).toEqual([]);
    expect(nodeMap.map[instancia.guid]).toBe("no:topo");
    expect(nodeMap.map[span.guid]).toBe(
      nodeMap.map[input.guid],
    );
  });

  test("captura-limitacoes lê telas[].limitacoes (não pass indevido)", async () => {
    const bundle = bundleAntigo();
    const { graph, gabarito } = grafoEGabarito(bundle);
    gabarito.telas[0].limitacoes = [
      { caminho: "0", tag: "div", feature: "canvas", status: "aproximado" },
      { caminho: "1", tag: "div", feature: "pseudo", status: "capturado" },
    ];
    gabarito.telas[0].limitacoesTotal = 2;
    gabarito.telas[0].limitacoesTruncadas = 0;
    const report = await compareAll(gabarito, graph);
    const gate = report.gates.find((g) => g.comparator === "captura-limitacoes");
    expect(gate.status).toBe("limitation");
    const achado = report.findings.find(
      (f) => f.comparator === "captura-limitacoes",
    );
    expect(achado.obtained).toContain("2 limitação");
    expect(achado.obtained).toContain("canvas:aproximado=1");
  });

  test("images não conta canvas; contagem declarada não mascara calculada", () => {
    const bundle = bundleAntigo();
    bundle.telas[0].raiz.filhos = [
      {
        tag: "img",
        classes: [],
        imagem: { src: "a.png", tipo: "png", largura: 10, altura: 10, dados: "iVBORw0KGgo=" },
        estilos: {},
        retangulo: { x: 0, y: 0, largura: 10, altura: 10 },
        filhos: [],
      },
      {
        tag: "canvas",
        classes: [],
        imagem: { src: "canvas:0", tipo: "png", largura: 10, altura: 10, dados: "iVBORw0KGgo=" },
        estilos: {},
        retangulo: { x: 0, y: 20, largura: 10, altura: 10 },
        filhos: [],
      },
    ];
    const graph = bundleToGraph(bundle, { builder: "html", site: "probe" });
    expect(graph.counts.images).toBe(1);
    graph.counts.images = 99; // declarado errado de propósito
    return import("../src/compare/compare.ts").then(({ normalizeGraph }) => {
      expect(normalizeGraph(graph).counts.images).toBe(1);
      expect(normalizeGraph(graph).counts.canvas).toBe(1);
    });
  });

  test("span sintético de input com cor constante não liga em --text", async () => {
    const bundle = bundleAntigo({
      theme: {
        claro: { "--text": "#18181b", "--page": "#fafafa" },
        escuro: { "--text": "#fafafa", "--page": "#101013" },
        padrao: "escuro",
      },
      componentes: [
        {
          id: "componente-1",
          nome: "Painel",
          ocorrencias: 1,
          modelo: {
            tag: "div",
            classes: ["painel"],
            componente: "componente-1",
            estilos: { "background-color": "rgb(21, 21, 24)" },
            coresConstantes: ["background-color"],
            retangulo: { x: 0, y: 0, largura: 400, altura: 200 },
            filhos: [
              {
                tag: "input",
                classes: [],
                id: "busca",
                texto: "Buscar no grafo",
                atributos: { placeholder: "Buscar no grafo" },
                estilos: {
                  color: "rgb(250, 250, 250)",
                  "background-color": "rgba(255, 255, 255, 0.03)",
                  "font-family": "Inter, sans-serif",
                  "font-size": "14px",
                },
                coresConstantes: ["color", "background-color"],
                retangulo: { x: 16, y: 16, largura: 200, altura: 32 },
                filhos: [],
              },
            ],
          },
        },
      ],
    });
    const paints = await inspectFigPaints(gerarFig(bundle));
    expect(paints.error).toBeNull();
    expect(paints.contrastFailures).toEqual([]);
  });
});

describe("geometria svg degenerada", () => {
  test("path vertical (largura 0, altura real) não colapsa pra 0x0", async () => {
    const bundle = bundleAntigo({
      componentes: [
        {
          id: "componente-1",
          nome: "Icone",
          ocorrencias: 1,
          modelo: {
            tag: "svg",
            classes: ["lucide"],
            componente: "componente-1",
            atributos: { viewbox: "0 0 24 24", width: "15", height: "15" },
            estilos: { display: "inline" },
            retangulo: { x: 0, y: 0, largura: 15, altura: 15 },
            filhos: [
              {
                tag: "path",
                classes: [],
                atributos: { d: "M12 19V5" },
                estilos: { display: "inline", fill: "none", stroke: "rgb(0, 0, 0)", "stroke-width": "2px" },
                retangulo: { x: 7.5, y: 3.125, largura: 0, altura: 8.75 },
                filhos: [],
              },
            ],
          },
        },
      ],
    });
    const nodes = await decodeFigNodes(gerarFig(bundle));
    const path = nodes.find((n) => n.name === "path");
    expect(path).toBeTruthy();
    expect(path.height).toBeCloseTo(8.75, 3);
  });
});
