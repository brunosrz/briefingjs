import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BriefingConfig, BuilderId } from "../core/contracts.ts";
export function detectBuilder(root: string): BuilderId {
  const has = (f: string) => existsSync(join(root, f));
  if (has("next.config.ts") || has("next.config.js") || has("next.config.mjs")) return "next";
  if (has("nuxt.config.ts")) return "nuxt";
  if (has("astro.config.mjs") || has("astro.config.ts")) return "astro";
  if (has("svelte.config.js")) return "sveltekit";
  if (has("angular.json")) return "angular";
  if (has("nitro.config.ts")) return "nitro";
  if (has("vite.config.ts") || has("vite.config.js")) {
    const cfg = readFileSync(join(root, has("vite.config.ts") ? "vite.config.ts" : "vite.config.js"), "utf8");
    return cfg.includes("nitro") ? "nitro" : "vite";
  }
  return "unknown";
}
export function loadOrDiscover(root: string): BriefingConfig {
  const file = join(root, "briefingjs.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as BriefingConfig;
  return { sites: [{ name: "site", root: ".", builder: detectBuilder(root) }], output: "briefing" };
}
