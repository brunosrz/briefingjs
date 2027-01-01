import type {
  FigSchemaDefinition,
  FigSchemaField,
} from "../vtypes/fig-schema.js";
import type {
  KiwiMessageError,
  KiwiMessageInspection,
  KiwiMessageLimits,
  KiwiNodeTypeCount,
} from "../vtypes/kiwi-message.js";

class DecodeFailure extends Error {
  constructor(readonly code: KiwiMessageError) {
    super(code);
  }
}
const PRIMITIVES = new Set([
  "bool",
  "byte",
  "uint",
  "int",
  "float",
  "string",
  "uint64",
  "int64",
]);

/** Walk a Kiwi message without code generation, execution, or retaining payload strings/blobs. */
export function inspectKiwiMessage(
  schema: readonly FigSchemaDefinition[],
  data: Uint8Array,
  limits: KiwiMessageLimits,
): KiwiMessageInspection {
  if (
    ![
      limits.maxBytes,
      limits.maxDepth,
      limits.maxValues,
      limits.maxArrayLength,
      limits.maxStringBytes,
      limits.maxByteArrayBytes,
    ].every((v) => Number.isSafeInteger(v) && v > 0)
  )
    return { ok: false, code: "KIWI_LIMITS_INVALID" };
  if (data.byteLength > limits.maxBytes)
    return { ok: false, code: "KIWI_INPUT_LIMIT" };
  const definitions = new Map<string, FigSchemaDefinition>();
  const fields = new Map<string, Map<number, FigSchemaField>>();
  const enums = new Map<string, Map<number, string>>();
  for (const definition of schema) {
    if (definitions.has(definition.name) || PRIMITIVES.has(definition.name))
      return { ok: false, code: "KIWI_SCHEMA_AMBIGUOUS" };
    definitions.set(definition.name, definition);
    const tags = new Map<number, FigSchemaField>();
    const names = new Set<string>();
    const values = new Map<number, string>();
    for (const field of definition.fields) {
      if (names.has(field.name))
        return { ok: false, code: "KIWI_SCHEMA_AMBIGUOUS" };
      names.add(field.name);
      if (definition.kind === "MESSAGE") {
        if (field.value === 0 || tags.has(field.value))
          return { ok: false, code: "KIWI_SCHEMA_AMBIGUOUS" };
        tags.set(field.value, field);
      }
      if (definition.kind === "ENUM") {
        if (values.has(field.value))
          return { ok: false, code: "KIWI_SCHEMA_AMBIGUOUS" };
        values.set(field.value, field.name);
      }
    }
    fields.set(definition.name, tags);
    enums.set(definition.name, values);
  }
  const root = definitions.get("Message");
  if (!root || root.kind !== "MESSAGE")
    return { ok: false, code: "KIWI_ROOT_MISSING" };
  const declaredNodeChanges = root.fields.find(
    (field) => field.name === "nodeChanges",
  );
  const compatibleNodeChanges =
    declaredNodeChanges?.isArray === true &&
    declaredNodeChanges.type === "NodeChange" &&
    definitions.get("NodeChange")?.kind === "MESSAGE";
  let nodeChangesCoverage:
    | "absent-in-schema"
    | "incompatible-schema"
    | "absent-in-message"
    | "present" = !declaredNodeChanges
    ? "absent-in-schema"
    : compatibleNodeChanges
      ? "absent-in-message"
      : "incompatible-schema";
  let offset = 0,
    visited = 0,
    nodeChangeRecords = 0,
    nestedNodeChangeRecords = 0,
    missingNodeType = 0;
  const knownCounts = new Map<string, number>();
  const unknownCounts = new Map<number, number>();
  function fail(code: KiwiMessageError): never {
    throw new DecodeFailure(code);
  }
  function account(amount: number): void {
    visited += amount;
    if (visited > limits.maxValues) fail("KIWI_VALUE_LIMIT");
  }
  function byte(): number {
    const value = data[offset];
    if (value === undefined) return fail("KIWI_TRUNCATED");
    offset++;
    return value;
  }
  function skip(n: number): void {
    if (n > data.byteLength - offset) fail("KIWI_TRUNCATED");
    offset += n;
  }
  function uint(): number {
    let result = 0;
    for (let i = 0; i < 5; i++) {
      const value = byte();
      if (i === 4 && (value & 0xf0) !== 0) fail("KIWI_INVALID_VARINT");
      result += (value & 0x7f) * 2 ** (7 * i);
      if ((value & 0x80) === 0) return result;
    }
    return fail("KIWI_INVALID_VARINT");
  }
  function skip64(): void {
    for (let i = 0; i < 9; i++) {
      const value = byte();
      if ((value & 0x80) === 0 || i === 8) return;
    }
    fail("KIWI_INVALID_VARINT");
  }
  function string(): void {
    let length = 0;
    while (byte() !== 0) {
      length++;
      if (length > limits.maxStringBytes) fail("KIWI_STRING_LIMIT");
    }
  }
  function scalar(
    type: string,
    depth: number,
    primaryNode = false,
  ): number | null {
    if (depth > limits.maxDepth) fail("KIWI_DEPTH_LIMIT");
    account(1);
    switch (type) {
      case "byte":
      case "bool":
        byte();
        return null;
      case "uint":
      case "int":
        uint();
        return null;
      case "uint64":
      case "int64":
        skip64();
        return null;
      case "float":
        if (byte() !== 0) skip(3);
        return null;
      case "string":
        string();
        return null;
    }
    const definition = definitions.get(type);
    if (!definition) return fail("KIWI_TYPE_UNSUPPORTED");
    if (definition.kind === "ENUM") return uint();
    if (definition.kind === "STRUCT") {
      for (const field of definition.fields) readField(field, depth + 1);
      return null;
    }
    const isNode = definition.name === "NodeChange";
    if (isNode && primaryNode) nodeChangeRecords++;
    else if (isNode) nestedNodeChangeRecords++;
    const seen = new Set<number>();
    let nodeType: number | null = null;
    let enumType: string | null = null;
    while (true) {
      const tag = uint();
      if (tag === 0) break;
      if (seen.has(tag)) fail("KIWI_DUPLICATE_FIELD");
      seen.add(tag);
      const field = fields.get(definition.name)?.get(tag);
      if (!field) return fail("KIWI_UNKNOWN_FIELD");
      const rootNodes =
        depth === 0 &&
        definition.name === "Message" &&
        field.name === "nodeChanges" &&
        compatibleNodeChanges &&
        field.isArray &&
        field.type === "NodeChange";
      if (rootNodes) nodeChangesCoverage = "present";
      const value = readField(field, depth + 1, rootNodes);
      if (
        isNode &&
        primaryNode &&
        field.name === "type" &&
        !field.isArray &&
        field.type &&
        definitions.get(field.type)?.kind === "ENUM"
      ) {
        nodeType = value;
        enumType = field.type;
      }
    }
    if (isNode && primaryNode) {
      if (nodeType === null || enumType === null) missingNodeType++;
      else {
        const name = enums.get(enumType)?.get(nodeType);
        if (name === undefined)
          unknownCounts.set(nodeType, (unknownCounts.get(nodeType) ?? 0) + 1);
        else knownCounts.set(name, (knownCounts.get(name) ?? 0) + 1);
      }
    }
    return null;
  }
  function readField(
    field: FigSchemaField,
    depth: number,
    primaryNode = false,
  ): number | null {
    if (field.type === null) return fail("KIWI_TYPE_UNSUPPORTED");
    if (!field.isArray) return scalar(field.type, depth, primaryNode);
    account(1);
    const length = uint();
    if (length > limits.maxArrayLength) fail("KIWI_ARRAY_LIMIT");
    if (field.type === "byte") {
      if (length > limits.maxByteArrayBytes) fail("KIWI_BYTES_LIMIT");
      skip(length);
      return null;
    }
    if (length > limits.maxValues - visited) fail("KIWI_VALUE_LIMIT");
    for (let i = 0; i < length; i++) scalar(field.type, depth, primaryNode);
    return null;
  }
  try {
    scalar("Message", 0);
    if (offset !== data.byteLength)
      return { ok: false, code: "KIWI_TRAILING_DATA" };
    const nodeTypes: KiwiNodeTypeCount[] = [...knownCounts]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, count]) => ({ name, count }));
    for (const [value, count] of [...unknownCounts].sort(([a], [b]) => a - b))
      nodeTypes.push({ name: null, value, count });
    return {
      ok: true,
      bytesRead: offset,
      valuesVisited: visited,
      nodeChangeRecords,
      nestedNodeChangeRecords,
      nodeChangesCoverage,
      missingNodeType,
      nodeTypes,
    };
  } catch (error) {
    return {
      ok: false,
      code:
        error instanceof DecodeFailure ? error.code : "KIWI_ANALYSIS_FAILED",
    };
  }
}
