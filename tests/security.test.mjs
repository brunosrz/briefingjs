import { describe, expect, test } from "bun:test";
import { scanArtifact } from "../src/core/security.ts";
import { loadContract, requireApi } from "./helpers/contract.mjs";

const mod = await loadContract("../src/core/components-first.ts");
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
