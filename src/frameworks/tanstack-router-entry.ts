import ts from "typescript-ast";
import type { TanStackRouterCandidate } from "../vtypes/routes.js";

/** Identify an exported router wired to an imported route tree, not a filename convention. */
export function findTanStackRouterEntry(
  file: string,
  content: string,
): TanStackRouterCandidate | null {
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const factories = new Set<string>();
  const imports = new Map<string, string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.importClause ||
      statement.importClause.isTypeOnly
    )
      continue;
    const specifier = statement.moduleSpecifier.text;
    const bindings = statement.importClause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const item of bindings.elements) {
      if (item.isTypeOnly) continue;
      imports.set(item.name.text, specifier);
      if (
        specifier === "@tanstack/react-router" &&
        (item.propertyName ?? item.name).text === "createRouter"
      )
        factories.add(item.name.text);
    }
  }
  function candidate(
    expression: ts.Expression,
    shadowed: ReadonlySet<string>,
  ): TanStackRouterCandidate | null {
    if (
      !ts.isCallExpression(expression) ||
      !ts.isIdentifier(expression.expression) ||
      !factories.has(expression.expression.text) ||
      shadowed.has(expression.expression.text)
    )
      return null;
    const options = expression.arguments[0];
    if (!options || !ts.isObjectLiteralExpression(options)) return null;
    for (const property of options.properties) {
      let binding: string | null = null;
      if (
        ts.isShorthandPropertyAssignment(property) &&
        property.name.text === "routeTree"
      )
        binding = property.name.text;
      if (
        ts.isPropertyAssignment(property) &&
        ts.isIdentifier(property.name) &&
        property.name.text === "routeTree" &&
        ts.isIdentifier(property.initializer)
      )
        binding = property.initializer.text;
      if (!binding || shadowed.has(binding)) continue;
      const routeTreeImport = imports.get(binding);
      if (!routeTreeImport?.startsWith(".")) continue;
      return {
        kind: "tanstack-router-candidate",
        file,
        routeTreeImport,
        origin: {
          file,
          start: expression.getStart(source),
          end: expression.getEnd(),
        },
      };
    }
    return null;
  }
  for (const statement of source.statements) {
    if (
      !ts.canHaveModifiers(statement) ||
      !ts
        .getModifiers(statement)
        ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    )
      continue;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (declaration.initializer) {
          const found = candidate(declaration.initializer, new Set());
          if (found) return found;
        }
      }
    }
    if (ts.isFunctionDeclaration(statement) && statement.body) {
      const shadowed = new Set<string>();
      function bind(name: ts.BindingName): void {
        if (ts.isIdentifier(name)) shadowed.add(name.text);
        else
          for (const element of name.elements)
            if (ts.isBindingElement(element)) bind(element.name);
      }
      for (const parameter of statement.parameters) bind(parameter.name);
      for (const item of statement.body.statements) {
        if (ts.isVariableStatement(item))
          for (const declaration of item.declarationList.declarations)
            bind(declaration.name);
        if (
          (ts.isFunctionDeclaration(item) || ts.isClassDeclaration(item)) &&
          item.name
        )
          shadowed.add(item.name.text);
      }
      for (const item of statement.body.statements)
        if (ts.isReturnStatement(item) && item.expression) {
          const found = candidate(item.expression, shadowed);
          if (found) return found;
        }
    }
  }
  return null;
}
