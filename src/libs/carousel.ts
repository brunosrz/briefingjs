// Carousel handling (Embla in labs/tanstack, scroll-snap track in
// labs/html): slides are plain DOM, so capture keeps them; the
// handler extracts slide titles/text and the active index
// (capture enrichment or first non-clipped slide) and emits the
// original slides plus a selectable position indicator.

import type { CaptureNode } from "../core/model.js";
import type { CarouselSlide, CarouselState } from "../vtypes/libs.js";
import {
  attr,
  collectText,
  findAll,
  intAttr,
  libFrame,
  textNode,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

function slideNodes(node: CaptureNode): CaptureNode[] {
  const items = findAll(
    node,
    (candidate) =>
      candidate.classes.includes("carrossel-item") ||
      candidate.classes.includes("embla__slide"),
  );
  return items.length ? items : node.children;
}

function slideOf(node: CaptureNode): CarouselSlide {
  const heading = findAll(node, (candidate) =>
    /^h[1-6]$/.test(candidate.tag),
  )[0];
  return {
    title: heading ? collectText(heading) : "",
    text: collectText(node),
  };
}

export const carouselHandler: LibHandler<CarouselState> = {
  kind: "carousel",
  priority: 70,
  detect: (node) =>
    attr(node, "data-briefingjs-reconhecido") === "carrossel" ||
    node.classes.includes("carrossel-trilho") ||
    node.classes.includes("embla__container") ||
    node.id === "carrossel-trilho",
  extract: (node) => {
    const slides = slideNodes(node);
    const declared = intAttr(node, "data-briefingjs-lib-active-index");
    const firstVisible = slides.findIndex(
      (slide) => attr(slide, "data-briefingjs-clipped") !== "true",
    );
    return {
      kind: "carousel",
      slides: slides.map(slideOf),
      activeIndex: declared ?? Math.max(firstVisible, 0),
    };
  },
  emit: (node, state) => {
    const originals = slideNodes(node).map((slide, index) => ({
      ...slide,
      classes: [
        ...slide.classes,
        ...(index === state.activeIndex ? ["lib-carousel-active"] : []),
      ],
      attributes: {
        ...slide.attributes,
        "data-briefingjs-lib-slide": String(index),
      },
    }));
    const indicator = textNode(
      "p",
      "lib-carousel-indicator",
      `${Math.min(state.activeIndex + 1, Math.max(state.slides.length, 1))} / ${state.slides.length}`,
      { "font-size": "12px", "text-align": "center" },
    );
    return libFrame(node, "carousel", [], [...originals, indicator], {
      "data-briefingjs-lib-active-index": String(state.activeIndex),
    });
  },
};
