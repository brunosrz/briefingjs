// Project evidence: what detect/extract for frameworks and
// builders consume. Built from a lab/project folder inventory
// (package.json of every lab + config files + file list), never
// from executing the project. Dependencies/scripts are typed
// string maps, not raw bags.

export interface ProjectEvidence {
  /** Relative file paths in the project, POSIX separators. */
  files: readonly string[];
  /** Merged dependencies + devDependencies from package.json. */
  dependencies: Readonly<Record<string, string>>;
  /** Scripts from package.json. */
  scripts: Readonly<Record<string, string>>;
  /** Text of small config files, keyed by relative path. */
  configTexts: Readonly<Record<string, string>>;
}

export function hasDependency(
  evidence: ProjectEvidence,
  ...names: string[]
): string | null {
  for (const name of names)
    if (evidence.dependencies[name] !== undefined) return name;
  return null;
}

export function hasFile(
  evidence: ProjectEvidence,
  ...names: string[]
): string | null {
  for (const name of names) if (evidence.files.includes(name)) return name;
  return null;
}

const CONFIG_EXTENSIONS = ["ts", "mts", "js", "mjs", "cjs", "json"] as const;

/** Config files present for the given bases, e.g. "vite.config". */
export function configFilesOf(
  evidence: ProjectEvidence,
  bases: readonly string[],
): string[] {
  const found: string[] = [];
  for (const base of bases)
    for (const ext of CONFIG_EXTENSIONS) {
      const name = `${base}.${ext}`;
      if (evidence.files.includes(name)) found.push(name);
    }
  return found;
}

/** True when any config text matches the pattern. */
export function configTextMatches(
  evidence: ProjectEvidence,
  pattern: RegExp,
): boolean {
  return Object.values(evidence.configTexts).some((text) => pattern.test(text));
}

export function filesUnder(
  evidence: ProjectEvidence,
  prefix: string,
): string[] {
  return evidence.files.filter((file) => file.startsWith(prefix));
}

export function filesMatching(
  evidence: ProjectEvidence,
  pattern: RegExp,
): string[] {
  return evidence.files.filter((file) => pattern.test(file));
}
