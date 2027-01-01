import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { discoverViteHtmlEntry } from "../builders/vite-html-entry.js";
import { openAppServer } from "../capture/app-server.js";
import { resolveSourceInteractions } from "../core/interaction-resolution.js";
import { bindRouteSources } from "../core/route-source-binding.js";
import { buildSourceComposition } from "../core/source-composition.js";
import {
  buildSourceComponentInventory,
  buildSourceDocument,
} from "../core/source-document.js";
import { planSourcePages } from "../core/source-page-plan.js";
import { attachStateUpdates } from "../core/state-interactions.js";
import { protectOutputDirectory } from "../detect/output-ignore.js";
import { inspectFigArchive } from "../emit/fig-archive.js";
import { discoverReactState } from "../frameworks/react-state.js";
import {
  analyzeTanStackManifest,
  reconcileTanStackRoutes,
} from "../frameworks/tanstack-manifest.js";
import { findTanStackRouterEntry } from "../frameworks/tanstack-router-entry.js";
import { analyzeTanStackRoutes } from "../frameworks/tanstack-routes.js";
import {
  buildLucideComponents,
  mergeLucideGraph,
} from "../libs/lucide-components.js";
import { inspectLucidePackages } from "../libs/lucide-package.js";
import { createFileSourceReader } from "../parser/file-reader.js";
import { analyzeHtml } from "../parser/html.js";
import { analyzeHtmlScripts } from "../parser/html-scripts.js";
import { analyzeHtmlStyles } from "../parser/html-styles.js";
import { buildSourceModuleGraph } from "../parser/module-graph.js";
import { createTypeScriptResolver } from "../parser/module-resolution.js";
import type { FigArchiveLimits } from "../vtypes/fig-archive.js";
import type {
  RouteAnalysisLimitation,
  TanStackManifestAnalysis,
  TanStackManifestEntry,
  TanStackRouterCandidate,
  TanStackSourceLayout,
  TanStackSourceRoute,
} from "../vtypes/routes.js";

const FIG_INSPECTION_LIMITS: FigArchiveLimits = {
  maxArchiveBytes: 64 * 1024 * 1024,
  maxEntries: 2048,
  maxCanvasBytes: 32 * 1024 * 1024,
  schema: { maxBytes: 256 * 1024, maxDefinitions: 4096, maxFields: 30000 },
  message: {
    maxBytes: 96 * 1024 * 1024,
    maxDepth: 96,
    maxValues: 10000000,
    maxArrayLength: 32 * 1024 * 1024,
    maxStringBytes: 1024 * 1024,
    maxByteArrayBytes: 32 * 1024 * 1024,
    maxNodeRecords: 200000,
  },
  container: {
    maxContainerBytes: 32 * 1024 * 1024,
    maxChunkBytes: 32 * 1024 * 1024,
    maxInflatedBytes: 96 * 1024 * 1024,
    maxSchemaBytes: 256 * 1024,
    maxWindowBytes: 32 * 1024 * 1024,
    maxZstdBlocks: 16384,
    maxChunks: 16,
  },
};

function fail(code: string): number {
  process.stderr.write(`${code}\n`);
  return 1;
}

function inspectHtmlCandidate(root: string): number | null {
  const path = resolve(root, "index.html");
  if (!existsSync(path)) return null;
  try {
    const physicalRoot = realpathSync(root);
    const file = realpathSync(path);
    const within = relative(physicalRoot, file);
    if (within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within))
      return fail("HTML_ENTRY_OUTSIDE_PROJECT");
    if (!statSync(file).isFile()) return fail("HTML_ENTRY_NOT_FILE");
    const html = analyzeHtml(file, readFileSync(file, "utf8"));
    const htmlStyles = analyzeHtmlStyles(physicalRoot, html);
    const htmlScripts = analyzeHtmlScripts(physicalRoot, html);
    const elements = html.nodes.filter((node) => node.kind === "element");
    const scripts = elements.some((node) => node.tag === "script");
    const styles = elements.some(
      (node) =>
        node.tag === "style" ||
        node.attributes.some((attr) => attr.name === "style") ||
        (node.tag === "link" &&
          node.attributes.some(
            (attr) =>
              attr.name === "rel" &&
              attr.value.toLowerCase().split(/\s+/).includes("stylesheet"),
          )),
    );
    process.stdout.write(
      `${JSON.stringify({ status: "partial", entry: { kind: "html-source-candidate", file }, html, htmlStyles, htmlScripts, limitations: [{ code: "HTML_ROUTES_UNCONFIRMED" }, ...(scripts ? [{ code: "HTML_SCRIPT_BEHAVIOR_UNRESOLVED" }] : []), ...(styles ? [{ code: "HTML_CSS_CASCADE_NOT_EVALUATED" }] : []), ...htmlStyles.limitations, ...htmlScripts.limitations, ...(htmlStyles.graph && !htmlStyles.graph.ok ? [{ code: "HTML_STYLESHEET_GRAPH_FAILED" }] : []), ...(htmlScripts.graph && !htmlScripts.graph.ok ? [{ code: "HTML_SCRIPT_GRAPH_FAILED" }] : []), { code: "HTML_EMISSION_NOT_IMPLEMENTED" }] })}\n`,
    );
    return 0;
  } catch {
    return fail("HTML_ENTRY_READ_FAILED");
  }
}

