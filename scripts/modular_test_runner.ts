import crypto from "crypto";
import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

export interface ModularTestCacheEntry {
  fingerprint: string;
  passed: boolean;
  lastRunAt: string;
  durationMs?: number;
  dependencyCount: number;
}

export interface ModularTestCacheFile {
  version: 1;
  updatedAt: string;
  baseConfigHash: string;
  modules: Record<string, ModularTestCacheEntry>;
}

export type DirtyReason =
  | "forced"
  | "new"
  | "previous_failure"
  | "config_changed"
  | "dependencies_changed"
  | "selected";

export interface TestModulePlanItem {
  testFile: string;
  fingerprint: string;
  dependencies: string[];
  status: "cached" | "dirty";
  reason?: DirtyReason;
}

export interface ModularTestPlan {
  baseConfigHash: string;
  items: TestModulePlanItem[];
  cachedFiles: string[];
  dirtyFiles: string[];
}

const DEFAULT_CACHE_REL_PATH = path.join(
  "node_modules",
  ".cache",
  "vitest",
  "modular-test-cache.json",
);

const RESOLVABLE_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".js",
  ".jsx",
  ".mjs",
  ".json",
];

const IMPORT_SPECIFIER_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|require\s*\(\s*["']([^"']+)["']\s*\)/g;

const LITERAL_REPO_FILE_RE =
  /["'`]((?:src|server|scripts|docs|tests|components|lib)\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+|(?:server\.ts|index\.html|package\.json|tsconfig\.json|vite\.config\.ts|vitest\.config\.ts|CODE_INDEX\.md|ARCHITECTURE\.md))["'`]/g;

const READDIR_LITERAL_RE =
  /readdirSync\s*\([\s\S]{0,120}?["'`]([A-Za-z0-9_./-]+)["'`]/g;

function toPosixRel(rootDir: string, absPath: string): string {
  return path.relative(rootDir, absPath).split(path.sep).join("/");
}

function sha256Text(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function hashFileSync(absPath: string, fileHashCache: Map<string, string>): string {
  const existing = fileHashCache.get(absPath);
  if (existing) return existing;
  try {
    const buf = fs.readFileSync(absPath);
    const digest = crypto.createHash("sha256").update(buf).digest("hex");
    fileHashCache.set(absPath, digest);
    return digest;
  } catch {
    return "missing";
  }
}

export function discoverTestFiles(rootDir: string): string[] {
  const testsRoot = path.join(rootDir, "tests");
  if (!fs.existsSync(testsRoot)) return [];
  const results: string[] = [];

  const walk = (dir: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.test\.(?:ts|tsx|mts|js|mjs)$/.test(entry.name)) {
        results.push(toPosixRel(rootDir, full));
      }
    }
  };

  walk(testsRoot);
  return results.sort();
}

function resolveImportPath(
  rootDir: string,
  fromAbsFile: string,
  specifier: string,
): string | null {
  let candidateBase: string;
  if (specifier.startsWith("@/")) {
    candidateBase = path.join(rootDir, specifier.slice(2));
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    candidateBase = path.resolve(path.dirname(fromAbsFile), specifier);
  } else {
    return null;
  }

  for (const ext of RESOLVABLE_EXTENSIONS) {
    const direct = candidateBase + ext;
    if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
      return path.resolve(direct);
    }
  }
  for (const idxExt of [".ts", ".tsx", ".js", ".mjs"]) {
    const idxFile = path.join(candidateBase, `index${idxExt}`);
    if (fs.existsSync(idxFile) && fs.statSync(idxFile).isFile()) {
      return path.resolve(idxFile);
    }
  }
  return null;
}

function listFilesInSubdir(rootDir: string, relDir: string): string[] {
  const targetDir = path.resolve(rootDir, relDir);
  if (!targetDir.startsWith(path.resolve(rootDir))) return [];
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) return [];
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out.push(path.resolve(full));
      }
    }
  };
  walk(targetDir);
  return out;
}

/**
 * Collects the transitive set of workspace files that affect a test module:
 *  - static & dynamic relative / `@/` imports and re-exports
 *  - explicit repo file paths read via `fs.readFileSync(...)` in contract/invariant tests
 *  - directory scans via `fs.readdirSync(...)` in architecture invariant tests
 */
