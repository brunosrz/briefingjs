// Descoberta de schema .fig: le o schema kiwi embutido em qualquer
// .fig (o formato carrega o proprio schema no chunk 0) e compara
// com o FIG_SCHEMA da emissao. E o caminho pra id novo sem login
// Figma: schema incompleto se resolve lendo schema de arquivo ou de
// fonte publicada extraida, nunca chutando numero.
//
// Uso: bun tools/fig-schema.mjs <arquivo.fig> [definicao]
import { readFileSync } from "node:fs";
import { FIG_SCHEMA } from "../src/emit/fig-bundle.ts";
import { readFig } from "../src/emit/fig-file.ts";

const [path, only] = process.argv.slice(2);
if (!path) {
  console.error("uso: bun tools/fig-schema.mjs <arquivo.fig> [definicao]");
  process.exit(2);
}

const { schema } = readFig(readFileSync(path));
const ours = new Map(
  FIG_SCHEMA.definitions.map((definition) => [definition.name, definition]),
);

let missing = 0;
let divergent = 0;
for (const definition of schema.definitions) {
  if (only && definition.name !== only) continue;
  const mine = ours.get(definition.name);
  if (!mine) {
    missing++;
    console.log(`ausente na emissao: ${definition.type} ${definition.name}`);
    continue;
  }
  const myFields = new Map(mine.fields.map((field) => [field.name, field]));
  for (const field of definition.fields) {
    const myField = myFields.get(field.name);
    if (!myField) {
      missing++;
      console.log(
        `ausente na emissao: ${definition.name}.${field.name} = ${field.value}`,
      );
    } else if (myField.value !== field.value) {
      divergent++;
      console.log(
        `divergente: ${definition.name}.${field.name} arquivo=${field.value} emissao=${myField.value}`,
      );
    }
  }
}
console.log(
  `schema do arquivo: ${schema.definitions.length} definicoes; ` +
    `ausentes na emissao: ${missing}; divergentes: ${divergent}`,
);
process.exit(divergent ? 1 : 0);
