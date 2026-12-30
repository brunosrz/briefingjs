import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readJsonFileSync,
  writeJsonFileSync,
} from "../src/core/json-stream.ts";
import { scanArtifacts } from "../src/core/security.ts";

describe("memoria: json grande sem string gigante retida", () => {
  test("streaming pretty identico ao JSON.stringify, com hash e bytes", () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-json-"));
    const path = join(dir, "bundle.json");
    const value = {
      texto: 'ação "x"\nlinha',
      lista: [1, null, undefined, { aninhado: [true, 1.5] }],
      omitido: undefined,
      vazio: {},
      vazia: [],
    };
    const result = writeJsonFileSync(path, value);
    const expected = `${JSON.stringify(value, null, 2)}\n`;
    expect(readFileSync(path, "utf8")).toBe(expected);
    expect(result.bytes).toBe(Buffer.byteLength(expected));
    expect(result.sha256).toBe(
      createHash("sha256").update(expected).digest("hex"),
    );
  });

  test("leitura sem string gigante equivale ao JSON.parse", () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-json-"));
    const path = join(dir, "reference.json");
    const value = {
      texto: 'ação "x"\\nlinha \\u00e7',
      lista: [1, -2.5e3, null, true, { aninhado: ["fim"] }],
      vazio: {},
      vazia: [],
    };
    writeFileSync(path, JSON.stringify(value, null, 2));
    expect(readJsonFileSync(path)).toEqual(value);
    writeFileSync(path, "{quebrado");
    expect(() => readJsonFileSync(path)).toThrow(SyntaxError);
  });

  test("toJSON undefined omite em objeto, null em array e recebe a chave", () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-json-"));
    const path = join(dir, "tojson.json");
    const value = {
      omitido: { toJSON: () => undefined },
      lista: [{ toJSON: () => undefined }],
      chave: { toJSON: (key) => key },
      indice: [{ toJSON: (key) => key }],
      raiz: { toJSON: "nao-e-funcao" },
      nulo: { toJSON: () => null },
    };
    writeJsonFileSync(path, value);
    expect(readFileSync(path, "utf8")).toBe(
      `${JSON.stringify(value, null, 2)}\n`,
    );
    const rootPath = join(dir, "root.json");
    writeJsonFileSync(rootPath, { toJSON: (key) => key });
    expect(readFileSync(rootPath, "utf8")).toBe('""\n');
  });

  test("array esparso vira null nos buracos, sem perder posicao", () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-json-"));
    const path = join(dir, "sparse.json");
    const sparse = [];
    sparse[2] = "fim";
    const value = { sparse, nested: [[], sparse] };
    writeJsonFileSync(path, value);
    expect(readFileSync(path, "utf8")).toBe(
      `${JSON.stringify(value, null, 2)}\n`,
    );
  });

  test("circular direto e via toJSON e TypeError, nao RangeError", () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-json-"));
    const direct = { nome: "direto" };
    direct.self = direct;
    expect(() => writeJsonFileSync(join(dir, "direct.json"), direct)).toThrow(
      TypeError,
    );
    const viaToJson = { toJSON: () => viaToJson };
    expect(() =>
      writeJsonFileSync(join(dir, "tojson.json"), viaToJson),
    ).toThrow(TypeError);
    const nested = { toJSON: () => ({ filho: nested }) };
    expect(() => writeJsonFileSync(join(dir, "nested.json"), nested)).toThrow(
      TypeError,
    );
    const shared = { ok: true };
    const repeated = { a: shared, b: shared };
    const repeatedPath = join(dir, "repeated.json");
    writeJsonFileSync(repeatedPath, repeated);
    expect(readFileSync(repeatedPath, "utf8")).toBe(
      `${JSON.stringify(repeated, null, 2)}\n`,
    );
  });

  test("varredura le artefato do disco sem content retido e acha segredo", () => {
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-scan-"));
    const path = join(dir, "reference.json");
    const fakeToken = `ghp_${"B".repeat(36)}`;
    writeFileSync(path, `{"x":"${fakeToken}"}\n`);
    const report = scanArtifacts([{ path: "reference.json", filePath: path }]);
    expect(report.ok).toBe(false);
    expect(report.scannedPaths).toEqual(["reference.json"]);
    expect(report.scannedBytes).toBeGreaterThan(40);
    expect(JSON.stringify(report.findings)).not.toContain(fakeToken);
  });
});
