import { dirname, resolve } from "node:path";
import ts from "typescript-ast";
import type { TypeScriptResolver } from "../vtypes/modules.js";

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
        parsed.options,
        ts.sys,
      ).resolvedModule;
      if (!resolved)
        return {
          kind: "unresolved",
          engine: "typescript",
          config: configPath,
          from,
          specifier,
        };
      return {
        kind: "resolved",
        engine: "typescript",
        config: configPath,
        path: resolved.resolvedFileName,
        from,
        specifier,
        external: resolved.isExternalLibraryImport ?? false,
      };
    },
  };
}
