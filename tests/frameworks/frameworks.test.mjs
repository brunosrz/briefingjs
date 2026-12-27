// Framework handlers: registry priority + detect/extract/emit
// per framework, fixtures faithful to each lab (real deps for
// html/tanstack/vue-nuxt, planned stack for placeholders).
import { describe, expect, test } from "bun:test";
import {
  detectFramework,
  FRAMEWORK_HANDLERS,
  frameworkHandlerFor,
} from "../../src/frameworks/index.ts";

const evidence = (extra = {}) => ({
  files: [],
  dependencies: {},
  scripts: {},
  configTexts: {},
  ...extra,
});

const LABS = {
  html: evidence({
    files: ["index.html", "js/main.js"],
    dependencies: { lit: "^3.0.0", "monaco-editor": "^0.58.0" },
  }),
  tanstack: evidence({
    files: [
      "vite.config.ts",
      "src/routes/index.tsx",
      "src/routes/playground.tsx",
      "src/routeTree.gen.ts",
      "src/components/editor.tsx",
    ],
    dependencies: {
      react: "^19.0.0",
      "@tanstack/react-start": "^1.0.0",
      "@tanstack/react-router": "^1.0.0",
      nitro: "^3.0.0",
      vite: "^8",
    },
  }),
  "vue-nuxt": evidence({
    files: ["package.json"],
    dependencies: { nuxt: "^4.0.0", vue: "^3.5.0", pinia: "^3.0.0" },
    scripts: { build: "nuxt build" },
  }),
  vinext: evidence({
    files: ["app/page.tsx", "app/about/page.tsx", "vite.config.ts"],
    dependencies: { vinext: "^1.0.0", react: "^19.0.0", next: "^15.0.0" },
    configTexts: { "vite.config.ts": 'import vinext from "vinext";' },
  }),
  remix: evidence({
    files: ["app/routes/_index.tsx", "app/routes/about.tsx"],
    dependencies: { "@remix-run/react": "^2.0.0", react: "^19.0.0" },
  }),
  angular: evidence({
    files: ["angular.json", "src/app/app.component.ts"],
    dependencies: { "@angular/core": "^19.0.0" },
  }),
  astro: evidence({
    files: ["astro.config.mjs", "src/pages/index.astro"],
    dependencies: { astro: "^5.0.0", react: "^19.0.0", vue: "^3.5.0" },
  }),
  qwik: evidence({
    files: ["src/routes/index.tsx"],
    dependencies: { "@builder.io/qwik": "^1.0.0" },
  }),
  solid: evidence({
    files: ["src/routes/index.tsx"],
    dependencies: { "solid-js": "^1.0.0", "@solidjs/start": "^1.0.0" },
  }),
  svelte: evidence({
    files: ["svelte.config.js", "src/routes/+page.svelte"],
    dependencies: { svelte: "^5.0.0", "@sveltejs/kit": "^2.0.0" },
  }),
};

describe("framework registry", () => {
  test("priorities declared, sorted, kinds unique", () => {
    const priorities = FRAMEWORK_HANDLERS.map((h) => h.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
    expect(new Set(FRAMEWORK_HANDLERS.map((h) => h.kind)).size).toBe(
      FRAMEWORK_HANDLERS.length,
    );
    expect(FRAMEWORK_HANDLERS.length).toBe(14);
  });

  test("each lab detects its framework, meta before base", () => {
    expect(detectFramework(LABS.tanstack)?.kind).toBe("tanstack-start");
    expect(detectFramework(LABS["vue-nuxt"])?.kind).toBe("nuxt");
    expect(detectFramework(LABS.vinext)?.kind).toBe("vinext");
    expect(detectFramework(LABS.remix)?.kind).toBe("remix");
    expect(detectFramework(LABS.angular)?.kind).toBe("angular");
    expect(detectFramework(LABS.astro)?.kind).toBe("astro");
    expect(detectFramework(LABS.qwik)?.kind).toBe("qwik");
    expect(detectFramework(LABS.solid)?.kind).toBe("solid");
    expect(detectFramework(LABS.svelte)?.kind).toBe("svelte");
    // html lab also has Lit: lit handler outranks vanilla html,
    // both are registered and html is the fallback.
    expect(frameworkHandlerFor(LABS.html)?.kind).toBe("lit");
    expect(detectFramework(evidence({ files: ["index.html"] }))?.kind).toBe(
      "html",
    );
  });

  test("extract routes/components and emit structure frame", () => {
    const tanstack = detectFramework(LABS.tanstack);
    expect(tanstack.routes.map((r) => r.path)).toContain("/playground");
    expect(tanstack.components).toContain("editor.tsx");
    const handler = frameworkHandlerFor(LABS.tanstack);
    const frame = handler.emit(tanstack);
    expect(frame.attributes["data-briefing-framework"]).toBe("tanstack-start");
    expect(JSON.stringify(frame)).toContain("/playground");

    const vinext = detectFramework(LABS.vinext);
    expect(vinext.router).toBe("app");
    expect(vinext.routes.map((r) => r.path)).toEqual(["/", "/about"]);

    const astro = detectFramework(LABS.astro);
    expect(astro.islands).toEqual(["react", "vue"]);
  });

  test("every handler detect/extract/emit round-trips its kind", () => {
    for (const handler of FRAMEWORK_HANDLERS) {
      const fixture = Object.values(LABS).find((lab) => handler.detect(lab));
      if (!fixture) continue;
      const state = handler.extract(fixture);
      expect(state.kind).toBe(handler.kind);
      expect(handler.emit(state).attributes["data-briefing-framework"]).toBe(
        handler.kind,
      );
    }
  });
});
