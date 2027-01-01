import { expect, test } from "bun:test";
import { compileSchema, encodeBinarySchema, parseSchema } from "kiwi-schema";
import { readFigSchema } from "../src/emit/fig-schema.ts";
import { inspectKiwiMessage } from "../src/emit/kiwi-message.ts";

const limits = {
  maxBytes: 65536,
  maxDepth: 32,
  maxValues: 1000,
  maxArrayLength: 100,
  maxStringBytes: 128,
  maxByteArrayBytes: 1024,
  maxNodeRecords: 100,
};
const source = `enum NodeType { FRAME = 0; TEXT = 1; } struct Point { float x; float y; } message NodeChange { NodeType type = 1; string name = 2; Point point = 3; } message Message { NodeChange[] nodeChanges = 1; byte[] blob = 2; }`;
const schema = parseSchema(source);
const parsed = readFigSchema(encodeBinarySchema(schema), {
  maxBytes: 65536,
  maxDefinitions: 100,
  maxFields: 100,
});
if (!parsed.ok) throw new Error(parsed.code);
const compiled = compileSchema(schema);

test("percorre mensagem Kiwi e contabiliza tipos sem guardar conteúdo dos nós", () => {
  const data = compiled.encodeMessage({
    nodeChanges: [
      { type: "FRAME", name: "privado", point: { x: 4, y: 0 } },
      { type: "TEXT", name: "segredo" },
    ],
    blob: new Uint8Array([1, 2, 3]),
  });
  const result = inspectKiwiMessage(parsed.definitions, data, limits);
  expect(result).toMatchObject({
    ok: true,
    nodeChangesCoverage: "present",
    nodeChangeRecords: 2,
    nodeTypes: [
      { name: "FRAME", count: 1 },
      { name: "TEXT", count: 1 },
    ],
    missingNodeType: 0,
  });
  expect(JSON.stringify(result)).not.toContain("segredo");
  expect(result.bytesRead).toBe(data.length);
});

test("rejeita tags desconhecidas, mensagem truncada, bytes extras e limites", () => {
  const valid = compiled.encodeMessage({
    nodeChanges: [{ type: "FRAME", name: "hello" }],
  });
  expect(
    inspectKiwiMessage(parsed.definitions, new Uint8Array([99, 0]), limits),
  ).toMatchObject({ ok: false, code: "KIWI_UNKNOWN_FIELD" });
  expect(
    inspectKiwiMessage(parsed.definitions, valid.slice(0, -1), limits),
  ).toMatchObject({ ok: false, code: "KIWI_TRUNCATED" });
  expect(
    inspectKiwiMessage(
      parsed.definitions,
      new Uint8Array([...valid, 1]),
      limits,
    ),
  ).toMatchObject({ ok: false, code: "KIWI_TRAILING_DATA" });
  expect(
    inspectKiwiMessage(parsed.definitions, valid, { ...limits, maxValues: 1 }),
  ).toMatchObject({ ok: false, code: "KIWI_VALUE_LIMIT" });
  expect(
    inspectKiwiMessage(parsed.definitions, valid, {
      ...limits,
      maxStringBytes: 2,
    }),
  ).toMatchObject({ ok: false, code: "KIWI_STRING_LIMIT" });
});

test("schema ambíguo não decide campos por ordem; nomes nunca executam código", () => {
  const fields = [
    { name: "__proto__", type: "uint", isArray: false, value: 1 },
    { name: "other", type: "uint", isArray: false, value: 1 },
  ];
  expect(
    inspectKiwiMessage(
      [{ name: "Message", kind: "MESSAGE", fields }],
      new Uint8Array([0]),
      limits,
    ),
  ).toMatchObject({ ok: false, code: "KIWI_SCHEMA_AMBIGUOUS" });
  const valid = [{ name: "Message", kind: "MESSAGE", fields: [fields[0]] }];
  expect(
    inspectKiwiMessage(valid, new Uint8Array([1, 5, 0]), limits),
  ).toMatchObject({
    ok: true,
    nodeChangeRecords: 0,
    nodeChangesCoverage: "absent-in-schema",
  });
  expect({}.polluted).toBeUndefined();
});

test("distingue lista não enviada de lista vazia", () => {
  const absent = inspectKiwiMessage(
    parsed.definitions,
    compiled.encodeMessage({}),
    limits,
  );
  const empty = inspectKiwiMessage(
    parsed.definitions,
    compiled.encodeMessage({ nodeChanges: [] }),
    limits,
  );
  expect(absent).toMatchObject({
    ok: true,
    nodeChangeRecords: 0,
    nodeChangesCoverage: "absent-in-message",
  });
  expect(empty).toMatchObject({
    ok: true,
    nodeChangeRecords: 0,
    nodeChangesCoverage: "present",
  });
});

