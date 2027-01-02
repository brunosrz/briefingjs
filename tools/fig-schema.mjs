// Inspeciona schemas embutidos em arquivos .fig; comparação não prova comportamento no Figma.
import { inspectFigArchive } from "../src/emit/fig-archive.ts";
import { FIG_INSPECTION_LIMITS } from "../src/emit/fig-limits.ts";

const args = process.argv.slice(2);
const path = args.shift();
let definition = null,
  other = null;
while (args.length) {
  const item = args.shift();
  if (item === "--compare" && other === null) other = args.shift() ?? null;
  else if (item && !item.startsWith("--") && definition === null)
    definition = item;
  else {
    process.stderr.write("FIG_SCHEMA_ARGUMENTS_INVALID\n");
    process.exit(2);
  }
}
if (!path || (process.argv.includes("--compare") && !other)) {
  process.stderr.write("FIG_SCHEMA_ARGUMENTS_INVALID\n");
  process.exit(2);
}
const read = async (file) => {
  const result = await inspectFigArchive(file, FIG_INSPECTION_LIMITS);
  if (!result.ok) {
    process.stderr.write(`${result.code}\n`);
    process.exit(1);
  }
  return result.schema.definitions;
};
const left = await read(path);
const selected = definition
  ? left.filter((item) => item.name === definition)
  : left;
if (selected.length === 0) {
  process.stderr.write("FIG_SCHEMA_DEFINITION_MISSING\n");
  process.exit(1);
}
const differences = [];
if (other) {
  const right = await read(other);
  const rightByName = new Map(right.map((item) => [item.name, item]));
  for (const item of selected) {
    const match = rightByName.get(item.name);
    if (!match) {
      differences.push({ definition: item.name, kind: "definition-missing" });
      continue;
    }
    if (item.kind !== match.kind)
      differences.push({ definition: item.name, kind: "definition-changed" });
    const fields = new Map(match.fields.map((field) => [field.name, field]));
    for (const field of item.fields) {
      const candidate = fields.get(field.name);
      if (!candidate)
        differences.push({
          definition: item.name,
          field: field.name,
          kind: "field-missing",
        });
      else if (
        field.type !== candidate.type ||
        field.isArray !== candidate.isArray ||
        field.value !== candidate.value
      )
        differences.push({
          definition: item.name,
          field: field.name,
          kind: "field-changed",
        });
    }
    const leftNames = new Set(item.fields.map((field) => field.name));
    for (const field of match.fields)
      if (!leftNames.has(field.name))
        differences.push({
          definition: item.name,
          field: field.name,
          kind: "field-added",
        });
  }
  if (!definition) {
    const leftNames = new Set(left.map((item) => item.name));
    for (const item of right)
      if (!leftNames.has(item.name))
        differences.push({ definition: item.name, kind: "definition-added" });
  }
}
process.stdout.write(
  `${JSON.stringify({ definitions: selected, differences, limitations: ["FIG_SCHEMA_SEMANTICS_UNVERIFIED"] })}\n`,
);
if (differences.length) process.exitCode = 1;
