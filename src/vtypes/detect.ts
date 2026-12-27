// Detect domain: briefingjs.json / package manifest shapes,
// validated field by field in detect/detect.ts.

import { isJsonObject, type JsonValue } from "./json.js";

export interface RawAssetDeclaration {
  match: string;
  [field: string]: JsonValue;
}

export interface RawSiteConfig {
  name?: string;
  root?: string;
  builder?: string;
  routes?: string[];
  breakpoints?: JsonValue[];
  themes?: string[];
  locales?: string[];
  buildCommand?: string;
  startCommand?: string;
  outputDir?: string;
  capture?: JsonValue;
  assets?: RawAssetDeclaration[];
  paletteJpg?: boolean;
  screenshotRenders?: JsonValue[];
  [field: string]: JsonValue;
}

export interface RawBriefingConfig {
  sites?: RawSiteConfig[];
  [field: string]: JsonValue;
}

export interface RawPackageManifest {
  name?: string;
  version?: string;
  scripts?: { [name: string]: string };
  dependencies?: { [name: string]: string };
  devDependencies?: { [name: string]: string };
  [field: string]: JsonValue;
}

export type DetectRawObject = RawSiteConfig;

export function isRawSiteConfig(value: unknown): value is RawSiteConfig {
  return isJsonObject(value);
}

export function rawSites(config: RawBriefingConfig): RawSiteConfig[] {
  return Array.isArray(config.sites) ? config.sites : [];
}
