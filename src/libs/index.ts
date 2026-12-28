// Central registry of lib-specific handlers. Capture/emission
// consults this registry (declared priority, lowest first) before
// falling back to the generic approximated path.

import type { CaptureNode } from "../core/model.js";
import type { LibKind, LibState } from "../vtypes/libs.js";
import { antDesignHandler } from "./ant-design.js";
import { arkUiHandler } from "./ark-ui.js";
import { autoanimateHandler } from "./autoanimate.js";
import { baseUiHandler } from "./base-ui.js";
import { bitsUiHandler } from "./bits-ui.js";
import { canvasHandler } from "./canvas.js";
import { carouselHandler } from "./carousel.js";
import { cdkDragDropHandler } from "./cdk-drag-drop.js";
import { chakraHandler } from "./chakra.js";
import { chartjsHandler } from "./chartjs.js";
import { clsxHandler } from "./clsx.js";
import { cssModulesHandler } from "./css-modules.js";
import { cvaHandler } from "./cva.js";
import { d3Handler } from "./d3.js";
import { daisyuiHandler } from "./daisyui.js";
import { dateFnsHandler } from "./date-fns.js";
import { dndKitHandler } from "./dnd-kit.js";
import { echartsHandler } from "./echarts.js";
import { emotionHandler } from "./emotion.js";
import { flowbiteHandler } from "./flowbite.js";
import { formikHandler } from "./formik.js";
import { gdscriptHandler } from "./gdscript.js";
import { graphHandler } from "./graph.js";
import { gsapHandler } from "./gsap.js";
import { headlessUiHandler } from "./headless-ui.js";
import { heroiconsHandler } from "./heroicons.js";
import { iconifyHandler } from "./iconify.js";
import { immerHandler } from "./immer.js";
import { jotaiHandler } from "./jotai.js";
import { leafletHandler } from "./leaflet.js";
import { lessHandler } from "./less.js";
import { lexicalHandler } from "./lexical.js";
import { lottieHandler } from "./lottie.js";
import { lucideHandler } from "./lucide.js";
import { lucideSolidHandler } from "./lucide-solid.js";
import { lucideSvelteHandler } from "./lucide-svelte.js";
import { mantineHandler } from "./mantine.js";
import { maplibreHandler } from "./maplibre.js";
import { markdownHandler } from "./markdown.js";
import { markdownItHandler } from "./markdown-it.js";
import { mathjsHandler } from "./mathjs.js";
import { type LibHandler, monacoHandler } from "./monaco.js";
import { motionHandler } from "./motion.js";
import { motionOneHandler } from "./motion-one.js";
import { muiHandler } from "./mui.js";
import { nextThemesHandler } from "./next-themes.js";
import { ng2PdfViewerHandler } from "./ng2-pdf-viewer.js";
import { ngrxHandler } from "./ngrx.js";
import { ngxMarkdownHandler } from "./ngx-markdown.js";
import { ngxMonacoEditorHandler } from "./ngx-monaco-editor.js";
import { paraglideHandler } from "./paraglide.js";
import { pdfHandler } from "./pdf.js";
import { phosphorHandler } from "./phosphor.js";
import { piniaHandler } from "./pinia.js";
import { primengHandler } from "./primeng.js";
import { primereactHandler } from "./primereact.js";
import { primeVueHandler } from "./primevue.js";
import { quasarHandler } from "./quasar.js";
import { qwikUiHandler } from "./qwik-ui.js";
import { radixHandler } from "./radix.js";
import { reactAriaHandler } from "./react-aria.js";
import { reactHookFormHandler } from "./react-hook-form.js";
import { reactIconsHandler } from "./react-icons.js";
import { reactSpringHandler } from "./react-spring.js";
import { reactSymbolsHandler } from "./react-symbols.js";
import { reactThreeFiberHandler } from "./react-three-fiber.js";
import { reagraphHandler } from "./reagraph.js";
import { rechartsHandler } from "./recharts.js";
import { reduxHandler } from "./redux.js";
import { riveHandler } from "./rive.js";
import { rxjsHandler } from "./rxjs.js";
import { scssHandler } from "./scss.js";
import { shadcnUiHandler } from "./shadcn-ui.js";
import { slateHandler } from "./slate.js";
import { solidDndHandler } from "./solid-dnd.js";
import { solidMarkdownHandler } from "./solid-markdown.js";
import { storybookHandler } from "./storybook.js";
import { styleDictionaryHandler } from "./style-dictionary.js";
import { styledComponentsHandler } from "./styled-components.js";
import { svelteDndActionHandler } from "./svelte-dnd-action.js";
import { svelteMarkdownHandler } from "./svelte-markdown.js";
import { svelteMotionHandler } from "./svelte-motion.js";
import { swiperHandler } from "./swiper.js";
import { syntaxHighlighterHandler } from "./syntax-highlighter.js";
import { tablerHandler } from "./tabler.js";
import { tailwindHandler } from "./tailwind.js";
import { tailwindMergeHandler } from "./tailwind-merge.js";
import { tailwindTypographyHandler } from "./tailwind-typography.js";
import { tailwindcssAnimateHandler } from "./tailwindcss-animate.js";
import { tanstackFormHandler } from "./tanstack-form.js";
import { tanstackQueryHandler } from "./tanstack-query.js";
import { tanstackRouterHandler } from "./tanstack-router.js";
import { tanstackTableHandler } from "./tanstack-table.js";
import { tanstackVirtualHandler } from "./tanstack-virtual.js";
import { threeHandler } from "./three.js";
import { tiptapHandler } from "./tiptap.js";
import { treeSitterHandler } from "./tree-sitter.js";
import { unocssHandler } from "./unocss.js";
import { vanillaExtractHandler } from "./vanilla-extract.js";
import { vuetifyHandler } from "./vuetify.js";
import { xtermHandler } from "./xterm.js";
import { zodHandler } from "./zod.js";
import { zustandHandler } from "./zustand.js";

