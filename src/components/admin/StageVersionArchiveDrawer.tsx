import React, { useEffect, useState } from "react";
import {
  Archive,
  History,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  AlertCircle,
  CheckCircle,
} from "lucide-react";
import {
  deleteAssetVersion,
  listAssetVersions,
  restoreAssetVersion,
  type ArchivedAssetVersion,
  type StageImageLayer,
} from "../../services/imageService";

interface StageVersionArchiveDrawerProps {
  liveKey: string;
  locationName: string;
  refreshToken?: number;
  disabled?: boolean;
  onRestored: (result: {
    liveKey: string;
    liveUrl: string;
    restoredVersion: ArchivedAssetVersion;
    restoredLayers?: StageImageLayer[];
  }) => Promise<void> | void;
}

function formatArchiveReason(reason: string): string {
  const clean = String(reason || "overwrite").trim();
  if (!clean) return "Overridden";
  if (clean.startsWith("restore-backup")) return "Pre-Restore Backup";
  if (clean.startsWith("nano-banana-layer-edit")) return "Layer Edit";
  if (clean.startsWith("nano-banana-progressive")) return "Progressive Layer";
  if (clean.startsWith("nano-banana-director-qa")) return "Director QA Fix";
  if (clean === "nano-banana-layer-composite") return "Layer Composite";
  if (clean.startsWith("harness-conversational-refine")) return "Iterative Refine";
  if (clean.startsWith("harness-")) return `Regenerated (${clean.replace("harness-", "")})`;
  if (clean === "legacy-history") return "Legacy Archive";
  if (clean === "recovered-archive-file") return "Recovered Archive";
  return clean.replace(/[-_]+/g, " ");
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const StageVersionArchiveDrawer: React.FC<StageVersionArchiveDrawerProps> = ({
  liveKey,
  locationName,
  refreshToken = 0,
  disabled = false,
  onRestored,
}) => {
  const [versions, setVersions] = useState<ArchivedAssetVersion[]>([]);
  const [archiveDir, setArchiveDir] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [deletingVersionId, setDeletingVersionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadVersions = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await listAssetVersions(liveKey);
      setVersions(res.versions);
      setArchiveDir(res.archiveDir);
    } catch (err: any) {
      setError(err?.message || "Could not load archived versions.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVersions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey, refreshToken]);

  const handleRestore = async (version: ArchivedAssetVersion) => {
    if (disabled || restoringVersionId || deletingVersionId) return;
    setRestoringVersionId(version.versionId);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await restoreAssetVersion(liveKey, version.versionId);
      setVersions(res.versions);
      await onRestored({
        liveKey: res.liveKey,
        liveUrl: res.liveUrl,
        restoredVersion: res.restoredVersion,
        restoredLayers: res.restoredLayers,
      });
      const vLabel = version.versionNumber > 0 ? `v${version.versionNumber}` : version.versionId;
      setStatusMessage(
        `Restored ${vLabel} to active stage (previous live image safely archived).`,
      );
    } catch (err: any) {
      setError(err?.message || "Failed to restore archived version.");
    } finally {
      setRestoringVersionId(null);
    }
  };

  const handleDelete = async (version: ArchivedAssetVersion) => {
    if (disabled || restoringVersionId || deletingVersionId) return;
    setDeletingVersionId(version.versionId);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await deleteAssetVersion(liveKey, version.versionId);
      setVersions(res.remainingVersions);
      setStatusMessage("Removed version from archive storage.");
    } catch (err: any) {
      setError(err?.message || "Failed to delete archived version.");
    } finally {
      setDeletingVersionId(null);
    }
  };

  return (
    <div className="mt-2.5 pt-2.5 border-t border-[#8b7355]/35 dark:border-[#4b3e30] space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold uppercase tracking-wider text-[#2c1e10] dark:text-[#f2dfc0] inline-flex items-center gap-1">
            <Archive className="w-3 h-3 text-amber-700 dark:text-amber-400" />
            Version Archive ({versions.length})
          </span>
          <span className="text-[#5c4d3c] dark:text-[#b5a795]">
            Stored separately as image files in{" "}
            <code className="font-mono text-[9px] px-1 py-0.5 bg-[#efe5d3] dark:bg-[#231d17] text-[#3a2612] dark:text-[#e6cfb0]">
              {archiveDir || "_archive/..."}
            </code>{" "}
            (zero JSON base64)
          </span>
        </div>

        <button
          type="button"
          onClick={loadVersions}
          disabled={isLoading || Boolean(restoringVersionId)}
          className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-[#f6efe2] dark:bg-[#2a231d] border border-[#8b7355]/55 dark:border-[#6e5c48] text-[#2a1c0e] dark:text-[#f5efe6] hover:bg-[#8b7355]/20 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
        >
          <RefreshCw className={`w-2.5 h-2.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {statusMessage && (
        <div className="px-2.5 py-1.5 bg-emerald-500/12 border border-emerald-600/40 text-[11px] text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
          <CheckCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {error && (
        <div className="px-2.5 py-1.5 bg-red-500/12 border border-red-500/40 text-[11px] text-red-900 dark:text-red-200 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {isLoading ? (
        <div className="py-3 flex items-center gap-2 text-[11px] text-[#5c4d3c] dark:text-[#b5a795]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Loading archived versions for &ldquo;{locationName}&rdquo;...
        </div>
      ) : versions.length === 0 ? (
        <div className="py-2.5 px-3 bg-[#f6efe2]/70 dark:bg-[#1a1612] border border-[#8b7355]/25 dark:border-[#3b3127] text-[11px] text-[#5c4d3c] dark:text-[#b5a795] flex items-center gap-2">
          <History className="w-3.5 h-3.5 shrink-0 opacity-75" />
          <span>
            No overridden versions yet. Whenever this stage image is regenerated, refined, or layer-edited,
            the previous version is automatically archived here before overwriting.
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
          {versions.map((ver) => {
            const isRestoring = restoringVersionId === ver.versionId;
            const isDeleting = deletingVersionId === ver.versionId;
            const versionBadge =
              ver.versionNumber > 0
                ? `v${String(ver.versionNumber).padStart(2, "0")}`
                : ver.legacy
                  ? "Legacy"
                  : "Archived";

            return (
              <div
                key={ver.versionId}
                className="flex gap-2.5 p-2 bg-[#faf4ea] dark:bg-[#191511] border border-[#96784e]/40 dark:border-[#3f3429]"
              >
                <a
                  href={ver.archivedUrl}
                  target="_blank"
                  rel="noreferrer"
                  title={`Open ${versionBadge} full image`}
                  className="w-24 h-14 shrink-0 border border-[#8b7355]/45 dark:border-[#4c3f31] overflow-hidden bg-black/20 block"
                >
                  <img
                    src={ver.archivedUrl}
                    alt={`${locationName} ${versionBadge}`}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </a>

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-1">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span className="font-mono font-bold px-1.5 py-0.5 bg-amber-600/20 text-amber-950 dark:text-amber-200 border border-amber-700/35">
                        {versionBadge}
                      </span>
                      <span className="font-semibold text-[#2d1e10] dark:text-[#f2dfc0] truncate">
                        {formatArchiveReason(ver.reason)}
                      </span>
                      {ver.layers && ver.layers.length > 0 && (
                        <span
                          title={`Includes ${ver.layers.length} archived Nano Banana 3 layers`}
                          className="inline-flex items-center gap-0.5 px-1 py-0.5 bg-amber-500/15 text-amber-900 dark:text-amber-300 font-mono text-[9px]"
                        >
                          <Layers className="w-2.5 h-2.5" />
                          {ver.layers.length}L
                        </span>
                      )}
                    </div>

                    <div className="text-[10px] text-[#6b5a47] dark:text-[#a89b8b] flex flex-wrap items-center gap-x-2">
                      <span>{formatShortTimestamp(ver.archivedAt)}</span>
                      {ver.model && <span className="font-mono">{ver.model}</span>}
                      {ver.sizeBytes > 0 && <span>{formatBytes(ver.sizeBytes)}</span>}
                    </div>

                    {ver.prompt && (
                      <p
                        title={ver.prompt}
                        className="text-[10px] text-[#4e3f30] dark:text-[#cfc3b3] line-clamp-1"
                      >
                        {ver.prompt}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      disabled={disabled || Boolean(restoringVersionId || deletingVersionId)}
                      onClick={() => handleRestore(ver)}
                      title="Promote this archived version back to live (current live image is archived first)"
                      className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {isRestoring ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-2.5 h-2.5" />
                      )}
                      {isRestoring ? "Restoring..." : "Restore"}
                    </button>

                    <button
                      type="button"
                      disabled={disabled || Boolean(restoringVersionId || deletingVersionId)}
                      onClick={() => handleDelete(ver)}
                      title="Permanently delete this archived version from archive storage"
                      className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-red-600/12 hover:bg-red-600/25 border border-red-600/35 text-red-800 dark:text-red-300 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-2.5 h-2.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
