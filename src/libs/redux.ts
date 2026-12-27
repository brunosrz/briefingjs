// Redux (Remix): slice state driving UI.
// Labs: remix. Planned-stack lib: handler by convention
// (classes/attributes capture writes), proof when the lab lands.

import type { ReduxState } from "../vtypes/libs.js";
import { categoryFrame, detectedAs, storeLibState } from "./common.js";
import type { LibHandler } from "./monaco.js";

export const reduxHandler: LibHandler<ReduxState> = {
  kind: "redux",
  priority: 222,
  detect: (node) => detectedAs(node, "redux"),
  extract: (node) => ({ kind: "redux", ...storeLibState(node) }),
  emit: (node, state) =>
    categoryFrame(node, "redux", [state.store, ...state.keys], state.text),
};
