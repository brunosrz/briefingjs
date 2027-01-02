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
import { analyzeHtml } from "../src/parser/html.ts";
import { analyzeHtmlScripts } from "../src/parser/html-scripts.ts";

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "briefing-html-scripts-"));
  dirs.push(root);
  mkdirSync(join(root, "js"));
  return root;
}

test("alcança scripts locais e seus imports sem executar código", () => {
  const root = fixture();
  writeFileSync(
    join(root, "js", "main.js"),
    `import { toggle } from './theme.js'; throw new Error('não executar');`,
  );
  writeFileSync(
    join(root, "js", "theme.js"),
    `export function toggle() { return 'dark'; }`,
  );
  const html = analyzeHtml(
    join(root, "index.html"),
    `<!doctype html><script type="module" src="js/main.js?v=1"></script>`,
  );
  const result = analyzeHtmlScripts(root, html);
  expect(result.scripts).toEqual([
    expect.objectContaining({
      kind: "external",
      mode: "module",
      src: "js/main.js?v=1",
      file: join(root, "js", "main.js"),
    }),
  ]);
  expect(result.graph).toMatchObject({
    ok: true,
    modules: expect.arrayContaining([
      expect.objectContaining({ file: join(root, "js", "main.js") }),
      expect.objectContaining({ file: join(root, "js", "theme.js") }),
    ]),
  });
});

test("script inline tem coordenadas de fonte rastreáveis; JSON e importmap não viram JavaScript", () => {
  const root = fixture(),
    file = join(root, "index.html");
  const source = `<!doctype html><script>const a = 1;</script><script type="application/ld+json">{ "name": "example" }</script><script type="importmap">{ "imports": {} }</script>`;
  const result = analyzeHtmlScripts(root, analyzeHtml(file, source));
  expect(result.scripts).toEqual([
    expect.objectContaining({
      kind: "inline",
      mode: "classic",
      contentOrigin: {
        file,
        start: source.indexOf("const a"),
        end: source.indexOf("</script>"),
      },
      analysis: expect.objectContaining({ ok: true }),
    }),
  ]);
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "HTML_IMPORT_MAP_UNRESOLVED" }),
      expect.objectContaining({ code: "HTML_CLASSIC_SCRIPT_SCOPE_UNRESOLVED" }),
    ]),
  );
});

test("não segue src externo nem symlink fora do projeto, nem trata import bare como relativo", () => {
  const root = fixture();
  const outside = fixture();
  writeFileSync(join(outside, "js", "private.js"), "secret();");
  symlinkSync(
    join(outside, "js", "private.js"),
    join(root, "js", "outside.js"),
  );
  writeFileSync(join(root, "js", "main.js"), `import x from 'pkg';`);
  writeFileSync(join(root, "js", "pkg.js"), "throw 1;");
  const html = analyzeHtml(
    join(root, "index.html"),
    `<!doctype html><script src="https://example.com/app.js"></script><script src="js/outside.js"></script><script type="module" src="js/main.js"></script>`,
  );
  const result = analyzeHtmlScripts(root, html);
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "HTML_SCRIPT_EXTERNAL" }),
      expect.objectContaining({ code: "HTML_SCRIPT_OUTSIDE_PROJECT" }),
    ]),
  );
  expect(result.graph).toMatchObject({
    ok: true,
    limitations: expect.arrayContaining([
      expect.objectContaining({ code: "MODULE_UNRESOLVED", specifier: "pkg" }),
    ]),
  });
});

test("erro sintático no script inline fica explícito na análise", () => {
  const root = fixture();
  const html = analyzeHtml(
    join(root, "index.html"),
    "<!doctype html><script>const = ;</script>",
  );
  const result = analyzeHtmlScripts(root, html);
  expect(result.limitations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "HTML_INLINE_SCRIPT_PARSE_FAILED" }),
    ]),
  );
  expect(result.scripts).toEqual([
    expect.objectContaining({
      analysis: expect.objectContaining({ ok: false }),
    }),
  ]);
});

test("conecta callback inline à origem virtual sem fingir vínculo com nó HTML", () => {
  const root = fixture();
  const html = analyzeHtml(
    join(root, "index.html"),
    '<!doctype html><button id="b">OK</button><script>document.querySelector("#b").addEventListener("click", () => save());</script>',
  );
  const result = analyzeHtmlScripts(root, html);
  expect(result.interactions).toEqual([
    expect.objectContaining({
      binding: expect.objectContaining({ kind: "listener-call" }),
      handler: expect.objectContaining({ kind: "inline-function" }),
    }),
  ]);
  expect(result.interactions[0].element).toBeUndefined();
});
