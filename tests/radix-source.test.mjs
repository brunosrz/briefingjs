import { expect, test } from "bun:test";
import { analyzeRadixEntry } from "../src/libs/radix-source.ts";

const file = "/deps/index.mjs";
test("rastreia aliases públicos até a mesma declaração sem executar a biblioteca", () => {
  const source = `globalThis.shouldNeverRun = true;
  var Dialog = makeDialog(); var DialogTrigger = makeTrigger();
  export { Dialog, Dialog as Root, DialogTrigger as Trigger };`;
  const result = analyzeRadixEntry(file, source, ["Root", "Dialog", "Trigger"]);
  expect(result.ok).toBe(true);
  expect(
    result.exports.map((entry) => [entry.name, entry.definition.symbol]),
  ).toEqual([
    ["Root", "Dialog"],
    ["Dialog", "Dialog"],
    ["Trigger", "DialogTrigger"],
  ]);
  expect(result.exports[0].definition).toEqual(result.exports[1].definition);
  expect(
    source.slice(
      result.exports[0].definition.start,
      result.exports[0].definition.start + 6,
    ),
  ).toBe("Dialog");
  expect(globalThis.shouldNeverRun).toBeUndefined();
});

test("não inventa declaração para reexport, export ausente ou ambíguo", () => {
  expect(
    analyzeRadixEntry(file, `export { Root } from './elsewhere.js'`, ["Root"]),
  ).toMatchObject({ ok: false, code: "RADIX_EXPORT_UNRESOLVED" });
  expect(
    analyzeRadixEntry(file, `var A = 1; export { A };`, ["Root"]),
  ).toMatchObject({ ok: false, code: "RADIX_EXPORT_UNRESOLVED" });
  expect(
    analyzeRadixEntry(
      file,
      `var A = 1; var B = 2; export { A as Root, B as Root };`,
      ["Root"],
    ),
  ).toMatchObject({ ok: false, code: "RADIX_EXPORT_AMBIGUOUS" });
  expect(analyzeRadixEntry(file, `var A = ;`, ["A"])).toMatchObject({
    ok: false,
    code: "RADIX_SOURCE_INVALID",
  });
});
