// Framework/builder registries are production code: doctor/init
// detection over the real labs must claim them.
import { describe, expect, test } from "bun:test";
import { detectRegistries } from "../src/detect/registries.ts";

describe("detectRegistries over labs", () => {
  test("tanstack lab: framework and builder claimed", () => {
    const found = detectRegistries("labs/tanstack");
    expect(found.framework).not.toBeNull();
    expect(found.builder).not.toBeNull();
  });
  test("html lab: claimed, not unknown", () => {
    const found = detectRegistries("labs/html");
    expect(found.framework).not.toBeNull();
    expect(found.builder).not.toBeNull();
  });
  test("vue-nuxt lab: nuxt framework claimed", () => {
    const found = detectRegistries("labs/vue-nuxt");
    expect(found.framework).toBe("nuxt");
  });
});
