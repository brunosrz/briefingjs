// JSON boundary types, in the spirit of Vectora's backend/vtypes:
// external JSON enters as JsonValue (recursive, never a raw bag) and
// is narrowed with typed guards before any domain code touches it.

export type JsonScalar = string | number | boolean | null;
export type JsonValue = JsonScalar | JsonValue[] | JsonObject;
export interface JsonObject {
  [key: string]: JsonValue;
}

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

/** Valor serializável em streaming (domínio, sem tipagem crua). */
export type JsonStreamValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly JsonStreamValue[]
  | JsonStreamObject
  | JsonStreamToJson;

export interface JsonStreamObject {
  readonly [field: string]: JsonStreamValue;
}

/** Objeto cuja forma JSON nasce do toJSON, recebendo a chave. */
export interface JsonStreamToJson {
  toJSON(key: string): JsonStreamValue;
}

/**
 * Compatibilidade estrutural de um tipo de domínio com a fronteira:
 * interface sem index signature (BundleGraph, Reference, manifesto)
 * não é JsonStreamObject, mas cada campo dela precisa ser valor de
 * streaming. Campo função/bigint/symbol reprova na
 * compilação; undefined é omitido em objeto e null em array, como
 * no JSON.stringify.
 */
export type JsonStreamCheck<
  T,
  Depth extends readonly unknown[] = [],
> = Depth["length"] extends 6
  ? // Tipo recursivo (CaptureNode.children, JsonValue): a checagem
    // desce 6 níveis e para — além disso quem reprova é o runtime
    // do streaming (circular/bigint viram TypeError nomeado).
    true
  : T extends string | number | boolean | null | undefined
    ? true
    : T extends readonly (infer Item)[]
      ? JsonStreamCheck<Item, [...Depth, unknown]>
      : T extends { toJSON(key: string): infer Result }
        ? JsonStreamCheck<Result, [...Depth, unknown]>
        : T extends (...args: never[]) => unknown
          ? false
          : T extends object
            ? false extends {
                [Field in keyof T]: JsonStreamCheck<
                  T[Field],
                  [...Depth, unknown]
                >;
              }[keyof T]
              ? false
              : true
            : false;

/**
 * Cruza um valor de domínio pra fronteira de streaming sem passar
 * por unknown: o tipo é conferido campo a campo na compilação e a
 * referência segue a mesma (nada é copiado nem materializado).
 */
export function asJsonStreamValue<T>(
  value: JsonStreamCheck<T> extends true ? T : never,
): JsonStreamValue {
  return value as JsonStreamValue;
}
