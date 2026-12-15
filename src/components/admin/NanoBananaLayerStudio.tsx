import React from "react";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Type,
  Users,
} from "lucide-react";
import type { StageImageLayer, StageLayerKind } from "../../lib/backgroundHarness";

export interface NanoBananaLayerStudioProps {
  locationName: string;
  compositePreviewUrl?: string;
  version: number;
  layers: StageImageLayer[];
  selectedLayerId: string;
  onSelectLayerId: (layerId: string) => void;
  editInstruction: string;
  onChangeEditInstruction: (value: string) => void;
  isLoadingSavedLayers: boolean;
  isSplitting: boolean;
  isEditingLayer: boolean;
  isCompositing: boolean;
  disabled: boolean;
  error?: string;
  statusNote?: string;
  onSplitLayers: () => void;
  onEditSelectedLayer: () => void;
  onAddTextLayer: () => void;
  onToggleLayerVisibility: (layerId: string) => void;
}

const LAYER_KIND_META: Record<
  StageLayerKind,
  {
    badge: string;
    badgeClass: string;
    Icon: React.ComponentType<{ className?: string }>;
    placeholder: string;
  }
> = {
  background: {
    badge: "BG",
    badgeClass:
      "bg-sky-500/15 text-sky-900 dark:text-sky-200 border-sky-600/40",
    Icon: ImageIcon,
    placeholder:
      "Modify ONLY the background (e.g. shift the sky to stormy twilight, warm the fireplace glow) — foreground & text stay 100% untouched...",
  },
  foreground: {
    badge: "FG",
    badgeClass:
      "bg-amber-500/20 text-amber-950 dark:text-amber-200 border-amber-600/45",
    Icon: Users,
    placeholder:
      "Modify ONLY the foreground subjects (e.g. change coat to deep crimson wool, add a brass lantern in hand) — background & text stay 100% untouched...",
  },
  object: {
    badge: "OBJ",
    badgeClass:
      "bg-emerald-500/15 text-emerald-950 dark:text-emerald-200 border-emerald-600/40",
    Icon: Layers,
    placeholder:
      "Modify ONLY this isolated object layer — all other layers stay 100% untouched...",
  },
  text: {
    badge: "TEXT",
    badgeClass:
      "bg-violet-500/15 text-violet-950 dark:text-violet-200 border-violet-600/40",
    Icon: Type,
    placeholder:
      "Modify or add ONLY the text layer (e.g. vintage gold-leaf serif title 'CHAPTER I' at top center, or update sign lettering) — artwork stays 100% untouched...",
  },
};

