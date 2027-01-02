import type { NitroModule } from "../../labs/tanstack/node_modules/nitro/dist/types/index.mjs";
import type { Plugin } from "../../labs/tanstack/node_modules/vite/dist/node/index.js";
import { createViteObserver } from "../../src/builders/vite-observer.js";

const plugin: Plugin = createViteObserver().plugin;
const nitroModule: NitroModule = createViteObserver().plugin.nitro;

export { nitroModule, plugin };
