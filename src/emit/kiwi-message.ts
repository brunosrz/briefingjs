import type {
  FigSchemaDefinition,
  FigSchemaField,
} from "../vtypes/fig-schema.js";
import type {
  KiwiIdentityObservation,
  KiwiMessageError,
  KiwiMessageInspection,
  KiwiMessageLimits,
  KiwiNodeTypeCount,
} from "../vtypes/kiwi-message.js";

type CapturePath =
  | "node"
  | "guid"
  | "parent"
  | "parent-guid"
  | "symbol"
  | "symbol-guid"
  | "ignored";
interface GuidParts {
  session: number | null;
  local: number | null;
}
interface NodeCapture {
  guid: GuidParts;
  parent: GuidParts;
  symbol: GuidParts;
}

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
      limits.maxNodeRecords,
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
  function hasField(
    owner: string,
    kind: FigSchemaDefinition["kind"],
    name: string,
    type: string,
  ): boolean {
    const definition = definitions.get(owner);
    return (
      definition?.kind === kind &&
      definition.fields.some(
        (field) => field.name === name && field.type === type && !field.isArray,
      )
    );
  }
  const guidAvailable =
    compatibleNodeChanges &&
    hasField("NodeChange", "MESSAGE", "guid", "GUID") &&
    hasField("GUID", "STRUCT", "sessionID", "uint") &&
    hasField("GUID", "STRUCT", "localID", "uint");
  const parentsAvailable =
    guidAvailable &&
    hasField("NodeChange", "MESSAGE", "parentIndex", "ParentIndex") &&
    hasField("ParentIndex", "STRUCT", "guid", "GUID");
  const symbolsAvailable =
    guidAvailable &&
    hasField("NodeChange", "MESSAGE", "symbolData", "SymbolData") &&
    hasField("SymbolData", "MESSAGE", "symbolID", "GUID");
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
  function currentCoverage(): Extract<
    KiwiMessageInspection,
    { readonly ok: true }
  >["nodeChangesCoverage"] {
    return nodeChangesCoverage;
  }
  const guids = new Set<string>();
  const parents: string[] = [];
  const symbols: string[] = [];
  let recordsWithGuid = 0,
    repeatedGuidRecords = 0;
  function key(parts: GuidParts): string | null {
    return parts.session !== null && parts.local !== null
      ? `${parts.session}:${parts.local}`
      : null;
  }
  function unmatched(references: readonly string[]): number {
    let count = 0;
    for (const reference of references) if (!guids.has(reference)) count++;
    return count;
  }
  function capturePath(path: CapturePath, field: FigSchemaField): CapturePath {
    if (field.isArray) return "ignored";
    if (path === "node" && field.name === "guid" && field.type === "GUID")
      return "guid";
    if (
      path === "node" &&
      field.name === "parentIndex" &&
      field.type === "ParentIndex"
    )
      return "parent";
    if (path === "parent" && field.name === "guid" && field.type === "GUID")
      return "parent-guid";
    if (
      path === "node" &&
      field.name === "symbolData" &&
      field.type === "SymbolData"
    )
      return "symbol";
    if (path === "symbol" && field.name === "symbolID" && field.type === "GUID")
      return "symbol-guid";
    return "ignored";
  }
  function capturePart(
    capture: NodeCapture | null,
    path: CapturePath,
    field: FigSchemaField,
    value: number | null,
  ): void {
    if (!capture || value === null || field.type !== "uint" || field.isArray)
      return;
    const target =
      path === "guid"
        ? capture.guid
        : path === "parent-guid"
          ? capture.parent
          : path === "symbol-guid"
            ? capture.symbol
            : null;
    if (!target) return;
    if (field.name === "sessionID") target.session = value;
    if (field.name === "localID") target.local = value;
  }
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
    capture: NodeCapture | null = null,
    path: CapturePath = "ignored",
  ): number | null {
    if (depth > limits.maxDepth) fail("KIWI_DEPTH_LIMIT");
    account(1);
    switch (type) {
      case "byte":
      case "bool":
        byte();
        return null;
      case "uint":
        return uint();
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
      for (const field of definition.fields) {
        const value = readField(
          field,
          depth + 1,
          false,
          capture,
          capturePath(path, field),
        );
        capturePart(capture, path, field, value);
      }
      return null;
    }
    const isNode = definition.name === "NodeChange";
    if (isNode && primaryNode) {
      nodeChangeRecords++;
      if (nodeChangeRecords > limits.maxNodeRecords) fail("KIWI_NODE_LIMIT");
    } else if (isNode) nestedNodeChangeRecords++;
    const activeCapture: NodeCapture | null = isNode
      ? primaryNode && guidAvailable
        ? {
            guid: { session: null, local: null },
            parent: { session: null, local: null },
            symbol: { session: null, local: null },
          }
        : null
      : capture;
    const activePath: CapturePath = isNode && primaryNode ? "node" : path;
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
      const value = readField(
        field,
        depth + 1,
        rootNodes,
        activeCapture,
        capturePath(activePath, field),
      );
      capturePart(activeCapture, activePath, field, value);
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
      if (activeCapture) {
        const guid = key(activeCapture.guid);
        if (guid !== null) {
          recordsWithGuid++;
          if (guids.has(guid)) repeatedGuidRecords++;
          else guids.add(guid);
        }
        const parent = key(activeCapture.parent);
        if (parentsAvailable && parent !== null) parents.push(parent);
        const symbol = key(activeCapture.symbol);
        if (symbolsAvailable && symbol !== null) symbols.push(symbol);
      }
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
    capture: NodeCapture | null = null,
    path: CapturePath = "ignored",
  ): number | null {
    if (field.type === null) return fail("KIWI_TYPE_UNSUPPORTED");
    if (!field.isArray)
      return scalar(field.type, depth, primaryNode, capture, path);
    account(1);
    const length = uint();
    if (length > limits.maxArrayLength) fail("KIWI_ARRAY_LIMIT");
    if (field.type === "byte") {
      if (length > limits.maxByteArrayBytes) fail("KIWI_BYTES_LIMIT");
      skip(length);
      return null;
    }
    if (length > limits.maxValues - visited) fail("KIWI_VALUE_LIMIT");
    for (let i = 0; i < length; i++)
      scalar(field.type, depth, primaryNode, capture, path);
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
    const coverage = currentCoverage();
    const identity: KiwiIdentityObservation =
      guidAvailable && coverage === "present"
        ? {
            coverage: "available",
            recordsWithGuid,
            uniqueGuids: guids.size,
            repeatedGuidRecords,
            recordsWithoutGuid: nodeChangeRecords - recordsWithGuid,
            parents: parentsAvailable
              ? {
                  coverage: "available",
                  observed: parents.length,
                  unmatched: unmatched(parents),
                }
              : { coverage: "unavailable" },
            symbols: symbolsAvailable
              ? {
                  coverage: "available",
                  observed: symbols.length,
                  unmatched: unmatched(symbols),
                }
              : { coverage: "unavailable" },
          }
        : { coverage: "unavailable" };
    return {
      ok: true,
      bytesRead: offset,
      valuesVisited: visited,
      nodeChangeRecords,
      nestedNodeChangeRecords,
      nodeChangesCoverage: coverage,
      missingNodeType,
      nodeTypes,
      identity,
    };
  } catch (error) {
    return {
      ok: false,
      code:
        error instanceof DecodeFailure ? error.code : "KIWI_ANALYSIS_FAILED",
    };
  }
}
