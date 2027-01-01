import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { protectOutputDirectory } from "../src/detect/output-ignore.ts";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
function fixture(git = true) {
  const root = mkdtempSync(join(tmpdir(), "briefing-ignore-"));
  dirs.push(root);
  if (git) {
    const r = spawnSync("git", ["init", "-q", root]);
    if (r.status !== 0) throw new Error("git init failed");
  }
  return root;
}
function ignored(root, path) {
  return (
    spawnSync("git", [
      "-C",
      root,
      "check-ignore",
      "-q",
      "--no-index",
      "--",
      `./${path}`,
    ]).status === 0
  );
}

test("acrescenta regra específica e idempotente preservando conteúdo anterior", () => {
  const root = fixture();
  const file = join(root, ".gitignore");
  writeFileSync(file, "node_modules/\n!important");
  const result = protectOutputDirectory(root, "export/tanstack");
  expect(result).toMatchObject({ ok: true, action: "added" });
  expect(readFileSync(file, "utf8")).toBe(
    "node_modules/\n!important\n/export/tanstack/\n",
  );
  expect(ignored(root, "export/tanstack/")).toBe(true);
  expect(ignored(root, "export/other/")).toBe(false);
  expect(protectOutputDirectory(root, "export/tanstack")).toMatchObject({
    ok: true,
    action: "already-ignored",
  });
  expect(
    readFileSync(file, "utf8").match(/\/export\/tanstack\//g),
  ).toHaveLength(1);
});

test("reconhece regra anterior que cobre diretório sem duplicá-la", () => {
  const root = fixture();
  const file = join(root, ".gitignore");
  writeFileSync(file, "/export/\n");
  expect(protectOutputDirectory(root, "export/tanstack")).toMatchObject({
    ok: true,
    action: "already-ignored",
  });
  expect(readFileSync(file, "utf8")).toBe("/export/\n");
});

test("recusa saída já rastreada: ignore não protege arquivo no índice", () => {
  const root = fixture();
  mkdirSync(join(root, "export", "site"), { recursive: true });
  writeFileSync(join(root, "export", "site", "data.json"), "private");
  const add = spawnSync("git", [
    "-C",
    root,
    "add",
    "-f",
    "--",
    "export/site/data.json",
  ]);
  expect(add.status).toBe(0);
  expect(protectOutputDirectory(root, "export/site")).toMatchObject({
    ok: false,
    code: "OUTPUT_ALREADY_TRACKED",
  });
  expect(existsSync(join(root, ".gitignore"))).toBe(false);
});

test("rejeita caminho externo, raiz, newline e symlink de saída sem alterar arquivos", () => {
  const root = fixture(),
    outside = fixture(false);
  symlinkSync(outside, join(root, "linked"));
  for (const path of ["../outside", ".", "bad\nname", "linked/export"])
    expect(protectOutputDirectory(root, path).ok).toBe(false);
  expect(existsSync(join(root, ".gitignore"))).toBe(false);
});

test("escapa metacaracteres gitignore e não ignora diretório parecido", () => {
  const root = fixture();
  const target = "out [draft] #1!";
  expect(protectOutputDirectory(root, target)).toMatchObject({
    ok: true,
    action: "added",
  });
  expect(ignored(root, `${target}/`)).toBe(true);
  expect(ignored(root, "out d #1!/")).toBe(false);
});

test("recusa .gitignore symlink ou diretório sem gravar fora do projeto", () => {
  const root = fixture(),
    outside = fixture(false),
    file = join(outside, "outside");
  writeFileSync(file, "preserve");
  symlinkSync(file, join(root, ".gitignore"));
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: false,
    code: "GITIGNORE_UNSAFE",
  });
  expect(readFileSync(file, "utf8")).toBe("preserve");
});

test("fora de repositório mantém apenas uma declaração literal sem alegar proteção Git", () => {
  const root = fixture(false),
    file = join(root, ".gitignore");
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: true,
    action: "added",
    git: "not-repository",
  });
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: true,
    action: "already-declared",
    git: "not-repository",
  });
  expect(readFileSync(file, "utf8")).toBe("/out/\n");
});

test("não repete regra existente quando uma negação posterior a desativa", () => {
  const root = fixture();
  const file = join(root, ".gitignore");
  writeFileSync(file, "/out/\n!/out/\n");
  const result = protectOutputDirectory(root, "out");
  expect(result).toMatchObject({ ok: true, action: "added" });
  const lines = readFileSync(file, "utf8").split("\n");
  expect(lines.filter((x) => x === "/out/")).toHaveLength(1);
  expect(ignored(root, "out/")).toBe(true);
});

test("variáveis GIT_DIR externas não desviam a inspeção do projeto", () => {
  const root = fixture(),
    other = fixture();
  const prior = process.env.GIT_DIR;
  process.env.GIT_DIR = join(other, ".git");
  try {
    expect(protectOutputDirectory(root, "generated")).toMatchObject({
      ok: true,
      action: "added",
      git: "repository",
    });
  } finally {
    if (prior === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = prior;
  }
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("/generated/\n");
  expect(existsSync(join(other, ".gitignore"))).toBe(false);
});

test("não transforma arquivo .gitignore nem diretório Git em pasta de saída", () => {
  const root = fixture();
  mkdirSync(join(root, "nested", ".git"), { recursive: true });
  expect(protectOutputDirectory(root, ".gitignore")).toMatchObject({
    ok: false,
    code: "OUTPUT_UNSAFE",
  });
  expect(protectOutputDirectory(root, "nested/.git/data")).toMatchObject({
    ok: false,
    code: "OUTPUT_UNSAFE",
  });
  expect(existsSync(join(root, ".gitignore"))).toBe(false);
});

test("CLI aplica proteção explícita e recusa argumentos incompletos", () => {
  const root = fixture();
  const result = spawnSync(
    "bun",
    [
      join(process.cwd(), "src/cli/index.ts"),
      "protect-output",
      root,
      "--directory",
      "export/site",
    ],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    ok: true,
    action: "added",
    git: "repository",
  });
  expect(ignored(root, "export/site/")).toBe(true);
  const invalid = spawnSync(
    "bun",
    [join(process.cwd(), "src/cli/index.ts"), "protect-output", root],
    { encoding: "utf8" },
  );
  expect(invalid.status).not.toBe(0);
});

