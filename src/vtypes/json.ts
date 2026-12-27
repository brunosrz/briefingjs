// JSON boundary types, in the spirit of Vectora's backend/vtypes:
// external JSON enters as JsonValue (recursive, never a raw bag) and
// is narrowed with typed guards before any domain code touches it.

export type JsonScalar = string | number | boolean | null;
export type JsonValue = JsonScalar | JsonValue[] | JsonObject;
export interface JsonObject {
  [key: string]: JsonValue;
}

/** A JSON object whose shape has not been narrowed to a domain type yet. */
export type UntypedJsonObject = JsonObject;

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (isJsonObject(value)) return Object.values(value).every(isJsonValue);
  return false;
}

/** Parse external JSON text into JsonValue, rejecting anything else. */
export function parseJsonValue(text: string): JsonValue {
  const parsed: unknown = JSON.parse(text);
  if (!isJsonValue(parsed))
    throw new TypeError("JSON externo fora do contrato JsonValue");
  return parsed;
}

export function jsonString(value: JsonValue | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

export function jsonNumber(value: JsonValue | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function jsonObject(value: JsonValue | undefined): JsonObject | null {
  return isJsonObject(value) ? value : null;
}

export function jsonArray(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

/** Deep-convert a domain value to JsonValue via its JSON form. */
export function toJsonValue(value: unknown): JsonValue {
  const text = JSON.stringify(value);
  if (text === undefined)
    throw new TypeError("valor sem forma JSON para JsonValue");
  return parseJsonValue(text);
}

export function toJsonObject(value: unknown): JsonObject {
  const json = toJsonValue(value);
  if (!isJsonObject(json))
    throw new TypeError("valor JSON não é objeto para JsonObject");
  return json;
}
