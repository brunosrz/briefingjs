export type OutputIgnoreError =
  | "PROJECT_INVALID"
  | "OUTPUT_OUTSIDE_PROJECT"
  | "OUTPUT_UNSAFE"
  | "OUTPUT_PATH_UNREPRESENTABLE"
  | "OUTPUT_ALREADY_TRACKED"
  | "OUTPUT_ANCESTOR_IGNORED_LOCALLY"
  | "GIT_INSPECTION_FAILED"
  | "GITIGNORE_UNSAFE"
  | "GITIGNORE_READ_FAILED"
  | "GITIGNORE_TOO_LARGE"
  | "GITIGNORE_WRITE_FAILED"
  | "GITIGNORE_NOT_EFFECTIVE"
  | "GITIGNORE_RULE_CONFLICT"
  | "GITIGNORE_CHANGED";
export type OutputIgnoreResult =
  | { readonly ok: false; readonly code: OutputIgnoreError }
  | {
      readonly ok: true;
      readonly action: "added" | "already-ignored" | "already-declared";
      readonly git: "repository" | "not-repository";
      readonly rule: string;
    };
