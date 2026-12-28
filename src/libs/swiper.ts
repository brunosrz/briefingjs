// Swiper handling (labs/vue-nuxt real dep): slides are DOM, the
// active index and loop mode are lib state the generic path
// loses. Emits original slides plus a position indicator,
// same shape as the Embla carousel handler.

import type { CarouselSlide, SwiperState } from "../vtypes/libs.js";
import {
  attr,
  collectText,
  findAll,
  intAttr,
  libFrame,
  textNode,
  titleOf,
} from "./common.js";
import type { LibHandler } from "./monaco.js";

export const swiperHandler: LibHandler<SwiperState> = {
  kind: "swiper",
  priority: 75,
  detect: (node) =>
    node.classes.includes("swiper") ||
    node.classes.includes("swiper-container") ||
    attr(node, "data-briefingjs-reconhecido") === "swiper",
  extract: (node) => {
    const slideNodes = findAll(node, (c) => c.classes.includes("swiper-slide"));
    const slides: CarouselSlide[] = slideNodes.map((slide) => ({
      title: titleOf(slide) ?? "",
      text: collectText(slide),
    }));
    const declared = intAttr(node, "data-briefingjs-lib-active-index");
    const active = slideNodes.findIndex((slide) =>
      slide.classes.includes("swiper-slide-active"),
    );
    return {
      kind: "swiper",
      slides,
      activeIndex: declared ?? Math.max(active, 0),
      loop:
        node.classes.includes("swiper-loop") ||
        attr(node, "data-briefingjs-lib-loop") === "true",
    };
  },
  emit: (node, state) =>
    libFrame(
      node,
      "swiper",
      [],
      [
        ...state.slides.map((slide, index) =>
          textNode(
            "p",
            index === state.activeIndex
              ? "lib-swiper-slide lib-swiper-active"
              : "lib-swiper-slide",
            slide.text,
            { "font-size": "12px" },
          ),
        ),
        textNode(
          "p",
          "lib-swiper-indicator",
          `${Math.min(state.activeIndex + 1, Math.max(state.slides.length, 1))} / ${state.slides.length}`,
          { "font-size": "12px", "text-align": "center" },
        ),
      ],
      { "data-briefingjs-lib-active-index": String(state.activeIndex) },
    ),
};
