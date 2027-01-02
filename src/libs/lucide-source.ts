import ts from "typescript-ast";
import { analyzeSource } from "../parser/source.js";
import type {
  LucideAttribute,
  LucideEntryResult,
  LucideIconResult,
  LucideNode,
  LucideShape,
} from "../vtypes/lucide.js";
import type { SourceSpan } from "../vtypes/modules.js";

const MAX_SOURCE = 4 * 1024 * 1024;
const tags = new Set<string>([
  "path",
  "circle",
  "rect",
  "line",
  "ellipse",
  "polyline",
  "polygon",
]);
const attributes = new Set([
  "d",
  "cx",
  "cy",
  "r",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "width",
  "height",
  "rx",
  "ry",
  "points",
  "fill",
  "stroke",
  "strokeWidth",
  "strokeLinecap",
  "strokeLinejoin",
  "opacity",
  "fillRule",
  "clipRule",
]);
function shape(value: string): value is LucideShape {
  return tags.has(value);
}

/** Follow explicit default reexports; do not infer filenames from icon names. */
export function analyzeLucideEntry(
  file: string,
  content: string,
  names: readonly string[],
): LucideEntryResult {
  if (content.length > MAX_SOURCE)
    return { ok: false, code: "LUCIDE_SOURCE_INVALID" };
  const result = analyzeSource(file, content);
  if (!result.ok) return { ok: false, code: "LUCIDE_SOURCE_INVALID" };
  const found: { name: string; specifier: string; origin: SourceSpan }[] = [];
  for (const name of new Set(names)) {
    const matches = result.exports.filter(
      (item) =>
        item.kind === "named" &&
        !item.typeOnly &&
        item.local === "default" &&
        item.exported === name &&
        item.from !== null,
    );
    if (matches.length === 0)
      return { ok: false, code: "LUCIDE_EXPORT_UNRESOLVED" };
    if (matches.length !== 1)
      return { ok: false, code: "LUCIDE_EXPORT_AMBIGUOUS" };
    const item = matches[0];
    if (item?.kind !== "named" || !item.from || !item.from.startsWith("./"))
      return { ok: false, code: "LUCIDE_EXPORT_UNRESOLVED" };
    found.push({ name, specifier: item.from, origin: item.origin });
  }
  return { ok: true, exports: found };
}

/** Read literal icon nodes linked to the package factory without evaluating package code. */
export function analyzeLucideIcon(
  file: string,
  content: string,
): LucideIconResult {
  if (content.length > MAX_SOURCE || !analyzeSource(file, content).ok)
    return { ok: false, code: "LUCIDE_SOURCE_INVALID" };
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const span = (node: ts.Node): SourceSpan => ({
    file,
    start: node.getStart(source),
    end: node.getEnd(),
  });
  const factories = new Set<string>();
  const declarations = new Map<string, ts.Expression>();
  const declarationOrigins = new Map<string, SourceSpan>();
  const exports = new Set<string>();
  for (const statement of source.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === "../createLucideIcon.mjs" &&
      statement.importClause?.name &&
      !statement.importClause.isTypeOnly
    )
      factories.add(statement.importClause.name.text);
    if (
      ts.isVariableStatement(statement) &&
      (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
    )
      for (const item of statement.declarationList.declarations) {
        if (ts.isIdentifier(item.name) && item.initializer) {
          if (declarations.has(item.name.text))
            return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
          declarations.set(item.name.text, item.initializer);
          declarationOrigins.set(item.name.text, span(item.name));
        }
      }
    if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    )
      for (const item of statement.exportClause.elements)
        if (item.name.text === "default" && !item.isTypeOnly)
          exports.add((item.propertyName ?? item.name).text);
  }
  if (factories.size !== 1 || exports.size !== 1)
    return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
  const exported = [...exports][0];
  const componentOrigin = exported
    ? declarationOrigins.get(exported)
    : undefined;
  const factory = [...factories][0];
  const call = exported ? declarations.get(exported) : undefined;
  if (
    !call ||
    !exported ||
    !componentOrigin ||
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(call.expression) ||
    call.expression.text !== factory ||
    call.arguments.length !== 1 ||
    !call.arguments[0] ||
    !ts.isIdentifier(call.arguments[0])
  )
    return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
  const data = declarations.get(call.arguments[0].text);
  if (!data || !ts.isObjectLiteralExpression(data))
    return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
  function properties(
    node: ts.ObjectLiteralExpression,
  ): Map<string, ts.Expression> | null {
    const result = new Map<string, ts.Expression>();
    for (const item of node.properties) {
      if (
        !ts.isPropertyAssignment(item) ||
        (!ts.isIdentifier(item.name) && !ts.isStringLiteral(item.name)) ||
        result.has(item.name.text)
      )
        return null;
      result.set(item.name.text, item.initializer);
    }
    return result;
  }
  const props = properties(data);
  const name = props?.get("name");
  const size = props?.get("size");
  const list = props?.get("node");
  if (
    !name ||
    !ts.isStringLiteral(name) ||
    !name.text ||
    !size ||
    !ts.isNumericLiteral(size) ||
    !Number.isSafeInteger(Number(size.text)) ||
    Number(size.text) <= 0 ||
    Number(size.text) > 4096 ||
    !list ||
    !ts.isArrayLiteralExpression(list) ||
    list.elements.length > 1000
  )
    return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
  const nodes: LucideNode[] = [];
  for (const item of list.elements) {
    if (!ts.isArrayLiteralExpression(item) || item.elements.length !== 2)
      return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
    const tag = item.elements[0],
      attrs = item.elements[1];
    if (
      !tag ||
      !ts.isStringLiteral(tag) ||
      !shape(tag.text) ||
      !attrs ||
      !ts.isObjectLiteralExpression(attrs)
    )
      return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
    const values = properties(attrs);
    if (!values) return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
    const output: LucideAttribute[] = [];
    for (const [key, value] of values) {
      if (key === "key") {
        if (!ts.isStringLiteral(value))
          return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
        continue;
      }
      if (
        !attributes.has(key) ||
        (!ts.isStringLiteral(value) && !ts.isNumericLiteral(value)) ||
        value.text.length > 100000
      )
        return { ok: false, code: "LUCIDE_ICON_UNSUPPORTED" };
      output.push({ name: key, value: value.text, origin: span(value) });
    }
    nodes.push({ tag: tag.text, attributes: output, origin: span(item) });
  }
  return {
    ok: true,
    icon: {
      component: { file, symbol: exported, start: componentOrigin.start },
      name: name.text,
      size: Number(size.text),
      nodes,
      origin: span(data),
    },
  };
}
