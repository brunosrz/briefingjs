// Production wiring for the framework/builder registries:
// evidence is built from the project folder (package.json +
// shallow file inventory + small config texts, never executing
// the project) and the registries answer which framework and
// builder handlers claim it. CLI doctor/init surface this, so
// src/frameworks and src/builders are live code, not inventory.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { builderHandlerFor } from "../builders/index.js";
import { frameworkHandlerFor } from "../frameworks/index.js";
import type { ProjectEvidence } from "../vtypes/frameworks.js";
import { readPackageJson } from "./detect.js";

const IGNORED = new Set(["node_modules", ".git", ".output", ".next", "dist"]);
const CONFIG_BASES = [
  "vite.config",
  "next.config",
  "nuxt.config",
  "astro.config",
  "svelte.config",
  "remix.config",
  "nitro.config",
  "webpack.config",
  "rspack.config",
  "turbo.json",
  "nx.json",
  "angular.json",
  "wrangler.toml",
];

export function projectEvidence(root: string): ProjectEvidence {
  const pkg = readPackageJson(root);
  const files: string[] = [];
  const walk = (folder: string, prefix: string, depth: number): void => {
    if (depth > 3) return;
    let entries: string[];
    try {
      entries = readdirSync(folder);
    } catch {
      return;
    }
    for (const entry of entries.sort()) {
      if (IGNORED.has(entry) || entry.startsWith(".")) continue;
      const relative = prefix ? `${prefix}/${entry}` : entry;
      files.push(relative);
      walk(join(folder, entry), relative, depth + 1);
    }
  };
  walk(root, "", 0);
  const configTexts: Record<string, string> = {};
  for (const file of files) {
    const base = file.split("/").pop() ?? file;
    if (!CONFIG_BASES.some((candidate) => base.startsWith(candidate))) continue;
    try {
      configTexts[file] = readFileSync(join(root, file), "utf8").slice(
        0,
        20000,
      );
    } catch {
      // unreadable config: evidence simply lacks its text
    }
  }
  if (existsSync(join(root, "index.html")) && !files.includes("index.html"))
    files.push("index.html");
  return {
    files,
    dependencies: { ...pkg?.dependencies, ...pkg?.devDependencies },
    scripts: pkg?.scripts ?? {},
    configTexts,
  };
}

export interface RegistryDetection {
  framework: string | null;
  builder: string | null;
}

export function detectRegistries(root: string): RegistryDetection {
  const evidence = projectEvidence(root);
  return {
    framework: frameworkHandlerFor(evidence)?.kind ?? null,
    builder: builderHandlerFor(evidence)?.kind ?? null,
  };
}
