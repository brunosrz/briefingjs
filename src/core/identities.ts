import { createHash } from "node:crypto";
import type { ComponentId, ComponentUseId } from "../vtypes/components.js";
import type { HtmlNodeId } from "../vtypes/html.js";
import type { MarkupNodeId } from "../vtypes/modules.js";

function digestIdentity(
  kind: "component" | "use" | "markup" | "html",
  file: string,
  symbol: string,
  start: number,
): string {
  if (!file || !symbol) throw new Error("IDENTITY_SOURCE_EMPTY");
  if (!Number.isSafeInteger(start) || start < 0) {
    throw new Error("IDENTITY_SOURCE_POSITION_INVALID");
  }
  return createHash("sha256")
    .update(JSON.stringify([kind, file, symbol, start]))
    .digest("hex");
}

export function componentId(
  file: string,
  symbol: string,
  start: number,
): ComponentId {
  return digestIdentity("component", file, symbol, start) as ComponentId;
}

export function useId(
  file: string,
  symbol: string,
  start: number,
  owner: ComponentId,
): ComponentUseId {
  if (!owner) throw new Error("IDENTITY_OWNER_EMPTY");
  return digestIdentity(
    "use",
    file,
    JSON.stringify([owner, symbol]),
    start,
  ) as ComponentUseId;
}

export function markupId(file: string, start: number): MarkupNodeId {
  return digestIdentity("markup", file, "markup", start) as MarkupNodeId;
}

export function htmlNodeId(file: string, path: string): HtmlNodeId {
  return digestIdentity("html", file, path, 0) as HtmlNodeId;
}