export function collectTransitiveDependencies(
  rootDir: string,
  testRelPath: string,
  fileContentCache: Map<string, string> = new Map(),
): string[] {
  const absRoot = path.resolve(rootDir);
  const startAbs = path.resolve(absRoot, testRelPath);
  const visited = new Set<string>();
  const queue: string[] = [startAbs];

  while (queue.length > 0) {
    const currentAbs = queue.pop()!;
    if (visited.has(currentAbs)) continue;
    if (!currentAbs.startsWith(absRoot)) continue;
    if (!fs.existsSync(currentAbs) || !fs.statSync(currentAbs).isFile()) continue;
    visited.add(currentAbs);

    let source = fileContentCache.get(currentAbs);
    if (source === undefined) {
      try {
        source = fs.readFileSync(currentAbs, "utf8");
      } catch {
        source = "";
      }
      fileContentCache.set(currentAbs, source);
    }

    // 1. Parse static/dynamic imports and exports
    IMPORT_SPECIFIER_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = IMPORT_SPECIFIER_RE.exec(source)) !== null) {
      const specifier = match[1] || match[2] || match[3];
      if (!specifier) continue;
      const resolved = resolveImportPath(absRoot, currentAbs, specifier);
      if (resolved && !visited.has(resolved)) {
        queue.push(resolved);
      }
    }

    // 2. For test files, also track explicit file literals & directory scans
    if (toPosixRel(absRoot, currentAbs).startsWith("tests/")) {
      LITERAL_REPO_FILE_RE.lastIndex = 0;
      let fileMatch: RegExpExecArray | null;
      while ((fileMatch = LITERAL_REPO_FILE_RE.exec(source)) !== null) {
        const candidateRel = fileMatch[1];
        const candidateAbs = path.resolve(absRoot, candidateRel);
        if (
          candidateAbs.startsWith(absRoot) &&
          fs.existsSync(candidateAbs) &&
          fs.statSync(candidateAbs).isFile() &&
          !visited.has(candidateAbs)
        ) {
          queue.push(candidateAbs);
        }
      }

      if (source.includes("readdirSync")) {
        READDIR_LITERAL_RE.lastIndex = 0;
        let dirMatch: RegExpExecArray | null;
        while ((dirMatch = READDIR_LITERAL_RE.exec(source)) !== null) {
          const dirRel = dirMatch[1];
          for (const scannedFile of listFilesInSubdir(absRoot, dirRel)) {
            if (!visited.has(scannedFile)) {
              visited.add(scannedFile);
            }
          }
        }
        // Architecture invariants also scan docs/context and tests/ via variable references
        if (source.includes("docs") && source.includes("context")) {
          for (const scannedFile of listFilesInSubdir(absRoot, "docs/context")) {
            visited.add(scannedFile);
          }
        }
        if (source.includes("testsDir")) {
          for (const scannedFile of listFilesInSubdir(absRoot, "tests")) {
            visited.add(scannedFile);
          }
        }
      }
    }
  }

  return Array.from(visited)
    .map((abs) => toPosixRel(absRoot, abs))
    .sort();
}

export function computeBaseTestConfigHash(
  rootDir: string,
  fileHashCache: Map<string, string> = new Map(),
): string {
  const parts: string[] = [];
  const vitestCfg = path.join(rootDir, "vitest.config.ts");
  if (fs.existsSync(vitestCfg)) {
    parts.push(`vitest.config.ts:${hashFileSync(vitestCfg, fileHashCache)}`);
  }
  const tsconfigPath = path.join(rootDir, "tsconfig.json");
  if (fs.existsSync(tsconfigPath)) {
    parts.push(`tsconfig.json:${hashFileSync(tsconfigPath, fileHashCache)}`);
  }
  const pkgPath = path.join(rootDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      parts.push(
        `pkg:${sha256Text(
          JSON.stringify({
            dependencies: pkg.dependencies || {},
            devDependencies: pkg.devDependencies || {},
          }),
        )}`,
      );
    } catch {
      parts.push(`pkg:${hashFileSync(pkgPath, fileHashCache)}`);
    }
  }
  return sha256Text(parts.join("|")).slice(0, 24);
}

