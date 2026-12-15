import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "../lib/apiAuthFetch";
import { cn } from "@/lib/utils";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Download,
  Filter,
  Info,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";

type TimeRange = "1h" | "24h" | "7d" | "30d" | "all" | "custom";
type LedgerTimePreset =
  | "range"
  | "15m"
  | "1h"
  | "6h"
  | "today"
  | "yesterday"
  | "24h"
  | "7d"
  | "all"
  | "custom";
type BreakdownTab = "module" | "purpose" | "model" | "type" | "novel";
type ChartMetric = "cost" | "tokens";
type SortField = "totalCostUsd" | "totalTokens" | "calls" | "avgCostPerCallUsd" | "thinkingTokens";

interface ModelPricingEntry {
  model: string;
  provider: "gemini" | "elevenlabs" | "cloudflare" | "meta" | "openai";
  tierLabel: string;
  inputPer1M: number;
  cachedInputPer1M: number;
  outputPer1M: number;
  perImage: number;
  perVideoSecond: number;
  per1KChars: number;
  notes: string;
}

interface ApiCostEvent {
  id: string;
  timestamp: string;
  provider: "gemini" | "elevenlabs" | "cloudflare" | "meta" | "openai";
  module: string;
  purpose: string;
  callType: string;
  model: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  toolPromptTokens: number;
  totalTokens: number;
  tokenSource: "api" | "estimated";
  imageCount: number;
  videoSeconds: number;
  characterCount: number;
  searchGrounded: boolean;
  inputCostUsd: number;
  cachedInputCostUsd: number;
  outputCostUsd: number;
  thinkingCostUsd: number;
  mediaCostUsd: number;
  totalCostUsd: number;
  durationMs: number;
  status: "success" | "error";
  errorMessage?: string;
  route?: string;
  novelId?: string;
  userEmail?: string;
}

interface CostBreakdownRow {
  key: string;
  label: string;
  sublabel?: string;
  provider?: "gemini" | "elevenlabs" | "cloudflare" | "meta" | "openai";
  callType?: string;
  calls: number;
  errorCalls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  imageCount: number;
  videoSeconds: number;
  characterCount: number;
  totalCostUsd: number;
  avgCostPerCallUsd: number;
  avgDurationMs: number;
  costSharePct: number;
}

interface CostTimeBucket {
  bucketKey: string;
  label: string;
  timestamp: string;
  costUsd: number;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  calls: number;
  errors: number;
}

interface CostDashboardSummary {
  generatedAt: string;
  range: TimeRange;
  kpis: {
    totalCostUsd: number;
    tokenCostUsd: number;
    thinkingCostUsd: number;
    mediaCostUsd: number;
    totalCalls: number;
    successCalls: number;
    errorCalls: number;
    successRatePct: number;
    avgCostPerCallUsd: number;
    avgDurationMs: number;
    totalTokens: number;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    thinkingTokens: number;
    toolPromptTokens: number;
    totalImages: number;
    totalVideoSeconds: number;
    totalTtsChars: number;
    searchGroundedCalls: number;
  };
  topCostDriver: {
    module: string;
    moduleCostUsd: number;
    moduleSharePct: number;
    purpose: string;
    purposeCostUsd: number;
    purposeSharePct: number;
    model: string;
    modelCostUsd: number;
    modelSharePct: number;
  } | null;
  costOverTime: CostTimeBucket[];
  byModule: CostBreakdownRow[];
  byPurpose: CostBreakdownRow[];
  byModel: CostBreakdownRow[];
  byCallType: CostBreakdownRow[];
  byNovel: CostBreakdownRow[];
  recentEvents: ApiCostEvent[];
  totalFilteredEvents: number;
  totalLedgerEvents?: number;
  ledgerOffset?: number;
  ledgerLimit?: number;
  totalStoredEvents: number;
  facets: {
    providers: string[];
    modules: string[];
    models: string[];
    callTypes: string[];
  };
  pricingCatalog: ModelPricingEntry[];
  searchGroundingPerCallUsd: number;
  storageInfo: {
    localFile: boolean;
    postgres: boolean;
    s3Backup: boolean;
    hydrated: boolean;
  };
}

interface ApiCostDashboardProps {
  isDarkMode?: boolean;
  novelTitleMap?: Record<string, string>;
}

const CALL_TYPE_DISPLAY: Record<string, string> = {
  text: "Text",
  chat: "Chat",
  image: "Image",
  video: "Video",
  embedding: "Embedding",
  tts: "TTS",
  "voice-design": "Voice Design",
  "search-grounded": "Search-Grounded",
};

