// Escopo B: segurança decodificada/quarantine, licença por
// evidência, gate proof-txt, .fig nó a nó, screenshot PNG,
// palette.jpg opt-in e evidência Figma real separada da emissão.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, deflateSync } from "node:zlib";
import { main } from "../src/cli/index.ts";
import { compareAll, diffScreenshots } from "../src/compare/compare.ts";
import { checkProof, parseProof } from "../src/compare/proof-check.ts";
import { bundleToGraph, referenceFromBundle } from "../src/core/graph.ts";
import { decodePng } from "../src/core/png.ts";
import {
  assertScannedPaths,
  checkAssetLicenses,
  classifyAsset,
  redactSecrets,
  scanArtifacts,
} from "../src/core/security.ts";
import { resolveSites, validateConfig } from "../src/detect/detect.ts";
import { collectAssets } from "../src/emit/assets.ts";
import {
  decodeFigNodes,
  decodeFigStrings,
  emitAll,
  inspectFigPaints,
  SecurityBlockedError,
} from "../src/emit/emit.ts";
import { generateFig } from "../src/emit/fig-bundle.ts";
import { buildFigNodeMap } from "../src/emit/fig-nodes.ts";

const bundleAntigo = (extra = {}) => ({
  version: 1,
  generatedAt: "2026-12-26T00:00:00.000Z",
  project: {
    folder: ".",
    name: "probe",
    framework: "html",
    packageManager: null,
    devScript: null,
  },
  captureMode: "browser",
  theme: {
    light: { "--bg": "#ffffff", "--fg": "#111111" },
    dark: { "--bg": "#000000", "--fg": "#eeeeee" },
    defaultMode: "light",
  },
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
        styles: { "background-color": "#ffffff" },
        rect: { x: 0, y: 0, width: 1366, height: 768 },
        children: [
          {
            tag: "div",
            classes: ["card"],
            text: "Ola mundo",
            styles: { color: "#111111", "font-family": "Inter, sans-serif" },
            rect: { x: 40, y: 40, width: 320, height: 200 },
            children: [],
          },
        ],
      },
    },
  ],
  warnings: [],
  ...extra,
});

