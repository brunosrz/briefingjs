// Emotion (Remix/MUI): generated classes -> resolved style tokens.
// Labs: remix (MUI). Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { EmotionState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, styleLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const emotionHandler: LibHandler<EmotionState> = {
  kind: "emotion",
  priority: 202,
  detect: (node) => detectedAs(node, "emotion"),
  extract: (node) => ({ kind: "emotion", ...styleLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "emotion", state.utilities, state.text),
};