export { antDesignHandler } from "./ant-design.js";
export { arkUiHandler } from "./ark-ui.js";
export { autoanimateHandler } from "./autoanimate.js";
export { baseUiHandler } from "./base-ui.js";
export { bitsUiHandler } from "./bits-ui.js";
export { canvasHandler } from "./canvas.js";
export { carouselHandler } from "./carousel.js";
export { cdkDragDropHandler } from "./cdk-drag-drop.js";
export { chakraHandler } from "./chakra.js";
export { chartjsHandler } from "./chartjs.js";
export { clsxHandler } from "./clsx.js";
export { cssModulesHandler } from "./css-modules.js";
export { cvaHandler } from "./cva.js";
export { d3Handler } from "./d3.js";
export { daisyuiHandler } from "./daisyui.js";
export { dateFnsHandler } from "./date-fns.js";
export { dndKitHandler } from "./dnd-kit.js";
export { echartsHandler } from "./echarts.js";
export { emotionHandler } from "./emotion.js";
export { flowbiteHandler } from "./flowbite.js";
export { formikHandler } from "./formik.js";
export { gdscriptHandler } from "./gdscript.js";
export { graphHandler } from "./graph.js";
export { gsapHandler } from "./gsap.js";
export { headlessUiHandler } from "./headless-ui.js";
export { heroiconsHandler } from "./heroicons.js";
export { iconifyHandler } from "./iconify.js";
export { immerHandler } from "./immer.js";
export { jotaiHandler } from "./jotai.js";
export { leafletHandler } from "./leaflet.js";
export { lessHandler } from "./less.js";
export { lexicalHandler } from "./lexical.js";
export { lottieHandler } from "./lottie.js";
export { lucideHandler } from "./lucide.js";
export { lucideSolidHandler } from "./lucide-solid.js";
export { lucideSvelteHandler } from "./lucide-svelte.js";
export { mantineHandler } from "./mantine.js";
export { maplibreHandler } from "./maplibre.js";
export { markdownHandler } from "./markdown.js";
export { markdownItHandler } from "./markdown-it.js";
export { mathjsHandler } from "./mathjs.js";
export type { LibHandler } from "./monaco.js";
export { monacoHandler } from "./monaco.js";
export { motionHandler } from "./motion.js";
export { motionOneHandler } from "./motion-one.js";
export { muiHandler } from "./mui.js";
export { nextThemesHandler } from "./next-themes.js";
export { ng2PdfViewerHandler } from "./ng2-pdf-viewer.js";
export { ngrxHandler } from "./ngrx.js";
export { ngxMarkdownHandler } from "./ngx-markdown.js";
export { ngxMonacoEditorHandler } from "./ngx-monaco-editor.js";
export { paraglideHandler } from "./paraglide.js";
export { pdfHandler } from "./pdf.js";
export { phosphorHandler } from "./phosphor.js";
export { piniaHandler } from "./pinia.js";
export { primengHandler } from "./primeng.js";
export { primereactHandler } from "./primereact.js";
export { primeVueHandler } from "./primevue.js";
export { quasarHandler } from "./quasar.js";
export { qwikUiHandler } from "./qwik-ui.js";
export { radixHandler } from "./radix.js";
export { reactAriaHandler } from "./react-aria.js";
export { reactHookFormHandler } from "./react-hook-form.js";
export { reactIconsHandler } from "./react-icons.js";
export { reactSpringHandler } from "./react-spring.js";
export { reactSymbolsHandler } from "./react-symbols.js";
export { reactThreeFiberHandler } from "./react-three-fiber.js";
export { reagraphHandler } from "./reagraph.js";
export { rechartsHandler } from "./recharts.js";
export { reduxHandler } from "./redux.js";
export { riveHandler } from "./rive.js";
export { rxjsHandler } from "./rxjs.js";
export { scssHandler } from "./scss.js";
export { shadcnUiHandler } from "./shadcn-ui.js";
export { slateHandler } from "./slate.js";
export { solidDndHandler } from "./solid-dnd.js";
export { solidMarkdownHandler } from "./solid-markdown.js";
export { storybookHandler } from "./storybook.js";
export { styleDictionaryHandler } from "./style-dictionary.js";
export { styledComponentsHandler } from "./styled-components.js";
export { svelteDndActionHandler } from "./svelte-dnd-action.js";
export { svelteMarkdownHandler } from "./svelte-markdown.js";
export { svelteMotionHandler } from "./svelte-motion.js";
export { swiperHandler } from "./swiper.js";
export { syntaxHighlighterHandler } from "./syntax-highlighter.js";
export { tablerHandler } from "./tabler.js";
export { tailwindHandler } from "./tailwind.js";
export { tailwindMergeHandler } from "./tailwind-merge.js";
export { tailwindTypographyHandler } from "./tailwind-typography.js";
export { tailwindcssAnimateHandler } from "./tailwindcss-animate.js";
export { tanstackFormHandler } from "./tanstack-form.js";
export { tanstackQueryHandler } from "./tanstack-query.js";
export { tanstackRouterHandler } from "./tanstack-router.js";
export { tanstackTableHandler } from "./tanstack-table.js";
export { tanstackVirtualHandler } from "./tanstack-virtual.js";
export { threeHandler } from "./three.js";
export { tiptapHandler } from "./tiptap.js";
export { treeSitterHandler } from "./tree-sitter.js";
export { unocssHandler } from "./unocss.js";
export { vanillaExtractHandler } from "./vanilla-extract.js";
export { vuetifyHandler } from "./vuetify.js";
export { xtermHandler } from "./xterm.js";
export { zodHandler } from "./zod.js";
export { zustandHandler } from "./zustand.js";

