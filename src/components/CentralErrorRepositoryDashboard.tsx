import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/apiAuthFetch";
import { cn } from "@/lib/utils";
import {
  AlertOctagon,
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Code2,
  Download,
  FileText,
  Filter,
  Layers,
  Link2,
  List,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

type ErrorTimeRange = "1h" | "24h" | "7d" | "30d" | "all";
type ErrorStatus = "open" | "investigating" | "resolved" | "ignored";
type ErrorSeverity = "fatal" | "error" | "warn";
type ErrorSource =
  | "server"
  | "client"
  | "api-provider"
  | "storyboard-harness"
  | "import-pipeline"
  | "process";

interface ErrorBreadcrumb {
  timestamp: string;
  type: string;
  message: string;
  level?: "info" | "warn" | "error";
  data?: Record<string, unknown>;
}

interface SerializedErrorCause {
  name: string;
  message: string;
  code?: string;
  syscall?: string;
  stack?: string;
}

interface CentralErrorRequestSnapshot {
  method?: string;
  route?: string;
  url?: string;
  query?: Record<string, unknown>;
  body?: unknown;
  responseBody?: unknown;
  durationMs?: number;
  userAgent?: string;
  referer?: string;
  ip?: string;
}

interface CentralErrorEnvironment {
  runtime: "node" | "browser";
  nodeVersion?: string;
  platform?: string;
  revision?: string;
  appUrl?: string;
  userAgent?: string;
  viewport?: string;
  language?: string;
  online?: boolean;
  memoryRssMb?: number;
}

interface CentralErrorRecord {
  id: string;
  fingerprint: string;
  timestamp: string;
  source: ErrorSource;
  severity: ErrorSeverity;
  status: ErrorStatus;
  category: string;
  module: string;
  message: string;
  errorName?: string;
  errorCode?: string;
  syscall?: string;
  httpStatus?: number;
  stack?: string;
  componentStack?: string;
  causeChain?: SerializedErrorCause[];
  requestId?: string;
  sessionId?: string;
  novelId?: string;
  userEmail?: string;
  request?: CentralErrorRequestSnapshot;
  context?: Record<string, unknown>;
  breadcrumbs?: ErrorBreadcrumb[];
  environment?: CentralErrorEnvironment;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNote?: string;
}

interface CentralErrorIssueGroup {
  fingerprint: string;
  count: number;
  openCount: number;
  firstSeen: string;
  lastSeen: string;
  latestId: string;
  source: ErrorSource;
  severity: ErrorSeverity;
  status: ErrorStatus;
  category: string;
  module: string;
  message: string;
  errorName?: string;
  errorCode?: string;
  httpStatus?: number;
  routes: string[];
  novelIds: string[];
}

interface CentralErrorDashboardResponse {
  generatedAt: string;
  range: ErrorTimeRange;
  kpis: {
    totalEvents: number;
    openEvents: number;
    fatalAnd5xxEvents: number;
    uniqueFingerprints: number;
    openFingerprints: number;
    resolvedEvents: number;
    last24hEvents: number;
  };
  facets: {
    sources: string[];
    categories: string[];
    modules: string[];
    novelIds: string[];
    httpStatuses: number[];
  };
  groups: CentralErrorIssueGroup[];
  events: CentralErrorRecord[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
  };
}

interface CentralErrorDetailResponse {
  record: CentralErrorRecord;
  relatedCount: number;
  relatedRequestRecords: CentralErrorRecord[];
  bugfixMarkdown: string;
}

interface CentralErrorRepositoryDashboardProps {
  isDarkMode?: boolean;
  novelTitleMap?: Record<string, string>;
}

const SOURCE_LABELS: Record<string, string> = {
  server: "Server API",
  client: "Client UI",
  "api-provider": "AI Provider",
  "storyboard-harness": "Storyboard Harness",
  "import-pipeline": "Import Pipeline",
  process: "Node Process",
};

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 14) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString();
}

function formatFullTimestamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString();
}

function severityBadgeClass(severity: ErrorSeverity): string {
  switch (severity) {
    case "fatal":
      return "bg-rose-600/15 text-rose-700 dark:text-rose-300 border-rose-500/40";
    case "warn":
      return "bg-amber-600/15 text-amber-800 dark:text-amber-300 border-amber-500/40";
    default:
      return "bg-orange-600/15 text-orange-800 dark:text-orange-300 border-orange-500/40";
  }
}

function statusBadgeClass(status: ErrorStatus): string {
  switch (status) {
    case "resolved":
      return "bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/40";
    case "investigating":
      return "bg-blue-600/15 text-blue-800 dark:text-blue-300 border-blue-500/40";
    case "ignored":
      return "bg-stone-500/15 text-stone-700 dark:text-stone-300 border-stone-500/40";
    default:
      return "bg-rose-600/10 text-rose-800 dark:text-rose-300 border-rose-500/35";
  }
}

