import { expect, test } from "bun:test";
import { findTanStackRouterEntry } from "../src/frameworks/tanstack-router-entry.ts";

test("descobre roteador exportado usando identidade dos imports, inclusive aliases", () => {
  const file = "/project/router.tsx";
  const source = `import { createRouter as makeRouter } from '@tanstack/react-router';
import { routeTree as tree } from './routeTree.gen';
export function getRouter() { return makeRouter({ routeTree: tree }); }`;
  const result = findTanStackRouterEntry(file, source);
  expect(result).toEqual(
    expect.objectContaining({ file, routeTreeImport: "./routeTree.gen" }),
  );
});

test("não confunde função homônima, uso não exportado ou árvore local com integração", () => {
  const examples = [
    `import { createRouter } from './fake'; import { routeTree } from './tree'; export const router = createRouter({ routeTree });`,
    `import { createRouter } from '@tanstack/react-router'; import { routeTree } from './tree'; const router = createRouter({ routeTree });`,
    `import { createRouter } from '@tanstack/react-router'; const routeTree = {}; export const router = createRouter({ routeTree });`,
    `import type { createRouter } from '@tanstack/react-router'; import { routeTree } from './tree'; export const router = createRouter({ routeTree });`,
  ];
  for (const source of examples)
    expect(findTanStackRouterEntry("/app/file.tsx", source)).toBeNull();
});

test("ignora chamada sombreada por parâmetro da função exportada", () => {
  const source = `import { createRouter } from '@tanstack/react-router'; import { routeTree } from './tree';
export function getRouter(createRouter) { return createRouter({ routeTree }); }`;
  expect(findTanStackRouterEntry("/app/file.tsx", source)).toBeNull();
});

test("não usa como evidência fábrica ou árvore sombreadas por destructuring", () => {
  const before = `import { createRouter } from '@tanstack/react-router'; import { routeTree } from './tree';`;
  const cases = [
    `${before} export function getRouter({ createRouter }) { return createRouter({ routeTree }); }`,
    `${before} export function getRouter(data) { const { routeTree } = data; return createRouter({ routeTree }); }`,
    `${before} export function getRouter() { function createRouter() {} return createRouter({ routeTree }); }`,
  ];
  for (const source of cases)
    expect(findTanStackRouterEntry("/app/file.tsx", source)).toBeNull();
});
