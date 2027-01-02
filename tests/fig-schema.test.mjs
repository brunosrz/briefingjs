import { expect, test } from "bun:test";
import { encodeBinarySchema } from "kiwi-schema";
import { readFigSchema } from "../src/emit/fig-schema.ts";

const limits = { maxBytes: 65536, maxDefinitions: 32, maxFields: 64 };
const schema = {
  package: null,
  definitions: [
    {
      name: "Message",
      line: 0,
      column: 0,
      kind: "MESSAGE",
      fields: [
        {
          name: "label",
          line: 0,
          column: 0,
          type: "string",
          isArray: false,
          isDeprecated: false,
          value: 1,
        },
      ],
    },
  ],
};
test("lê definições e IDs do schema Kiwi sem inferir comportamento no Figma", () => {
  const result = readFigSchema(encodeBinarySchema(schema), limits);
  expect(result).toEqual({
    ok: true,
    definitions: [
      {
        name: "Message",
        kind: "MESSAGE",
        fields: [{ name: "label", type: "string", isArray: false, value: 1 }],
      },
    ],
    fieldCount: 1,
  });
});
test("rejeita schema truncado, limites inválidos e contagem excessiva antes de decodificar", () => {
  const valid = encodeBinarySchema(schema);
  expect(readFigSchema(valid.slice(0, -1), limits)).toMatchObject({
    ok: false,
    code: "FIG_SCHEMA_INVALID",
  });
  expect(readFigSchema(valid, { ...limits, maxBytes: 2 })).toMatchObject({
    ok: false,
    code: "FIG_SCHEMA_BYTES_LIMIT",
  });
  expect(readFigSchema(valid, { ...limits, maxDefinitions: 0 })).toMatchObject({
    ok: false,
    code: "FIG_SCHEMA_LIMITS_INVALID",
  });
  expect(readFigSchema(new Uint8Array([33]), limits)).toMatchObject({
    ok: false,
    code: "FIG_SCHEMA_DEFINITIONS_LIMIT",
  });
});
test("número total de campos acima do limite falha explicitamente", () => {
  expect(
    readFigSchema(encodeBinarySchema(schema), { ...limits, maxFields: 0 }),
  ).toMatchObject({ ok: false, code: "FIG_SCHEMA_LIMITS_INVALID" });
  const more = {
    ...schema,
    definitions: [
      {
        ...schema.definitions[0],
        fields: [
          ...schema.definitions[0].fields,
          { ...schema.definitions[0].fields[0], name: "other", value: 2 },
        ],
      },
    ],
  };
  expect(
    readFigSchema(encodeBinarySchema(more), { ...limits, maxFields: 1 }),
  ).toMatchObject({ ok: false, code: "FIG_SCHEMA_FIELDS_LIMIT" });
});

test("não aceita dados depois do schema Kiwi", () => {
  const valid = encodeBinarySchema(schema);
  const withTrailing = new Uint8Array(valid.length + 1);
  withTrailing.set(valid);
  withTrailing[valid.length] = 0x42;
  expect(readFigSchema(withTrailing, limits)).toMatchObject({
    ok: false,
    code: "FIG_SCHEMA_TRAILING_DATA",
  });
});