export function computeTestModuleFingerprint(input: {
  rootDir: string;
  baseConfigHash: string;
  dependencies: string[];
  fileHashCache?: Map<string, string>;
}): string {
  const fileHashCache = input.fileHashCache || new Map<string, string>();
  const lines = [`base:${input.baseConfigHash}`];
  for (const relPath of [...input.dependencies].sort()) {
    const absPath = path.resolve(input.rootDir, relPath);
    lines.push(`${relPath}:${hashFileSync(absPath, fileHashCache)}`);
  }
  return sha256Text(lines.join("\n")).slice(0, 32);
}

export function loadModularTestCache(cachePath: string): ModularTestCacheFile | null {
  try {
    if (!fs.existsSync(cachePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (raw && raw.version === 1 && raw.modules && typeof raw.modules === "object") {
      return raw as ModularTestCacheFile;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveModularTestCache(
  cachePath: string,
  cache: ModularTestCacheFile,
): void {
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2) + "\n", "utf8");
}

export function buildModularTestPlan(input: {
  rootDir: string;
  previousCache?: ModularTestCacheFile | null;
  forceAll?: boolean;
  moduleFilters?: string[];
  testFiles?: string[];
}): ModularTestPlan {
  const fileHashCache = new Map<string, string>();
  const fileContentCache = new Map<string, string>();
  const baseConfigHash = computeBaseTestConfigHash(input.rootDir, fileHashCache);
  const allTestFiles = input.testFiles || discoverTestFiles(input.rootDir);
  const filters = (input.moduleFilters || [])
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);

  const selectedTestFiles =
    filters.length > 0
      ? allTestFiles.filter((tf) =>
          filters.some((flt) => tf.toLowerCase().includes(flt)),
        )
      : allTestFiles;

  const prev = input.previousCache || null;
  const configChanged = Boolean(prev && prev.baseConfigHash !== baseConfigHash);
  const items: TestModulePlanItem[] = [];
  const cachedFiles: string[] = [];
  const dirtyFiles: string[] = [];

  for (const testFile of selectedTestFiles) {
    const dependencies = collectTransitiveDependencies(
      input.rootDir,
      testFile,
      fileContentCache,
    );
    const fingerprint = computeTestModuleFingerprint({
      rootDir: input.rootDir,
      baseConfigHash,
      dependencies,
      fileHashCache,
    });

    const cachedEntry = prev?.modules?.[testFile];
    let reason: DirtyReason | undefined;

    if (input.forceAll) {
      reason = "forced";
    } else if (filters.length > 0 && !cachedEntry) {
      reason = "selected";
    } else if (!cachedEntry) {
      reason = "new";
    } else if (!cachedEntry.passed) {
      reason = "previous_failure";
    } else if (configChanged) {
      reason = "config_changed";
    } else if (cachedEntry.fingerprint !== fingerprint) {
      reason = "dependencies_changed";
    }

    if (reason) {
      dirtyFiles.push(testFile);
      items.push({ testFile, fingerprint, dependencies, status: "dirty", reason });
    } else {
      cachedFiles.push(testFile);
      items.push({ testFile, fingerprint, dependencies, status: "cached" });
    }
  }

  return {
    baseConfigHash,
    items,
    cachedFiles,
    dirtyFiles,
  };
}

export function mergeModularTestResultsIntoCache(input: {
  previousCache?: ModularTestCacheFile | null;
  plan: ModularTestPlan;
  modulePassMap: Record<string, { passed: boolean; durationMs?: number }>;
}): ModularTestCacheFile {
  const nowIso = new Date().toISOString();
  const nextModules: Record<string, ModularTestCacheEntry> = {
    ...(input.previousCache?.modules || {}),
  };

  for (const item of input.plan.items) {
    const outcome = input.modulePassMap[item.testFile];
    if (!outcome) continue;
    nextModules[item.testFile] = {
      fingerprint: item.fingerprint,
      passed: outcome.passed,
      lastRunAt: nowIso,
      durationMs: outcome.durationMs,
      dependencyCount: item.dependencies.length,
    };
  }

  return {
    version: 1,
    updatedAt: nowIso,
    baseConfigHash: input.plan.baseConfigHash,
    modules: nextModules,
  };
}

function parseCliArgs(argv: string[]): {
  forceAll: boolean;
  listOnly: boolean;
  moduleFilters: string[];
} {
  let forceAll = false;
  let listOnly = false;
  const moduleFilters: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force" || arg === "--all") {
      forceAll = true;
    } else if (arg === "--list" || arg === "--dry-run") {
      listOnly = true;
    } else if (arg === "--module" && argv[i + 1]) {
      moduleFilters.push(argv[++i]);
    } else if (!arg.startsWith("-")) {
      moduleFilters.push(arg);
    }
  }

  return { forceAll, listOnly, moduleFilters };
}