test("tipo incompatível no campo nodeChanges não vira lista vazia", () => {
  const incompatible = [
    {
      name: "Message",
      kind: "MESSAGE",
      fields: [
        { name: "nodeChanges", type: "string", isArray: false, value: 1 },
      ],
    },
  ];
  const result = inspectKiwiMessage(
    incompatible,
    new Uint8Array([1, 0, 0]),
    limits,
  );
  expect(result).toMatchObject({
    ok: true,
    nodeChangesCoverage: "incompatible-schema",
    nodeChangeRecords: 0,
  });
});

test("limites e inconsistências de mensagem falham de forma nomeada", () => {
  const scalar = [
    {
      name: "Message",
      kind: "MESSAGE",
      fields: [{ name: "n", type: "uint", isArray: false, value: 1 }],
    },
  ];
  const array = [
    {
      name: "Message",
      kind: "MESSAGE",
      fields: [{ name: "blob", type: "byte", isArray: true, value: 1 }],
    },
  ];
  const recursive = [
    {
      name: "Message",
      kind: "MESSAGE",
      fields: [{ name: "child", type: "Message", isArray: false, value: 1 }],
    },
  ];
  expect(
    inspectKiwiMessage(scalar, new Uint8Array([1, 1, 1, 2, 0]), limits),
  ).toMatchObject({ ok: false, code: "KIWI_DUPLICATE_FIELD" });
  expect(
    inspectKiwiMessage(
      scalar,
      new Uint8Array([255, 255, 255, 255, 16]),
      limits,
    ),
  ).toMatchObject({ ok: false, code: "KIWI_INVALID_VARINT" });
  expect(
    inspectKiwiMessage(array, new Uint8Array([1, 3, 1, 2, 3, 0]), {
      ...limits,
      maxArrayLength: 2,
    }),
  ).toMatchObject({ ok: false, code: "KIWI_ARRAY_LIMIT" });
  expect(
    inspectKiwiMessage(array, new Uint8Array([1, 3, 1, 2, 3, 0]), {
      ...limits,
      maxByteArrayBytes: 2,
    }),
  ).toMatchObject({ ok: false, code: "KIWI_BYTES_LIMIT" });
  expect(
    inspectKiwiMessage(recursive, new Uint8Array([1, 1, 0, 0, 0]), {
      ...limits,
      maxDepth: 1,
    }),
  ).toMatchObject({ ok: false, code: "KIWI_DEPTH_LIMIT" });
  expect(
    inspectKiwiMessage(scalar, new Uint8Array([0]), { ...limits, maxBytes: 0 }),
  ).toMatchObject({ ok: false, code: "KIWI_LIMITS_INVALID" });
  expect(
    inspectKiwiMessage(scalar, new Uint8Array([1, 1, 0]), {
      ...limits,
      maxBytes: 2,
    }),
  ).toMatchObject({ ok: false, code: "KIWI_INPUT_LIMIT" });
  expect(inspectKiwiMessage([], new Uint8Array([0]), limits)).toMatchObject({
    ok: false,
    code: "KIWI_ROOT_MISSING",
  });
  const unsupported = [
    {
      name: "Message",
      kind: "MESSAGE",
      fields: [{ name: "x", type: "Unknown", isArray: false, value: 1 }],
    },
  ];
  expect(
    inspectKiwiMessage(unsupported, new Uint8Array([1, 0]), limits),
  ).toMatchObject({ ok: false, code: "KIWI_TYPE_UNSUPPORTED" });
});

test("tipo ausente ou enum desconhecido não inventa categoria de nó", () => {
  const unknown = inspectKiwiMessage(
    parsed.definitions,
    new Uint8Array([1, 1, 1, 9, 0, 0]),
    limits,
  );
  expect(unknown).toMatchObject({
    ok: true,
    nodeChangeRecords: 1,
    missingNodeType: 0,
    nodeTypes: [{ name: null, value: 9, count: 1 }],
  });
  const missing = inspectKiwiMessage(
    parsed.definitions,
    new Uint8Array([1, 1, 0, 0]),
    limits,
  );
  expect(missing).toMatchObject({
    ok: true,
    nodeChangeRecords: 1,
    missingNodeType: 1,
    nodeTypes: [],
  });
});

