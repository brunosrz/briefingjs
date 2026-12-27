// Builder handlers: registry priority + detect/extract/emit
// (build plan) per engine, fixtures per lab motor.
import { describe, expect, test } from "bun:test";
import {
  BUILDER_HANDLERS,
  builderHandlerFor,
  detectBuilderState,
} from "../../src/builders/index.ts";

const evidence = (extra = {}) => ({
  files: [],
  dependencies: {},
  scripts: {},
  configTexts: {},
  ...extra,
});

const LABS = {
  tanstack: evidence({
    files: ["vite.config.ts"],
    dependencies: { nitro: "^3.0.0", vite: "^8" },
    scripts: { build: "vite build", dev: "vite dev" },
    configTexts: {
      "vite.config.ts": 'import { nitro } from "nitro/vite";',
    },
  }),
  html: evidence({ files: ["index.html"] }),
  "vue-nuxt": evidence({
    dependencies: { nuxt: "^4.0.0", vue: "^3.5.0" },
    scripts: { build: "nuxt build" },
  }),
  vinext: evidence({
    files: ["vite.config.ts", "turbo.json"],
    dependencies: { vinext: "^1.0.0", vite: "^8", turbo: "^2.0.0" },
    configTexts: { "vite.config.ts": 'import vinext from "vinext";' },
  }),
  remix: evidence({
    dependencies: { "@remix-run/dev": "^2.0.0", webpack: "^5.0.0" },
  }),
  angular: evidence({
    files: ["angular.json", "nx.json"],
    dependencies: { "@angular/core": "^19.0.0" },
  }),
  astro: evidence({
    files: ["astro.config.mjs"],
    dependencies: { astro: "^5.0.0", vite: "^8" },
  }),
  svelte: evidence({
    files: ["svelte.config.js"],
    dependencies: { "@sveltejs/kit": "^2.0.0", vite: "^8" },
  }),
  qwik: evidence({
    dependencies: { "@builder.io/qwik-city": "^1.0.0", vite: "^8" },
  }),
  solid: evidence({
    dependencies: { "@solidjs/start": "^1.0.0", vite: "^8" },
  }),
  scons: evidence({
    files: ["SConstruct"],
    scripts: { check: "scons check", lint: "scons lint" },
  }),
};

describe("builder registry", () => {
  test("priorities sorted, kinds unique, full inventory", () => {
    const priorities = BUILDER_HANDLERS.map((h) => h.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
    expect(new Set(BUILDER_HANDLERS.map((h) => h.kind)).size).toBe(
      BUILDER_HANDLERS.length,
    );
    expect(BUILDER_HANDLERS.length).toBe(28);
  });

  test("each lab motor detects, specific before generic vite", () => {
    expect(detectBuilderState(LABS.tanstack)?.kind).toBe("nitro");
    expect(detectBuilderState(LABS.html)?.kind).toBe("html");
    expect(detectBuilderState(LABS["vue-nuxt"])?.kind).toBe("nuxt");
    expect(detectBuilderState(LABS.vinext)?.kind).toBe("vinext");
    expect(detectBuilderState(LABS.remix)?.kind).toBe("remix");
    expect(detectBuilderState(LABS.angular)?.kind).toBe("angular");
    expect(detectBuilderState(LABS.astro)?.kind).toBe("astro");
    expect(detectBuilderState(LABS.svelte)?.kind).toBe("sveltekit");
    expect(detectBuilderState(LABS.qwik)?.kind).toBe("qwik");
    expect(detectBuilderState(LABS.solid)?.kind).toBe("solid");
    expect(detectBuilderState(LABS.scons)?.kind).toBe("scons");
  });

  test("extract/emit plan with honest proven flag", () => {
    const nitro = detectBuilderState(LABS.tanstack);
    expect(nitro.proven).toBe(true);
    expect(nitro.outputDirs).toContain(".output");
    const plan = builderHandlerFor(LABS.tanstack).emit(nitro);
    expect(plan.steps.join(" ")).toContain(".output");

    const nuxt = detectBuilderState(LABS["vue-nuxt"]);
    expect(nuxt.proven).toBe(false);
    expect(nuxt.limitations.length).toBeGreaterThan(0);

    const remix = detectBuilderState(LABS.remix);
    expect(remix.bundler).toBe("webpack");
  });

  test("transversal engines detect by deps/config", () => {
    const cases = [
      ["hono", { dependencies: { hono: "^4.0.0" } }],
      ["express", { dependencies: { express: "^4.0.0" } }],
      ["fastify", { dependencies: { fastify: "^5.0.0" } }],
      ["deno", { files: ["deno.json"] }],
      ["lerna", { files: ["lerna.json"] }],
      ["esbuild", { dependencies: { esbuild: "^0.25.0" } }],
      ["parcel", { dependencies: { parcel: "^2.0.0" } }],
      ["rollup", { dependencies: { rollup: "^4.0.0" } }],
      ["rolldown", { dependencies: { rolldown: "^1.0.0" } }],
      ["cloudflare-workers", { files: ["wrangler.toml"] }],
      ["rspack", { dependencies: { "@rspack/core": "^1.0.0" } }],
      ["webpack", { dependencies: { webpack: "^5.0.0" } }],
      ["nx", { files: ["nx.json"] }],
      ["turborepo", { files: ["turbo.json"] }],
      ["next", { dependencies: { next: "^15.0.0" } }],
      ["vite", { dependencies: { vite: "^8" } }],
    ];
    for (const [kind, fixture] of cases) {
      const handler = BUILDER_HANDLERS.find((h) => h.kind === kind);
      expect(handler, kind).toBeDefined();
      expect(handler.detect(evidence(fixture)), kind).toBe(true);
      const state = handler.extract(evidence(fixture));
      expect(state.kind).toBe(kind);
      expect(handler.emit(state).kind).toBe(kind);
    }
  });
});
