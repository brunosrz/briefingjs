export type KiwiEncodeValue =
  | {
      readonly kind: "fields";
      readonly entries: readonly (readonly [string, KiwiEncodeValue])[];
    }
  | { readonly kind: "array"; readonly values: readonly KiwiEncodeValue[] }
  | { readonly kind: "bytes"; readonly value: Uint8Array }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "integer64"; readonly value: bigint }
  | { readonly kind: "boolean"; readonly value: boolean }
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "enum"; readonly value: string };
export interface KiwiEncodeLimits {
  readonly maxBytes: number;
  readonly maxDepth: number;
  readonly maxValues: number;
  readonly maxArrayLength: number;
  readonly maxStringBytes: number;
}
export type KiwiEncodeError =
  | "KIWI_LIMITS_INVALID"
  | "KIWI_SCHEMA_INVALID"
  | "KIWI_VALUE_INVALID"
  | "KIWI_OUTPUT_LIMIT"
  | "KIWI_DEPTH_LIMIT"
  | "KIWI_VALUE_LIMIT"
  | "KIWI_ARRAY_LIMIT"
  | "KIWI_STRING_LIMIT";
export type KiwiEncodeResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly code: KiwiEncodeError };
