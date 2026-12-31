import postcss, { type Node } from "postcss";
import valueParser from "postcss-value-parser";
import type { SourceSpan } from "../vtypes/modules.js";
import type {
  StyleContext,
  StyleDeclaration,
  StylesheetAnalysis,
  StylesheetImport,
} from "../vtypes/styles.js";

/** Preserve declarations and source conditions; CSS cascade is not evaluated here. */
export function analyzeStylesheet(
  file: string,
  content: string,
): StylesheetAnalysis {
  try {
    const root = postcss.parse(content, { from: file });
    const declarations: StyleDeclaration[] = [];
    const imports: StylesheetImport[] = [];
    const span = (node: Node): SourceSpan => {
      const start = node.source?.start?.offset;
      const end = node.source?.end?.offset;
      if (start === undefined || end === undefined)
        throw new Error("STYLESHEET_POSITION_MISSING");
      return { file, start, end };
    };
    function context(node: Node): StyleContext[] {
      const result: StyleContext[] = [];
      let parent = node.parent;
      while (parent && parent.type !== "root") {
        if (parent instanceof postcss.Rule)
          result.unshift({
            kind: "rule",
            selector: parent.selector,
            origin: span(parent),
          });
        if (parent instanceof postcss.AtRule)
          result.unshift({
            kind: "at-rule",
            name: parent.name,
            params: parent.params,
            origin: span(parent),
          });
        parent = parent.parent;
      }
      return result;
    }
    root.walkDecls((decl) => {
      const references: string[] = [];
      valueParser(decl.value).walk((node) => {
        if (node.type !== "function" || node.value.toLowerCase() !== "var")
          return;
        const first = node.nodes.find(
          (child) => child.type !== "space" && child.type !== "comment",
        );
        if (first?.type === "word" && first.value.startsWith("--"))
          references.push(first.value);
      });
      declarations.push({
        property: decl.prop,
        value: decl.value,
        important: decl.important === true,
        references,
        context: context(decl),
        origin: span(decl),
      });
    });
    root.walkAtRules("import", (rule) => {
      const parsed = valueParser(rule.params);
      const first = parsed.nodes.find(
        (node) => node.type !== "space" && node.type !== "comment",
      );
      let specifier: string | null = null;
      if (
        first?.type === "string" &&
        !first.unclosed &&
        !first.value.includes("\\")
      )
        specifier = first.value;
      else if (
        first?.type === "function" &&
        first.value.toLowerCase() === "url" &&
        !first.unclosed
      ) {
        const args = first.nodes.filter(
          (node) => node.type !== "space" && node.type !== "comment",
        );
        const argument = args[0];
        if (
          args.length === 1 &&
          argument &&
          ((argument.type === "word" && !/[\s\\()"']/.test(argument.value)) ||
            (argument.type === "string" &&
              !argument.unclosed &&
              !argument.value.includes("\\")))
        )
          specifier = argument.value;
      }
      imports.push({
        specifier,
        conditions: first ? rule.params.slice(first.sourceEndIndex).trim() : "",
        context: context(rule),
        origin: span(rule),
      });
    });
    return { ok: true, declarations, imports };
  } catch (error) {
    return {
      ok: false,
      code:
        error instanceof postcss.CssSyntaxError
          ? "STYLESHEET_SYNTAX_ERROR"
          : "STYLESHEET_ANALYSIS_FAILED",
      file,
      reason: error instanceof Error ? error.name : "UNKNOWN_ERROR",
    };
  }
}
