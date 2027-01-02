import { ByteBuffer } from "kiwi-schema";
import type {
  FigSchemaDefinition,
  FigSchemaField,
} from "../vtypes/fig-schema.js";
import type {
  KiwiEncodeError,
  KiwiEncodeLimits,
  KiwiEncodeResult,
  KiwiEncodeValue,
} from "../vtypes/kiwi-encode.js";

class EncodeFailure extends Error {
  constructor(readonly code: KiwiEncodeError) {
    super(code);
  }
}
const primitives = new Set([
  "bool",
  "byte",
  "uint",
  "int",
  "float",
  "string",
  "uint64",
  "int64",
]);

/** Encode only explicitly provided fields; a valid schema is not proof of Figma compatibility. */
export function encodeKiwiMessage(
  schema: readonly FigSchemaDefinition[],
  value: KiwiEncodeValue,
  limits: KiwiEncodeLimits,
): KiwiEncodeResult {
  function fail(code: KiwiEncodeError): never {
    throw new EncodeFailure(code);
  }
  if (
    ![
      limits.maxBytes,
      limits.maxDepth,
      limits.maxValues,
      limits.maxArrayLength,
      limits.maxStringBytes,
    ].every((n) => Number.isSafeInteger(n) && n > 0) ||
    limits.maxDepth > 128
  )
    return { ok: false, code: "KIWI_LIMITS_INVALID" };
  const definitions = new Map<string, FigSchemaDefinition>();
  for (const definition of schema) {
    if (
      !definition.name ||
      definitions.has(definition.name) ||
      primitives.has(definition.name)
    )
      return { ok: false, code: "KIWI_SCHEMA_INVALID" };
    const names = new Set<string>();
    const values = new Set<number>();
    for (const field of definition.fields) {
      if (
        !field.name ||
        names.has(field.name) ||
        !Number.isSafeInteger(field.value) ||
        field.value < 0 ||
        field.value > 0xffffffff ||
        (definition.kind !== "STRUCT" && values.has(field.value)) ||
        (definition.kind === "MESSAGE" && field.value === 0) ||
        (definition.kind !== "ENUM" && !field.type)
      )
        return { ok: false, code: "KIWI_SCHEMA_INVALID" };
      names.add(field.name);
      values.add(field.value);
    }
    definitions.set(definition.name, definition);
  }
  if (definitions.get("Message")?.kind !== "MESSAGE")
    return { ok: false, code: "KIWI_SCHEMA_INVALID" };
  const output = new ByteBuffer();
  let visited = 0;
  function room(bytes: number): void {
    if (bytes > limits.maxBytes - output.length) fail("KIWI_OUTPUT_LIMIT");
  }
  function byte(value: number): void {
    room(1);
    output.writeByte(value);
  }
  function uint(value: number): void {
    room(
      value < 128
        ? 1
        : value < 16384
          ? 2
          : value < 2097152
            ? 3
            : value < 268435456
              ? 4
              : 5,
    );
    output.writeVarUint(value);
  }
  function uint64Length(value: bigint): number {
    let length = 1;
    while (value > 127n && length < 9) {
      value >>= 7n;
      length++;
    }
    return length;
  }
  function account(): void {
    if (++visited > limits.maxValues) fail("KIWI_VALUE_LIMIT");
  }
  function readFields(
    node: KiwiEncodeValue,
    definition: FigSchemaDefinition,
    depth: number,
  ): void {
    if (node.kind !== "fields") fail("KIWI_VALUE_INVALID");
    if (node.entries.length > limits.maxValues - visited)
      fail("KIWI_VALUE_LIMIT");
    const input = new Map<string, KiwiEncodeValue>();
    const allowed = new Map(
      definition.fields.map((field) => [field.name, field]),
    );
    for (const [name, child] of node.entries) {
      if (!allowed.has(name) || input.has(name)) fail("KIWI_VALUE_INVALID");
      input.set(name, child);
    }
    for (const field of definition.fields) {
      const child = input.get(field.name);
      if (!child) {
        if (definition.kind === "STRUCT") fail("KIWI_VALUE_INVALID");
        continue;
      }
      if (definition.kind === "MESSAGE") uint(field.value);
      writeField(field, child, depth + 1);
    }
    if (definition.kind === "MESSAGE") byte(0);
  }
  function writeField(
    field: FigSchemaField,
    node: KiwiEncodeValue,
    depth: number,
  ): void {
    const type = field.type;
    if (!type) fail("KIWI_SCHEMA_INVALID");
    if (!field.isArray) {
      scalar(type, node, depth);
      return;
    }
    account();
    if (type === "byte") {
      if (node.kind !== "bytes") fail("KIWI_VALUE_INVALID");
      if (node.value.length > limits.maxArrayLength) fail("KIWI_ARRAY_LIMIT");
      uint(node.value.length);
      room(node.value.length);
      for (const element of node.value) output.writeByte(element);
      return;
    }
    if (node.kind !== "array") fail("KIWI_VALUE_INVALID");
    if (node.values.length > limits.maxArrayLength) fail("KIWI_ARRAY_LIMIT");
    uint(node.values.length);
    for (const child of node.values) scalar(type, child, depth);
  }
  function scalar(type: string, node: KiwiEncodeValue, depth: number): void {
    if (depth > limits.maxDepth) fail("KIWI_DEPTH_LIMIT");
    account();
    switch (type) {
      case "bool":
        if (node.kind !== "boolean") fail("KIWI_VALUE_INVALID");
        byte(node.value ? 1 : 0);
        return;
      case "byte":
        if (
          node.kind !== "number" ||
          !Number.isInteger(node.value) ||
          node.value < 0 ||
          node.value > 255
        )
          fail("KIWI_VALUE_INVALID");
        byte(node.value);
        return;
      case "uint":
        if (
          node.kind !== "number" ||
          !Number.isInteger(node.value) ||
          node.value < 0 ||
          node.value > 0xffffffff
        )
          fail("KIWI_VALUE_INVALID");
        uint(node.value);
        return;
      case "int":
        if (
          node.kind !== "number" ||
          !Number.isInteger(node.value) ||
          node.value < -2147483648 ||
          node.value > 2147483647
        )
          fail("KIWI_VALUE_INVALID");
        uint(((node.value << 1) ^ (node.value >> 31)) >>> 0);
        return;
      case "uint64":
      case "int64": {
        if (
          node.kind !== "integer64" ||
          (type === "uint64"
            ? node.value < 0n || node.value > 0xffffffffffffffffn
            : node.value < -0x8000000000000000n ||
              node.value > 0x7fffffffffffffffn)
        )
          fail("KIWI_VALUE_INVALID");
        const encoded =
          type === "uint64"
            ? node.value
            : node.value < 0n
              ? ~(node.value << 1n)
              : node.value << 1n;
        room(uint64Length(encoded));
        if (type === "uint64") output.writeVarUint64(node.value);
        else output.writeVarInt64(node.value);
        return;
      }
      case "float": {
        if (
          node.kind !== "number" ||
          !Number.isFinite(node.value) ||
          Object.is(node.value, -0) ||
          !Number.isFinite(Math.fround(node.value)) ||
          (node.value !== 0 &&
            Math.abs(Math.fround(node.value)) < 1.1754943508222875e-38)
        )
          fail("KIWI_VALUE_INVALID");
        const length = node.value === 0 ? 1 : 4;
        room(length);
        output.writeVarFloat(node.value);
        return;
      }
      case "string": {
        if (
          node.kind !== "string" ||
          node.value.includes("\0") ||
          Buffer.from(node.value).toString("utf8") !== node.value
        )
          fail("KIWI_VALUE_INVALID");
        const length = Buffer.byteLength(node.value);
        if (length > limits.maxStringBytes) fail("KIWI_STRING_LIMIT");
        room(length + 1);
        output.writeString(node.value);
        return;
      }
    }
    const definition = definitions.get(type);
    if (!definition) fail("KIWI_SCHEMA_INVALID");
    if (definition.kind === "ENUM") {
      if (node.kind !== "enum") fail("KIWI_VALUE_INVALID");
      const entry = definition.fields.find(
        (field) => field.name === node.value,
      );
      if (!entry) fail("KIWI_VALUE_INVALID");
      uint(entry.value);
      return;
    }
    readFields(node, definition, depth);
  }
  try {
    scalar("Message", value, 0);
    return { ok: true, bytes: output.toUint8Array() };
  } catch (error) {
    if (error instanceof EncodeFailure) return { ok: false, code: error.code };
    throw error;
  }
}
