import { realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { LocalResourceResolver } from "../vtypes/resources.js";

/** Resolve a source URL without network access or escaping the authorized project root. */
export function createLocalResourceResolver(
  project: string,
  format: RegExp,
): LocalResourceResolver {
  const root = realpathSync(project);
  return (from, raw) => {
    const value = raw.trim();
    if (/^[a-z][a-z\d+.-]*:/i.test(value) || value.startsWith("//"))
      return { kind: "error", reason: "external" };
    if (!value || value.startsWith("/") || value.includes("\\"))
      return { kind: "error", reason: "url-unsupported" };
    const path = value.split(/[?#]/, 1)[0];
    if (!path) return { kind: "error", reason: "url-unsupported" };
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return { kind: "error", reason: "url-unsupported" };
    }
    if (
      !decoded ||
      decoded.includes("\\") ||
      decoded.includes("\0") ||
      isAbsolute(decoded)
    )
      return { kind: "error", reason: "url-unsupported" };
    const lexical = resolve(dirname(from), decoded);
    const within = (file: string): boolean => {
      const path = relative(root, file);
      return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
    };
    if (!within(lexical)) return { kind: "error", reason: "outside-project" };
    let file: string;
    try {
      file = realpathSync(lexical);
    } catch {
      return { kind: "error", reason: "not-found" };
    }
    if (!within(file)) return { kind: "error", reason: "outside-project" };
    try {
      if (!statSync(file).isFile())
        return { kind: "error", reason: "not-found" };
    } catch {
      return { kind: "error", reason: "not-found" };
    }
    if (!format.test(file))
      return { kind: "error", reason: "format-unsupported" };
    return { kind: "file", file };
  };
}
