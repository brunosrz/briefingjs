import ts from "typescript-ast";
import { analyzeSource } from "../parser/source.js";
import type { SourceGraphEdge, SourceSpan } from "../vtypes/modules.js";
import type {
  RouteReconciliation,
  RouteReconciliationLimitation,
  TanStackManifestAnalysis,
  TanStackManifestEntry,
  TanStackSourceRoute,
} from "../vtypes/routes.js";

/** Reads TanStack's source route metadata, without treating it as proof of a build. */
export function analyzeTanStackManifest(
  file: string,
  content: string,
): TanStackManifestAnalysis {
  const analysis = analyzeSource(file, content);
  if (!analysis.ok) return { ok: false, code: analysis.code };
  const imports = new Map<string, string>();
  for (const item of analysis.imports) {
    for (const binding of item.bindings) {
      if (
        binding.kind === "named" &&
        binding.imported === "Route" &&
        !binding.typeOnly
      )
        imports.set(binding.local, item.specifier);
    }
  }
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
  // Generated child aliases are assigned from an imported Route via .update().
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        !declaration.initializer ||
        !ts.isCallExpression(declaration.initializer)
      )
        continue;
      const call = declaration.initializer.expression;
      if (
        !ts.isPropertyAccessExpression(call) ||
        call.name.text !== "update" ||
        !ts.isIdentifier(call.expression)
      )
        continue;
      const imported = imports.get(call.expression.text);
      if (imported) imports.set(declaration.name.text, imported);
    }
  }
  const entries: TanStackManifestEntry[] = [];
  const limitations: Extract<
    TanStackManifestAnalysis,
    { readonly ok: true }
  >["limitations"][number][] = [];
  for (const statement of source.statements) {
    if (
      !ts.isModuleDeclaration(statement) ||
      !ts.isStringLiteral(statement.name) ||
      statement.name.text !== "@tanstack/react-router" ||
      !statement.body ||
      !ts.isModuleBlock(statement.body)
    )
      continue;
    for (const declaration of statement.body.statements) {
      if (
        !ts.isInterfaceDeclaration(declaration) ||
        declaration.name.text !== "FileRoutesByPath"
      )
        continue;
      for (const member of declaration.members) {
        if (
          !ts.isPropertySignature(member) ||
          !member.type ||
          !ts.isTypeLiteralNode(member.type)
        ) {
          limitations.push({
            code: "ROUTE_MANIFEST_ENTRY_UNRESOLVED",
            origin: span(member),
          });
          continue;
        }
        let id: string | null = null;
        let fullPath: string | null = null;
        let specifier: string | null = null;
        let parentSpecifier: string | null = null;
        for (const field of member.type.members) {
          if (
            !ts.isPropertySignature(field) ||
            !field.name ||
            !ts.isIdentifier(field.name) ||
            !field.type
          )
            continue;
          if (
            (field.name.text === "id" || field.name.text === "fullPath") &&
            ts.isLiteralTypeNode(field.type) &&
            ts.isStringLiteral(field.type.literal)
          ) {
            if (field.name.text === "id") id = field.type.literal.text;
            else fullPath = field.type.literal.text;
          }
          if (
            field.name.text === "preLoaderRoute" &&
            ts.isTypeQueryNode(field.type) &&
            ts.isIdentifier(field.type.exprName)
          )
            specifier = imports.get(field.type.exprName.text) ?? null;
          if (field.name.text === "parentRoute") {
            if (
              ts.isTypeQueryNode(field.type) &&
              ts.isIdentifier(field.type.exprName)
            )
              parentSpecifier = imports.get(field.type.exprName.text) ?? null;
            if (parentSpecifier === null)
              limitations.push({
                code: "ROUTE_MANIFEST_PARENT_UNRESOLVED",
                origin: span(field),
              });
          }
        }
        if (id === null || fullPath === null || specifier === null) {
          limitations.push({
            code: "ROUTE_MANIFEST_ENTRY_UNRESOLVED",
            origin: span(member),
          });
          continue;
        }
        entries.push({
          id,
          fullPath,
          specifier,
          parentSpecifier,
          origin: span(member),
        });
      }
    }
  }
  return { ok: true, entries, limitations };
}

/** Match both the route id and the module graph edge; never infer an unmatched URL. */
export function reconcileTanStackRoutes(
  routes: readonly TanStackSourceRoute[],
  entries: readonly TanStackManifestEntry[],
  edges: readonly Pick<
    SourceGraphEdge,
    "from" | "target" | "specifier" | "kind"
  >[],
): RouteReconciliation {
  const consumed = new Set<number>();
  const limitations: RouteReconciliationLimitation[] = [];
  const reconciled = routes.map((route) => {
    const matches = entries
      .map((entry, index) => ({ entry, index }))
      .filter(
        ({ entry }) =>
          entry.id === route.id &&
          edges.some(
            (edge) =>
              edge.kind === "import" &&
              edge.from === entry.origin.file &&
              edge.specifier === entry.specifier &&
              edge.target === route.origin.file,
          ),
      );
    if (matches.length !== 1) {
      limitations.push({
        code: matches.length
          ? "ROUTE_MANIFEST_AMBIGUOUS"
          : "SOURCE_ROUTE_UNMATCHED",
        id: route.id,
        origin: route.origin,
      });
      for (const match of matches) consumed.add(match.index);
      return { ...route, manifest: null };
    }
    const match = matches[0];
    if (!match) throw new Error("route manifest match missing");
    consumed.add(match.index);
    const parentTargets = new Set(
      edges
        .filter(
          (edge) =>
            edge.kind === "import" &&
            edge.from === match.entry.origin.file &&
            edge.specifier === match.entry.parentSpecifier,
        )
        .map((edge) => edge.target),
    );
    const parentFile =
      parentTargets.size === 1
        ? parentTargets.values().next().value
        : undefined;
    if (match.entry.parentSpecifier !== null && !parentFile)
      limitations.push({
        code: "ROUTE_PARENT_UNRESOLVED",
        id: route.id,
        origin: match.entry.origin,
      });
    return {
      ...route,
      manifest: {
        fullPath: match.entry.fullPath,
        origin: match.entry.origin,
        parent: parentFile ? { file: parentFile } : null,
      },
    };
  });
  entries.forEach((entry, index) => {
    if (!consumed.has(index))
      limitations.push({
        code: "ROUTE_MANIFEST_UNMATCHED",
        id: entry.id,
        origin: entry.origin,
      });
  });
  return { routes: reconciled, limitations };
}
