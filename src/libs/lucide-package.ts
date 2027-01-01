import { readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { SourceExternalReference } from "../vtypes/components.js";
import type {
  LucideSourceEvidence,
  LucideSourceInventory,
  LucideSourceLimitation,
} from "../vtypes/lucide.js";
import { analyzeLucideEntry, analyzeLucideIcon } from "./lucide-source.js";

const MAX_BYTES = 4 * 1024 * 1024;
interface Package {
  readonly root: string;
  readonly version: string;
  readonly entry: string;
}
function safeRead(
  root: string,
  path: string,
): { file: string; source: string } | null {
  try {
    const file = realpathSync(path);
    const rel = relative(root, file);
    if (
      rel === ".." ||
      rel.startsWith(`..${sep}`) ||
      isAbsolute(rel) ||
      !statSync(file).isFile() ||
      statSync(file).size > MAX_BYTES
    )
      return null;
    return { file, source: readFileSync(file, "utf8") };
  } catch {
    return null;
  }
}
function findPackage(from: string): Package | null {
  try {
    let current = dirname(
      realpathSync(createRequire(from).resolve("lucide-react")),
    );
    for (let i = 0; i < 16; i++) {
      const metadata = safeRead(current, resolve(current, "package.json"));
      if (metadata) {
        const value: unknown = JSON.parse(metadata.source);
        if (
          typeof value === "object" &&
          value !== null &&
          "name" in value &&
          value.name === "lucide-react" &&
          "version" in value &&
          typeof value.version === "string" &&
          "module" in value &&
          typeof value.module === "string"
        ) {
          const root = realpathSync(current);
          const entry = safeRead(root, resolve(root, value.module));
          return entry
            ? { root, version: value.version, entry: entry.file }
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
/** Package module is source evidence only; the active builder entry and rendered output remain unconfirmed. */
export function inspectLucidePackages(
  references: readonly SourceExternalReference[],
): LucideSourceInventory {
  const groups = new Map<
    string,
    { pkg: Package; refs: SourceExternalReference[] }
  >();
  const limitations: LucideSourceLimitation[] = [];
  const packageByFile = new Map<string, Package | null>();
  for (const ref of references) {
    if (ref.specifier !== "lucide-react" || ref.members.length !== 0) continue;
    let pkg = packageByFile.get(ref.origin.file);
    if (pkg === undefined) {
      pkg = findPackage(ref.origin.file);
      packageByFile.set(ref.origin.file, pkg);
    }
    if (!pkg) {
      limitations.push({
        code: "LUCIDE_PACKAGE_UNAVAILABLE",
        packageRoot: null,
        exported: ref.exported,
      });
      continue;
    }
    const group = groups.get(pkg.root) ?? { pkg, refs: [] };
    group.refs.push(ref);
    groups.set(pkg.root, group);
  }
  const icons: LucideSourceEvidence[] = [];
  for (const { pkg, refs } of groups.values()) {
    const entry = safeRead(pkg.root, pkg.entry);
    if (!entry) {
      limitations.push({
        code: "LUCIDE_ENTRY_UNAVAILABLE",
        packageRoot: pkg.root,
        exported: null,
      });
      continue;
    }
    const indexed = analyzeLucideEntry(
      entry.file,
      entry.source,
      refs.map((ref) => ref.exported),
    );
    if (!indexed.ok) {
      limitations.push({
        code: indexed.code,
        packageRoot: pkg.root,
        exported: null,
      });
      continue;
    }
    const cache = new Map<string, ReturnType<typeof analyzeLucideIcon>>();
    for (const item of indexed.exports) {
      const iconFile = safeRead(
        pkg.root,
        resolve(dirname(entry.file), item.specifier),
      );
      if (!iconFile) {
        limitations.push({
          code: "LUCIDE_ENTRY_UNAVAILABLE",
          packageRoot: pkg.root,
          exported: item.name,
        });
        continue;
      }
      let result = cache.get(iconFile.file);
      if (!result) {
        result = analyzeLucideIcon(iconFile.file, iconFile.source);
        cache.set(iconFile.file, result);
      }
      if (!result.ok) {
        limitations.push({
          code: result.code,
          packageRoot: pkg.root,
          exported: item.name,
        });
        continue;
      }
      icons.push({
        exported: item.name,
        packageRoot: pkg.root,
        version: pkg.version,
        entry: entry.file,
        icon: result.icon,
        uses: refs
          .filter((ref) => ref.exported === item.name)
          .map((ref) => ref.origin),
      });
    }
  }
  return { icons, limitations };
}
