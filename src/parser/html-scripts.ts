import { resolveSourceInteractions } from "../core/interaction-resolution.js";
import type {
  HtmlAnalysis,
  HtmlScriptAnalysis,
  HtmlScriptLimitation,
  HtmlScriptSource,
} from "../vtypes/html.js";
import type { ModuleResolution } from "../vtypes/modules.js";
import type { LocalResourceReason } from "../vtypes/resources.js";
import { createFileSourceReader } from "./file-reader.js";
import { createLocalResourceResolver } from "./local-resource.js";
import { buildSourceModuleGraph } from "./module-graph.js";
import { analyzeSource } from "./source.js";

const resourceCodes: Readonly<
  Record<LocalResourceReason, HtmlScriptLimitation["code"]>
> = {
  external: "HTML_SCRIPT_EXTERNAL",
  "url-unsupported": "HTML_SCRIPT_URL_UNSUPPORTED",
  "outside-project": "HTML_SCRIPT_OUTSIDE_PROJECT",
  "not-found": "HTML_SCRIPT_NOT_FOUND",
  "format-unsupported": "HTML_SCRIPT_FORMAT_UNSUPPORTED",
};

/** Analyze script source and module imports as evidence, without executing application code. */
export function analyzeHtmlScripts(
  project: string,
  html: HtmlAnalysis,
): HtmlScriptAnalysis {
  const scripts: HtmlScriptSource[] = [];
  const limitations: HtmlScriptLimitation[] = [];
  const elements = html.nodes
    .filter((node) => node.kind === "element")
    .filter((node) => !node.inert);
  const base = elements.some(
    (node) =>
      node.tag === "base" &&
      node.attributes.some((attr) => attr.name === "href"),
  );
  const entryResolver = createLocalResourceResolver(project, /\.(?:[cm]?js)$/i);
  const moduleResolver = createLocalResourceResolver(
    project,
    /\.(?:[cm]?js|css)$/i,
  );
  for (const node of elements) {
    if (node.tag !== "script") continue;
    const type =
      node.attributes
        .find((attribute) => attribute.name === "type")
        ?.value.trim()
        .toLowerCase() ?? "";
    if (type === "importmap") {
      limitations.push({
        code: "HTML_IMPORT_MAP_UNRESOLVED",
        origin: node.origin,
      });
      continue;
    }
    if (
      type &&
      type !== "module" &&
      type !== "text/javascript" &&
      type !== "application/javascript"
    )
      continue;
    const mode = type === "module" ? "module" : "classic";
    if (mode === "classic")
      limitations.push({
        code: "HTML_CLASSIC_SCRIPT_SCOPE_UNRESOLVED",
        origin: node.origin,
      });
    const src = node.attributes.find((attribute) => attribute.name === "src");
    if (src) {
      const origin = src.origin ?? node.origin;
      if (base) {
        limitations.push({ code: "HTML_SCRIPT_BASE_UNRESOLVED", origin });
        continue;
      }
      const entry = entryResolver(html.file, src.value);
      if (entry.kind === "error")
        limitations.push({ code: resourceCodes[entry.reason], origin });
      else
        scripts.push({
          kind: "external",
          node: node.id,
          mode,
          src: src.value,
          file: entry.file,
          origin,
        });
      continue;
    }
    const text = html.nodes.find(
      (child) => child.kind === "text" && child.parent === node.id,
    );
    if (!text || text.kind !== "text" || !text.origin) {
      limitations.push({
        code: "HTML_INLINE_SCRIPT_ORIGIN_UNAVAILABLE",
        origin: node.origin,
      });
      continue;
    }
    const virtualFile = `${html.file}#inline-${text.origin.start}.js`;
    const analysis = analyzeSource(virtualFile, text.value);
    scripts.push({
      kind: "inline",
      node: node.id,
      mode,
      contentOrigin: text.origin,
      virtualFile,
      analysis,
    });
    if (!analysis.ok) {
      limitations.push({
        code: "HTML_INLINE_SCRIPT_PARSE_FAILED",
        origin: text.origin,
      });
    }
    if (
      analysis.ok &&
      (analysis.imports.length ||
        analysis.dynamic.length ||
        analysis.exports.some((item) => "from" in item && item.from !== null))
    )
      limitations.push({
        code: "HTML_INLINE_IMPORTS_UNRESOLVED",
        origin: text.origin,
      });
  }
  const entries = [
    ...new Set(
      scripts
        .filter((item) => item.kind === "external")
        .map((item) => item.file),
    ),
  ];
  const graph = entries.length
    ? buildSourceModuleGraph(entries, {
        read: createFileSourceReader(),
        resolve(from, specifier): ModuleResolution {
          const candidate =
            specifier.startsWith("./") || specifier.startsWith("../")
              ? moduleResolver(from, specifier)
              : null;
          return candidate?.kind === "file"
            ? {
                kind: "resolved",
                engine: "source",
                format: "html-relative",
                from,
                specifier,
                path: candidate.file,
                external: false,
              }
            : {
                kind: "unresolved",
                engine: "source",
                format: "html-relative",
                from,
                specifier,
              };
        },
      })
    : null;
  const inlineModules = scripts.flatMap((script) =>
    script.kind === "inline" && script.analysis.ok
      ? [{ file: script.virtualFile, analysis: script.analysis }]
      : [],
  );
  const interactionGraph = graph?.ok
    ? { ...graph, modules: [...graph.modules, ...inlineModules] }
    : {
        ok: true as const,
        modules: inlineModules,
        stylesheets: [],
        edges: [],
        limitations: [],
      };
  const interactions = resolveSourceInteractions(interactionGraph);
  return { scripts, limitations, graph, interactions };
}
