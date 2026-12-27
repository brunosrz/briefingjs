// Compare domain: graph/reference shapes the comparator walks,
// before they are proven into contracts.ts entities.

import type { RawCaptureNode, RawCaptureScreen } from "./capture.js";
import { isJsonObject, type JsonObject, type JsonValue } from "./json.js";

export interface GraphComponentMark {
  name: string;
  masterId?: string;
  master?: string | boolean;
  instanceOf?: string;
  isMaster?: boolean;
  fixedSize?: boolean;
  sizing?: string;
  variant?: string;
  [field: string]: JsonValue;
}

export interface GraphRawNode
  extends Omit<RawCaptureNode, "component" | "children"> {
  kind?: string;
  name?: string;
  parentId?: string;
  componentId?: string;
  component?: string | GraphComponentMark;
  children?: GraphRawNode[];
}

export interface GraphRaw {
  version?: number;
  kind?: string;
  nodes?: GraphRawNode[];
  entities?: GraphRawNode[];
  edges?: { from: string; to: string; kind: string }[];
  theme?: JsonObject;
  counts?: { [kind: string]: number };
  [field: string]: JsonValue;
}

export interface ReferenceRaw {
  version?: number;
  kind?: string;
  screens?: RawCaptureScreen[];
  captureScreens?: RawCaptureScreen[];
  components?: { id: string; name: string; model: RawCaptureNode }[];
  theme?: JsonObject;
  limitations?: string[];
  [field: string]: JsonValue;
}

export type CompareRawObject = GraphRawNode;

export function isGraphRawNode(value: unknown): value is GraphRawNode {
  return isJsonObject(value);
}

export function graphNodes(graph: GraphRaw): GraphRawNode[] {
  if (Array.isArray(graph.nodes)) return graph.nodes;
  if (Array.isArray(graph.entities)) return graph.entities;
  return [];
}
