import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { type DefaultTreeAdapterTypes, parse } from "parse5";
import type { ViteHtmlEntry, ViteHtmlLimitation } from "../vtypes/builders.js";

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

function isViteDependency(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "vite" in value &&
    typeof value.vite === "string"
  );
}

function declaresVite(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  return (
    ("dependencies" in value && isViteDependency(value.dependencies)) ||
    ("devDependencies" in value && isViteDependency(value.devDependencies)) ||
    ("optionalDependencies" in value &&
      isViteDependency(value.optionalDependencies))
  );
}

/** A source candidate for Vite's default HTML entry; builder configuration remains authoritative. */
export function discoverViteHtmlEntry(project: string): ViteHtmlEntry {
  const root = resolve(project);
  const manifest = resolve(root, "package.json");
  const file = resolve(root, "index.html");
  if (!existsSync(manifest) || !existsSync(file)) return { kind: "not-found" };
  try {
    const contents: unknown = JSON.parse(readFileSync(manifest, "utf8"));
    if (!declaresVite(contents)) return { kind: "not-found" };
  } catch {
    return { kind: "error", code: "VITE_MANIFEST_INVALID" };
  }
  let html: string;
  let realRoot: string;
  try {
    html = readFileSync(file, "utf8");
    realRoot = realpathSync(root);
  } catch {
    return { kind: "error", code: "VITE_HTML_READ_FAILED" };
  }
  const document = parse(html, { sourceCodeLocationInfo: true });
  const elements: HtmlElement[] = [];
  function visit(node: HtmlNode): void {
    if ("tagName" in node) elements.push(node);
    if ("childNodes" in node) for (const child of node.childNodes) visit(child);
  }
  visit(document);
  const limitations: ViteHtmlLimitation[] = [];
  const scripts: string[] = [];
  const base = elements.find(
    (element) =>
      element.tagName === "base" &&
      element.attrs.some((attribute) => attribute.name === "href"),
  );
  const location = (element: HtmlElement): ViteHtmlLimitation["origin"] => ({
    file,
    start: element.sourceCodeLocation?.startOffset ?? 0,
    end: element.sourceCodeLocation?.endOffset ?? 0,
  });
  if (base)
    limitations.push({ code: "BASE_URL_UNRESOLVED", origin: location(base) });
  for (const element of elements) {
    if (element.tagName !== "script") continue;
    const type = element.attrs
      .find((attribute) => attribute.name === "type")
      ?.value.trim()
      .toLowerCase();
    const origin = location(element);
    if (type !== "module") {
      if (
        !type ||
        type === "text/javascript" ||
        type === "application/javascript"
      )
        limitations.push({ code: "CLASSIC_SCRIPT_NOT_ANALYZED", origin });
      continue;
    }
    const src = element.attrs.find(
      (attribute) => attribute.name === "src",
    )?.value;
    if (!src) {
      limitations.push({ code: "INLINE_MODULE_SCRIPT_UNSUPPORTED", origin });
      continue;
    }
    if (base) continue;
    const normalized = src.trim();
    if (
      /^[a-z][a-z\d+.-]*:/i.test(normalized) ||
      normalized.startsWith("//") ||
      normalized.startsWith("\\\\")
    ) {
      limitations.push({ code: "EXTERNAL_SCRIPT_NOT_ANALYZED", origin });
      continue;
    }
    let url: URL;
    try {
      url = new URL(src, "https://briefingjs.invalid/index.html");
    } catch {
      limitations.push({ code: "ENTRY_FILE_MISSING", origin });
      continue;
    }
    if (url.origin !== "https://briefingjs.invalid") {
      limitations.push({ code: "EXTERNAL_SCRIPT_NOT_ANALYZED", origin });
      continue;
    }
    if (url.search || url.hash) {
      limitations.push({ code: "ENTRY_QUERY_UNSUPPORTED", origin });
      continue;
    }
    let path: string;
    try {
      path = resolve(realRoot, `.${decodeURIComponent(url.pathname)}`);
      const physical = realpathSync(path);
      const within = relative(realRoot, physical);
      if (
        within === ".." ||
        within.startsWith(`..${sep}`) ||
        isAbsolute(within)
      ) {
        limitations.push({ code: "ENTRY_OUTSIDE_PROJECT", origin });
        continue;
      }
      if (!statSync(physical).isFile()) throw new Error("not a file");
      path = physical;
    } catch {
      limitations.push({ code: "ENTRY_FILE_MISSING", origin });
      continue;
    }
    if (!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(path)) {
      limitations.push({ code: "ENTRY_FORMAT_UNSUPPORTED", origin });
      continue;
    }
    if (!scripts.includes(path)) scripts.push(path);
  }
  if (!scripts.length) {
    if (!limitations.length)
      limitations.push({
        code: "NO_MODULE_ENTRY",
        origin: { file, start: 0, end: 0 },
      });
    return { kind: "unsupported", limitations };
  }
  return { kind: "found", file, scripts, limitations };
}
