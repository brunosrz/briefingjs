// Equivalência de captura: o extrator do nitro guardava
// filter/backdrop-filter/clip-path/blend/animação completa e
// layout/texto (justify-items, text-overflow...) numa lista extra
// própria, mas a cascata sem navegador (computeStyles) e o
// extrator de capture/browser.ts usavam só CSS_PROPERTIES — sem
// navegador, o vidro (backdrop blur 16px/6px dos labs), o
// text-overflow: ellipsis e o alinhamento sumiam em silêncio, e o
// gate fig.effects nem tinha o que cobrar. Lista única:
// CSS_PROPERTIES é a fonte dos três caminhos.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CSS_PROPERTIES, computeStyles, parseCss } from "../src/core/css.ts";

const EXTRAS = [
  "filter",
  "backdrop-filter",
  "-webkit-backdrop-filter",
  "clip-path",
  "mix-blend-mode",
  "background-blend-mode",
  "animation-delay",
  "animation-direction",
  "animation-fill-mode",
  "animation-iteration-count",
  "animation-play-state",
  "transition-delay",
  "justify-items",
  "align-content",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "overflow-wrap",
  "word-break",
  "text-overflow",
  "object-position",
];

describe("capture properties equivalence", () => {
  test("CSS_PROPERTIES cobre os extras dos extratores", () => {
    for (const property of EXTRAS) expect(CSS_PROPERTIES).toContain(property);
    expect(new Set(CSS_PROPERTIES).size).toBe(CSS_PROPERTIES.length);
  });

  test("cascata sem navegador guarda vidro, ellipsis e alinhamento", () => {
    const rules = parseCss(`
      .cabecalho { backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); }
      .titulo { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .grade { display: grid; justify-items: center; align-content: center; }
      .foto { filter: blur(2px); object-fit: cover; object-position: top; }
    `);
    const stylesOf = (className) =>
      computeStyles(
        { tag: "div", classes: [className], attributes: {} },
        rules,
        {},
        {},
        {},
      );
    expect(stylesOf("cabecalho")["backdrop-filter"]).toBe("blur(16px)");
    expect(stylesOf("titulo")["text-overflow"]).toBe("ellipsis");
    expect(stylesOf("grade")["justify-items"]).toBe("center");
    expect(stylesOf("grade")["align-content"]).toBe("center");
    expect(stylesOf("foto").filter).toBe("blur(2px)");
    expect(stylesOf("foto")["object-position"]).toBe("top");
  });

  test("overflow-wrap e word-break herdam como no computed", () => {
    const styles = computeStyles(
      { tag: "p", classes: [], attributes: {} },
      [],
      {},
      {},
      { "overflow-wrap": "anywhere", "word-break": "break-all" },
    );
    expect(styles["overflow-wrap"]).toBe("anywhere");
    expect(styles["word-break"]).toBe("break-all");
  });

  test("extratores não mantêm lista extra divergente", () => {
    const browser = readFileSync("src/capture/browser.ts", "utf8");
    const nitro = readFileSync("src/builders/nitro.ts", "utf8");
    expect(browser).not.toContain("EXTRA_PROPERTIES");
    // A lista de props do scriptExtrator é só a fonte única.
    const props = nitro.match(/const props = \[([\s\S]*?)\];/)?.[1] ?? "";
    expect(props).toContain("...CSS_PROPERTIES");
    expect(props).not.toContain('"backdrop-filter"');
    expect(props).not.toContain('"text-overflow"');
  });
});
