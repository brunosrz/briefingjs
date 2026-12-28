// Shared typed helpers for framework handlers: same
// detect/extract/emit shape as src/libs, over project evidence
// (files + package.json) instead of a captured DOM node. Emit
// produces the faithful structure frame (routes + components as
// selectable text) the .fig emission places beside the screens.

import type { CaptureNode } from "../core/model.js";
import type {
  FrameworkRoute,
  FrameworkState,
  ProjectEvidence,
} from "../vtypes/frameworks.js";
import {
  configFilesOf,
  filesMatching,
  hasDependency,
  hasFile,
} from "../vtypes/project.js";

export interface FrameworkHandler<State extends FrameworkState> {
  kind: State["kind"];
  priority: number;
  labs: readonly string[];
  detect: (evidence: ProjectEvidence) => boolean;
  extract: (evidence: ProjectEvidence) => State;
  emit: (state: State) => CaptureNode;
}

export { configFilesOf, filesMatching, hasDependency, hasFile };

/** Evidence lines for deps/configs that are actually present. */
export function evidenceOf(
  evidence: ProjectEvidence,
  deps: readonly string[],
  configs: readonly string[],
): string[] {
  const lines: string[] = [];
  for (const dep of deps)
    if (evidence.dependencies[dep] !== undefined)
      lines.push(`dependency ${dep}`);
  for (const config of configFilesOf(evidence, configs))
    lines.push(`config ${config}`);
  return lines;
}

/**
 * File-based routes: strip the route root prefix and extension,
 * drop index/page leaf names, turn [param] segments into :param.
 */
export function routesFromFiles(
  files: readonly string[],
  roots: readonly string[],
  leafNames: readonly string[] = ["index", "page", "+page", "route"],
): FrameworkRoute[] {
  const routes: FrameworkRoute[] = [];
  for (const file of files) {
    const root = roots.find((candidate) => file.startsWith(candidate));
    if (!root) continue;
    const rest = file.slice(root.length).replace(/\.[a-z]+$/i, "");
    const segments = rest.split("/").filter(Boolean);
    const leaf = segments[segments.length - 1];
    if (leaf !== undefined && leafNames.includes(leaf)) segments.pop();
    const path =
      "/" +
      segments
        .filter((segment) => !segment.startsWith("("))
        .map((segment) =>
          segment
            .replace(/^\[\.\.\.(.+)\]$/, "*$1")
            .replace(/^\[(.+)\]$/, ":$1"),
        )
        .join("/");
    routes.push({ path: path === "/" ? "/" : path.replace(/\/$/, ""), file });
  }
  return routes.sort((a, b) => a.path.localeCompare(b.path));
}

export function componentsFromFiles(
  evidence: ProjectEvidence,
  pattern: RegExp,
): string[] {
  return filesMatching(evidence, pattern)
    .map((file) => file.split("/").pop() ?? file)
    .sort();
}

function textNode(tag: string, className: string, text: string): CaptureNode {
  return {
    tag,
    classes: [className],
    styles: { "font-size": "12px", "line-height": "18px" },
    text,
    children: [],
  };
}

/** Structure frame every framework emit shares. */
export function frameworkFrame(
  state: FrameworkState,
  detailLines: readonly string[],
): CaptureNode {
  const children: CaptureNode[] = [
    textNode("h2", "framework-title", state.kind),
    ...detailLines.map((line) => textNode("p", "framework-detail", line)),
    ...state.routes.map((route) =>
      textNode("p", "framework-route", `${route.path}  (${route.file})`),
    ),
    ...(state.components.length
      ? [
          textNode(
            "p",
            "framework-components",
            `components: ${state.components.join(", ")}`,
          ),
        ]
      : []),
  ];
  return {
    tag: "section",
    classes: ["framework-frame", `framework-${state.kind}`],
    styles: { overflow: "hidden" },
    attributes: { "data-briefingjs-framework": state.kind },
    children,
  };
}
