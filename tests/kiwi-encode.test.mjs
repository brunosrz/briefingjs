import { expect, test } from "bun:test";
import { compileSchema, encodeBinarySchema, parseSchema } from "kiwi-schema";
import { readFigSchema } from "../src/emit/fig-schema.ts";
import { encodeKiwiMessage } from "../src/emit/kiwi-encode.ts";

const schema = parseSchema(
  "enum NodeType { FRAME = 0; TEXT = 1; } struct Point { float x; float y; } message NodeChange { NodeType type = 1; string name = 2; Point point = 3; } message Message { NodeChange[] nodeChanges = 1; byte[] blob = 2; }",
);
const parsed = readFigSchema(encodeBinarySchema(schema), {
  maxBytes: 65536,
  maxDefinitions: 100,
  maxFields: 100,
});
if (!parsed.ok) throw new Error(parsed.code);
const limits = {
  maxBytes: 4096,
  maxDepth: 32,
  maxValues: 100,
  maxArrayLength: 20,
  maxStringBytes: 100,
};
const fields = (entries) => ({ kind: "fields", entries });
const str = (value) => ({ kind: "string", value });
const num = (value) => ({ kind: "number", value });
const enumeration = (value) => ({ kind: "enum", value });
const item = fields([
  ["name", str("Olá")],
  [
    "point",
    fields([
      ["x", num(4)],
      ["y", num(0)],
    ]),
  ],
  ["type", enumeration("FRAME")],
]);
const message = fields([
  ["nodeChanges", { kind: "array", values: [item] }],
  ["blob", { kind: "bytes", value: new Uint8Array([1, 2, 3]) }],
]);

test("escreve mensagem tipada compatível com implementação Kiwi independente e ordem determinística", () => {
  const result = encodeKiwiMessage(parsed.definitions, message, limits);
  expect(result.ok).toBe(true);
  expect(compileSchema(schema).decodeMessage(result.bytes)).toEqual({
    nodeChanges: [{ type: "FRAME", name: "Olá", point: { x: 4, y: 0 } }],
    blob: new Uint8Array([1, 2, 3]),
  });
  const reversed = fields([...message.entries].reverse());
  expect(encodeKiwiMessage(parsed.definitions, reversed, limits)).toEqual(
    result,
  );
});

test("rejeita campos inválidos, duplicados, tipos incorretos e struct incompleta sem bytes", () => {
  for (const value of [
    fields([["typo", str("x")]]),
    fields([
      ["blob", { kind: "bytes", value: new Uint8Array() }],
      ["blob", { kind: "bytes", value: new Uint8Array() }],
    ]),
    fields([["nodeChanges", str("x")]]),
    fields([
      [
        "nodeChanges",
        {
          kind: "array",
          values: [fields([["point", fields([["x", num(1)]])]])],
        },
      ],
    ]),
  ]) {
    const result = encodeKiwiMessage(parsed.definitions, value, limits);
    expect(result.ok).toBe(false);
    expect(result.bytes).toBeUndefined();
  }
});

test("rejeita limites excedidos, string com NUL e schema ambíguo", () => {
  expect(
    encodeKiwiMessage(parsed.definitions, message, { ...limits, maxBytes: 2 }),
  ).toMatchObject({ ok: false, code: "KIWI_OUTPUT_LIMIT" });
  const zero = fields([
    [
      "nodeChanges",
      { kind: "array", values: [fields([["name", str("a\0b")]])] },
    ],
  ]);
  expect(encodeKiwiMessage(parsed.definitions, zero, limits)).toMatchObject({
    ok: false,
    code: "KIWI_VALUE_INVALID",
  });
  expect(
    encodeKiwiMessage(
      [...parsed.definitions, parsed.definitions[0]],
      message,
      limits,
    ),
  ).toMatchObject({ ok: false, code: "KIWI_SCHEMA_INVALID" });
});

test("limite exato aceita inteiros compactos e rejeita perda silenciosa de float", () => {
  const sample = parseSchema(
    "message Message { int n = 1; int64 big = 2; float x = 3; }",
  );
  const checked = readFigSchema(encodeBinarySchema(sample), {
    maxBytes: 65536,
    maxDefinitions: 100,
    maxFields: 100,
  });
  if (!checked.ok) throw new Error(checked.code);
  const input = fields([
    ["n", num(-1)],
    ["big", { kind: "integer64", value: 1n }],
  ]);
  const encoded = encodeKiwiMessage(checked.definitions, input, limits);
  expect(encoded.ok).toBe(true);
  expect(
    encodeKiwiMessage(checked.definitions, input, {
      ...limits,
      maxBytes: encoded.bytes.length,
    }),
  ).toEqual(encoded);
  expect(
    encodeKiwiMessage(checked.definitions, fields([["x", num(-0)]]), limits),
  ).toMatchObject({ ok: false, code: "KIWI_VALUE_INVALID" });
});

test("limites numéricos e bytes preservam valores em codec Kiwi independente", () => {
  const sample = parseSchema(
    "message Message { uint u = 1; int n = 2; uint64 big = 3; int64 signed = 4; bool flag = 5; byte[] bytes = 6; }",
  );
  const checked = readFigSchema(encodeBinarySchema(sample), {
    maxBytes: 65536,
    maxDefinitions: 100,
    maxFields: 100,
  });
  if (!checked.ok) throw new Error(checked.code);
  const input = fields([
    ["u", num(4294967295)],
    ["n", num(-2147483648)],
    ["big", { kind: "integer64", value: 0xffffffffffffffffn }],
    ["signed", { kind: "integer64", value: -0x8000000000000000n }],
    ["flag", { kind: "boolean", value: true }],
    ["bytes", { kind: "bytes", value: new Uint8Array([0, 255]) }],
  ]);
  const result = encodeKiwiMessage(checked.definitions, input, limits);
  expect(result.ok).toBe(true);
  expect(compileSchema(sample).decodeMessage(result.bytes)).toEqual({
    u: 4294967295,
    n: -2147483648,
    big: 0xffffffffffffffffn,
    signed: -0x8000000000000000n,
    flag: true,
    bytes: new Uint8Array([0, 255]),
  });
  expect(
    encodeKiwiMessage(
      checked.definitions,
      fields([["u", num(4294967296)]]),
      limits,
    ),
  ).toMatchObject({ ok: false, code: "KIWI_VALUE_INVALID" });
});
