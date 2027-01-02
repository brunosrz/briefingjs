import { once } from "node:events";
import {
  createWriteStream,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  ViteBuildState,
  ViteWorkerCode,
} from "../vtypes/vite-build-runner.js";
import { createViteObserver } from "./vite-observer.js";

function projectVite():
  | { kind: "found"; path: string }
  | { kind: "missing" | "unresolved" } {
  const roots: string[] = [];
  let current = process.cwd();
  while (true) {
    try {
      const pkg = realpathSync(resolve(current, "node_modules", "vite"));
      const manifest = realpathSync(resolve(pkg, "package.json"));
      const manifestRelative = relative(pkg, manifest);
      const stat = statSync(manifest);
      if (
        manifestRelative !== "" &&
        manifestRelative !== ".." &&
        !manifestRelative.startsWith(`..${sep}`) &&
        !isAbsolute(manifestRelative) &&
        stat.isFile() &&
        stat.size <= 1024 * 1024
      ) {
        const value: unknown = JSON.parse(readFileSync(manifest, "utf8"));
        if (
          typeof value === "object" &&
          value !== null &&
          "name" in value &&
          value.name === "vite"
        )
          roots.push(pkg);
      }
    } catch {
      /* No installed package at this ancestor. */
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  if (!roots.length) return { kind: "missing" };
  try {
    const path = realpathSync(
      createRequire(resolve(process.cwd(), "package.json")).resolve("vite"),
    );
    const belongs = roots.some((root) => {
      const rel = relative(root, path);
      return (
        rel !== "" &&
        rel !== ".." &&
        !rel.startsWith(`..${sep}`) &&
        !isAbsolute(rel)
      );
    });
    return belongs ? { kind: "found", path } : { kind: "unresolved" };
  } catch {
    return { kind: "unresolved" };
  }
}

async function main(): Promise<void> {
  const strict = process.argv[2] === "1";
  const observer = createViteObserver({ failOnError: strict });
  let code: ViteWorkerCode = "OK";
  let build: ViteBuildState = "not-started";
  let viteVersion: string | null = null;
  const runtime =
    "bun" in process.versions
      ? "bun"
      : "deno" in process.versions
        ? "other"
        : process.release.name === "node"
          ? "node"
          : "other";
  const vite = projectVite();
  if (vite.kind === "missing") code = "VITE_NOT_INSTALLED";
  if (vite.kind === "unresolved") code = "VITE_LOAD_FAILED";
  if (vite.kind === "found") {
    let loaded: unknown;
    try {
      loaded = await import(pathToFileURL(vite.path).href);
    } catch {
      code = "VITE_LOAD_FAILED";
    }
    if (code === "OK") {
      try {
        if (
          typeof loaded === "object" &&
          loaded !== null &&
          "version" in loaded &&
          typeof loaded.version === "string" &&
          loaded.version.length <= 80 &&
          /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(loaded.version)
        )
          viteVersion = loaded.version;
      } catch {
        /* Optional metadata is not a build gate. */
      }
      if (
        typeof loaded !== "object" ||
        loaded === null ||
        !("createBuilder" in loaded) ||
        typeof loaded.createBuilder !== "function"
      )
        code = "VITE_BUILDER_UNSUPPORTED";
      else {
        try {
          const builder: unknown = await Reflect.apply(
            loaded.createBuilder,
            undefined,
            [{ plugins: [observer.plugin] }],
          );
          if (
            typeof builder !== "object" ||
            builder === null ||
            !("buildApp" in builder) ||
            typeof builder.buildApp !== "function"
          )
            code = "VITE_BUILDER_UNSUPPORTED";
          else {
            build = "failed";
            await Reflect.apply(builder.buildApp, builder, []);
            build = "succeeded";
          }
        } catch {
          if (strict && observer.snapshot().failures.length) {
            code = "VITE_OBSERVATION_ABORTED_BUILD";
            build = "aborted-by-observer";
          } else {
            code = "VITE_BUILD_FAILED";
            build = "failed";
          }
        }
      }
    }
  }
  const snapshot = observer.snapshot();
  const stream = createWriteStream("", { fd: 3, autoClose: false });
  stream.on("error", () => {});
  async function send(value: unknown): Promise<void> {
    if (!stream.write(`${JSON.stringify(value)}\n`))
      await once(stream, "drain");
  }
  await send({ kind: "header", code, build, viteVersion, runtime });
  for (const value of snapshot.transforms)
    await send({ kind: "transform", value });
  for (const value of snapshot.modules) await send({ kind: "module", value });
  for (const value of snapshot.failures) await send({ kind: "failure", value });
  for (const value of snapshot.nitro) await send({ kind: "nitro", value });
  await send({ kind: "end", ok: snapshot.ok });
  await new Promise<void>((done, reject) => {
    stream.once("error", reject);
    stream.end(done);
  });
}
main().catch(() => {
  process.exitCode = 1;
});
