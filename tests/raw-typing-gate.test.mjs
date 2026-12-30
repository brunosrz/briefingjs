import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directories = [];
afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function checkSource(source) {
  const directory = mkdtempSync(join(tmpdir(), "briefingjs-typing-"));
  directories.push(directory);
  const file = join(directory, "fixture.ts");
  writeFileSync(file, source);
  return spawnSync("node", ["tools/check-raw-typing.mjs", file], {
    encoding: "utf8",
  });
}

describe("gate de tipagem extrema", () => {
  test("rejeita tipo cru", () => {
    const forbidden = ["a", "n", "y"].join("");
    const result = checkSource(`export const value: ${forbidden} = 1;\n`);
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain(forbidden);
  });
  test("aceita valor de domínio tipado", () => {
    const result = checkSource('export const value: string = "ok";\n');
    expect(result.status).toBe(0);
  });
});
