import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectBuilder, detectSite } from "../src/detect/detect.ts";
import { loadContract, requireApi } from "./helpers/contract.mjs";

const mod = await loadContract("../src/detect/project-detection.ts");

function project(pkg) {
  const root = mkdtempSync(join(tmpdir(), "bjs-detect-"));
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  return root;
}

describe("detect: framework, builder e libs", () => {
  test.each([
    ["tanstack-start", { dependencies: { "@tanstack/react-start": "1" } }],
    ["nextjs", { dependencies: { next: "15", react: "19" } }],
    ["nuxt", { dependencies: { nuxt: "3", vue: "3" } }],
    ["angular", { dependencies: { "@angular/core": "19" } }],
    ["svelte", { dependencies: { svelte: "5" } }],
    ["html", { dependencies: {} }],
  ])("detecta framework %s pelo package.json", (expected, pkg) => {
    const detectProject = requireApi(mod, "detectProject", "detect");
    expect(detectProject(project(pkg)).framework).toBe(expected);
  });

  test.each([
    ["nitro", { dependencies: { nitro: "3" } }],
    ["vite", { devDependencies: { vite: "6" } }],
    ["webpack", { devDependencies: { webpack: "5" } }],
    ["html", { dependencies: {} }],
  ])("detecta builder %s", (expected, pkg) => {
    expect(detectBuilder(project(pkg))).toBe(expected);
  });

  test("detecta libs visuais e nao-visuais com papel", () => {
    const detectProject = requireApi(mod, "detectProject", "detect");
    const found = detectProject(
      project({
        dependencies: {
          "monaco-editor": "1",
          "@xterm/xterm": "5",
          motion: "11",
          zod: "3",
          zustand: "5",
          recharts: "2",
        },
      }),
    );
    expect(found.libs.map((l) => l.kind)).toEqual(
      expect.arrayContaining([
        "monaco",
        "xterm",
        "motion",
        "zod",
        "zustand",
        "recharts",
      ]),
    );
    expect(found.libs.find((l) => l.kind === "zod").visual).toBe(false);
  });

  test("negativo: projeto sem package.json nao inventa framework", () => {
    const root = mkdtempSync(join(tmpdir(), "bjs-detect-"));
    expect(() => detectSite(root)).not.toThrow();
    const detectProject = requireApi(mod, "detectProject", "detect");
    expect(detectProject(root).framework).toBe("html");
    expect(detectProject(root).limitations.length).toBeGreaterThan(0);
  });

  test("negativo: dependencia desconhecida vira limitacao nomeada, nao handler inventado", () => {
    const detectProject = requireApi(mod, "detectProject", "detect");
    const found = detectProject(
      project({ dependencies: { "lib-que-nao-existe": "1" } }),
    );
    expect(found.libs).toEqual([]);
    expect(found.limitations.join(" ")).toContain("lib-que-nao-existe");
  });
});
