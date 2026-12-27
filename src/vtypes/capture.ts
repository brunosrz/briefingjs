// Capture domain: raw bundle/screen/node shapes crossing disk,
// narrowed field by field into the domain model (core/model.ts).

import { isJsonObject, type JsonObject, type JsonValue } from "./json.js";

export interface RawRect {
  x: number;
  y: number;
  width: number;
  height: number;
  [field: string]: JsonValue;
}

export interface RawImageRef {
  src: string;
  kind?: string;
  width?: number;
  height?: number;
  data?: string;
  hash?: string;
  [field: string]: JsonValue;
}

export interface RawCaptureNode {
  tag?: string;
  id?: string;
  classes?: string[];
  attributes?: { [name: string]: string };
  styles?: { [property: string]: string };
  rect?: RawRect;
  text?: string;
  hidden?: boolean;
  component?: string;
  image?: RawImageRef;
  children?: RawCaptureNode[];
  payload?: JsonObject;
  [field: string]: JsonValue;
}

export interface RawCaptureScreen {
  route?: string;
  title?: string;
  size?: { name: string; width: number; height: number };
  themeName?: string;
  language?: string;
  state?: string;
  root?: RawCaptureNode;
  [field: string]: JsonValue;
}

export interface RawCaptureBundle {
  version?: number;
  generatedAt?: string;
  screens?: RawCaptureScreen[];
  components?: JsonValue[];
  warnings?: string[];
  [field: string]: JsonValue;
}

export type CaptureRawObject = RawCaptureNode;

export function isRawCaptureNode(value: unknown): value is RawCaptureNode {
  return isJsonObject(value);
}

export function rawChildren(node: RawCaptureNode): RawCaptureNode[] {
  return Array.isArray(node.children) ? node.children : [];
}

export function rawClasses(node: RawCaptureNode): string[] {
  return Array.isArray(node.classes)
    ? node.classes.filter((c): c is string => typeof c === "string")
    : [];
}

/** Extra manifest fields merged into the emit manifest. */
export interface ManifestExtra {
  run?: RunMetadata;
  [field: string]: JsonValue;
}

/** Run metadata recorded in the emitted manifest. */
export interface RunMetadata {
  site?: string;
  builder?: string;
  route?: string;
  captureMode?: string;
  hash?: string;
  startedAt?: string;
  [field: string]: JsonValue;
}
