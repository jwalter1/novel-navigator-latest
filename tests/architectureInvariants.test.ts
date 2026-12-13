import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { collectAllServerExpressRoutes } from "../scripts/routeScanner.ts";

const ROOT = process.cwd();
const JIT_MAX_LINES = 180;

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function collectDeclaredExpressRoutes(): Set<string> {
  const routes = new Set<string>();
  for (const entry of collectAllServerExpressRoutes(ROOT)) {
    if (!entry.isMiddlewareOnly) {
      routes.add(entry.routePath);
    }
  }
  return routes;
}

describe("Server security middleware ordering & route uniqueness invariants", () => {
  it("mounts auth, cost context, admin, S3 guard, and quota middleware strictly BEFORE all post-guard domain route registrars", () => {
    const serverSrc = readWorkspaceFile("server.ts");

    const requiredGuards = [
      'app.use("/api", attachAuthUserMiddleware)',
      'app.use("/api", apiCostContextMiddleware)',
      'app.use("/api/admin", requireAdminMiddleware)',
      'app.use("/api/import", requireAdminMiddleware)',
      'app.use("/api/s3", guardS3AccessMiddleware)',
      "enforceApiQuota(",
    ];

    const routeRegistrars = [
      "registerImageGenerationRoutes(",
      "registerS3StorageRoutes(",
      "registerCoverAnimationRoutes(",
      "registerImportSearchRoutes(",
      "registerStaticCatalogRoutes(",
      "registerSearchAndCostRoutes(",
      "registerCatalogMetadataRoutes(",
      "registerBookImportRoutes(",
      "registerImportStepRoutes(",
      "registerReaderAiRoutes(",
      "registerElevenLabsTtsRoutes(",
    ];

    const guardIndices = requiredGuards.map((needle) => {
      const idx = serverSrc.indexOf(needle);
      expect(idx, `Missing security guard in server.ts: ${needle}`).toBeGreaterThan(-1);
      return { needle, idx };
    });

    const maxGuardIdx = Math.max(...guardIndices.map((g) => g.idx));

    for (const registrar of routeRegistrars) {
      // Find the call site (skipping the import statement at the top of the file)
      const firstIdx = serverSrc.indexOf(registrar);
      const callIdx = serverSrc.lastIndexOf(registrar);
      expect(firstIdx, `Missing route registrar in server.ts: ${registrar}`).toBeGreaterThan(-1);
      expect(
        callIdx,
        `Route registrar ${registrar} must appear strictly AFTER all security/quota middleware in server.ts`,
      ).toBeGreaterThan(maxGuardIdx);
    }
  });

  it("ensures every /api/admin/* route registered before the global /api/admin guard mounts requireAdminMiddleware inline", () => {
    const preGuardModules = new Set([
      "server/userAndBookDataRoutes.ts",
      "server/facebookDataDeletion.ts",
      "server/quoteShareCardStore.ts",
    ]);

    const unprotectedAdminRoutes = collectAllServerExpressRoutes(ROOT).filter(
      (r) =>
        !r.isMiddlewareOnly &&
        preGuardModules.has(r.file) &&
        r.routePath.startsWith("/api/admin/") &&
        !r.hasInlineAdminGuard,
    );

    expect(
      unprotectedAdminRoutes,
      `Pre-guard /api/admin/* routes missing inline requireAdminMiddleware: ${JSON.stringify(unprotectedAdminRoutes, null, 2)}`,
    ).toEqual([]);
  });

  it("prevents duplicate Express route handlers for the same METHOD + path across server.ts and server/*.ts", () => {
    const handlers = collectAllServerExpressRoutes(ROOT).filter((r) => !r.isMiddlewareOnly);
    const seen = new Map<string, { file: string; line: number }>();
    const duplicates: Array<{ key: string; first: string; second: string }> = [];

    for (const h of handlers) {
      const key = `${h.method} ${h.routePath}`;
      const existing = seen.get(key);
      if (existing) {
        duplicates.push({
          key,
          first: `${existing.file}:${existing.line}`,
          second: `${h.file}:${h.line}`,
        });
      } else {
        seen.set(key, { file: h.file, line: h.line });
      }
    }

    expect(
      duplicates,
      `Duplicate Express route handlers found: ${JSON.stringify(duplicates, null, 2)}`,
    ).toEqual([]);
  });
});

