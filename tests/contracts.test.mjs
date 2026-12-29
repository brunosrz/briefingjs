import { describe, expect, test } from "bun:test";
import { BUILDER_HANDLERS } from "../src/builders/index.ts";
import { FRAMEWORK_HANDLERS } from "../src/frameworks/index.ts";
import { LIB_HANDLERS } from "../src/libs/index.ts";
import { loadContract, requireApi } from "./helpers/contract.mjs";

const mod = await loadContract("../src/detect/project-detection.ts");

describe("contratos frameworks/builders/libs", () => {
  test.each([
    ["frameworks", FRAMEWORK_HANDLERS],
    ["builders", BUILDER_HANDLERS],
    ["libs", LIB_HANDLERS],
  ])(
    "registro %s sem kind duplicado e com prioridade unica por kind",
    (_name, handlers) => {
      const kinds = handlers.map((h) => h.kind);
      expect(new Set(kinds).size).toBe(kinds.length);
      expect(handlers.length).toBeGreaterThan(10);
    },
  );

  test("todo handler de lib expoe detect/extract/emit tipados", () => {
    for (const handler of LIB_HANDLERS) {
      expect(typeof handler.detect).toBe("function");
      expect(typeof handler.extract).toBe("function");
      expect(typeof handler.emit).toBe("function");
      expect(typeof handler.priority).toBe("number");
    }
  });

  test.each([
    "monaco",
    "xterm",
    "motion",
    "recharts",
    "graph",
    "pdf",
    "markdown",
    "canvas",
  ])("lib %s tem handler especifico registrado", (kind) => {
    expect(LIB_HANDLERS.some((h) => h.kind === kind)).toBe(true);
  });

  test("placeholder e nomeado como placeholder, nunca como suporte provado", () => {
    const contractStatus = requireApi(mod, "contractStatus", "contracts");
    for (const handler of [
      ...FRAMEWORK_HANDLERS,
      ...BUILDER_HANDLERS,
      ...LIB_HANDLERS,
    ]) {
      const status = contractStatus(handler.kind);
      expect(["proven", "placeholder"]).toContain(status.status);
      if (status.status === "placeholder")
        expect(status.limitation).toBeTruthy();
    }
  });

  test("negativo: kind desconhecido nao resolve handler", () => {
    const contractStatus = requireApi(mod, "contractStatus", "contracts");
    expect(contractStatus("kind-inventado").status).toBe("unknown");
  });

  test("regressao happy: grafo e grafico sao contratos distintos", () => {
    const kinds = LIB_HANDLERS.map((h) => h.kind);
    expect(kinds).toContain("graph");
    expect(kinds).toContain("recharts");
  });

  test("regressao bad: prefixo sem fronteira nao rouba no alheio", () => {
    const handlerForClass = requireApi(mod, "handlerForClass", "contracts");
    expect(handlerForClass("river")).toBeNull();
    expect(handlerForClass("slate-gray-500")).toBeNull();
    expect(handlerForClass("three-column")).toBeNull();
  });
});