export function NanoBananaLayerStudio({
  locationName,
  compositePreviewUrl,
  version,
  layers,
  selectedLayerId,
  onSelectLayerId,
  editInstruction,
  onChangeEditInstruction,
  isLoadingSavedLayers,
  isSplitting,
  isEditingLayer,
  isCompositing,
  disabled,
  error,
  statusNote,
  onSplitLayers,
  onEditSelectedLayer,
  onAddTextLayer,
  onToggleLayerVisibility,
}: NanoBananaLayerStudioProps) {
  const activeLayer =
    layers.find((l) => l.id === selectedLayerId) ||
    layers.find((l) => l.kind === "foreground") ||
    layers[0];
  const hasTextLayer = layers.some((l) => l.kind === "text");
  const isBusyLocal = disabled || isSplitting || isEditingLayer || isCompositing;

  const activeMeta = activeLayer
    ? LAYER_KIND_META[activeLayer.kind] || LAYER_KIND_META.object
    : LAYER_KIND_META.foreground;

  const untouchedLabels = activeLayer
    ? layers
        .filter((l) => l.id !== activeLayer.id)
        .map((l) => l.label.replace(/\s*\(.*?\)/g, ""))
    : [];

  return (
    <div className="mt-2.5 pt-2.5 border-t border-amber-600/40 dark:border-amber-500/35 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <span className="font-bold uppercase tracking-wider text-[#4a2f10] dark:text-[#f5ddb8] inline-flex items-center gap-1">
            <Layers className="w-3 h-3 text-amber-700 dark:text-amber-400" />
            Nano Banana 3 · Editable Layers (FG / BG / Text)
          </span>
          {layers.length > 0 && (
            <span className="text-[#5c4d3c] dark:text-[#b5a795]">
              {layers.length} separated layers · untouched layers preserved losslessly
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {layers.length > 0 && !hasTextLayer && (
            <button
              type="button"
              disabled={isBusyLocal}
              onClick={onAddTextLayer}
              title="Add an isolated transparent Text Overlay layer without touching the artwork"
              className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider bg-violet-500/15 border border-violet-600/40 text-violet-950 dark:text-violet-200 hover:bg-violet-500/25 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Plus className="w-2.5 h-2.5" /> Add Text Layer
            </button>
          )}
          <button
            type="button"
            disabled={isBusyLocal}
            onClick={onSplitLayers}
            title="Use Nano Banana 3 to split the stage image into separate Background (inpainted), Foreground (transparent PNG), and Text layers"
            className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[#f3e6cf] dark:bg-[#2d2318] border border-[#8b5a2b]/65 dark:border-[#c99d5e]/55 text-[#3a220b] dark:text-[#f5ddb8] hover:bg-[#8b5a2b]/20 cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
          >
            {isSplitting ? (
              <>
                <Loader2 className="w-2.5 h-2.5 animate-spin" /> Splitting Layers...
              </>
            ) : (
              <>
                <RefreshCw className="w-2.5 h-2.5" />
                {layers.length > 0 ? "Re-Split Layers" : "Split into FG / BG / Text"}
              </>
            )}
          </button>
        </div>
      </div>

      {isLoadingSavedLayers ? (
        <div className="flex items-center gap-2 text-xs text-[#5c4d3c] dark:text-[#cfc3b3] py-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Checking for saved Nano Banana 3 layers...
        </div>
      ) : layers.length === 0 ? (
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-2.5 bg-[#f6efe2]/70 dark:bg-[#191512] border border-[#96784e]/35 dark:border-[#352c23]">
          {compositePreviewUrl && (
            <img
              src={`${compositePreviewUrl}${compositePreviewUrl.includes("?") ? "&" : "?"}v=${version}`}
              alt={`${locationName} stage preview`}
              className="w-28 h-16 object-cover border border-[#96784e]/50 dark:border-[#463b2f] shrink-0 bg-black/20"
            />
          )}
          <div className="space-y-1 text-xs text-[#3a2a1a] dark:text-[#d9ccba]">
            <div className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
              Split this stage image into independent Background, Foreground, and Text layers.
            </div>
            <p className="text-[11px] leading-snug text-[#5c4d3c] dark:text-[#b5a795]">
              Once split, you can edit just the foreground characters, swap the background lighting,
              add/change typography, or toggle layers on/off in follow-up turns without degrading
              any untouched layer.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Live Composite + Separated Layer Thumbnails */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
            {compositePreviewUrl && (
              <div className="p-1.5 border border-[#96784e]/55 dark:border-[#463b2f] bg-[#f6efe2] dark:bg-[#1a1612] space-y-1">
                <div className="flex items-center justify-between gap-1 text-[9px] font-bold uppercase tracking-wider text-[#4a341c] dark:text-[#f0dfc6]">
                  <span>Composite</span>
                  <span className="text-emerald-700 dark:text-emerald-400">LIVE</span>
                </div>
                <div className="aspect-video w-full overflow-hidden border border-[#96784e]/35 bg-[#141210]">
                  <img
                    src={`${compositePreviewUrl}${compositePreviewUrl.includes("?") ? "&" : "?"}v=${version}`}
                    alt={`${locationName} live composite`}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="text-[9px] text-[#5c4d3c] dark:text-[#a89b8b] truncate">
                  Lossless stack output
                </div>
              </div>
            )}

            {layers.map((layer) => {
              const meta = LAYER_KIND_META[layer.kind] || LAYER_KIND_META.object;
              const LayerIcon = meta.Icon;
              const isSelected = activeLayer?.id === layer.id;
              const isTransparentLayer = layer.kind !== "background";
              const visibleCount = layers.filter((l) => l.visible).length;
              const canHide = !layer.visible || visibleCount > 1;

              return (
                <div
                  key={layer.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectLayerId(layer.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectLayerId(layer.id);
                    }
                  }}
                  className={cn(
                    "p-1.5 border text-left transition-colors cursor-pointer space-y-1",
                    isSelected
                      ? "border-amber-700 dark:border-amber-400 bg-amber-500/15 dark:bg-amber-500/10 ring-1 ring-amber-600/40"
                      : "border-[#96784e]/45 dark:border-[#3c332a] bg-white/65 dark:bg-[#1a1612] hover:border-[#8b5a2b]",
                    !layer.visible && "opacity-60",
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider px-1 py-0.5 border",
                        meta.badgeClass,
                      )}
                    >
                      <LayerIcon className="w-2.5 h-2.5" />
                      {meta.badge}
                    </span>

                    <div className="flex items-center gap-1">
                      {layer.editCount > 0 && (
                        <span className="text-[9px] font-mono font-bold text-amber-800 dark:text-amber-300">
                          T{layer.editCount + 1}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={isBusyLocal || !canHide}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLayerVisibility(layer.id);
                        }}
                        title={
                          !canHide
                            ? "At least one layer must stay visible"
                            : layer.visible
                              ? `Hide ${layer.label} and re-composite losslessly (zero AI cost)`
                              : `Show ${layer.label} and re-composite losslessly (zero AI cost)`
                        }
                        className="p-0.5 text-[#5c4d3c] dark:text-[#cfc3b3] hover:text-[#1a1109] dark:hover:text-white disabled:opacity-35 cursor-pointer"
                      >
                        {layer.visible ? (
                          <Eye className="w-3 h-3" />
                        ) : (
                          <EyeOff className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div
                    className={cn(
                      "aspect-video w-full overflow-hidden border border-[#96784e]/35 flex items-center justify-center",
                      isTransparentLayer
                        ? "bg-[repeating-conic-gradient(#d6cbb8_0%_25%,#efe7d8_0%_50%)] dark:bg-[repeating-conic-gradient(#2c2620_0%_25%,#1e1a16_0%_50%)] bg-[length:12px_12px]"
                        : "bg-[#141210]",
                    )}
                  >
                    {layer.assetUrl ? (
                      <img
                        src={`${layer.assetUrl}${layer.assetUrl.includes("?") ? "&" : "?"}v=${version}`}
                        alt={layer.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[9px] font-semibold text-[#6b5a47] dark:text-[#9c8e7e] px-1 text-center">
                        Empty layer
                      </span>
                    )}
                  </div>

                  <div className="text-[10px] font-semibold text-[#21150c] dark:text-[#f5efe6] truncate">
                    {layer.label}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Targeted Single-Layer Follow-Up Edit Controls */}
          {activeLayer && (
            <div className="p-2.5 bg-[#f6efe2]/80 dark:bg-[#191512] border border-amber-600/40 dark:border-amber-500/35 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span className="font-bold uppercase tracking-wider text-[#4a2f10] dark:text-[#f5ddb8]">
                  Target Layer: {activeLayer.label}
                </span>
                {untouchedLabels.length > 0 && (
                  <span className="text-emerald-800 dark:text-emerald-400 font-semibold">
                    Locked untouched: {untouchedLabels.join(" + ")}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-1.5">
                <input
                  type="text"
                  value={editInstruction}
                  disabled={isBusyLocal}
                  onChange={(e) => onChangeEditInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      onEditSelectedLayer();
                    }
                  }}
                  placeholder={activeMeta.placeholder}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white/85 dark:bg-[#141210] border border-amber-700/45 dark:border-amber-500/40 text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8b7355]/85 dark:placeholder:text-[#8c7e6f] focus:outline-none focus:border-amber-700"
                />
                <button
                  type="button"
                  disabled={isBusyLocal || !editInstruction.trim()}
                  onClick={onEditSelectedLayer}
                  className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider bg-amber-700 hover:bg-amber-800 text-white cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  {isEditingLayer ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" /> Updating Layer...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3" /> Modify {activeMeta.badge} Layer
                    </>
                  )}
                </button>
              </div>

              {activeLayer.lastEditInstruction && (
                <div className="text-[10px] text-[#5c4d3c] dark:text-[#b5a795] truncate">
                  Last {activeMeta.badge} edit: &ldquo;{activeLayer.lastEditInstruction}&rdquo;
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {isCompositing && (
        <div className="flex items-center gap-1.5 text-[11px] text-sky-800 dark:text-sky-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Losslessly re-compositing visible layers (zero AI cost)...</span>
        </div>
      )}

      {statusNote && !error && (
        <div className="text-[11px] text-emerald-800 dark:text-emerald-300">{statusNote}</div>
      )}

      {error && (
        <div className="flex items-center gap-1.5 text-[11px] text-red-700 dark:text-red-300">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
