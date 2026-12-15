import React, { useState } from "react";
import { ChevronDown, ChevronUp, Cpu, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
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
  const header = `${summary.activeInstances} of ${summary.totalInstances} ${
    summary.totalInstances === 1 ? "instance" : "instances"
  } actively processing (${summary.totalActiveSlots}/${summary.totalCapacitySlots} book slots used)${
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
      isBusy ? "active" : "idle"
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
  const label = `${summary.activeInstances}/${summary.totalInstances} ${
    summary.totalInstances === 1 ? "instance" : "instances"
  }${isUtilized ? " active" : " online"}`;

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
  className?: string;
}

export const WorkerInstanceBreakdownStrip: React.FC<WorkerInstanceBreakdownStripProps> = ({
  status,
  isDarkMode = true,
  onWorkersRefreshed,
  className,
}) => {
  const [isScanning, setIsScanning] = useState(false);
  const summary = summarizeWorkerInstanceUtilization(status);
  if (summary.workers.length === 0) return null;

  const mutedText = isDarkMode ? "text-[#9c9284]" : "text-[#665e53]";

  const handleScanInstances = async () => {
    if (isScanning) return;
    setIsScanning(true);
    try {
      await warmupHeadlessImportWorkers({ probeCount: 10, timeoutMs: 8_000 }).catch(() => null);
      const fresh = await fetchHeadlessImportStatus().catch(() => null);
      if (fresh) {
        onWorkersRefreshed?.(fresh);
      }
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2 text-[11px] space-y-1.5",
        isDarkMode
          ? "bg-[#15120f] border-[#2e2822] text-[#dfd6c9]"
          : "bg-[#f4eee3] border-[#ddd3c2] text-[#2a231c]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="font-semibold flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span>
            Worker Instances ({summary.activeInstances}/{summary.totalInstances} utilized)
          </span>
        </span>
        <div className="flex items-center gap-2 flex-wrap">
          <span className={cn("tabular-nums", mutedText)}>
            {summary.totalActiveSlots}/{summary.totalCapacitySlots} active book{" "}
            {summary.totalCapacitySlots === 1 ? "slot" : "slots"} ·{" "}
            {summary.distributedMode ? "Distributed" : "Single Instance"}
          </span>
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void handleScanInstances()}
            title="Probe and wake available Cloud Run worker instances so newly scaled containers register immediately"
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50",
              isDarkMode
                ? "bg-[#221d18] border-[#352e27] text-[#ece6dd] hover:bg-[#2b251f]"
                : "bg-[#efe7d8] border-[#d4c8b5] text-[#26211b] hover:bg-[#e5d9c4]",
            )}
          >
            <RefreshCw className={cn("w-2.5 h-2.5", isScanning && "animate-spin")} />
            <span>{isScanning ? "Scanning…" : "Detect Instances"}</span>
          </button>
        </div>
      </div>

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
                      isBusy ? "bg-emerald-500" : isDarkMode ? "bg-[#6b6258]" : "bg-[#9c907f]",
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
                  {isBusy ? "Active" : "Idle"} · heartbeat {ageSec <= 2 ? "just now" : `${ageSec}s ago`}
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
    </div>
  );
};
