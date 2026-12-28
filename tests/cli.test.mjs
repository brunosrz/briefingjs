import { describe, expect, test } from "bun:test";
import { main } from "../src/cli/index.ts";
import { loadContract, requireApi } from "./helpers/contract.mjs";

const mod = await loadContract("../src/core/components-first.ts");

describe("CLI", () => {
  test("comando desconhecido sai com codigo de erro, nao sucesso", async () => {
    await expect(main(["comando-que-nao-existe"])).rejects.toThrow(
      /comando desconhecido/,
    );
  });

  test("help lista build, merge e doctor", () => {
    const cliHelp = requireApi(mod, "cliHelp", "cli");
    const help = cliHelp();
    for (const command of ["build", "merge", "doctor"]) {
      expect(help).toContain(command);
    }
  });

  test("negativo: build sem projeto detectavel falha nomeando o motivo", async () => {
    const runBuild = requireApi(mod, "runBuild", "cli");
    const result = await runBuild({ root: "/tmp/nao-existe-bjs" });
    expect(result.exitCode).not.toBe(0);
    expect(result.message).toBeTruthy();
  });

  test("negativo: flag desconhecida nao e ignorada em silencio", async () => {
    await expect(main(["build", "--flag-inventada"])).rejects.toThrow();
  });
});
