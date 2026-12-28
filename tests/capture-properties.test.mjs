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

  test("shorthand transition/animation expande pros longhands capturados", () => {
    // Os labs declaram movimento só no shorthand (transition: em
    // 24 regras, animation: no cursor piscando); sem expandir, a
    // cascata sem navegador descartava tudo — o shorthand não está
    // em CSS_PROPERTIES — e o relatório de movimento saía vazio,
    // enquanto o caminho com navegador guarda os longhands.
    const rules = parseCss(`
      .btn { transition: transform 180ms ease, border-color 180ms ease 40ms, background 180ms cubic-bezier(0.2, 0, 0, 1); }
      .cursor { animation: piscar 1.15s steps(2, start) infinite; }
      .parado { transition: none; animation: none; }
      .volta { animation: surgir 0.6s ease-out 0.1s 2 alternate both paused; }
    `);
    const stylesOf = (className) =>
      computeStyles(
        { tag: "div", classes: [className], attributes: {} },
        rules,
        {},
        {},
        {},
      );
    const btn = stylesOf("btn");
    expect(btn["transition-property"]).toBe(
      "transform, border-color, background",
    );
    expect(btn["transition-duration"]).toBe("180ms, 180ms, 180ms");
    expect(btn["transition-delay"]).toBe("0s, 40ms, 0s");
    expect(btn["transition-timing-function"]).toBe(
      "ease, ease, cubic-bezier(0.2, 0, 0, 1)",
    );
    const cursor = stylesOf("cursor");
    expect(cursor["animation-name"]).toBe("piscar");
    expect(cursor["animation-duration"]).toBe("1.15s");
    expect(cursor["animation-timing-function"]).toBe("steps(2, start)");
    expect(cursor["animation-iteration-count"]).toBe("infinite");
    const parado = stylesOf("parado");
    expect(parado["transition-property"]).toBe("none");
    expect(parado["transition-duration"]).toBe("0s");
    expect(parado["animation-name"]).toBe("none");
    const volta = stylesOf("volta");
    expect(volta["animation-name"]).toBe("surgir");
    expect(volta["animation-delay"]).toBe("0.1s");
    expect(volta["animation-iteration-count"]).toBe("2");
    expect(volta["animation-direction"]).toBe("alternate");
    expect(volta["animation-fill-mode"]).toBe("both");
    expect(volta["animation-play-state"]).toBe("paused");
  });

  test("inset com calc() não parte no meio da função", () => {
    // O full-bleed do hero é `inset: 0 calc(50% - 50vw)`
    // (labs/html/css/geral.css, ::before/::after); partir por
    // espaço cru gerava right "calc(50%", bottom "-" e left
    // "50vw)" na cascata sem navegador, enquanto o computed do
    // navegador guarda os longhands inteiros.
    const rules = parseCss(`
      .hero::before { content: ""; position: absolute; inset: 0 calc(50% - 50vw); }
      .cheio { inset: 10px; }
      .tres { inset: 1px min(2px, 3vw) 4px; }
    `);
    const hero = computeStyles(
      { tag: "div", classes: ["hero"], attributes: {} },
      rules,
      {},
      {},
      {},
      {},
      "before",
    );
    expect(hero.top).toBe("0");
    expect(hero.right).toBe("calc(50% - 50vw)");
    expect(hero.bottom).toBe("0");
    expect(hero.left).toBe("calc(50% - 50vw)");
    const stylesOf = (className) =>
      computeStyles(
        { tag: "div", classes: [className], attributes: {} },
        rules,
        {},
        {},
        {},
      );
    expect(stylesOf("cheio").left).toBe("10px");
    expect(stylesOf("tres").right).toBe("min(2px, 3vw)");
    expect(stylesOf("tres").left).toBe("min(2px, 3vw)");
    expect(stylesOf("tres").bottom).toBe("4px");
  });

  test("shorthand de caixa expande e vence longhand anterior", () => {
    // margin/padding/gap/overflow/border-radius/place-items estão
    // em CSS_PROPERTIES junto dos longhands, e o computed do
    // navegador guarda os dois coerentes. Sem expandir na cascata,
    // longhand de regra anterior sobrevivia ao shorthand posterior
    // (margin-bottom: 99px com margin: 0 0 14px depois) e o
    // emissor, que prefere o longhand, pintava o valor velho.
    const rules = parseCss(`
      .a { margin-bottom: 99px; padding-top: 88px; column-gap: 77px;
           overflow-x: auto; border-top-left-radius: 66px;
           align-items: start; }
      .a { margin: 0 0 14px; padding: 16px 18px; gap: 8px 12px;
           overflow: hidden; border-radius: 7px 7px 0 0;
           place-items: center; }
      .b { margin: calc(1rem + 2px) auto; border-radius: 10px 20px / 30px; }
      .c { margin: 0; margin-bottom: 5px; gap: 4px; overflow: auto hidden; }
    `);
    const stylesOf = (className) =>
      computeStyles(
        { tag: "div", classes: [className], attributes: {} },
        rules,
        {},
        {},
        {},
      );
    const a = stylesOf("a");
    expect(a["margin-bottom"]).toBe("14px");
    expect(a["margin-top"]).toBe("0");
    expect(a["margin-left"]).toBe("0");
    expect(a["padding-top"]).toBe("16px");
    expect(a["padding-left"]).toBe("18px");
    expect(a["row-gap"]).toBe("8px");
    expect(a["column-gap"]).toBe("12px");
    expect(a["overflow-x"]).toBe("hidden");
    expect(a["overflow-y"]).toBe("hidden");
    expect(a["border-top-left-radius"]).toBe("7px");
    expect(a["border-bottom-right-radius"]).toBe("0");
    expect(a["align-items"]).toBe("center");
    expect(a["justify-items"]).toBe("center");
    // O shorthand continua capturado, como no computed.
    expect(a.margin).toBe("0 0 14px");
    const b = stylesOf("b");
    expect(b["margin-top"]).toBe("calc(1rem + 2px)");
    expect(b["margin-left"]).toBe("auto");
    expect(b["border-top-left-radius"]).toBe("10px 30px");
    expect(b["border-top-right-radius"]).toBe("20px 30px");
    const c = stylesOf("c");
    expect(c["margin-bottom"]).toBe("5px");
    expect(c["row-gap"]).toBe("4px");
    expect(c["column-gap"]).toBe("4px");
    expect(c["overflow-x"]).toBe("auto");
    expect(c["overflow-y"]).toBe("hidden");
  });

  test("shorthand border expande pros lados e vence longhand anterior", () => {
    // border/border-width/style/color expandiam só pro genérico;
    // o emissor e o gate fig.border preferem o longhand do lado,
    // então border-bottom de regra anterior sobrevivia a um
    // border posterior e border: 0 não apagava o lado declarado.
    // O computed do navegador guarda genérico e lados coerentes.
    const rules = parseCss(`
      .a { border-bottom: 2px solid red; }
      .a { border: 1px solid blue; }
      .b { border-top: 3px dashed red; border: 0; }
      .c { border-left-width: 9px; border-left-style: solid; border-left-color: red; }
      .c { border-width: 1px 2px; border-style: solid; border-color: blue; }
      .d { border: 1px solid blue; border-bottom: 2px dashed red; }
      .e { border-bottom: 2px solid red; border: solid green; }
    `);
    const stylesOf = (className) =>
      computeStyles(
        { tag: "div", classes: [className], attributes: {} },
        rules,
        {},
        {},
        {},
      );
    const a = stylesOf("a");
    expect(a["border-bottom-width"]).toBe("1px");
    expect(a["border-bottom-color"]).toBe("blue");
    expect(a["border-top-width"]).toBe("1px");
    const b = stylesOf("b");
    expect(b["border-top-width"]).toBe("0px");
    expect(b["border-top-style"]).toBe("none");
    const c = stylesOf("c");
    expect(c["border-left-width"]).toBe("2px");
    expect(c["border-left-color"]).toBe("blue");
    expect(c["border-top-width"]).toBe("1px");
    // Lado posterior continua vencendo o shorthand geral.
    const d = stylesOf("d");
    expect(d["border-bottom-width"]).toBe("2px");
    expect(d["border-bottom-style"]).toBe("dashed");
    expect(d["border-top-width"]).toBe("1px");
    // Largura omitida no shorthand volta ao padrão (medium).
    expect(stylesOf("e")["border-bottom-width"]).toBe("medium");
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
