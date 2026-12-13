import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const OUTPUT_PATH = path.join(ROOT, "CODE_INDEX.md");

const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  "android",
  "ios",
  "public",
  "static-media",
  "data",
]);

interface RouteEntry {
  method: string;
  routePath: string;
  file: string;
  line: number;
  isMiddlewareOnly: boolean;
}

interface ExportEntry {
  name: string;
  line: number;
}

interface FileSummary {
  relPath: string;
  lines: number;
  exports: ExportEntry[];
}

interface ContextCardSummary {
  relPath: string;
  lines: number;
  title: string;
}

function walkTsFiles(dir: string, results: string[] = []): string[] {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, results);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      results.push(full);
    }
  }
  return results;
}

function toRel(absPath: string): string {
  return path.relative(ROOT, absPath).split(path.sep).join("/");
}

function extractExports(content: string): ExportEntry[] {
  const lines = content.split("\n");
  const found: ExportEntry[] = [];
  const seen = new Set<string>();

  const exportRe =
    /^export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/;

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(exportRe);
    if (match) {
      const name = match[1];
      if (!seen.has(name)) {
        seen.add(name);
        found.push({ name, line: i + 1 });
      }
    }
  }
  return found;
}

function expandKnownRouteTemplates(routePath: string): string[] {
  if (routePath === "/api/catalog/${kind}") {
    return ["/api/catalog/core", "/api/catalog/themes", "/api/catalog/auxiliary"];
  }
  return [routePath];
}

