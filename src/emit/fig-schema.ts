import { ByteBuffer, decodeBinarySchema } from "kiwi-schema";
import type {
  FigSchemaDefinition,
  FigSchemaField,
  FigSchemaLimits,
  FigSchemaResult,
} from "../vtypes/fig-schema.js";

/** Inspect the embedded Kiwi schema as untrusted data, not as proof of Figma behavior. */
export function readFigSchema(
  bytes: Uint8Array,
  limits: FigSchemaLimits,
): FigSchemaResult {
  if (
    ![limits.maxBytes, limits.maxDefinitions, limits.maxFields].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    )
  )
    return { ok: false, code: "FIG_SCHEMA_LIMITS_INVALID" };
  if (bytes.byteLength > limits.maxBytes)
    return { ok: false, code: "FIG_SCHEMA_BYTES_LIMIT" };
  let count = 0,
    shift = 0,
    ended = false;
  for (let index = 0; index < 5; index++) {
    const byte = bytes[index];
    if (byte === undefined || (index === 4 && (byte & 0xf0) !== 0))
      return { ok: false, code: "FIG_SCHEMA_INVALID" };
    count += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) {
      ended = true;
      break;
    }
    shift += 7;
  }
  if (!ended) return { ok: false, code: "FIG_SCHEMA_INVALID" };
  if (count > limits.maxDefinitions)
    return { ok: false, code: "FIG_SCHEMA_DEFINITIONS_LIMIT" };
  try {
    const reader = new ByteBuffer(bytes);
    const raw: unknown = decodeBinarySchema(reader);
    let exhausted = false;
    try {
      reader.readByte();
    } catch (error) {
      if (error instanceof Error && error.message === "Index out of bounds")
        exhausted = true;
    }
    if (!exhausted) return { ok: false, code: "FIG_SCHEMA_TRAILING_DATA" };
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("definitions" in raw) ||
      !Array.isArray(raw.definitions) ||
      raw.definitions.length !== count
    )
      return { ok: false, code: "FIG_SCHEMA_INVALID" };
    const definitions: FigSchemaDefinition[] = [];
    let fieldCount = 0;
    for (const item of raw.definitions) {
      const definition: unknown = item;
      if (
        typeof definition !== "object" ||
        definition === null ||
        !("name" in definition) ||
        typeof definition.name !== "string" ||
        !("kind" in definition) ||
        (definition.kind !== "ENUM" &&
          definition.kind !== "STRUCT" &&
          definition.kind !== "MESSAGE") ||
        !("fields" in definition) ||
        !Array.isArray(definition.fields)
      )
        return { ok: false, code: "FIG_SCHEMA_INVALID" };
      fieldCount += definition.fields.length;
      if (fieldCount > limits.maxFields)
        return { ok: false, code: "FIG_SCHEMA_FIELDS_LIMIT" };
      const fields: FigSchemaField[] = [];
      for (const itemField of definition.fields) {
        const field: unknown = itemField;
        if (
          typeof field !== "object" ||
          field === null ||
          !("name" in field) ||
          typeof field.name !== "string" ||
          !("type" in field) ||
          (field.type !== null && typeof field.type !== "string") ||
          !("isArray" in field) ||
          typeof field.isArray !== "boolean" ||
          !("value" in field) ||
          typeof field.value !== "number" ||
          !Number.isSafeInteger(field.value) ||
          field.value < 0
        )
          return { ok: false, code: "FIG_SCHEMA_INVALID" };
        fields.push({
          name: field.name,
          type: field.type,
          isArray: field.isArray,
          value: field.value,
        });
      }
      definitions.push({
        name: definition.name,
        kind: definition.kind,
        fields,
      });
    }
    return { ok: true, definitions, fieldCount };
  } catch {
    return { ok: false, code: "FIG_SCHEMA_INVALID" };
  }
}
