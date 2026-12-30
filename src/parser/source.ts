import ts from "typescript-ast";
import type {
  DynamicImport,
  ImportBinding,
  JsxUse,
  SourceAnalysis,
  SourceFunction,
  SourceSpan,
  StaticImport,
} from "../vtypes/modules.js";

export function analyzeSource(file: string, content: string): SourceAnalysis {
  const diagnostics =
    ts.transpileModule(content, {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: {
        jsx: ts.JsxEmit.Preserve,
        module: ts.ModuleKind.ESNext,
      },
    }).diagnostics ?? [];
  const errors = diagnostics.filter(
    (item) => item.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length)
    return {
      ok: false,
      code: "SOURCE_SYNTAX_ERROR",
      diagnostics: errors.map((item) =>
        ts.flattenDiagnosticMessageText(item.messageText, "\n"),
      ),
    };
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const imports: StaticImport[] = [];
  const dynamic: DynamicImport[] = [];
  const jsx: JsxUse[] = [];
  const functions: SourceFunction[] = [];
  const span = (node: ts.Node): SourceSpan => ({
    file,
    start: node.getStart(source),
    end: node.getEnd(),
  });
  function visit(node: ts.Node, parentFunction: number | null): void {
    let functionStart = parentFunction;
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node)
    ) {
      const origin = span(node);
      functionStart = origin.start;
      const name =
        node.name && ts.isIdentifier(node.name)
          ? node.name.text
          : ts.isVariableDeclaration(node.parent) &&
              ts.isIdentifier(node.parent.name)
            ? node.parent.name.text
            : null;
      functions.push({
        name,
        kind: ts.isArrowFunction(node)
          ? "arrow"
          : ts.isMethodDeclaration(node)
            ? "method"
            : "function",
        origin,
      });
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      jsx.push({
        tag: node.tagName.getText(source),
        origin: span(node),
        functionStart,
      });
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.importClause;
      const bindings: ImportBinding[] = [];
      if (clause?.name)
        bindings.push({
          kind: "default",
          local: clause.name.text,
          typeOnly: clause.isTypeOnly,
        });
      const named = clause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) {
        bindings.push({
          kind: "namespace",
          local: named.name.text,
          typeOnly: clause.isTypeOnly,
        });
      } else if (named && ts.isNamedImports(named)) {
        for (const entry of named.elements) {
          bindings.push({
            kind: "named",
            imported: entry.propertyName?.text ?? entry.name.text,
            local: entry.name.text,
            typeOnly: clause.isTypeOnly || entry.isTypeOnly,
          });
        }
      }
      imports.push({
        specifier: node.moduleSpecifier.text,
        bindings,
        sideEffect: !clause,
        origin: span(node),
      });
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const argument = node.arguments[0];
      dynamic.push(
        argument && ts.isStringLiteral(argument)
          ? { kind: "literal", specifier: argument.text, origin: span(node) }
          : { kind: "unresolved", origin: span(node) },
      );
    }
    ts.forEachChild(node, (child) => visit(child, functionStart));
  }
  visit(source, null);
  return { ok: true, imports, dynamic, jsx, functions };
}
