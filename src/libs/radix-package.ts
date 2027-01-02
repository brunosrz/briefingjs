import { readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { SourceExternalReference } from "../vtypes/components.js";
import type {
  RadixSourceEvidence,
  RadixSourceInventory,
  RadixSourceLimitation,
} from "../vtypes/radix.js";
import { indexRadixEntry } from "./radix-source.js";

const MAX_BYTES = 4 * 1024 * 1024;
interface Package {
  readonly root: string;
  readonly version: string;
  readonly entry: string;
  readonly source: string;
}
function safeRead(
  root: string,
  path: string,
): { file: string; source: string } | null {
  try {
    const file = realpathSync(path),
      rel = relative(root, file),
      info = statSync(file);
    if (
      rel === ".." ||
      rel.startsWith(`..${sep}`) ||
      isAbsolute(rel) ||
      !info.isFile() ||
      info.size > MAX_BYTES
    )
      return null;
    return { file, source: readFileSync(file, "utf8") };
  } catch {
    return null;
  }
}
function findPackage(from: string, specifier: string): Package | null {
  try {
    let current = dirname(realpathSync(createRequire(from).resolve(specifier)));
    for (let i = 0; i < 16; i++) {
      const metadata = safeRead(current, resolve(current, "package.json"));
      if (metadata) {
        const value: unknown = JSON.parse(metadata.source);
        if (
          typeof value === "object" &&
          value !== null &&
          "name" in value &&
          value.name === specifier &&
          "version" in value &&
          typeof value.version === "string" &&
          "module" in value &&
          typeof value.module === "string"
        ) {
          const root = realpathSync(current),
            entry = safeRead(root, resolve(root, value.module));
          return entry
            ? {
                root,
                version: value.version,
                entry: entry.file,
                source: entry.source,
              }
            : null;
        }
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  } catch {
    return null;
  }
  return null;
}
/** Inspect the installed ESM candidate, without executing code or asserting the builder selection. */
export function inspectRadixPackages(
  references: readonly SourceExternalReference[],
): RadixSourceInventory {
  const cache = new Map<string, Package | null>();
  const groups = new Map<
    string,
    { pkg: Package; specifier: string; refs: SourceExternalReference[] }
  >();
  const limitations: RadixSourceLimitation[] = [];
  for (const ref of references) {
    if (!/^@radix-ui\/react-[a-z0-9-]+$/.test(ref.specifier)) continue;
    if (ref.members.length) {
      limitations.push({
        code: "RADIX_MEMBER_UNSUPPORTED",
        specifier: ref.specifier,
        packageRoot: null,
        exported: ref.exported,
      });
      continue;
    }
    const key = JSON.stringify([ref.origin.file, ref.specifier]);
    let pkg = cache.get(key);
    if (pkg === undefined) {
      pkg = findPackage(ref.origin.file, ref.specifier);
      cache.set(key, pkg);
    }
    if (!pkg) {
      limitations.push({
        code: "RADIX_PACKAGE_UNAVAILABLE",
        specifier: ref.specifier,
        packageRoot: null,
        exported: ref.exported,
      });
      continue;
    }
    const group = groups.get(pkg.root) ?? {
      pkg,
      specifier: ref.specifier,
      refs: [],
    };
    group.refs.push(ref);
    groups.set(pkg.root, group);
  }
  const exports: RadixSourceEvidence[] = [];
  for (const { pkg, specifier, refs } of groups.values()) {
    const inspect = indexRadixEntry(pkg.entry, pkg.source);
    for (const name of new Set(refs.map((ref) => ref.exported))) {
      const result = inspect([name]);
      if (!result.ok) {
        limitations.push({
          code: result.code,
          specifier,
          packageRoot: pkg.root,
          exported: name,
        });
        continue;
      }
      const item = result.exports[0];
      if (!item) continue;
      exports.push({
        ...item,
        exported: name,
        specifier,
        packageRoot: pkg.root,
        version: pkg.version,
        entry: pkg.entry,
        uses: refs.filter((ref) => ref.exported === name),
      });
    }
  }
  return { exports, limitations };
}
