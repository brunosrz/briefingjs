import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const expectError = `@ts-expect${"-error"}`;

function runGate(content, name = "sample.ts") {
  const dir = mkdtempSync(join(tmpdir(), "bjs-typing-"));
  const file = join(dir, name);
  writeFileSync(file, content);
  return spawnSync("node", [join(root, "tools/check-raw-typing.mjs"), file], {
    cwd: root,
    encoding: "utf8",
  });
}

describe("tipagem extrema: gate de tipagem crua", () => {
  test.each([
    ["any explicito", "export const x: " + "any = 1;\n"],
    ["object cru", "export const x: " + "object = {};\n"],
    ["Record cru", "export type X = Record<string, " + "unknown>;\n"],
    ["alias disfarcado", "export type X = Record<string, " + "JsonValue>;\n"],
    ["alias Obj", "export type " + "Obj = { a: string };\n"],
    ["cast cru", "export const x = 1 as " + "unknown;\n"],
  ])("negativo: %s reprova no gate", (_name, content) => {
    expect(runGate(content).status).not.toBe(0);
  });

  test("tipo de dominio nomeado passa no gate", () => {
    const result = runGate(
      "export interface Token { name: string; value: string }\nexport const t: Token = { name: 'a', value: 'b' };\n",
    );
    expect(result.status).toBe(0);
  });

  test("testes de tipo do modelo novo compilam com tsc strict", () => {
    const result = spawnSync(
      "./node_modules/.bin/tsc",
      [
        "--ignoreConfig",
        "--noEmit",
        "--strict",
        "--exactOptionalPropertyTypes",
        "--noUncheckedIndexedAccess",
        "--module",
        "NodeNext",
        "--moduleResolution",
        "NodeNext",
        "--target",
        "ES2022",
        join(root, "tests/types/model.test-d.ts"),
      ],
      { cwd: root, encoding: "utf8" },
    );
    if (result.status !== 0) {
      throw new Error(
        `vermelho TDD: tipos do modelo novo ausentes/invalidos\n${result.stdout}${result.stderr}`,
      );
    }
    expect(result.status).toBe(0);
  });

  test("negativo: diretiva de supressao fora do arquivo de tipos reprova", () => {
    expect(
      runGate(`${expectError}\nexport const x: string = 1;\n`).status,
    ).not.toBe(0);
  });
});
