import { dirname, resolve } from "node:path";
import ts from "typescript-ast";
import type {
  ModuleResolution,
  ResolutionOrigin,
  TypeScriptResolver,
} from "../vtypes/modules.js";

function resolveModule(
  from: string,
  specifier: string,
  options: ts.CompilerOptions,
  origin: ResolutionOrigin,
): ModuleResolution {
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    /\.css$/i.test(specifier) &&
    !/[?#%\\]/.test(specifier)
  ) {
    const path = resolve(dirname(from), specifier);
    if (ts.sys.fileExists(path))
      return {
        kind: "resolved",
        engine: "source",
        format: "css-relative",
        path,
        from,
        specifier,
        external: false,
      };
  }
  const resolved = ts.resolveModuleName(
    specifier,
    from,
    options,
    ts.sys,
  ).resolvedModule;
  if (!resolved) return { kind: "unresolved", ...origin, from, specifier };
  return {
    kind: "resolved",
    ...origin,
    path: resolved.resolvedFileName,
    from,
    specifier,
    external: resolved.isExternalLibraryImport ?? false,
  };
}

/** Syntax-level fallback when no tsconfig exists; builder resolution remains unconfirmed. */
export function createInferredTypeScriptResolver(
  root: string,
): TypeScriptResolver {
  const origin: ResolutionOrigin = {
    engine: "typescript-inferred",
    root: resolve(root),
  };
  const options: ts.CompilerOptions = {
    allowJs: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
  };
  return {
    ok: true,
    files: [],
    resolve: (from, specifier) =>
      resolveModule(from, specifier, options, origin),
  };
}

export function createTypeScriptResolver(
  configFile: string,
): TypeScriptResolver {
  const configPath = resolve(configFile);
  const config = ts.readJsonConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonSourceFileConfigFileContent(
    config,
    ts.sys,
    dirname(configPath),
    undefined,
    configPath,
  );
  if (parsed.errors.length) {
    return {
      ok: false,
      code: "CONFIG_INVALID",
      diagnostics: parsed.errors.map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      ),
    };
  }
  return {
    ok: true,
    files: [...parsed.fileNames].sort(),
    resolve(from, specifier) {
      return resolveModule(from, specifier, parsed.options, {
        engine: "typescript",
        config: configPath,
      });
    },
  };
}
