// Framework capture state: discriminated union, one variant per
// framework present or planned in the labs (package.json + README
// inventory of labs/*). Placeholder labs (angular, astro, qwik,
// remix, solid, svelte, vinext) have no dependencies yet, so their
// handlers detect by file convention and declared stack, without
// real capture proof.

import type { ProjectEvidence } from "./project.js";

export type { ProjectEvidence };

export interface FrameworkRoute {
  path: string;
  file: string;
}

interface FrameworkStateBase {
  routes: FrameworkRoute[];
  components: string[];
  configFiles: string[];
  evidence: string[];
  labs: readonly string[];
}

export interface NextjsState extends FrameworkStateBase {
  kind: "nextjs";
  router: "app" | "pages" | "both" | "none";
}
export interface VinextState extends FrameworkStateBase {
  kind: "vinext";
  router: "app" | "pages" | "both" | "none";
  nextCompatible: true;
}
export interface RemixState extends FrameworkStateBase {
  kind: "remix";
  routeConvention: "flat" | "nested" | "none";
}
export interface TanstackStartState extends FrameworkStateBase {
  kind: "tanstack-start";
  router: "file-based";
  hasRouteTree: boolean;
}
export interface NuxtState extends FrameworkStateBase {
  kind: "nuxt";
  modules: string[];
}
export interface VueState extends FrameworkStateBase {
  kind: "vue";
  singleFileComponents: number;
}
export interface ReactState extends FrameworkStateBase {
  kind: "react";
  entry: string | null;
}
export interface AngularState extends FrameworkStateBase {
  kind: "angular";
  componentFiles: number;
}
export interface AstroState extends FrameworkStateBase {
  kind: "astro";
  islands: string[];
}
export interface QwikState extends FrameworkStateBase {
  kind: "qwik";
  resumable: true;
}
export interface SolidState extends FrameworkStateBase {
  kind: "solid";
  metaFramework: "solidstart" | "vite";
}
export interface SvelteState extends FrameworkStateBase {
  kind: "svelte";
  metaFramework: "sveltekit" | "vite";
}
export interface LitState extends FrameworkStateBase {
  kind: "lit";
  customElements: string[];
}
export interface HtmlState extends FrameworkStateBase {
  kind: "html";
  entry: string | null;
}

export type FrameworkState =
  | NextjsState
  | VinextState
  | RemixState
  | TanstackStartState
  | NuxtState
  | VueState
  | ReactState
  | AngularState
  | AstroState
  | QwikState
  | SolidState
  | SvelteState
  | LitState
  | HtmlState;
export type FrameworkKind = FrameworkState["kind"];
