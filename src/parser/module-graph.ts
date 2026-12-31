import type {
  SourceGraphEdge,
  SourceGraphEdgeKind,
  SourceGraphLimitation,
  SourceGraphServices,
  SourceModuleGraph,
  SourceSpan,
} from "../vtypes/modules.js";
import { analyzeSource } from "./source.js";
import { analyzeStylesheet } from "./stylesheet.js";

const STYLESHEET_FORMAT = /\.css$/i;
const SOURCE_FORMAT = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

export function buildSourceModuleGraph(
  entries: readonly string[],
  services: SourceGraphServices,
): SourceModuleGraph {
  if (entries.length === 0 || entries.some((entry) => !entry)) {
    return { ok: false, code: "NO_ENTRY" };
  }
  const pending = new Set([...entries].sort());
  const visited = new Set<string>();
  const modules: Extract<
    SourceModuleGraph,
    { readonly ok: true }
  >["modules"][number][] = [];
  const stylesheets: Extract<
    SourceModuleGraph,
    { readonly ok: true }
  >["stylesheets"][number][] = [];
  const edges: SourceGraphEdge[] = [];
  const limitations: SourceGraphLimitation[] = [];

  function link(
    from: string,
    specifier: string,
    kind: SourceGraphEdgeKind,
    origin: SourceSpan,
  ): Extract<
    SourceModuleGraph,
    { readonly code: "RESOLUTION_IDENTITY_MISMATCH" }
  > | null {
    const resolution = services.resolve(from, specifier);
    if (
      resolution.from !== from ||
      resolution.specifier !== specifier ||
      (resolution.kind === "resolved" && !resolution.path)
    ) {
      return {
        ok: false,
        code: "RESOLUTION_IDENTITY_MISMATCH",
        file: from,
        specifier,
      };
    }
    if (resolution.kind === "unresolved") {
      limitations.push({ code: "MODULE_UNRESOLVED", from, specifier, origin });
      return null;
    }
    const target = resolution.path;
    edges.push({ from, target, specifier, kind, origin, resolution });
    if (resolution.external) {
      limitations.push({
        code: "EXTERNAL_MODULE_NOT_ANALYZED",
        from,
        specifier,
        target,
        origin,
      });
    } else if (!SOURCE_FORMAT.test(target) && !STYLESHEET_FORMAT.test(target)) {
      limitations.push({
        code: "SOURCE_FORMAT_UNSUPPORTED",
        from,
        specifier,
        target,
        origin,
      });
    } else if (!visited.has(target)) {
      pending.add(target);
    }
    return null;
  }

  while (pending.size) {
    const file = pending.values().next().value;
    if (file !== undefined) pending.delete(file);
    if (file === undefined || visited.has(file)) continue;
    visited.add(file);
    const read = services.read(file);
    if (read.file !== file) {
      return {
        ok: false,
        code: "SOURCE_IDENTITY_MISMATCH",
        file,
        received: read.file,
      };
    }
    if (read.kind === "read-error")
      return {
        ok: false,
        code: "SOURCE_READ_FAILED",
        file,
        reason: read.reason,
      };
    if (STYLESHEET_FORMAT.test(file)) {
      const analysis = analyzeStylesheet(file, read.source);
      if (!analysis.ok) return analysis;
      stylesheets.push({ file, analysis });
      for (const item of analysis.imports) {
        if (item.specifier === null) {
          limitations.push({
            code: "STYLESHEET_IMPORT_UNRESOLVED",
            from: file,
            origin: item.origin,
          });
          continue;
        }
        const failure = link(
          file,
          item.specifier,
          "stylesheet-import",
          item.origin,
        );
        if (failure) return failure;
      }
      continue;
    }
    const analysis = analyzeSource(file, read.source);
    if (!analysis.ok) {
      return analysis.code === "SOURCE_SYNTAX_ERROR"
        ? {
            ok: false,
            code: analysis.code,
            file,
            diagnostics: analysis.diagnostics,
          }
        : { ok: false, code: analysis.code, file };
    }
    services.onSource?.(file, read.source, analysis);
    modules.push({ file, analysis });
    for (const item of analysis.imports) {
      const kind =
        item.bindings.length > 0 &&
        item.bindings.every((binding) => binding.typeOnly)
          ? "type-import"
          : "import";
      const failure = link(file, item.specifier, kind, item.origin);
      if (failure) return failure;
    }
    for (const item of analysis.exports) {
      if (
        (item.kind === "all" || item.kind === "named") &&
        item.from !== null
      ) {
        const failure = link(
          file,
          item.from,
          item.typeOnly ? "type-reexport" : "reexport",
          item.origin,
        );
        if (failure) return failure;
      }
    }
    for (const item of analysis.dynamic) {
      if (item.kind === "literal") {
        const failure = link(
          file,
          item.specifier,
          "dynamic-import",
          item.origin,
        );
        if (failure) return failure;
      } else
        limitations.push({
          code: "DYNAMIC_SPECIFIER_UNRESOLVED",
          from: file,
          origin: item.origin,
        });
    }
    for (const item of analysis.typeImports) {
      if (item.kind === "literal") {
        const failure = link(file, item.specifier, "type-import", item.origin);
        if (failure) return failure;
      } else
        limitations.push({
          code: "TYPE_SPECIFIER_UNRESOLVED",
          from: file,
          origin: item.origin,
        });
    }
  }
  modules.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  stylesheets.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { ok: true, modules, stylesheets, edges, limitations };
}
