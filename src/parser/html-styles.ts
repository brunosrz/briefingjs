import type {
  HtmlAnalysis,
  HtmlStyleAnalysis,
  HtmlStylesheetLimitation,
  HtmlStylesheetLink,
} from "../vtypes/html.js";
import type { ModuleResolution, SourceSpan } from "../vtypes/modules.js";
import type { LocalResourceReason } from "../vtypes/resources.js";
import { createFileSourceReader } from "./file-reader.js";
import { createLocalResourceResolver } from "./local-resource.js";
import { buildSourceModuleGraph } from "./module-graph.js";

const resourceCodes: Readonly<
  Record<LocalResourceReason, HtmlStylesheetLimitation["code"]>
> = {
  external: "HTML_STYLESHEET_EXTERNAL",
  "url-unsupported": "HTML_STYLESHEET_URL_UNSUPPORTED",
  "outside-project": "HTML_STYLESHEET_OUTSIDE_PROJECT",
  "not-found": "HTML_STYLESHEET_NOT_FOUND",
  "format-unsupported": "HTML_STYLESHEET_FORMAT_UNSUPPORTED",
};

/** HTML stylesheet links are source candidates, not proof of a browser's resolved cascade. */
export function analyzeHtmlStyles(
  project: string,
  html: HtmlAnalysis,
): HtmlStyleAnalysis {
  const local = createLocalResourceResolver(project, /\.css$/i);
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
      limitations.push({ code: resourceCodes[result.reason], origin });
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
