import type { Plugin } from "../../labs/tanstack/node_modules/vite/dist/node/index.js";
import { createViteObserver } from "../../src/builders/vite-observer.js";

const plugin: Plugin = createViteObserver().plugin;

export { plugin };
