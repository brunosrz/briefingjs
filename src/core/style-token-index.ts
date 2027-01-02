import type { SourceSpan } from "../vtypes/modules.js";
import type {
  StyleContext,
  StylesheetAnalysis,
  StyleTokenIndex,
} from "../vtypes/styles.js";

type Sheet = {
  readonly file: string;
  readonly analysis: Extract<StylesheetAnalysis, { readonly ok: true }>;
};
type Declaration = {
  readonly origin: SourceSpan;
  readonly context: readonly StyleContext[];
};
/** Index lexical names and declarations without pretending to evaluate the CSS cascade. */
export function buildStyleTokenIndex(
  stylesheets: readonly Sheet[],
): StyleTokenIndex {
  const tokens = new Map<string, Declaration[]>();
  for (const sheet of stylesheets)
    for (const declaration of sheet.analysis.declarations) {
      if (!declaration.property.startsWith("--")) continue;
      const group = tokens.get(declaration.property) ?? [];
      group.push({ origin: declaration.origin, context: declaration.context });
      tokens.set(declaration.property, group);
    }
  return {
    coverage: "source-syntax-only",
    tokens: [...tokens].map(([name, declarations]) => ({ name, declarations })),
    references: stylesheets.flatMap((sheet) =>
      sheet.analysis.declarations.flatMap((declaration) =>
        declaration.references.map((name, index) => ({
          name,
          origin: declaration.origin,
          context: declaration.context,
          index,
          status: tokens.has(name)
            ? ("scope-unresolved" as const)
            : ("not-in-source-index" as const),
          declarations: tokens.get(name)?.length ?? 0,
        })),
      ),
    ),
  };
}
