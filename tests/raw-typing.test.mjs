// Raw-typing gate: aliases that hide a bag must fail, domain
// types must pass. Negative proof lives here, not in a chat log.
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function runGate(source) {
  const dir = mkdtempSync(join(tmpdir(), "raw-typing-"));
  const file = join(dir, "case.ts");
  writeFileSync(file, source);
  try {
    execFileSync("node", ["tools/check-raw-typing.mjs", file], {
      encoding: "utf8",
    });
    return 0;
  } catch (error) {
    return error.status ?? 1;
  }
}

describe("check-raw-typing alias gate", () => {
  test("Obj alias of Record fails", () => {
    expect(runGate("type " + "Obj = Record<string, string>;\n")).toBe(1);
  });
  test("alias of JsonObject fails", () => {
    expect(runGate("type Bag = " + "JsonObject;\n")).toBe(1);
  });
  test("alias of Record<string, JsonValue> fails", () => {
    expect(runGate("type Bag = Record<string, " + "JsonValue>;\n")).toBe(1);
  });
  test("interface extending JsonObject fails", () => {
    expect(runGate("interface Bag extends " + "JsonObject {}\n")).toBe(1);
  });
  test("domain interface passes", () => {
    expect(
      runGate(
        "interface NodeChange { guid?: { sessionID: number; localID: number }; name?: string }\n",
      ),
    ).toBe(0);
  });
});
