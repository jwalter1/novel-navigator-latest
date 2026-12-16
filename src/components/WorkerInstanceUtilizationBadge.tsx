import React, { useState } from "react";
import { ChevronDown, ChevronUp, Cpu, Loader2, RefreshCw, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  activateHeadlessImportWorkers,
  fetchHeadlessImportStatus,
  formatShortInstanceId,
  summarizeWorkerInstanceUtilization,
  warmupHeadlessImportWorkers,
  type HeadlessWorkerStatusResponseDto,
} from "../services/importService";

interface WorkerInstanceUtilizationBadgeProps {
  status?: HeadlessWorkerStatusResponseDto | null;
  isDarkMode?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  className?: string;
}

export function buildWorkerUtilizationTooltip(
  status?: HeadlessWorkerStatusResponseDto | null,
): string {
  const summary = summarizeWorkerInstanceUtilization(status);
  if (summary.totalInstances <= 0) {
    return "No worker instances reported yet";
  }
  const header = `${summary.activeInstances} active · ${summary.idleInstances} ready & waiting (${summary.totalInstances} total online · ${summary.totalActiveSlots}/${summary.totalCapacitySlots} book slots used)${
    summary.distributedMode ? " · Distributed mode" : " · Single-instance mode"
  }`;
  if (summary.workers.length === 0) return header;
  const lines = summary.workers.map((w) => {
    const isBusy = (w.activeSlots || 0) > 0 || w.status === "busy";
    const hostSuffix =
      w.hostname && w.hostname !== w.instanceId ? ` (${w.hostname})` : "";
    const selfTag =
      summary.servingInstanceId && w.instanceId === summary.servingInstanceId
        ? " [connected]"
        : "";
    return `• ${w.instanceId}${hostSuffix}${selfTag}: ${w.activeSlots}/${w.maxSlots} slots (${
      isBusy ? "active" : "ready & waiting"
    })`;
  });
  return [header, ...lines].join("\n");
}

