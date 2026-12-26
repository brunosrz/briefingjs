import type { Bundle } from "../core/contracts.ts";
export function validate(bundle: Bundle): string[] {
  const errors: string[] = [];
  for (const e of bundle.entities) if (["Li","Link","Div","Campo","Svg","H2"].includes(e.name)) errors.push(`nome generico: ${e.id}`);
  if (bundle.manifest.figmaReal !== "proved") errors.push("Figma real: nao provado nesta rodada");
  return errors;
}
