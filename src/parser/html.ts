import { type DefaultTreeAdapterTypes, parse } from "parse5";
import { htmlNodeId } from "../core/identities.js";
import type {
  HtmlAnalysis,
  HtmlNodeId,
  HtmlParseError,
  HtmlSourceNode,
} from "../vtypes/html.js";
import type { SourceSpan } from "../vtypes/modules.js";

type Node = DefaultTreeAdapterTypes.Node;

/** Parse the HTML source without running scripts, loading assets or inferring routes. */
export function analyzeHtml(file: string, source: string): HtmlAnalysis {
  const errors: HtmlParseError[] = [];
  const nodes: HtmlSourceNode[] = [];
  const document = parse(source, {
    sourceCodeLocationInfo: true,
    onParseError(error) {
      errors.push({
        code: error.code,
        origin: { file, start: error.startOffset, end: error.endOffset },
      });
    },
  });
  function span(
    location:
      | { readonly startOffset: number; readonly endOffset: number }
      | null
      | undefined,
  ): SourceSpan | null {
    return location
      ? { file, start: location.startOffset, end: location.endOffset }
      : null;
  }
  function visit(
    node: Node,
    parent: HtmlNodeId | null,
    path: string,
    inert: boolean,
  ): void {
    let current = parent;
    let childrenInert = inert;
    if ("tagName" in node) {
      const id = htmlNodeId(file, path);
      current = id;
      nodes.push({
        kind: "element",
        id,
        parent,
        origin: span(node.sourceCodeLocation),
        inert,
        tag: node.tagName,
        namespace: node.namespaceURI,
        attributes: node.attrs.map((attribute) => ({
          name: attribute.name,
          value: attribute.value,
          namespace: attribute.namespace ?? null,
          prefix: attribute.prefix ?? null,
          origin: span(
            node.sourceCodeLocation?.attrs?.[
              attribute.prefix
                ? `${attribute.prefix}:${attribute.name}`
                : attribute.name
            ],
          ),
        })),
      });
      childrenInert = inert || node.tagName === "template";
      if ("content" in node) {
        node.content.childNodes.forEach((child, index) => {
          visit(child, id, `${path}.t${index}`, true);
        });
      }
    } else if (node.nodeName === "#text" && "value" in node) {
      nodes.push({
        kind: "text",
        id: htmlNodeId(file, path),
        parent,
        origin: span(node.sourceCodeLocation),
        inert,
        value: node.value,
      });
    }
    if ("childNodes" in node)
      node.childNodes.forEach((child, index) => {
        visit(child, current, `${path}.${index}`, childrenInert);
      });
  }
  visit(document, null, "0", false);
  return { file, nodes, errors };
}