describe("Two-Tier JIT documentation invariants", () => {
  const contextDir = path.join(ROOT, "docs", "context");
  const contextFiles = fs
    .readdirSync(contextDir)
    .filter((f) => f.endsWith(".md"))
    .sort();

  it("enforces the <= 180-line JIT budget on ARCHITECTURE.md and every docs/context/*.md card", () => {
    const archLines = readWorkspaceFile("ARCHITECTURE.md").split("\n").length;
    expect(archLines, `ARCHITECTURE.md has ${archLines} lines (budget <= ${JIT_MAX_LINES})`).toBeLessThanOrEqual(
      JIT_MAX_LINES,
    );

    expect(contextFiles.length).toBeGreaterThanOrEqual(9);
    for (const file of contextFiles) {
      const rel = `docs/context/${file}`;
      const lineCount = readWorkspaceFile(rel).split("\n").length;
      expect(lineCount, `${rel} has ${lineCount} lines (budget <= ${JIT_MAX_LINES})`).toBeLessThanOrEqual(
        JIT_MAX_LINES,
      );
    }
  });

  it("enforces the mandatory 4-part standard documentation format across ARCHITECTURE.md, CODE_INDEX.md, and all JIT cards", () => {
    const docTargets = [
      "ARCHITECTURE.md",
      "CODE_INDEX.md",
      ...contextFiles.map((f) => `docs/context/${f}`),
    ];

    for (const rel of docTargets) {
      const content = readWorkspaceFile(rel);
      expect(content, `${rel} missing '## 1. Abstract'`).toContain("## 1. Abstract");
      expect(content, `${rel} missing '## 2. Design Patterns, Algorithms & Mechanisms'`).toContain(
        "## 2. Design Patterns, Algorithms & Mechanisms",
      );
      expect(content, `${rel} missing '## 3.' section`).toMatch(/^## 3\.\s+/m);
      expect(content, `${rel} missing '## 4. Pitfalls & Gotchas'`).toContain(
        "## 4. Pitfalls & Gotchas",
      );
    }
  });

  it("ensures ARCHITECTURE.md routes to every Tier-1 JIT context card in docs/context/", () => {
    const arch = readWorkspaceFile("ARCHITECTURE.md");
    for (const file of contextFiles) {
      expect(
        arch,
        `ARCHITECTURE.md routing table is missing docs/context/${file}`,
      ).toContain(`docs/context/${file}`);
    }
  });

  it("verifies every concrete /api/... route cited in ARCHITECTURE.md and docs/context/*.md exists in Express server modules", () => {
    const declaredRoutes = collectDeclaredExpressRoutes();
    const docFiles = [
      "ARCHITECTURE.md",
      ...contextFiles.map((f) => `docs/context/${f}`),
    ];

    // Match backticked or standalone concrete /api/... routes (skipping wildcard/pattern shorthand like /api/foo|bar or trailing ...)
    const routeRefRe = /`(?:(?:GET|POST|PUT|PATCH|DELETE|GET\/PUT\/DELETE|POST\/PATCH\/DELETE)\s+)?(\/api\/[a-zA-Z0-9_:/-]+)`/g;

    const missing: Array<{ doc: string; route: string }> = [];

    for (const rel of docFiles) {
      const content = readWorkspaceFile(rel);
      let match: RegExpExecArray | null;
      while ((match = routeRefRe.exec(content)) !== null) {
        const cited = match[1].replace(/\/+$/, "");
        if (cited.includes("...") || cited.includes("|") || cited.includes("*")) continue;
        // Skip prefix-only references like `/api/user/vocabulary/:novelId`? No, check exact or param-normalized match
        const normalizedCited = cited.replace(/:[a-zA-Z0-9_]+/g, ":param");
        let found = declaredRoutes.has(cited);
        if (!found) {
          for (const declared of declaredRoutes) {
            const normalizedDeclared = declared.replace(/:[a-zA-Z0-9_]+/g, ":param");
            if (normalizedDeclared === normalizedCited) {
              found = true;
              break;
            }
          }
        }
        if (!found) {
          missing.push({ doc: rel, route: cited });
        }
      }
    }

    expect(
      missing,
      `Documented routes not found in Express server: ${JSON.stringify(missing, null, 2)}`,
    ).toEqual([]);
  });

  it("verifies every concrete repo file path cited in ARCHITECTURE.md and docs/context/*.md exists on disk", () => {
    const docFiles = [
      "ARCHITECTURE.md",
      ...contextFiles.map((f) => `docs/context/${f}`),
    ];

    const fileRefRe = /`((?:server|src|tests|scripts|docs\/context)\/[a-zA-Z0-9_./-]+\.(?:ts|tsx|md))`/g;
    const missingFiles: Array<{ doc: string; filePath: string }> = [];

    for (const rel of docFiles) {
      const content = readWorkspaceFile(rel);
      let match: RegExpExecArray | null;
      while ((match = fileRefRe.exec(content)) !== null) {
        const citedPath = match[1];
        if (citedPath.includes("*") || citedPath.includes("...")) continue;
        const absPath = path.join(ROOT, citedPath);
        if (!fs.existsSync(absPath)) {
          missingFiles.push({ doc: rel, filePath: citedPath });
        }
      }
    }

    expect(
      missingFiles,
      `Dead file references found in JIT documentation: ${JSON.stringify(missingFiles, null, 2)}`,
    ).toEqual([]);
  });
});

describe("Build & test suite anti-hang invariants", () => {
  it("keeps incremental TypeScript caching enabled in tsconfig.json for fast repeat lint checks", () => {
    const tsconfigRaw = readWorkspaceFile("tsconfig.json");
    const parsed = JSON.parse(tsconfigRaw) as {
      compilerOptions?: { incremental?: boolean; tsBuildInfoFile?: string };
    };
    expect(parsed.compilerOptions?.incremental).toBe(true);
    expect(parsed.compilerOptions?.tsBuildInfoFile).toMatch(/node_modules\/\.cache\//);
  });

  it("keeps bounded hookTimeout and teardownTimeout in vitest.config.ts", () => {
    const vitestConfig = readWorkspaceFile("vitest.config.ts");
    expect(vitestConfig).toMatch(/hookTimeout:\s*\d+/);
    expect(vitestConfig).toMatch(/teardownTimeout:\s*\d+/);
  });

  it("enforces reuse of tests/helpers/httpTestServer.ts instead of raw http.createServer in test files", () => {
    const testsDir = path.join(ROOT, "tests");
    const testFiles = fs
      .readdirSync(testsDir)
      .filter((f) => f.endsWith(".test.ts"))
      .sort();

    const offenders: string[] = [];
    for (const file of testFiles) {
      const content = readWorkspaceFile(`tests/${file}`);
      if (/\bhttp\.createServer\s*\(/.test(content)) {
        offenders.push(`tests/${file}`);
      }
    }

    expect(
      offenders,
      `Use withTestServer from tests/helpers/httpTestServer.ts to prevent keep-alive teardown hangs: ${offenders.join(", ")}`,
    ).toEqual([]);
  });
});

