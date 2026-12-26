export type BuilderId = "nitro" | "vite" | "next" | "nuxt" | "astro" | "sveltekit" | "angular" | "unknown";
export interface SiteConfig { name: string; root: string; builder: BuilderId; routes?: string[]; }
export interface BriefingConfig { $schema?: string; sites: SiteConfig[]; output?: string; }
export interface Provenance { source: string; builder: BuilderId; }
export interface Entity { id: string; kind: string; name: string; provenance: Provenance; }
export interface Edge { from: string; to: string; kind: string; }
export interface Bundle { version: 1; entities: Entity[]; edges: Edge[]; manifest: { builder: BuilderId; figmaReal: "proved" | "not-proved" }; }
