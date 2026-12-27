// Shared typed helpers for lib handlers: attribute parsing and
// text collection over the captured tree. No raw bags: JSON state
// written by capture is parsed field by field.

import type { CaptureNode } from "../core/model.js";

export function attr(node: CaptureNode, name: string): string | null {
  return node.attributes?.[name] ?? null;
}

export function intAttr(node: CaptureNode, name: string): number | null {
  const raw = attr(node, name);
  if (raw === null) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isNaN(value) ? null : value;
}

export function floatAttr(node: CaptureNode, name: string): number | null {
  const raw = attr(node, name);
  if (raw === null) return null;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
}

export function titleOf(node: CaptureNode): string | null {
  return attr(node, "aria-label") ?? attr(node, "data-briefing-lib-title");
}

/** All visible text under a node, depth-first, space-joined. */
export function collectText(node: CaptureNode): string {
  const parts: string[] = [];
  const walk = (current: CaptureNode): void => {
    if (current.text?.trim()) parts.push(current.text.trim());
    for (const child of current.children) walk(child);
  };
  walk(node);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export function findAll(
  node: CaptureNode,
  predicate: (candidate: CaptureNode) => boolean,
): CaptureNode[] {
  const found: CaptureNode[] = [];
  const walk = (current: CaptureNode): void => {
    if (predicate(current)) found.push(current);
    for (const child of current.children) walk(child);
  };
  walk(node);
  return found;
}

/** Frame wrapper every lib emit shares: marks the node as emitted. */
export function libFrame(
  node: CaptureNode,
  kind: string,
  extraClasses: string[],
  children: CaptureNode[],
  extraAttributes: Record<string, string> = {},
): CaptureNode {
  const { text: _collapsedText, ...rest } = node;
  return {
    ...rest,
    classes: [...node.classes, "lib-frame", `lib-${kind}`, ...extraClasses],
    styles: { ...node.styles, overflow: "hidden" },
    attributes: {
      ...node.attributes,
      "data-briefing-lib": kind,
      ...extraAttributes,
    },
    children,
  };
}

export function textNode(
  tag: string,
  className: string,
  text: string,
  styles: Record<string, string> = {},
): CaptureNode {
  return { tag, classes: [className], styles, text, children: [] };
}