async function main(args: readonly string[]): Promise<number> {
  const [command, ...rest] = args;
  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(
      "briefingjs inspect [projeto] [--entry <arquivo>]\nbriefingjs inspect-fig <arquivo.fig>\nbriefingjs protect-output <projeto> --directory <pasta>\nbriefingjs probe-app <url>\n",
    );
    return 0;
  }
  if (command === "inspect-fig") {
    if (rest.length !== 1 || !rest[0] || rest[0].startsWith("--"))
      return fail("ARGUMENTS_INVALID");
    const result = await inspectFigArchive(
      resolve(rest[0]),
      FIG_INSPECTION_LIMITS,
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return result.ok ? 0 : 1;
  }
  if (command === "probe-app") {
    if (rest.length !== 1 || !rest[0]) return fail("ARGUMENTS_INVALID");
    const result = await openAppServer({
      kind: "attach",
      url: rest[0],
      statuses: Array.from({ length: 400 }, (_, i) => i + 200),
      timeoutMs: 1500,
      requestTimeoutMs: 500,
      pollMs: 50,
    });
    if (!result.ok) return fail(result.code);
    await result.session.close();
    process.stdout.write(
      `${JSON.stringify({ status: "responding", httpStatus: result.session.status, identity: result.session.identity, authentication: result.session.authentication })}\n`,
    );
    return 0;
  }
  if (command === "protect-output") {
    if (rest.length !== 3 || !rest[0] || rest[1] !== "--directory" || !rest[2])
      return fail("ARGUMENTS_INVALID");
    const result = protectOutputDirectory(resolve(rest[0]), rest[2]);
    if (!result.ok) return fail(result.code);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }
  if (command === "build") return fail("BUILD_NOT_IMPLEMENTED");
  if (command !== "inspect") return fail("COMMAND_UNKNOWN");
  const entryIndex = rest.indexOf("--entry");
  const hasEntry = entryIndex >= 0;
  const entry = hasEntry ? rest[entryIndex + 1] : undefined;
  if (hasEntry && (!entry || entry.startsWith("--")))
    return fail("ENTRY_REQUIRED");
  const project =
    rest[0] && !rest[0].startsWith("--") ? rest[0] : process.cwd();
  const positional = rest[0] === project ? 1 : 0;
  const expected = positional + (hasEntry ? 2 : 0);
  if (rest.length !== expected || (hasEntry && entryIndex !== positional))
    return fail("ARGUMENTS_INVALID");
  const root = resolve(project);
  const viteEntry = entry
    ? ({ kind: "not-found" } as const)
    : discoverViteHtmlEntry(root);
  if (viteEntry.kind === "error") return fail(viteEntry.code);
  if (viteEntry.kind === "unsupported") {
    process.stderr.write(
      `${JSON.stringify({ code: "VITE_HTML_ENTRY_UNSUPPORTED", limitations: viteEntry.limitations })}\n`,
    );
    return 1;
  }
  if (
    !entry &&
    viteEntry.kind === "not-found" &&
    !existsSync(resolve(root, "tsconfig.json"))
  ) {
    const inspected = inspectHtmlCandidate(root);
    if (inspected !== null) return inspected;
  }
  const resolver = createTypeScriptResolver(resolve(root, "tsconfig.json"));
  if (!resolver.ok) return fail(resolver.code);
  const reader = createFileSourceReader();
  let entryFiles = entry ? [resolve(root, entry)] : [];
  let discovered: ReturnType<typeof findTanStackRouterEntry> = null;
  if (viteEntry.kind === "found") entryFiles = [...viteEntry.scripts];
  if (!entryFiles.length) {
    const candidates: TanStackRouterCandidate[] = [];
    for (const file of resolver.files) {
      if (/\.d\.[cm]?ts$/i.test(file)) continue;
      const result = reader(file);
      if (result.kind === "read-error") return fail("ENTRY_SOURCE_READ_FAILED");
      const candidate = findTanStackRouterEntry(file, result.source);
      if (candidate) candidates.push(candidate);
    }
    if (candidates.length === 0) {
      if (!entry && viteEntry.kind === "not-found") {
        const inspected = inspectHtmlCandidate(root);
        if (inspected !== null) return inspected;
      }
      return fail("ENTRY_REQUIRED");
    }
    if (candidates.length > 1) return fail("ENTRY_DISCOVERY_AMBIGUOUS");
    discovered = candidates[0] ?? null;
    if (!discovered) return fail("ENTRY_REQUIRED");
    entryFiles = [discovered.file];
  }
  if (!entryFiles.length) return fail("ENTRY_REQUIRED");
  const routes: TanStackSourceRoute[] = [];
  const layouts: TanStackSourceLayout[] = [];
  const entries: TanStackManifestEntry[] = [];
  const manifestLimitations: Extract<
    TanStackManifestAnalysis,
    { readonly ok: true }
  >["limitations"][number][] = [];
  const routeLimitations: RouteAnalysisLimitation[] = [];
  const graph = buildSourceModuleGraph(entryFiles, {
    read: reader,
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
          layouts.push(...found.layouts);
          routeLimitations.push(...found.limitations);
        }
      }
    },
    resolve: resolver.resolve,
  });
  if (!graph.ok) return fail(graph.code);
  const reconciled = reconcileTanStackRoutes(routes, entries, graph.edges);
  const routeSources = bindRouteSources(
    reconciled.routes,
    graph,
    routeLimitations,
  );
  const layoutSources = bindRouteSources(layouts, graph, routeLimitations);
  const composition = buildSourceComposition(
    [...routeSources, ...layoutSources],
    graph,
  );
  const lucide = inspectLucidePackages(composition.externalReferences);
  const lucideComponents = buildLucideComponents(
    composition.externalReferences,
    lucide,
  );
  const lucideGraph = mergeLucideGraph(composition, lucide);
  const documentInput = {
    graph,
    routes: routeSources,
    layouts: layoutSources,
    composition,
  };
  const sourceDocument = buildSourceDocument(documentInput);
  const sourceComponentInventory = buildSourceComponentInventory(
    composition,
    graph,
  );
  const sourcePlan =
    sourceDocument.ok || sourceDocument.code === "SOURCE_PLAN_INVALID"
      ? sourceDocument.plan
      : planSourcePages(documentInput);
  const eventBindings = graph.modules.flatMap(
    (module) => module.analysis.eventBindings,
  );
  const reactState = discoverReactState(graph);
  const interactions = attachStateUpdates(
    resolveSourceInteractions(graph),
    reactState,
  );
  const knownParents = new Set(
    [...routes, ...layouts].map((item) => item.origin.file),
  );
  const parentLimitations = routeSources.flatMap((route) => {
    const parent = route.manifest?.parent;
    return parent && !knownParents.has(parent.file)
      ? [
          {
            code: "ROUTE_PARENT_DEFINITION_UNRESOLVED",
            id: route.id,
            origin: route.manifest?.origin,
          },
        ]
      : [];
  });
  process.stdout.write(
    `${JSON.stringify({
      status: "partial",
      entry:
        viteEntry.kind === "found"
          ? {
              kind: "vite-html-candidate",
              file: viteEntry.file,
              scripts: viteEntry.scripts,
            }
          : (discovered ?? { kind: "explicit", file: entryFiles[0] }),
      modules: graph.modules.length,
      edges: graph.edges.length,
      markupNodes: graph.modules.reduce(
        (total, module) => total + module.analysis.markup.length,
        0,
      ),
      stylesheets: graph.stylesheets.map((sheet) => ({
        file: sheet.file,
        declarations: sheet.analysis.declarations.length,
        customProperties: sheet.analysis.declarations
          .filter((item) => item.property.startsWith("--"))
          .map((item) => ({
            name: item.property,
            origin: item.origin,
            context: item.context,
          })),
      })),
      routes: routeSources,
      layouts: layoutSources,
      composition,
      lucide,
      lucideComponents,
      lucideGraph,
      eventBindings,
      interactions,
      reactState,
      sourcePlan,
      sourceDocument,
      sourceComponentInventory,
      limitations: [
        { code: "BUILDER_NOT_OBSERVED" },
        ...(reactState.states.length
          ? [{ code: "REACT_STATE_EFFECTS_UNRESOLVED" }]
          : []),
        ...(eventBindings.length
          ? [{ code: "INTERACTION_EFFECTS_UNRESOLVED" }]
          : []),
        ...(discovered ? [{ code: "ROUTER_ENTRY_NOT_CONFIRMED" }] : []),
        ...(viteEntry.kind === "found"
          ? [{ code: "VITE_ENTRY_NOT_CONFIRMED" }, ...viteEntry.limitations]
          : []),
        ...(routes.length ? [{ code: "ROUTE_URLS_NOT_CONFIRMED" }] : []),
        ...routeLimitations,
        ...manifestLimitations,
        ...reconciled.limitations,
        ...parentLimitations,
        ...graph.limitations,
      ],
    })}\n`,
  );
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
