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
import { discoverViteHtmlEntry } from "../src/builders/vite-html-entry.ts";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
function project(html) {
  const root = mkdtempSync(join(tmpdir(), "briefingjs-vite-html-"));
  dirs.push(root);
  mkdirSync(join(root, "src"));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ devDependencies: { vite: "8" } }),
  );
  writeFileSync(join(root, "index.html"), html);
  writeFileSync(join(root, "src", "main.tsx"), "export const ready = true;");
  return root;
}
test("ignora comentário e lê script module pelo HTML válido", () => {
  const root = project(
    `<!-- <script type="module" src="/missing.ts"></script> --><script src='/src/main.tsx' type='module'></script>`,
  );
  expect(discoverViteHtmlEntry(root)).toMatchObject({
    kind: "found",
    file: join(root, "index.html"),
    scripts: [join(root, "src", "main.tsx")],
    limitations: [],
  });
});
test("script remoto, inline e consulta permanecem limitações explícitas", () => {
  const root = project(
    `<script type="module" src="/src/main.tsx"></script><script type="module" src="https://example.com/app.js"></script><script type="module">import './inline'</script><script type="module" src="/src/main.tsx?raw"></script>`,
  );
  const result = discoverViteHtmlEntry(root);
  expect(result.kind).toBe("found");
  expect(result.limitations.map((x) => x.code)).toEqual([
    "EXTERNAL_SCRIPT_NOT_ANALYZED",
    "INLINE_MODULE_SCRIPT_UNSUPPORTED",
    "ENTRY_QUERY_UNSUPPORTED",
  ]);
});
test("não segue symlink do script para fora do projeto", () => {
  const root = project(`<script type="module" src="/src/escape.ts"></script>`);
  const outside = project("");
  symlinkSync(join(outside, "src", "main.tsx"), join(root, "src", "escape.ts"));
  expect(discoverViteHtmlEntry(root)).toMatchObject({
    kind: "unsupported",
    limitations: [expect.objectContaining({ code: "ENTRY_OUTSIDE_PROJECT" })],
  });
});
test("HTML sem contrato Vite não é escolhido como entrada Vite", () => {
  const root = project(`<script type="module" src="/src/main.tsx"></script>`);
  writeFileSync(join(root, "package.json"), "{}");
  expect(discoverViteHtmlEntry(root)).toEqual({ kind: "not-found" });
});

test("scripts clássicos são limitações explícitas, não somem do inventário", () => {
  const root = project(
    `<script src="/src/legacy.js"></script><script type="module" src="/src/main.tsx"></script>`,
  );
  const result = discoverViteHtmlEntry(root);
  expect(result.kind).toBe("found");
  expect(result.limitations).toEqual([
    expect.objectContaining({ code: "CLASSIC_SCRIPT_NOT_ANALYZED" }),
  ]);
});

test("base URL não é adivinhada e impede escolher entrada incorreta", () => {
  const root = project(
    `<base href="https://outside.example/"><script type="module" src="/src/main.tsx"></script>`,
  );
  expect(discoverViteHtmlEntry(root)).toMatchObject({
    kind: "unsupported",
    limitations: [expect.objectContaining({ code: "BASE_URL_UNRESOLVED" })],
  });
});

test("Vite com HTML sem módulo declara ausência de entrada", () => {
  const root = project("<h1>Olá</h1>");
  expect(discoverViteHtmlEntry(root)).toMatchObject({
    kind: "unsupported",
    limitations: [expect.objectContaining({ code: "NO_MODULE_ENTRY" })],
  });
});

test("URL absoluta externa nunca é tomada como arquivo local mesmo se usa origem sentinela", () => {
  const root = project(
    `<script type="module" src="https://briefingjs.invalid/src/main.tsx"></script>`,
  );
  expect(discoverViteHtmlEntry(root)).toMatchObject({
    kind: "unsupported",
    limitations: [
      expect.objectContaining({ code: "EXTERNAL_SCRIPT_NOT_ANALYZED" }),
    ],
  });
});
