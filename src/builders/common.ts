// Shared typed helpers for builder handlers: detect/extract/emit
// over project evidence, same shape as src/frameworks and
// src/libs. Emit produces the BuilderPlan (steps + output dirs +
// named limitations); the real build stays with the engine
// runners (nitro.ts/vite.ts/next.ts buildProduction), attached
// as `buildProduction` where the hookup exists.

import type {
  BuildProductionOptions,
  ProductionServer,
  ResolvedSite,
} from "../core/contracts.js";
import type { BuilderPlan, BuilderState } from "../vtypes/builders.js";
import type { ProjectEvidence } from "../vtypes/frameworks.js";
import {
  configFilesOf,
  configTextMatches,
  hasDependency,
  hasFile,
} from "../vtypes/project.js";

export type BuildProductionFn = (
  site: ResolvedSite,
  options?: BuildProductionOptions,
) => Promise<ProductionServer>;

export interface BuilderHandler<State extends BuilderState> {
  kind: State["kind"];
  priority: number;
  labs: readonly string[];
  detect: (evidence: ProjectEvidence) => boolean;
  extract: (evidence: ProjectEvidence) => State;
  emit: (state: State) => BuilderPlan;
  /** Real engine hookup, when it exists in this repo. */
  buildProduction?: BuildProductionFn;
}

export { configFilesOf, configTextMatches, hasDependency, hasFile };

export function evidenceOf(
  evidence: ProjectEvidence,
  deps: readonly string[],
  configs: readonly string[],
): string[] {
  const lines: string[] = [];
  for (const dep of deps)
    if (evidence.dependencies[dep] !== undefined)
      lines.push(`dependency ${dep}`);
  for (const config of configFilesOf(evidence, configs))
    lines.push(`config ${config}`);
  return lines;
}

export function scriptOf(
  evidence: ProjectEvidence,
  name: string,
): string | null {
  return evidence.scripts[name] ?? null;
}

/** Plan every builder emit shares, from its extracted state. */
export function builderPlan(state: BuilderState): BuilderPlan {
  const steps: string[] = [];
  if (state.buildCommand) steps.push(`build: ${state.buildCommand}`);
  for (const dir of state.outputDirs)
    steps.push(`capture artifact from ${dir}/`);
  steps.push("emit .fig beside the normal build output");
  return {
    kind: state.kind,
    steps,
    outputDirs: state.outputDirs,
    proven: state.proven,
    limitations: state.limitations,
  };
}

export const UNPROVEN_LIMITATION =
  "detected by convention/deps; briefingjs hookup not proved by a real lab yet";
