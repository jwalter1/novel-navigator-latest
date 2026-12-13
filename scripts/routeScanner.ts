import fs from "fs";
import path from "path";

export interface ScannedExpressRoute {
  method: string;
  routePath: string;
  file: string;
  line: number;
  isMiddlewareOnly: boolean;
  hasInlineAdminGuard: boolean;
}

const GUARD_IDENTIFIERS = [
  "requireAdminMiddleware",
  "requireVerifiedAuthMiddleware",
  "attachAuthUserMiddleware",
  "guardS3AccessMiddleware",
  "enforceApiQuota",
];

export function expandKnownRouteTemplates(routePath: string): string[] {
  if (routePath === "/api/catalog/${kind}") {
    return ["/api/catalog/core", "/api/catalog/themes", "/api/catalog/auxiliary"];
  }
  return [routePath];
}

/**
 * Determines whether the argument tail after the route path in `app.<method>(path, ...)`
 * consists exclusively of a single guard middleware (including multi-line calls with
 * callback arguments such as `enforceApiQuota("ai", (req) => ...)`).
 */
function isSingleGuardMiddlewareTail(restAfterPath: string): boolean {
  const trimmed = restAfterPath.trimStart();
  const guardMatch = trimmed.match(
    new RegExp(`^(${GUARD_IDENTIFIERS.join("|")})\\b`),
  );
  if (!guardMatch) return false;

  let cursor = guardMatch[0].length;
  // Skip whitespace after guard identifier
  while (cursor < trimmed.length && /\s/.test(trimmed[cursor])) cursor++;

  // If the guard is invoked like enforceApiQuota(...), walk to its matching ')'
  if (trimmed[cursor] === "(") {
    let depth = 0;
    let inQuote: string | null = null;
    while (cursor < trimmed.length) {
      const ch = trimmed[cursor];
      if (inQuote) {
        if (ch === "\\" && cursor + 1 < trimmed.length) {
          cursor += 2;
          continue;
        }
        if (ch === inQuote) inQuote = null;
      } else {
        if (ch === '"' || ch === "'" || ch === "`") {
          inQuote = ch;
        } else if (ch === "(") {
          depth++;
        } else if (ch === ")") {
          depth--;
          if (depth === 0) {
            cursor++;
            break;
          }
        }
      }
      cursor++;
    }
    if (depth !== 0) return false;
  }

  // Skip trailing whitespace and optional trailing comma before closing ')'
  while (cursor < trimmed.length && /\s/.test(trimmed[cursor])) cursor++;
  if (trimmed[cursor] === ",") {
    cursor++;
    while (cursor < trimmed.length && /\s/.test(trimmed[cursor])) cursor++;
  }

  return trimmed[cursor] === ")";
}

export function extractExpressRoutesFromSource(
  relPath: string,
  content: string,
): ScannedExpressRoute[] {
  const lines = content.split("\n");
  const routes: ScannedExpressRoute[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const startMatch = line.match(/\b(?:app|router)\.(get|post|put|patch|delete)\(\s*(.*)$/);
    if (!startMatch) continue;

    const method = startMatch[1].toUpperCase();
    // Look ahead up to 7 lines so multi-line route & middleware declarations are captured accurately
    const windowText = lines.slice(i, Math.min(lines.length, i + 8)).join("\n");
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
        const afterBracket = afterParen.slice(closeBracket + 1);
        const commaIdx = afterBracket.indexOf(",");
        restAfterPath = commaIdx !== -1 ? afterBracket.slice(commaIdx + 1) : afterBracket;
      }
    } else {
      const singlePathMatch = afterParen.match(/^["'`]([^"'`]+)["'`]\s*,([\s\S]*)/);
      if (singlePathMatch) {
        paths = expandKnownRouteTemplates(singlePathMatch[1]);
        restAfterPath = singlePathMatch[2] || "";
      }
    }

    if (paths.length === 0) continue;

    const isMiddlewareOnly = isSingleGuardMiddlewareTail(restAfterPath);
    const hasInlineAdminGuard = /^\s*requireAdminMiddleware\b/.test(restAfterPath);

    for (const routePath of paths) {
      routes.push({
        method,
        routePath,
        file: relPath,
        line: i + 1,
        isMiddlewareOnly,
        hasInlineAdminGuard,
      });
    }
  }

  return routes;
}

export function collectAllServerExpressRoutes(rootDir: string): ScannedExpressRoute[] {
  const serverDir = path.join(rootDir, "server");
  const files: string[] = [];
  if (fs.existsSync(path.join(rootDir, "server.ts"))) {
    files.push(path.join(rootDir, "server.ts"));
  }
  if (fs.existsSync(serverDir)) {
    for (const f of fs.readdirSync(serverDir).sort()) {
      if (f.endsWith(".ts")) {
        files.push(path.join(serverDir, f));
      }
    }
  }

  const all: ScannedExpressRoute[] = [];
  for (const abs of files) {
    const rel = path.relative(rootDir, abs).split(path.sep).join("/");
    const content = fs.readFileSync(abs, "utf8");
    all.push(...extractExpressRoutesFromSource(rel, content));
  }
  return all;
}