export interface AnyLibHandler {
  kind: LibKind;
  priority: number;
  detect: (node: CaptureNode) => boolean;
  extract: (node: CaptureNode) => LibState;
  emit: (node: CaptureNode, state: LibState) => CaptureNode;
}

function adapt<State extends LibState>(
  handler: LibHandler<State>,
): AnyLibHandler {
  return {
    kind: handler.kind,
    priority: handler.priority,
    detect: handler.detect,
    extract: handler.extract,
    emit: (node, state) => {
      if (state.kind !== handler.kind)
        throw new Error(
          `lib handler ${handler.kind} received ${state.kind} state`,
        );
      return handler.emit(node, state as State);
    },
  };
}

export const LIB_HANDLERS: readonly AnyLibHandler[] = Object.freeze(
  [
    adapt(monacoHandler),
    adapt(xtermHandler),
    adapt(rechartsHandler),
    adapt(graphHandler),
    adapt(pdfHandler),
    adapt(markdownHandler),
    adapt(carouselHandler),
    adapt(canvasHandler),
    adapt(echartsHandler),
    adapt(swiperHandler),
    adapt(primeVueHandler),
    adapt(vuetifyHandler),
    adapt(radixHandler),
    adapt(gsapHandler),
    adapt(motionHandler),
    adapt(lucideHandler),
    adapt(iconifyHandler),
    adapt(tailwindHandler),
    adapt(shadcnUiHandler),
    adapt(baseUiHandler),
    adapt(reactAriaHandler),
    adapt(headlessUiHandler),
    adapt(arkUiHandler),
    adapt(muiHandler),
    adapt(chakraHandler),
    adapt(mantineHandler),
    adapt(antDesignHandler),
    adapt(primereactHandler),
    adapt(primengHandler),
    adapt(daisyuiHandler),
    adapt(flowbiteHandler),
    adapt(quasarHandler),
    adapt(bitsUiHandler),
    adapt(qwikUiHandler),
    adapt(heroiconsHandler),
    adapt(phosphorHandler),
    adapt(tablerHandler),
    adapt(reactIconsHandler),
    adapt(reactSymbolsHandler),
    adapt(lucideSolidHandler),
    adapt(lucideSvelteHandler),
    adapt(reactSpringHandler),
    adapt(autoanimateHandler),
    adapt(lottieHandler),
    adapt(riveHandler),
    adapt(motionOneHandler),
    adapt(svelteMotionHandler),
    adapt(tiptapHandler),
    adapt(lexicalHandler),
    adapt(slateHandler),
    adapt(syntaxHighlighterHandler),
    adapt(chartjsHandler),
    adapt(d3Handler),
    adapt(maplibreHandler),
    adapt(leafletHandler),
    adapt(threeHandler),
    adapt(reactThreeFiberHandler),
    adapt(dndKitHandler),
    adapt(solidDndHandler),
    adapt(svelteDndActionHandler),
    adapt(cdkDragDropHandler),
    adapt(reagraphHandler),
    adapt(markdownItHandler),
    adapt(ngxMarkdownHandler),
    adapt(solidMarkdownHandler),
    adapt(svelteMarkdownHandler),
    adapt(ng2PdfViewerHandler),
    adapt(ngxMonacoEditorHandler),
    adapt(unocssHandler),
    adapt(emotionHandler),
    adapt(styledComponentsHandler),
    adapt(vanillaExtractHandler),
    adapt(scssHandler),
    adapt(lessHandler),
    adapt(cssModulesHandler),
    adapt(tailwindTypographyHandler),
    adapt(tailwindcssAnimateHandler),
    adapt(zustandHandler),
    adapt(piniaHandler),
    adapt(reduxHandler),
    adapt(jotaiHandler),
    adapt(ngrxHandler),
    adapt(rxjsHandler),
    adapt(tanstackQueryHandler),
    adapt(tanstackTableHandler),
    adapt(tanstackFormHandler),
    adapt(tanstackVirtualHandler),
    adapt(tanstackRouterHandler),
    adapt(reactHookFormHandler),
    adapt(formikHandler),
    adapt(zodHandler),
    adapt(immerHandler),
    adapt(clsxHandler),
    adapt(cvaHandler),
    adapt(tailwindMergeHandler),
    adapt(nextThemesHandler),
    adapt(paraglideHandler),
    adapt(dateFnsHandler),
    adapt(mathjsHandler),
    adapt(treeSitterHandler),
    adapt(gdscriptHandler),
    adapt(storybookHandler),
    adapt(styleDictionaryHandler),
  ].sort((a, b) => a.priority - b.priority),
);

