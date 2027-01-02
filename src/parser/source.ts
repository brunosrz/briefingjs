import ts from "typescript-ast";
import { markupId } from "../core/identities.js";
import type {
  SourceCall,
  SourceEventBinding,
  SourceEventName,
  SourceHandler,
  SourceWrite,
} from "../vtypes/interactions.js";
import type {
  DynamicImport,
  ImportBinding,
  MarkupAttribute,
  MarkupNode,
  MarkupNodeId,
  ReactWrapper,
  SourceAnalysis,
  SourceBinding,
  SourceExport,
  SourceFunction,
  SourceSpan,
  StaticImport,
  TypeImport,
} from "../vtypes/modules.js";
import type { SourcePairCall } from "../vtypes/states.js";

export function analyzeSource(file: string, content: string): SourceAnalysis {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(file)) {
    return { ok: false, code: "SOURCE_FORMAT_UNSUPPORTED", file };
  }
  const source = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  const diagnostics =
    ts.transpileModule(content, {
      fileName: source.isDeclarationFile ? "briefingjs-analysis.ts" : file,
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
  const reactFactories = new Map<string, ReactWrapper>();
  const reactNamespaces = new Set<string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== "react" ||
      !statement.importClause ||
      statement.importClause.isTypeOnly
    )
      continue;
    if (statement.importClause.name)
      reactNamespaces.add(statement.importClause.name.text);
    const named = statement.importClause.namedBindings;
    if (named && ts.isNamespaceImport(named))
      reactNamespaces.add(named.name.text);
    if (named && ts.isNamedImports(named))
      for (const item of named.elements) {
        if (item.isTypeOnly) continue;
        const imported = (item.propertyName ?? item.name).text;
        if (imported === "memo" || imported === "forwardRef")
          reactFactories.set(item.name.text, `react.${imported}`);
      }
  }
  const eventBindings: SourceEventBinding[] = [];
  const calls: SourceCall[] = [];
  const pairCalls: SourcePairCall[] = [];
  const writes: SourceWrite[] = [];
  const imports: StaticImport[] = [];
  const dynamic: DynamicImport[] = [];
  const typeImports: TypeImport[] = [];
  const markup: MarkupNode[] = [];
  const functions: SourceFunction[] = [];
  const bindings: SourceBinding[] = [];
  const exports: SourceExport[] = [];
  const span = (node: ts.Node): SourceSpan => ({
    file,
    start: node.getStart(source),
    end: node.getEnd(),
  });
  function controlContext(node: ts.Node): SourceSpan[] {
    const result: SourceSpan[] = [];
    let current = node.parent;
    while (current && !ts.isFunctionLike(current)) {
      if (
        ts.isIfStatement(current) ||
        ts.isConditionalExpression(current) ||
        ts.isSwitchStatement(current) ||
        ts.isForStatement(current) ||
        ts.isForOfStatement(current) ||
        ts.isForInStatement(current) ||
        ts.isWhileStatement(current) ||
        ts.isDoStatement(current) ||
        (ts.isBinaryExpression(current) &&
          [
            ts.SyntaxKind.AmpersandAmpersandToken,
            ts.SyntaxKind.BarBarToken,
            ts.SyntaxKind.QuestionQuestionToken,
          ].includes(current.operatorToken.kind))
      )
        result.unshift(span(current));
      current = current.parent;
    }
    return result;
  }
  function handler(node: ts.Expression | undefined): SourceHandler {
    if (!node) return { kind: "missing" };
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))
      return {
        kind: "reference",
        name: node.getText(source),
        origin: span(node),
      };
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
      return {
        kind: "inline",
        functionStart: node.getStart(source),
        origin: span(node),
      };
    return { kind: "dynamic", origin: span(node) };
  }
  function eventName(node: ts.Expression | undefined): SourceEventName {
    if (!node) return { kind: "missing" };
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return { kind: "literal", value: node.text, origin: span(node) };
    return { kind: "dynamic", origin: span(node) };
  }
  function exportBinding(name: ts.BindingName, ambient: boolean): void {
    if (ts.isIdentifier(name)) {
      exports.push({
        kind: "declaration",
        local: name.text,
        exported: name.text,
        typeOnly: false,
        ambient,
        origin: span(name),
      });
      return;
    }
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) exportBinding(element.name, ambient);
    }
  }
  function attributes(items: ts.JsxAttributes): MarkupAttribute[] {
    return items.properties.map((item): MarkupAttribute => {
      if (ts.isJsxSpreadAttribute(item))
        return { kind: "spread", origin: span(item) };
      const name = item.name.getText(source);
      if (!item.initializer)
        return { kind: "boolean", name, origin: span(item) };
      if (ts.isStringLiteral(item.initializer))
        return {
          kind: "literal",
          name,
          value: item.initializer.text,
          origin: span(item),
        };
      return {
        kind: "expression",
        name,
        expression: markupId(file, item.initializer.getStart(source)),
        origin: span(item),
      };
    });
  }
  function rootContext(
    node: ts.Node,
    parent: MarkupNodeId | null,
  ): SourceSpan | null {
    if (parent !== null) return null;
    let current = node.parent;
    while (
      current &&
      !ts.isReturnStatement(current) &&
      !ts.isFunctionLike(current)
    ) {
      if (
        ts.isConditionalExpression(current) ||
        ts.isBinaryExpression(current) ||
        ts.isCallExpression(current)
      )
        return span(current);
      current = current.parent;
    }
    return null;
  }
  function returnedRoot(
    node: ts.Node,
    parent: MarkupNodeId | null,
  ): SourceSpan | null {
    if (parent !== null) return null;
    let child: ts.Node = node;
    let current = node.parent;
    while (current) {
      if (ts.isReturnStatement(current)) return span(current);
      if (ts.isArrowFunction(current) && !ts.isBlock(current.body))
        return span(current.body);
      if (ts.isFunctionLike(current)) return null;
      if (ts.isConditionalExpression(current) && current.condition === child)
        return null;
      if (ts.isBinaryExpression(current)) {
        const op = current.operatorToken.kind;
        if (
          current.left === child ||
          (op !== ts.SyntaxKind.AmpersandAmpersandToken &&
            op !== ts.SyntaxKind.BarBarToken &&
            op !== ts.SyntaxKind.QuestionQuestionToken)
        )
          return null;
      } else if (
        !ts.isParenthesizedExpression(current) &&
        !ts.isConditionalExpression(current) &&
        !ts.isArrayLiteralExpression(current) &&
        !ts.isAsExpression(current) &&
        !ts.isTypeAssertionExpression(current) &&
        !ts.isNonNullExpression(current) &&
        !ts.isSatisfiesExpression(current)
      )
        return null;
      child = current;
      current = current.parent;
    }
    return null;
  }
  function registerBinding(
    name: ts.BindingName,
    scopeStart: number | null,
    functionStart: number | null,
    reference: string | null = null,
    wrappers: readonly ReactWrapper[] = [],
  ): void {
    if (ts.isIdentifier(name)) {
      bindings.push({
        name: name.text,
        scopeStart,
        functionStart,
        reference,
        wrappers,
        origin: span(name),
      });
    } else {
      for (const element of name.elements)
        if (ts.isBindingElement(element))
          registerBinding(element.name, scopeStart, null);
    }
  }
  function wrappedFunction(value: ts.Expression): {
    readonly functionStart: number | null;
    readonly reference: string | null;
    readonly wrappers: readonly ReactWrapper[];
  } | null {
    let expression: ts.Expression = value;
    const wrappers: ReactWrapper[] = [];
    while (ts.isCallExpression(expression)) {
      const factory = expression.expression;
      let wrapper: ReactWrapper | undefined;
      if (ts.isIdentifier(factory)) wrapper = reactFactories.get(factory.text);
      else if (
        ts.isPropertyAccessExpression(factory) &&
        ts.isIdentifier(factory.expression) &&
        reactNamespaces.has(factory.expression.text) &&
        (factory.name.text === "memo" || factory.name.text === "forwardRef")
      )
        wrapper = `react.${factory.name.text}`;
      const argument = expression.arguments[0];
      if (!wrapper || !argument) return null;
      wrappers.push(wrapper);
      expression = argument;
    }
    if (!wrappers.length) return null;
    if (ts.isFunctionExpression(expression) || ts.isArrowFunction(expression))
      return {
        functionStart: expression.getStart(source),
        reference: null,
        wrappers,
      };
    if (ts.isIdentifier(expression))
      return { functionStart: null, reference: expression.text, wrappers };
    return null;
  }
  function visit(
    node: ts.Node,
    parentFunction: number | null,
    parentMarkup: MarkupNodeId | null,
  ): void {
    if (ts.isImportTypeNode(node)) {
      const argument = node.argument;
      typeImports.push(
        ts.isLiteralTypeNode(argument) && ts.isStringLiteral(argument.literal)
          ? {
              kind: "literal",
              specifier: argument.literal.text,
              typeOf: node.isTypeOf,
              origin: span(node),
            }
          : { kind: "unresolved", typeOf: node.isTypeOf, origin: span(node) },
      );
    }
    if (ts.isExportDeclaration(node)) {
      const from =
        node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : null;
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const item of node.exportClause.elements) {
          exports.push({
            kind: "named",
            local: (item.propertyName ?? item.name).text,
            exported: item.name.text,
            from,
            typeOnly: node.isTypeOnly || item.isTypeOnly,
            origin: span(item),
          });
        }
      } else if (from !== null) {
        exports.push({
          kind: "all",
          from,
          alias:
            node.exportClause && ts.isNamespaceExport(node.exportClause)
              ? node.exportClause.name.text
              : null,
          typeOnly: node.isTypeOnly,
          origin: span(node),
        });
      }
    } else if (ts.isExportAssignment(node)) {
      exports.push({
        kind: "assignment",
        exported: node.isExportEquals ? "commonjs" : "default",
        origin: span(node),
      });
    }
    const modifiers = ts.canHaveModifiers(node)
      ? ts.getModifiers(node)
      : undefined;
    const isExported = modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
    const isDefault = modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword,
    );
    const isAmbient =
      source.isDeclarationFile ||
      (modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword,
      ) ??
        false);
    if (
      isExported &&
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node))
    ) {
      const local = node.name?.text ?? null;
      if (local !== null || isDefault)
        exports.push({
          kind: "declaration",
          local,
          exported: isDefault ? "default" : (local ?? "default"),
          typeOnly:
            ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node),
          ambient: isAmbient,
          origin: span(node),
        });
    } else if (isExported && ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        exportBinding(declaration.name, isAmbient);
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name) {
      const enclosing = node.parent;
      const direct =
        ts.isSourceFile(enclosing) ||
        (ts.isBlock(enclosing) && ts.isFunctionLike(enclosing.parent));
      registerBinding(
        node.name,
        parentFunction,
        direct ? node.getStart(source) : null,
      );
    }
    if (ts.isClassDeclaration(node) && node.name)
      registerBinding(node.name, parentFunction, null);
    if (ts.isVariableDeclaration(node)) {
      const value = node.initializer;
      if (
        ts.isArrayBindingPattern(node.name) &&
        node.name.elements.length === 2 &&
        value &&
        ts.isCallExpression(value)
      ) {
        const [first, second] = node.name.elements;
        if (
          first &&
          second &&
          ts.isBindingElement(first) &&
          ts.isBindingElement(second) &&
          ts.isIdentifier(first.name) &&
          ts.isIdentifier(second.name) &&
          !first.initializer &&
          !second.initializer &&
          !first.dotDotDotToken &&
          !second.dotDotDotToken
        ) {
          const argument = value.arguments[0];
          pairCalls.push({
            value: { name: first.name.text, origin: span(first.name) },
            setter: { name: second.name.text, origin: span(second.name) },
            callee: {
              text: value.expression.getText(source),
              origin: span(value.expression),
            },
            scopeStart: parentFunction,
            initial: !argument
              ? { kind: "missing" }
              : ts.isStringLiteral(argument) ||
                  ts.isNoSubstitutionTemplateLiteral(argument)
                ? {
                    kind: "string",
                    value: argument.text,
                    origin: span(argument),
                  }
                : { kind: "expression", origin: span(argument) },
          });
        }
      }
      const statement = node.parent.parent;
      const enclosing = ts.isVariableStatement(statement)
        ? statement.parent
        : null;
      const direct =
        enclosing !== null &&
        (ts.isSourceFile(enclosing) ||
          (ts.isBlock(enclosing) && ts.isFunctionLike(enclosing.parent)));
      const functionStart =
        direct &&
        value &&
        (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
          ? value.getStart(source)
          : null;
      const wrapped =
        direct && enclosing && ts.isSourceFile(enclosing) && value
          ? wrappedFunction(value)
          : null;
      let reference = wrapped?.reference ?? null;
      if (direct && !wrapped && value) {
        if (ts.isIdentifier(value)) reference = value.text;
        else if (
          ts.isPropertyAccessExpression(value) &&
          ts.isIdentifier(value.expression)
        )
          reference = `${value.expression.text}.${value.name.text}`;
      }
      registerBinding(
        node.name,
        parentFunction,
        wrapped?.functionStart ?? functionStart,
        reference,
        wrapped?.wrappers ?? [],
      );
    }
    if (ts.isParameter(node)) registerBinding(node.name, parentFunction, null);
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
        parentFunctionStart: parentFunction,
        kind: ts.isArrowFunction(node)
          ? "arrow"
          : ts.isMethodDeclaration(node)
            ? "method"
            : "function",
        origin,
      });
    }
    let nextMarkup = parentMarkup;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const origin = span(node);
      const id = markupId(file, origin.start);
      markup.push({
        kind: "element",
        id,
        parent: parentMarkup,
        origin,
        functionStart,
        context: rootContext(node, parentMarkup),
        returnOrigin: returnedRoot(node, parentMarkup),
        tag: opening.tagName.getText(source),
        attributes: attributes(opening.attributes),
      });
      for (const prop of opening.attributes.properties) {
        if (!ts.isJsxAttribute(prop)) continue;
        const name = prop.name.getText(source);
        if (!/^on[A-Z]/.test(name)) continue;
        const initializer = prop.initializer;
        const value =
          initializer && ts.isJsxExpression(initializer)
            ? initializer.expression
            : undefined;
        const classified = value
          ? handler(value)
          : initializer
            ? { kind: "dynamic" as const, origin: span(initializer) }
            : { kind: "missing" as const };
        eventBindings.push({
          kind: "jsx-prop",
          name,
          element: id,
          handler: classified,
          origin: span(prop),
          scopeStart: functionStart,
        });
      }
      nextMarkup = id;
    } else if (ts.isJsxFragment(node)) {
      const origin = span(node);
      const id = markupId(file, origin.start);
      markup.push({
        kind: "fragment",
        id,
        parent: parentMarkup,
        origin,
        functionStart,
        context: rootContext(node, parentMarkup),
        returnOrigin: returnedRoot(node, parentMarkup),
      });
      nextMarkup = id;
    } else if (ts.isJsxExpression(node)) {
      const origin = span(node);
      const id = markupId(file, origin.start);
      markup.push({
        kind: "expression",
        id,
        parent: parentMarkup,
        origin,
        functionStart,
        context: rootContext(node, parentMarkup),
        returnOrigin: returnedRoot(node, parentMarkup),
        placement: ts.isJsxAttribute(node.parent) ? "attribute" : "child",
      });
      nextMarkup = id;
    } else if (ts.isJsxText(node)) {
      const origin: SourceSpan = {
        file,
        start: node.getFullStart(),
        end: node.getEnd(),
      };
      markup.push({
        kind: "text",
        id: markupId(file, origin.start),
        parent: parentMarkup,
        origin,
        functionStart,
        context: rootContext(node, parentMarkup),
        returnOrigin: returnedRoot(node, parentMarkup),
        raw: content.slice(origin.start, origin.end),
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
    if (ts.isCallExpression(node)) {
      calls.push({
        callee: {
          text: node.expression.getText(source),
          origin: span(node.expression),
        },
        arguments: node.arguments.map((argument) =>
          ts.isStringLiteral(argument) ||
          ts.isNoSubstitutionTemplateLiteral(argument)
            ? { kind: "literal", value: argument.text, origin: span(argument) }
            : { kind: "expression", origin: span(argument) },
        ),
        origin: span(node),
        scopeStart: functionStart,
        context: controlContext(node),
      });
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      writes.push({
        target: { text: node.left.getText(source), origin: span(node.left) },
        operator: node.operatorToken.getText(source),
        value: span(node.right),
        origin: span(node),
        scopeStart: functionStart,
        context: controlContext(node),
      });
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "addEventListener"
    ) {
      eventBindings.push({
        kind: "listener-call",
        receiver: {
          text: node.expression.expression.getText(source),
          origin: span(node.expression.expression),
        },
        event: eventName(node.arguments[0]),
        handler: handler(node.arguments[1]),
        options: node.arguments[2] ? span(node.arguments[2]) : null,
        origin: span(node),
        scopeStart: functionStart,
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
    ts.forEachChild(node, (child) => visit(child, functionStart, nextMarkup));
  }
  visit(source, null, null);
  return {
    ok: true,
    eventBindings,
    calls,
    pairCalls,
    writes,
    imports,
    dynamic,
    typeImports,
    markup,
    functions,
    bindings,
    exports,
  };
}
