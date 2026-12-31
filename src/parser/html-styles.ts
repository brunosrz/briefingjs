import { realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type {
  HtmlAnalysis,
  HtmlStyleAnalysis,
  HtmlStylesheetLimitation,
  HtmlStylesheetLink,
} from "../vtypes/html.js";
import type { ModuleResolution, SourceSpan } from "../vtypes/modules.js";
import { createFileSourceReader } from "./file-reader.js";
import { buildSourceModuleGraph } from "./module-graph.js";

type LocalResult =
  | { readonly kind: "file"; readonly file: string }
  | { readonly kind: "error"; readonly code: HtmlStylesheetLimitation["code"] };

/** HTML stylesheet links are source candidates, not proof of a browser's resolved cascade. */
export function analyzeHtmlStyles(
  project: string,
  html: HtmlAnalysis,
): HtmlStyleAnalysis {
  const root = realpathSync(project);
  const links: HtmlStylesheetLink[] = [];
  const limitations: HtmlStylesheetLimitation[] = [];
  const elements = html.nodes
    .filter((node) => node.kind === "element")
    .filter((node) => !node.inert);
  const base = elements.find(
    (node) =>
      node.tag === "base" &&
      node.attributes.some((attr) => attr.name === "href"),
  );
  function local(from: string, raw: string): LocalResult {
    const value = raw.trim();
    if (/^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith("//"))
      return { kind: "error", code: "HTML_STYLESHEET_EXTERNAL" };
    if (!value || value.startsWith("/") || value.includes("\\"))
      return { kind: "error", code: "HTML_STYLESHEET_URL_UNSUPPORTED" };
    const path = value.split(/[?#]/, 1)[0];
    if (!path)
      return { kind: "error", code: "HTML_STYLESHEET_URL_UNSUPPORTED" };
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return { kind: "error", code: "HTML_STYLESHEET_URL_UNSUPPORTED" };
    }
    if (
      !decoded ||
      decoded.includes("\\") ||
      decoded.includes("\0") ||
      isAbsolute(decoded)
    )
      return { kind: "error", code: "HTML_STYLESHEET_URL_UNSUPPORTED" };
    const lexical = resolve(dirname(from), decoded);
    const lexicalRelative = relative(root, lexical);
    if (
      lexicalRelative === ".." ||
      lexicalRelative.startsWith(`..${sep}`) ||
      isAbsolute(lexicalRelative)
    )
      return { kind: "error", code: "HTML_STYLESHEET_OUTSIDE_PROJECT" };
    let file: string;
    try {
      file = realpathSync(lexical);
    } catch {
      return { kind: "error", code: "HTML_STYLESHEET_NOT_FOUND" };
    }
    const within = relative(root, file);
    if (within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within))
      return { kind: "error", code: "HTML_STYLESHEET_OUTSIDE_PROJECT" };
    try {
      if (!statSync(file).isFile())
        return { kind: "error", code: "HTML_STYLESHEET_NOT_FOUND" };
    } catch {
      return { kind: "error", code: "HTML_STYLESHEET_NOT_FOUND" };
    }
    if (!/\.css$/i.test(file))
      return { kind: "error", code: "HTML_STYLESHEET_FORMAT_UNSUPPORTED" };
    return { kind: "file", file };
  }
  for (const node of elements) {
    if (
      node.tag === "style" ||
      node.attributes.some((attr) => attr.name === "style")
    )
      limitations.push({
        code: "HTML_INLINE_STYLE_NOT_ANALYZED",
        origin: node.origin,
      });
    if (
      node.tag !== "link" ||
      !node.attributes.some(
        (attr) =>
          attr.name === "rel" &&
          attr.value.toLowerCase().split(/\s+/).includes("stylesheet"),
      )
    )
      continue;
    const href = node.attributes.find((attr) => attr.name === "href");
    const origin: SourceSpan | null = href?.origin ?? node.origin;
    if (!href) {
      limitations.push({ code: "HTML_STYLESHEET_URL_UNSUPPORTED", origin });
      continue;
    }
    if (base) {
      limitations.push({ code: "HTML_BASE_URL_UNRESOLVED", origin });
      continue;
    }
    const result = local(html.file, href.value);
    if (result.kind === "error")
      limitations.push({ code: result.code, origin });
    else
      links.push({
        node: node.id,
        href: href.value,
        file: result.file,
        origin,
      });
  }
  const entries = [...new Set(links.map((link) => link.file))];
  const graph = entries.length
    ? buildSourceModuleGraph(entries, {
        read: createFileSourceReader(),
        resolve(from, specifier): ModuleResolution {
          const result = local(from, specifier);
          return result.kind === "file"
            ? {
                kind: "resolved",
                engine: "source",
                format: "html-relative",
                from,
                specifier,
                path: result.file,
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
  return { links, limitations, graph };
}
