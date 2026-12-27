// Fastify (transversal server): server in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { FastifyState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const fastifyBuilderHandler: BuilderHandler<FastifyState> = {
  kind: "fastify",
  priority: 134,
  labs: ["transversal server"],
  detect: (evidence) => hasDependency(evidence, "fastify") !== null,
  extract: (evidence) => ({
    kind: "fastify",
    role: "server",
    configFiles: configFilesOf(evidence, [
      "fastify.config",
      "wrangler",
      "deno",
      "lerna",
    ]),
    outputDirs: ["dist"],
    buildCommand: scriptOf(evidence, "build"),
    devCommand: scriptOf(evidence, "dev"),
    evidence: evidenceOf(evidence, ["fastify"], ["fastify.config"]),
    proven: false,
    limitations: [UNPROVEN_LIMITATION],
    labs: ["transversal server"],
  }),
  emit: (state) => builderPlan(state),
};
