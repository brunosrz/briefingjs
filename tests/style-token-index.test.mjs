import { expect, test } from "bun:test";
import { buildStyleTokenIndex } from "../src/core/style-token-index.ts";
import { analyzeStylesheet } from "../src/parser/stylesheet.ts";

function sheet(file, source) {
  const analysis = analyzeStylesheet(file, source);
  if (!analysis.ok) throw Error("css");
  return { file, analysis };
}
test("liga referências aos nomes declarados preservando cada origem e contexto, sem resolver cascata", () => {
  const input = [
    sheet(
      "/base.css",
      `:root { --surface:#fff; --text:#fff; color:var(--text); } [data-theme=dark] { --surface:#111; }`,
    ),
    sheet(
      "/card.css",
      `.card { background:var(--surface); border-color:var(--missing, var(--text)); }`,
    ),
  ];
  const result = buildStyleTokenIndex(input);
  expect(result.coverage).toBe("source-syntax-only");
  expect(result.tokens.map((x) => [x.name, x.declarations.length])).toEqual([
    ["--surface", 2],
    ["--text", 1],
  ]);
  const surface = result.tokens[0];
  expect(surface.declarations.map((x) => x.context[0].selector)).toEqual([
    ":root",
    "[data-theme=dark]",
  ]);
  expect(
    result.references.map((x) => [x.name, x.status, x.declarations]),
  ).toEqual([
    ["--text", "scope-unresolved", 1],
    ["--surface", "scope-unresolved", 2],
    ["--missing", "not-in-source-index", 0],
    ["--text", "scope-unresolved", 1],
  ]);
  expect(result.references[2].origin.file).toBe("/card.css");
  expect(result.references[2].index).not.toBe(result.references[3].index);
});
test("nomes de propriedades customizadas são sensíveis a maiúsculas e strings não viram vínculos", () => {
  const input = [
    sheet(
      "/a.css",
      `:root { --Text:#fff; content:"var(--Text)"; color:var(--text); }`,
    ),
  ];
  const result = buildStyleTokenIndex(input);
  expect(result.references).toEqual([
    expect.objectContaining({
      name: "--text",
      status: "not-in-source-index",
      declarations: 0,
    }),
  ]);
});
test("referências repetidas mantêm cada ocorrência mesmo na mesma declaração", () => {
  const result = buildStyleTokenIndex([
    sheet("/a.css", `:root{--x:1px;} p{padding:var(--x) var(--x);}`),
  ]);
  expect(result.references.map((x) => [x.name, x.index])).toEqual([
    ["--x", 0],
    ["--x", 1],
  ]);
});
