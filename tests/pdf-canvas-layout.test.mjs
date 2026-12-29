// Layout do miolo PDF/Jogo (Bruno, 2026-12-29, prints do Figma
// real): a pagina do PDF nascia encostada a esquerda em cima e a
// toolbar (Anterior/Pagina/Proxima/Zoom) era um <pre> em 0,0
// coberto pela imagem; a meta do canvas da Cobrinha nascia no
// topo sobre o tabuleiro. Causa: o colapso do reconhecido perde
// a geometria interna e os filhos sinteticos do handler nasciam
// sem rect, caindo no padding do pai (0,0).

import { describe, test } from "bun:test";
import assert from "node:assert/strict";

const pdfNode = (attributes = {}) => ({
  tag: "div",
  classes: ["pdf-corpo", "controles-visiveis"],
  styles: { position: "relative", overflow: "hidden" },
  rect: { x: 100, y: 200, width: 1090, height: 560 },
  attributes: {
    "data-briefingjs-reconhecido": "pdf",
    "data-briefingjs-lib-page": "1",
    "data-briefingjs-lib-total-pages": "4",
    ...attributes,
  },
  text: "Anterior\nPágina 1 de 4\nPróxima\nZoom −\nZoom +",
  image: {
    src: "canvas:pdf",
    kind: "png",
    width: 628,
    height: 508,
    data: "iVBORw0KGgo=",
  },
  children: [],
});

describe("pdf: pagina centralizada e toolbar flutuante visivel", () => {
  test("sem geometria capturada, pagina centra e toolbar flutua embaixo no centro", async () => {
    const { pdfHandler } = await import("../src/libs/pdf.ts");
    const emitted = pdfHandler.emit(pdfNode(), pdfHandler.extract(pdfNode()));
    const page = emitted.children.find((child) => child.tag === "img");
    assert.ok(page?.rect, "pagina sem rect");
    // Centrada no corpo 1090x560: (1090-628)/2=231, (560-508)/2=26.
    assert.equal(Math.round(page.rect.x - 100), 231);
    assert.equal(Math.round(page.rect.y - 200), 26);
    assert.equal(page.rect.width, 628);
    assert.equal(page.rect.height, 508);

    const controls = emitted.children.find((child) =>
      child.classes.includes("lib-pdf-controls"),
    );
    assert.ok(controls?.rect, "toolbar sem rect");
    assert.ok(!controls.hidden, "toolbar oculta");
    // Flutuante embaixo, centrada, dentro do corpo.
    const relX = controls.rect.x - 100;
    const relY = controls.rect.y - 200;
    assert.ok(relX > 0 && relX + controls.rect.width < 1090, "toolbar fora");
    assert.ok(
      Math.abs(relX + controls.rect.width / 2 - 545) <= 2,
      "toolbar nao centrada",
    );
    assert.ok(relY + controls.rect.height <= 560, "toolbar vazando embaixo");
    assert.ok(relY > 560 - 80, "toolbar nao esta embaixo");
    const labels = controls.children.map((child) => child.text);
    assert.deepEqual(labels, [
      "Anterior",
      "Página 1 de 4",
      "Próxima",
      "Zoom −",
      "Zoom +",
    ]);
    // Nenhum <pre> da toolbar sobrando em 0,0 coberto pela pagina.
    assert.ok(
      !emitted.children.some((child) => child.tag === "pre"),
      "pre da toolbar sobrou",
    );
  });

  test("geometria capturada manda: pagina e toolbar nos rects medidos", async () => {
    const { pdfHandler } = await import("../src/libs/pdf.ts");
    const node = pdfNode({
      "data-briefingjs-lib-page-rect": "240,10,610,493",
      "data-briefingjs-lib-controls-rect": "330,505,430,37",
      "data-briefingjs-lib-controls-visible": "true",
    });
    const emitted = pdfHandler.emit(node, pdfHandler.extract(node));
    const page = emitted.children.find((child) => child.tag === "img");
    assert.deepEqual(page.rect, { x: 340, y: 210, width: 610, height: 493 });
    const controls = emitted.children.find((child) =>
      child.classes.includes("lib-pdf-controls"),
    );
    assert.deepEqual(controls.rect, {
      x: 430,
      y: 705,
      width: 430,
      height: 37,
    });
  });
});

describe("pdf: toolbar estreita quebra em linhas", () => {
  test("mobile: rotulos nao espremem em caixa de poucos px", async () => {
    const { pdfHandler } = await import("../src/libs/pdf.ts");
    const node = pdfNode({
      "data-briefingjs-lib-controls-rect": "89,304,178,104",
      "data-briefingjs-lib-controls-visible": "true",
    });
    node.rect = { x: 17, y: 0, width: 356, height: 420 };
    const emitted = pdfHandler.emit(node, pdfHandler.extract(node));
    const controls = emitted.children.find((child) =>
      child.classes.includes("lib-pdf-controls"),
    );
    for (const item of controls.children) {
      assert.ok(
        item.rect.width >= 50,
        `${item.text} estreito ${item.rect.width}`,
      );
      assert.ok(
        item.rect.x + item.rect.width <=
          controls.rect.x + controls.rect.width + 1,
      );
      assert.ok(
        item.rect.y + item.rect.height <=
          controls.rect.y + controls.rect.height + 1,
      );
    }
    const rows = new Set(controls.children.map((c) => Math.round(c.rect.y)));
    assert.ok(rows.size >= 2, "toolbar mobile nao quebrou em linhas");
  });
});

describe("jogo: meta do canvas dentro do tabuleiro, sem corte", () => {
  test("meta nasce no rodape interno do canvas, largura contida", async () => {
    const { canvasHandler } = await import("../src/libs/canvas.ts");
    const node = {
      tag: "canvas",
      id: "jogo-canvas",
      classes: [],
      styles: { display: "block" },
      rect: { x: 503, y: 73, width: 560, height: 560 },
      attributes: {
        "data-briefingjs-reconhecido": "canvas",
        "aria-label": "Jogo da Cobrinha jogável",
        "data-briefingjs-lib-score": "3",
      },
      image: {
        src: "canvas:jogo",
        kind: "png",
        width: 558,
        height: 558,
        data: "iVBORw0KGgo=",
      },
      children: [],
    };
    const emitted = canvasHandler.emit(node, canvasHandler.extract(node));
    const bitmap = emitted.children.find((child) => child.tag === "img");
    assert.deepEqual(bitmap.rect, {
      x: 503,
      y: 73,
      width: 560,
      height: 560,
    });
    const meta = emitted.children.find((child) =>
      child.classes.includes("lib-canvas-meta"),
    );
    assert.ok(meta?.rect, "meta sem rect (nascia no topo em 0,0)");
    assert.ok(meta.rect.x >= 503, "meta vazando a esquerda");
    assert.ok(
      meta.rect.x + meta.rect.width <= 503 + 560,
      "meta cortada a direita",
    );
    assert.ok(
      meta.rect.y >= 73 + 560 - 32 && meta.rect.y + meta.rect.height <= 633,
      "meta fora do rodape interno",
    );
  });
});
