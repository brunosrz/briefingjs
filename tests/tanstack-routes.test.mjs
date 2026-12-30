import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeTanStackRoutes } from "../src/frameworks/tanstack-routes.ts";

describe("rotas TanStack declaradas na fonte", () => {
  test("registra rota, componente e hooks sem executar loader ou navegador", () => {
    const file = "/project/routes/session.tsx";
    const source = `import { createFileRoute as route } from '@tanstack/react-router';
      export const Route = route('/session/$threadId')({ beforeLoad: authGuard, loader: loadThread, component: Session });
      function Session() { return <main>Thread</main> }`;
    const result = analyzeTanStackRoutes(file, source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected route analysis");
    expect(result.routes).toEqual([
      expect.objectContaining({
        id: "/session/$threadId",
        availability: "parameterized",
        parameters: ["threadId"],
        component: expect.objectContaining({
          kind: "reference",
          name: "Session",
        }),
        hooks: ["beforeLoad", "loader"],
        origin: expect.objectContaining({ file }),
      }),
    ]);
    expect(result.limitations).toEqual([]);
  });
  test("reconhece a rota real do lab e conserva referência do componente", () => {
    const file = resolve("labs/tanstack/src/routes/index.tsx");
    const result = analyzeTanStackRoutes(file, readFileSync(file, "utf8"));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected route analysis");
    expect(result.routes).toEqual([
      expect.objectContaining({ id: "/", availability: "static-id" }),
    ]);
  });
  test("não inventa rota a partir de função homônima nem de import somente de tipo", () => {
    const source = `import type { createFileRoute } from '@tanstack/react-router';
      export const Route = createFileRoute('/')({ component: Screen });`;
    const impostor = `import { createFileRoute } from './local';
      export const Route = createFileRoute('/')({ component: Screen });`;
    for (const input of [source, impostor]) {
      const result = analyzeTanStackRoutes("/project/route.tsx", input);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("expected route analysis");
      expect(result.routes).toEqual([]);
    }
  });
  test("declara ids ou opções dinâmicas sem inventar destino e falha em sintaxe inválida", () => {
    const source = `import { createFileRoute } from '@tanstack/react-router';
      export const Route = createFileRoute(routeId)(routeOptions);`;
    const result = analyzeTanStackRoutes("/project/route.tsx", source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected route analysis");
    expect(result.routes).toEqual([]);
    expect(result.limitations).toEqual([
      expect.objectContaining({ code: "ROUTE_ID_UNRESOLVED" }),
    ]);
    expect(
      analyzeTanStackRoutes("/project/route.tsx", "export const = ;").ok,
    ).toBe(false);
  });
  test("opções espalhadas não são apresentadas como inventário completo", () => {
    const source = `import { createFileRoute } from '@tanstack/react-router';
      export const Route = createFileRoute('/')({ ...options, component: Page });`;
    const result = analyzeTanStackRoutes("/project/route.tsx", source);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected route analysis");
    expect(result.routes[0]).toMatchObject({
      id: "/",
      component: { kind: "reference", name: "Page" },
    });
    expect(result.limitations).toEqual([
      expect.objectContaining({ code: "ROUTE_OPTIONS_UNRESOLVED" }),
    ]);
  });
});
