import { afterEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectLucidePackages } from "../src/libs/lucide-package.ts";

const temporary = [];
afterEach(() => {
  for (const path of temporary.splice(0))
    rmSync(path, { recursive: true, force: true });
});
test("não acompanha reexport que aponta por symlink para fora do pacote", () => {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-lucide-"));
  temporary.push(root);
  const pkg = join(root, "node_modules", "lucide-react");
  mkdirSync(join(pkg, "dist", "esm", "icons"), { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "lucide-react",
      version: "1",
      main: "dist/index.cjs",
      module: "dist/esm/index.mjs",
    }),
  );
  writeFileSync(join(pkg, "dist", "index.cjs"), "module.exports={}");
  writeFileSync(
    join(pkg, "dist", "esm", "index.mjs"),
    "export {default as Search} from './icons/search.mjs'",
  );
  const outside = join(root, "outside.mjs");
  writeFileSync(outside, "sensitive");
  symlinkSync(outside, join(pkg, "dist", "esm", "icons", "search.mjs"));
  const ref = {
    specifier: "lucide-react",
    exported: "Search",
    members: [],
    origin: { file: join(root, "entry.tsx"), start: 0, end: 1 },
  };
  const result = inspectLucidePackages([ref]);
  expect(result.icons).toEqual([]);
  expect(result.limitations).toEqual([
    expect.objectContaining({
      code: "LUCIDE_ENTRY_UNAVAILABLE",
      exported: "Search",
    }),
  ]);
});
