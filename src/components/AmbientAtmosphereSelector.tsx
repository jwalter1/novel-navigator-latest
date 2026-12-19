import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Anchor,
  BookMarked,
  Check,
  CloudLightning,
  CloudRain,
  Coffee,
  Flame,
  Music,
  Sparkles,
  Store,
  Trees,
  Volume2,
  VolumeX,
  Waves,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  SOUNDSCAPE_OPTIONS,
  SoundscapeSnapshot,
  SoundscapeType,
  isMusicSoundscape,
  soundscapeEngine,
} from "../services/soundscapeService";
import { useLanguage } from "../contexts/LanguageContext";
import { useTranslatedTexts } from "../hooks/useTranslatedTexts";
import {
  getLocalizedSoundscapeLabel,
  getLocalizedSoundscapeShortLabel,
} from "../lib/localizedSoundscapes";

export function renderAtmosphereIcon(
  id: SoundscapeType | string | null | undefined,
  className?: string,
) {
  switch (id) {
    case "rainy-street":
    case "rain":
      return <CloudRain className={className} />;
    case "crowded-marketplace":
      return <Store className={className} />;
    case "distant-thunder":
      return <CloudLightning className={className} />;
    case "hearth-study":
      return <Flame className={className} />;
    case "coastal-harbor":
      return <Anchor className={className} />;
    case "night-woods":
      return <Trees className={className} />;
    case "cafe":
      return <Coffee className={className} />;
    case "library":
      return <BookMarked className={className} />;
    case "ambient-auto":
      return <Sparkles className={className} />;
    case "none":
      return <VolumeX className={className} />;
    default:
      if (id && String(id).startsWith("music-")) {
        return <Music className={className} />;
      }
      return <Waves className={className} />;
  }
}

interface AmbientAtmosphereSelectorProps {
  variant?: "stage-desktop" | "stage-mobile" | "stacked";
  isDarkMode?: boolean;
  onBeforeOpen?: () => void;
}

export const AmbientAtmosphereSelector: React.FC<
  AmbientAtmosphereSelectorProps