export const WorkerInstanceUtilizationBadge: React.FC<WorkerInstanceUtilizationBadgeProps> = ({
  status,
  isDarkMode = true,
  expanded = false,
  onToggleExpand,
  className,
}) => {
  const summary = summarizeWorkerInstanceUtilization(status);
  if (summary.totalInstances <= 0) return null;

  const isUtilized = summary.activeInstances > 0;
  const tooltip = buildWorkerUtilizationTooltip(status);
  const label = `${summary.activeInstances} active · ${summary.idleInstances} ready`;

  const toneClass = isUtilized
    ? isDarkMode
      ? "bg-emerald-950/50 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/75"
      : "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
    : isDarkMode
      ? "bg-[#231e19] border-[#352e27] text-[#b8afa2] hover:bg-[#2a241e]"
      : "bg-[#f3efe7] border-[#ddd5c8] text-[#5a5248] hover:bg-[#eae2d4]";

  const content = (
    <>
      <Cpu className="w-3 h-3 shrink-0" />
      <span className="tabular-nums">{label}</span>
      {onToggleExpand &&
        (expanded ? (
          <ChevronUp className="w-3 h-3 shrink-0 opacity-75" />
        ) : (
          <ChevronDown className="w-3 h-3 shrink-0 opacity-75" />
        ))}
    </>
  );

  if (onToggleExpand) {
    return (
      <button
        type="button"
        onClick={onToggleExpand}
        title={tooltip}
        aria-expanded={expanded}
        className={cn(
          "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer",
          toneClass,
          className,
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      title={tooltip}
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0",
        toneClass,
        className,
      )}
    >
      {content}
    </span>
  );
};

interface WorkerInstanceBreakdownStripProps {
  status?: HeadlessWorkerStatusResponseDto | null;
  isDarkMode?: boolean;
  onWorkersRefreshed?: (status: HeadlessWorkerStatusResponseDto) => void;
  alwaysShow?: boolean;
  maxInstances?: number | null;
  onChangeMaxInstances?: (maxInstances: number | null) => void;
  disabled?: boolean;
  className?: string;
}

export const WorkerInstanceBreakdownStrip: React.FC<WorkerInstanceBreakdownStripProps> = ({
  status,
  isDarkMode = true,
  onWorkersRefreshed,
  alwaysShow = false,
  maxInstances,
  onChangeMaxInstances,
  disabled = false,
  className,
}) => {
  const [isScanning, setIsScanning] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [targetActivateCount, setTargetActivateCount] = useState<number>(4);
  const [activationNotice, setActivationNotice] = useState<string | null>(null);
  const summary = summarizeWorkerInstanceUtilization(status);
  if (!alwaysShow && summary.workers.length === 0) return null;

  const mutedText = isDarkMode ? "text-[#9c9284]" : "text-[#665e53]";

  const handleScanInstances = async () => {
    if (isScanning || isActivating) return;
    setIsScanning(true);
    setActivationNotice(null);
    try {
      await warmupHeadlessImportWorkers({ probeCount: 6, timeoutMs: 6_000 }).catch(() => null);
      const fresh = await fetchHeadlessImportStatus().catch(() => null);
      if (fresh) {
        onWorkersRefreshed?.(fresh);
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleActivateInstances = async () => {
    if (isActivating || isScanning) return;
    setIsActivating(true);
    setActivationNotice(`Activating up to ${targetActivateCount} Cloud Run worker instances…`);
    try {
      const res = await activateHeadlessImportWorkers(targetActivateCount);
      if (res.status) {
        onWorkersRefreshed?.(res.status);
      }
      if (res.activatedInstances > 0) {
        setActivationNotice(
          `Activated ${res.activatedInstances} new ${
            res.activatedInstances === 1 ? "instance" : "instances"
          } — ${res.activeInstances} active, ${res.readyInstances} ready & waiting.`,
        );
      } else {
        setActivationNotice(
          `${res.totalInstances} ${
            res.totalInstances === 1 ? "instance" : "instances"
          } online (${res.activeInstances} active, ${res.readyInstances} ready & waiting).`,
        );
      }
    } catch (err: any) {
      setActivationNotice(err?.message || "Unable to activate additional instances.");
    } finally {
      setIsActivating(false);
    }
  };

  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2.5 text-[11px] space-y-2",
        isDarkMode
          ? "bg-[#15120f] border-[#2e2822] text-[#dfd6c9]"
          : "bg-[#f4eee3] border-[#ddd3c2] text-[#2a231c]",
        className,
      )}
    >
      {/* Top Row: Live Active vs Ready & Waiting counts + Activation Controls */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Worker Instances</span>
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold tabular-nums",
              summary.activeInstances > 0
                ? isDarkMode
                  ? "bg-emerald-950/60 text-emerald-300 border border-emerald-800/50"
                  : "bg-emerald-100 text-emerald-800 border border-emerald-300"
                : isDarkMode
                  ? "bg-[#221d18] text-[#9c9284] border border-[#332c24]"
                  : "bg-[#ebe2d2] text-[#665e53] border border-[#d6cab7]",
            )}
          >
            {summary.activeInstances} Active
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold tabular-nums",
              summary.idleInstances > 0
                ? isDarkMode
                  ? "bg-amber-950/50 text-amber-300 border border-amber-800/50"
                  : "bg-amber-100 text-amber-900 border border-amber-300"
                : isDarkMode
                  ? "bg-[#221d18] text-[#9c9284] border border-[#332c24]"
                  : "bg-[#ebe2d2] text-[#665e53] border border-[#d6cab7]",
            )}
          >
            {summary.idleInstances} Ready &amp; Waiting
          </span>
          <span className={cn("tabular-nums text-[10px]", mutedText)}>
            ({summary.totalInstances} total ·{" "}
            {summary.distributedMode ? "Distributed" : "Single Instance"})
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {onChangeMaxInstances && (
            <label className="inline-flex items-center gap-1.5 mr-1">
              <span className={cn("text-[10px] font-medium", mutedText)}>Utilize:</span>
              <select
                aria-label="Instances to utilize"
                disabled={disabled}
                value={maxInstances ?? "auto"}
                onChange={(e) => {
                  const v = e.target.value;
                  onChangeMaxInstances(v === "auto" ? null : Number.parseInt(v, 10));
                }}
                className={cn(
                  "h-6 px-1.5 rounded border text-[10px] font-mono cursor-pointer disabled:opacity-50",
                  isDarkMode
                    ? "bg-[#221d18] border-[#352e27] text-[#ece6dd]"
                    : "bg-[#efe7d8] border-[#d4c8b5] text-[#26211b]",
                )}
              >
                <option value="auto">
                  All ready ({Math.max(1, summary.totalInstances)})
                </option>
                <option value={1}>1 instance</option>
                <option value={2}>Up to 2</option>
                <option value={3}>Up to 3</option>
                <option value={4}>Up to 4</option>
                <option value={6}>Up to 6</option>
                <option value={8}>Up to 8</option>
              </select>
            </label>
          )}

          <div className="inline-flex items-center gap-1">
            <select
              aria-label="Target instances to activate"
              disabled={isActivating || isScanning}
              value={targetActivateCount}
              onChange={(e) => setTargetActivateCount(Number.parseInt(e.target.value, 10) || 4)}
              className={cn(
                "h-6 px-1.5 rounded border text-[10px] font-mono cursor-pointer disabled:opacity-50",
                isDarkMode
                  ? "bg-[#221d18] border-[#352e27] text-[#ece6dd]"
                  : "bg-[#efe7d8] border-[#d4c8b5] text-[#26211b]",
              )}
            >
              <option value={2}>2×</option>
              <option value={3}>3×</option>
              <option value={4}>4×</option>
              <option value={6}>6×</option>
              <option value={8}>8×</option>
            </select>
            <button
              type="button"
              disabled={isActivating || isScanning}
              onClick={() => void handleActivateInstances()}
              title="Wake and scale Cloud Run worker instances so they are Ready & Waiting before starting a batch or parallel-chapter import"
              className={cn(
                "inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50",
                isDarkMode
                  ? "bg-amber-600/20 border-amber-600/50 text-amber-200 hover:bg-amber-600/35"
                  : "bg-amber-600 border-amber-700 text-white hover:bg-amber-700",
              )}
            >
              {isActivating ? (
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
              ) : (
                <Zap className="w-2.5 h-2.5" />
              )}
              <span>{isActivating ? "Activating…" : "Activate Instances"}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isScanning || isActivating}
            onClick={() => void handleScanInstances()}
            title="Refresh live worker heartbeats"
            className={cn(
              "inline-flex items-center gap-1 h-6 px-2 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50",
              isDarkMode
                ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                : "bg-[#efe7d8] border-[#d4c8b5] text-[#26211b] hover:bg-[#e5d9c4]",
            )}
          >
            <RefreshCw className={cn("w-2.5 h-2.5", isScanning && "animate-spin")} />
            <span>{isScanning ? "Refreshing…" : "Refresh"}</span>
          </button>
        </div>
      </div>

      {activationNotice && (
        <div className={cn("text-[10px] font-medium", isDarkMode ? "text-amber-300" : "text-amber-800")}>
          {activationNotice}
        </div>
      )}

      {summary.workers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
          {summary.workers.map((worker) => {
            const isBusy = (worker.activeSlots || 0) > 0 || worker.status === "busy";
            const isSelf =
              Boolean(summary.servingInstanceId) &&
              worker.instanceId === summary.servingInstanceId;
            const ageSec = Math.max(
              0,
              Math.round((Date.now() - Number(worker.lastHeartbeatAt || Date.now())) / 1000),
            );
            return (
              <div
                key={worker.instanceId}
                title={worker.instanceId}
                className={cn(
                  "rounded-md border px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0",
                  isBusy
                    ? isDarkMode
                      ? "bg-emerald-950/25 border-emerald-800/45"
                      : "bg-emerald-50/70 border-emerald-200"
                    : isDarkMode
                      ? "bg-[#1c1814] border-[#2c2620]"
                      : "bg-[#efe7d8] border-[#dcd2c1]",
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full shrink-0",
                        isBusy ? "bg-emerald-500" : "bg-amber-400",
                      )}
                    />
                    <span className="font-mono text-[11px] font-medium truncate">
                      {formatShortInstanceId(worker.instanceId)}
                    </span>
                    {isSelf && (
                      <span className={cn("text-[10px] shrink-0", mutedText)}>(connected)</span>
                    )}
                  </div>
                  <div className={cn("text-[10px] tabular-nums truncate mt-0.5", mutedText)}>
                    {isBusy ? "Active" : "Ready & Waiting"} · heartbeat{" "}
                    {ageSec <= 2 ? "just now" : `${ageSec}s ago`}
                  </div>
                </div>
                <div
                  className={cn(
                    "font-mono text-[11px] font-semibold tabular-nums shrink-0",
                    isBusy
                      ? isDarkMode
                        ? "text-emerald-300"
                        : "text-emerald-800"
                      : mutedText,
                  )}
                >
                  {worker.activeSlots}/{worker.maxSlots}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
