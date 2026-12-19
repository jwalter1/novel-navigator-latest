import React from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Check,
  ChevronRight,
  Globe,
  Image as ImageIcon,
  Languages,
  List,
  LogIn,
  Moon,
  Music,
  Settings,
  Sparkles,
  Sun,
  Volume2,
  Waves,
  WifiOff,
  HardDriveDownload,
  BookmarkCheck,
} from "lucide-react";
import { useOfflineBooks, useOfflineMode } from "../hooks/useOfflineMode";
import { useLanguage } from "../contexts/LanguageContext";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { User } from "../firebase";
import type { DialogueLine, Scene } from "../types";
import {
  analyzePassageCadence,
  computePostNarrationPauseMs,
} from "../lib/narrationPacing";
import { unlockAudio } from "../services/ttsService";
import {
  soundscapeEngine,
  SoundscapeSnapshot,
  SOUNDSCAPE_OPTIONS,
  isMusicSoundscape,
} from "../services/soundscapeService";
import { useTranslatedTexts } from "../hooks/useTranslatedTexts";
import {
  getLocalizedSoundscapeLabel,
  getLocalizedSoundscapeShortLabel,
  getLocalizedStageTextureLabel,
} from "../lib/localizedSoundscapes";
import { renderAtmosphereIcon } from "./AmbientAtmosphereSelector";
import { ModalCloseButton, ModalMaximizeButton } from "./ModalMaximizeButton";
import { PWAInstallButton } from "./PWAInstallButton";
import {
  getPromptOnExitReading,
  setPromptOnExitReading,
  subscribeToShelves,
} from "../services/shelfService";
import {
  clampReadingSpeed,
  formatReadingSpeed,
} from "./ReadingSpeedControl";
import {
  StageTextureOverlay,
  StageTextureType,
  STAGE_TEXTURE_OPTIONS,
  DEFAULT_STAGE_TEXTURE_INTENSITY,
  MIN_STAGE_TEXTURE_INTENSITY,
  MAX_STAGE_TEXTURE_INTENSITY,
} from "./StageTextureOverlay";

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  onSetIsDarkMode: (dark: boolean) => void;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  readerViewMode: "visual" | "stacked";
  onSetReaderViewMode: (mode: "visual" | "stacked") => void;
  readerTypography: "serif" | "sans";
  onSetReaderTypography: (typography: "serif" | "sans") => void;
  stageTexture: StageTextureType;
  stageTextureIntensity: number;
  onChangeStageTexture: (texture: StageTextureType) => void;
  onChangeStageTextureIntensity: (intensity: number) => void;
  readingSpeed: number;
  onSetReadingSpeed: (speed: number) => void;
  isAudioEnabled: boolean;
  onSetIsAudioEnabled: (enabled: boolean) => void;
  onStopAudio: () => void;
  isImmersiveReaderEnabled: boolean;
  onSetIsImmersiveReaderEnabled: (enabled: boolean) => void;
  isAutoAdvance: boolean;
  onSetIsAutoAdvance: (enabled: boolean) => void;
  isVariableNarrationPacing: boolean;
  onSetIsVariableNarrationPacing: (enabled: boolean) => void;
  autoAdvanceDelay: number;
  onSetAutoAdvanceDelay: (delay: number) => void;
  currentDialogue?: DialogueLine | null;
  currentScene?: Scene | null;
  currentDialogueIndex: number;
  onOpenVoiceSettings: () => void;
  ambientSnapshot: SoundscapeSnapshot;
  novelTitle?: string;
  user: User | null;
  onOpenBackgroundSelector: () => void;
  onManageAccount: () => void;
  onLogin: () => void;
  onOpenOfflineLibrary?: () => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  isDarkMode,
  onSetIsDarkMode,
  isMaximized,
  onToggleMaximize,
  readerViewMode,
  onSetReaderViewMode,
  readerTypography,
  onSetReaderTypography,
  stageTexture,
  stageTextureIntensity,
  onChangeStageTexture,
  onChangeStageTextureIntensity,
  readingSpeed,
  onSetReadingSpeed,
  isAudioEnabled,
  onSetIsAudioEnabled,
  onStopAudio,
  isImmersiveReaderEnabled,
  onSetIsImmersiveReaderEnabled,
  isAutoAdvance,
  onSetIsAutoAdvance,
  isVariableNarrationPacing,
  onSetIsVariableNarrationPacing,
  autoAdvanceDelay,
  onSetAutoAdvanceDelay,
  currentDialogue,
  currentScene,
  currentDialogueIndex,
  onOpenVoiceSettings,
  ambientSnapshot,
  novelTitle,
  user,
  onOpenBackgroundSelector,
  onManageAccount,
  onLogin,
  onOpenOfflineLibrary,
}: SettingsModalProps) {
  const ambientSoundscape = ambientSnapshot.type;
  const ambientVolume = ambientSnapshot.volume;
  const { isOffline, isBrowserOnline, manualOfflineMode, setManualOffline } =
    useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const offlineBookCount = new Set(offlineBooks.map((b) => b.novelId)).size;
  const [promptOnExitReading, setPromptOnExitReadingState] = React.useState<boolean>(() =>
    getPromptOnExitReading(),
  );
  React.useEffect(() => {
    setPromptOnExitReadingState(getPromptOnExitReading());
    return subscribeToShelves(() => {
      setPromptOnExitReadingState(getPromptOnExitReading());
    });
  }, [isOpen]);
  const {
    language,
    languageMeta,
    isNonEnglish,
    supportedLanguages,
    setLanguage,
    translateBookText,
    setTranslateBookText,
    bilingualTranslation,
    setBilingualTranslation,
    t,
  } = useLanguage();

  const matchedThemeInfo = React.useMemo(
    () => (isOpen ? soundscapeEngine.getMatchedThemeInfo() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isOpen, ambientSnapshot.resolvedMusic.themeLabel, novelTitle],
  );

  const settingsTextsToTranslate = React.useMemo(() => {
    if (!isOpen || !isNonEnglish) return [] as string[];
    const list: string[] = [];
    for (const o of SOUNDSCAPE_OPTIONS) {
      if (o.description) list.push(o.description);
    }
    for (const m of ambientSnapshot.bookMoods) list.push(m);
    if (ambientSnapshot.resolvedAtmosphere?.reason) {
      list.push(ambientSnapshot.resolvedAtmosphere.reason);
    }
    if (matchedThemeInfo?.themeLabel) {
      list.push(matchedThemeInfo.themeLabel);
    }
    return list;
  }, [
    isOpen,
    isNonEnglish,
    ambientSnapshot.bookMoods,
    ambientSnapshot.resolvedAtmosphere?.reason,
    matchedThemeInfo?.themeLabel,
  ]);

  const trSettings = useTranslatedTexts(settingsTextsToTranslate, {
    enabled: isOpen && isNonEnglish,
  });

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={cn(
            "fixed inset-0 z-[110] flex items-center justify-center modal-safe-backdrop bg-black/60 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-modal-title"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "max-w-xl w-full max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col rounded-xl border shadow-2xl overflow-hidden transition-colors duration-300",
              isDarkMode
                ? "bg-[#191613] text-[#ece6dd] border-[#3d342b]"
                : "bg-[#decaa9] text-[#21150c] border-[#96784e]",
              isMaximized && "modal-maximized-panel",
            )}
          >
            {/* Header */}
            <div
              className={cn(
                "px-5 py-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0",
                isDarkMode
                  ? "bg-[#1f1a16] border-[#352c23]"
                  : "bg-[#d4bc97] border-[#a78a61]",
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Settings className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h2
                    id="settings-modal-title"
                    className="text-xl sm:text-2xl font-bold font-serif tracking-tight truncate"
                  >
                    {t("settingsTitle")}
                  </h2>
                </div>
                <p
                  className={cn(
                    "text-xs font-sans mt-0.5 truncate",
                    isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                  )}
                >
                  {t("settingsSubtitle")}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={onToggleMaximize}
                  className={cn(
                    "h-8 w-8 rounded-lg",
                    isDarkMode
                      ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                      : "text-[#3d2817] hover:text-[#241910] hover:bg-black/5",
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  ariaLabel={t("closeSettings")}
                  title={`${t("closeSettings")} (Esc)`}
                />
              </div>
            </div>

            {/* Scrollable Body */}
            <div
              className={cn(
                "flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-5 py-5 sm:px-6 touch-pan-y",
                isDarkMode
                  ? "sidebar-scrollbar-dark"
                  : "sidebar-scrollbar-light",
              )}
            >
              <div className="space-y-6 font-sans">
                {/* Appearance */}
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{t("themeLabel")}</div>
                    <p
                      className={cn(
                        "text-xs mt-0.5",
                        isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                      )}
                    >
                      {t("themeDescription")}
                    </p>
                  </div>
                  <div
                    className={cn(
                      "inline-flex items-center p-1 rounded-lg border shrink-0",
                      isDarkMode
                        ? "bg-[#141210] border-[#352c23]"
                        : "bg-[#f1e9dd] border-[#dfd4c5]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSetIsDarkMode(false)}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                        !isDarkMode
                          ? "bg-white text-[#21150c] shadow-sm"
                          : "text-[#b6a897] hover:text-white",
                      )}
                    >
                      <Sun className="w-3.5 h-3.5 text-amber-600" />
                      <span>{t("lightPaper")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetIsDarkMode(true)}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                        isDarkMode
                          ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                          : "text-[#6b5b49] hover:text-[#2d1f13]",
                      )}
                    >
                      <Moon className="w-3.5 h-3.5 text-amber-500" />
                      <span>{t("darkModeLabel")}</span>
                    </button>
                  </div>
                </div>

                {/* Language & Live Translation */}
                <div
                  className={cn(
                    "pt-5 border-t space-y-3",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold flex items-center gap-1.5">
                        <Globe className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>{t("languageSectionTitle")}</span>
                      </div>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("languageSectionDescription")}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "text-[11px] font-semibold px-2 py-0.5 rounded-md border shrink-0",
                        isDarkMode
                          ? "bg-[#141210] border-[#352c23] text-amber-300"
                          : "bg-[#f1e9dd] border-[#c8b290] text-[#5c360b]",
                      )}
                    >
                      {languageMeta.nativeName}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {supportedLanguages.map((item) => {
                      const active = item.code === language;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => setLanguage(item.code)}
                          aria-pressed={active}
                          className={cn(
                            "px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer flex items-center justify-between gap-1",
                            active
                              ? isDarkMode
                                ? "bg-amber-500/20 border-amber-500/60 text-amber-200 font-semibold"
                                : "bg-[#c9ab7a]/75 border-[#8f5e24] text-[#241305] font-semibold"
                              : isDarkMode
                                ? "bg-[#141210] border-[#302821] text-[#cfc5b7] hover:bg-[#221d18]"
                                : "bg-[#f1e9dd]/80 border-[#d5c3a7] text-[#3a2614] hover:bg-[#e7d6ba]",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs leading-tight truncate">
                              {item.nativeName}
                            </div>
                            <div
                              className={cn(
                                "text-[10px] leading-tight truncate",
                                active
                                  ? isDarkMode
                                    ? "text-amber-300/80"
                                    : "text-[#5c3812]"
                                  : isDarkMode
                                    ? "text-[#8d8172]"
                                    : "text-[#6f573d]",
                              )}
                            >
                              {item.englishName}
                            </div>
                          </div>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  {isNonEnglish && (
                    <div
                      className={cn(
                        "rounded-lg border p-3 space-y-2.5",
                        isDarkMode
                          ? "bg-[#141210] border-[#302821]"
                          : "bg-[#f1e9dd]/75 border-[#d5c3a7]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold flex items-center gap-1.5">
                            <Languages className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>{t("autoTranslateBookText")}</span>
                          </div>
                          <p
                            className={cn(
                              "text-[11px] mt-0.5",
                              isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                            )}
                          >
                            {t("autoTranslateBookTextDesc", {
                              language: languageMeta.nativeName,
                            })}
                          </p>
                        </div>
                        <button
                          type="button"
                          dir="ltr"
                          role="switch"
                          aria-checked={translateBookText}
                          onClick={() => setTranslateBookText(!translateBookText)}
                          className={cn(
                            "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                            translateBookText
                              ? "bg-amber-600"
                              : isDarkMode
                                ? "bg-[#352c23]"
                                : "bg-[#bca788]",
                          )}
                        >
                          <span
                            className={cn(
                              "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
                              translateBookText ? "translate-x-4.5" : "translate-x-1",
                            )}
                          />
                        </button>
                      </div>

                      {translateBookText && (
                        <div
                          className={cn(
                            "flex items-center justify-between gap-3 pt-2.5 border-t",
                            isDarkMode ? "border-[#2a231c]" : "border-[#dfd1ba]",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium">
                              {t("bilingualDisplay")}
                            </div>
                            <p
                              className={cn(
                                "text-[11px] mt-0.5",
                                isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                              )}
                            >
                              {t("bilingualDisplayDesc")}
                            </p>
                          </div>
                          <button
                            type="button"
                            dir="ltr"
                            role="switch"
                            aria-checked={bilingualTranslation}
                            onClick={() =>
                              setBilingualTranslation(!bilingualTranslation)
                            }
                            className={cn(
                              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                              bilingualTranslation
                                ? "bg-amber-600"
                                : isDarkMode
                                  ? "bg-[#352c23]"
                                  : "bg-[#bca788]",
                            )}
                          >
                            <span
                              className={cn(
                                "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
                                bilingualTranslation
                                  ? "translate-x-4.5"
                                  : "translate-x-1",
                              )}
                            />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Reader View Mode */}
                <div
                  className={cn(
                    "flex items-center justify-between gap-4 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{t("readingViewLabel")}</div>
                    <p
                      className={cn(
                        "text-xs mt-0.5",
                        isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                      )}
                    >
                      {t("readingViewDescription")}
                    </p>
                  </div>
                  <div
                    className={cn(
                      "inline-flex items-center p-1 rounded-lg border shrink-0",
                      isDarkMode
                        ? "bg-[#141210] border-[#352c23]"
                        : "bg-[#f1e9dd] border-[#dfd4c5]",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSetReaderViewMode("visual")}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                        readerViewMode === "visual"
                          ? isDarkMode
                            ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                            : "bg-[#decaa9] text-[#21150c] shadow-sm"
                          : isDarkMode
                            ? "text-[#b6a897] hover:text-white"
                            : "text-[#6b5b49] hover:text-[#2d1f13]",
                      )}
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t("visualMode")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudio();
                        onSetReaderViewMode("stacked");
                      }}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                        readerViewMode === "stacked"
                          ? isDarkMode
                            ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                            : "bg-[#decaa9] text-[#21150c] shadow-sm"
                          : isDarkMode
                            ? "text-[#b6a897] hover:text-white"
                            : "text-[#6b5b49] hover:text-[#2d1f13]",
                      )}
                    >
                      <List className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t("stackedMode")}</span>
                    </button>
                  </div>
                </div>

                {/* Typography */}
                <div
                  className={cn(
                    "flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{t("typographyLabel")}</div>
                    <p
                      className={cn(
                        "text-xs mt-0.5",
                        isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                      )}
                    >
                      {t("typographyDescription")}
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label="Reader typography"
                    className={cn(
                      "inline-flex items-center p-1 rounded-lg border shrink-0 self-start sm:self-auto",
                      isDarkMode
                        ? "bg-[#141210] border-[#352c23]"
                        : "bg-[#f1e9dd] border-[#dfd4c5]",
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={readerTypography === "serif"}
                      onClick={() => onSetReaderTypography("serif")}
                      className={cn(
                        "px-3 py-1.5 rounded-md font-reader-serif text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap",
                        readerTypography === "serif"
                          ? isDarkMode
                            ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                            : "bg-[#decaa9] text-[#21150c] shadow-sm"
                          : isDarkMode
                            ? "text-[#b6a897] hover:text-white"
                            : "text-[#6b5b49] hover:text-[#2d1f13]",
                      )}
                    >
                      Cormorant Garamond
                    </button>
                    <button
                      type="button"
                      aria-pressed={readerTypography === "sans"}
                      onClick={() => onSetReaderTypography("sans")}
                      className={cn(
                        "px-3 py-1.5 rounded-md font-reader-sans text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                        readerTypography === "sans"
                          ? isDarkMode
                            ? "bg-[#2a231c] text-[#ece6dd] shadow-sm"
                            : "bg-[#decaa9] text-[#21150c] shadow-sm"
                          : isDarkMode
                            ? "text-[#b6a897] hover:text-white"
                            : "text-[#6b5b49] hover:text-[#2d1f13]",
                      )}
                    >
                      Inter
                    </button>
                  </div>
                </div>

                {/* Stage Surface Texture */}
                <div
                  className={cn(
                    "space-y-3 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        {t("stageSurfaceTexture")}
                      </div>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("stageSurfaceTextureDesc")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 pt-0.5">
                      {stageTexture !== "none" && (() => {
                        const activeOpt = STAGE_TEXTURE_OPTIONS.find(
                          (o) => o.id === stageTexture,
                        );
                        const defaultVal =
                          activeOpt?.defaultIntensity ||
                          DEFAULT_STAGE_TEXTURE_INTENSITY;
                        return Math.abs(stageTextureIntensity - defaultVal) >
                          0.015 ? (
                          <button
                            type="button"
                            onClick={() =>
                              onChangeStageTextureIntensity(defaultVal)
                            }
                            className={cn(
                              "text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer",
                              isDarkMode
                                ? "text-amber-300"
                                : "text-amber-700",
                            )}
                          >
                            {t("reset")}
                          </button>
                        ) : null;
                      })()}
                      <span
                        className={cn(
                          "text-xs font-mono tabular-nums whitespace-nowrap",
                          isDarkMode ? "text-[#c4a77d]" : "text-[#6b5b49]",
                        )}
                      >
                        {(() => {
                          const activeOpt = STAGE_TEXTURE_OPTIONS.find(
                            (o) => o.id === stageTexture,
                          );
                          if (!activeOpt || activeOpt.id === "none") {
                            return t("off");
                          }
                          return `${Math.round(stageTextureIntensity * 100)}%`;
                        })()}
                      </span>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                    role="radiogroup"
                    aria-label={t("stageSurfaceTexture")}
                  >
                    {STAGE_TEXTURE_OPTIONS.map((option) => {
                      const isActive = stageTexture === option.id;
                      const swatchIntensity = isActive
                        ? stageTextureIntensity
                        : option.defaultIntensity;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          onClick={() => onChangeStageTexture(option.id)}
                          className={cn(
                            "group text-left rounded-lg border overflow-hidden transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60",
                            isActive
                              ? isDarkMode
                                ? "border-[#c4a77d] bg-[#241e19]"
                                : "border-[#8b7355] bg-[#decaa9] shadow-xs"
                              : isDarkMode
                                ? "border-[#352c23] bg-[#141210] hover:border-[#5a4a3a]"
                                : "border-[#dfd4c5] bg-[#decaa9]/75 hover:border-[#b9a68f]",
                          )}
                        >
                          <div
                            className={cn(
                              "relative h-14 w-full overflow-hidden",
                              option.id === "none"
                                ? isDarkMode
                                  ? "bg-gradient-to-br from-[#1f1b17] to-[#0f0d0b]"
                                  : "bg-gradient-to-br from-[#f2ece0] to-[#dfd5c4]"
                                : "bg-[#d6c9b4]",
                            )}
                          >
                            {option.id !== "none" && (
                              <StageTextureOverlay
                                texture={option.id}
                                intensity={swatchIntensity}
                                variant="swatch"
                              />
                            )}
                            {isActive && (
                              <div className="absolute top-1.5 right-1.5 rounded bg-[#8b7355] text-white p-0.5 shadow-sm">
                                <Check className="w-2.5 h-2.5" />
                              </div>
                            )}
                          </div>
                          <div className="px-2.5 py-2">
                            <div
                              className={cn(
                                "text-xs font-medium truncate",
                                isDarkMode
                                  ? "text-[#ece6dd]"
                                  : "text-[#21150c]",
                              )}
                            >
                              {getLocalizedStageTextureLabel(option.id, t)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {stageTexture !== "none" && (
                    <div className="space-y-1.5 pt-1">
                      <input
                        id="settings-stage-texture-intensity"
                        type="range"
                        min={Math.round(MIN_STAGE_TEXTURE_INTENSITY * 100)}
                        max={Math.round(MAX_STAGE_TEXTURE_INTENSITY * 100)}
                        step={1}
                        value={Math.round(stageTextureIntensity * 100)}
                        onChange={(e) =>
                          onChangeStageTextureIntensity(
                            Number(e.target.value) / 100,
                          )
                        }
                        aria-label="Stage surface texture intensity"
                        className={cn(
                          "w-full h-2 rounded-lg appearance-none cursor-pointer",
                          isDarkMode
                            ? "bg-[#2e2822] accent-[#d4c5b0]"
                            : "bg-[#e2d8cb] accent-[#2c241a]",
                        )}
                      />
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span
                          className={cn(
                            isDarkMode
                              ? "text-[#9c9284]"
                              : "text-[#7a6b59]",
                          )}
                        >
                          {Math.round(MIN_STAGE_TEXTURE_INTENSITY * 100)}% {t("subtle")}
                        </span>
                        <span
                          className={cn(
                            isDarkMode
                              ? "text-[#9c9284]"
                              : "text-[#7a6b59]",
                          )}
                        >
                          {Math.round(MAX_STAGE_TEXTURE_INTENSITY * 100)}% {t("full")}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Reading Speed */}
                <div
                  className={cn(
                    "space-y-3 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label
                        htmlFor="settings-reading-speed"
                        className="text-sm font-semibold block"
                      >
                        {t("readingSpeed")}
                      </label>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("readingSpeedDesc")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {Math.abs(readingSpeed - 1.0) > 0.02 && (
                        <button
                          type="button"
                          onClick={() => onSetReadingSpeed(1.0)}
                          className={cn(
                            "text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer",
                            isDarkMode
                              ? "text-amber-300"
                              : "text-amber-700",
                          )}
                        >
                          {t("reset")}
                        </button>
                      )}
                      <span
                        className={cn(
                          "font-mono text-sm font-semibold tabular-nums px-2.5 py-1 rounded-md border",
                          isDarkMode
                            ? "bg-[#211c18] border-[#383027] text-[#ece6dd]"
                            : "bg-[#decaa9] border-[#dfd4c5] text-[#21150c]",
                        )}
                      >
                        {formatReadingSpeed(readingSpeed)}
                      </span>
                    </div>
                  </div>

                  <input
                    id="settings-reading-speed"
                    type="range"
                    min="0.5"
                    max="2.5"
                    step="0.05"
                    value={clampReadingSpeed(readingSpeed)}
                    onChange={(e) =>
                      onSetReadingSpeed(parseFloat(e.target.value))
                    }
                    className={cn(
                      "w-full h-2 rounded-lg appearance-none cursor-pointer",
                      isDarkMode
                        ? "bg-[#2e2822] accent-[#d4c5b0]"
                        : "bg-[#e2d8cb] accent-[#2c241a]",
                    )}
                  />

                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "text-[11px] tabular-nums",
                        isDarkMode ? "text-[#9c9284]" : "text-[#7a6b59]",
                      )}
                    >
                      {t("slower")}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[0.75, 1.0, 1.25, 1.5, 2.0].map((preset) => {
                        const isActive =
                          Math.abs(readingSpeed - preset) < 0.025;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => onSetReadingSpeed(preset)}
                            className={cn(
                              "px-2 py-0.5 rounded text-[11px] font-mono tabular-nums border transition-colors cursor-pointer",
                              isActive
                                ? isDarkMode
                                  ? "bg-[#d4c5b0] text-[#181512] border-transparent font-semibold"
                                  : "bg-[#2c241a] text-white border-transparent font-semibold"
                                : isDarkMode
                                  ? "bg-[#211c18] border-[#352c23] text-[#b8afa2] hover:border-[#524538]"
                                  : "bg-[#decaa9] border-[#dfd4c5] text-[#3d2817] hover:border-[#b9a68f]",
                            )}
                          >
                            {formatReadingSpeed(preset)}
                          </button>
                        );
                      })}
                    </div>
                    <span
                      className={cn(
                        "text-[11px] tabular-nums",
                        isDarkMode ? "text-[#9c9284]" : "text-[#7a6b59]",
                      )}
                    >
                      {t("faster")}
                    </span>
                  </div>
                </div>

                {/* Narration & Auto-Advance */}
                <div
                  className={cn(
                    "space-y-4 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        {t("voiceNarration")}
                      </div>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("voiceNarrationDesc")}
                      </p>
                    </div>
                    <div
                      className={cn(
                        "inline-flex items-center p-1 rounded-lg border shrink-0",
                        isDarkMode
                          ? "bg-[#141210] border-[#352c23]"
                          : "bg-[#f1e9dd] border-[#dfd4c5]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!isAudioEnabled) onSetIsAudioEnabled(true);
                        }}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                          isAudioEnabled
                            ? isDarkMode
                              ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                              : "bg-[#2c241a] text-white font-semibold"
                            : isDarkMode
                              ? "text-[#a89b8b] hover:text-white"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                        )}
                      >
                        {t("on")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isAudioEnabled) {
                            onStopAudio();
                            onSetIsAudioEnabled(false);
                          }
                        }}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                          !isAudioEnabled
                            ? isDarkMode
                              ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                              : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                            : isDarkMode
                              ? "text-[#a89b8b] hover:text-white"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                        )}
                      >
                        {t("off")}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        {t("immersiveReader")}
                      </div>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("immersiveReaderDesc")}
                      </p>
                    </div>
                    <div
                      className={cn(
                        "inline-flex items-center p-1 rounded-lg border shrink-0",
                        isDarkMode
                          ? "bg-[#141210] border-[#352c23]"
                          : "bg-[#f1e9dd] border-[#dfd4c5]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSetIsImmersiveReaderEnabled(true)}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                          isImmersiveReaderEnabled
                            ? isDarkMode
                              ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                              : "bg-[#2c241a] text-white font-semibold"
                            : isDarkMode
                              ? "text-[#a89b8b] hover:text-white"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                        )}
                      >
                        {t("on")}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetIsImmersiveReaderEnabled(false)}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                          !isImmersiveReaderEnabled
                            ? isDarkMode
                              ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                              : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                            : isDarkMode
                              ? "text-[#a89b8b] hover:text-white"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                        )}
                      >
                        {t("off")}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">
                        {t("autoAdvance")}
                      </div>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("autoAdvanceDesc")}
                      </p>
                    </div>
                    <div
                      className={cn(
                        "inline-flex items-center p-1 rounded-lg border shrink-0",
                        isDarkMode
                          ? "bg-[#141210] border-[#352c23]"
                          : "bg-[#f1e9dd] border-[#dfd4c5]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSetIsAutoAdvance(true)}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                          isAutoAdvance
                            ? isDarkMode
                              ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                              : "bg-[#2c241a] text-white font-semibold"
                            : isDarkMode
                              ? "text-[#a89b8b] hover:text-white"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                        )}
                      >
                        {t("on")}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetIsAutoAdvance(false)}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                          !isAutoAdvance
                            ? isDarkMode
                              ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                              : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                            : isDarkMode
                              ? "text-[#a89b8b] hover:text-white"
                              : "text-[#6b5b49] hover:text-[#2d1f13]",
                        )}
                      >
                        {t("off")}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">
                          {t("variablePacing")}
                        </div>
                        <p
                          className={cn(
                            "text-xs mt-0.5",
                            isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                          )}
                        >
                          {isVariableNarrationPacing
                            ? t("variablePacingDynamicDesc")
                            : t("variablePacingStaticDesc")}
                        </p>
                      </div>
                      <div
                        className={cn(
                          "inline-flex items-center p-1 rounded-lg border shrink-0",
                          isDarkMode
                            ? "bg-[#141210] border-[#352c23]"
                            : "bg-[#f1e9dd] border-[#dfd4c5]",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => onSetIsVariableNarrationPacing(true)}
                          className={cn(
                            "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                            isVariableNarrationPacing
                              ? isDarkMode
                                ? "bg-[#d4c5b0] text-[#181512] font-semibold"
                                : "bg-[#2c241a] text-white font-semibold"
                              : isDarkMode
                                ? "text-[#a89b8b] hover:text-white"
                                : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          {t("dynamic")}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetIsVariableNarrationPacing(false)}
                          className={cn(
                            "px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                            !isVariableNarrationPacing
                              ? isDarkMode
                                ? "bg-[#2a231c] text-[#ece6dd] font-semibold"
                                : "bg-[#decaa9] text-[#21150c] shadow-sm font-semibold"
                              : isDarkMode
                                ? "text-[#a89b8b] hover:text-white"
                                : "text-[#6b5b49] hover:text-[#2d1f13]",
                          )}
                        >
                          {t("staticLabel")}
                        </button>
                      </div>
                    </div>

                    {currentDialogue && (() => {
                      const nextCharId =
                        currentScene?.dialogue?.[currentDialogueIndex + 1]
                          ?.characterId;
                      const analysis = analyzePassageCadence({
                        text: currentDialogue.text,
                        characterId: currentDialogue.characterId,
                        nextCharacterId: nextCharId,
                        emotion: currentDialogue.emotion,
                      });
                      const previewPauseMs = computePostNarrationPauseMs({
                        text: currentDialogue.text,
                        characterId: currentDialogue.characterId,
                        nextCharacterId: nextCharId,
                        emotion: currentDialogue.emotion,
                        baseDelaySeconds: autoAdvanceDelay,
                        variablePacing: isVariableNarrationPacing,
                        readingSpeed,
                      });
                      const kindLabel =
                        analysis.cadenceKind === "dialogue-heavy"
                          ? "Dialogue-heavy passage"
                          : analysis.cadenceKind === "conversational"
                            ? "Conversational passage"
                            : "Narrative passage";
                      return (
                        <div
                          className={cn(
                            "px-3 py-2 rounded-lg border text-[11px] flex items-center justify-between gap-3",
                            isDarkMode
                              ? "bg-[#211c18]/70 border-[#352c23] text-[#c7bba9]"
                              : "bg-[#d4bc97] border-[#a78a61] text-[#3d2817]",
                          )}
                        >
                          <span>
                            Current: <strong className="font-semibold">{kindLabel}</strong>
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            {(previewPauseMs / 1000).toFixed(2)}s pause
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  {isAutoAdvance && (
                    <div
                      className={cn(
                        "p-3.5 rounded-lg border space-y-2.5",
                        isDarkMode
                          ? "bg-[#211c18] border-[#352c23]"
                          : "bg-[#decaa9]/80 border-[#a78a61]",
                      )}
                    >
                      <div className="flex justify-between items-center gap-2">
                        <label
                          htmlFor="settings-auto-advance-delay"
                          className="text-xs font-semibold"
                        >
                          {isVariableNarrationPacing
                            ? t("baseDelayAfterAudio")
                            : t("delayAfterAudio")}
                        </label>
                        <span className="font-mono text-xs font-semibold tabular-nums">
                          {autoAdvanceDelay.toFixed(1)}s
                          {isVariableNarrationPacing ? " + dynamic" : ""}
                        </span>
                      </div>
                      <input
                        id="settings-auto-advance-delay"
                        type="range"
                        min="0"
                        max="5.0"
                        step="0.5"
                        value={autoAdvanceDelay}
                        onChange={(e) =>
                          onSetAutoAdvanceDelay(parseFloat(e.target.value))
                        }
                        className={cn(
                          "w-full h-1.5 rounded-lg appearance-none cursor-pointer",
                          isDarkMode
                            ? "bg-[#2e2822] accent-[#d4c5b0]"
                            : "bg-[#e2d8cb] accent-[#2c241a]",
                        )}
                      />
                    </div>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    className={cn(
                      "w-full rounded-lg flex items-center justify-between px-4 h-10 text-xs font-semibold cursor-pointer",
                      isDarkMode
                        ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                        : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                    )}
                    onClick={() => {
                      onClose();
                      onOpenVoiceSettings();
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>{t("characterVoiceSettings")}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 opacity-60" />
                  </Button>
                </div>

                {/* Ambient Soundscapes & Light Thematic Music */}
                <div
                  className={cn(
                    "space-y-3.5 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Waves className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="text-sm font-semibold">
                          {t("ambientAtmosphereMusic")}
                        </span>
                      </div>
                      <p
                        className={cn(
                          "text-xs mt-0.5",
                          isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                        )}
                      >
                        {t("ambientAtmosphereMusicDesc")}
                      </p>
                    </div>
                    {ambientSoundscape !== "none" && (
                      <span
                        className={cn(
                          "text-[11px] font-medium tabular-nums shrink-0",
                          isDarkMode ? "text-amber-300" : "text-amber-700",
                        )}
                      >
                        {ambientSoundscape === "ambient-auto" && ambientSnapshot.resolvedAtmosphere
                          ? `${t("ambientAutoShort")} (${getLocalizedSoundscapeShortLabel(ambientSnapshot.resolvedAtmosphere.soundscapeId, t, ambientSnapshot.resolvedAtmosphere.shortLabel)})`
                          : getLocalizedSoundscapeShortLabel(ambientSoundscape, t)}{" "}
                        · {Math.round(ambientVolume * 100)}%
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={cn(
                          "text-[11px] uppercase tracking-wider font-semibold",
                          isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                        )}
                      >
                        {t("ambientAtmosphere")}
                      </div>
                      {ambientSnapshot.bookMoods.length > 0 && (
                        <span
                          className={cn(
                            "text-[11px] truncate",
                            isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                          )}
                        >
                          {t("ambientMoodLabel")} {ambientSnapshot.bookMoods.map((m) => trSettings(m)).join(" · ")}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {SOUNDSCAPE_OPTIONS.filter(
                        (o) =>
                          o.category === "auto" ||
                          o.category === "environment" ||
                          o.category === "none",
                      ).map((opt) => {
                        const isSelected = ambientSoundscape === opt.id;
                        const isAuto = opt.id === "ambient-auto";
                        const resolvedAtmo = isAuto
                          ? ambientSnapshot.resolvedAtmosphere
                          : null;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              soundscapeEngine.setSoundscape(opt.id);
                            }}
                            className={cn(
                              "flex flex-col items-start p-3 text-left border rounded-lg transition-colors cursor-pointer",
                              isAuto && "col-span-2",
                              isSelected
                                ? isDarkMode
                                  ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                                  : "bg-[#f8f1e4] border-amber-700/50 text-[#21150c]"
                                : isDarkMode
                                  ? "border-[#352c23] bg-[#211c18] text-[#b8afa2] hover:bg-[#2a231c]"
                                  : "border-[#a78a61] bg-[#decaa9] text-[#3d2817] hover:bg-[#f6f1e7]",
                            )}
                          >
                            <div className="flex items-center justify-between w-full mb-1">
                              <div className="flex items-center gap-2 min-w-0">
                                {renderAtmosphereIcon(
                                  opt.id,
                                  cn(
                                    "w-4 h-4 shrink-0",
                                    isSelected
                                      ? "text-amber-600 dark:text-amber-400"
                                      : isDarkMode
                                        ? "text-[#8c8275]"
                                        : "text-[#8c7b68]",
                                  ),
                                )}
                                <span className="text-xs font-semibold truncate">
                                  {getLocalizedSoundscapeLabel(opt.id, t, opt.label)}
                                </span>
                                {isAuto && resolvedAtmo && (
                                  <span
                                    className={cn(
                                      "text-[10px] font-medium px-1.5 py-0.5 rounded truncate",
                                      ambientSnapshot.isCrossfading
                                        ? "bg-amber-500/25 text-amber-300 animate-pulse"
                                        : isDarkMode
                                          ? "bg-amber-500/15 text-amber-300"
                                          : "bg-amber-100 text-amber-800",
                                    )}
                                  >
                                    {getLocalizedSoundscapeLabel(resolvedAtmo.soundscapeId, t, resolvedAtmo.label)}
                                  </span>
                                )}
                              </div>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              )}
                            </div>
                            <span
                              className={cn(
                                "text-[11px] line-clamp-2 leading-snug",
                                isDarkMode
                                  ? "text-[#9c9284]"
                                  : "text-[#6b5b49]",
                              )}
                            >
                              {isAuto && resolvedAtmo
                                ? `${t("ambientMatchedLabel")} ${trSettings(resolvedAtmo.reason)}`
                                : trSettings(opt.description)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={cn(
                          "text-[11px] uppercase tracking-wider font-semibold",
                          isDarkMode ? "text-[#9c9284]" : "text-[#7a6b58]",
                        )}
                      >
                        {t("lightThematicMusic")}
                      </div>
                      {novelTitle && (
                        <span
                          className={cn(
                            "text-[11px] truncate",
                            isDarkMode ? "text-[#a89b8b]" : "text-[#6b5b49]",
                          )}
                        >
                          {t("ambientAutoMatchLabel")} {trSettings(matchedThemeInfo?.themeLabel ?? soundscapeEngine.getMatchedThemeInfo().themeLabel)}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      {SOUNDSCAPE_OPTIONS.filter((o) => o.category === "music").map((opt) => {
                        const isSelected = ambientSoundscape === opt.id;
                        const isAuto = opt.id === "music-auto";
                        const matchedInfo = isAuto
                          ? soundscapeEngine.getMatchedThemeInfo()
                          : null;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              soundscapeEngine.setSoundscape(opt.id);
                            }}
                            className={cn(
                              "flex flex-col items-start p-3 text-left border rounded-lg transition-colors cursor-pointer",
                              isAuto && "col-span-2",
                              isSelected
                                ? isDarkMode
                                  ? "bg-[#2a2219] border-amber-500/60 text-[#f5efe6]"
                                  : "bg-[#f8f1e4] border-amber-700/50 text-[#21150c]"
                                : isDarkMode
                                  ? "border-[#352c23] bg-[#211c18] text-[#b8afa2] hover:bg-[#2a231c]"
                                  : "border-[#a78a61] bg-[#decaa9] text-[#3d2817] hover:bg-[#f6f1e7]",
                            )}
                          >
                            <div className="flex items-center justify-between w-full mb-1">
                              <div className="flex items-center gap-2 min-w-0">
                                {isAuto ? (
                                  <Sparkles
                                    className={cn(
                                      "w-4 h-4 shrink-0",
                                      isSelected
                                        ? "text-amber-600 dark:text-amber-400"
                                        : isDarkMode
                                          ? "text-[#8c8275]"
                                          : "text-[#8c7b68]",
                                    )}
                                  />
                                ) : (
                                  <Music
                                    className={cn(
                                      "w-4 h-4 shrink-0",
                                      isSelected
                                        ? "text-amber-600 dark:text-amber-400"
                                        : isDarkMode
                                          ? "text-[#8c8275]"
                                          : "text-[#8c7b68]",
                                    )}
                                  />
                                )}
                                <span className="text-xs font-semibold truncate">
                                  {getLocalizedSoundscapeLabel(opt.id, t, opt.label)}
                                </span>
                                {isAuto && matchedInfo && (
                                  <span
                                    className={cn(
                                      "text-[10px] font-medium px-1.5 py-0.5 rounded truncate",
                                      isDarkMode
                                        ? "bg-amber-500/15 text-amber-300"
                                        : "bg-amber-100 text-amber-800",
                                    )}
                                  >
                                    {trSettings(matchedInfo.themeLabel)}
                                  </span>
                                )}
                              </div>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              )}
                            </div>
                            <span
                              className={cn(
                                "text-[11px] line-clamp-2 leading-snug",
                                isDarkMode
                                  ? "text-[#9c9284]"
                                  : "text-[#6b5b49]",
                              )}
                            >
                              {trSettings(opt.description)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {ambientSoundscape !== "none" && (
                    <div
                      className={cn(
                        "p-3.5 rounded-lg border space-y-2",
                        isDarkMode
                          ? "bg-[#211c18] border-[#352c23]"
                          : "bg-[#decaa9]/80 border-[#a78a61]",
                      )}
                    >
                      <div className="flex justify-between items-center">
                        <label
                          htmlFor="settings-soundscape-volume"
                          className="text-xs font-semibold"
                        >
                          {isMusicSoundscape(ambientSoundscape)
                            ? t("backgroundMusicVolume")
                            : t("soundscapeVolume")}
                        </label>
                        <span className="font-mono text-xs font-semibold tabular-nums">
                          {Math.round(ambientVolume * 100)}%
                        </span>
                      </div>
                      <input
                        id="settings-soundscape-volume"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={ambientVolume}
                        onChange={(e) => {
                          soundscapeEngine.setVolume(
                            parseFloat(e.target.value),
                          );
                        }}
                        className={cn(
                          "w-full h-1.5 rounded-lg appearance-none cursor-pointer",
                          isDarkMode
                            ? "bg-[#2e2822] accent-amber-500"
                            : "bg-[#e2d8cb] accent-amber-600",
                        )}
                      />
                    </div>
                  )}
                </div>

                {/* Visuals & Cloud Sync */}
                <div
                  className={cn(
                    "space-y-3 pt-5 border-t",
                    isDarkMode ? "border-[#2e261f]" : "border-[#e6dac8]",
                  )}
                >
                  <div className="text-sm font-semibold">
                    {t("visualsAndStorage")}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {user?.email === "jwalter1@gmail.com" && currentScene && (
                      <Button
                        type="button"
                        variant="outline"
                        className={cn(
                          "rounded-lg flex items-center justify-center gap-2 h-10 text-xs font-semibold cursor-pointer",
                          isDarkMode
                            ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                            : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                        )}
                        onClick={() => {
                          onClose();
                          onOpenBackgroundSelector();
                        }}
                      >
                        <ImageIcon className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{t("stageImage")}</span>
                      </Button>
                    )}
                  </div>

                  <div className="pt-1 space-y-2">
                    {user ? (
                      <Button
                        type="button"
                        variant="outline"
                        className={cn(
                          "w-full h-10 rounded-lg text-xs font-sans font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors",
                          isDarkMode
                            ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                            : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                        )}
                        onClick={() => {
                          onClose();
                          onManageAccount();
                        }}
                      >
                        <span>{t("accountSettings")}</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className={cn(
                          "w-full h-10 rounded-lg text-xs font-sans font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors",
                          isDarkMode
                            ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                            : "border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                        )}
                        onClick={() => {
                          onClose();
                          onLogin();
                        }}
                      >
                        <LogIn className="w-4 h-4 shrink-0" />
                        <span>{t("signInProviders")}</span>
                      </Button>
                    )}
                    {/* Shelf Reminder on Exiting Reading Mode */}
                    <div
                      className={cn(
                        "rounded-lg border p-3",
                        isDarkMode
                          ? "border-[#3d342b] bg-[#211c18]"
                          : "border-[#b4966c] bg-[#e6d3b3]/70",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-sans font-semibold">
                            <BookmarkCheck
                              className={cn(
                                "w-3.5 h-3.5 shrink-0",
                                promptOnExitReading ? "text-amber-500" : "opacity-65",
                              )}
                            />
                            <span>{t("shelfReminderExitTitle")}</span>
                          </div>
                          <p
                            className={cn(
                              "text-[11px] font-sans mt-0.5",
                              isDarkMode ? "text-[#9c9284]" : "text-[#5b432a]",
                            )}
                          >
                            {t("shelfReminderExitDesc")}
                          </p>
                        </div>
                        <button
                          type="button"
                          dir="ltr"
                          role="switch"
                          aria-checked={promptOnExitReading}
                          aria-label={t("shelfReminderExitTitle")}
                          onClick={() => setPromptOnExitReading(!promptOnExitReading)}
                          className={cn(
                            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer",
                            promptOnExitReading
                              ? "bg-amber-600 border-amber-500"
                              : isDarkMode
                                ? "bg-[#2d2620] border-[#453a2f]"
                                : "bg-[#cbb38e] border-[#96784e]",
                          )}
                        >
                          <span
                            className={cn(
                              "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
                              promptOnExitReading ? "translate-x-6" : "translate-x-1",
                            )}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Offline Mode & Downloads */}
                    <div
                      className={cn(
                        "rounded-lg border p-3 space-y-2.5",
                        isDarkMode
                          ? "border-[#3d342b] bg-[#211c18]"
                          : "border-[#b4966c] bg-[#e6d3b3]/70",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-sans font-semibold">
                            <WifiOff
                              className={cn(
                                "w-3.5 h-3.5 shrink-0",
                                isOffline ? "text-amber-500" : "opacity-65",
                              )}
                            />
                            <span>{t("offlineModeToggle")}</span>
                          </div>
                          <p
                            className={cn(
                              "text-[11px] font-sans mt-0.5",
                              isDarkMode ? "text-[#9c9284]" : "text-[#5b432a]",
                            )}
                          >
                            {!isBrowserOnline
                              ? t("offlineAutoDetected")
                              : manualOfflineMode
                                ? t("offlineCacheReading")
                                : t("offlineReadyCount", { count: offlineBookCount })}
                          </p>
                        </div>
                        <button
                          type="button"
                          dir="ltr"
                          role="switch"
                          aria-checked={isOffline}
                          disabled={!isBrowserOnline}
                          onClick={() => setManualOffline(!manualOfflineMode)}
                          className={cn(
                            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors",
                            !isBrowserOnline
                              ? "opacity-65 cursor-not-allowed"
                              : "cursor-pointer",
                            isOffline
                              ? "bg-amber-600 border-amber-500"
                              : isDarkMode
                                ? "bg-[#2d2620] border-[#453a2f]"
                                : "bg-[#cbb38e] border-[#96784e]",
                          )}
                        >
                          <span
                            className={cn(
                              "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
                              isOffline ? "translate-x-6" : "translate-x-1",
                            )}
                          />
                        </button>
                      </div>

                      {onOpenOfflineLibrary && (
                        <Button
                          type="button"
                          variant="outline"
                          className={cn(
                            "w-full h-9 rounded-lg text-xs font-sans font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors",
                            isDarkMode
                              ? "border-[#3d342b] bg-[#191511] text-[#ece6dd] hover:bg-[#2c251f]"
                              : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]",
                          )}
                          onClick={() => {
                            onClose();
                            onOpenOfflineLibrary();
                          }}
                        >
                          <HardDriveDownload className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span>{t("manageOfflineLibrary")} ({offlineBookCount})</span>
                        </Button>
                      )}
                    </div>

                    <PWAInstallButton variant="settings" isDarkMode={isDarkMode} />
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div
              className={cn(
                "px-5 py-3.5 sm:px-6 border-t flex items-center justify-end shrink-0",
                isDarkMode
                  ? "bg-[#1f1a16] border-[#352c23]"
                  : "bg-[#d4bc97] border-[#a78a61]",
              )}
            >
              <Button
                type="button"
                className={cn(
                  "h-9 px-6 rounded-lg text-xs font-sans font-semibold cursor-pointer transition-colors",
                  isDarkMode
                    ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                    : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                )}
                onClick={onClose}
                title={`${t("closeSettings")} (Esc)`}
              >
                {t("done")}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
