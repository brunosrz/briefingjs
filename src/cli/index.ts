import { resolve } from "node:path";
import {
  analyzeTanStackManifest,
  reconcileTanStackRoutes,
} from "../frameworks/tanstack-manifest.js";
import { analyzeTanStackRoutes } from "../frameworks/tanstack-routes.js";
import { createFileSourceReader } from "../parser/file-reader.js";
import { buildSourceModuleGraph } from "../parser/module-graph.js";
import { createTypeScriptResolver } from "../parser/module-resolution.js";
import type {
  RouteAnalysisLimitation,
  TanStackManifestAnalysis,
  TanStackManifestEntry,
  TanStackSourceRoute,
} from "../vtypes/routes.js";

function fail(code: string): number {
  process.stderr.write(`${code}\n`);
  return 1;
}

function main(args: readonly string[]): number {
  const [command, ...rest] = args;
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write("briefingjs inspect [projeto] --entry <arquivo>\n");
    return 0;
  }
  if (command === "build") return fail("BUILD_NOT_IMPLEMENTED");
  if (command !== "inspect") return fail("COMMAND_UNKNOWN");
  const entryIndex = rest.indexOf("--entry");
  const entry = entryIndex >= 0 ? rest[entryIndex + 1] : undefined;
  if (!entry || entry.startsWith("--")) return fail("ENTRY_REQUIRED");
  const project =
    rest[0] && !rest[0].startsWith("--") ? rest[0] : process.cwd();
  const expected = rest[0] === project ? 3 : 2;
  if (
    rest.length !== expected ||
    rest.indexOf("--entry", entryIndex + 1) !== -1
  )
    return fail("ARGUMENTS_INVALID");
  const root = resolve(project);
  const resolver = createTypeScriptResolver(resolve(root, "tsconfig.json"));
  if (!resolver.ok) return fail(resolver.code);
  const routes: TanStackSourceRoute[] = [];
  const entries: TanStackManifestEntry[] = [];
  const manifestLimitations: Extract<
    TanStackManifestAnalysis,
    { readonly ok: true }
  >["limitations"][number][] = [];
  const routeLimitations: RouteAnalysisLimitation[] = [];
  const graph = buildSourceModuleGraph([resolve(root, entry)], {
    read: createFileSourceReader(),
    onSource(file, content, analysis) {
      if (
        analysis.imports.some((item) =>
          item.bindings.some(
            (binding) =>
              binding.kind === "named" &&
              binding.imported === "Route" &&
              !binding.typeOnly,
          ),
        )
      ) {
        const manifest = analyzeTanStackManifest(file, content);
        if (manifest.ok) {
          entries.push(...manifest.entries);
          manifestLimitations.push(...manifest.limitations);
        }
      }
      if (
        analysis.imports.some(
          (item) => item.specifier === "@tanstack/react-router",
        )
      ) {
        const found = analyzeTanStackRoutes(file, content);
        if (found.ok) {
          routes.push(...found.routes);
          routeLimitations.push(...found.limitations);
        }
      }
    },
    resolve: resolver.resolve,
  });
  if (!graph.ok) return fail(graph.code);
  const reconciled = reconcileTanStackRoutes(routes, entries, graph.edges);
  process.stdout.write(
    `${JSON.stringify({
      status: "partial",
      modules: graph.modules.length,
      edges: graph.edges.length,
      routes: reconciled.routes,
      limitations: [
        { code: "BUILDER_NOT_OBSERVED" },
        ...(routes.length ? [{ code: "ROUTE_URLS_NOT_CONFIRMED" }] : []),
        ...routeLimitations,
        ...manifestLimitations,
        ...reconciled.limitations,
        ...graph.limitations,
      ],
    })}\n`,
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