> = ({ variant = "stage-desktop", isDarkMode = true, onBeforeOpen }) => {
  const { t, isNonEnglish } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<SoundscapeSnapshot>(() =>
    soundscapeEngine.getSnapshot(),
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panelCoords, setPanelCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  useEffect(() => {
    return soundscapeEngine.subscribeSnapshot((next) => {
      setSnapshot(next);
    });
  }, []);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const panelWidth = Math.min(352, window.innerWidth - 20);
    let left = rect.right - panelWidth;
    if (left < 10) left = 10;
    if (left + panelWidth > window.innerWidth - 10) {
      left = window.innerWidth - panelWidth - 10;
    }
    const maxTop = window.innerHeight - 460;
    const top = Math.max(12, Math.min(rect.bottom + 8, maxTop));
    setPanelCoords({ top, left, width: panelWidth });
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const handleResize = () => updatePosition();
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleResize, true);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleResize, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target instanceof Element &&
        target.closest("[data-ambient-backdrop='true']")
      ) {
        return;
      }
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isOpen]);

  const {
    type,
    volume,
    activeConcreteId,
    resolvedAtmosphere,
    resolvedMusic,
    bookMoods,
    isCrossfading,
    transitionLabel,
  } = snapshot;

  const textsToTranslate = React.useMemo(() => {
    if (!isOpen || !isNonEnglish) return [] as string[];
    const list: string[] = [];
    for (const o of SOUNDSCAPE_OPTIONS) {
      if (o.description) list.push(o.description);
    }
    for (const m of bookMoods) list.push(m);
    if (resolvedAtmosphere?.reason) list.push(resolvedAtmosphere.reason);
    if (resolvedMusic.themeLabel) list.push(resolvedMusic.themeLabel);
    if (resolvedMusic.reason) list.push(resolvedMusic.reason);
    if (transitionLabel) list.push(transitionLabel);
    return list;
  }, [
    isOpen,
    isNonEnglish,
    bookMoods,
    resolvedAtmosphere?.reason,
    resolvedMusic.themeLabel,
    resolvedMusic.reason,
    transitionLabel,
  ]);
  const tr = useTranslatedTexts(textsToTranslate, {
    enabled: isOpen && isNonEnglish,
  });

  const isActive = type !== "none";
  const displayIconId =
    type === "ambient-auto" && activeConcreteId ? activeConcreteId : type;

  const tooltipText =
    type === "none"
      ? t("ambientOffTooltip")
      : type === "ambient-auto" && resolvedAtmosphere
        ? `${t("ambientAutoLabel")} → ${getLocalizedSoundscapeLabel(resolvedAtmosphere.soundscapeId, t, resolvedAtmosphere.label)} (${Math.round(volume * 100)}%)`
        : type === "music-auto"
          ? `${t("soundscapeMusicAuto")} → ${tr(resolvedMusic.themeLabel)} (${Math.round(volume * 100)}%)`
          : `${t("ambientAtmosphere")}: ${getLocalizedSoundscapeLabel(type, t, snapshot.activeLabel)} (${Math.round(volume * 100)}%)`;

  const envOptions = SOUNDSCAPE_OPTIONS.filter(
    (o) => o.category === "environment",
  );
  const musicOptions = SOUNDSCAPE_OPTIONS.filter((o) => o.category === "music");
  const autoOption = SOUNDSCAPE_OPTIONS.find((o) => o.id === "ambient-auto")!;

  const activeTriggerLabel =
    type === "none"
      ? t("atmosphereLabel")
      : type === "ambient-auto" && resolvedAtmosphere
        ? isCrossfading && transitionLabel
          ? `→ ${getLocalizedSoundscapeShortLabel(resolvedAtmosphere.soundscapeId, t)}`
          : `${t("ambientAutoShort")} · ${getLocalizedSoundscapeShortLabel(resolvedAtmosphere.soundscapeId, t, resolvedAtmosphere.shortLabel)}`
        : getLocalizedSoundscapeShortLabel(type, t);

  return (
    <>
      {variant === "stage-desktop" && (
        <button
          ref={triggerRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!isOpen) onBeforeOpen?.();
            setIsOpen((prev) => !prev);
          }}
          aria-expanded={isOpen}
          aria-label={t("ambientSelectorAria")}
          title={tooltipText}
          className={cn(
            "bg-[#1a1a1a]/40 backdrop-blur-md rounded-none text-white/75 hover:text-white hover:bg-white/20 w-8 h-8 md:w-10 md:h-10 hidden md:flex items-center justify-center transition-all relative cursor-pointer",
            isActive &&
              "text-amber-300 hover:text-amber-200 bg-amber-500/15 ring-1 ring-amber-400/50 shadow-sm",
          )}
        >
          {renderAtmosphereIcon(
            displayIconId,
            cn("w-4 h-4 md:w-5 md:h-5", isActive && "text-amber-300"),
          )}
          {isActive && (
            <span
              className={cn(
                "absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400",
                isCrossfading ? "animate-ping" : "animate-pulse",
              )}
            />
          )}
        </button>
      )}

      {variant === "stage-mobile" && (
        <button
          ref={triggerRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!isOpen) onBeforeOpen?.();
            setIsOpen((prev) => !prev);
          }}
          aria-expanded={isOpen}
          aria-label={t("ambientSelectorAria")}
          title={tooltipText}
          className={cn(
            "bg-[#16120e]/70 text-[#ece6dd]/90 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 flex md:hidden items-center gap-1.5 shrink-0 transition-colors cursor-pointer",
            isActive && "text-amber-300 border-amber-300/40 bg-[#241e18]/90",
          )}
        >
          {renderAtmosphereIcon(
            displayIconId,
            cn("w-3 h-3", isActive ? "text-amber-300" : "text-[#d4c5b0]"),
          )}
          {activeTriggerLabel}
        </button>
      )}

      {variant === "stacked" && (
        <button
          ref={triggerRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!isOpen) onBeforeOpen?.();
            setIsOpen((prev) => !prev);
          }}
          aria-expanded={isOpen}
          aria-label={t("ambientSelectorAria")}
          title={tooltipText}
          className={cn(
            "h-7 px-2 rounded-none border shrink-0 cursor-pointer flex items-center gap-1.5 text-[11px] font-sans transition-colors",
            isActive
              ? isDarkMode
                ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
              : isDarkMode
                ? "border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]"
                : "border-[#a4875e] bg-[#decaa9] text-[#3d2817] hover:text-black hover:bg-[#bca076]",
          )}
        >
          {renderAtmosphereIcon(displayIconId, "w-3.5 h-3.5 shrink-0")}
          <span className="hidden sm:inline truncate max-w-[110px]">
            {activeTriggerLabel}
          </span>
        </button>
      )}

      {isOpen &&
        panelCoords &&
        createPortal(
          <>
            <div
              data-ambient-backdrop="true"
              aria-hidden="true"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
              }}
              className="sm:hidden fixed inset-0 z-[155] bg-black/30 backdrop-blur-[1px]"
            />
            <div
              ref={panelRef}
              onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: `max(var(--modal-safe-pad-t), ${panelCoords.top}px)`,
              left: panelCoords.left,
              width: panelCoords.width,
              maxHeight: `calc(100dvh - max(var(--modal-safe-pad-t), ${panelCoords.top}px) - var(--modal-safe-pad-b))`,
            }}
            className={cn(
              "z-[160] rounded-xl border shadow-2xl backdrop-blur-xl p-3.5 font-sans transition-all animate-in fade-in zoom-in-95 duration-150 overflow-y-auto",
              isDarkMode
                ? "bg-[#171310]/95 border-[#382f25] text-[#f0e9df]"
                : "bg-[#fbf8f2]/95 border-[#d8cbb8] text-[#2a2118]",
            )}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-current/10">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Waves
                    className={cn(
                      "w-4 h-4 shrink-0",
                      isDarkMode ? "text-amber-400" : "text-amber-700",
                    )}
                  />
                  <h3 className="text-xs font-bold uppercase tracking-wider">
                    {t("ambientAtmosphere")}
                  </h3>
                </div>
                {bookMoods.length > 0 && (
                  <p
                    className={cn(
                      "text-[11px] mt-0.5 truncate",
                      isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                    )}
                  >
                    {t("ambientMoodLabel")} {bookMoods.map((m) => tr(m)).join(" · ")}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {isActive && (
                  <button
                    type="button"
                    onClick={() => soundscapeEngine.setSoundscape("none")}
                    className={cn(
                      "px-2 py-1 rounded text-[10px] font-semibold uppercase tracking-wide border transition-colors cursor-pointer",
                      isDarkMode
                        ? "border-[#382f25] text-[#c2b5a3] hover:bg-[#2a2219] hover:text-white"
                        : "border-[#a4875e] text-[#6b5b49] hover:bg-[#f1e9db] hover:text-black",
                    )}
                  >
                    {t("ambientTurnOff")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={t("close")}
                  className={cn(
                    "h-8 w-8 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded-md border sm:border-0 touch-manipulation transition-colors cursor-pointer",
                    isDarkMode
                      ? "border-[#382f25] bg-[#241e18] sm:bg-transparent text-[#d6cbbe] sm:text-[#9c9284] hover:text-white hover:bg-[#2a2219]"
                      : "border-[#c7b396] bg-[#efe5d5] sm:bg-transparent text-[#3d2817] sm:text-[#7a6b58] hover:text-black hover:bg-[#efe6d6]",
                  )}
                >
                  <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
            </div>

            {/* Adaptive Auto-Crossfade Mode */}
            <div className="mt-2.5">
              <button
                type="button"
                onClick={() => soundscapeEngine.setSoundscape("ambient-auto")}
                className={cn(
                  "w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer",
                  type === "ambient-auto"
                    ? isDarkMode
                      ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                      : "bg-[#e5d4b7] border-amber-700/55 text-[#21150c]"
                    : isDarkMode
                      ? "bg-[#201b16] border-[#332a21] text-[#cfc5b7] hover:bg-[#28211a]"
                      : "bg-[#decaa9]/80 border-[#a78a61] text-[#4e4234] hover:bg-[#f5eee1]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles
                      className={cn(
                        "w-3.5 h-3.5 shrink-0",
                        type === "ambient-auto"
                          ? isDarkMode
                            ? "text-amber-400"
                            : "text-amber-700"
                          : isDarkMode
                            ? "text-[#a89b8b]"
                            : "text-[#7a6b58]",
                      )}
                    />
                    <span className="text-xs font-semibold truncate">
                      {getLocalizedSoundscapeLabel(autoOption.id, t, autoOption.label)}
                    </span>
                  </div>
                  {resolvedAtmosphere && (
                    <span
                      className={cn(
                        "text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0",
                        isCrossfading
                          ? "bg-amber-500/25 text-amber-300 animate-pulse"
                          : isDarkMode
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-amber-100 text-amber-800",
                      )}
                    >
                      {isCrossfading && transitionLabel
                        ? `→ ${tr(transitionLabel)}`
                        : getLocalizedSoundscapeLabel(resolvedAtmosphere.soundscapeId, t, resolvedAtmosphere.label)}
                    </span>
                  )}
                </div>
                <p
                  className={cn(
                    "text-[11px] mt-1 leading-snug",
                    isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                  )}
                >
                  {resolvedAtmosphere
                    ? `${t("ambientMatchedLabel")} ${tr(resolvedAtmosphere.reason)}`
                    : tr(autoOption.description)}
                </p>
              </button>
            </div>

            {/* Environments Grid */}
            <div className="mt-3">
              <div
                className={cn(
                  "text-[10px] uppercase tracking-wider font-semibold mb-1.5",
                  isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                )}
              >
                {t("ambientEnvironmentsHeading")}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {envOptions.map((opt) => {
                  const isManualSelected = type === opt.id;
                  const isAutoTarget =
                    type === "ambient-auto" &&
                    resolvedAtmosphere?.soundscapeId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => soundscapeEngine.setSoundscape(opt.id)}
                      title={tr(opt.description)}
                      className={cn(
                        "flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer",
                        isManualSelected
                          ? isDarkMode
                            ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                            : "bg-[#e5d4b7] border-amber-700/55 text-[#21150c]"
                          : isAutoTarget
                            ? isDarkMode
                              ? "bg-[#231d17] border-amber-500/35 text-amber-200"
                              : "bg-[#f8f2e6] border-amber-600/35 text-[#3c2d1d]"
                            : isDarkMode
                              ? "bg-[#1e1914] border-[#312820] text-[#c7bdb0] hover:bg-[#27201a]"
                              : "bg-[#decaa9]/80 border-[#a78a61] text-[#4e4234] hover:bg-[#f5eee1]",
                      )}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {renderAtmosphereIcon(
                          opt.id,
                          cn(
                            "w-3.5 h-3.5 shrink-0",
                            isManualSelected || isAutoTarget
                              ? isDarkMode
                                ? "text-amber-400"
                                : "text-amber-700"
                              : isDarkMode
                                ? "text-[#8c8275]"
                                : "text-[#8c7b68]",
                          ),
                        )}
                        <span className="text-[11px] font-medium truncate">
                          {getLocalizedSoundscapeLabel(opt.id, t, opt.label)}
                        </span>
                      </div>
                      {isManualSelected && (
                        <Check className="w-3 h-3 text-amber-500 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Light Music Row */}
            <div className="mt-3">
              <div className="flex items-center justify-between mb-1.5">
                <span
                  className={cn(
                    "text-[10px] uppercase tracking-wider font-semibold",
                    isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                  )}
                >
                  {t("ambientMusicHeading")}
                </span>
                <span
                  className={cn(
                    "text-[10px] truncate max-w-[175px]",
                    isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                  )}
                >
                  {t("ambientAutoMatchLabel")} {tr(resolvedMusic.themeLabel)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {musicOptions.map((opt) => {
                  const isSelected = type === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => soundscapeEngine.setSoundscape(opt.id)}
                      title={tr(opt.description)}
                      className={cn(
                        "flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer",
                        opt.id === "music-auto" && "col-span-3 justify-between px-2.5",
                        isSelected
                          ? isDarkMode
                            ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                            : "bg-[#e5d4b7] border-amber-700/55 text-[#21150c]"
                          : isDarkMode
                            ? "bg-[#1e1914] border-[#312820] text-[#c7bdb0] hover:bg-[#27201a]"
                            : "bg-[#decaa9]/80 border-[#a78a61] text-[#4e4234] hover:bg-[#f5eee1]",
                      )}
                    >
                      <span className="truncate">
                        {opt.id === "music-auto"
                          ? getLocalizedSoundscapeLabel(opt.id, t, opt.label)
                          : getLocalizedSoundscapeShortLabel(opt.id, t, opt.shortLabel)}
                      </span>
                      {isSelected && (
                        <Check className="w-3 h-3 text-amber-500 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Volume */}
            <div className="mt-3 pt-2.5 border-t border-current/10">
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="ambient-popover-volume"
                  className="text-[11px] font-semibold flex items-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5 opacity-75" />
                  {isMusicSoundscape(type) ? t("backgroundMusicVolume") : t("soundscapeVolume")}
                </label>
                <span className="text-[11px] font-mono font-semibold tabular-nums">
                  {Math.round(volume * 100)}%
                </span>
              </div>
              <input
                id="ambient-popover-volume"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) =>
                  soundscapeEngine.setVolume(parseFloat(e.target.value))
                }
                className={cn(
                  "w-full h-1.5 rounded-lg appearance-none cursor-pointer",
                  isDarkMode
                    ? "bg-[#2e2822] accent-amber-500"
                    : "bg-[#e2d8cb] accent-amber-600",
                )}
              />
            </div>
          </div>
          </>,
          document.body,
        )}
    </>
  );
};
