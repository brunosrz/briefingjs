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
import { inspectRadixPackages } from "../src/libs/radix-package.ts";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
function setup() {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-radix-"));
  dirs.push(root);
  const pkg = join(root, "node_modules", "@radix-ui", "react-dialog");
  mkdirSync(join(pkg, "dist"), { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    JSON.stringify({
      name: "@radix-ui/react-dialog",
      version: "1.3.1",
      main: "dist/index.cjs",
      module: "dist/index.mjs",
    }),
  );
  writeFileSync(join(pkg, "dist", "index.cjs"), "throw Error('must not run')");
  const ref = (exported, start) => ({
    owner: "owner",
    tag: exported,
    origin: { file: join(root, "page.tsx"), start, end: start + 1 },
    specifier: "@radix-ui/react-dialog",
    exported,
    aliases: [],
    members: [],
    wrappers: [],
  });
  return { root, pkg, ref };
}
test("lê a entrada candidata instalada e mantém uso não resolvido separado", () => {
  const { pkg, ref } = setup();
  writeFileSync(
    join(pkg, "dist", "index.mjs"),
    "var Dialog=()=>null; export {Dialog as Root};",
  );
  const root = ref("Root", 1),
    missing = ref("Missing", 2);
  const result = inspectRadixPackages([root, missing]);
  expect(result.exports).toEqual([
    expect.objectContaining({
      exported: "Root",
      version: "1.3.1",
      definition: expect.objectContaining({ symbol: "Dialog" }),
      uses: [root],
    }),
  ]);
  expect(result.limitations).toContainEqual(
    expect.objectContaining({
      code: "RADIX_EXPORT_UNRESOLVED",
      exported: "Missing",
    }),
  );
});
test("rejeita entrada por symlink fora do pacote", () => {
  const { root, pkg, ref } = setup();
  const outside = join(root, "outside.mjs");
  writeFileSync(outside, "var Dialog=1; export {Dialog as Root}");
  symlinkSync(outside, join(pkg, "dist", "index.mjs"));
  const result = inspectRadixPackages([ref("Root", 1)]);
  expect(result.exports).toEqual([]);
  expect(result.limitations).toContainEqual(
    expect.objectContaining({ code: "RADIX_PACKAGE_UNAVAILABLE" }),
  );
});
test("não confunde outro pacote com Radix e não inventa membros aninhados", () => {
  const { pkg, ref } = setup();
  writeFileSync(
    join(pkg, "dist", "index.mjs"),
    "var Dialog=1; export {Dialog as Root}",
  );
  const ordinary = { ...ref("Root", 1), specifier: "not-radix" };
  const member = { ...ref("Root", 2), members: ["Child"] };
  const result = inspectRadixPackages([ordinary, member]);
  expect(result.exports).toEqual([]);
  expect(result.limitations).toContainEqual(
    expect.objectContaining({
      code: "RADIX_MEMBER_UNSUPPORTED",
      exported: "Root",
    }),
  );
});