function extractRoutes(relPath: string, content: string): RouteEntry[] {
  const lines = content.split("\n");
  const routes: RouteEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const startMatch = line.match(/\b(?:app|router)\.(get|post|put|patch|delete)\(\s*(.*)$/);
    if (!startMatch) continue;

    const method = startMatch[1].toUpperCase();
    // Look ahead up to 5 lines so multi-line route declarations are captured accurately
    const windowText = lines.slice(i, Math.min(lines.length, i + 6)).join("\n");
    const afterParen = windowText.slice(windowText.indexOf("(") + 1).trim();

    let paths: string[] = [];
    let restAfterPath = "";

    if (afterParen.startsWith("[")) {
      const closeBracket = afterParen.indexOf("]");
      if (closeBracket !== -1) {
        const arrayBody = afterParen.slice(1, closeBracket);
        const strRe = /["'`]([^"'`]+)["'`]/g;
        let sm: RegExpExecArray | null;
        while ((sm = strRe.exec(arrayBody)) !== null) {
          paths.push(...expandKnownRouteTemplates(sm[1]));
        }
        restAfterPath = afterParen.slice(closeBracket + 1);
      }
    } else {
      const singlePathMatch = afterParen.match(/^["'`]([^"'`]+)["'`]\s*,([\s\S]*)/);
      if (singlePathMatch) {
        paths = expandKnownRouteTemplates(singlePathMatch[1]);
        restAfterPath = singlePathMatch[2] || "";
      }
    }

    if (paths.length === 0) continue;

    // Middleware-only mounts look like: app.post("/api/foo", requireAdminMiddleware);
    const firstStmt = restAfterPath.split(";")[0] || "";
    const isMiddlewareOnly =
      /^\s*(requireAdminMiddleware|enforceApiQuota)\b/.test(firstStmt) &&
      !firstStmt.includes("=>") &&
      !firstStmt.includes("function") &&
      !firstStmt.includes("async") &&
      !/,\s*[a-zA-Z_$][a-zA-Z0-9_$]*\s*\)/.test(firstStmt);

    for (const routePath of paths) {
      routes.push({
        method,
        routePath,
        file: relPath,
        line: i + 1,
        isMiddlewareOnly,
      });
    }
  }
  return routes;
}

function extractLandmarks(content: string): { label: string; line: number }[] {
  const lines = content.split("\n");
  const landmarks: { label: string; line: number }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    if (/^\/\/\s*={6,}/.test(trimmed) && i + 1 < lines.length) {
      const next = lines[i + 1].trim();
      const titleMatch = next.match(/^\/\/\s*(.+?)\s*$/);
      if (titleMatch && !/^={3,}$/.test(titleMatch[1])) {
        landmarks.push({ label: titleMatch[1].slice(0, 90), line: i + 2 });
        i += 1;
        continue;
      }
    }

    const inlineBanner = trimmed.match(
      /^\/\/\s*(?:={3,}|-{3,})\s*(.+?)\s*(?:={3,}|-{3,})?$/,
    );
    if (inlineBanner && inlineBanner[1].length >= 4 && !/^[-=]+$/.test(inlineBanner[1])) {
      landmarks.push({ label: inlineBanner[1].slice(0, 90), line: i + 1 });
      continue;
    }

    const jsxBanner = trimmed.match(/^\{\/\*\s*([A-Z][A-Za-z0-9 &/()+:'-]{4,70})\s*\*\/\}$/);
    if (jsxBanner) {
      const text = jsxBanner[1].trim();
      if (
        /(Modal|Header|Hero|Title Page|Library|Search|Stacked|Classic|Audio|Queue|Admin|Toolbar|Footer|Settings|Bookmarks|Highlights|Dialogue|Scene|Chapter|Cover|Import|Reader|Navigation|Drawer|Panel|Sidebar)/i.test(
          text,
        )
      ) {
        landmarks.push({ label: text, line: i + 1 });
      }
    }
  }

  const deduped: { label: string; line: number }[] = [];
  for (const lm of landmarks) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.label === lm.label && lm.line - prev.line < 15) continue;
    deduped.push(lm);
  }
  return deduped.slice(0, 35);
}

function collectContextCards(): ContextCardSummary[] {
  const dir = path.join(ROOT, "docs", "context");
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort((a, b) => a.localeCompare(b));

  return entries.map((name) => {
    const abs = path.join(dir, name);
    const content = fs.readFileSync(abs, "utf8");
    const lines = content.split("\n");
    const heading = lines.find((l) => l.startsWith("# "));
    return {
      relPath: `docs/context/${name}`,
      lines: lines.length,
      title: heading ? heading.replace(/^#\s+/, "").trim() : name,
    };
  });
}

function formatExportList(exports: ExportEntry[], max = 8): string {
  if (exports.length === 0) return "_(no named exports)_";
  const shown = exports.slice(0, max).map((e) => `\`${e.name}\`:${e.line}`);
  if (exports.length > max) {
    shown.push(`_+${exports.length - max} more_`);
  }
  return shown.join(", ");
}

function main() {
  const allFiles: string[] = [];
  if (fs.existsSync(path.join(ROOT, "server.ts"))) {
    allFiles.push(path.join(ROOT, "server.ts"));
  }
  walkTsFiles(path.join(ROOT, "server"), allFiles);
  walkTsFiles(path.join(ROOT, "src"), allFiles);

  const summaries: FileSummary[] = [];
  const allRoutes: RouteEntry[] = [];
  let totalLines = 0;

  const fileContents = new Map<string, string>();

  for (const absPath of allFiles) {
    const relPath = toRel(absPath);
    const content = fs.readFileSync(absPath, "utf8");
    const lineCount = content.split("\n").length;
    totalLines += lineCount;

    summaries.push({
      relPath,
      lines: lineCount,
      exports: extractExports(content),
    });

    if (relPath === "server.ts" || relPath.startsWith("server/")) {
      allRoutes.push(...extractRoutes(relPath, content));
    }

    if (lineCount >= 2500) {
      fileContents.set(relPath, content);
    }
  }

  const sortedBySize = [...summaries].sort((a, b) => b.lines - a.lines);
  const handlerRoutes = allRoutes.filter((r) => !r.isMiddlewareOnly);
  const contextCards = collectContextCards();

  const components = summaries
    .filter((s) => s.relPath.startsWith("src/components/"))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const servicesAndDb = summaries
    .filter(
      (s) =>
        s.relPath.startsWith("src/services/") ||
        s.relPath.startsWith("src/db/"),
    )
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const serverModules = summaries
    .filter((s) => s.relPath === "server.ts" || s.relPath.startsWith("server/"))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const libModules = summaries
    .filter((s) => s.relPath.startsWith("src/lib/"))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const landmarkTargets = [
    "src/App.tsx",
    "src/components/NovelLanding.tsx",
    "src/components/AdminPanel.tsx",
    "src/components/StackedReaderView.tsx",
    "server.ts",
    "server/bookImportPipeline.ts",
  ];

  const out: string[] = [];
  out.push("# Code Index");
  out.push("");
  out.push("## 1. Abstract");
  out.push("");
  out.push(
    `Auto-generated structural inventory of Novel Navigator covering **${summaries.length} TypeScript/TSX files** (${totalLines.toLocaleString()} lines), **${handlerRoutes.length} Express route handlers**, **${contextCards.length} Tier-1 JIT Context Cards**, and line-anchored landmarks for the largest hotspot files. Companion Tier-0 router: [\`ARCHITECTURE.md\`](./ARCHITECTURE.md).`,
  );
  out.push("");

  out.push("## 2. Design Patterns, Algorithms & Mechanisms");
  out.push("");
  out.push(
    "- **Deterministic Static AST-Lite Scanning**: Single-pass filesystem walk (`scripts/generate_code_index.ts`) extracts named exports, multi-line/array Express route mounts, and banner/JSX landmarks without launching Vite or connecting to external services.",
  );
  out.push(
    "- **Unified Verification Hook**: Auto-refreshed on every `npm run check` (`npm run lint && npm test && npm run index:code`) so file counts, line numbers, and route maps never drift.",
  );
  out.push(
    "- **JIT Context Budget Visibility**: Surfaces line counts for every `docs/context/*.md` card alongside hotspot file sizes so context bloat and code hotspots stay continuously observable.",
  );
  out.push("");

  out.push("## 3. Index Structure & Data Path");
  out.push("");
  out.push(
    "`scripts/generate_code_index.ts` → walks `server.ts`, `server/`, `src/`, and `docs/context/` → parses exports/routes/landmarks → overwrites `CODE_INDEX.md` deterministically.",
  );
  out.push("");

  out.push("## 4. Pitfalls & Gotchas");
  out.push("");
  out.push(
    "- **Never Hand-Edit `CODE_INDEX.md`**: Manual edits are overwritten on the next `npm run index:code` or `npm run check`. Put narrative guidance in `ARCHITECTURE.md` or `docs/context/*.md`.",
  );
  out.push(
    "- **Dynamic Route Templates**: Express routes mounted inside loops (such as `/api/catalog/${kind}`) must be expanded in `expandKnownRouteTemplates()` so route integrity tests stay accurate.",
  );
  out.push(
    "- **Middleware-Only Mounts**: Guard lines like `app.post(\"/api/save-image\", requireAdminMiddleware);` in `server.ts` are filtered out of the handler table to avoid duplicate entries.",
  );
  out.push("");

  if (contextCards.length > 0) {
    out.push("## Tier-1 JIT Context Cards (`docs/context/`)");
    out.push("");
    out.push("| Card | Lines | Title |");
    out.push("| --- | ---: | --- |");
    for (const card of contextCards) {
      out.push(`| \`${card.relPath}\` | ${card.lines} | ${card.title} |`);
    }
    out.push("");
  }

  out.push("## Largest Files");
  out.push("");
  out.push("| File | Lines |");
  out.push("| --- | ---: |");
  for (const f of sortedBySize.slice(0, 15)) {
    out.push(`| \`${f.relPath}\` | ${f.lines.toLocaleString()} |`);
  }
  out.push("");

  out.push("## Major Landmarks in Large Files");
  out.push("");
  for (const target of landmarkTargets) {
    const content = fileContents.get(target);
    if (!content) continue;
    const landmarks = extractLandmarks(content);
    if (landmarks.length === 0) continue;
    out.push(`### \`${target}\``);
    for (const lm of landmarks) {
      out.push(`- L${lm.line}: ${lm.label}`);
    }
    out.push("");
  }

  out.push("## API Route Handlers");
  out.push("");
  out.push("| Method | Path | Location |");
  out.push("| --- | --- | --- |");
  for (const r of handlerRoutes) {
    out.push(`| \`${r.method}\` | \`${r.routePath}\` | \`${r.file}:${r.line}\` |`);
  }
  out.push("");

  out.push("## React Components (`src/components/`)");
  out.push("");
  out.push("| File | Lines | Key Exports |");
  out.push("| --- | ---: | --- |");
  for (const c of components) {
    out.push(
      `| \`${c.relPath}\` | ${c.lines} | ${formatExportList(c.exports, 5)} |`,
    );
  }
  out.push("");

  out.push("## Server Modules (`server.ts`, `server/`)");
  out.push("");
  out.push("| File | Lines | Key Exports |");
  out.push("| --- | ---: | --- |");
  for (const s of serverModules) {
    out.push(
      `| \`${s.relPath}\` | ${s.lines} | ${formatExportList(s.exports, 6)} |`,
    );
  }
  out.push("");

  out.push("## Services & Database (`src/services/`, `src/db/`)");
  out.push("");
  out.push("| File | Lines | Key Exports |");
  out.push("| --- | ---: | --- |");
  for (const s of servicesAndDb) {
    out.push(
      `| \`${s.relPath}\` | ${s.lines} | ${formatExportList(s.exports, 6)} |`,
    );
  }
  out.push("");

  out.push("## Client Helpers (`src/lib/`)");
  out.push("");
  out.push("| File | Lines | Key Exports |");
  out.push("| --- | ---: | --- |");
  for (const l of libModules) {
    out.push(
      `| \`${l.relPath}\` | ${l.lines} | ${formatExportList(l.exports, 5)} |`,
    );
  }
  out.push("");

  fs.writeFileSync(OUTPUT_PATH, out.join("\n"), "utf8");
  console.log(
    `Generated CODE_INDEX.md (${summaries.length} files, ${handlerRoutes.length} routes, ${contextCards.length} context cards, ${out.length} lines).`,
  );
}

main();
