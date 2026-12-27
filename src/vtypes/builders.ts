// Builder state: discriminated union, one variant per build
// engine in the labs inventory (README motor + package.json).
// `proven` means the briefingjs hookup is exercised by a real
// lab (nitro/vite/next/html); the rest are detected with a named
// limitation, never sold as proved.

interface BuilderStateBase {
  configFiles: string[];
  outputDirs: string[];
  buildCommand: string | null;
  devCommand: string | null;
  evidence: string[];
  proven: boolean;
  limitations: string[];
  labs: readonly string[];
}

export interface NitroState extends BuilderStateBase {
  kind: "nitro";
  preset: string | null;
}
export interface ViteState extends BuilderStateBase {
  kind: "vite";
  plugins: string[];
}
export interface NextBuilderState extends BuilderStateBase {
  kind: "next";
  output: string | null;
}
export interface NuxtBuilderState extends BuilderStateBase {
  kind: "nuxt";
  nitroUnderneath: true;
}
export interface AstroBuilderState extends BuilderStateBase {
  kind: "astro";
  viteUnderneath: true;
}
export interface SveltekitBuilderState extends BuilderStateBase {
  kind: "sveltekit";
  adapter: string | null;
}
export interface AngularBuilderState extends BuilderStateBase {
  kind: "angular";
  nxWorkspace: boolean;
}
export interface RemixBuilderState extends BuilderStateBase {
  kind: "remix";
  bundler: "vite" | "webpack" | "rspack" | "unknown";
}
export interface SolidBuilderState extends BuilderStateBase {
  kind: "solid";
  nitroUnderneath: boolean;
}
export interface QwikBuilderState extends BuilderStateBase {
  kind: "qwik";
  viteUnderneath: true;
}
export interface VinextBuilderState extends BuilderStateBase {
  kind: "vinext";
  viteUnderneath: true;
}
export interface HtmlBuilderState extends BuilderStateBase {
  kind: "html";
  buildless: true;
}
export interface WebpackState extends BuilderStateBase {
  kind: "webpack";
  mode: string | null;
}
export interface RspackState extends BuilderStateBase {
  kind: "rspack";
  webpackCompatible: true;
}
export interface NxState extends BuilderStateBase {
  kind: "nx";
  targets: string[];
}
export interface TurborepoState extends BuilderStateBase {
  kind: "turborepo";
  tasks: string[];
}
export interface SconsState extends BuilderStateBase {
  kind: "scons";
  targets: string[];
}

export interface HonoState extends BuilderStateBase {
  kind: "hono";
  role: "server";
}
export interface ExpressState extends BuilderStateBase {
  kind: "express";
  role: "server";
}
export interface FastifyState extends BuilderStateBase {
  kind: "fastify";
  role: "server";
}
export interface DenoState extends BuilderStateBase {
  kind: "deno";
  role: "runtime";
}
export interface LernaState extends BuilderStateBase {
  kind: "lerna";
  role: "orchestrator";
}
export interface EsbuildState extends BuilderStateBase {
  kind: "esbuild";
  role: "bundler";
}
export interface ParcelState extends BuilderStateBase {
  kind: "parcel";
  role: "bundler";
}
export interface RollupState extends BuilderStateBase {
  kind: "rollup";
  role: "bundler";
}
export interface TurbopackState extends BuilderStateBase {
  kind: "turbopack";
  role: "bundler";
}
export interface RolldownState extends BuilderStateBase {
  kind: "rolldown";
  role: "bundler";
}
export interface CloudflareWorkersState extends BuilderStateBase {
  kind: "cloudflare-workers";
  role: "runtime";
}

export type BuilderState =
  | NitroState
  | ViteState
  | NextBuilderState
  | NuxtBuilderState
  | AstroBuilderState
  | SveltekitBuilderState
  | AngularBuilderState
  | RemixBuilderState
  | SolidBuilderState
  | QwikBuilderState
  | VinextBuilderState
  | HtmlBuilderState
  | WebpackState
  | RspackState
  | NxState
  | TurborepoState
  | SconsState
  | HonoState
  | ExpressState
  | FastifyState
  | DenoState
  | LernaState
  | EsbuildState
  | ParcelState
  | RollupState
  | TurbopackState
  | RolldownState
  | CloudflareWorkersState;
export type BuilderKind = BuilderState["kind"];

/** What emit produces: the build plan the CLI would run. */
export interface BuilderPlan {
  kind: BuilderKind;
  steps: string[];
  outputDirs: string[];
  proven: boolean;
  limitations: string[];
}
