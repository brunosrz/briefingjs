import type { SourceSpan } from "./modules.js";
export type LucideShape =
  "path" | "circle" | "rect" | "line" | "ellipse" | "polyline" | "polygon";
export interface LucideAttribute {
  readonly name: string;
  readonly value: string;
  readonly origin: SourceSpan;
}
export interface LucideNode {
  readonly tag: LucideShape;
  readonly attributes: readonly LucideAttribute[];
  readonly origin: SourceSpan;
}
export interface LucideIconSource {
  readonly name: string;
  readonly size: number;
  readonly nodes: readonly LucideNode[];
  readonly origin: SourceSpan;
}
export type LucideEntryResult =
  | {
      readonly ok: true;
      readonly exports: readonly {
        readonly name: string;
        readonly specifier: string;
        readonly origin: SourceSpan;
      }[];
    }
  | {
      readonly ok: false;
      readonly code:
        | "LUCIDE_SOURCE_INVALID"
        | "LUCIDE_EXPORT_UNRESOLVED"
        | "LUCIDE_EXPORT_AMBIGUOUS";
    };
export type LucideIconResult =
  | { readonly ok: true; readonly icon: LucideIconSource }
  | {
      readonly ok: false;
      readonly code: "LUCIDE_SOURCE_INVALID" | "LUCIDE_ICON_UNSUPPORTED";
    };
export interface LucideSourceEvidence {
  readonly exported: string;
  readonly packageRoot: string;
  readonly version: string;
  readonly entry: string;
  readonly icon: LucideIconSource;
  readonly uses: readonly SourceSpan[];
}
export interface LucideSourceLimitation {
  readonly code:
    | "LUCIDE_PACKAGE_UNAVAILABLE"
    | "LUCIDE_ENTRY_UNAVAILABLE"
    | "LUCIDE_EXPORT_UNRESOLVED"
    | "LUCIDE_EXPORT_AMBIGUOUS"
    | "LUCIDE_SOURCE_INVALID"
    | "LUCIDE_ICON_UNSUPPORTED";
  readonly packageRoot: string | null;
  readonly exported: string | null;
}
export interface LucideSourceInventory {
  readonly icons: readonly LucideSourceEvidence[];
  readonly limitations: readonly LucideSourceLimitation[];
}
