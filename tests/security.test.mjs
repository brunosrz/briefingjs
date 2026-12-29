import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanArtifact } from "../src/core/security.ts";
import { loadContract, requireApi } from "./helpers/contract.mjs";

const mod = await loadContract("../src/emit/plan-emission.ts");
const fakeToken = `ghp_${"A".repeat(36)}`;

describe("seguranca: segredo em artefato bloqueia", () => {
  test("negativo: token em artefato gerado e achado bloqueante", () => {
    const findings = scanArtifact({
      path: "report.md",
      content: `token ${fakeToken}`,
    });
    expect(findings.some((f) => f.severity === "blocking")).toBe(true);
    expect(JSON.stringify(findings)).not.toContain(fakeToken);
  });

  test("artefato grande varre em chunks sem materializar string gigante", () => {
    // Bundle/reference com dezenas de telas passa de 512 MB e
    // readFileSync utf8 estoura o limite de string: scan em
    // chunks com overlap acha token cruzando a fronteira.
    const dir = mkdtempSync(join(tmpdir(), "briefingjs-scan-"));
    const filePath = join(dir, "bundle.json");
    const filler = "x".repeat(4 * 1024 * 1024 - 10);
    writeFileSync(
      filePath,
      `${filler}\n${fakeToken}\n${"y".repeat(5 * 1024 * 1024)}\nAPI_KEY=segredo-de-verdade-123\n`,
    );
    const findings = scanArtifact({ path: "bundle.json", filePath });
    expect(findings.some((f) => f.kind === "github-token")).toBe(true);
    expect(findings.some((f) => f.kind === "env-leak")).toBe(true);
    expect(JSON.stringify(findings)).not.toContain(fakeToken);
  });

  test("artefato limpo nao gera achado bloqueante", () => {
    const findings = scanArtifact({
      path: "report.md",
      content: "sem segredo aqui",
    });
    expect(findings.filter((f) => f.severity === "blocking")).toEqual([]);
  });

  test("negativo: emissao com segredo recusa escrever o .fig", () => {
    const emitPlan = requireApi(mod, "emitPlan", "emit");
    const result = emitPlan(
      {
        page: { name: "briefingjs", frames: [] },
        components: [],
        variables: [],
        interactions: [],
        nodes: [],
      },
      { artifacts: [{ path: "meta.json", content: fakeToken }] },
    );
    expect(result.ok).toBe(false);
    expect(result.figWritten).toBe(false);
  });

  test("negativo: asset sem origem conhecida bloqueia redistribuicao", () => {
    const licenseGate = requireApi(mod, "licenseGate", "security");
    expect(licenseGate([{ path: "img.png", origin: "unknown" }]).ok).toBe(
      false,
    );
    expect(licenseGate([{ path: "img.png", origin: "project" }]).ok).toBe(true);
  });
});
