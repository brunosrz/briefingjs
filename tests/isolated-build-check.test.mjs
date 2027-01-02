import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temporary = [];
afterEach(() => {
  for (const path of temporary.splice(0))
    rmSync(path, { recursive: true, force: true });
});

test("build-check não executa CLI antiga quando a compilação isolada não contém CLI", () => {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-build-check-"));
  temporary.push(root);
  const tools = join(root, "tools");
  const stale = join(root, "dist/src/cli");
  const fresh = join(root, "fresh");
  mkdirSync(tools, { recursive: true });
  mkdirSync(stale, { recursive: true });
  mkdirSync(fresh, { recursive: true });
  writeFileSync(
    join(tools, "validate-proof.mjs"),
    readFileSync("tools/validate-proof.mjs"),
  );
  const sentinel = join(root, "stale-executed");
  writeFileSync(
    join(stale, "index.js"),
    `require("node:fs").writeFileSync(${JSON.stringify(sentinel)}, "bad")`,
  );
  const result = spawnSync(
    "node",
    [join(tools, "validate-proof.mjs"), "html"],
    {
      encoding: "utf8",
      env: { ...process.env, BRIEFINGJS_BUILD_DIR: fresh },
    },
  );
  expect(result.status).not.toBe(0);
  expect(result.stdout + result.stderr).toContain("CLI compilada ausente");
  expect(existsSync(sentinel)).toBe(false);
});

test("build-check executa a CLI presente na compilação isolada", () => {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-build-check-"));
  temporary.push(root);
  const tools = join(root, "tools");
  const fresh = join(root, "fresh");
  mkdirSync(tools, { recursive: true });
  mkdirSync(join(fresh, "src/cli"), { recursive: true });
  writeFileSync(
    join(tools, "validate-proof.mjs"),
    readFileSync("tools/validate-proof.mjs"),
  );
  const sentinel = join(root, "fresh-executed");
  writeFileSync(
    join(fresh, "src/cli/index.js"),
    `require("node:fs").writeFileSync(${JSON.stringify(sentinel)}, "ok")`,
  );
  const result = spawnSync(
    "node",
    [join(tools, "validate-proof.mjs"), "html"],
    {
      encoding: "utf8",
      env: { ...process.env, BRIEFINGJS_BUILD_DIR: fresh },
    },
  );
  expect(existsSync(sentinel)).toBe(true);
  expect(result.status).not.toBe(0);
  expect(result.stdout + result.stderr).toContain("artifact ausente");
});
