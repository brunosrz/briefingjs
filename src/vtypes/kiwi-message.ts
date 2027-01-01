export interface KiwiMessageLimits {
  readonly maxBytes: number;
  readonly maxDepth: number;
  readonly maxValues: number;
  readonly maxArrayLength: number;
  readonly maxStringBytes: number;
  readonly maxByteArrayBytes: number;
}
export type KiwiMessageError =
  | "KIWI_LIMITS_INVALID"
  | "KIWI_INPUT_LIMIT"
  | "KIWI_SCHEMA_AMBIGUOUS"
  | "KIWI_ROOT_MISSING"
  | "KIWI_TYPE_UNSUPPORTED"
  | "KIWI_TRUNCATED"
  | "KIWI_INVALID_VARINT"
  | "KIWI_UNKNOWN_FIELD"
  | "KIWI_DUPLICATE_FIELD"
  | "KIWI_DEPTH_LIMIT"
  | "KIWI_VALUE_LIMIT"
  | "KIWI_ARRAY_LIMIT"
  | "KIWI_STRING_LIMIT"
  | "KIWI_BYTES_LIMIT"
  | "KIWI_TRAILING_DATA"
  | "KIWI_ANALYSIS_FAILED";
export type KiwiNodeTypeCount =
  | { readonly name: string; readonly count: number }
  | { readonly name: null; readonly value: number; readonly count: number };
export type KiwiMessageInspection =
  | { readonly ok: false; readonly code: KiwiMessageError }
  | {
      readonly ok: true;
      readonly bytesRead: number;
      readonly valuesVisited: number;
      readonly nodeChangeRecords: number;
      readonly nestedNodeChangeRecords: number;
      readonly nodeChangesCoverage:
        | "absent-in-schema"
        | "incompatible-schema"
        | "absent-in-message"
        | "present";
      readonly missingNodeType: number;
      readonly nodeTypes: readonly KiwiNodeTypeCount[];
    };
