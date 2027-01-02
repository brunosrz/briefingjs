export interface FigSchemaLimits {
  readonly maxBytes: number;
  readonly maxDefinitions: number;
  readonly maxFields: number;
}
export interface FigSchemaField {
  readonly name: string;
  readonly type: string | null;
  readonly isArray: boolean;
  readonly value: number;
}
export interface FigSchemaDefinition {
  readonly name: string;
  readonly kind: "ENUM" | "STRUCT" | "MESSAGE";
  readonly fields: readonly FigSchemaField[];
}
export type FigSchemaResult =
  | {
      readonly ok: true;
      readonly definitions: readonly FigSchemaDefinition[];
      readonly fieldCount: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | "FIG_SCHEMA_LIMITS_INVALID"
        | "FIG_SCHEMA_BYTES_LIMIT"
        | "FIG_SCHEMA_DEFINITIONS_LIMIT"
        | "FIG_SCHEMA_FIELDS_LIMIT"
        | "FIG_SCHEMA_TRAILING_DATA"
        | "FIG_SCHEMA_INVALID";
    };