export function CentralErrorRepositoryDashboard({
  novelTitleMap = {},
}: CentralErrorRepositoryDashboardProps) {
  const [range, setRange] = useState<ErrorTimeRange>("7d");
  const [statusFilter, setStatusFilter] = useState<ErrorStatus | "all">("open");
  const [severityFilter, setSeverityFilter] = useState<ErrorSeverity | "all">("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [httpFilter, setHttpFilter] = useState<string>("all");
  const [novelFilter, setNovelFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [viewMode, setViewMode] = useState<"grouped" | "timeline">("grouped");
  const [activeFingerprintFilter, setActiveFingerprintFilter] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<CentralErrorDashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedErrorId, setSelectedErrorId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CentralErrorDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [copiedMode, setCopiedMode] = useState<"md" | "json" | null>(null);
  const [resolutionNoteDraft, setResolutionNoteDraft] = useState("");
  const [applyToFingerprint, setApplyToFingerprint] = useState(true);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [selectedBatchKeys, setSelectedBatchKeys] = useState<Set<string>>(() => new Set());
  const [batchResolutionNote, setBatchResolutionNote] = useState("");
  const [batchUpdating, setBatchUpdating] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [confirmPruneScope, setConfirmPruneScope] = useState<"resolved" | "all" | null>(null);
  const [pruning, setPruning] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const buildFilterQueryParams = useCallback(() => {
    const params = new URLSearchParams();
    params.set("range", range);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (severityFilter !== "all") params.set("severity", severityFilter);
    if (sourceFilter !== "all") params.set("source", sourceFilter);
    if (httpFilter !== "all") params.set("httpStatus", httpFilter);
    if (novelFilter !== "all") params.set("novelId", novelFilter);
    if (activeFingerprintFilter) params.set("fingerprint", activeFingerprintFilter);
    if (debouncedSearch) params.set("search", debouncedSearch);
    params.set("limit", "100");
    return params;
  }, [
    range,
    statusFilter,
    severityFilter,
    sourceFilter,
    httpFilter,
    novelFilter,
    activeFingerprintFilter,
    debouncedSearch,
  ]);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params = buildFilterQueryParams();
      const res = await apiFetch(`/api/admin/error-logs?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as CentralErrorDashboardResponse;
      setDashboard(data);

      // Keep selection in sync or auto-select latest item for quick triage
      if (data.events.length === 0) {
        setSelectedErrorId(null);
        setDetail(null);
      } else if (!selectedErrorId || !data.events.some((e) => e.id === selectedErrorId)) {
        const nextId =
          viewMode === "grouped" && data.groups.length > 0
            ? data.groups[0].latestId
            : data.events[0].id;
        setSelectedErrorId(nextId);
      }
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load central error repository.");
    } finally {
      setLoading(false);
    }
  }, [buildFilterQueryParams, selectedErrorId, viewMode]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  const fetchErrorDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await apiFetch(`/api/admin/error-logs/${encodeURIComponent(id)}`);
      if (!res.ok) {
        setDetail(null);
        return;
      }
      const data = (await res.json()) as CentralErrorDetailResponse;
      setDetail(data);
      setResolutionNoteDraft(data.record.resolutionNote || "");
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedErrorId) {
      void fetchErrorDetail(selectedErrorId);
    } else {
      setDetail(null);
    }
  }, [selectedErrorId, fetchErrorDetail]);

  const handleCopyBugfix = async (mode: "md" | "json") => {
    if (!detail) return;
    const text =
      mode === "md" ? detail.bugfixMarkdown : JSON.stringify(detail.record, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode(null), 2000);
    }
  };

  const handleExport = async (format: "md" | "json") => {
    try {
      const params = buildFilterQueryParams();
      params.set("format", format);
      const res = await apiFetch(`/api/admin/error-logs/export?${params.toString()}`);
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      a.download =
        format === "md"
          ? `error-bugfix-bundle-${stamp}.md`
          : `central-error-logs-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      // Ignore export error
    }
  };

  const handleUpdateStatus = async (nextStatus: ErrorStatus) => {
    if (!detail) return;
    setUpdatingStatus(true);
    try {
      const res = await apiFetch(
        `/api/admin/error-logs/${encodeURIComponent(detail.record.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            resolutionNote: resolutionNoteDraft,
            applyToFingerprint,
          }),
        },
      );
      if (res.ok) {
        await fetchErrorDetail(detail.record.id);
        await fetchDashboard();
      }
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handlePrune = async (scope: "resolved" | "all") => {
    setPruning(true);
    try {
      const res = await apiFetch(`/api/admin/error-logs?scope=${scope}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setConfirmPruneScope(null);
        setSelectedErrorId(null);
        setSelectedBatchKeys(new Set());
        setDetail(null);
        await fetchDashboard();
      }
    } finally {
      setPruning(false);
    }
  };

  const visibleBatchKeys = useMemo(() => {
    if (!dashboard) return [] as string[];
    return viewMode === "grouped"
      ? dashboard.groups.map((g) => g.fingerprint)
      : dashboard.events.map((e) => e.id);
  }, [dashboard, viewMode]);

  useEffect(() => {
    setSelectedBatchKeys(new Set());
  }, [viewMode]);

  useEffect(() => {
    const visibleSet = new Set(visibleBatchKeys);
    setSelectedBatchKeys((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const k of prev) {
        if (visibleSet.has(k)) next.add(k);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [visibleBatchKeys]);

  const allVisibleSelected =
    visibleBatchKeys.length > 0 && visibleBatchKeys.every((k) => selectedBatchKeys.has(k));
  const someVisibleSelected =
    selectedBatchKeys.size > 0 && !allVisibleSelected;

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedBatchKeys(new Set());
    } else {
      setSelectedBatchKeys(new Set(visibleBatchKeys));
    }
  };

  const toggleSelectBatchKey = (key: string) => {
    setSelectedBatchKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleBatchUpdateStatus = async (nextStatus: ErrorStatus) => {
    if (selectedBatchKeys.size === 0 || batchUpdating) return;
    setBatchUpdating(true);
    setBatchNotice(null);
    setLoadError(null);
    try {
      const keys = Array.from(selectedBatchKeys);
      const body =
        viewMode === "grouped"
          ? {
              fingerprints: keys,
              status: nextStatus,
              resolutionNote: batchResolutionNote.trim() || undefined,
            }
          : {
              ids: keys,
              applyToFingerprint,
              status: nextStatus,
              resolutionNote: batchResolutionNote.trim() || undefined,
            };
      const res = await apiFetch("/api/admin/error-logs/batch-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setSelectedBatchKeys(new Set());
      setBatchResolutionNote("");
      const updatedCount = Number(data.updatedCount || 0);
      const fpCount = Number(data.matchedFingerprints || 0);
      setBatchNotice(
        `Updated ${updatedCount} ${updatedCount === 1 ? "event" : "events"} across ${fpCount} ${fpCount === 1 ? "issue" : "issues"} to ${nextStatus}.`,
      );
      window.setTimeout(() => setBatchNotice(null), 5000);
      if (selectedErrorId) {
        await fetchErrorDetail(selectedErrorId);
      }
      await fetchDashboard();
    } catch (err: any) {
      setLoadError(err?.message || "Failed to batch update selected issues.");
    } finally {
      setBatchUpdating(false);
    }
  };

  const kpis = dashboard?.kpis;
  const activeRecord = detail?.record || null;

  const novelDisplay = useMemo(
    () => (id?: string) => (id ? novelTitleMap[id] || id : ""),
    [novelTitleMap],
  );

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
            Open Issues
          </div>
          <div className="text-2xl font-serif font-bold text-rose-700 dark:text-rose-400 mt-1">
            {kpis ? kpis.openFingerprints : "—"}
          </div>
          <div className="text-[11px] text-[#6e5a44] dark:text-[#a89b8b] mt-0.5">
            {kpis ? `${kpis.openEvents} open events` : "Loading…"}
          </div>
        </div>

        <div className="rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
            Fatal & 5xx
          </div>
          <div className="text-2xl font-serif font-bold text-orange-700 dark:text-orange-400 mt-1">
            {kpis ? kpis.fatalAnd5xxEvents : "—"}
          </div>
          <div className="text-[11px] text-[#6e5a44] dark:text-[#a89b8b] mt-0.5">
            Server crashes & halts
          </div>
        </div>

        <div className="rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
            Matching Events
          </div>
          <div className="text-2xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] mt-1">
            {kpis ? kpis.totalEvents : "—"}
          </div>
          <div className="text-[11px] text-[#6e5a44] dark:text-[#a89b8b] mt-0.5">
            {kpis ? `${kpis.uniqueFingerprints} unique signatures` : "—"}
          </div>
        </div>

        <div className="rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
            Last 24 Hours
          </div>
          <div className="text-2xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] mt-1">
            {kpis ? kpis.last24hEvents : "—"}
          </div>
          <div className="text-[11px] text-[#6e5a44] dark:text-[#a89b8b] mt-0.5">
            All sources combined
          </div>
        </div>

        <div className="rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] p-3.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
            Resolved
          </div>
          <div className="text-2xl font-serif font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {kpis ? kpis.resolvedEvents : "—"}
          </div>
          <div className="text-[11px] text-[#6e5a44] dark:text-[#a89b8b] mt-0.5">
            In selected range
          </div>
        </div>
      </div>

      {/* Controls & Filter Bar */}
      <div className="rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Range + View Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-[#e2d3b8] dark:bg-[#1d1814] p-0.5 rounded-sm border border-[#c4aa82] dark:border-[#2e261f]">
              {(["1h", "24h", "7d", "30d", "all"] as ErrorTimeRange[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={cn(
                    "px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors",
                    range === r
                      ? "bg-white dark:bg-[#2e261f] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                      : "text-[#6e5a44] dark:text-[#a89b8b] hover:text-[#21150c] dark:hover:text-[#f5efe6]",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>

            <div className="flex bg-[#e2d3b8] dark:bg-[#1d1814] p-0.5 rounded-sm border border-[#c4aa82] dark:border-[#2e261f]">
              <button
                type="button"
                onClick={() => {
                  setViewMode("grouped");
                  setActiveFingerprintFilter(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors",
                  viewMode === "grouped"
                    ? "bg-white dark:bg-[#2e261f] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                    : "text-[#6e5a44] dark:text-[#a89b8b]",
                )}
              >
                <Layers className="w-3 h-3" />
                Grouped
              </button>
              <button
                type="button"
                onClick={() => setViewMode("timeline")}
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm transition-colors",
                  viewMode === "timeline"
                    ? "bg-white dark:bg-[#2e261f] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                    : "text-[#6e5a44] dark:text-[#a89b8b]",
                )}
              >
                <List className="w-3 h-3" />
                Timeline
              </button>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void fetchDashboard()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white/80 dark:bg-[#1d1814] hover:bg-white dark:hover:bg-[#2a231d] text-[11px] font-semibold text-[#21150c] dark:text-[#f5efe6]"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleExport("md")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white/80 dark:bg-[#1d1814] hover:bg-white dark:hover:bg-[#2a231d] text-[11px] font-semibold text-[#21150c] dark:text-[#f5efe6]"
              title="Download Markdown bugfix bundle for filtered errors"
            >
              <FileText className="w-3.5 h-3.5" />
              Export MD
            </button>
            <button
              type="button"
              onClick={() => void handleExport("json")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white/80 dark:bg-[#1d1814] hover:bg-white dark:hover:bg-[#2a231d] text-[11px] font-semibold text-[#21150c] dark:text-[#f5efe6]"
              title="Download raw JSON archive"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
            {confirmPruneScope ? (
              <div className="inline-flex items-center gap-1 bg-rose-500/15 border border-rose-500/40 rounded-sm px-2 py-1 text-[11px]">
                <span className="font-semibold text-rose-700 dark:text-rose-300">
                  Clear {confirmPruneScope === "all" ? "ALL logs" : "resolved"}?
                </span>
                <button
                  type="button"
                  disabled={pruning}
                  onClick={() => void handlePrune(confirmPruneScope)}
                  className="px-2 py-0.5 rounded-sm bg-rose-600 text-white font-bold text-[10px]"
                >
                  {pruning ? "Clearing…" : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPruneScope(null)}
                  className="p-0.5 text-[#6e5a44] dark:text-[#a89b8b]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmPruneScope("resolved")}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white/80 dark:bg-[#1d1814] hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[11px] font-semibold text-[#6e5a44] dark:text-[#cfc3b3]"
                title="Prune resolved error entries"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Prune Resolved
              </button>
            )}
          </div>
        </div>

        {/* Filter Dropdowns + Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8b7355]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search message, stack, route, requestId, fingerprint…"
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#1d1814] text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8b7355]/70"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8b7355]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ErrorStatus | "all")}
            className="px-2.5 py-1.5 text-xs rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#1d1814] text-[#21150c] dark:text-[#f5efe6]"
          >
            <option value="all">Status: All</option>
            <option value="open">Status: Open</option>
            <option value="investigating">Status: Investigating</option>
            <option value="resolved">Status: Resolved</option>
            <option value="ignored">Status: Ignored</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as ErrorSeverity | "all")}
            className="px-2.5 py-1.5 text-xs rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#1d1814] text-[#21150c] dark:text-[#f5efe6]"
          >
            <option value="all">Severity: All</option>
            <option value="fatal">Fatal</option>
            <option value="error">Error</option>
            <option value="warn">Warning</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#1d1814] text-[#21150c] dark:text-[#f5efe6]"
          >
            <option value="all">Source: All</option>
            <option value="server">Server API</option>
            <option value="storyboard-harness">Storyboard Harness</option>
            <option value="api-provider">AI Provider</option>
            <option value="client">Client UI</option>
            <option value="import-pipeline">Import Pipeline</option>
            <option value="process">Node Process</option>
          </select>

          <select
            value={httpFilter}
            onChange={(e) => setHttpFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#1d1814] text-[#21150c] dark:text-[#f5efe6]"
          >
            <option value="all">HTTP: All</option>
            <option value="5xx">HTTP 5xx</option>
            <option value="4xx">HTTP 4xx</option>
            {(dashboard?.facets.httpStatuses || []).map((st) => (
              <option key={st} value={String(st)}>
                HTTP {st}
              </option>
            ))}
          </select>
        </div>

        {(activeFingerprintFilter || novelFilter !== "all") && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Filter className="w-3 h-3 text-[#8b7355]" />
            {activeFingerprintFilter && (
              <button
                type="button"
                onClick={() => setActiveFingerprintFilter(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-200 font-mono"
              >
                Fingerprint: {activeFingerprintFilter}
                <X className="w-3 h-3" />
              </button>
            )}
            {novelFilter !== "all" && (
              <button
                type="button"
                onClick={() => setNovelFilter("all")}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-blue-500/15 border border-blue-500/40 text-blue-800 dark:text-blue-200"
              >
                Book: {novelDisplay(novelFilter)}
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {loadError && (
        <div className="rounded-sm border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
          <AlertOctagon className="w-4 h-4 shrink-0" />
          {loadError}
        </div>
      )}

      {/* Split Master-Detail Bugfix Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Pane: Issues / Events List */}
        <div className="lg:col-span-5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0] dark:bg-[#141210] overflow-hidden flex flex-col max-h-[760px]">
          <div className="px-3.5 py-2.5 border-b border-[#c4aa82] dark:border-[#2e261f] flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none min-w-0">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someVisibleSelected;
                }}
                disabled={visibleBatchKeys.length === 0 || batchUpdating}
                onChange={toggleSelectAllVisible}
                aria-label="Select all visible issues"
                className="w-3.5 h-3.5 rounded accent-[#8b7355] cursor-pointer disabled:opacity-40"
              />
              <span className="truncate">
                {viewMode === "grouped"
                  ? `Grouped Issues (${dashboard?.groups.length ?? 0})`
                  : `Events Timeline (${dashboard?.events.length ?? 0})`}
              </span>
            </label>
            {dashboard && dashboard.facets.novelIds.length > 0 && (
              <select
                value={novelFilter}
                onChange={(e) => setNovelFilter(e.target.value)}
                className="text-[10px] font-normal normal-case px-1.5 py-0.5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#1d1814] text-[#21150c] dark:text-[#f5efe6] max-w-[160px]"
              >
                <option value="all">All Books</option>
                {dashboard.facets.novelIds.map((nid) => (
                  <option key={nid} value={nid}>
                    {novelDisplay(nid)}
                  </option>
                ))}
              </select>
            )}
          </div>

          {selectedBatchKeys.size > 0 && (
            <div className="px-3 py-2.5 border-b border-[#c4aa82] dark:border-[#2e261f] bg-[#e5d5b8] dark:bg-[#1d1813] space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[#21150c] dark:text-[#f5efe6]">
                  {allVisibleSelected
                    ? `All ${selectedBatchKeys.size} ${viewMode === "grouped" ? "issues" : "events"} selected`
                    : `${selectedBatchKeys.size} selected`}
                </span>
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => setSelectedBatchKeys(new Set())}
                  className="text-[10px] font-semibold text-[#6e5a44] dark:text-[#a89b8b] hover:underline"
                >
                  Clear
                </button>
              </div>
              <input
                type="text"
                value={batchResolutionNote}
                onChange={(e) => setBatchResolutionNote(e.target.value)}
                disabled={batchUpdating}
                placeholder="Batch resolution note (optional)…"
                className="w-full px-2 py-1 text-[11px] rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#141210] text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8b7355]/70"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => void handleBatchUpdateStatus("resolved")}
                  className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                >
                  {batchUpdating ? "Updating…" : "Resolve"}
                </button>
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => void handleBatchUpdateStatus("investigating")}
                  className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50"
                >
                  Investigating
                </button>
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => void handleBatchUpdateStatus("ignored")}
                  className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm bg-stone-600 hover:bg-stone-700 text-white disabled:opacity-50"
                >
                  Ignore
                </button>
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => void handleBatchUpdateStatus("open")}
                  className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm bg-rose-700 hover:bg-rose-800 text-white disabled:opacity-50"
                >
                  Reopen
                </button>
              </div>
            </div>
          )}

          {batchNotice && (
            <div className="px-3 py-1.5 border-b border-emerald-500/30 bg-emerald-600/15 text-[11px] font-medium text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{batchNotice}</span>
            </div>
          )}

          <div className="overflow-y-auto divide-y divide-[#d4be98] dark:divide-[#26201a] flex-1">
            {loading && !dashboard ? (
              <div className="p-8 text-center text-xs text-[#6e5a44] dark:text-[#a89b8b]">
                Loading error repository…
              </div>
            ) : viewMode === "grouped" ? (
              dashboard && dashboard.groups.length > 0 ? (
                dashboard.groups.map((grp) => {
                  const isSelected = selectedErrorId === grp.latestId;
                  const isChecked = selectedBatchKeys.has(grp.fingerprint);
                  return (
                    <div
                      key={grp.fingerprint}
                      className={cn(
                        "flex items-start gap-2.5 p-3 transition-colors",
                        isSelected
                          ? "bg-white dark:bg-[#231d17] border-l-2 border-l-amber-600 dark:border-l-amber-400"
                          : isChecked
                            ? "bg-amber-500/10 dark:bg-amber-400/10"
                            : "hover:bg-white/60 dark:hover:bg-[#1c1713]",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={batchUpdating}
                        onChange={() => toggleSelectBatchKey(grp.fingerprint)}
                        aria-label={`Select issue ${grp.fingerprint}`}
                        className="mt-1 w-3.5 h-3.5 rounded accent-[#8b7355] cursor-pointer shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedErrorId(grp.latestId)}
                        className="flex-1 min-w-0 text-left space-y-1.5"
                      >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span
                            className={cn(
                              "px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded-sm border",
                              severityBadgeClass(grp.severity),
                            )}
                          >
                            {grp.severity}
                          </span>
                          {grp.httpStatus && (
                            <span className="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-sm bg-black/10 dark:bg-white/10 text-[#21150c] dark:text-[#f5efe6]">
                              HTTP {grp.httpStatus}
                            </span>
                          )}
                          <span className="text-[10px] font-semibold text-[#6e5a44] dark:text-[#cfc3b3] truncate">
                            {SOURCE_LABELS[grp.source] || grp.source} · {grp.module}
                          </span>
                        </div>
                        <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-sm bg-[#21150c]/10 dark:bg-white/10 text-[#21150c] dark:text-[#f5efe6] shrink-0">
                          ×{grp.count}
                        </span>
                      </div>

                      <div className="text-xs font-mono text-[#21150c] dark:text-[#f5efe6] line-clamp-2 break-words">
                        {grp.message}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[10px] text-[#6e5a44] dark:text-[#a89b8b]">
                        <span className="truncate font-mono">
                          {grp.routes[0] || grp.category}
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <Clock className="w-2.5 h-2.5" />
                          {formatRelativeTime(grp.lastSeen)}
                        </span>
                      </div>
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="p-8 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" />
                  <p className="text-xs font-semibold text-[#21150c] dark:text-[#f5efe6]">
                    No matching errors recorded
                  </p>
                  <p className="text-[11px] text-[#6e5a44] dark:text-[#a89b8b]">
                    Server failures, AI provider errors, storyboard halts, and client crashes will appear here automatically.
                  </p>
                </div>
              )
            ) : dashboard && dashboard.events.length > 0 ? (
              dashboard.events.map((ev) => {
                const isSelected = selectedErrorId === ev.id;
                const isChecked = selectedBatchKeys.has(ev.id);
                return (
                  <div
                    key={ev.id}
                    className={cn(
                      "flex items-start gap-2.5 p-3 transition-colors",
                      isSelected
                        ? "bg-white dark:bg-[#231d17] border-l-2 border-l-amber-600 dark:border-l-amber-400"
                        : isChecked
                          ? "bg-amber-500/10 dark:bg-amber-400/10"
                          : "hover:bg-white/60 dark:hover:bg-[#1c1713]",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={batchUpdating}
                      onChange={() => toggleSelectBatchKey(ev.id)}
                      aria-label={`Select event ${ev.id}`}
                      className="mt-1 w-3.5 h-3.5 rounded accent-[#8b7355] cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedErrorId(ev.id)}
                      className="flex-1 min-w-0 text-left space-y-1.5"
                    >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={cn(
                            "px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded-sm border",
                            severityBadgeClass(ev.severity),
                          )}
                        >
                          {ev.severity}
                        </span>
                        <span
                          className={cn(
                            "px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded-sm border",
                            statusBadgeClass(ev.status),
                          )}
                        >
                          {ev.status}
                        </span>
                        {ev.httpStatus && (
                          <span className="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-sm bg-black/10 dark:bg-white/10">
                            {ev.httpStatus}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-[#6e5a44] dark:text-[#a89b8b] shrink-0">
                        {formatRelativeTime(ev.timestamp)}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-[#21150c] dark:text-[#f5efe6] line-clamp-2 break-words">
                      {ev.message}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[#6e5a44] dark:text-[#a89b8b] font-mono">
                      <span className="truncate">
                        {SOURCE_LABELS[ev.source] || ev.source} · {ev.request?.route || ev.module}
                      </span>
                      {ev.novelId && (
                        <span className="truncate max-w-[120px]">{novelDisplay(ev.novelId)}</span>
                      )}
                    </div>
                    </button>
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center text-xs text-[#6e5a44] dark:text-[#a89b8b]">
                No events match your current filters.
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Full-Context Bugfix Inspector */}
        <div className="lg:col-span-7 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-white dark:bg-[#141210] overflow-hidden flex flex-col max-h-[760px]">
          {!activeRecord ? (
            <div className="p-10 text-center space-y-2 text-[#6e5a44] dark:text-[#a89b8b]">
              <Bug className="w-9 h-9 mx-auto opacity-50" />
              <p className="text-sm font-serif font-semibold text-[#21150c] dark:text-[#f5efe6]">
                Select an issue to inspect full diagnostic context
              </p>
              <p className="text-xs max-w-md mx-auto">
                Every logged error preserves stack traces, cause chains, sanitized request payloads, storyboard beat state, pre-crash breadcrumbs, and a 1-click Markdown bugfix brief.
              </p>
            </div>
          ) : (
            <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Top Action & Bugfix Copy Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#e2d3b8] dark:border-[#2e261f]">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={cn(
                        "px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-sm border",
                        severityBadgeClass(activeRecord.severity),
                      )}
                    >
                      {activeRecord.severity}
                    </span>
                    <span
                      className={cn(
                        "px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-sm border",
                        statusBadgeClass(activeRecord.status),
                      )}
                    >
                      {activeRecord.status}
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded-sm bg-[#efe4d0] dark:bg-[#231d17] text-[#21150c] dark:text-[#e6dfd3]">
                      {SOURCE_LABELS[activeRecord.source] || activeRecord.source}
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded-sm bg-[#efe4d0] dark:bg-[#231d17] text-[#6e5a44] dark:text-[#cfc3b3]">
                      {activeRecord.category}
                    </span>
                    {detail && detail.relatedCount > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFingerprintFilter(activeRecord.fingerprint);
                          setViewMode("timeline");
                        }}
                        className="px-2 py-0.5 text-[10px] font-mono font-bold rounded-sm bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25"
                        title="Show all occurrences of this issue fingerprint"
                      >
                        {detail.relatedCount} occurrences →
                      </button>
                    )}
                  </div>
                  <h3 className="text-sm sm:text-base font-serif font-bold text-[#21150c] dark:text-[#f5efe6] break-words">
                    {activeRecord.errorName
                      ? `${activeRecord.errorName}: ${activeRecord.module}`
                      : activeRecord.module}
                  </h3>
                  <p className="text-[11px] font-mono text-[#6e5a44] dark:text-[#a89b8b]">
                    {formatFullTimestamp(activeRecord.timestamp)} · ID: {activeRecord.id}
                    {activeRecord.requestId ? ` · Req: ${activeRecord.requestId}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyBugfix("md")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#8b7355] hover:bg-[#735e44] text-white text-xs font-bold tracking-wide transition-colors"
                    title="Copy complete Markdown bugfix brief with stack, request payload, context, and breadcrumbs"
                  >
                    {copiedMode === "md" ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied Brief!
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Copy Bugfix Brief
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyBugfix("json")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-[#b39770] dark:border-[#352c23] bg-[#efe4d0]/70 dark:bg-[#1d1814] hover:bg-[#efe4d0] dark:hover:bg-[#2a231d] text-xs font-semibold text-[#21150c] dark:text-[#f5efe6]"
                  >
                    {copiedMode === "json" ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied JSON
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        JSON
                      </>
                    )}
                  </button>
                </div>
              </div>

              {detailLoading && (
                <div className="text-xs text-[#6e5a44] dark:text-[#a89b8b]">
                  Loading full context…
                </div>
              )}

              {/* Full Error Message */}
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                  Error Message
                </div>
                <pre className="p-3 rounded-sm bg-rose-950/5 dark:bg-rose-950/30 border border-rose-500/30 text-xs font-mono text-rose-900 dark:text-rose-200 whitespace-pre-wrap break-words">
                  {activeRecord.message}
                </pre>
              </div>

              {/* Metadata Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="p-2 rounded-sm bg-[#f7f0e2] dark:bg-[#1b1612] border border-[#e2d3b8] dark:border-[#2e261f]">
                  <div className="text-[9px] uppercase font-bold text-[#8b7355]">Fingerprint</div>
                  <div className="font-mono text-[#21150c] dark:text-[#f5efe6] truncate">
                    {activeRecord.fingerprint}
                  </div>
                </div>
                {activeRecord.httpStatus !== undefined && (
                  <div className="p-2 rounded-sm bg-[#f7f0e2] dark:bg-[#1b1612] border border-[#e2d3b8] dark:border-[#2e261f]">
                    <div className="text-[9px] uppercase font-bold text-[#8b7355]">HTTP Status</div>
                    <div className="font-mono font-bold text-[#21150c] dark:text-[#f5efe6]">
                      {activeRecord.httpStatus}
                    </div>
                  </div>
                )}
                {(activeRecord.errorCode || activeRecord.syscall) && (
                  <div className="p-2 rounded-sm bg-[#f7f0e2] dark:bg-[#1b1612] border border-[#e2d3b8] dark:border-[#2e261f]">
                    <div className="text-[9px] uppercase font-bold text-[#8b7355]">Code / Syscall</div>
                    <div className="font-mono text-[#21150c] dark:text-[#f5efe6]">
                      {[activeRecord.errorCode, activeRecord.syscall].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                )}
                {activeRecord.novelId && (
                  <div className="p-2 rounded-sm bg-[#f7f0e2] dark:bg-[#1b1612] border border-[#e2d3b8] dark:border-[#2e261f]">
                    <div className="text-[9px] uppercase font-bold text-[#8b7355]">Book / Novel</div>
                    <div className="font-semibold text-[#21150c] dark:text-[#f5efe6] truncate">
                      {novelDisplay(activeRecord.novelId)}
                    </div>
                  </div>
                )}
                {activeRecord.request?.route && (
                  <div className="p-2 rounded-sm bg-[#f7f0e2] dark:bg-[#1b1612] border border-[#e2d3b8] dark:border-[#2e261f] col-span-2">
                    <div className="text-[9px] uppercase font-bold text-[#8b7355]">Endpoint</div>
                    <div className="font-mono text-[#21150c] dark:text-[#f5efe6] truncate">
                      {activeRecord.request.method ? `${activeRecord.request.method} ` : ""}
                      {activeRecord.request.route}
                      {typeof activeRecord.request.durationMs === "number"
                        ? ` (${activeRecord.request.durationMs}ms)`
                        : ""}
                    </div>
                  </div>
                )}
              </div>

              {/* Triage & Resolution Controls */}
              <div className="rounded-sm border border-[#d4be98] dark:border-[#2e261f] bg-[#f7f0e2] dark:bg-[#1a1511] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    Bugfix Triage
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5c4d3c] dark:text-[#cfc3b3] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyToFingerprint}
                      onChange={(e) => setApplyToFingerprint(e.target.checked)}
                      className="rounded-sm accent-[#8b7355]"
                    />
                    Apply to all occurrences of this fingerprint
                  </label>
                </div>

                <input
                  type="text"
                  value={resolutionNoteDraft}
                  onChange={(e) => setResolutionNoteDraft(e.target.value)}
                  placeholder="Optional fix note (e.g. 'Replaced ImageMagick with sharp in commit ...')"
                  className="w-full px-2.5 py-1.5 text-xs rounded-sm border border-[#c4aa82] dark:border-[#352c23] bg-white dark:bg-[#120f0c] text-[#21150c] dark:text-[#f5efe6]"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  {(["open", "investigating", "resolved", "ignored"] as ErrorStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => void handleUpdateStatus(st)}
                      className={cn(
                        "px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-sm border transition-colors",
                        activeRecord.status === st
                          ? statusBadgeClass(st)
                          : "border-[#c4aa82] dark:border-[#352c23] bg-white dark:bg-[#141210] text-[#5c4d3c] dark:text-[#cfc3b3] hover:bg-[#efe4d0] dark:hover:bg-[#2a231d]",
                      )}
                    >
                      Mark {st}
                    </button>
                  ))}
                </div>
              </div>

              {/* Stack Trace */}
              {activeRecord.stack && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    <Code2 className="w-3.5 h-3.5" />
                    Stack Trace
                  </div>
                  <pre className="p-3 rounded-sm bg-[#161310] text-[#f3eadb] text-[11px] font-mono overflow-x-auto max-h-64 whitespace-pre">
                    {activeRecord.stack}
                  </pre>
                </div>
              )}

              {/* React Component Stack */}
              {activeRecord.componentStack && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    React Component Stack
                  </div>
                  <pre className="p-3 rounded-sm bg-[#161310] text-amber-200 text-[11px] font-mono overflow-x-auto max-h-48 whitespace-pre">
                    {activeRecord.componentStack}
                  </pre>
                </div>
              )}

              {/* Underlying Cause Chain */}
              {activeRecord.causeChain && activeRecord.causeChain.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Underlying Cause Chain ({activeRecord.causeChain.length})
                  </div>
                  {activeRecord.causeChain.map((cause, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-sm bg-[#161310] text-[#f3eadb] text-[11px] font-mono space-y-1 overflow-x-auto"
                    >
                      <div className="text-amber-300 font-bold">
                        Cause #{idx + 1}: {cause.name}
                        {cause.code ? ` (${cause.code})` : ""}
                        {cause.syscall ? ` · syscall: ${cause.syscall}` : ""}
                      </div>
                      <div className="whitespace-pre-wrap">{cause.message}</div>
                      {cause.stack && <pre className="text-[10px] opacity-80">{cause.stack}</pre>}
                    </div>
                  ))}
                </div>
              )}

              {/* Correlated Request Events (Client <-> Server linkage) */}
              {detail && detail.relatedRequestRecords.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    <Link2 className="w-3.5 h-3.5" />
                    Correlated Events (Request ID {activeRecord.requestId})
                  </div>
                  <div className="space-y-1.5">
                    {detail.relatedRequestRecords.map((corr) => (
                      <button
                        key={corr.id}
                        type="button"
                        onClick={() => setSelectedErrorId(corr.id)}
                        className="w-full text-left p-2.5 rounded-sm border border-[#d4be98] dark:border-[#352c23] bg-[#f7f0e2] dark:bg-[#1b1612] hover:bg-[#efe4d0] dark:hover:bg-[#26201a] text-xs space-y-0.5"
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono text-[#8b7355]">
                          <span>
                            {SOURCE_LABELS[corr.source] || corr.source} · {corr.module}
                          </span>
                          <span>{corr.id}</span>
                        </div>
                        <div className="font-mono text-[#21150c] dark:text-[#f5efe6] truncate">
                          {corr.message}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Domain & Execution Context */}
              {activeRecord.context && Object.keys(activeRecord.context).length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    Domain & Execution Context
                  </div>
                  <pre className="p-3 rounded-sm bg-[#161310] text-emerald-200 text-[11px] font-mono overflow-x-auto max-h-72 whitespace-pre-wrap break-words">
                    {JSON.stringify(activeRecord.context, null, 2)}
                  </pre>
                </div>
              )}

              {/* Sanitized HTTP Request Snapshot */}
              {activeRecord.request && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    <Server className="w-3.5 h-3.5" />
                    HTTP Request & Response Snapshot (Secrets Redacted)
                  </div>
                  <pre className="p-3 rounded-sm bg-[#161310] text-sky-200 text-[11px] font-mono overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
                    {JSON.stringify(activeRecord.request, null, 2)}
                  </pre>
                </div>
              )}

              {/* Pre-Crash Breadcrumbs */}
              {activeRecord.breadcrumbs && activeRecord.breadcrumbs.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    Pre-Crash Breadcrumbs ({activeRecord.breadcrumbs.length})
                  </div>
                  <div className="rounded-sm border border-[#d4be98] dark:border-[#2e261f] bg-[#f7f0e2] dark:bg-[#1a1511] divide-y divide-[#e2d3b8] dark:divide-[#26201a] max-h-56 overflow-y-auto">
                    {activeRecord.breadcrumbs.map((b, idx) => (
                      <div key={idx} className="px-2.5 py-1.5 text-[11px] font-mono flex items-start gap-2">
                        <span className="text-[10px] text-[#8b7355] shrink-0">
                          {b.timestamp.slice(11, 19)}
                        </span>
                        <span
                          className={cn(
                            "px-1 py-0.2 text-[9px] uppercase font-bold rounded-sm shrink-0",
                            b.level === "error"
                              ? "bg-rose-500/20 text-rose-700 dark:text-rose-300"
                              : b.level === "warn"
                                ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                                : "bg-black/10 dark:bg-white/10 text-[#5c4d3c] dark:text-[#cfc3b3]",
                          )}
                        >
                          {b.type}
                        </span>
                        <span className="text-[#21150c] dark:text-[#f5efe6] break-words">
                          {b.message}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Runtime Environment */}
              {activeRecord.environment && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6e5a44] dark:text-[#a89b8b]">
                    Runtime Environment
                  </div>
                  <pre className="p-2.5 rounded-sm bg-[#161310] text-[#cfc3b3] text-[11px] font-mono overflow-x-auto whitespace-pre-wrap">
                    {JSON.stringify(activeRecord.environment, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
