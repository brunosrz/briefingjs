import { expect, test } from "bun:test";
import { analyzeStylesheet } from "../src/parser/stylesheet.ts";

test("preserva tokens, modos, seletores e referências var sem deduplicar por valor", () => {
  const file = "/project/theme.css";
  const source = `:root { --surface: #fff; --text: #fff; color: var(--text); }\n[data-theme="dark"] { --surface: #111; }\n@media (max-width: 40rem) { .card { padding: var(--space, 1rem); } }`;
  const result = analyzeStylesheet(file, source);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("css");
  expect(
    result.declarations
      .filter((x) => x.property.startsWith("--"))
      .map((x) => [x.property, x.value]),
  ).toEqual([
    ["--surface", "#fff"],
    ["--text", "#fff"],
    ["--surface", "#111"],
  ]);
  const text = result.declarations.find((x) => x.property === "color");
  expect(text.references).toEqual(["--text"]);
  const padding = result.declarations.find((x) => x.property === "padding");
  expect(padding.references).toEqual(["--space"]);
  expect(padding.context).toEqual([
    expect.objectContaining({
      kind: "at-rule",
      name: "media",
      params: "(max-width: 40rem)",
    }),
    expect.objectContaining({ kind: "rule", selector: ".card" }),
  ]);
  for (const decl of result.declarations)
    expect(source.slice(decl.origin.start, decl.origin.end)).toContain(
      decl.property,
    );
});

test("interpreta import local e preserva condição sem acessar rede", () => {
  const result = analyzeStylesheet(
    "/project/main.css",
    `@import "./base.css" screen; @import url("./tokens.css") layer(theme); @import "tailwindcss";`,
  );
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("css");
  expect(result.imports).toEqual([
    expect.objectContaining({ specifier: "./base.css", conditions: "screen" }),
    expect.objectContaining({
      specifier: "./tokens.css",
      conditions: "layer(theme)",
    }),
    expect.objectContaining({ specifier: "tailwindcss", conditions: "" }),
  ]);
});

test("css inválido falha e var dentro de string não vira vínculo", () => {
  expect(analyzeStylesheet("/project/broken.css", "a { color: red;").ok).toBe(
    false,
  );
  const result = analyzeStylesheet(
    "/project/a.css",
    `p { content: "var(--fake)"; color: var(--real); }`,
  );
  if (!result.ok) throw new Error("css");
  expect(
    result.declarations.find((x) => x.property === "content").references,
  ).toEqual([]);
  expect(
    result.declarations.find((x) => x.property === "color").references,
  ).toEqual(["--real"]);
});

test("import CSS com valor inválido ou escape não resolvido não inventa caminho", () => {
  const result = analyzeStylesheet(
    "/project/a.css",
    String.raw`@import url(foo bar); @import "./f\6f.css";`,
  );
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("css");
  expect(result.imports.map((x) => x.specifier)).toEqual([null, null]);
});
