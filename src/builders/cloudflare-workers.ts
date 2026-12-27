// CloudflareWorkers (vinext deploy target): runtime in the planned inventory
// (docs/STACKS-DE-TESTE.md transversals + COMPATIBILIDADE.md).
// Detected by convention/deps; capture runs on its artifact.

import type { CloudflareWorkersState } from "../vtypes/builders.js";
import {
  type BuilderHandler,
  builderPlan,
  configFilesOf,
  evidenceOf,
  hasDependency,
  hasFile,
  scriptOf,
  UNPROVEN_LIMITATION,
} from "./common.js";

export const cloudflareWorkersBuilderHandler: BuilderHandler<CloudflareWorkersState> =
  {
    kind: "cloudflare-workers",
    priority: 150,
    labs: ["vinext deploy target"],
    detect: (evidence) =>
      hasFile(evidence, "wrangler.toml", "wrangler.jsonc", "wrangler.json") !==
        null || hasDependency(evidence, "wrangler") !== null,
    extract: (evidence) => ({
      kind: "cloudflare-workers",
      role: "runtime",
      configFiles: configFilesOf(evidence, [
        "cloudflare-workers.config",
        "wrangler",
        "deno",
        "lerna",
      ]),
      outputDirs: ["dist", ".wrangler"],
      buildCommand: scriptOf(evidence, "build") ?? "wrangler deploy --dry-run",
      devCommand: scriptOf(evidence, "dev"),
      evidence: evidenceOf(
        evidence,
        ["cloudflare-workers"],
        ["cloudflare-workers.config"],
      ),
      proven: false,
      limitations: [UNPROVEN_LIMITATION],
      labs: ["vinext deploy target"],
    }),
    emit: (state) => builderPlan(state),
  };