test("conta somente NodeChange da lista principal, separando alterações aninhadas", () => {
  const nestedSchema = parseSchema(
    "enum NodeType { FRAME=0; TEXT=1; } message NodeChange { NodeType type=1; NodeChange[] children=2; } message Message { NodeChange[] nodeChanges=1; }",
  );
  const parsedNested = readFigSchema(encodeBinarySchema(nestedSchema), {
    maxBytes: 65536,
    maxDefinitions: 100,
    maxFields: 100,
  });
  if (!parsedNested.ok) throw new Error(parsedNested.code);
  const payload = compileSchema(nestedSchema).encodeMessage({
    nodeChanges: [{ type: "FRAME", children: [{ type: "TEXT" }, {}] }],
  });
  expect(
    inspectKiwiMessage(parsedNested.definitions, payload, limits),
  ).toMatchObject({
    ok: true,
    nodeChangeRecords: 1,
    nestedNodeChangeRecords: 2,
    missingNodeType: 0,
    nodeTypes: [{ name: "FRAME", count: 1 }],
  });
});

test("audita GUIDs e referências da lista principal sem usar alterações aninhadas como alvos", () => {
  const source = `enum NodeType { FRAME=0; INSTANCE=1; } struct GUID { uint sessionID; uint localID; } struct ParentIndex { GUID guid; string position; } message SymbolData { GUID symbolID=1; } message NodeChange { GUID guid=1; NodeType type=2; ParentIndex parentIndex=3; SymbolData symbolData=4; NodeChange[] children=5; } message Message { NodeChange[] nodeChanges=1; }`;
  const custom = parseSchema(source);
  const read = readFigSchema(encodeBinarySchema(custom), {
    maxBytes: 65536,
    maxDefinitions: 100,
    maxFields: 100,
  });
  if (!read.ok) throw new Error(read.code);
  const g = (id) => ({ sessionID: 0, localID: id });
  const payload = compileSchema(custom).encodeMessage({
    nodeChanges: [
      {
        guid: g(2),
        type: "INSTANCE",
        parentIndex: { guid: g(1), position: "a" },
        symbolData: { symbolID: g(99) },
        children: [{ guid: g(99), type: "FRAME" }],
      },
      {
        guid: g(2),
        type: "FRAME",
        parentIndex: { guid: g(77), position: "b" },
      },
      { type: "FRAME" },
      { guid: g(1), type: "FRAME" },
    ],
  });
  const result = inspectKiwiMessage(read.definitions, payload, {
    ...limits,
    maxNodeRecords: 100,
  });
  expect(result).toMatchObject({
    ok: true,
    nodeChangeRecords: 4,
    nestedNodeChangeRecords: 1,
    identity: {
      coverage: "available",
      recordsWithGuid: 3,
      uniqueGuids: 2,
      repeatedGuidRecords: 1,
      recordsWithoutGuid: 1,
      parents: { coverage: "available", observed: 2, unmatched: 1 },
      symbols: { coverage: "available", observed: 1, unmatched: 1 },
    },
  });
  expect(
    inspectKiwiMessage(read.definitions, payload, {
      ...limits,
      maxNodeRecords: 2,
    }),
  ).toMatchObject({ ok: false, code: "KIWI_NODE_LIMIT" });
});

test("declara cobertura indisponível quando o schema não descreve GUIDs", () => {
  const data = compiled.encodeMessage({ nodeChanges: [{ type: "FRAME" }] });
  expect(inspectKiwiMessage(parsed.definitions, data, limits)).toMatchObject({
    ok: true,
    nodeChangeRecords: 1,
    identity: { coverage: "unavailable" },
  });
});

test("GUIDs com sessões diferentes não colidem e referências ausentes no schema são declaradas", () => {
  const custom = parseSchema(
    "struct GUID { uint sessionID; uint localID; } message NodeChange { GUID guid=1; } message Message { NodeChange[] nodeChanges=1; }",
  );
  const read = readFigSchema(encodeBinarySchema(custom), {
    maxBytes: 65536,
    maxDefinitions: 100,
    maxFields: 100,
  });
  if (!read.ok) throw new Error(read.code);
  const payload = compileSchema(custom).encodeMessage({
    nodeChanges: [
      { guid: { sessionID: 1, localID: 7 } },
      { guid: { sessionID: 2, localID: 7 } },
    ],
  });
  expect(inspectKiwiMessage(read.definitions, payload, limits)).toMatchObject({
    ok: true,
    identity: {
      coverage: "available",
      recordsWithGuid: 2,
      uniqueGuids: 2,
      repeatedGuidRecords: 0,
      parents: { coverage: "unavailable" },
      symbols: { coverage: "unavailable" },
    },
  });
});