export function handlerFor(node: CaptureNode): AnyLibHandler | null {
  for (const handler of LIB_HANDLERS) if (handler.detect(node)) return handler;
  return null;
}

export function libKindOf(node: CaptureNode): LibKind | null {
  return handlerFor(node)?.kind ?? null;
}

/**
 * Rewrites every lib node in the tree through its handler
 * (detect -> extract -> emit); other nodes recurse into children.
 * Already-emitted lib frames are left untouched (idempotent).
 */
// Handlers with a dedicated reconstruction of a collapsed node
// (editor, terminal, chart, graph, pdf, markdown, carousel,
// canvas, echarts): their synthetic children ARE the faithful
// frame, replacing a collapsed/internal tree capture kept.
const RECONSTRUCTING_KINDS = new Set<string>([
  "monaco",
  "xterm",
  "recharts",
  "graph",
  "pdf",
  "markdown",
  "carousel",
  "canvas",
  "echarts",
]);

const isSyntheticChild = (child: CaptureNode): boolean =>
  child.classes.some((name) => name.startsWith("lib-"));

export function applyLibHandlers(node: CaptureNode): CaptureNode {
  if (node.attributes?.["data-briefingjs-lib"]) return node;
  const handler = handlerFor(node);
  if (handler) {
    const emitted = handler.emit(node, handler.extract(node));
    // Meta handlers (iconify, tailwind, motion, gsap, vuetify,
    // primevue, swiper...) must never flatten structured captured
    // children into synthetic text: an <svg> icon inside a
    // tailwind button shipped as a "span" TEXT and the decoded
    // .fig comparator rightly failed 839 findings. Structured
    // children ship as captured (recursively handled); synthetic
    // meta is only for collapsed nodes with no children.
    if (
      !RECONSTRUCTING_KINDS.has(handler.kind) &&
      node.children.length > 0 &&
      emitted.children.length > 0 &&
      emitted.children.every(isSyntheticChild)
    )
      return { ...emitted, children: node.children.map(applyLibHandlers) };
    return emitted;
  }
  if (!node.children.length) return node;
  return { ...node, children: node.children.map(applyLibHandlers) };
}
