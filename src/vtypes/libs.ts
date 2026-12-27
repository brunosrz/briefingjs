// Lib-specific capture state (Monaco, xterm, ...): discriminated
// union, one variant per lib, never a generic bag.

export interface TextSelection {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface MonacoState {
  kind: "monaco";
  code: string;
  language: string;
  theme: string | null;
  selection: TextSelection | null;
}

export interface XtermState {
  kind: "xterm";
  lines: string[];
  cursorRow: number;
  cursorColumn: number;
  theme: string | null;
}

export type LibState = MonacoState | XtermState;
export type LibKind = LibState["kind"];
