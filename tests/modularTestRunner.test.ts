import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildModularTestPlan,
  collectTransitiveDependencies,
  mergeModularTestResultsIntoCache,
} from "../scripts/modular_test_runner.ts";

const tempDirs: string[] = [];

function createTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "modular-test-runner-"));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.mkdirSync(path.join(dir, "tests"), { recursive: true });

  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ dependencies: {}, devDependencies: { vitest: "^5.0.0" } }),
  );
  fs.writeFileSync(path.join(dir, "vitest.config.ts"), "export default {};\n");
  fs.writeFileSync(path.join(dir, "src", "shared.ts"), "export const sharedVal = 1;\n");
  fs.writeFileSync(
    path.join(dir, "src", "alpha.ts"),
    'import { sharedVal } from "./shared.ts";\nexport const alpha = sharedVal + 1;\n',
  );
  fs.writeFileSync(path.join(dir, "src", "beta.ts"), "export const beta = 42;\n");

  fs.writeFileSync(
    path.join(dir, "tests", "alpha.test.ts"),
    'import { alpha } from "../src/alpha.ts";\nexport const ok = alpha;\n',
  );
  fs.writeFileSync(
    path.join(dir, "tests", "beta.test.ts"),
    'import { beta } from "../src/beta.ts";\nexport const ok = beta;\n',
  );
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Modular project test runner (incremental revalidation)", () => {
  it("resolves transitive source dependencies per test module", () => {
    const root = createTempWorkspace();
    const alphaDeps = collectTransitiveDependencies(root, "tests/alpha.test.ts");
    const betaDeps = collectTransitiveDependencies(root, "tests/beta.test.ts");

    expect(alphaDeps).toEqual(["src/alpha.ts", "src/shared.ts", "tests/alpha.test.ts"]);
    expect(betaDeps).toEqual(["src/beta.ts", "tests/beta.test.ts"]);
  });

  it("skips all unchanged passing modules and only reruns affected modules on source edits", () => {
    const root = createTempWorkspace();

    // First run: no cache -> both modules are dirty ("new")
    const plan1 = buildModularTestPlan({ rootDir: root, previousCache: null });
    expect(plan1.dirtyFiles).toEqual(["tests/alpha.test.ts", "tests/beta.test.ts"]);
    expect(plan1.cachedFiles).toEqual([]);

    const cacheAfterPass = mergeModularTestResultsIntoCache({
      previousCache: null,
      plan: plan1,
      modulePassMap: {
        "tests/alpha.test.ts": { passed: true, durationMs: 25 },
        "tests/beta.test.ts": { passed: true, durationMs: 18 },
      },
    });

    // Second run with no edits -> 0 dirty, both cached!
    const plan2 = buildModularTestPlan({
      rootDir: root,
      previousCache: cacheAfterPass,
    });
    expect(plan2.dirtyFiles).toEqual([]);
    expect(plan2.cachedFiles).toEqual(["tests/alpha.test.ts", "tests/beta.test.ts"]);

    // Edit ONLY src/shared.ts (transitively imported by alpha.test.ts, NOT beta.test.ts)
    fs.writeFileSync(path.join(root, "src", "shared.ts"), "export const sharedVal = 2;\n");

    const plan3 = buildModularTestPlan({
      rootDir: root,
      previousCache: cacheAfterPass,
    });
    expect(plan3.dirtyFiles).toEqual(["tests/alpha.test.ts"]);
    expect(plan3.cachedFiles).toEqual(["tests/beta.test.ts"]);
    expect(plan3.items.find((i) => i.testFile === "tests/alpha.test.ts")?.reason).toBe(
      "dependencies_changed",
    );
  });

  it("caches passing modules while keeping failed modules dirty for next revalidation", () => {
    const root = createTempWorkspace();
    const plan1 = buildModularTestPlan({ rootDir: root, previousCache: null });

    const partialCache = mergeModularTestResultsIntoCache({
      previousCache: null,
      plan: plan1,
      modulePassMap: {
        "tests/alpha.test.ts": { passed: false, durationMs: 30 },
        "tests/beta.test.ts": { passed: true, durationMs: 12 },
      },
    });

    const plan2 = buildModularTestPlan({
      rootDir: root,
      previousCache: partialCache,
    });
    expect(plan2.dirtyFiles).toEqual(["tests/alpha.test.ts"]);
    expect(plan2.cachedFiles).toEqual(["tests/beta.test.ts"]);
    expect(plan2.items.find((i) => i.testFile === "tests/alpha.test.ts")?.reason).toBe(
      "previous_failure",
    );
  });
});
