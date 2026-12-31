import { expect, test } from "bun:test";
import { analyzeHtml } from "../src/parser/html.ts";

test("HTML de origem preserva hierarquia, texto decodificado, atributos e posição", () => {
  const source =
    '<!doctype html><html><body><main class="card"><p>Oi &amp; tchau</p><img src="foto.png" alt="Olá"></main></body></html>';
  const result = analyzeHtml("/app/index.html", source);
  const main = result.nodes.find(
    (node) => node.kind === "element" && node.tag === "main",
  );
  const p = result.nodes.find(
    (node) => node.kind === "element" && node.tag === "p",
  );
  const text = result.nodes.find(
    (node) => node.kind === "text" && node.value === "Oi & tchau",
  );
  const img = result.nodes.find(
    (node) => node.kind === "element" && node.tag === "img",
  );
  expect(p.parent).toBe(main.id);
  expect(text.parent).toBe(p.id);
  expect(source.slice(text.origin.start, text.origin.end)).toBe(
    "Oi &amp; tchau",
  );
  expect(main.attributes).toEqual([
    expect.objectContaining({
      name: "class",
      value: "card",
      origin: expect.objectContaining({ file: "/app/index.html" }),
    }),
  ]);
  expect(img.attributes.map((item) => [item.name, item.value])).toEqual([
    ["src", "foto.png"],
    ["alt", "Olá"],
  ]);
  expect(result.nodes.map((node) => node.id)).toEqual(
    analyzeHtml("/app/index.html", source).nodes.map((node) => node.id),
  );
});

test("identifica nós implícitos do parser e preserva conteúdo inerte de template", () => {
  const result = analyzeHtml(
    "/app/index.html",
    "<table><tr><td>A</td></tr></table><template><button>B</button></template>",
  );
  const tbody = result.nodes.find(
    (node) => node.kind === "element" && node.tag === "tbody",
  );
  const template = result.nodes.find(
    (node) => node.kind === "element" && node.tag === "template",
  );
  const button = result.nodes.find(
    (node) => node.kind === "element" && node.tag === "button",
  );
  expect(tbody.origin).toBeNull();
  expect(button.parent).toBe(template.id);
  expect(button.inert).toBe(true);
});

test("mantém erros de parse com origem sem executar scripts ou baixar conteúdo", () => {
  const result = analyzeHtml(
    "/app/index.html",
    '<!doctype html><div a="1" a="2"><script>throw new Error("não executar")</script></div>',
  );
  expect(result.errors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "duplicate-attribute",
        origin: expect.objectContaining({ file: "/app/index.html" }),
      }),
    ]),
  );
  expect(
    result.nodes.some(
      (node) => node.kind === "text" && node.value.includes("não executar"),
    ),
  ).toBe(true);
});
