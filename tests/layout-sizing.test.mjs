import { describe, expect, test } from "bun:test";
import { deriveAxisSizing } from "../src/core/layout-sizing.ts";

function node(tag, styles = {}, children = []) {
  return { tag, classes: [], styles, children };
}

describe("issue 55 bloco 5: hug/fill/fixed por eixo", () => {
  test("fill na largura e hug na altura nao vira hug nos dois", () => {
    const sizing = deriveAxisSizing(
      node("section", { display: "block" }),
      node("main", { display: "block" }),
    );
    expect(sizing.width).toBe("fill");
    expect(sizing.height).toBe("hug");
  });

  test("altura fixa com largura fill nao abraça a altura", () => {
    const sizing = deriveAxisSizing(
      node("div", {
        display: "block",
        "min-height": "420px",
        "max-height": "420px",
      }),
      node("main", { display: "block" }),
    );
    expect(sizing.width).toBe("fill");
    expect(sizing.height).toBe("fixed");
  });

  test("item flex row: grow fill largura, stretch fill altura", () => {
    const parent = node("div", { display: "flex", "flex-direction": "row" });
    const grow = deriveAxisSizing(
      node("div", { display: "block", "flex-grow": "1" }),
      parent,
    );
    expect(grow.width).toBe("fill");
    expect(grow.height).toBe("fill");
    const plain = deriveAxisSizing(
      node("button", { display: "block", "align-self": "flex-start" }),
      parent,
    );
    expect(plain.width).toBe("hug");
    expect(plain.height).toBe("hug");
  });

  test("item flex column: stretch fill largura, hug altura", () => {
    const parent = node("div", {
      display: "flex",
      "flex-direction": "column",
    });
    const sizing = deriveAxisSizing(node("div", { display: "block" }), parent);
    expect(sizing.width).toBe("fill");
    expect(sizing.height).toBe("hug");
  });

  test("inline abraça os dois eixos; absoluto e fixo", () => {
    expect(
      deriveAxisSizing(node("span", { display: "inline-block" })).width,
    ).toBe("hug");
    const absolute = deriveAxisSizing(
      node("div", { display: "block", position: "absolute" }),
    );
    expect(absolute).toEqual(
      expect.objectContaining({ width: "fixed", height: "fixed" }),
    );
  });

  test("basis fixa sem grow e fixed no eixo primario", () => {
    const parent = node("div", { display: "flex" });
    const sizing = deriveAxisSizing(
      node("aside", { display: "block", "flex-basis": "280px" }),
      parent,
    );
    expect(sizing.width).toBe("fixed");
  });
});
