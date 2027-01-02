import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("CI executa os testes TDD reais em pull requests", () => {
  const workflow = Bun.YAML.parse(
    readFileSync(".github/workflows/ci.yml", "utf8"),
  );
  const jobs = Object.values(workflow.jobs);
  const running = jobs
    .flatMap((job) => job.steps ?? [])
    .some(
      (step) =>
        typeof step.run === "string" &&
        /(?:^|\n|&&\s*)\s*scons\s+test(?:\s|$)/.test(step.run),
    );
  expect(running).toBe(true);
});
