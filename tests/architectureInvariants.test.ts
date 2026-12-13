import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const JIT_MAX_LINES = 180;

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function collectDeclaredExpressRoutes(): Set<string> {
  const routes = new Set<string>();
  const serverDir = path.join(ROOT, "server");
  const files = [
    path.join(ROOT, "server.ts"),
    ...fs
      .readdirSync(serverDir)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => path.join(serverDir, f)),
  ];

  const expand = (p: string): string[] => {
    if (p === "/api/catalog/${kind}") {
      return ["/api/catalog/core", "/api/catalog/themes", "/api/catalog/auxiliary"];
    }
    return [p];
  };

  for (const abs of files) {
    const lines = fs.readFileSync(abs, "utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!/\b(?:app|router)\.(get|post|put|patch|delete)\(/.test(lines[i])) continue;
      const windowText = lines.slice(i, Math.min(lines.length, i + 6)).join("\n");
      const afterParen = windowText.slice(windowText.indexOf("(") + 1).trim();

      if (afterParen.startsWith("[")) {
        const closeIdx = afterParen.indexOf("]");
        if (closeIdx !== -1) {
          const arrayBody = afterParen.slice(1, closeIdx);
          const re = /["'`]([^"'`]+)["'`]/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(arrayBody)) !== null) {
            for (const expanded of expand(m[1])) routes.add(expanded);
          }
        }
      } else {
        const m = afterParen.match(/^["'`]([^"'`]+)["'`]/);
        if (m) {
          for (const expanded of expand(m[1])) routes.add(expanded);
        }
      }
    }
  }

  return routes;
}

describe("Server security middleware ordering invariant", () => {
  it("mounts auth, cost context, admin, S3 guard, and quota middleware strictly BEFORE all domain route registrars", () => {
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
      "registerElevenLabsTtsRoutes(",
      "registerSearchAndCostRoutes(",
      "registerImportStepRoutes(",
      "registerReaderAiRoutes(",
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
