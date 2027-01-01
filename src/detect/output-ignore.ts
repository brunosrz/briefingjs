import { spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  writeSync,
} from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { OutputIgnoreResult } from "../vtypes/output-ignore.js";

const MAX_GITIGNORE_BYTES = 8 * 1024 * 1024;
function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
function git(
  root: string,
  args: readonly string[],
  input?: string,
): { status: number | null; stdout: string; stderr: string; error: boolean } {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LC_ALL: "C",
    GIT_OPTIONAL_LOCKS: "0",
  };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_COMMON_DIR;
  delete env.GIT_LITERAL_PATHSPECS;
  delete env.GIT_GLOB_PATHSPECS;
  delete env.GIT_NOGLOB_PATHSPECS;
  delete env.GIT_ICASE_PATHSPECS;
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env,
    maxBuffer: 16 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error !== undefined,
  };
}
function escapedPath(path: string): string {
  return path
    .split(sep)
    .map((part) => part.replace(/[\\*?[\] !#]/g, "\\$&"))
    .join("/");
}
function projectIgnore(
  root: string,
  rel: string,
): "project" | "other" | "none" | "error" {
  const path = `.${sep}${rel}${sep}`;
  const check = git(root, ["check-ignore", "-q", "--no-index", "--", path]);
  if (check.error || (check.status !== 0 && check.status !== 1)) return "error";
  if (check.status === 1) return "none";
  const verbose = git(
    root,
    ["check-ignore", "-v", "-z", "--no-index", "--stdin"],
    `${path}\0`,
  );
  if (verbose.error || verbose.status !== 0) return "error";
  const source = verbose.stdout.split("\0")[0];
  if (!source) return "error";
  return !isAbsolute(source) &&
    (source === ".gitignore" || source.endsWith("/.gitignore"))
    ? "project"
    : "other";
}

/** Add a scoped rule without rewriting existing content; tracked output is never described as protected. */
export function protectOutputDirectory(
  project: string,
  output: string,
): OutputIgnoreResult {
  let root: string;
  try {
    root = realpathSync(project);
    if (!statSync(root).isDirectory())
      return { ok: false, code: "PROJECT_INVALID" };
  } catch {
    return { ok: false, code: "PROJECT_INVALID" };
  }
  if (!output || /[\0\r\n]/.test(output))
    return { ok: false, code: "OUTPUT_PATH_UNREPRESENTABLE" };
  const target = resolve(root, output);
  const rel = relative(root, target);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    return { ok: false, code: "OUTPUT_OUTSIDE_PROJECT" };
  const parts = rel.split(sep);
  if (parts.includes(".git") || parts.includes(".gitignore"))
    return { ok: false, code: "OUTPUT_UNSAFE" };
  let current = root;
  for (const part of parts) {
    current = resolve(current, part);
    try {
      const status = lstatSync(current);
      if (status.isSymbolicLink() || !status.isDirectory())
        return { ok: false, code: "OUTPUT_UNSAFE" };
    } catch (error) {
      if (!missing(error)) return { ok: false, code: "OUTPUT_UNSAFE" };
    }
  }
  let ignoreRoot = root;
  let ancestor = root;
  for (let index = 0; index < parts.length; index++) {
    const candidate = resolve(ancestor, ".gitignore");
    try {
      const status = lstatSync(candidate);
      if (status.isSymbolicLink() || !status.isFile())
        return { ok: false, code: "GITIGNORE_UNSAFE" };
      ignoreRoot = ancestor;
    } catch (error) {
      if (!missing(error)) return { ok: false, code: "GITIGNORE_UNSAFE" };
    }
    const part = parts[index];
    if (part) ancestor = resolve(ancestor, part);
  }
  const rule = `/${escapedPath(relative(ignoreRoot, target))}/`;
  const ignore = resolve(ignoreRoot, ".gitignore");
  const probe = git(root, ["rev-parse", "--is-inside-work-tree"]);
  let repo: boolean;
  if (!probe.error && probe.status === 0 && probe.stdout.trim() === "true")
    repo = true;
  else if (
    !probe.error &&
    probe.status === 128 &&
    probe.stderr.includes("not a git repository")
  )
    repo = false;
  else return { ok: false, code: "GIT_INSPECTION_FAILED" };
  const gitStatus = repo ? "repository" : "not-repository";
  if (repo) {
    const tracked = git(root, ["ls-files", "-z", "--", `:(literal)${rel}/`]);
    if (tracked.error || tracked.status !== 0)
      return { ok: false, code: "GIT_INSPECTION_FAILED" };
    if (tracked.stdout.length)
      return { ok: false, code: "OUTPUT_ALREADY_TRACKED" };
    const check = projectIgnore(root, rel);
    if (check === "project")
      return { ok: true, action: "already-ignored", git: gitStatus, rule };
    if (check === "error") return { ok: false, code: "GIT_INSPECTION_FAILED" };
    for (let count = 1; count < parts.length; count++) {
      const ancestorStatus = projectIgnore(
        root,
        parts.slice(0, count).join(sep),
      );
      if (ancestorStatus === "error")
        return { ok: false, code: "GIT_INSPECTION_FAILED" };
      if (ancestorStatus === "other")
        return { ok: false, code: "OUTPUT_ANCESTOR_IGNORED_LOCALLY" };
    }
  }
  let fd: number;
  try {
    fd = openSync(
      ignore,
      constants.O_RDWR |
        constants.O_APPEND |
        constants.O_CREAT |
        (constants.O_NOFOLLOW ?? 0),
      0o644,
    );
  } catch {
    return { ok: false, code: "GITIGNORE_WRITE_FAILED" };
  }
  let writtenRule = rule;
  try {
    const status = fstatSync(fd);
    if (!status.isFile()) return { ok: false, code: "GITIGNORE_UNSAFE" };
    if (status.size > MAX_GITIGNORE_BYTES)
      return { ok: false, code: "GITIGNORE_TOO_LARGE" };
    let content: Buffer;
    try {
      content = readFileSync(fd);
    } catch {
      return { ok: false, code: "GITIGNORE_READ_FAILED" };
    }
    const lines = content.toString("utf8").split(/\r?\n/);
    if (lines.includes(rule)) {
      if (!repo)
        return { ok: true, action: "already-declared", git: gitStatus, rule };
      const alternate = rule.slice(0, -1);
      if (lines.includes(alternate))
        return { ok: false, code: "GITIGNORE_RULE_CONFLICT" };
      writtenRule = alternate;
    }
    const last = content[content.length - 1];
    const addition = Buffer.from(
      `${content.length && last !== 10 ? "\n" : ""}${writtenRule}\n`,
      "utf8",
    );
    try {
      const currentStatus = lstatSync(ignore);
      if (
        currentStatus.isSymbolicLink() ||
        !currentStatus.isFile() ||
        currentStatus.dev !== status.dev ||
        currentStatus.ino !== status.ino ||
        realpathSync(ignoreRoot) !== ignoreRoot
      )
        return { ok: false, code: "GITIGNORE_UNSAFE" };
      if (
        currentStatus.size !== status.size ||
        currentStatus.mtimeMs !== status.mtimeMs
      )
        return { ok: false, code: "GITIGNORE_CHANGED" };
    } catch {
      return { ok: false, code: "GITIGNORE_UNSAFE" };
    }
    try {
      if (writeSync(fd, addition) !== addition.byteLength)
        return { ok: false, code: "GITIGNORE_WRITE_FAILED" };
    } catch {
      return { ok: false, code: "GITIGNORE_WRITE_FAILED" };
    }
  } finally {
    closeSync(fd);
  }
  if (repo) {
    if (projectIgnore(root, rel) !== "project")
      return { ok: false, code: "GITIGNORE_NOT_EFFECTIVE" };
  }
  return { ok: true, action: "added", git: gitStatus, rule: writtenRule };
}