test("protege nomes literais com caracteres especiais sem ampliar o padrão", () => {
  for (const path of [
    "-assets",
    ":cache",
    "trailing ",
    "nested/a\\b",
    "a[xy]*?z",
  ]) {
    const root = fixture();
    expect(protectOutputDirectory(root, path)).toMatchObject({
      ok: true,
      action: "added",
    });
    expect(ignored(root, `${path}/`)).toBe(true);
  }
});

test("detecta arquivos rastreados mesmo se regra anterior já ignora a pasta", () => {
  const root = fixture();
  mkdirSync(join(root, "out"), { recursive: true });
  writeFileSync(join(root, "out", "file.fig"), "x");
  writeFileSync(join(root, ".gitignore"), "/out/\n");
  const add = spawnSync("git", ["-C", root, "add", "-f", "--", "out/file.fig"]);
  expect(add.status).toBe(0);
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: false,
    code: "OUTPUT_ALREADY_TRACKED",
  });
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("/out/\n");
});

test("não altera conteúdo quando ambas as regras equivalentes estão em conflito", () => {
  const root = fixture(),
    file = join(root, ".gitignore");
  const content = "/out/\n/out\n!/out/\n";
  writeFileSync(file, content);
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: false,
    code: "GITIGNORE_RULE_CONFLICT",
  });
  expect(readFileSync(file, "utf8")).toBe(content);
});

test("não confunde exclusão local do Git com regra compartilhável de .gitignore", () => {
  const root = fixture(),
    exclude = join(root, ".git", "info", "exclude");
  writeFileSync(exclude, "/out/\n");
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: true,
    action: "added",
  });
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("/out/\n");
});

test("não confunde arquivo global de exclusões com regra compartilhável", () => {
  const root = fixture(),
    other = fixture(false),
    global = join(other, "ignore");
  writeFileSync(global, "/out/\n");
  const configured = spawnSync("git", [
    "-C",
    root,
    "config",
    "core.excludesFile",
    global,
  ]);
  expect(configured.status).toBe(0);
  expect(protectOutputDirectory(root, "out")).toMatchObject({
    ok: true,
    action: "added",
  });
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("/out/\n");
});

test("regra usa .gitignore mais próximo quando negação aninhada sobrescreve a raiz", () => {
  const root = fixture();
  mkdirSync(join(root, "export"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), "/export/site/\n");
  const nested = join(root, "export", ".gitignore");
  writeFileSync(nested, "!/site/\n");
  expect(protectOutputDirectory(root, "export/site")).toMatchObject({
    ok: true,
    action: "added",
  });
  expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe(
    "/export/site/\n",
  );
  expect(readFileSync(nested, "utf8")).toBe("!/site/\n/site/\n");
  expect(ignored(root, "export/site/")).toBe(true);
});

test("recusa .gitignore aninhado que aponta para fora do projeto", () => {
  const root = fixture(),
    outside = fixture(false);
  mkdirSync(join(root, "export"), { recursive: true });
  const external = join(outside, "ignore");
  writeFileSync(external, "preservar");
  symlinkSync(external, join(root, "export", ".gitignore"));
  expect(protectOutputDirectory(root, "export/site")).toMatchObject({
    ok: false,
    code: "GITIGNORE_UNSAFE",
  });
  expect(readFileSync(external, "utf8")).toBe("preservar");
  expect(existsSync(join(root, ".gitignore"))).toBe(false);
});

test("não altera arquivos quando exclusão local de ancestral impede regra específica", () => {
  const root = fixture(),
    other = fixture(false),
    global = join(other, "ignore");
  mkdirSync(join(root, "export"), { recursive: true });
  const nested = join(root, "export", ".gitignore");
  writeFileSync(nested, "!/site/\n");
  writeFileSync(global, "/export/\n");
  expect(
    spawnSync("git", ["-C", root, "config", "core.excludesFile", global])
      .status,
  ).toBe(0);
  expect(protectOutputDirectory(root, "export/site")).toMatchObject({
    ok: false,
    code: "OUTPUT_ANCESTOR_IGNORED_LOCALLY",
  });
  expect(readFileSync(nested, "utf8")).toBe("!/site/\n");
  expect(existsSync(join(root, ".gitignore"))).toBe(false);
});

test("CLI aceita nome literal iniciado por dois hífens como valor de diretório", () => {
  const root = fixture();
  const result = spawnSync(
    "bun",
    [
      join(process.cwd(), "src/cli/index.ts"),
      "protect-output",
      root,
      "--directory",
      "--cache",
    ],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  expect(ignored(root, "--cache/")).toBe(true);
});

test("configuração GIT_LITERAL_PATHSPECS herdada não invalida consulta ao índice", () => {
  const root = fixture();
  const prior = process.env.GIT_LITERAL_PATHSPECS;
  process.env.GIT_LITERAL_PATHSPECS = "1";
  try {
    expect(protectOutputDirectory(root, ":cache")).toMatchObject({
      ok: true,
      action: "added",
    });
  } finally {
    if (prior === undefined) delete process.env.GIT_LITERAL_PATHSPECS;
    else process.env.GIT_LITERAL_PATHSPECS = prior;
  }
});
