import { afterEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeHtml } from "../src/parser/html.ts";
import { analyzeHtmlStyles } from "../src/parser/html-styles.ts";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "briefing-html-css-"));
  dirs.push(root);
  mkdirSync(join(root, "css"));
  return root;
}

test("lê CSS local e imports com origem sem perder query do link", () => {
  const root = fixture(),
    file = join(root, "index.html");
  writeFileSync(
    join(root, "css", "main.css"),
    '@import "nested.css"; :root { --brand: blue; }',
  );
  writeFileSync(
    join(root, "css", "nested.css"),
    ".box { color: var(--brand); }",
  );
  const html = analyzeHtml(
    file,
    '<!doctype html><link rel="stylesheet" href="css/main.css?v=1">',
  );
  const result = analyzeHtmlStyles(root, html);
  expect(result.links).toEqual([
    expect.objectContaining({
      href: "css/main.css?v=1",
      file: join(root, "css", "main.css"),
    }),
  ]);
  expect(result.graph.ok).toBe(true);
  expect(result.graph.stylesheets.map((item) => item.file)).toEqual([
    join(root, "css", "main.css"),
    join(root, "css", "nested.css"),
  ]);
});

test("não busca rede, não segue symlink externo e não interpreta base como caminho local", () => {
  const root = fixture(),
    outside = fixture();
  writeFileSync(join(outside, "css", "secret.css"), "body{color:red}");
  symlinkSync(
    join(outside, "css", "secret.css"),
    join(root, "css", "escape.css"),
  );
  const html = analyzeHtml(
    join(root, "index.html"),
    '<!doctype html><link rel="stylesheet" href="https://example.com/a.css"><link rel="stylesheet" href="css/escape.css">',
  );
  const result = analyzeHtmlStyles(root, html);
  expect(result.links).toHaveLength(0);
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "HTML_STYLESHEET_EXTERNAL" }),
      expect.objectContaining({ code: "HTML_STYLESHEET_OUTSIDE_PROJECT" }),
    ]),
  );
  const withBase = analyzeHtml(
    join(root, "index.html"),
    '<!doctype html><base href="/assets/"><link rel="stylesheet" href="css/file.css">',
  );
  expect(analyzeHtmlStyles(root, withBase).limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "HTML_BASE_URL_UNRESOLVED" }),
    ]),
  );
});