function formatUsd(val: number, compact = false): string {
  if (!Number.isFinite(val) || val <= 0) return "$0.00";
  if (val >= 100) return `$${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val >= 0.01) return compact ? `$${val.toFixed(3)}` : `$${val.toFixed(4)}`;
  if (val >= 0.0001) return `$${val.toFixed(4)}`;
  return `$${val.toFixed(6)}`;
}

function formatCompactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString("en-US");
}

function formatExactCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  return Math.round(n).toLocaleString("en-US");
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  }
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatMediaSummary(ev: {
  imageCount: number;
  videoSeconds: number;
  characterCount: number;
  searchGrounded?: boolean;
}): string {
  const parts: string[] = [];
  if (ev.imageCount > 0) parts.push(`${ev.imageCount} img`);
  if (ev.videoSeconds > 0) parts.push(`${ev.videoSeconds}s vid`);
  if (ev.characterCount > 0) parts.push(`${formatCompactCount(ev.characterCount)} ch`);
  if (ev.searchGrounded) parts.push("Web Search");
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function toLocalDateTimeInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val: string): string | undefined {
  if (!val) return undefined;
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function resolveLedgerTimeBounds(
  preset: LedgerTimePreset,
  customStart: string,
  customEnd: string,
): { startTime?: string; endTime?: string } {
  const now = new Date();
  switch (preset) {
    case "range":
      return {};
    case "15m":
      return { startTime: new Date(now.getTime() - 15 * 60 * 1000).toISOString() };
    case "1h":
      return { startTime: new Date(now.getTime() - 60 * 60 * 1000).toISOString() };
    case "6h":
      return { startTime: new Date(now.getTime() - 6 * 60 * 60 * 1000).toISOString() };
    case "today": {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return { startTime: start.toISOString() };
    }
    case "yesterday": {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return { startTime: start.toISOString(), endTime: end.toISOString() };
    }
    case "24h":
      return { startTime: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString() };
    case "7d":
      return { startTime: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString() };
    case "all":
      return { startTime: "1970-01-01T00:00:00.000Z" };
    case "custom":
      return {
        startTime: localInputToIso(customStart),
        endTime: localInputToIso(customEnd),
      };
    default:
      return {};
  }
}

function buildPaginationItems(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const items: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);
  if (left > 2) items.push("ellipsis");
  for (let p = left; p <= right; p++) {
    items.push(p);
  }
  if (right < totalPages - 1) items.push("ellipsis");
  items.push(totalPages);
  return items;
}

export function ApiCostDashboard({
  isDarkMode = true,
  novelTitleMap = {},
}: ApiCostDashboardProps) {
  const [range, setRange] = useState<TimeRange>("30d");
  const [customStartInput, setCustomStartInput] = useState<string>(() =>
    toLocalDateTimeInputValue(new Date(Date.now() - 24 * 60 * 60 * 1000)),
  );
  const [customEndInput, setCustomEndInput] = useState<string>(() =>
    toLocalDateTimeInputValue(new Date()),
  );

  const [ledgerTimePreset, setLedgerTimePreset] = useState<LedgerTimePreset>("range");
  const [ledgerCustomStart, setLedgerCustomStart] = useState<string>(() =>
    toLocalDateTimeInputValue(new Date(Date.now() - 6 * 60 * 60 * 1000)),
  );
  const [ledgerCustomEnd, setLedgerCustomEnd] = useState<string>(() =>
    toLocalDateTimeInputValue(new Date()),
  );

  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [moduleFilter, setModuleFilter] = useState<string>("all");
  const [modelFilter, setModelFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [ledgerPage, setLedgerPage] = useState<number>(1);
  const [ledgerPageSize, setLedgerPageSize] = useState<number>(25);

  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>("module");
  const [shareDimension, setShareDimension] = useState<"module" | "model" | "purpose" | "type">("module");
  const [chartMetric, setChartMetric] = useState<ChartMetric>("cost");
  const [sortField, setSortField] = useState<SortField>("totalCostUsd");
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [showPricingTable, setShowPricingTable] = useState<boolean>(false);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [isClearing, setIsClearing] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const [summary, setSummary] = useState<CostDashboardSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setLedgerPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const buildQueryString = useCallback(
    (includePagination = true) => {
      const params = new URLSearchParams();
      params.set("range", range);
      if (range === "custom") {
        const sIso = localInputToIso(customStartInput);
        const eIso = localInputToIso(customEndInput);
        if (sIso) params.set("startTime", sIso);
        if (eIso) params.set("endTime", eIso);
      }
      if (ledgerTimePreset !== "range") {
        const bounds = resolveLedgerTimeBounds(
          ledgerTimePreset,
          ledgerCustomStart,
          ledgerCustomEnd,
        );
        if (bounds.startTime) params.set("ledgerStartTime", bounds.startTime);
        if (bounds.endTime) params.set("ledgerEndTime", bounds.endTime);
      }
      if (providerFilter !== "all") params.set("provider", providerFilter);
      if (moduleFilter !== "all") params.set("module", moduleFilter);
      if (modelFilter !== "all") params.set("model", modelFilter);
      if (typeFilter !== "all") params.set("callType", typeFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (includePagination) {
        params.set("limit", String(ledgerPageSize));
        params.set("offset", String((ledgerPage - 1) * ledgerPageSize));
      }
      return params.toString();
    },
    [
      range,
      customStartInput,
      customEndInput,
      ledgerTimePreset,
      ledgerCustomStart,
      ledgerCustomEnd,
      providerFilter,
      moduleFilter,
      modelFilter,
      typeFilter,
      statusFilter,
      debouncedSearch,
      ledgerPage,
      ledgerPageSize,
    ],
  );

  const fetchSummary = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else if (!summary) setLoading(true);
      setError(null);
      try {
        const qs = buildQueryString(true);
        const res = await apiFetch(`/api/admin/cost-dashboard/summary?${qs}`);
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload?.message || payload?.error || `HTTP ${res.status}`);
        }
        const data = (await res.json()) as CostDashboardSummary;
        setSummary(data);
        const totalEvents = data.totalLedgerEvents ?? data.totalFilteredEvents;
        const maxPage = Math.max(1, Math.ceil(totalEvents / ledgerPageSize));
        if (ledgerPage > maxPage) {
          setLedgerPage(maxPage);
        }
      } catch (err: any) {
        setError(err?.message || "Failed to load API cost telemetry.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildQueryString, ledgerPage, ledgerPageSize, summary],
  );

  useEffect(() => {
    void fetchSummary(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    range,
    customStartInput,
    customEndInput,
    ledgerTimePreset,
    ledgerCustomStart,
    ledgerCustomEnd,
    providerFilter,
    moduleFilter,
    modelFilter,
    typeFilter,
    statusFilter,
    debouncedSearch,
    ledgerPage,
    ledgerPageSize,
  ]);

  const hasActiveFilters =
    providerFilter !== "all" ||
    moduleFilter !== "all" ||
    modelFilter !== "all" ||
    typeFilter !== "all" ||
    statusFilter !== "all" ||
    ledgerTimePreset !== "range" ||
    debouncedSearch.length > 0;

  const resetAllFilters = () => {
    setProviderFilter("all");
    setModuleFilter("all");
    setModelFilter("all");
    setTypeFilter("all");
    setStatusFilter("all");
    setLedgerTimePreset("range");
    setSearchInput("");
    setDebouncedSearch("");
    setLedgerPage(1);
    setExpandedEventId(null);
  };

  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      const qs = buildQueryString(false);
      const res = await apiFetch(`/api/admin/cost-dashboard/export.csv?${qs}`);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `api-cost-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || "Could not export CSV.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleClearLedger = async () => {
    setIsClearing(true);
    try {
      const res = await apiFetch("/api/admin/cost-dashboard/clear", {
        method: "POST",
      });
      if (!res.ok) throw new Error(`Clear failed (${res.status})`);
      setConfirmClear(false);
      await fetchSummary(true);
    } catch (err: any) {
      setError(err?.message || "Could not clear ledger.");
    } finally {
      setIsClearing(false);
    }
  };

  const resolveNovelLabel = useCallback(
    (novelId: string | undefined): string => {
      if (!novelId) return "—";
      return novelTitleMap[novelId] || novelId;
    },
    [novelTitleMap],
  );

  const activeBreakdownRows = useMemo(() => {
    if (!summary) return [];
    let rows: CostBreakdownRow[];
    switch (breakdownTab) {
      case "purpose":
        rows = summary.byPurpose;
        break;
      case "model":
        rows = summary.byModel;
        break;
      case "type":
        rows = summary.byCallType;
        break;
      case "novel":
        rows = summary.byNovel.map((r) => ({
          ...r,
          label: resolveNovelLabel(r.key),
          sublabel: r.key,
        }));
        break;
      case "module":
      default:
        rows = summary.byModule;
        break;
    }
    const dir = sortAsc ? 1 : -1;
    return [...rows].sort((a, b) => (a[sortField] - b[sortField]) * dir);
  }, [summary, breakdownTab, sortField, sortAsc, resolveNovelLabel]);

  const shareRows = useMemo(() => {
    if (!summary) return [];
    const source =
      shareDimension === "model"
        ? summary.byModel
        : shareDimension === "purpose"
          ? summary.byPurpose
          : shareDimension === "type"
            ? summary.byCallType
            : summary.byModule;
    return source.slice(0, 7);
  }, [summary, shareDimension]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const applyBreakdownRowFilter = (row: CostBreakdownRow) => {
    setLedgerPage(1);
    if (breakdownTab === "module") {
      setModuleFilter(moduleFilter === row.key ? "all" : row.key);
    } else if (breakdownTab === "model") {
      setModelFilter(modelFilter === row.key ? "all" : row.key);
    } else if (breakdownTab === "type") {
      setTypeFilter(typeFilter === row.key ? "all" : row.key);
    } else if (breakdownTab === "purpose") {
      if (row.sublabel) setModuleFilter(row.sublabel);
      setSearchInput(row.label);
    } else if (breakdownTab === "novel") {
      setSearchInput(row.key);
    }
  };

  // Theme surface helpers (strict dual-theme parity)
  const panelSurface = isDarkMode
    ? "bg-[#141210] border border-[#2d261f]"
    : "light-vellum-card";
  const insetSurface = isDarkMode
    ? "bg-[#0e0c0a] border border-[#2a231c]"
    : "light-vellum-inset";
  const btnSecondary = isDarkMode
    ? "bg-[#1c1814] border border-[#352c23] text-[#e8dfd1] hover:bg-[#26201a] hover:border-[#4d3f31]"
    : "light-vellum-btn text-[#1b1109]";
  const selectClass = cn(
    "h-8 px-2.5 rounded-md text-xs font-sans border outline-none transition-colors cursor-pointer",
    isDarkMode
      ? "bg-[#141210] border-[#352c23] text-[#ece5da] hover:border-[#534435] focus:border-amber-500"
      : "bg-[#f1e4cc]/90 border-[#8f6d43]/55 text-[#1b1109] hover:border-[#6e4f2a] focus:border-[#8c5517]",
  );
  const mutedText = isDarkMode ? "text-[#a49684]" : "text-[#583e25]";
  const headingText = isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]";
  const hairline = isDarkMode ? "border-[#2a231c]" : "border-[#8f6d43]/30";
  const accentStroke = isDarkMode ? "#f59e0b" : "#8c5517";
  const accentFillStart = isDarkMode ? "rgba(245, 158, 11, 0.32)" : "rgba(154, 96, 33, 0.28)";
  const accentFillEnd = isDarkMode ? "rgba(245, 158, 11, 0.01)" : "rgba(154, 96, 33, 0.02)";

  const kpis = summary?.kpis;
  const storageBackends = useMemo(() => {
    if (!summary) return "";
    const parts: string[] = [];
    if (summary.storageInfo.postgres) parts.push("PostgreSQL");
    if (summary.storageInfo.s3Backup) parts.push("S3 Snapshot");
    if (summary.storageInfo.localFile) parts.push("Local Ledger");
    return parts.join(" + ");
  }, [summary]);

  return (
    <div className="space-y-6 font-sans">
      {/* Top Action & Timeframe Bar */}
      <div className="space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe Segmented Control */}
            <div
              className={cn("inline-flex items-center flex-wrap p-0.5 rounded-lg", insetSurface)}
              role="group"
              aria-label="Timeframe"
            >
              {(
                [
                  { id: "1h", label: "1 Hour" },
                  { id: "24h", label: "24 Hours" },
                  { id: "7d", label: "7 Days" },
                  { id: "30d", label: "30 Days" },
                  { id: "all", label: "All Time" },
                  { id: "custom", label: "Custom" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setRange(opt.id);
                    setLedgerPage(1);
                  }}
                  className={cn(
                    "px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                    range === opt.id
                      ? isDarkMode
                        ? "bg-[#2a231c] text-[#f5efe6] shadow-sm"
                        : "bg-[#f8efe0] text-[#1b1109] shadow-sm border border-[#8f6d43]/30"
                      : cn(mutedText, isDarkMode ? "hover:text-[#f5efe6]" : "hover:text-[#1b1109]"),
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {summary && (
              <span className={cn("text-xs tabular-nums", mutedText)}>
                {formatExactCount(summary.totalFilteredEvents)} of{" "}
                {formatExactCount(summary.totalStoredEvents)} calls
                {storageBackends ? ` · ${storageBackends}` : ""}
              </span>
            )}
          </div>

        {/* Utility Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPricingTable((prev) => !prev)}
            className={cn(
              "h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              btnSecondary,
            )}
          >
            <Info className="w-3.5 h-3.5" />
            <span>{showPricingTable ? "Hide Rates" : "Pricing Rates"}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={isExporting || !summary || summary.totalFilteredEvents === 0}
            className={cn(
              "h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
              btnSecondary,
            )}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExporting ? "Exporting..." : "Export CSV"}</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchSummary(true)}
            disabled={refreshing}
            className={cn(
              "h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              btnSecondary,
            )}
          >
            <RefreshCw className={cn("w-3.5 h-3.5", refreshing && "animate-spin")} />
            <span>Refresh</span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={!summary || summary.totalStoredEvents === 0}
              className={cn(
                "h-8 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                isDarkMode
                  ? "bg-transparent border border-[#3a2a26] text-red-300/90 hover:bg-red-950/40"
                  : "bg-transparent border border-red-800/35 text-red-900 hover:bg-red-900/10",
              )}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleClearLedger}
                disabled={isClearing}
                className="h-8 px-2.5 rounded-md text-xs font-medium bg-red-700 text-white hover:bg-red-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isClearing ? "Clearing..." : "Confirm Clear All"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className={cn(
                  "h-8 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer",
                  btnSecondary,
                )}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

        {range === "custom" && (
          <div className={cn("rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs", panelSurface)}>
            <span className={cn("inline-flex items-center gap-1.5 font-medium", headingText)}>
              <Clock className="w-3.5 h-3.5" />
              Custom Timeframe:
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span className={mutedText}>From</span>
              <input
                type="datetime-local"
                value={customStartInput}
                onChange={(e) => {
                  setCustomStartInput(e.target.value);
                  setLedgerPage(1);
                }}
                className={cn(
                  "h-7 px-2 rounded border text-xs font-mono outline-none",
                  isDarkMode
                    ? "bg-[#0e0c0a] border-[#352c23] text-[#ece5da] focus:border-amber-500"
                    : "bg-[#f1e4cc]/90 border-[#8f6d43]/55 text-[#1b1109] focus:border-[#8c5517]",
                )}
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className={mutedText}>To</span>
              <input
                type="datetime-local"
                value={customEndInput}
                onChange={(e) => {
                  setCustomEndInput(e.target.value);
                  setLedgerPage(1);
                }}
                className={cn(
                  "h-7 px-2 rounded border text-xs font-mono outline-none",
                  isDarkMode
                    ? "bg-[#0e0c0a] border-[#352c23] text-[#ece5da] focus:border-amber-500"
                    : "bg-[#f1e4cc]/90 border-[#8f6d43]/55 text-[#1b1109] focus:border-[#8c5517]",
                )}
              />
            </label>
          </div>
        )}
      </div>

      {/* Collapsible Transparent Pricing Reference */}
      {showPricingTable && summary && (
        <div className={cn("rounded-lg p-4", panelSurface)}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className={cn("text-sm font-semibold", headingText)}>
                Model Unit Pricing Reference (USD)
              </h3>
              <p className={cn("text-xs mt-0.5", mutedText)}>
                Thinking tokens are billed at each model&apos;s output rate. Search-grounded calls add{" "}
                <span className="font-mono tabular-nums">
                  {formatUsd(summary.searchGroundingPerCallUsd)}
                </span>{" "}
                per grounded request.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPricingTable(false)}
              aria-label="Close pricing reference"
              className={cn("p-1 rounded cursor-pointer", mutedText)}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className={cn("border-b text-left", hairline, mutedText)}>
                  <th className="py-2 pr-3 font-medium">Model</th>
                  <th className="py-2 pr-3 font-medium">Tier</th>
                  <th className="py-2 px-3 text-right font-medium">Input / 1M</th>
                  <th className="py-2 px-3 text-right font-medium">Cached / 1M</th>
                  <th className="py-2 px-3 text-right font-medium">Output / 1M</th>
                  <th className="py-2 pl-3 text-right font-medium">Media / Speech</th>
                </tr>
              </thead>
              <tbody>
                {summary.pricingCatalog.map((row) => {
                  const mediaUnit =
                    row.perImage > 0
                      ? `${formatUsd(row.perImage)} / img`
                      : row.perVideoSecond > 0
                        ? `${formatUsd(row.perVideoSecond)} / sec`
                        : row.per1KChars > 0
                          ? `${formatUsd(row.per1KChars)} / 1K ch`
                          : "—";
                  return (
                    <tr key={row.model} className={cn("border-b last:border-b-0", hairline)}>
                      <td className={cn("py-2 pr-3 font-mono", headingText)}>{row.model}</td>
                      <td className={cn("py-2 pr-3", mutedText)}>{row.tierLabel}</td>
                      <td className={cn("py-2 px-3 text-right font-mono tabular-nums", headingText)}>
                        {row.inputPer1M > 0 ? `$${row.inputPer1M.toFixed(2)}` : "—"}
                      </td>
                      <td className={cn("py-2 px-3 text-right font-mono tabular-nums", mutedText)}>
                        {row.cachedInputPer1M > 0 ? `$${row.cachedInputPer1M.toFixed(3)}` : "—"}
                      </td>
                      <td className={cn("py-2 px-3 text-right font-mono tabular-nums", headingText)}>
                        {row.outputPer1M > 0 ? `$${row.outputPer1M.toFixed(2)}` : "—"}
                      </td>
                      <td className={cn("py-2 pl-3 text-right font-mono tabular-nums", headingText)}>
                        {mediaUnit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div
          className={cn(
            "rounded-lg p-4 border flex items-center justify-between gap-3",
            isDarkMode
              ? "bg-red-950/30 border-red-900/60 text-red-200"
              : "bg-red-900/10 border-red-900/35 text-red-950",
          )}
        >
          <div className="flex items-center gap-2.5 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchSummary(true)}
            className={cn("px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer", btnSecondary)}
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton State */}
      {loading && !summary && (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={cn(
                  "h-24 rounded-lg",
                  isDarkMode ? "bg-[#1d1915]" : "bg-[#d8c3a0]/60",
                )}
              />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div
              className={cn(
                "lg:col-span-7 h-64 rounded-lg",
                isDarkMode ? "bg-[#1d1915]" : "bg-[#d8c3a0]/60",
              )}
            />
            <div
              className={cn(
                "lg:col-span-5 h-64 rounded-lg",
                isDarkMode ? "bg-[#1d1915]" : "bg-[#d8c3a0]/60",
              )}
            />
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loading && summary && summary.totalStoredEvents === 0 && (
        <div className={cn("rounded-lg p-8 sm:p-10 text-center", panelSurface)}>
          <h3 className={cn("text-lg font-serif font-bold", headingText)}>
            API Cost Tracking Is Active
          </h3>
          <p className={cn("text-sm mt-2 max-w-xl mx-auto leading-relaxed", mutedText)}>
            Every Gemini call (text, chat, image generation, cover animation, embeddings, search
            grounding) and ElevenLabs narration call is now automatically logged with exact token
            counts, thinking tokens, latency, module, purpose, and estimated USD spend. Trigger any
            AI feature, book import, or audio narration and click Refresh to inspect where cost
            concentrates.
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => void fetchSummary(true)}
              className={cn(
                "h-9 px-4 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer",
                isDarkMode
                  ? "bg-amber-600 text-white hover:bg-amber-500"
                  : "light-walnut-btn",
              )}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Check for New Activity</span>
            </button>
          </div>
        </div>
      )}

      {/* Populated Dashboard */}
      {summary && kpis && summary.totalStoredEvents > 0 && (
        <>
          {/* Focal Anchor: Greatest Cost Driver Summary */}
          {summary.topCostDriver && (
            <div className={cn("rounded-lg p-4 sm:p-5", panelSurface)}>
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className={cn("text-xs font-medium", mutedText)}>
                    Greatest Cost Driver (
                    {range === "all"
                      ? "All Time"
                      : range === "custom"
                        ? "Custom Range"
                        : `Last ${range}`}
                    )
                  </div>
                  <div className={cn("text-base sm:text-lg font-serif font-bold leading-snug", headingText)}>
                    <span>{summary.topCostDriver.module}</span>
                    <span className={cn("mx-2 font-normal", mutedText)}>·</span>
                    <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                      {formatUsd(summary.topCostDriver.moduleCostUsd)}
                    </span>
                    <span className={cn("ml-2 text-sm font-mono tabular-nums font-normal", mutedText)}>
                      ({summary.topCostDriver.moduleSharePct.toFixed(1)}% of spend)
                    </span>
                  </div>
                  <div className={cn("text-xs flex flex-wrap items-center gap-x-2 gap-y-1", mutedText)}>
                    <span>
                      Top purpose:{" "}
                      <strong className={headingText}>{summary.topCostDriver.purpose}</strong>{" "}
                      <span className="font-mono tabular-nums">
                        ({formatUsd(summary.topCostDriver.purposeCostUsd)} ·{" "}
                        {summary.topCostDriver.purposeSharePct.toFixed(1)}%)
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Top model:{" "}
                      <strong className={cn("font-mono", headingText)}>
                        {summary.topCostDriver.model}
                      </strong>{" "}
                      <span className="font-mono tabular-nums">
                        ({formatUsd(summary.topCostDriver.modelCostUsd)} ·{" "}
                        {summary.topCostDriver.modelSharePct.toFixed(1)}%)
                      </span>
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setModuleFilter(
                        moduleFilter === summary.topCostDriver!.module
                          ? "all"
                          : summary.topCostDriver!.module,
                      )
                    }
                    className={cn(
                      "h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
                      moduleFilter === summary.topCostDriver.module
                        ? isDarkMode
                          ? "bg-amber-600 text-white"
                          : "light-bronze-btn"
                        : btnSecondary,
                    )}
                  >
                    {moduleFilter === summary.topCostDriver.module
                      ? "Showing Top Module"
                      : "Isolate Top Module"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 4-Column KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* KPI 1: Total Spend */}
            <div className={cn("rounded-lg p-4", panelSurface)}>
              <div className={cn("text-xs font-medium", mutedText)}>Estimated API Spend</div>
              <div className={cn("text-2xl font-mono font-bold tabular-nums mt-1", headingText)}>
                {formatUsd(kpis.totalCostUsd)}
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-2 flex flex-wrap gap-x-2", mutedText)}>
                <span>Tokens {formatUsd(kpis.tokenCostUsd, true)}</span>
                <span aria-hidden="true">·</span>
                <span>Media {formatUsd(kpis.mediaCostUsd, true)}</span>
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-0.5", mutedText)}>
                Avg {formatUsd(kpis.avgCostPerCallUsd)} / call
              </div>
            </div>

            {/* KPI 2: Total Tokens */}
            <div className={cn("rounded-lg p-4", panelSurface)}>
              <div className={cn("text-xs font-medium", mutedText)}>Total Tokens Accounted</div>
              <div className={cn("text-2xl font-mono font-bold tabular-nums mt-1", headingText)}>
                {formatCompactCount(kpis.totalTokens)}
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-2 flex flex-wrap gap-x-2", mutedText)}>
                <span>In {formatCompactCount(kpis.inputTokens)}</span>
                <span aria-hidden="true">·</span>
                <span>Out {formatCompactCount(kpis.outputTokens)}</span>
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-0.5 flex flex-wrap gap-x-2", mutedText)}>
                <span>Think {formatCompactCount(kpis.thinkingTokens)}</span>
                <span aria-hidden="true">·</span>
                <span>Cached {formatCompactCount(kpis.cachedInputTokens)}</span>
              </div>
            </div>

            {/* KPI 3: API Calls */}
            <div className={cn("rounded-lg p-4", panelSurface)}>
              <div className={cn("text-xs font-medium", mutedText)}>API Calls Recorded</div>
              <div className={cn("text-2xl font-mono font-bold tabular-nums mt-1", headingText)}>
                {formatExactCount(kpis.totalCalls)}
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-2 flex flex-wrap gap-x-2", mutedText)}>
                <span className={kpis.successRatePct >= 95 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                  {kpis.successRatePct.toFixed(1)}% OK
                </span>
                <span aria-hidden="true">·</span>
                <span>Avg {formatDuration(kpis.avgDurationMs)}</span>
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-0.5", kpis.errorCalls > 0 ? "text-red-600 dark:text-red-400" : mutedText)}>
                {formatExactCount(kpis.errorCalls)} failed calls
              </div>
            </div>

            {/* KPI 4: Media, Speech & Grounding */}
            <div className={cn("rounded-lg p-4", panelSurface)}>
              <div className={cn("text-xs font-medium", mutedText)}>Media, Speech & Grounding</div>
              <div className={cn("text-2xl font-mono font-bold tabular-nums mt-1", headingText)}>
                {formatExactCount(kpis.totalImages)}{" "}
                <span className={cn("text-sm font-sans font-normal", mutedText)}>images</span>
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-2 flex flex-wrap gap-x-2", mutedText)}>
                <span>{kpis.totalVideoSeconds}s video</span>
                <span aria-hidden="true">·</span>
                <span>{formatCompactCount(kpis.totalTtsChars)} TTS ch</span>
              </div>
              <div className={cn("text-[11px] font-mono tabular-nums mt-0.5", mutedText)}>
                {formatExactCount(kpis.searchGroundedCalls)} search-grounded calls
              </div>
            </div>
          </div>

          {/* 2-Column Visual Analytics: Trend Over Time + Ranked Cost Share */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Spend & Token Trend Chart */}
            <div className={cn("lg:col-span-7 rounded-lg p-4 flex flex-col", panelSurface)}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h3 className={cn("text-sm font-semibold", headingText)}>
                    {chartMetric === "cost" ? "Spend Over Time" : "Token Volume Over Time"}
                  </h3>
                  <p className={cn("text-xs", mutedText)}>
                    {range === "1h"
                      ? "5-minute buckets"
                      : range === "24h"
                        ? "Hourly buckets"
                        : range === "custom"
                          ? "Adaptive time buckets"
                          : "Daily buckets"}{" "}
                    across filtered calls
                  </p>
                </div>
                <div className={cn("inline-flex p-0.5 rounded-md", insetSurface)}>
                  <button
                    type="button"
                    onClick={() => setChartMetric("cost")}
                    className={cn(
                      "px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap",
                      chartMetric === "cost"
                        ? isDarkMode
                          ? "bg-[#2a231c] text-[#f5efe6]"
                          : "bg-[#f8efe0] text-[#1b1109] shadow-sm"
                        : mutedText,
                    )}
                  >
                    Spend ($)
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMetric("tokens")}
                    className={cn(
                      "px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap",
                      chartMetric === "tokens"
                        ? isDarkMode
                          ? "bg-[#2a231c] text-[#f5efe6]"
                          : "bg-[#f8efe0] text-[#1b1109] shadow-sm"
                        : mutedText,
                    )}
                  >
                    Tokens
                  </button>
                </div>
              </div>

              <div className="w-full h-[230px] flex-1 min-h-[210px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={summary.costOverTime}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="apiCostTrendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={accentStroke} stopOpacity={0.32} />
                        <stop offset="95%" stopColor={accentStroke} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={isDarkMode ? "rgba(255,255,255,0.07)" : "rgba(92,64,34,0.14)"}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{
                        fontSize: 11,
                        fill: isDarkMode ? "#a49684" : "#583e25",
                      }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={22}
                    />
                    <YAxis
                      tick={{
                        fontSize: 11,
                        fill: isDarkMode ? "#a49684" : "#583e25",
                      }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                      tickFormatter={(v) =>
                        chartMetric === "cost"
                          ? formatUsd(Number(v), true)
                          : formatCompactCount(Number(v))
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDarkMode ? "#1c1814" : "#f5ead6",
                        borderColor: isDarkMode ? "#3b3025" : "#8f6d43",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: isDarkMode ? "#f5efe6" : "#1b1109",
                      }}
                      formatter={(value: unknown) => {
                        const num = Number(value) || 0;
                        return chartMetric === "cost"
                          ? [formatUsd(num), "Estimated Cost"]
                          : [formatExactCount(num), "Total Tokens"];
                      }}
                      labelFormatter={(label, payload) => {
                        const item = payload?.[0]?.payload as CostTimeBucket | undefined;
                        if (!item) return String(label);
                        return `${label} · ${item.calls} calls · ${formatUsd(item.costUsd)} · ${formatCompactCount(item.tokens)} tok`;
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric === "cost" ? "costUsd" : "tokens"}
                      stroke={accentStroke}
                      strokeWidth={2}
                      fill="url(#apiCostTrendGrad)"
                      fillOpacity={1}
                      activeDot={{ r: 4, fill: accentStroke, strokeWidth: 0 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {/* Keep lint happy for gradient variables */}
              <span className="sr-only" data-grad={`${accentFillStart}:${accentFillEnd}`} />
            </div>

            {/* Cost Concentration Ranked Bars */}
            <div className={cn("lg:col-span-5 rounded-lg p-4 flex flex-col", panelSurface)}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className={cn("text-sm font-semibold", headingText)}>Cost Concentration</h3>
                <div className={cn("inline-flex p-0.5 rounded-md", insetSurface)}>
                  {(
                    [
                      { id: "module", label: "Module" },
                      { id: "model", label: "Model" },
                      { id: "purpose", label: "Purpose" },
                      { id: "type", label: "Type" },
                    ] as const
                  ).map((dim) => (
                    <button
                      key={dim.id}
                      type="button"
                      onClick={() => setShareDimension(dim.id)}
                      className={cn(
                        "px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap",
                        shareDimension === dim.id
                          ? isDarkMode
                            ? "bg-[#2a231c] text-[#f5efe6]"
                            : "bg-[#f8efe0] text-[#1b1109] shadow-sm"
                          : mutedText,
                      )}
                    >
                      {dim.label}
                    </button>
                  ))}
                </div>
              </div>

              {shareRows.length === 0 ? (
                <div className={cn("flex-1 flex items-center justify-center text-xs py-10", mutedText)}>
                  No calls match current filters.
                </div>
              ) : (
                <div className="space-y-3 flex-1">
                  {shareRows.map((row) => {
                    const widthPct = Math.max(2, Math.min(100, row.costSharePct));
                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => {
                          if (shareDimension === "module") {
                            setModuleFilter(moduleFilter === row.key ? "all" : row.key);
                          } else if (shareDimension === "model") {
                            setModelFilter(modelFilter === row.key ? "all" : row.key);
                          } else if (shareDimension === "type") {
                            setTypeFilter(typeFilter === row.key ? "all" : row.key);
                          } else {
                            setSearchInput(row.label);
                          }
                        }}
                        className="w-full text-left group cursor-pointer focus-visible:outline-none"
                        title="Click to filter dashboard by this item"
                      >
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span
                            className={cn(
                              "font-medium truncate group-hover:underline",
                              shareDimension === "model" && "font-mono text-[11px]",
                              headingText,
                            )}
                          >
                            {row.label}
                          </span>
                          <span className="font-mono tabular-nums shrink-0 flex items-center gap-2">
                            <span className={mutedText}>
                              {row.calls} calls · {row.costSharePct.toFixed(1)}%
                            </span>
                            <span className={cn("font-semibold", headingText)}>
                              {formatUsd(row.totalCostUsd)}
                            </span>
                          </span>
                        </div>
                        <div
                          className={cn(
                            "h-1.5 w-full rounded-full mt-1.5 overflow-hidden",
                            isDarkMode ? "bg-[#251f19]" : "bg-[#bfa47c]/50",
                          )}
                        >
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              isDarkMode
                                ? "bg-gradient-to-r from-amber-600 to-amber-400"
                                : "bg-gradient-to-r from-[#7a4813] to-[#b57a2f]",
                            )}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Granular Breakdown Matrix (By Module / Purpose / Model / Type / Book) */}
          <div className={cn("rounded-lg overflow-hidden", panelSurface)}>
            <div
              className={cn(
                "px-4 py-3 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2",
                hairline,
              )}
            >
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "module", label: "By Module", count: summary.byModule.length },
                    { id: "purpose", label: "By Purpose", count: summary.byPurpose.length },
                    { id: "model", label: "By Model", count: summary.byModel.length },
                    { id: "type", label: "By Type", count: summary.byCallType.length },
                    { id: "novel", label: "By Book", count: summary.byNovel.length },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBreakdownTab(t.id)}
                    className={cn(
                      "px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                      breakdownTab === t.id
                        ? isDarkMode
                          ? "bg-[#2a231c] text-[#f5efe6]"
                          : "bg-[#f8efe0] text-[#1b1109] shadow-sm border border-[#8f6d43]/30"
                        : cn(mutedText, isDarkMode ? "hover:text-[#f5efe6]" : "hover:text-[#1b1109]"),
                    )}
                  >
                    {t.label}{" "}
                    <span className="font-mono tabular-nums opacity-70">({t.count})</span>
                  </button>
                ))}
              </div>
              <span className={cn("text-xs", mutedText)}>
                Click any row to filter calls below
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className={cn("border-b text-left", hairline, mutedText)}>
                    <th className="py-2.5 pl-4 pr-3 font-medium">
                      {breakdownTab === "module"
                        ? "Module"
                        : breakdownTab === "purpose"
                          ? "Purpose"
                          : breakdownTab === "model"
                            ? "Model"
                            : breakdownTab === "type"
                              ? "Call Type"
                              : "Book"}
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("calls")}
                        className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        Calls
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium">Input</th>
                    <th className="py-2.5 px-2.5 text-right font-medium">Output</th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("thinkingTokens")}
                        className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        Thinking
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("totalTokens")}
                        className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        Total Tokens
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="py-2.5 px-2.5 text-right font-medium">Media</th>
                    <th className="py-2.5 px-2.5 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("avgCostPerCallUsd")}
                        className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        Avg / Call
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                    <th className="py-2.5 pl-2.5 pr-4 text-right font-medium">
                      <button
                        type="button"
                        onClick={() => toggleSort("totalCostUsd")}
                        className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        Est. Cost
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeBreakdownRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className={cn("py-8 text-center text-xs", mutedText)}>
                        No records in this breakdown for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    activeBreakdownRows.map((row) => (
                      <tr
                        key={row.key}
                        onClick={() => applyBreakdownRowFilter(row)}
                        className={cn(
                          "border-b last:border-b-0 transition-colors cursor-pointer",
                          hairline,
                          isDarkMode ? "hover:bg-[#1f1a15]" : "hover:bg-[#e5d2b2]/55",
                        )}
                      >
                        <td className="py-2.5 pl-4 pr-3 max-w-[260px]">
                          <div
                            className={cn(
                              "font-medium truncate",
                              breakdownTab === "model" && "font-mono text-[11px]",
                              headingText,
                            )}
                          >
                            {row.label}
                          </div>
                          {row.sublabel && (
                            <div className={cn("text-[11px] truncate", mutedText)}>
                              {row.sublabel}
                            </div>
                          )}
                        </td>
                        <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums", headingText)}>
                          {formatExactCount(row.calls)}
                          {row.errorCalls > 0 && (
                            <span className="ml-1 text-[10px] text-red-500">
                              ({row.errorCalls} err)
                            </span>
                          )}
                        </td>
                        <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums", mutedText)}>
                          {formatCompactCount(row.inputTokens)}
                        </td>
                        <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums", mutedText)}>
                          {formatCompactCount(row.outputTokens)}
                        </td>
                        <td
                          className={cn(
                            "py-2.5 px-2.5 text-right font-mono tabular-nums",
                            row.thinkingTokens > 0
                              ? "text-amber-600 dark:text-amber-400"
                              : mutedText,
                          )}
                        >
                          {formatCompactCount(row.thinkingTokens)}
                        </td>
                        <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums font-medium", headingText)}>
                          {formatCompactCount(row.totalTokens)}
                        </td>
                        <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap", mutedText)}>
                          {formatMediaSummary(row)}
                        </td>
                        <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums", mutedText)}>
                          {formatUsd(row.avgCostPerCallUsd)}
                        </td>
                        <td className="py-2.5 pl-2.5 pr-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className={cn("font-semibold", headingText)}>
                            {formatUsd(row.totalCostUsd)}
                          </span>
                          <span className={cn("ml-1.5 text-[11px]", mutedText)}>
                            {row.costSharePct.toFixed(1)}%
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Filterable Recent API Call Ledger */}
          <div className={cn("rounded-lg overflow-hidden", panelSurface)}>
            <div className={cn("px-4 py-3 border-b space-y-3", hairline)}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className={cn("text-sm font-semibold", headingText)}>API Call Ledger</h3>
                  <p className={cn("text-xs", mutedText)}>
                    Chronological log of every tracked call — click any row for full token and cost breakdown
                  </p>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className={cn(
                      "h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer",
                      btnSecondary,
                    )}
                  >
                    <X className="w-3 h-3" />
                    <span>Reset Filters</span>
                  </button>
                )}
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search
                    className={cn(
                      "w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none",
                      mutedText,
                    )}
                  />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search module, purpose, model, book, or route..."
                    aria-label="Search API calls"
                    className={cn(
                      "w-full h-8 pl-8 pr-7 rounded-md text-xs border outline-none transition-colors",
                      isDarkMode
                        ? "bg-[#0e0c0a] border-[#352c23] text-[#ece5da] placeholder:text-[#7c6f60] focus:border-amber-500"
                        : "light-vellum-inset text-[#1b1109] placeholder:text-[#664b31] focus:border-[#8c5517]",
                    )}
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput("");
                        setLedgerPage(1);
                      }}
                      aria-label="Clear search"
                      className={cn(
                        "absolute right-2 top-1/2 -translate-y-1/2 p-0.5 cursor-pointer",
                        mutedText,
                      )}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Filter className={cn("w-3.5 h-3.5 hidden sm:block", mutedText)} />
                  <select
                    aria-label="Filter ledger by time"
                    value={ledgerTimePreset}
                    onChange={(e) => {
                      setLedgerTimePreset(e.target.value as LedgerTimePreset);
                      setLedgerPage(1);
                      setExpandedEventId(null);
                    }}
                    className={selectClass}
                  >
                    <option value="range">Time: Match Top Range</option>
                    <option value="15m">Time: Last 15 min</option>
                    <option value="1h">Time: Last 1 hour</option>
                    <option value="6h">Time: Last 6 hours</option>
                    <option value="today">Time: Today</option>
                    <option value="yesterday">Time: Yesterday</option>
                    <option value="24h">Time: Last 24 hours</option>
                    <option value="7d">Time: Last 7 days</option>
                    <option value="all">Time: All time</option>
                    <option value="custom">Time: Custom range...</option>
                  </select>

                  <select
                    aria-label="Filter by module"
                    value={moduleFilter}
                    onChange={(e) => {
                      setModuleFilter(e.target.value);
                      setLedgerPage(1);
                      setExpandedEventId(null);
                    }}
                    className={selectClass}
                  >
                    <option value="all">All Modules</option>
                    {summary.facets.modules.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by model"
                    value={modelFilter}
                    onChange={(e) => {
                      setModelFilter(e.target.value);
                      setLedgerPage(1);
                      setExpandedEventId(null);
                    }}
                    className={selectClass}
                  >
                    <option value="all">All Models</option>
                    {summary.facets.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by call type"
                    value={typeFilter}
                    onChange={(e) => {
                      setTypeFilter(e.target.value);
                      setLedgerPage(1);
                      setExpandedEventId(null);
                    }}
                    className={selectClass}
                  >
                    <option value="all">All Types</option>
                    {summary.facets.callTypes.map((t) => (
                      <option key={t} value={t}>
                        {CALL_TYPE_DISPLAY[t] || t}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by provider"
                    value={providerFilter}
                    onChange={(e) => {
                      setProviderFilter(e.target.value);
                      setLedgerPage(1);
                      setExpandedEventId(null);
                    }}
                    className={selectClass}
                  >
                    <option value="all">All Providers</option>
                    {summary.facets.providers.map((p) => (
                      <option key={p} value={p}>
                        {p === "gemini"
                          ? "Gemini"
                          : p === "cloudflare"
                            ? "Cloudflare"
                            : p === "meta"
                              ? "Meta Muse"
                              : p === "openai"
                                ? "OpenAI"
                                : "ElevenLabs"}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setLedgerPage(1);
                      setExpandedEventId(null);
                    }}
                    className={selectClass}
                  >
                    <option value="all">All Status</option>
                    <option value="success">Success</option>
                    <option value="error">Errors</option>
                  </select>
                </div>
              </div>

              {ledgerTimePreset === "custom" && (
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                  <span className={cn("inline-flex items-center gap-1.5 font-medium", headingText)}>
                    <Clock className="w-3.5 h-3.5" />
                    Ledger Window:
                  </span>
                  <label className="inline-flex items-center gap-1.5">
                    <span className={mutedText}>From</span>
                    <input
                      type="datetime-local"
                      value={ledgerCustomStart}
                      onChange={(e) => {
                        setLedgerCustomStart(e.target.value);
                        setLedgerPage(1);
                      }}
                      className={cn(
                        "h-7 px-2 rounded border text-xs font-mono outline-none",
                        isDarkMode
                          ? "bg-[#0e0c0a] border-[#352c23] text-[#ece5da] focus:border-amber-500"
                          : "bg-[#f1e4cc]/90 border-[#8f6d43]/55 text-[#1b1109] focus:border-[#8c5517]",
                      )}
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span className={mutedText}>To</span>
                    <input
                      type="datetime-local"
                      value={ledgerCustomEnd}
                      onChange={(e) => {
                        setLedgerCustomEnd(e.target.value);
                        setLedgerPage(1);
                      }}
                      className={cn(
                        "h-7 px-2 rounded border text-xs font-mono outline-none",
                        isDarkMode
                          ? "bg-[#0e0c0a] border-[#352c23] text-[#ece5da] focus:border-amber-500"
                          : "bg-[#f1e4cc]/90 border-[#8f6d43]/55 text-[#1b1109] focus:border-[#8c5517]",
                      )}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Call Ledger Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className={cn("border-b text-left", hairline, mutedText)}>
                    <th className="py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">When</th>
                    <th className="py-2.5 px-2.5 font-medium">Module & Purpose</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Type</th>
                    <th className="py-2.5 px-2.5 font-medium whitespace-nowrap">Model</th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">In / Out / Think</th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">Total Tok</th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">Media</th>
                    <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">Latency</th>
                    <th className="py-2.5 pl-2.5 pr-4 text-right font-medium whitespace-nowrap">Est. Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.recentEvents.length === 0 ? (
                    <tr>
                      <td colSpan={9} className={cn("py-10 text-center text-xs", mutedText)}>
                        No API calls match your active filters.
                      </td>
                    </tr>
                  ) : (
                    summary.recentEvents.map((ev) => {
                      const isExpanded = expandedEventId === ev.id;
                      return (
                        <React.Fragment key={ev.id}>
                          <tr
                            onClick={() =>
                              setExpandedEventId(isExpanded ? null : ev.id)
                            }
                            className={cn(
                              "border-b transition-colors cursor-pointer",
                              hairline,
                              isExpanded
                                ? isDarkMode
                                  ? "bg-[#1e1914]"
                                  : "bg-[#e5d2b2]/70"
                                : isDarkMode
                                  ? "hover:bg-[#1a1612]"
                                  : "hover:bg-[#e5d2b2]/40",
                            )}
                          >
                            <td className={cn("py-2.5 pl-4 pr-2 font-mono tabular-nums whitespace-nowrap", mutedText)}>
                              <span className="inline-flex items-center gap-1">
                                {isExpanded ? (
                                  <ChevronDown className="w-3 h-3 shrink-0" />
                                ) : (
                                  <ChevronRight className="w-3 h-3 shrink-0" />
                                )}
                                {formatTimestamp(ev.timestamp)}
                              </span>
                            </td>
                            <td className="py-2.5 px-2.5 max-w-[260px]">
                              <div className={cn("font-medium truncate", headingText)}>
                                {ev.module}
                                {ev.status === "error" && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-red-500">
                                    ERROR
                                  </span>
                                )}
                              </div>
                              <div className={cn("text-[11px] truncate", mutedText)}>
                                {ev.purpose}
                                {ev.novelId ? ` · ${resolveNovelLabel(ev.novelId)}` : ""}
                              </div>
                            </td>
                            <td className={cn("py-2.5 px-2.5 whitespace-nowrap", mutedText)}>
                              {CALL_TYPE_DISPLAY[ev.callType] || ev.callType}
                            </td>
                            <td className={cn("py-2.5 px-2.5 font-mono text-[11px] whitespace-nowrap", headingText)}>
                              {ev.model}
                            </td>
                            <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap", mutedText)}>
                              {formatCompactCount(ev.inputTokens)} / {formatCompactCount(ev.outputTokens)}
                              {ev.thinkingTokens > 0 ? (
                                <span className="text-amber-600 dark:text-amber-400">
                                  {" "}
                                  / {formatCompactCount(ev.thinkingTokens)}
                                </span>
                              ) : (
                                " / 0"
                              )}
                            </td>
                            <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums font-medium whitespace-nowrap", headingText)}>
                              {formatCompactCount(ev.totalTokens)}
                            </td>
                            <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap", mutedText)}>
                              {formatMediaSummary(ev)}
                            </td>
                            <td className={cn("py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap", mutedText)}>
                              {formatDuration(ev.durationMs)}
                            </td>
                            <td className={cn("py-2.5 pl-2.5 pr-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap", headingText)}>
                              {formatUsd(ev.totalCostUsd)}
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr className={cn("border-b", hairline, isDarkMode ? "bg-[#110f0d]" : "bg-[#ecddc2]/65")}>
                              <td colSpan={9} className="px-6 py-3">
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                                  <div>
                                    <div className={cn("font-medium mb-1", mutedText)}>Exact Token Counts</div>
                                    <div className={cn("font-mono tabular-nums space-y-0.5", headingText)}>
                                      <div>Input: {formatExactCount(ev.inputTokens)}</div>
                                      <div>Cached Input: {formatExactCount(ev.cachedInputTokens)}</div>
                                      <div>Output: {formatExactCount(ev.outputTokens)}</div>
                                      <div>Thinking: {formatExactCount(ev.thinkingTokens)}</div>
                                      {ev.toolPromptTokens > 0 && (
                                        <div>Tool Prompt: {formatExactCount(ev.toolPromptTokens)}</div>
                                      )}
                                      <div className={mutedText}>
                                        Source: {ev.tokenSource === "api" ? "API Usage Metadata" : "Character Estimate"}
                                      </div>
                                    </div>
                                  </div>

                                  <div>
                                    <div className={cn("font-medium mb-1", mutedText)}>Cost Breakdown (USD)</div>
                                    <div className={cn("font-mono tabular-nums space-y-0.5", headingText)}>
                                      <div>Input: {formatUsd(ev.inputCostUsd)}</div>
                                      <div>Cached: {formatUsd(ev.cachedInputCostUsd)}</div>
                                      <div>Output: {formatUsd(ev.outputCostUsd)}</div>
                                      <div>Thinking: {formatUsd(ev.thinkingCostUsd)}</div>
                                      <div>Media / Grounding: {formatUsd(ev.mediaCostUsd)}</div>
                                      <div className="font-semibold pt-0.5">
                                        Total: {formatUsd(ev.totalCostUsd)}
                                      </div>
                                    </div>
                                  </div>

                                  <div>
                                    <div className={cn("font-medium mb-1", mutedText)}>Request Context</div>
                                    <div className={cn("space-y-0.5 break-all", headingText)}>
                                      <div>Provider: {ev.provider}</div>
                                      <div>Route: <span className="font-mono">{ev.route || "background / cli"}</span></div>
                                      <div>Book: {resolveNovelLabel(ev.novelId)}</div>
                                      <div>Actor: {ev.userEmail || "server"}</div>
                                    </div>
                                  </div>

                                  <div>
                                    <div className={cn("font-medium mb-1", mutedText)}>Execution Details</div>
                                    <div className={cn("space-y-0.5", headingText)}>
                                      <div>Timestamp: <span className="font-mono">{ev.timestamp}</span></div>
                                      <div>Latency: <span className="font-mono tabular-nums">{ev.durationMs}ms</span></div>
                                      <div>Status: {ev.status}</div>
                                      {ev.errorMessage && (
                                        <div className="text-red-500 break-words mt-1">
                                          {ev.errorMessage}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {(() => {
              const totalLedger = summary.totalLedgerEvents ?? summary.totalFilteredEvents;
              const effectiveOffset = summary.ledgerOffset ?? (ledgerPage - 1) * ledgerPageSize;
              const effectiveLimit = summary.ledgerLimit ?? ledgerPageSize;
              const totalPages = Math.max(1, Math.ceil(totalLedger / effectiveLimit));
              const currentPage = Math.min(totalPages, Math.floor(effectiveOffset / effectiveLimit) + 1);
              const startRow = totalLedger === 0 ? 0 : effectiveOffset + 1;
              const endRow = Math.min(totalLedger, effectiveOffset + summary.recentEvents.length);
              const pageItems = buildPaginationItems(currentPage, totalPages);

              const goToPage = (nextPage: number) => {
                const clamped = Math.max(1, Math.min(totalPages, nextPage));
                setLedgerPage(clamped);
                setExpandedEventId(null);
              };

              return (
                <div
                  className={cn(
                    "px-4 py-3 border-t flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs",
                    hairline,
                  )}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cn("font-mono tabular-nums", mutedText)}>
                      {totalLedger === 0
                        ? "0 matching calls"
                        : `Showing ${formatExactCount(startRow)}–${formatExactCount(endRow)} of ${formatExactCount(totalLedger)} calls`}
                    </span>
                    <label className="inline-flex items-center gap-1.5">
                      <span className={mutedText}>Rows:</span>
                      <select
                        aria-label="Rows per page"
                        value={ledgerPageSize}
                        onChange={(e) => {
                          setLedgerPageSize(Number(e.target.value));
                          setLedgerPage(1);
                          setExpandedEventId(null);
                        }}
                        className={cn(selectClass, "h-7 px-2")}
                      >
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                        <option value={250}>250</option>
                      </select>
                    </label>
                  </div>

                  {totalLedger > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => goToPage(1)}
                        disabled={currentPage <= 1}
                        aria-label="First page"
                        className={cn(
                          "h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                          btnSecondary,
                        )}
                      >
                        <ChevronsLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => goToPage(currentPage - 1)}
                        disabled={currentPage <= 1}
                        aria-label="Previous page"
                        className={cn(
                          "h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                          btnSecondary,
                        )}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Prev</span>
                      </button>

                      {pageItems.map((item, idx) =>
                        item === "ellipsis" ? (
                          <span
                            key={`ellipsis-${idx}`}
                            className={cn("px-1.5 font-mono select-none", mutedText)}
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={item}
                            type="button"
                            onClick={() => goToPage(item)}
                            aria-current={item === currentPage ? "page" : undefined}
                            className={cn(
                              "h-7 min-w-[28px] px-2 inline-flex items-center justify-center rounded-md border text-xs font-mono tabular-nums transition-colors cursor-pointer",
                              item === currentPage
                                ? isDarkMode
                                  ? "bg-amber-600 border-amber-500 text-white font-semibold"
                                  : "light-bronze-btn font-semibold"
                                : btnSecondary,
                            )}
                          >
                            {item}
                          </button>
                        ),
                      )}

                      <button
                        type="button"
                        onClick={() => goToPage(currentPage + 1)}
                        disabled={currentPage >= totalPages}
                        aria-label="Next page"
                        className={cn(
                          "h-7 px-2 inline-flex items-center gap-1 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                          btnSecondary,
                        )}
                      >
                        <span className="hidden sm:inline">Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => goToPage(totalPages)}
                        disabled={currentPage >= totalPages}
                        aria-label="Last page"
                        className={cn(
                          "h-7 w-7 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                          btnSecondary,
                        )}
                      >
                        <ChevronsRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </>
      )}
    </div>
  );
}
