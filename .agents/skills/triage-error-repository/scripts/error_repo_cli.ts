#!/usr/bin/env npx tsx
/**
 * Central Error Repository CLI helper for the `triage-error-repository` skill.
 *
 * Supports two transport modes automatically:
 *   1. Admin REST API mode: when `--url` + `--token` (or `ERROR_REPO_URL` + `ERROR_REPO_TOKEN`) are provided.
 *   2. Direct S3/SQL/Local hydration mode: directly imports `server/centralErrorRepository.ts`
 *      and hydrates from `_system/central-error-repository.json` (S3), PostgreSQL (`central_error_events`),
 *      and `.runtime-data/central-error-repository.jsonl`.
 *
 * Commands:
 *   list   [--range 1h|24h|7d|30d|all] [--status open|investigating|resolved|ignored|all]
 *          [--severity fatal|error|warn|all] [--source server|client|api-provider|storyboard-harness|import-pipeline|process|all]
 *          [--category <cat>] [--novel <novelId>] [--http-status <code>] [--fingerprint <fp>]
 *          [--search <q>] [--limit 50] [--offset 0] [--json]
 *   detail --id <err_...> [--markdown] [--json]
 *   status --id <err_...> --status open|investigating|resolved|ignored [--note "..."] [--fingerprint] [--by <email>]
 *   export [--format md|json] [--out <path>] [--range ...] [--status ...] [--severity ...] [--source ...] [--fingerprint ...]
 *   prune  --scope resolved|ignored|all [--confirm-all]
 */

import fs from "fs";
import path from "path";
import { S3Client } from "@aws-sdk/client-s3";
import {
  configureCentralErrorS3Persistence,
  flushCentralErrorsToS3,
  formatErrorAsBugfixMarkdown,
  getCentralErrorById,
  pruneCentralErrors,
  queryCentralErrorDashboard,
  updateCentralErrorStatus,
  type CentralErrorQueryFilters,
  type CentralErrorSeverity,
  type CentralErrorSource,
  type CentralErrorStatus,
} from "../../../../server/centralErrorRepository.ts";

interface ParsedArgs {
  command: string;
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const command = argv[0] || "help";
  const flags: Record<string, string | boolean> = {};
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const eqIdx = arg.indexOf("=");
    if (eqIdx !== -1) {
      flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function strFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const val = flags[key];
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

function boolFlag(flags: Record<string, string | boolean>, key: string): boolean {
  const val = flags[key];
  return val === true || val === "true" || val === "1";
}

function getApiTransport(flags: Record<string, string | boolean>): {
  baseUrl: string;
  token: string;
} | null {
  const token =
    strFlag(flags, "token") ||
    process.env.ERROR_REPO_TOKEN ||
    process.env.ADMIN_SERVICE_TOKEN ||
    "";
  const rawBaseUrl =
    strFlag(flags, "url") ||
    process.env.ERROR_REPO_URL ||
    (token ? "https://www.novelnavigator.app" : "");
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  if (baseUrl && token) {
    return { baseUrl, token };
  }
  return null;
}

function initDirectS3Persistence(): void {
  const bucket = process.env.AWS_S3_BUCKET_NAME;
  const region = process.env.AWS_REGION || "us-west-1";
  let client: S3Client | null = null;
  if (bucket && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
    client = new S3Client({ region });
  }
  configureCentralErrorS3Persistence({
    getS3Client: () => client,
    getS3Bucket: () => bucket,
  });
}

function buildFilterParams(flags: Record<string, string | boolean>): CentralErrorQueryFilters {
  const range = (strFlag(flags, "range") as CentralErrorQueryFilters["range"]) || "7d";
  const status = (strFlag(flags, "status") as CentralErrorStatus | "all") || "all";
  const severity = (strFlag(flags, "severity") as CentralErrorSeverity | "all") || "all";
  const source = (strFlag(flags, "source") as CentralErrorSource | "all") || "all";
  const limitRaw = strFlag(flags, "limit");
  const offsetRaw = strFlag(flags, "offset");
  return {
    range,
    status,
    severity,
    source,
    category: strFlag(flags, "category"),
    novelId: strFlag(flags, "novel") || strFlag(flags, "novelId"),
    httpStatus: strFlag(flags, "http-status") || strFlag(flags, "httpStatus"),
    fingerprint: strFlag(flags, "fingerprint"),
    search: strFlag(flags, "search"),
    limit: limitRaw ? Number.parseInt(limitRaw, 10) : 50,
    offset: offsetRaw ? Number.parseInt(offsetRaw, 10) : 0,
  };
}

function toQueryString(filters: CentralErrorQueryFilters): string {
  const params = new URLSearchParams();
  if (filters.range) params.set("range", filters.range);
  if (filters.status) params.set("status", filters.status);
  if (filters.severity) params.set("severity", filters.severity);
  if (filters.source) params.set("source", filters.source);
  if (filters.category) params.set("category", filters.category);
  if (filters.novelId) params.set("novelId", filters.novelId);
  if (filters.httpStatus) params.set("httpStatus", filters.httpStatus);
  if (filters.fingerprint) params.set("fingerprint", filters.fingerprint);
  if (filters.search) params.set("search", filters.search);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));
  return params.toString();
}

