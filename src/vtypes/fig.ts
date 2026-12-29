// Fig domain: the decoded Kiwi message tree of a .fig file.
// Known fields are typed; the index signature only carries schema
// fields this emission does not model yet, still as FigValue.

import { type FigGuid, figGuid } from "./ids.js";
import { isJsonObject, type JsonValue } from "./json.js";

export type FigValue =
  null | boolean | number | string | Uint8Array | FigValue[] | FigRecord;

export interface FigRecord {
  [field: string]: FigValue;
}

export interface FigGuidParts {
  sessionID: number;
  localID: number;
  [field: string]: FigValue;
}

export interface FigVector {
  x: number;
  y: number;
  [field: string]: FigValue;
}

export interface FigTransform {
  m00: number;
  m01: number;
  m02: number;
  m10: number;
  m11: number;
  m12: number;
  [field: string]: FigValue;
}

export interface FigColor {
  r: number;
  g: number;
  b: number;
  a: number;
  [field: string]: FigValue;
}

export interface FigParentIndex {
  guid: FigGuidParts;
  position: string;
  [field: string]: FigValue;
}

export interface FigVariableAlias {
  guid: FigGuidParts;
  [field: string]: FigValue;
}

export interface FigPaint {
  type?: string;
  color?: FigColor;
  opacity?: number;
  visible?: boolean;
  colorVar?: { value?: { alias?: FigVariableAlias } };
  [field: string]: FigValue;
}

export type FigEffectType =
  "INNER_SHADOW" | "DROP_SHADOW" | "FOREGROUND_BLUR" | "BACKGROUND_BLUR";

/** CSS position sticky/fixed no prototipo do Figma. */
export type FigScrollBehavior =
  "SCROLLS" | "FIXED_WHEN_CHILD_OF_SCROLLING_FRAME" | "STICKY_SCROLLS";

export interface FigEffect {
  type: FigEffectType;
  color?: FigColor;
  offset?: FigVector;
  radius?: number;
  visible?: boolean;
  blendMode?: string;
  spread?: number;
  showShadowBehindNode?: boolean;
  [field: string]: FigValue;
}

export interface FigFontName {
  family: string;
  style: string;
  [field: string]: FigValue;
}

export interface FigVariableMode {
  name: string;
  [field: string]: FigValue;
}

export interface FigNodeChange {
  guid?: FigGuidParts;
  phase?: string;
  type?: string;
  name?: string;
  parentIndex?: FigParentIndex;
  size?: FigVector;
  transform?: FigTransform;
  fillPaints?: FigPaint[];
  strokePaints?: FigPaint[];
  effects?: FigEffect[];
  dashPattern?: number[];
  fontName?: FigFontName;
  textData?: FigRecord;
  symbolData?: FigRecord;
  variableSetModes?: FigVariableMode[];
  variableModeBySetMap?: FigRecord;
  /** Tag tipada do nó capturado que originou este nó fig.
   * Interno da emissão (fora do schema kiwi, não serializa):
   * quem decide comportamento por elemento lê a tag, nunca
   * regex sobre o nome seletor. */
  sourceTag?: string;
  scrollBehavior?: FigScrollBehavior;
  visible?: boolean;
  opacity?: number;
  [field: string]: FigValue;
}

export interface FigBlob {
  bytes: Uint8Array;
  [field: string]: FigValue;
}

export interface FigMessage {
  type?: string;
  sessionID?: number;
  nodeChanges?: FigNodeChange[];
  blobs?: FigBlob[];
  [field: string]: FigValue;
}

export type FigRawObject = FigNodeChange;
export type FigRawValue = FigValue;
export type FigRawMessage = FigMessage;
export type FigRawNode = FigNodeChange;

export function isFigRecord(value: unknown): value is FigRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFigGuidParts(value: unknown): value is FigGuidParts {
  return (
    isFigRecord(value) &&
    typeof value.sessionID === "number" &&
    typeof value.localID === "number" &&
    Object.keys(value).length === 2
  );
}

export function figGuidKey(guid: FigGuidParts): FigGuid {
  return figGuid(`${guid.sessionID}:${guid.localID}`);
}

export function figNodeChanges(message: FigMessage): FigNodeChange[] {
  return Array.isArray(message.nodeChanges) ? message.nodeChanges : [];
}

export function asFigNodeChange(
  value: JsonValue | FigValue | undefined,
): FigNodeChange | null {
  return isJsonObject(value) || isFigRecord(value)
    ? (value as FigNodeChange)
    : null;
}