const grafoEGabarito = (bundle) => ({
  graph: bundleToGraph(bundle, { builder: "html", site: "probe" }),
  reference: referenceFromBundle(bundle, {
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
  const chunk = (kind, data) => {
    const cab = Buffer.alloc(8);
    cab.writeUInt32BE(data.length, 0);
    cab.write(kind, 4, "ascii");
    const rodape = Buffer.alloc(4);
    rodape.writeUInt32BE(crc(Buffer.concat([cab.subarray(4), data])), 0);
    return Buffer.concat([cab, data, rodape]);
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
  const segredo = `ghp_${"a".repeat(36)}`;
  test(".aco UTF-16BE, PDF Tj quebrado/escaped, JPG metadado e fonte", () => {
    // .aco v2 com nome = segredo em UTF-16BE
    const name = `${segredo}\0`;
    const aco = Buffer.concat([
      Buffer.from([0, 2, 0, 1, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0]),
      (() => {
        const b = Buffer.alloc(4);
        b.writeUInt32BE(name.length);
        return b;
      })(),
      Buffer.from(name, "utf16le").swap16(),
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
      { path: "palette/adobe-swatch.aco", content: new Uint8Array(aco) },
      { path: "report.pdf", content: pdf },
      {
        path: "palette/palette.jpg",
        content: jpg,
        sourceText: `<svg>${segredo}</svg>`,
      },
      {
        path: "briefingjs.fig",
        content: new Uint8Array([1, 2, 3]),
        decodedTexts: [`name ${segredo}`],
      },
    ]);
    expect(report.ok).toBe(false);
    expect(report.scannedPaths).toEqual([
      "briefingjs.fig",
      "palette/adobe-swatch.aco",
      "palette/palette.jpg",
      "report.pdf",
    ]);
    const vias = new Set(report.findings.map((f) => f.via));
    expect(vias.has("decoded")).toBe(true);
    expect(JSON.stringify(report)).not.toContain(segredo);
    expect(() => assertScannedPaths(report, ["briefingjs.fig"])).toThrow(
      "varrido sem emitir",
    );
    expect(() =>
      assertScannedPaths(report, [
        ...report.scannedPaths,
        "briefingjs-manifest.json",
      ]),
    ).toThrow("fora da varredura: briefingjs-manifest.json");
  });

  test("PDF: stream Flate/ASCII85/ASCIIHex/RunLength e DCT não escapa", () => {
    const pdfWithStream = (filter, data) =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(
            `%PDF-1.4\n1 0 obj\n<< /Length ${data.length} /Filter ${filter} >>\nstream\n`,
          ),
          data,
          Buffer.from("\nendstream\nendobj\n%%EOF\n"),
        ]),
      );
    const content = Buffer.from(
      `BT (ghp_${"a".repeat(20)}) Tj (${"a".repeat(16)}) Tj ET`,
    );
    const flate = deflateSync(content);
    const ascii85 = (buf) => {
      let out = "";
      for (let i = 0; i < buf.length; i += 4) {
        const part = buf.subarray(i, i + 4);
        let value = 0;
        for (let j = 0; j < 4; j++) value = value * 256 + (part[j] ?? 0);
        if (part.length === 4 && value === 0) {
          out += "z";
          continue;
        }
        let encoded = "";
        for (let j = 0; j < 5; j++) {
          encoded = String.fromCharCode(33 + (value % 85)) + encoded;
          value = Math.floor(value / 85);
        }
        out += encoded.slice(0, part.length + 1);
      }
      return Buffer.from(`${out}~>`);
    };
    const runLength = Buffer.concat([
      Buffer.from([content.length - 1]),
      content,
      Buffer.from([128]),
    ]);
    const comentario = Buffer.from(segredo, "utf16le");
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xfe, 0, comentario.length + 2]),
      comentario,
      Buffer.from([0xff, 0xd9]),
    ]);
    const cases = [
      pdfWithStream("/FlateDecode", flate),
      pdfWithStream(
        "/FlateDecode",
        deflateSync(Buffer.from(`<x:xmpmeta>${segredo}</x:xmpmeta>`)),
      ),
      pdfWithStream("[/ASCII85Decode /FlateDecode]", ascii85(flate)),
      pdfWithStream(
        "[/ASCIIHexDecode /FlateDecode]",
        Buffer.from(`${flate.toString("hex")}>`),
      ),
      pdfWithStream("/RunLengthDecode", runLength),
      pdfWithStream("/DCTDecode", jpeg),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWithStream(
          "/FlateDecode",
          deflateSync(Buffer.from("BT (paleta) Tj ET")),
        ),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: LZW e predictor do DecodeParms não escapam", () => {
    const pdfWithStream = (dictExtra, data) =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(
            `%PDF-1.4\n1 0 obj\n<< /Length ${data.length} ${dictExtra} >>\nstream\n`,
          ),
          data,
          Buffer.from("\nendstream\nendobj\n%%EOF\n"),
        ]),
      );
    // Encoder LZW do PDF (MSB-first, clear=256, EOD=257); a
    // largura do código acompanha a tabela do decodificador.
    const lzwEncode = (data, earlyChange = 1) => {
      const dict = new Map();
      for (let i = 0; i < 256; i++) dict.set(String.fromCharCode(i), i);
      let next = 258;
      const codes = [256];
      let word = "";
      for (const byte of data) {
        const char = String.fromCharCode(byte);
        if (dict.has(word + char)) {
          word += char;
          continue;
        }
        codes.push(dict.get(word));
        if (next < 4096) dict.set(word + char, next++);
        word = char;
      }
      if (word) codes.push(dict.get(word));
      codes.push(257);
      const out = [];
      let acc = 0;
      let accBits = 0;
      let tableSize = 258;
      let length = 9;
      let first = true;
      for (const code of codes) {
        acc = (acc << length) | code;
        accBits += length;
        while (accBits >= 8) {
          accBits -= 8;
          out.push((acc >> accBits) & 0xff);
        }
        acc &= (1 << accBits) - 1;
        if (code === 256) {
          tableSize = 258;
          length = 9;
          first = true;
          continue;
        }
        if (first) {
          first = false;
          continue;
        }
        tableSize++;
        if (tableSize >= (1 << length) - earlyChange && length < 12) length++;
      }
      if (accBits > 0) out.push((acc << (8 - accBits)) & 0xff);
      return Buffer.from(out);
    };
    const columns = 16;
    const pngRows = (content, algorithm) => {
      const parts = [];
      let previous = Buffer.alloc(columns);
      for (let i = 0; i < content.length; i += columns) {
        const row = content.subarray(i, i + columns);
        const filtered = Buffer.alloc(row.length);
        for (let j = 0; j < row.length; j++) {
          const left = j > 0 ? row[j - 1] : 0;
          const up = previous[j] ?? 0;
          const add =
            algorithm === 1
              ? left
              : algorithm === 2
                ? up
                : Math.floor((left + up) / 2);
          filtered[j] = (row[j] - add) & 0xff;
        }
        parts.push(Buffer.from([algorithm]), filtered);
        previous = Buffer.from(row);
      }
      return Buffer.concat(parts);
    };
    const tiffRows = (content) => {
      const out = Buffer.from(content);
      for (let i = 0; i < out.length; i++)
        if (i % columns !== 0) out[i] = (content[i] - content[i - 1]) & 0xff;
      return out;
    };
    // Repetido pra tabela LZW passar de 512 e alargar o código.
    const content = Buffer.from(`BT (${segredo}) Tj ET `.repeat(40));
    const cases = [
      pdfWithStream("/Filter /LZWDecode", lzwEncode(content)),
      pdfWithStream(
        "/Filter /LZWDecode /DecodeParms << /EarlyChange 0 >>",
        lzwEncode(content, 0),
      ),
      pdfWithStream(
        `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Columns ${columns} >>`,
        deflateSync(pngRows(content, 1)),
      ),
      pdfWithStream(
        `/Filter /LZWDecode /DecodeParms << /Predictor 12 /Columns ${columns} >>`,
        lzwEncode(pngRows(content, 2)),
      ),
      pdfWithStream(
        `/Filter /FlateDecode /DecodeParms << /Predictor 2 /Columns ${columns} >>`,
        deflateSync(tiffRows(content)),
      ),
      // DecodeParms em array alinhado à cadeia de filtros.
      pdfWithStream(
        `/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null << /Predictor 13 /Columns ${columns} >>]`,
        Buffer.from(`${deflateSync(pngRows(content, 3)).toString("hex")}>`),
      ),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWithStream(
          "/Filter /LZWDecode",
          lzwEncode(Buffer.from("BT (paleta) Tj ET")),
        ),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: /Filter, /DecodeParms e /Length indiretos não escapam", () => {
    const content = Buffer.from(`BT (${segredo}) Tj ET`);
    const flate = deflateSync(content);
    const pdfWithObjects = (dict, data, objects = "") =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(`%PDF-1.4\n1 0 obj\n<< ${dict} >>\nstream\n`),
          data,
          Buffer.from(`\nendstream\nendobj\n${objects}%%EOF\n`),
        ]),
      );
    // Predictor 15/Sub numa linha só, pra DecodeParms importar.
    const row = Buffer.alloc(content.length + 1);
    row[0] = 1;
    for (let i = 0; i < content.length; i++)
      row[i + 1] = (content[i] - (i > 0 ? content[i - 1] : 0)) & 0xff;
    const predicted = deflateSync(row);
    const parms = `<< /Predictor 15 /Columns ${content.length} >>`;
    // JPG com "endstream" falso no COM antes do segredo em
    // UTF-16BE no APP0: sem /Length exato a varredura truncava
    // no marcador falso e o decodificado nunca via o segredo.
    const segment = (marker, data) => {
      const cab = Buffer.alloc(4);
      cab[0] = 0xff;
      cab[1] = marker;
      cab.writeUInt16BE(data.length + 2, 2);
      return Buffer.concat([cab, data]);
    };
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      segment(0xfe, Buffer.from("endstream")),
      segment(0xe0, Buffer.from(segredo, "utf16le").swap16()),
      Buffer.from([0xff, 0xd9]),
    ]);
    const cases = [
      pdfWithObjects(
        `/Length ${flate.length} /Filter 5 0 R`,
        flate,
        "5 0 obj\n/FlateDecode\nendobj\n",
      ),
      pdfWithObjects(
        `/Length ${flate.length} /Filter 5 0 R`,
        flate,
        "5 0 obj\n[/FlateDecode]\nendobj\n",
      ),
      pdfWithObjects(
        `/Length ${flate.length} /Filter [5 0 R]`,
        flate,
        "5 0 obj\n/FlateDecode\nendobj\n",
      ),
      pdfWithObjects(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms 6 0 R`,
        predicted,
        `6 0 obj\n${parms}\nendobj\n`,
      ),
      pdfWithObjects(
        `/Length ${predicted.length} /Filter [/FlateDecode] /DecodeParms [6 0 R]`,
        predicted,
        `6 0 obj\n${parms}\nendobj\n`,
      ),
      pdfWithObjects(
        `/Length ${predicted.length} /Filter /FlateDecode /DP ${parms}`,
        predicted,
      ),
      pdfWithObjects(
        "/Length 7 0 R /Filter /DCTDecode",
        jpeg,
        `7 0 obj\n${jpeg.length}\nendobj\n`,
      ),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWithObjects(
          "/Length 7 0 R /Filter 5 0 R",
          deflateSync(Buffer.from("BT (paleta) Tj ET")),
          "5 0 obj\n/FlateDecode\nendobj\n7 0 obj\n9999\nendobj\n",
        ),
      },
    ]);
    // /Length indireto além do arquivo cai no marcador
    // endstream e o conteúdo limpo não vira falso positivo.
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: /Filter, /DecodeParms e /Length dentro de /ObjStm não escapam", () => {
    const content = Buffer.from(`BT (${segredo}) Tj ET`);
    const flate = deflateSync(content);
    // Object stream: pares "número offset" no cabeçalho (/First
    // marca onde os corpos começam), corpos sem obj/endobj.
    const objStm = (entries) => {
      let header = "";
      let bodies = "";
      for (const [num, body] of entries) {
        header += `${num} ${bodies.length} `;
        bodies += body;
      }
      const compressed = deflateSync(Buffer.from(header + bodies));
      return Buffer.concat([
        Buffer.from(
          `9 0 obj\n<< /Type /ObjStm /N ${entries.length} /First ${header.length} /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
        ),
        compressed,
        Buffer.from("\nendstream\nendobj\n"),
      ]);
    };
    const pdfWith = (dict, data, extra = Buffer.alloc(0)) =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(`%PDF-1.5\n1 0 obj\n<< ${dict} >>\nstream\n`),
          data,
          Buffer.from("\nendstream\nendobj\n"),
          extra,
          Buffer.from("%%EOF\n"),
        ]),
      );
    const row = Buffer.alloc(content.length + 1);
    row[0] = 1;
    for (let i = 0; i < content.length; i++)
      row[i + 1] = (content[i] - (i > 0 ? content[i - 1] : 0)) & 0xff;
    const predicted = deflateSync(row);
    const segment = (marker, data) => {
      const cab = Buffer.alloc(4);
      cab[0] = 0xff;
      cab[1] = marker;
      cab.writeUInt16BE(data.length + 2, 2);
      return Buffer.concat([cab, data]);
    };
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      segment(0xfe, Buffer.from("endstream")),
      segment(0xe0, Buffer.from(segredo, "utf16le").swap16()),
      Buffer.from([0xff, 0xd9]),
    ]);
    const cases = [
      // /Filter só existe comprimido no object stream.
      pdfWith(
        `/Length ${flate.length} /Filter 5 0 R`,
        flate,
        objStm([[5, "/FlateDecode"]]),
      ),
      // /DecodeParms com predictor só existe comprimido.
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms 6 0 R`,
        predicted,
        objStm([[6, `<< /Predictor 15 /Columns ${content.length} >>`]]),
      ),
      // /Length comprimido recorta o JPG com "endstream" falso.
      pdfWith(
        "/Length 7 0 R /Filter /DCTDecode",
        jpeg,
        objStm([[7, String(jpeg.length)]]),
      ),
      // Mesmo número solto (isca) e comprimido (real): as duas
      // leituras são varridas, a isca não esconde o segredo.
      pdfWith(
        `/Length ${flate.length} /Filter 5 0 R`,
        flate,
        Buffer.concat([
          Buffer.from("5 0 obj\n/ASCIIHexDecode\nendobj\n"),
          objStm([[5, "/FlateDecode"]]),
        ]),
      ),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const cleanData = deflateSync(Buffer.from("BT (paleta) Tj ET"));
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWith(
          `/Length ${cleanData.length} /Filter 5 0 R`,
          cleanData,
          objStm([[5, "/FlateDecode"]]),
        ),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: nome com escape #xx, comentário entre tokens e hex ímpar não escapam", () => {
    const content = Buffer.from(`BT (${segredo}) Tj ET`);
    const flate = deflateSync(content);
    const pdfWith = (dict, data = flate, extra = Buffer.alloc(0)) =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(`%PDF-1.5\n1 0 obj\n<< ${dict} >>\nstream\n`),
          data,
          Buffer.from("\nendstream\nendobj\n"),
          extra,
          Buffer.from("%%EOF\n"),
        ]),
      );
    const row = Buffer.alloc(content.length + 1);
    row[0] = 1;
    for (let i = 0; i < content.length; i++)
      row[i + 1] = (content[i] - (i > 0 ? content[i - 1] : 0)) & 0xff;
    const predicted = deflateSync(row);
    const segment = (marker, data) => {
      const cab = Buffer.alloc(4);
      cab[0] = 0xff;
      cab[1] = marker;
      cab.writeUInt16BE(data.length + 2, 2);
      return Buffer.concat([cab, data]);
    };
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      segment(0xfe, Buffer.from("endstream")),
      segment(0xe0, Buffer.from(segredo, "utf16le").swap16()),
      Buffer.from([0xff, 0xd9]),
    ]);
    // Object stream com /Type escapado e corpo escapado dentro.
    const header = "5 0 ";
    const objStmBody = "/Flate#44ecode";
    const objStmData = deflateSync(Buffer.from(header + objStmBody));
    const objStm = Buffer.concat([
      Buffer.from(
        `9 0 obj\n<< /Type /Obj#53tm /N 1 /First ${header.length} /Length ${objStmData.length} /Filter /FlateDecode >>\nstream\n`,
      ),
      objStmData,
      Buffer.from("\nendstream\nendobj\n"),
    ]);
    const cases = [
      // Escape hexadecimal no valor e na chave do filtro.
      pdfWith(`/Length ${flate.length} /Filter /Flate#44ecode`),
      pdfWith(`/Length ${flate.length} /F#69lter /FlateDecode`),
      // Comentário vale como espaço entre tokens.
      pdfWith(`/Length ${flate.length} /Filter % produtor\n/FlateDecode`),
      pdfWith(`/Length ${flate.length} /Filter%produtor\n/FlateDecode`),
      // /DecodeParms escapado com predictor de verdade.
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /Decode#50arms << /Predictor 15 /Columns ${content.length} >>`,
        predicted,
      ),
      // /Length escapado recorta o JPG com "endstream" falso.
      pdfWith(`/L#65ngth ${jpeg.length} /Filter /DCTDecode`, jpeg),
      // /Filter indireto resolvido dentro de ObjStm escapado.
      pdfWith(`/Length ${flate.length} /Filter 5 0 R`, flate, objStm),
      // Hex string ímpar no Tj completa com 0 à direita.
      new Uint8Array(
        Buffer.from(
          `%PDF-1.4\nBT <${Buffer.from(segredo).toString("hex")}0> Tj ET\n%%EOF`,
        ),
      ),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const cleanData = deflateSync(Buffer.from("BT (paleta) Tj ET"));
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWith(
          `/Length ${cleanData.length} /F#69lter % produtor\n/Flate#44ecode`,
          cleanData,
        ),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: isca aninhada, número indireto no DecodeParms e Crypt Identity não escapam", () => {
    const content = Buffer.from(`BT (${segredo}) Tj ET`);
    const flate = deflateSync(content);
    const pdfWith = (dict, data = flate, extra = "") =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(`%PDF-1.5\n1 0 obj\n<< ${dict} >>\nstream\n`),
          data,
          Buffer.from(`\nendstream\nendobj\n${extra}%%EOF\n`),
        ]),
      );
    const row = Buffer.alloc(content.length + 1);
    row[0] = 1;
    for (let i = 0; i < content.length; i++)
      row[i + 1] = (content[i] - (i > 0 ? content[i - 1] : 0)) & 0xff;
    const predicted = deflateSync(row);
    const cases = [
      // Isca em dicionário aninhado e em string: a chave que
      // vale é a do nível de cima.
      pdfWith(
        `/Length ${flate.length} /Metadata << /Filter /CCITTFaxDecode /Length 1 >> /Filter /FlateDecode`,
      ),
      pdfWith(
        `/Length ${flate.length} /Title (/Filter /CCITTFaxDecode) /Filter /FlateDecode`,
      ),
      // /Predictor e /Columns indiretos dentro do DecodeParms.
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms << /Predictor 7 0 R /Columns ${content.length} >>`,
        predicted,
        "7 0 obj\n15\nendobj\n",
      ),
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms << /Predictor 15 /Columns 7 0 R >>`,
        predicted,
        `7 0 obj\n${content.length}\nendobj\n`,
      ),
      // Crypt Identity é elo da cadeia, não cifra; nome
      // indireto também resolve.
      pdfWith(
        `/Length ${flate.length} /Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /Identity >> null]`,
      ),
      pdfWith(
        `/Length ${flate.length} /Filter [/FlateDecode /Crypt] /DecodeParms [null << /Name 7 0 R >>]`,
        flate,
        "7 0 obj\n/Identity\nendobj\n",
      ),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const cleanData = deflateSync(Buffer.from("BT (paleta) Tj ET"));
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWith(
          `/Length ${cleanData.length} /Metadata << /Filter /CCITTFaxDecode >> /Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /Identity >> null]`,
          cleanData,
        ),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: chave duplicada, isca (obj) e imagem inline BI/ID/EI não escapam", () => {
    const content = Buffer.from(`BT (${segredo}) Tj ET`);
    const flate = deflateSync(content);
    const pdfWith = (dict, data = flate, extra = "") =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from(`%PDF-1.5\n1 0 obj\n<< ${dict} >>\nstream\n`),
          data,
          Buffer.from(`\nendstream\nendobj\n${extra}%%EOF\n`),
        ]),
      );
    const row = Buffer.alloc(content.length + 1);
    row[0] = 1;
    for (let i = 0; i < content.length; i++)
      row[i + 1] = (content[i] - (i > 0 ? content[i - 1] : 0)) & 0xff;
    const predicted = deflateSync(row);
    const inline = Buffer.concat([
      Buffer.from(
        "BT (paleta) Tj ET\nBI /W 1 /H 1 /CS /RGB /BPC 8 /F /Fl ID\n",
      ),
      flate,
      Buffer.from("\nEI\n"),
    ]);
    const inlineFlate = deflateSync(inline);
    const inlineDL = Buffer.concat([
      Buffer.from(`BI /W 1 /H 1 /F /Fl /DL ${flate.length} ID\n`),
      flate,
      Buffer.from("\nEI"),
    ]);
    const inlineChain = Buffer.concat([
      Buffer.from("BI /W 1 /H 1 /F [/AHx /Fl] ID\n"),
      Buffer.from(`${flate.toString("hex")}>`),
      Buffer.from("\nEI"),
    ]);
    const cases = [
      // Chave duplicada vale a última, como o leitor lê.
      pdfWith(
        `/Length ${flate.length} /Filter /CCITTFaxDecode /Filter /FlateDecode`,
      ),
      pdfWith(`/Length 1 /Length ${flate.length} /Filter /FlateDecode`),
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms << /Predictor 1 >> /DecodeParms << /Predictor 15 /Columns ${content.length} >>`,
        predicted,
      ),
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms << /Predictor 1 /Predictor 15 /Columns ${content.length} >>`,
        predicted,
      ),
      // Dicionário aninhado dentro do DecodeParms não trunca
      // o valor nem vira isca de /Predictor.
      pdfWith(
        `/Length ${predicted.length} /Filter /FlateDecode /DecodeParms << /X << /Predictor 1 >> /Predictor 15 /Columns ${content.length} >>`,
        predicted,
      ),
      // String com "obj" depois do /Filter não trunca o
      // dicionário do stream.
      pdfWith(`/Filter /FlateDecode /Length ${flate.length} /Title (obj)`),
      pdfWith(`/Filter /FlateDecode /Length ${flate.length} /Title (9 9 obj)`),
      // Imagem inline: abreviações /F /Fl /DL /AHx, em content
      // stream cru e dentro de content stream comprimido.
      pdfWith(`/Length ${inline.length}`, inline),
      pdfWith(
        `/Length ${inlineFlate.length} /Filter /FlateDecode`,
        inlineFlate,
      ),
      pdfWith(`/Length ${inlineDL.length}`, inlineDL),
      pdfWith(`/Length ${inlineChain.length}`, inlineChain),
    ];
    for (const pdf of cases) {
      const report = scanArtifacts([{ path: "report.pdf", content: pdf }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const cleanInline = Buffer.concat([
      Buffer.from("BI /W 1 /H 1 /F /Fl ID\n"),
      deflateSync(Buffer.from("paleta limpa")),
      Buffer.from("\nEI"),
    ]);
    const limpo = scanArtifacts([
      {
        path: "report.pdf",
        content: pdfWith(`/Length ${cleanInline.length}`, cleanInline),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PDF: TJ sem kerning, comentário e kerning com sinal não escapam", () => {
    const [parte1, parte2] = [segredo.slice(0, 20), segredo.slice(20)];
    const hex = (texto) =>
      [...texto]
        .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join("");
    const pdfCom = (conteudo) => {
      const flate = deflateSync(Buffer.from(conteudo));
      return new Uint8Array(
        Buffer.concat([
          Buffer.from(
            `%PDF-1.5\n1 0 obj\n<< /Length ${flate.length} /Filter /FlateDecode >>\nstream\n`,
          ),
          flate,
          Buffer.from("\nendstream\nendobj\n%%EOF\n"),
        ]),
      );
    };
    // Array do TJ não exige kerning entre strings, comentário
    // vale como espaço e kerning aceita sinal: nas três formas
    // o segredo quebrado passava limpo.
    for (const conteudo of [
      `BT [(${parte1}) (${parte2})] TJ ET`,
      `BT [<${hex(parte1)}> <${hex(parte2)}>] TJ ET`,
      `BT [(${parte1}) <${hex(parte2)}>] TJ ET`,
      `BT [(${parte1}) +120 (${parte2})] TJ ET`,
      `BT (${parte1}) %x\n Tj (${parte2}) Tj ET`,
      `BT [(${parte1}) %x\n (${parte2})] TJ ET`,
    ]) {
      const report = scanArtifacts([
        { path: "report.pdf", content: pdfCom(conteudo) },
      ]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    const limpo = scanArtifacts([
      { path: "report.pdf", content: pdfCom("BT [(Ola) (mundo)] TJ ET") },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toEqual([]);
  });

  test("PNG: segredo em zTXt/iTXt comprimido e tEXt não escapa", () => {
    const chunk = (kind, data) => {
      const cab = Buffer.alloc(8);
      cab.writeUInt32BE(data.length, 0);
      cab.write(kind, 4, "ascii");
      return Buffer.concat([cab, data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const pngWith = (textChunk) =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          chunk("IHDR", ihdr),
          textChunk,
          chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))),
          chunk("IEND", Buffer.alloc(0)),
        ]),
      );
    const casos = [
      chunk(
        "zTXt",
        Buffer.concat([
          Buffer.from("Comment\0", "latin1"),
          Buffer.from([0]),
          deflateSync(Buffer.from(`token ${segredo}`, "latin1")),
        ]),
      ),
      chunk(
        "iTXt",
        Buffer.concat([
          Buffer.from("Comment\0", "latin1"),
          Buffer.from([1, 0]),
          Buffer.from("en\0Translated\0", "latin1"),
          deflateSync(Buffer.from(`token ${segredo}`, "utf8")),
        ]),
      ),
      chunk(
        "iTXt",
        Buffer.concat([
          Buffer.from("Comment\0", "latin1"),
          Buffer.from([0, 0]),
          Buffer.from("en\0Translated\0", "latin1"),
          Buffer.from(`token ${segredo}`, "utf8"),
        ]),
      ),
      chunk("tEXt", Buffer.from(`Comment\0token ${segredo}`, "latin1")),
    ];
    for (const [indice, textChunk] of casos.entries()) {
      const report = scanArtifacts([
        { path: "screenshots/tela.png", content: pngWith(textChunk) },
      ]);
      expect(report.ok).toBe(false);
      // Comprimido (zTXt/iTXt flag 1) só aparece decodificado;
      // texto puro também é enxergado nos bytes crus.
      if (indice < 2)
        expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    // PNG limpo continua limpo: decodificar não inventa achado.
    const limpo = scanArtifacts([
      {
        path: "screenshots/tela.png",
        content: pngWith(
          chunk("tEXt", Buffer.from("Comment\0tela inicial", "latin1")),
        ),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toHaveLength(0);
  });

  test("GIF/WebP: segredo em comentário partido e EXIF UTF-16 não escapa", () => {
    const subBlocks = (data) => {
      const parts = [];
      for (let i = 0; i < data.length; i += 8) {
        const part = data.subarray(i, i + 8);
        parts.push(Buffer.from([part.length]), part);
      }
      parts.push(Buffer.from([0]));
      return Buffer.concat(parts);
    };
    // GIF89a 1x1 sem tabela global + extensão de comentário com o
    // segredo partido em sub-blocos de 8 bytes: contíguo ele não
    // existe nos bytes crus, só remontado.
    const gifWith = (comment) =>
      new Uint8Array(
        Buffer.concat([
          Buffer.from("GIF89a", "latin1"),
          Buffer.from([1, 0, 1, 0, 0, 0, 0]),
          Buffer.from([0x21, 0xfe]),
          subBlocks(Buffer.from(comment, "latin1")),
          Buffer.from([0x3b]),
        ]),
      );
    const gifReport = scanArtifacts([
      { path: "imagens/banner.gif", content: gifWith(`token ${segredo}`) },
    ]);
    expect(gifReport.ok).toBe(false);
    expect(gifReport.findings.some((f) => f.via === "decoded")).toBe(true);
    expect(JSON.stringify(gifReport)).not.toContain(segredo);

    const riffChunk = (kind, data) => {
      const cab = Buffer.alloc(8);
      cab.write(kind, 0, "latin1");
      cab.writeUInt32LE(data.length, 4);
      return Buffer.concat([
        cab,
        data,
        ...(data.length % 2 ? [Buffer.alloc(1)] : []),
      ]);
    };
    const webpWith = (chunk) => {
      const body = Buffer.concat([Buffer.from("WEBP", "latin1"), chunk]);
      const cab = Buffer.alloc(8);
      cab.write("RIFF", 0, "latin1");
      cab.writeUInt32LE(body.length, 4);
      return new Uint8Array(Buffer.concat([cab, body]));
    };
    const casos = [
      // EXIF em UTF-16LE: o segredo não existe em ASCII nos crus.
      riffChunk("EXIF", Buffer.from(`token ${segredo}`, "utf16le")),
      riffChunk(
        "XMP ",
        Buffer.from(`<x:xmpmeta>token ${segredo}</x:xmpmeta>`, "utf8"),
      ),
    ];
    for (const [indice, chunk] of casos.entries()) {
      const report = scanArtifacts([
        { path: "imagens/foto.webp", content: webpWith(chunk) },
      ]);
      expect(report.ok).toBe(false);
      if (indice === 0)
        expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    // GIF/WebP limpos continuam limpos.
    const limpo = scanArtifacts([
      { path: "imagens/banner.gif", content: gifWith("banner inicial") },
      {
        path: "imagens/foto.webp",
        content: webpWith(riffChunk("XMP ", Buffer.from("<x:xmpmeta/>"))),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toHaveLength(0);
  });

  test(".fig: segredo em GIF/WebP embutidos não escapa da varredura", async () => {
    const subBlocks = (data) => {
      const parts = [];
      for (let i = 0; i < data.length; i += 8) {
        const part = data.subarray(i, i + 8);
        parts.push(Buffer.from([part.length]), part);
      }
      parts.push(Buffer.from([0]));
      return Buffer.concat(parts);
    };
    const gif = Buffer.concat([
      Buffer.from("GIF89a", "latin1"),
      Buffer.from([1, 0, 1, 0, 0, 0, 0]),
      Buffer.from([0x21, 0xfe]),
      subBlocks(Buffer.from(`token ${segredo}`, "latin1")),
      Buffer.from([0x3b]),
    ]);
    const exif = Buffer.from(`token ${segredo}`, "utf16le");
    const exifChunk = Buffer.alloc(8);
    exifChunk.write("EXIF", 0, "latin1");
    exifChunk.writeUInt32LE(exif.length, 4);
    const webpBody = Buffer.concat([
      Buffer.from("WEBP", "latin1"),
      exifChunk,
      exif,
    ]);
    const riff = Buffer.alloc(8);
    riff.write("RIFF", 0, "latin1");
    riff.writeUInt32LE(webpBody.length, 4);
    const webp = Buffer.concat([riff, webpBody]);
    for (const [src, bytes] of [
      ["/banner.gif", gif],
      ["/foto.webp", webp],
    ]) {
      const bundle = bundleAntigo();
      bundle.screens[0].root.children = [
        {
          tag: "img",
          classes: [],
          styles: {},
          rect: { x: 0, y: 0, width: 100, height: 100 },
          children: [],
          image: {
            src,
            data: bytes.toString("base64"),
            width: 1,
            height: 1,
          },
        },
      ];
      const fig = generateFig(bundle);
      const report = scanArtifacts([
        {
          path: "briefingjs.fig",
          content: fig,
          decodedTexts: await decodeFigStrings(fig),
        },
      ]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
  });

  test(".fig: segredo em PNG embutido (zTXt) não escapa da varredura", async () => {
    const chunk = (kind, data) => {
      const cab = Buffer.alloc(8);
      cab.writeUInt32BE(data.length, 0);
      cab.write(kind, 4, "ascii");
      return Buffer.concat([cab, data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk(
        "zTXt",
        Buffer.concat([
          Buffer.from("Comment\0\0", "latin1"),
          deflateSync(Buffer.from(`token ${segredo}`, "latin1")),
        ]),
      ),
      chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))),
      chunk("IEND", Buffer.alloc(0)),
    ]);
    const bundle = bundleAntigo();
    bundle.screens[0].root.children = [
      {
        tag: "img",
        classes: [],
        styles: {},
        rect: { x: 0, y: 0, width: 100, height: 100 },
        children: [],
        image: {
          src: "/foto.png",
          data: png.toString("base64"),
          width: 1,
          height: 1,
        },
      },
    ];
    const fig = generateFig(bundle);
    const report = scanArtifacts([
      {
        path: "briefingjs.fig",
        content: fig,
        decodedTexts: await decodeFigStrings(fig),
      },
    ]);
    expect(report.ok).toBe(false);
    expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
    expect(JSON.stringify(report)).not.toContain(segredo);
  });

  test("AVIF/ICO: segredo em item Exif UTF-16 e PNG do favicon não escapa", async () => {
    const box = (type, data) => {
      const cab = Buffer.alloc(8);
      cab.writeUInt32BE(8 + data.length, 0);
      cab.write(type, 4, "latin1");
      return Buffer.concat([cab, data]);
    };
    // AVIF de verdade: Exif/XMP são itens do meta — tipo no
    // infe, bytes onde o iloc aponta (mdat). EXIF em UTF-16LE
    // não existe em ASCII nos crus.
    const avifWith = (exifText, xmpText) => {
      const exif = Buffer.concat([
        Buffer.alloc(4),
        Buffer.from(exifText, "utf16le"),
      ]);
      const xmp = Buffer.from(xmpText, "utf8");
      const infe = (itemId, itemType, nome) =>
        box(
          "infe",
          Buffer.concat([
            Buffer.from([2, 0, 0, 0]), // version 2 + flags
            (() => {
              const b = Buffer.alloc(4);
              b.writeUInt16BE(itemId, 0);
              b.writeUInt16BE(0, 2); // protection index
              return b;
            })(),
            Buffer.from(itemType, "latin1"),
            Buffer.from(`${nome}\0`, "latin1"),
          ]),
        );
      const iinf = box(
        "iinf",
        Buffer.concat([
          Buffer.from([0, 0, 0, 0, 0, 2]), // version 0 + entry_count 2
          infe(1, "Exif", "exif"),
          infe(2, "mime", "xmp"),
        ]),
      );
      // iloc v1: offset/length/base de 4 bytes, sem index.
      const ilocEntry = (itemId, offset, length) => {
        const b = Buffer.alloc(2 + 2 + 2 + 4 + 2 + 4 + 4);
        let p = 0;
        b.writeUInt16BE(itemId, p);
        p += 2;
        b.writeUInt16BE(0, p); // construction_method: arquivo
        p += 2;
        b.writeUInt16BE(0, p); // data_reference_index
        p += 2;
        b.writeUInt32BE(0, p); // base_offset
        p += 4;
        b.writeUInt16BE(1, p); // extent_count
        p += 2;
        b.writeUInt32BE(offset, p);
        p += 4;
        b.writeUInt32BE(length, p);
        return b;
      };
      const ftyp = box("ftyp", Buffer.from("avif\0\0\0\0avifmif1", "latin1"));
      const ilocPlaceholder = box(
        "iloc",
        Buffer.concat([
          Buffer.from([1, 0, 0, 0, 0x44, 0x40, 0, 2]),
          ilocEntry(1, 0, exif.length),
          ilocEntry(2, 0, xmp.length),
        ]),
      );
      const meta = box(
        "meta",
        Buffer.concat([Buffer.alloc(4), iinf, ilocPlaceholder]),
      );
      const mdatStart = ftyp.length + meta.length + 8;
      const iloc = box(
        "iloc",
        Buffer.concat([
          Buffer.from([1, 0, 0, 0, 0x44, 0x40, 0, 2]),
          ilocEntry(1, mdatStart, exif.length),
          ilocEntry(2, mdatStart + exif.length, xmp.length),
        ]),
      );
      const metaFinal = box(
        "meta",
        Buffer.concat([Buffer.alloc(4), iinf, iloc]),
      );
      return Buffer.concat([
        ftyp,
        metaFinal,
        box("mdat", Buffer.concat([exif, xmp])),
      ]);
    };
    const chunk = (kind, data) => {
      const cab = Buffer.alloc(8);
      cab.writeUInt32BE(data.length, 0);
      cab.write(kind, 4, "ascii");
      return Buffer.concat([cab, data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const pngWith = (comment) =>
      Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", ihdr),
        chunk(
          "zTXt",
          Buffer.concat([
            Buffer.from("Comment\0\0", "latin1"),
            deflateSync(Buffer.from(comment, "latin1")),
          ]),
        ),
        chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))),
        chunk("IEND", Buffer.alloc(0)),
      ]);
    const icoWith = (png) => {
      const head = Buffer.alloc(6);
      head.writeUInt16LE(1, 2); // tipo ícone
      head.writeUInt16LE(1, 4); // uma imagem
      const entry = Buffer.alloc(16);
      entry[0] = 1;
      entry[1] = 1;
      entry.writeUInt16LE(1, 4);
      entry.writeUInt16LE(32, 6);
      entry.writeUInt32LE(png.length, 8);
      entry.writeUInt32LE(22, 12);
      return Buffer.concat([head, entry, png]);
    };
    const casos = [
      ["imagens/foto.avif", avifWith(`token ${segredo}`, "<x:xmpmeta/>")],
      [
        "imagens/foto.avif",
        avifWith("foto limpa", `<x:xmpmeta>token ${segredo}</x:xmpmeta>`),
      ],
      ["favicon.ico", icoWith(pngWith(`token ${segredo}`))],
    ];
    for (const [indice, [path, bytes]] of casos.entries()) {
      const report = scanArtifacts([{ path, content: new Uint8Array(bytes) }]);
      expect(report.ok).toBe(false);
      // XMP em texto puro também é enxergado nos bytes crus (a
      // deduplicação fica com a via raw); UTF-16 e zTXt só
      // aparecem decodificados.
      if (indice !== 1)
        expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    // Limpos continuam limpos.
    const limpo = scanArtifacts([
      {
        path: "imagens/foto.avif",
        content: new Uint8Array(avifWith("foto inicial", "<x:xmpmeta/>")),
      },
      {
        path: "favicon.ico",
        content: new Uint8Array(icoWith(pngWith("icone inicial"))),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toHaveLength(0);
    // Embutidos no .fig (images/<sha1>, sem extensão) idem.
    for (const [src, bytes] of [
      ["/foto.avif", avifWith(`token ${segredo}`, "<x:xmpmeta/>")],
      ["/favicon.ico", icoWith(pngWith(`token ${segredo}`))],
    ]) {
      const bundle = bundleAntigo();
      bundle.screens[0].root.children = [
        {
          tag: "img",
          classes: [],
          styles: {},
          rect: { x: 0, y: 0, width: 100, height: 100 },
          children: [],
          image: {
            src,
            data: bytes.toString("base64"),
            width: 1,
            height: 1,
          },
        },
      ];
      const fig = generateFig(bundle);
      const report = scanArtifacts([
        {
          path: "briefingjs.fig",
          content: fig,
          decodedTexts: await decodeFigStrings(fig),
        },
      ]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
  });

  test("fonte: segredo na tabela name UTF-16BE e WOFF/WOFF2 comprimidos não escapa", async () => {
    // name de verdade: registro Windows (plataforma 3) em
    // UTF-16BE — o token não existe em ASCII nos bytes crus.
    const nameTable = (texto) => {
      const utf16 = Buffer.from(texto, "utf16le").swap16();
      const head = Buffer.alloc(6);
      head.writeUInt16BE(1, 2); // um registro
      head.writeUInt16BE(18, 4); // storage depois do registro
      const record = Buffer.alloc(12);
      record.writeUInt16BE(3, 0); // plataforma Windows
      record.writeUInt16BE(1, 2); // encoding Unicode BMP
      record.writeUInt16BE(0x409, 4);
      record.writeUInt16BE(0, 6); // nameID copyright
      record.writeUInt16BE(utf16.length, 8);
      return Buffer.concat([head, record, utf16]);
    };
    const ttfWith = (texto) => {
      const name = nameTable(texto);
      const head = Buffer.alloc(12);
      head.writeUInt32BE(0x00010000, 0);
      head.writeUInt16BE(1, 4); // uma tabela
      const entry = Buffer.alloc(16);
      entry.write("name", 0, "latin1");
      entry.writeUInt32BE(28, 8);
      entry.writeUInt32BE(name.length, 12);
      return Buffer.concat([head, entry, name]);
    };
    const woffWith = (texto) => {
      const name = nameTable(texto);
      const compressed = deflateSync(name);
      const head = Buffer.alloc(44);
      head.write("wOFF", 0, "latin1");
      head.writeUInt32BE(0x00010000, 4);
      head.writeUInt32BE(44 + 20 + compressed.length, 8);
      head.writeUInt16BE(1, 12);
      const entry = Buffer.alloc(20);
      entry.write("name", 0, "latin1");
      entry.writeUInt32BE(64, 4);
      entry.writeUInt32BE(compressed.length, 8);
      entry.writeUInt32BE(name.length, 12);
      return Buffer.concat([head, entry, compressed]);
    };
    const woff2With = (texto) => {
      const name = nameTable(texto);
      const stream = brotliCompressSync(name);
      const base128 = (value) => {
        const bytes = [value & 0x7f];
        for (let rest = value >> 7; rest > 0; rest >>= 7)
          bytes.unshift(0x80 | (rest & 0x7f));
        return Buffer.from(bytes);
      };
      // Diretório: flags 5 = tabela `name` conhecida, sem transformada.
      const directory = Buffer.concat([Buffer.from([5]), base128(name.length)]);
      const head = Buffer.alloc(48);
      head.write("wOF2", 0, "latin1");
      head.writeUInt32BE(0x00010000, 4);
      head.writeUInt32BE(48 + directory.length + stream.length, 8);
      head.writeUInt16BE(1, 12);
      head.writeUInt32BE(stream.length, 20); // totalCompressedSize
      return Buffer.concat([head, directory, stream]);
    };
    const casos = [
      ["fonts/fonte.ttf", ttfWith(`token ${segredo}`)],
      ["fonts/fonte.otf", ttfWith(`token ${segredo}`)],
      ["fonts/fonte.woff", woffWith(`token ${segredo}`)],
      ["fonts/fonte.woff2", woff2With(`token ${segredo}`)],
    ];
    for (const [path, bytes] of casos) {
      const report = scanArtifacts([{ path, content: new Uint8Array(bytes) }]);
      expect(report.ok).toBe(false);
      expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
      expect(JSON.stringify(report)).not.toContain(segredo);
    }
    // Limpa continua limpa.
    const limpo = scanArtifacts([
      {
        path: "fonts/fonte.ttf",
        content: new Uint8Array(ttfWith("fonte inicial")),
      },
      {
        path: "fonts/fonte.woff2",
        content: new Uint8Array(woff2With("fonte inicial")),
      },
    ]);
    expect(limpo.ok).toBe(true);
    expect(limpo.findings).toHaveLength(0);
    // Embutida no .fig (images/<sha1>, sem extensão) idem.
    const bundle = bundleAntigo();
    bundle.screens[0].root.children = [
      {
        tag: "img",
        classes: [],
        styles: {},
        rect: { x: 0, y: 0, width: 100, height: 100 },
        children: [],
        image: {
          src: "/fonte.woff2",
          data: woff2With(`token ${segredo}`).toString("base64"),
          width: 1,
          height: 1,
        },
      },
    ];
    const fig = generateFig(bundle);
    const report = scanArtifacts([
      {
        path: "briefingjs.fig",
        content: fig,
        decodedTexts: await decodeFigStrings(fig),
      },
    ]);
    expect(report.ok).toBe(false);
    expect(report.findings.some((f) => f.via === "decoded")).toBe(true);
    expect(JSON.stringify(report)).not.toContain(segredo);
  });

  test("merge: segredo no bundle bloqueia e não escreve o .fig unido", async () => {
    const raiz = mkdtempSync(join(tmpdir(), "briefingjs-merge-scan-"));
    const pastas = [];
    for (const [nome, texto] of [
      ["a", `token ${segredo}`],
      ["b", "pagina limpa"],
    ]) {
      const bundle = bundleAntigo();
      bundle.screens[0].root.children[0].text = texto;
      writeFileSync(join(raiz, `${nome}-bundle.json`), JSON.stringify(bundle));
      pastas.push(`${nome}=${join(raiz, `${nome}-bundle.json`)}`);
    }
    const saida = join(raiz, "unido.fig");
    const codigo = await main(["merge", ...pastas, "--output", saida]);
    expect(codigo).toBe(1);
    expect(existsSync(saida)).toBe(false);
  });

  test("redactSecrets não republica value", () => {
    const text = redactSecrets(
      `Bearer ${"x".repeat(24)} e ${segredo} API_KEY=value-secreto-123`,
    );
    expect(text).not.toContain(segredo);
    expect(text).not.toContain("value-secreto-123");
    expect(text).toContain("[redigido]");
  });
});

describe("licença por evidência, sem inventar origin", () => {
  test("remoto bloqueia, declared passa, fonte é aviso, project-file passa", () => {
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
          evidence: "file dentro do project: /project/imagens/logo.svg",
        },
      ]),
    ).toHaveLength(0);
    expect(checkAssetLicenses([{ src: "canvas:0.1" }])).toHaveLength(0);
  });

  test("coleta background-image e fontes do bundle/CSS", () => {
    const bundle = bundleAntigo();
    bundle.screens[0].root.children[0].styles["background-image"] =
      "url(https://cdn.exemplo.com/background.png)";
    const assets = collectAssets(bundle, null, {
      cssSources: [
        {
          path: "/project/src/app.css",
          css: "@font-face{font-family:'MinhaFonte';src:url(https://fonts.exemplo.com/m.woff2)}",
        },
      ],
    });
    const background = assets.find((a) => a.kind === "background");
    expect(background.classification).toBe("remote");
    expect(assets.some((a) => a.kind === "fonte" && a.name === "Inter")).toBe(
      true,
    );
    expect(
      assets.some((a) => a.kind === "fonte" && a.name === "MinhaFonte"),
    ).toBe(true);
    const declareds = collectAssets(bundle, null, {
      declarations: [{ match: "https://cdn.exemplo.com/*", license: "CC0" }],
    });
    expect(declareds.find((a) => a.kind === "background").classification).toBe(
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
    const [site] = resolveSites("/tmp/project", config);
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

describe("emissão em quarantine + conjunto completo", () => {
  test("segredo bloqueia e destination não recebe artefato", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-quarantine-"));
    const outDir = join(dir, "figma");
    const bundle = bundleAntigo();
    bundle.screens[0].root.children[0].text = `ghp_${"b".repeat(36)}`;
    const { graph, reference } = grafoEGabarito(bundle);
    await expect(
      emitAll(bundle, graph, reference, outDir),
    ).rejects.toBeInstanceOf(SecurityBlockedError);
    expect(existsSync(outDir)).toBe(false);
  });

  test("asset remoto bloqueia; declaração libera; manifesto registra tudo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-licenca-"));
    const bundle = bundleAntigo();
    bundle.screens[0].root.children[0].image = {
      src: "https://cdn.exemplo.com/foto.png",
      kind: "png",
      data: "",
    };
    const { graph, reference } = grafoEGabarito(bundle);
    await expect(
      emitAll(bundle, graph, reference, join(dir, "bloqueado")),
    ).rejects.toThrow("sem origin/licença conhecida");
    expect(existsSync(join(dir, "bloqueado"))).toBe(false);

    const outDir = join(dir, "figma");
    const resultado = await emitAll(bundle, graph, reference, outDir, {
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
    for (const expected of [
      "briefingjs-manifest.json",
      "bundle.json",
      "bundle-graph.json",
      "bundle-graph.json",
      "reference.json",
      "compare-report.json",
      "fig-node-map.json",
      "briefingjs.fig",
      "palette/adobe-swatch.aco",
      "palette/palette.pdf",
      "proof.txt",
    ])
      expect(manifesto.security.scannedPaths).toContain(expected);
    expect(manifesto.security.ok).toBe(true);
    expect(manifesto.figmaRealEvidence.provedAt).toBe("2026-12-26");
    expect(manifesto.figmaRealEvidence.url).toContain("figma.com/design/");
    expect(manifesto.thisEmissionReimported).toBe(false);
    expect(resultado.report.figmaRealEvidence.provedAt).toBe("2026-12-26");
    expect(resultado.report.thisEmissionReimported).toBe(false);
    // JPG fora do núcleo por padrão, README condicional, aviso propagado.
    expect(existsSync(join(outDir, "palette/palette.jpg"))).toBe(false);
    expect(
      readFileSync(join(outDir, "palette/README.md"), "utf8"),
    ).not.toContain("palette.jpg");
    expect(manifesto.warnings.join(" ")).toContain(
      "palette.jpg fora da emissão",
    );
    expect(manifesto.palette).toEqual({ jpgOptIn: false, jpgGenerated: false });
  });

  test("paletteJpg opt-in tenta gerar e README acompanha o resultado", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-jpg-"));
    const bundle = bundleAntigo();
    const { graph, reference } = grafoEGabarito(bundle);
    const resultado = await emitAll(bundle, graph, reference, dir, {
      paletteJpg: true,
    });
    expect(resultado.manifest.palette.jpgOptIn).toBe(true);
    const readme = readFileSync(join(dir, "palette/README.md"), "utf8");
    expect(readme.includes("palette.jpg")).toBe(
      resultado.manifest.palette.jpgGenerated,
    );
    if (!resultado.manifest.palette.jpgGenerated)
      expect(resultado.manifest.warnings.join(" ")).toContain(
        "palette.jpg não gerado",
      );
  });
});

describe("gate proof-txt e .fig nó a nó", () => {
  test("prova emitida passa; declaração adulterada reprova; ausência é limitação", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-prova-"));
    const bundle = bundleAntigo();
    const { graph, reference } = grafoEGabarito(bundle);
    const resultado = await emitAll(bundle, graph, reference, dir);
    const provaGate = resultado.report.gates.find(
      (g) => g.comparator === "proof-txt",
    );
    expect(provaGate.status).toBe("pass");
    const prova = readFileSync(join(dir, "proof.txt"), "utf8");
    expect(parseProof(prova).screens).toBe(1);
    expect(checkProof(prova, reference, graph)).toHaveLength(0);
    const adulterada = prova
      .replace("screens: 1", "screens: 7")
      .replace('content: "Ola mundo"', 'content: "Texto inventado"');
    const achados = checkProof(adulterada, reference, graph);
    expect(
      achados.some((a) => a.severity === "fail" && a.field === "proof.screens"),
    ).toBe(true);
    expect(achados.some((a) => a.field === "proof.content")).toBe(true);
    const semProva = await compareAll(reference, graph);
    expect(
      semProva.gates.find((g) => g.comparator === "proof-txt").status,
    ).toBe("limitation");
  });

  test("fig-node-map casa frame/nós/token; gate estrutural sem limitação de mapa", async () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-figmap-"));
    const bundle = bundleAntigo();
    const { graph, reference } = grafoEGabarito(bundle);
    const resultado = await emitAll(bundle, graph, reference, dir);
    const mapa = JSON.parse(
      readFileSync(join(dir, "fig-node-map.json"), "utf8"),
    );
    expect(Object.values(mapa.map)).toContain("frame:/@wide");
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
      breakpoint: "wide",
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
    const { graph, reference } = grafoEGabarito(bundle);
    writeFileSync(
      join(dir, "briefingjs.json"),
      JSON.stringify({
        version: 1,
        output: "briefingjs",
        sites: [{ root: ".", builder: "html" }],
      }),
    );
    await emitAll(bundle, graph, reference, join(dir, "briefingjs"));
    writeFileSync(
      join(dir, "briefingjs", "proof.txt"),
      `${readFileSync(join(dir, "briefingjs", "proof.txt"), "utf8")}\n${`ghp_${"c".repeat(36)}`}\n`,
    );
    expect(await main(["validate", dir])).toBe(1);
  });
});

describe("integração lab: alinhamento .fig, contagens, contraste, limitações", () => {
  // Regressão 2026-12-26 (lab html, 241 falhas): position base-94
  // ordenada por localeCompare embaralhava irmãos de mesmo nome;
  // seletor expected sem #id do modelo; instância referenciada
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
      rect: { x: 0, y: i * 40, width: 300, height: 40 },
      children: [
        {
          tag: "h3",
          classes: [],
          text: `item-${i}`,
          rect: { x: 0, y: i * 40, width: 300, height: 20 },
          children: [],
        },
      ],
    }));
    const reference = {
      screens: [
        {
          route: "/",
          size: { name: "wide", width: 1366, height: 768 },
          limitations: [
            {
              path: "0",
              tag: "header",
              feature: "filter",
              status: "aproximado",
            },
          ],
          limitationsTotal: 1,
          limitationsTruncated: 0,
          root: {
            tag: "body",
            classes: [],
            id: "no:body",
            rect: { x: 0, y: 0, width: 1366, height: 768 },
            children: [
              {
                tag: "header",
                classes: ["topo"],
                id: "no:topo",
                component: "component-2",
                rect: { x: 0, y: 0, width: 1366, height: 73 },
                children: [],
              },
            ],
          },
        },
      ],
      components: [
        {
          id: "component:abc123",
          name: "Topo",
          model: {
            tag: "header",
            classes: ["topo"],
            component: "component-2",
            rect: { x: 0, y: 0, width: 1366, height: 73 },
            children: [
              {
                tag: "section",
                classes: ["secao"],
                id: "projetos",
                rect: { x: 0, y: 0, width: 1092, height: 500 },
                children: [
                  {
                    tag: "input",
                    classes: [],
                    id: "busca",
                    text: "Buscar no grafo",
                    rect: { x: 0, y: 0, width: 200, height: 32 },
                    children: [],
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
    const figNo = (type, name, parentGuid, index, extra = {}) => ({
      guid: `1:${local++}`,
      type,
      name,
      parentGuid,
      position: posicao(index),
      width: extra.width ?? 300,
      height: extra.height ?? 40,
      text: extra.text ?? null,
      raw: {},
    });
    const nodes = [];
    const doc = figNo("DOCUMENT", "Document", null, 0);
    const canvas = figNo("CANVAS", "Página 1", doc.guid, 0);
    const simbolo = figNo("SYMBOL", "Topo", canvas.guid, 0, {
      width: 1366,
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
    itens.forEach((_item, i) => {
      const artigo = figNo("FRAME", "article.item", secao.guid, i + 1);
      const h3 = figNo("TEXT", "h3", artigo.guid, 0, {
        text: `item-${i}`,
        height: 20,
      });
      nodes.push(artigo, h3);
    });
    const frame = figNo("FRAME", "/ · wide", canvas.guid, 1, {
      width: 1366,
      height: 768,
    });
    const body = figNo("FRAME", "body", frame.guid, 0, {
      width: 1366,
      height: 768,
    });
    const instance = figNo("INSTANCE", "Topo", body.guid, 0, {
      width: 1366,
      height: 73,
    });
    nodes.push(frame, body, instance);

    const { nodeMap, findings } = buildFigNodeMap(
      nodes,
      { entities: [] },
      reference,
    );
    expect(findings).toEqual([]);
    expect(nodeMap.unmatchedFig).toEqual([]);
    expect(nodeMap.unmatchedExpected).toEqual([]);
    expect(nodeMap.map[instance.guid]).toBe("no:topo");
    expect(nodeMap.map[span.guid]).toBe(nodeMap.map[input.guid]);
  });

  test("captureMode-limitations lê captureScreens[].limitations (não pass indevido)", async () => {
    const bundle = bundleAntigo();
    const { graph, reference } = grafoEGabarito(bundle);
    reference.captureScreens[0].limitations = [
      { path: "0", tag: "div", feature: "canvas", status: "aproximado" },
      { path: "1", tag: "div", feature: "pseudo", status: "capturado" },
    ];
    reference.captureScreens[0].limitationsTotal = 2;
    reference.captureScreens[0].limitationsTruncated = 0;
    const report = await compareAll(reference, graph);
    const gate = report.gates.find(
      (g) => g.comparator === "captureMode-limitations",
    );
    expect(gate.status).toBe("limitation");
    const achado = report.findings.find(
      (f) => f.comparator === "captureMode-limitations",
    );
    expect(achado.obtained).toContain("2 limitação");
    expect(achado.obtained).toContain("canvas:aproximado=1");
  });

  test("images não conta canvas; count declared não mascara calculada", () => {
    const bundle = bundleAntigo();
    bundle.screens[0].root.children = [
      {
        tag: "img",
        classes: [],
        image: {
          src: "a.png",
          kind: "png",
          width: 10,
          height: 10,
          data: "iVBORw0KGgo=",
        },
        styles: {},
        rect: { x: 0, y: 0, width: 10, height: 10 },
        children: [],
      },
      {
        tag: "canvas",
        classes: [],
        image: {
          src: "canvas:0",
          kind: "png",
          width: 10,
          height: 10,
          data: "iVBORw0KGgo=",
        },
        styles: {},
        rect: { x: 0, y: 20, width: 10, height: 10 },
        children: [],
      },
    ];
    const graph = bundleToGraph(bundle, { builder: "html", site: "probe" });
    expect(graph.counts.images).toBe(1);
    graph.counts.images = 99; // declared errado de propósito
    return import("../src/compare/compare.ts").then(({ normalizeGraph }) => {
      expect(normalizeGraph(graph).counts.images).toBe(1);
      expect(normalizeGraph(graph).counts.canvas).toBe(1);
    });
  });

  test("span sintético de input com color constante não liga em --text", async () => {
    const bundle = bundleAntigo({
      theme: {
        light: { "--text": "#18181b", "--page": "#fafafa" },
        dark: { "--text": "#fafafa", "--page": "#101013" },
        defaultMode: "dark",
      },
      components: [
        {
          id: "component-1",
          name: "Painel",
          occurrences: 1,
          model: {
            tag: "div",
            classes: ["painel"],
            component: "component-1",
            styles: { "background-color": "rgb(21, 21, 24)" },
            constantColors: ["background-color"],
            rect: { x: 0, y: 0, width: 400, height: 200 },
            children: [
              {
                tag: "input",
                classes: [],
                id: "busca",
                text: "Buscar no grafo",
                attributes: { placeholder: "Buscar no grafo" },
                styles: {
                  color: "rgb(250, 250, 250)",
                  "background-color": "rgba(255, 255, 255, 0.03)",
                  "font-family": "Inter, sans-serif",
                  "font-size": "14px",
                },
                constantColors: ["color", "background-color"],
                rect: { x: 16, y: 16, width: 200, height: 32 },
                children: [],
              },
            ],
          },
        },
      ],
    });
    const paints = await inspectFigPaints(generateFig(bundle));
    expect(paints.error).toBeNull();
    expect(paints.contrastFailures).toEqual([]);
  });
});

describe("geometria svg degenerada", () => {
  test("path vertical (width 0, height real) não colapsa pra 0x0", async () => {
    const bundle = bundleAntigo({
      components: [
        {
          id: "component-1",
          name: "Icone",
          occurrences: 1,
          model: {
            tag: "svg",
            classes: ["lucide"],
            component: "component-1",
            attributes: { viewbox: "0 0 24 24", width: "15", height: "15" },
            styles: { display: "inline" },
            rect: { x: 0, y: 0, width: 15, height: 15 },
            children: [
              {
                tag: "path",
                classes: [],
                attributes: { d: "M12 19V5" },
                styles: {
                  display: "inline",
                  fill: "none",
                  stroke: "rgb(0, 0, 0)",
                  "stroke-width": "2px",
                },
                rect: { x: 7.5, y: 3.125, width: 0, height: 8.75 },
                children: [],
              },
            ],
          },
        },
      ],
    });
    const nodes = await decodeFigNodes(generateFig(bundle));
    const path = nodes.find((n) => n.name === "path");
    expect(path).toBeTruthy();
    expect(path.height).toBeCloseTo(8.75, 3);
  });
});