async function apiRequest<T>(
  transport: { baseUrl: string; token: string },
  endpoint: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${transport.baseUrl}${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${transport.token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${endpoint}: ${text.slice(0, 400)}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    return JSON.parse(text) as T;
  }
  return text as unknown as T;
}

function severityRank(severity: string, httpStatus?: number): number {
  if (severity === "fatal") return 0;
  if (httpStatus && httpStatus >= 500) return 1;
  if (severity === "error") return 2;
  return 3;
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const transport = getApiTransport(flags);
  if (!transport) {
    initDirectS3Persistence();
  }

  if (command === "help" || command === "--help" || command === "-h") {
    console.log(`Central Error Repository CLI
Commands:
  list   [--range 7d] [--status open|investigating|resolved|ignored|all] [--severity fatal|error|warn|all]
         [--source server|client|api-provider|storyboard-harness|import-pipeline|process|all]
         [--category <cat>] [--novel <id>] [--http-status <code>] [--fingerprint <fp>] [--search <q>] [--limit 50] [--json]
  detail --id <err_...> [--markdown] [--json]
  status --id <err_...> --status open|investigating|resolved|ignored [--note "..."] [--fingerprint] [--by <email>]
  export [--format md|json] [--out <file>] [same filters as list]
  prune  --scope resolved|ignored|all [--confirm-all]
Transport:
  Pass --url <base> --token <firebase_id_token> (or ERROR_REPO_URL + ERROR_REPO_TOKEN) for live Admin API,
  otherwise hydrates directly from S3 (_system/central-error-repository.json), PostgreSQL, and local JSONL.`);
    return;
  }

  if (command === "list") {
    const filters = buildFilterParams(flags);
    const dashboard = transport
      ? await apiRequest<Awaited<ReturnType<typeof queryCentralErrorDashboard>>>(
          transport,
          `/api/admin/error-logs?${toQueryString(filters)}`,
        )
      : await queryCentralErrorDashboard(filters);

    // Sort groups by triage priority: fatal/5xx -> openCount desc -> lastSeen desc
    const prioritized = [...dashboard.groups].sort((a, b) => {
      const rankDiff =
        severityRank(a.severity, a.httpStatus) - severityRank(b.severity, b.httpStatus);
      if (rankDiff !== 0) return rankDiff;
      if (b.openCount !== a.openCount) return b.openCount - a.openCount;
      return b.lastSeen.localeCompare(a.lastSeen);
    });

    if (boolFlag(flags, "json")) {
      console.log(JSON.stringify({ ...dashboard, groups: prioritized }, null, 2));
      return;
    }

    const k = dashboard.kpis;
    console.log(
      `=== Central Error Repository (${transport ? "Admin API" : "Direct S3/SQL"} · range=${dashboard.range}) ===`,
    );
    console.log(
      `KPIs: total=${k.totalEvents} | open=${k.openEvents} | fatal/5xx=${k.fatalAnd5xxEvents} | openFingerprints=${k.openFingerprints}/${k.uniqueFingerprints} | resolved=${k.resolvedEvents} | last24h=${k.last24hEvents}`,
    );
    if (prioritized.length === 0) {
      console.log("No matching error groups.");
      return;
    }
    console.log("");
    for (const g of prioritized) {
      const httpTag = g.httpStatus ? ` HTTP ${g.httpStatus}` : "";
      const routeTag = g.routes.length > 0 ? ` routes=[${g.routes.slice(0, 2).join(", ")}]` : "";
      const novelTag = g.novelIds.length > 0 ? ` novels=[${g.novelIds.slice(0, 2).join(", ")}]` : "";
      console.log(
        `[${g.severity.toUpperCase()}/${g.status}] ${g.fingerprint} (open=${g.openCount}/${g.count}) latest=${g.latestId}`,
      );
      console.log(
        `  ${g.source} · ${g.module} · ${g.category}${httpTag}${routeTag}${novelTag}`,
      );
      console.log(`  lastSeen=${g.lastSeen} | ${g.message.slice(0, 160)}`);
    }
    return;
  }

  if (command === "detail") {
    const id = strFlag(flags, "id");
    if (!id) throw new Error("Missing required --id <err_...>");
    const detail = transport
      ? await apiRequest<NonNullable<Awaited<ReturnType<typeof getCentralErrorById>>>>(
          transport,
          `/api/admin/error-logs/${encodeURIComponent(id)}`,
        )
      : await getCentralErrorById(id);

    if (!detail) {
      throw new Error(`Error record not found: ${id}`);
    }
    if (boolFlag(flags, "json")) {
      console.log(JSON.stringify(detail, null, 2));
      return;
    }
    if (boolFlag(flags, "markdown")) {
      console.log(detail.bugfixMarkdown);
      return;
    }
    console.log(detail.bugfixMarkdown);
    if (detail.relatedRequestRecords.length > 0) {
      console.log(
        `\n[Correlated same-requestId records: ${detail.relatedRequestRecords.map((r) => r.id).join(", ")}]`,
      );
    }
    return;
  }

  if (command === "status") {
    const id = strFlag(flags, "id");
    const status = strFlag(flags, "status") as CentralErrorStatus | undefined;
    if (!id) throw new Error("Missing required --id <err_...>");
    if (!status || !["open", "investigating", "resolved", "ignored"].includes(status)) {
      throw new Error("Missing/invalid --status (open|investigating|resolved|ignored)");
    }
    const resolutionNote = strFlag(flags, "note");
    const applyToFingerprint = boolFlag(flags, "fingerprint");
    const resolvedBy = strFlag(flags, "by") || "antigravity-triage";

    const result = transport
      ? await apiRequest<{ ok: boolean; updatedCount: number; record: { id: string; fingerprint: string; status: string } }>(
          transport,
          `/api/admin/error-logs/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            body: JSON.stringify({ status, resolutionNote, applyToFingerprint }),
          },
        )
      : await (async () => {
          const updated = await updateCentralErrorStatus({
            id,
            status,
            resolutionNote,
            resolvedBy,
            applyToFingerprint,
          });
          if (!updated) throw new Error(`Error record not found: ${id}`);
          await flushCentralErrorsToS3();
          return { ok: true, ...updated };
        })();

    console.log(
      JSON.stringify(
        {
          ok: true,
          id: result.record.id,
          fingerprint: result.record.fingerprint,
          status: result.record.status,
          updatedCount: result.updatedCount,
          applyToFingerprint,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "export") {
    const filters = { ...buildFilterParams(flags), limit: 250, offset: 0 };
    const format = strFlag(flags, "format") === "json" ? "json" : "md";
    const outPath = strFlag(flags, "out");

    let outputText: string;
    if (transport) {
      const qs = toQueryString(filters);
      const raw = await apiRequest<unknown>(
        transport,
        `/api/admin/error-logs/export?format=${format}&${qs}`,
      );
      outputText = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
    } else {
      const dashboard = await queryCentralErrorDashboard(filters);
      if (format === "md") {
        outputText = [
          `# Central Error Repository Export (${dashboard.generatedAt})`,
          `- Matching events: ${dashboard.kpis.totalEvents} (${dashboard.kpis.uniqueFingerprints} unique issues, ${dashboard.kpis.openEvents} open)`,
          "",
          ...dashboard.events.map((ev) => formatErrorAsBugfixMarkdown(ev)),
        ].join("\n\n---\n\n");
      } else {
        outputText = JSON.stringify(dashboard, null, 2);
      }
    }

    if (outPath) {
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(outPath, outputText, "utf8");
      console.log(`Exported ${format.toUpperCase()} bundle to ${outPath} (${outputText.length} bytes)`);
    } else {
      console.log(outputText);
    }
    return;
  }

  if (command === "prune") {
    const scope = strFlag(flags, "scope") as "resolved" | "ignored" | "all" | undefined;
    if (!scope || !["resolved", "ignored", "all"].includes(scope)) {
      throw new Error("Missing/invalid --scope (resolved|ignored|all)");
    }
    if (scope === "all" && !boolFlag(flags, "confirm-all")) {
      throw new Error("Refusing to prune --scope all without explicit --confirm-all flag.");
    }

    const result = transport
      ? await apiRequest<{ ok: boolean; scope: string; removedCount: number; remainingCount: number }>(
          transport,
          `/api/admin/error-logs?scope=${encodeURIComponent(scope)}`,
          { method: "DELETE" },
        )
      : { ok: true, scope, ...(await pruneCentralErrors(scope)) };

    console.log(JSON.stringify(result, null, 2));
    return;
  }

  throw new Error(`Unknown command: ${command}. Run with --help for usage.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[error_repo_cli]", err instanceof Error ? err.message : err);
    process.exit(1);
  });
