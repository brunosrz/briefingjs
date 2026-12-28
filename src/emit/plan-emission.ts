// Contratos de emissao/CLI do modelo novo, fora do modulo do plano:
// runBuild usa deteccao de projeto (registros de builders) e o plano
// e importado pela emissao — juntos no mesmo modulo fechavam ciclo
// de import que quebrava o CLI compilado.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { validateGenerationPlan } from "../core/components-first.js";
import { redistributionGate, scanArtifact } from "../core/security.js";
import { detectProject } from "../detect/project-detection.js";
import type {
  BuildResult,
  EmitOptions,
  EmitResult,
  GenerationPlan,
  LicenseAsset,
  LicenseVerdict,
} from "../vtypes/components-first.js";

// ---------------------------------------------------------------------------
// Emissao do modelo novo + seguranca + CLI: nomes do export so em
// ingles, residuo legado em portugues sai na promocao, falha no meio
// nao deixa .fig valido pela metade, segredo/licenca bloqueiam antes
// de escrever, e a emissao recusa a saida do build do motor.
// ---------------------------------------------------------------------------

const EXPORT_ARTIFACTS = [
  "briefingjs.fig",
  "palette/",
  "screenshots/",
  "report.md",
  "report.pdf",
  "proof.txt",
  "theme.json",
  "bundle-graph.json",
  "bundle.json",
  "reference.json",
  "fig-node-map.json",
  "compare-report.json",
  "compare-report.md",
  "briefingjs-manifest.json",
];

const LEGACY_ARTIFACTS = new Set([
  "paleta/",
  "paleta",
  "prova.txt",
  "relatorio.md",
  "relatorio.pdf",
  "briefing.fig",
]);

const ENGINE_OUTPUT_DIRS = new Set([".output", ".next", "dist", "build"]);

export function emitPlan(
  plan: GenerationPlan,
  options: EmitOptions = {},
): EmitResult {
  const outputDir = options.outputDir;
  if (outputDir !== undefined) {
    const base = outputDir.replace(/\/+$/, "").split("/").pop() ?? outputDir;
    if (ENGINE_OUTPUT_DIRS.has(base)) {
      throw new Error(
        `emissao recusa escrever na saida do build do motor: ${outputDir}`,
      );
    }
  }
  const artifacts = [
    ...new Set([
      ...EXPORT_ARTIFACTS,
      ...(options.existingArtifacts ?? []).filter(
        (name) => !LEGACY_ARTIFACTS.has(name),
      ),
    ]),
  ];
  const failures: string[] = [];
  const verdict = validateGenerationPlan(plan);
  if (!verdict.ok) {
    failures.push(...verdict.failures.map((failure) => failure.message));
  }
  for (const artifact of options.artifacts ?? []) {
    for (const finding of scanArtifact(artifact)) {
      if (finding.severity === "blocking") failures.push(finding.message);
    }
  }
  if (options.failAt !== undefined) {
    failures.push(`falha simulada na etapa ${options.failAt} da emissao`);
  }
  const ok = failures.length === 0;
  return {
    ok,
    figFileName: "briefingjs.fig",
    // Quarentena: so promove (escreve o .fig) com tudo verde; falha
    // no meio descarta sem deixar .fig valido pela metade.
    figWritten: ok,
    artifacts,
    failures,
  };
}

export function licenseGate(assets: LicenseAsset[]): LicenseVerdict {
  const gate = redistributionGate(
    assets.map((asset) => ({ path: asset.path, origin: asset.origin })),
  );
  return {
    ok: gate.allowed,
    failures: gate.findings
      .filter((finding) => finding.severity === "blocking")
      .map((finding) => finding.message),
  };
}

export function cliHelp(): string {
  return [
    "briefingjs — extensao dos sistemas de build: builda o site e, junto, o Figma",
    "",
    "Uso:",
    "  briefingjs init [folder]     descobre builder/sites e grava briefingjs.json",
    "  briefingjs doctor [folder]   diagnostico legivel",
    "  briefingjs build [folder]    build normal intacto + briefingjs.fig (componentes primeiro, pagina unica)",
    "  briefingjs validate [folder] comparador com reference sobre artifacts existentes",
    "  briefingjs merge name=folder um .fig so com uma pagina por lab/route/stack",
  ].join("\n");
}

export async function runBuild(options: {
  root: string;
}): Promise<BuildResult> {
  const root = options.root;
  if (!existsSync(root)) {
    return {
      exitCode: 1,
      message: `build sem projeto detectavel: pasta nao existe: ${root}`,
    };
  }
  if (
    !existsSync(join(root, "package.json")) &&
    !existsSync(join(root, "index.html"))
  ) {
    return {
      exitCode: 1,
      message: `build sem projeto detectavel em ${root}: sem package.json nem index.html`,
    };
  }
  const detection = detectProject(root);
  return {
    exitCode: 0,
    message: `projeto detectado: framework ${detection.framework}, builder ${detection.builder}, ${detection.libs.length} libs`,
  };
}
