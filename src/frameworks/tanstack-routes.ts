import ts from "typescript-ast";
import { analyzeSource } from "../parser/source.js";
import type { SourceSpan } from "../vtypes/modules.js";
import type {
  RouteAnalysisLimitation,
  RouteComponent,
  TanStackRouteAnalysis,
  TanStackSourceLayout,
  TanStackSourceRoute,
} from "../vtypes/routes.js";

/** Finds source route declarations; router ids need builder evidence before they become URLs. */
export function analyzeTanStackRoutes(
  file: string,
  content: string,
): TanStackRouteAnalysis {
  const analysis = analyzeSource(file, content);
  if (!analysis.ok) return { ok: false, code: analysis.code };
  const factories = new Map<string, "file" | "root" | "root-context">();
  for (const item of analysis.imports) {
    if (item.specifier !== "@tanstack/react-router") continue;
    for (const binding of item.bindings) {
      if (binding.kind !== "named" || binding.typeOnly) continue;
      if (binding.imported === "createFileRoute")
        factories.set(binding.local, "file");
      if (binding.imported === "createRootRoute")
        factories.set(binding.local, "root");
      if (binding.imported === "createRootRouteWithContext")
        factories.set(binding.local, "root-context");
    }
  }
  if (!factories.size)
    return { ok: true, routes: [], layouts: [], limitations: [] };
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
  const routes: TanStackSourceRoute[] = [];
  const layouts: TanStackSourceLayout[] = [];
  const limitations: RouteAnalysisLimitation[] = [];
  for (const statement of source.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.modifiers?.some(
        (item) => item.kind === ts.SyntaxKind.ExportKeyword,
      )
    )
      continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        declaration.name.text !== "Route" ||
        !declaration.initializer ||
        !ts.isCallExpression(declaration.initializer)
      )
        continue;
      const outer = declaration.initializer;
      const factoryCall = outer.expression;
      let kind: "file" | "root" | "root-context" | undefined;
      let routeId: ts.StringLiteral | null = null;
      if (ts.isIdentifier(factoryCall)) {
        kind = factories.get(factoryCall.text);
        if (kind !== "root") continue;
      } else if (
        ts.isCallExpression(factoryCall) &&
        ts.isIdentifier(factoryCall.expression)
      ) {
        kind = factories.get(factoryCall.expression.text);
        if (kind !== "file" && kind !== "root-context") continue;
        if (kind === "file") {
          const argument = factoryCall.arguments[0];
          if (!argument || !ts.isStringLiteral(argument)) {
            limitations.push({
              code: "ROUTE_ID_UNRESOLVED",
              origin: span(factoryCall),
            });
            continue;
          }
          routeId = argument;
        }
      } else continue;
      let component: RouteComponent = { kind: "absent" };
      const hooks: ("beforeLoad" | "loader")[] = [];
      const options = outer.arguments[0];
      if (!options || !ts.isObjectLiteralExpression(options)) {
        limitations.push({
          code: "ROUTE_OPTIONS_UNRESOLVED",
          origin: span(outer),
        });
      } else {
        for (const property of options.properties) {
          if (
            ts.isSpreadAssignment(property) ||
            ts.isComputedPropertyName(property.name)
          ) {
            limitations.push({
              code: "ROUTE_OPTIONS_UNRESOLVED",
              origin: span(property),
            });
            continue;
          }
          if (
            !property.name ||
            (!ts.isIdentifier(property.name) &&
              !ts.isStringLiteral(property.name))
          )
            continue;
          const name = property.name.text;
          if (name === "loader" || name === "beforeLoad") hooks.push(name);
          if (name === "component" && ts.isPropertyAssignment(property)) {
            const value = property.initializer;
            component = ts.isIdentifier(value)
              ? { kind: "reference", name: value.text, origin: span(value) }
              : { kind: "expression", origin: span(value) };
          } else if (
            name === "component" &&
            ts.isShorthandPropertyAssignment(property)
          ) {
            component = {
              kind: "reference",
              name,
              origin: span(property.name),
            };
          }
        }
      }
      if (kind === "root" || kind === "root-context") {
        layouts.push({
          framework: "tanstack-router",
          id: "__root__",
          component,
          hooks,
          origin: span(declaration),
        });
      } else if (routeId) {
        const params = [...routeId.text.matchAll(/\$([\w]+)?/g)].map(
          (match) => match[1] ?? "*",
        );
        routes.push({
          framework: "tanstack-router",
          id: routeId.text,
          availability: params.length ? "parameterized" : "static-id",
          parameters: params,
          component,
          hooks,
          origin: span(declaration),
        });
      }
    }
  }
  return { ok: true, routes, layouts, limitations };
}
