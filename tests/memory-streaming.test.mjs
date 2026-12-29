import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeJsonFileSync } from "../src/core/json-stream.ts";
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
