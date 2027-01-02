export type LocalResourceReason =
  | "external"
  | "url-unsupported"
  | "outside-project"
  | "not-found"
  | "format-unsupported";
export type LocalResourceResult =
  | { readonly kind: "file"; readonly file: string }
  | { readonly kind: "error"; readonly reason: LocalResourceReason };
export type LocalResourceResolver = (
  from: string,
  raw: string,
) => LocalResourceResult;
