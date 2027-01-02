import { expect, test } from "bun:test";
import { ViteReportReader } from "../src/builders/vite-report.ts";

const send = (reader, value) => reader.accept(JSON.stringify(value));

test("normaliza registros e não retém campos extras de entrada externa", () => {
  const reader = new ViteReportReader();
  send(reader, {
    kind: "header",
    code: "OK",
    build: "succeeded",
    viteVersion: null,
    runtime: "node",
  });
  send(reader, {
    kind: "transform",
    value: {
      id: "/entry",
      environment: null,
      hash: "a".repeat(64),
      utf16Length: 1,
      secret: "DO-NOT-REPORT",
    },
  });
  send(reader, { kind: "end", ok: true });
  const result = reader.finish(0);
  expect(result.ok).toBe(true);
  expect(JSON.stringify(result)).not.toContain("DO-NOT-REPORT");
});

test("rejeita protocolo truncado, contraditório ou com registros inválidos", () => {
  const incomplete = new ViteReportReader();
  send(incomplete, {
    kind: "header",
    code: "OK",
    build: "succeeded",
    viteVersion: null,
    runtime: "node",
  });
  expect(incomplete.finish(0)).toMatchObject({
    ok: false,
    code: "VITE_REPORT_INVALID",
  });
  const inconsistent = new ViteReportReader();
  send(inconsistent, {
    kind: "header",
    code: "OK",
    build: "not-started",
    viteVersion: null,
    runtime: "node",
  });
  send(inconsistent, { kind: "end", ok: true });
  expect(inconsistent.finish(0)).toMatchObject({
    ok: false,
    code: "VITE_REPORT_INVALID",
  });
  const invalid = new ViteReportReader();
  send(invalid, {
    kind: "header",
    code: "OK",
    build: "succeeded",
    viteVersion: null,
    runtime: "node",
  });
  send(invalid, {
    kind: "transform",
    value: { id: "/x", environment: null, hash: "bad", utf16Length: 2 },
  });
  send(invalid, { kind: "end", ok: true });
  expect(invalid.finish(0)).toMatchObject({
    ok: false,
    code: "VITE_REPORT_INVALID",
  });
});
