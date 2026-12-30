import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-install-"));
  roots.push(root);
  return root;
}
function pkg(path, name, dependencies = {}) {
  mkdirSync(path, { recursive: true });
  writeFileSync(
    join(path, "package.json"),
    JSON.stringify({ name, version: "1.0.0", dependencies }),
  );
}
function run(root) {
  return spawnSync(
    "python3",
    [resolve("tools/install_runtime.py"), root, join(root, "output")],
    { encoding: "utf8" },
  );
}
test("instala dependências transitivas de links Bun até a última camada", () => {
  const root = fixture();
  pkg(root, "project", { a: "1" });
  const store = join(root, "node_modules/.bun");
  pkg(join(store, "a@1/node_modules/a"), "a", { b: "1" });
  pkg(join(store, "a@1/node_modules/b"), "b", { c: "1" });
  pkg(join(root, "node_modules/c"), "c");
  symlinkSync(join(store, "a@1/node_modules/a"), join(root, "node_modules/a"));
  const result = run(root);
  expect(result.status).toBe(0);
  const manifest = join(
    root,
    "output/node_modules/a/node_modules/b/node_modules/c/package.json",
  );
  expect(JSON.parse(readFileSync(manifest, "utf8")).name).toBe("c");
});
test("falha ao faltar dependência transitiva", () => {
  const root = fixture();
  pkg(root, "project", { a: "1" });
  pkg(join(root, "node_modules/a"), "a", { absent: "1" });
  const result = run(root);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("absent");
});
test("preserva versões distintas de uma mesma dependência", () => {
  const root = fixture();
  pkg(root, "project", { a: "1", b: "1" });
  pkg(join(root, "node_modules/a"), "a", { shared: "1" });
  pkg(join(root, "node_modules/b"), "b", { shared: "2" });
  pkg(join(root, "node_modules/a/node_modules/shared"), "shared-one");
  pkg(join(root, "node_modules/b/node_modules/shared"), "shared-two");
  expect(run(root).status).toBe(0);
  for (const [parent, name] of [
    ["a", "shared-one"],
    ["b", "shared-two"],
  ]) {
    const manifest = join(
      root,
      `output/node_modules/${parent}/node_modules/shared/package.json`,
    );
    expect(JSON.parse(readFileSync(manifest, "utf8")).name).toBe(name);
  }
});

test("instalação anterior sobrevive quando falta dependência de runtime", () => {
  const root = fixture();
  pkg(root, "project", { absent: "1" });
  const prefix = join(root, "prefix");
  const prior = join(prefix, "share/briefingjs");
  mkdirSync(prior, { recursive: true });
  writeFileSync(join(prior, "sentinel"), "instalação anterior");
  symlinkSync(resolve("tools"), join(root, "tools"));
  const script = `
import ast, os, shutil, subprocess, sys, tempfile
source = open(sys.argv[1], encoding='utf-8').read()
tree = ast.parse(source)
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'fazer_install']
def rodar(command):
    if command[0] == 'node_modules/.bin/tsc':
        return 0
    return subprocess.run(command, check=False).returncode
namespace = dict(os=os, shutil=shutil, subprocess=subprocess, sys=sys, tempfile=tempfile,
    garantir_dependencias=lambda **kwargs: 0, prefixo=lambda: sys.argv[2], rodar=rodar)
exec(compile(ast.Module(body=functions, type_ignores=[]), sys.argv[1], 'exec'), namespace)
sys.exit(namespace['fazer_install'](None, None, None))
`;
  const result = spawnSync(
    "python3",
    ["-c", script, resolve("SConstruct"), prefix],
    { cwd: root, encoding: "utf8" },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("absent");
  expect(readFileSync(join(prior, "sentinel"), "utf8")).toBe(
    "instalação anterior",
  );
});