function runCli(): void {
  const rootDir = process.cwd();
  const cachePath = path.join(rootDir, DEFAULT_CACHE_REL_PATH);
  const { forceAll, listOnly, moduleFilters } = parseCliArgs(process.argv.slice(2));
  const previousCache = loadModularTestCache(cachePath);
  const plan = buildModularTestPlan({
    rootDir,
    previousCache,
    forceAll,
    moduleFilters,
  });

  if (listOnly) {
    console.log(
      `[modular-test] ${plan.dirtyFiles.length} dirty, ${plan.cachedFiles.length} cached (total ${plan.items.length} module(s))`,
    );
    for (const item of plan.items) {
      const label = item.status === "cached" ? "CACHED" : `DIRTY (${item.reason})`;
      console.log(
        `  [${label}] ${item.testFile} (${item.dependencies.length} dep(s))`,
      );
    }
    return;
  }

  if (plan.dirtyFiles.length === 0) {
    console.log(
      `[modular-test] All ${plan.cachedFiles.length} test module(s) are up-to-date and cached — 0 modules needed revalidation.`,
    );
    return;
  }

  console.log(
    `[modular-test] Running ${plan.dirtyFiles.length} dirty module(s); skipping ${plan.cachedFiles.length} unchanged cached module(s):`,
  );
  for (const item of plan.items.filter((i) => i.status === "dirty")) {
    console.log(`  - ${item.testFile} (${item.reason})`);
  }

  const tmpReportPath = path.join(
    rootDir,
    "node_modules",
    ".cache",
    "vitest",
    `modular-run-${Date.now()}.json`,
  );
  fs.mkdirSync(path.dirname(tmpReportPath), { recursive: true });

  const vitestBin = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "vitest.cmd" : "vitest",
  );
  const result = spawnSync(
    vitestBin,
    [
      "run",
      "--reporter=default",
      "--reporter=json",
      `--outputFile=${tmpReportPath}`,
      ...plan.dirtyFiles,
    ],
    {
      cwd: rootDir,
      stdio: "inherit",
      env: process.env,
    },
  );

  const modulePassMap: Record<string, { passed: boolean; durationMs?: number }> = {};
  if (fs.existsSync(tmpReportPath)) {
    try {
      const jsonReport = JSON.parse(fs.readFileSync(tmpReportPath, "utf8"));
      for (const tr of jsonReport.testResults || []) {
        if (!tr?.name) continue;
        const rel = toPosixRel(rootDir, tr.name);
        const passed = tr.status === "passed";
        const durationMs =
          typeof tr.endTime === "number" && typeof tr.startTime === "number"
            ? Math.max(0, Math.round(tr.endTime - tr.startTime))
            : undefined;
        modulePassMap[rel] = { passed, durationMs };
      }
    } catch {
      // Fall back to process exit code below
    } finally {
      try {
        fs.unlinkSync(tmpReportPath);
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  // Ensure every dirty file has an outcome recorded even if JSON reporter failed
  const overallPassed = result.status === 0;
  for (const tf of plan.dirtyFiles) {
    if (!modulePassMap[tf]) {
      modulePassMap[tf] = { passed: overallPassed };
    }
  }

  const updatedCache = mergeModularTestResultsIntoCache({
    previousCache,
    plan,
    modulePassMap,
  });
  saveModularTestCache(cachePath, updatedCache);

  const passedCount = Object.values(modulePassMap).filter((v) => v.passed).length;
  const failedCount = Object.values(modulePassMap).length - passedCount;
  console.log(
    `[modular-test] Finished: ${passedCount} passed, ${failedCount} failed, ${plan.cachedFiles.length} reused from cache.`,
  );

  process.exit(result.status ?? 1);
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli();
}
