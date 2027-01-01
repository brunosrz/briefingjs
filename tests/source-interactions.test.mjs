import { expect, test } from "bun:test";
import { analyzeSource } from "../src/parser/source.ts";

test("JSX preserva o elemento, a prop e o handler em vez de inferir ação pelo texto", () => {
  const file = "/app/page.tsx";
  const source = `function Page(){ const toggle=()=>{}; return <div><button onClick={toggle}>Idioma</button><Widget onChange={(value)=>save(value)} onSelect={getHandler()} /></div> }`;
  const result = analyzeSource(file, source);
  expect(result.ok).toBe(true);
  const button = result.markup.find(
    (node) => node.kind === "element" && node.tag === "button",
  );
  const widget = result.markup.find(
    (node) => node.kind === "element" && node.tag === "Widget",
  );
  expect(result.eventBindings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "jsx-prop",
        name: "onClick",
        element: button.id,
        handler: expect.objectContaining({ kind: "reference", name: "toggle" }),
      }),
      expect.objectContaining({
        kind: "jsx-prop",
        name: "onChange",
        element: widget.id,
        handler: expect.objectContaining({ kind: "inline" }),
      }),
      expect.objectContaining({
        kind: "jsx-prop",
        name: "onSelect",
        element: widget.id,
        handler: expect.objectContaining({ kind: "dynamic" }),
      }),
    ]),
  );
  expect(result.eventBindings).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ action: "change-language" }),
    ]),
  );
});

test("addEventListener conserva receptor, evento e função, inclusive argumentos dinâmicos", () => {
  const source = `function setup(button,eventName){button.addEventListener('click', toggle); button.addEventListener(eventName, () => save());}`;
  const result = analyzeSource("/app/main.js", source);
  expect(result.ok).toBe(true);
  expect(result.eventBindings).toEqual([
    expect.objectContaining({
      kind: "listener-call",
      receiver: expect.objectContaining({ text: "button" }),
      event: expect.objectContaining({
        kind: "literal",
        value: "click",
        origin: expect.objectContaining({ file: "/app/main.js" }),
      }),
      handler: expect.objectContaining({ kind: "reference", name: "toggle" }),
    }),
    expect.objectContaining({
      kind: "listener-call",
      event: expect.objectContaining({ kind: "dynamic" }),
      handler: expect.objectContaining({ kind: "inline" }),
    }),
  ]);
});

test("texto, string literal e propriedade normal não criam evento inventado", () => {
  const result = analyzeSource(
    "/app/page.tsx",
    `function Page(){return <button title="onClick" data-event="click">Trocar tema</button>}`,
  );
  expect(result.ok).toBe(true);
  expect(result.eventBindings).toEqual([]);
});
