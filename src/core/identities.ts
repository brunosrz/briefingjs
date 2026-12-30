import { createHash } from "node:crypto";
import type { ComponentId, ComponentUseId } from "../vtypes/components.js";

function digestIdentity(
  kind: "component" | "use",
  file: string,
  symbol: string,
): string {
  if (!file || !symbol) throw new Error("IDENTITY_SOURCE_EMPTY");
  return createHash("sha256")
    .update(JSON.stringify([kind, file, symbol]))
    .digest("hex");
}

export function componentId(file: string, symbol: string): ComponentId {
  return digestIdentity("component", file, symbol) as ComponentId;
}

export function useId(
  file: string,
  symbol: string,
  start: number,
): ComponentUseId {
  if (!Number.isSafeInteger(start) || start < 0) {
    throw new Error("IDENTITY_SOURCE_POSITION_INVALID");
  }
  if (!file || !symbol) throw new Error("IDENTITY_SOURCE_EMPTY");
  return createHash("sha256")
    .update(JSON.stringify(["use", file, symbol, start]))
    .digest("hex") as ComponentUseId;
}
