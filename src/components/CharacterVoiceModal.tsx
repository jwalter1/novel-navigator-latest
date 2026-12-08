import React, { useEffect, useMemo, useState } from "react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { AnimatePresence, motion } from "motion/react";
import {
  Check,
  CheckCircle,
  ChevronDown,
  ChevronLeft,
  Loader2,
  Mic,
  Pin,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Volume2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  CHARACTER_VOICES,
  GOOGLE_FALLBACK_VOICES,
  VoiceName,
  clearVoiceConfigCache,
  generateSpeechDetailed,
  playAudio,
} from "../services/ttsService";
import { ElevenLabsVoiceOption } from "./PreviewAllVoicesModal";
import { SearchVoiceLibraryPanel } from "./SearchVoiceLibraryPanel";
import {
  PinnedElevenLabsVoice,
  usePinnedElevenLabsVoices,
} from "../services/pinnedVoicesService";
import { useElevenLabsVoiceTags } from "../services/voiceTagsService";
import { VoiceTagsControl } from "./VoiceTagsControl";
import { auth } from "../firebase";
import { ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";

export interface SelectedCharacterVoiceTarget {
  id: string;
  name: string;
  gender?: "male" | "female";
  description?: string;
  personality?: string;
  voiceId?: string;
  voiceName?: string;
}

interface CharacterVoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  character: SelectedCharacterVoiceTarget | null;
  novelId: string | null;
  defaultVoiceId: string;
  currentVoiceId: string;
  currentVoiceProvider?: VoiceName;
  onUpdateVoiceId: (charId: string, voiceId: string | null) => Promise<void> | void;
  onUpdateVoiceProvider: (charId: string, provider: VoiceName) => void;
  elevenLabsVoices: ElevenLabsVoiceOption[];
  isFetchingVoices: boolean;
  onRefreshVoices: () => Promise<void>;
  onOpenPreviewAllVoices: () => void;
  readingSpeed: number;
  assetFilter: string;
  isDarkMode?: boolean;
}

export const CharacterVoiceModal: React.FC<CharacterVoiceModalProps> = ({
  isOpen,
  onClose,
  character,
  novelId,
  defaultVoiceId,
  currentVoiceId,
  currentVoiceProvider,
  onUpdateVoiceId,
  onUpdateVoiceProvider,
  elevenLabsVoices,
  isFetchingVoices,
  onRefreshVoices,
  onOpenPreviewAllVoices,
  readingSpeed,
  assetFilter,
  isDarkMode = true,
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [searchQuery, setSearchQuery] = useState("");
  const [isTestingAssigned, setIsTestingAssigned] = useState(false);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Voice Design ("Create Voice") sub-view state
  const [isVoiceDesignView, setIsVoiceDesignView] = useState(false);
  const [voiceDesignParams, setVoiceDesignParams] = useState({
    description: "",
    gender: "female" as "male" | "female",
    age: "young" as "young" | "middle_aged" | "old",
    accent: "american",
    accentStrength: 1.0,
  });
  const [isGeneratingDesignPreview, setIsGeneratingDesignPreview] =
    useState(false);
  const [designPreviewAudio, setDesignPreviewAudio] = useState<string | null>(
    null,
  );
  const [lastPreviewId, setLastPreviewId] = useState<string | null>(null);
  const [designPreviewOptions, setDesignPreviewOptions] = useState<
    Array<{ previewId: string; base64Data: string }>
  >([]);
  const [isCreatingVoice, setIsCreatingVoice] = useState(false);
  const [userSubscription, setUserSubscription] = useState<any>(null);

  const [isVoiceSearchView, setIsVoiceSearchView] = useState(false);
  const [assigningVoiceId, setAssigningVoiceId] = useState<string | null>(null);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);
  const [showGoogleFallbackVoices, setShowGoogleFallbackVoices] = useState(false);

  const { pinnedVoices, pinnedVoiceIdSet, togglePinVoice } =
    usePinnedElevenLabsVoices();
  const {
    voiceTagsMap,
    allAssignedTags,
    getTagsForVoice,
    addVoiceTag,
    removeVoiceTag,
  } = useElevenLabsVoiceTags();

  useEffect(() => {
    if (
      selectedTagFilter &&
      !allAssignedTags.some(
        (t) => t.toLowerCase() === selectedTagFilter.toLowerCase(),
      )
    ) {
      setSelectedTagFilter(null);
    }
  }, [allAssignedTags, selectedTagFilter]);

  const existingVoiceIdSet = useMemo(
    () => new Set(elevenLabsVoices.map((v) => v.voice_id)),
    [elevenLabsVoices],
  );

  // Reset transient state when modal opens/closes or character switches
  useEffect(() => {
    if (!isOpen) {
      setIsVoiceDesignView(false);
      setIsVoiceSearchView(false);
      setStatusMessage(null);
      setPreviewingVoiceId(null);
      setIsTestingAssigned(false);
    } else {
      setStatusMessage(null);
    }
  }, [isOpen, character?.id]);

  const isAdmin =
    auth.currentUser?.email?.toLowerCase() === "jwalter1@gmail.com";

  // Fetch ElevenLabs subscription info when entering Create Voice view (admin-only)
  useEffect(() => {
    if (!isAdmin || !isOpen || !isVoiceDesignView || userSubscription) return;
    let active = true;
    fetch("/api/tts/elevenlabs/subscription")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setUserSubscription(data);
      })
      .catch((err) =>
        console.warn("Could not check ElevenLabs subscription tier:", err),
      );
    return () => {
      active = false;
    };
  }, [isAdmin, isOpen, isVoiceDesignView, userSubscription]);

  const effectiveProvider: VoiceName =
    currentVoiceProvider ||
    (character ? CHARACTER_VOICES[character.id] : undefined) ||
    "ElevenLabs";

  type VoiceListEntry = ElevenLabsVoiceOption & {
    public_owner_id?: string;
    isPinnedOnlyShared?: boolean;
  };

  const selectedLibraryVoice = useMemo(
    () =>
      elevenLabsVoices.find(
        (v) => v.voice_id === (currentVoiceId || defaultVoiceId),
      ) ||
      pinnedVoices.find(
        (v) => v.voice_id === (currentVoiceId || defaultVoiceId),
      ) ||
      null,
    [elevenLabsVoices, pinnedVoices, currentVoiceId, defaultVoiceId],
  );

  const groupedVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery = (voice: VoiceListEntry) => {
      const voiceTags = voiceTagsMap[voice.voice_id] || [];
      if (
        selectedTagFilter &&
        !voiceTags.some(
          (t) => t.toLowerCase() === selectedTagFilter.toLowerCase(),
        )
      ) {
        return false;
      }
      if (!q) return true;
      return (
        voice.name.toLowerCase().includes(q) ||
        voice.category?.toLowerCase().includes(q) ||
        voice.voice_id.toLowerCase().includes(q) ||
        voice.description?.toLowerCase().includes(q) ||
        voiceTags.some((t) => t.toLowerCase().includes(q)) ||
        (voice.labels &&
          Object.values(voice.labels).some(
            (val) => typeof val === "string" && val.toLowerCase().includes(q),
          ))
      );
    };

    const personalById = new Map<string, ElevenLabsVoiceOption>(
      elevenLabsVoices.map((v) => [v.voice_id, v]),
    );

    const pinnedEntries: VoiceListEntry[] = pinnedVoices
      .map((pv: PinnedElevenLabsVoice): VoiceListEntry => {
        const personalMatch = personalById.get(pv.voice_id);
        if (personalMatch) {
          return {
            ...personalMatch,
            preview_url: personalMatch.preview_url || pv.preview_url,
            public_owner_id: pv.public_owner_id,
          };
        }
        const labels: Record<string, string> = {};
        if (pv.gender) labels.gender = pv.gender;
        if (pv.age) labels.age = pv.age.replace(/_/g, " ");
        if (pv.accent) labels.accent = pv.accent;
        if (pv.descriptive) labels.descriptive = pv.descriptive;
        if (pv.use_case) labels.use_case = pv.use_case.replace(/_/g, " ");
        return {
          voice_id: pv.voice_id,
          name: pv.name,
          category: pv.category || "voice library",
          description: pv.description,
          preview_url: pv.preview_url,
          public_owner_id: pv.public_owner_id,
          labels: Object.keys(labels).length > 0 ? labels : undefined,
          isPinnedOnlyShared: true,
        };
      })
      .filter(matchesQuery);

    const filteredPersonal = elevenLabsVoices.filter(matchesQuery);
    const groups: Record<string, VoiceListEntry[]> = {};
    filteredPersonal.forEach((voice) => {
      const cat = voice.category || "Other";
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(voice);
    });

    const sortedGroups: Array<[string, VoiceListEntry[]]> = Object.entries(groups).sort(
      ([a], [b]) => a.localeCompare(b),
    );

    if (pinnedEntries.length > 0) {
      return [["Pinned Voices", pinnedEntries], ...sortedGroups] as Array<
        [string, VoiceListEntry[]]
      >;
    }
    return sortedGroups;
  }, [elevenLabsVoices, pinnedVoices, searchQuery, voiceTagsMap, selectedTagFilter]);

  if (!isOpen || !character) return null;

  const activeVoiceId = currentVoiceId || defaultVoiceId;

  const handleTestAssignedVoice = async () => {
    if (isTestingAssigned) return;
    setStatusMessage(null);
    if (effectiveProvider === "ElevenLabs" && !activeVoiceId) {
      setStatusMessage({
        type: "error",
        text: "No Voice ID assigned yet. Choose or enter a Voice ID first.",
      });
      return;
    }

    setIsTestingAssigned(true);
    try {
      if (novelId) {
        clearVoiceConfigCache(novelId);
      }
      const sampleText = `Hello, I am ${character.name}. This is a test of my assigned voice.`;
      const targetSpeed =
        character.id === "narrator" ? readingSpeed * 1.15 : readingSpeed;
      const speechResult = await generateSpeechDetailed(
        sampleText,
        character.id,
        effectiveProvider,
        true,
        novelId || undefined,
        character.gender,
        effectiveProvider === "ElevenLabs" ? activeVoiceId : undefined,
        undefined,
        assetFilter,
        targetSpeed,
      );
      if (speechResult.audio) {
        await playAudio(speechResult.audio, speechResult.playbackRate);
      } else {
        setStatusMessage({
          type: "error",
          text: "Failed to generate test audio for the assigned voice.",
        });
      }
    } catch (error: any) {
      console.error("Voice test failed:", error);
      setStatusMessage({
        type: "error",
        text: error?.message || "Voice test failed. Please try again.",
      });
    } finally {
      setIsTestingAssigned(false);
    }
  };

  const handleSelectLibraryVoice = async (voice: VoiceListEntry) => {
    if (assigningVoiceId) return;
    setStatusMessage(null);
    setAssigningVoiceId(voice.voice_id);
    try {
      onUpdateVoiceProvider(character.id, "ElevenLabs");
      await onUpdateVoiceId(character.id, voice.voice_id);
      setStatusMessage({
        type: "success",
        text: `Assigned "${voice.name}" to ${character.name}.`,
      });
    } catch (err: any) {
      console.error("Failed to assign pinned voice:", err);
      setStatusMessage({
        type: "error",
        text: err?.message || `Failed to assign ${voice.name}.`,
      });
    } finally {
      setAssigningVoiceId(null);
    }
  };

  const handlePreviewLibraryVoice = async (
    e: React.MouseEvent,
    voice: VoiceListEntry,
  ) => {
    e.stopPropagation();
    if (previewingVoiceId === voice.voice_id) return;
    setStatusMessage(null);
    setPreviewingVoiceId(voice.voice_id);
    try {
      if (voice.preview_url && !existingVoiceIdSet.has(voice.voice_id)) {
        const audio = new Audio(voice.preview_url);
        audio.playbackRate = readingSpeed;
        await audio.play();
        await new Promise<void>((resolve) => {
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
        });
        return;
      }
      const targetSpeed =
        character.id === "narrator" ? readingSpeed * 1.15 : readingSpeed;
      const speechResult = await generateSpeechDetailed(
        `Hello, this is ${voice.name}. How do I sound?`,
        character.id,
        "ElevenLabs",
        false,
        undefined,
        character.gender,
        voice.voice_id,
        undefined,
        assetFilter,
        targetSpeed,
      );
      if (speechResult.audio) {
        await playAudio(speechResult.audio, speechResult.playbackRate);
      } else {
        setStatusMessage({
          type: "error",
          text: `Could not generate audio preview for ${voice.name}.`,
        });
      }
    } catch (err: any) {
      console.error("Voice preview failed:", err);
      setStatusMessage({
        type: "error",
        text: err?.message || `Failed to preview ${voice.name}.`,
      });
    } finally {
      setPreviewingVoiceId(null);
    }
  };

  const handleOpenCreateVoice = () => {
    setStatusMessage(null);
    setVoiceDesignParams({
      description: character.description || "",
      gender:
        character.gender === "male" || character.gender === "female"
          ? character.gender
          : "female",
      age: "young",
      accent: "american",
      accentStrength: 1.0,
    });
    setDesignPreviewAudio(null);
    setLastPreviewId(null);
    setIsVoiceSearchView(false);
    setIsVoiceDesignView(true);
  };

  const handleOpenSearchVoice = () => {
    setStatusMessage(null);
    setIsVoiceDesignView(false);
    setIsVoiceSearchView(true);
  };

  const handleGenerateDesignPreview = async () => {
    setStatusMessage(null);
    if (
      !voiceDesignParams.description ||
      voiceDesignParams.description.trim().length < 20
    ) {
      setStatusMessage({
        type: "error",
        text: "Please enter a voice description of at least 20 characters.",
      });
      return;
    }

    setIsGeneratingDesignPreview(true);
    setDesignPreviewAudio(null);
    setDesignPreviewOptions([]);
    try {
      const response = await fetch(
        "/api/tts/elevenlabs/generate-voice-preview",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceDescription: voiceDesignParams.description.trim(),
            gender: voiceDesignParams.gender,
            age: voiceDesignParams.age,
            accent: voiceDesignParams.accent,
            accentStrength: voiceDesignParams.accentStrength,
          }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message ||
            errorData.error ||
            "Failed to generate voice preview.",
        );
      }

      const data = await response.json();
      const options: Array<{ previewId: string; base64Data: string }> =
        Array.isArray(data.previews) && data.previews.length > 0
          ? data.previews.map((p: any) => ({
              previewId: p.previewId,
              base64Data: p.base64Data,
            }))
          : data.previewId && data.base64Data
            ? [{ previewId: data.previewId, base64Data: data.base64Data }]
            : [];

      setDesignPreviewOptions(options);
      setLastPreviewId(options[0]?.previewId || data.previewId);
      setDesignPreviewAudio(options[0]?.base64Data || data.base64Data);
      await playAudio(options[0]?.base64Data || data.base64Data, readingSpeed);
    } catch (err: any) {
      console.error("Voice design preview failed:", err);
      setStatusMessage({
        type: "error",
        text: err?.message || "Failed to generate voice preview.",
      });
    } finally {
      setIsGeneratingDesignPreview(false);
    }
  };

  const handleSaveDesignVoice = async () => {
    if (!lastPreviewId) return;
    setStatusMessage(null);
    setIsCreatingVoice(true);
    try {
      const response = await fetch(
        "/api/tts/elevenlabs/create-voice-from-preview",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceName: `${character.name} (Custom)`,
            voiceDescription: voiceDesignParams.description.trim(),
            previewId: lastPreviewId,
          }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || errorData.error || "Failed to create voice.",
        );
      }

      const data = await response.json();
      const newVoiceId = data.voiceId;

      onUpdateVoiceProvider(character.id, "ElevenLabs");
      await onUpdateVoiceId(character.id, newVoiceId);
      await onRefreshVoices();

      setIsVoiceDesignView(false);
      setStatusMessage({
        type: "success",
        text: `Created and assigned custom voice for ${character.name}.`,
      });
    } catch (err: any) {
      console.error("Voice creation failed:", err);
      setStatusMessage({
        type: "error",
        text: err?.message || "Failed to create custom voice.",
      });
    } finally {
      setIsCreatingVoice(false);
    }
  };

  const modalBgClass = isDarkMode
    ? "bg-[#191613] text-[#ece6dd] border border-[#3d342b]"
    : "bg-white text-[#2c241a] border border-[#d4c5b0]";
  const borderClass = isDarkMode ? "border-[#2e2822]" : "border-gray-100";
  const subSurfaceClass = isDarkMode ? "bg-[#141210]" : "bg-gray-50";
  const inputClass = isDarkMode
    ? "bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#786c5e] focus:border-[#8b7355]"
    : "bg-gray-50 border-gray-200 text-[#2c241a] placeholder:text-gray-400 focus:border-[#8b7355]";
  const mutedTextClass = isDarkMode ? "text-[#a89f91]" : "text-gray-500";
  const subtleOutlineBtnClass = isDarkMode
    ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#2a231c] hover:text-white dark:bg-transparent dark:hover:bg-[#2a231c] dark:hover:text-white"
    : "border-[#d4c5b0] bg-transparent text-[#2c241a] hover:bg-[#f5efe6] hover:text-[#1a140f] dark:bg-transparent dark:hover:bg-[#f5efe6] dark:hover:text-[#1a140f]";

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className={cn(
          "fixed inset-0 z-[210] flex items-center justify-center modal-safe-backdrop bg-black/80 backdrop-blur-md",
          isMaximized && "modal-maximized-backdrop",
        )}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.94, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.94, opacity: 0 }}
          className={cn(
            "w-full max-w-2xl max-h-[min(90vh,var(--modal-safe-max-h))] flex flex-col shadow-2xl rounded-none overflow-hidden",
            modalBgClass,
            isMaximized && "modal-maximized-panel",
          )}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div
            className={cn(
              "px-6 py-5 border-b flex items-center justify-between gap-3 shrink-0",
              borderClass,
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              {isVoiceDesignView || isVoiceSearchView ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setIsVoiceDesignView(false);
                    setIsVoiceSearchView(false);
                    setStatusMessage(null);
                  }}
                  aria-label="Back to voice selection"
                  className={cn(
                    "-ml-2 h-9 w-9 rounded-none shrink-0 cursor-pointer",
                    isDarkMode
                      ? "text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                      : "text-[#2c241a] hover:bg-gray-100 hover:text-[#1a1a1a] dark:hover:bg-gray-100 dark:hover:text-[#1a1a1a]",
                  )}
                >
                  <ChevronLeft className="w-5 h-5" />
                </Button>
              ) : (
                <Mic className="w-5 h-5 text-[#8b7355] shrink-0" />
              )}
              <div className="min-w-0">
                <h2 className="text-xl font-bold font-serif truncate">
                  {isVoiceDesignView
                    ? `Create Voice: ${character.name}`
                    : isVoiceSearchView
                      ? `Search Voice: ${character.name}`
                      : `Voice Assignment: ${character.name}`}
                </h2>
                <p className={cn("text-xs truncate", mutedTextClass)}>
                  {isVoiceDesignView
                    ? "Design a custom ElevenLabs voice from a description and preview."
                    : isVoiceSearchView
                      ? "Search the ElevenLabs Voice Library using this character's description."
                      : selectedLibraryVoice
                        ? `Assigned: ${selectedLibraryVoice.name} (${selectedLibraryVoice.category || "ElevenLabs"})`
                        : effectiveProvider !== "ElevenLabs"
                          ? `Provider: ${effectiveProvider}`
                          : currentVoiceId
                            ? character.voiceName && character.voiceId === currentVoiceId
                              ? `Assigned: ${character.voiceName} (Voice Library)`
                              : `Voice Library ID: ${currentVoiceId}`
                            : `Default ID: ${defaultVoiceId || "None"}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <ModalMaximizeButton
                isMaximized={isMaximized}
                onToggle={toggleMaximize}
                className={cn(
                  "h-9 w-9 rounded-none",
                  isDarkMode
                    ? "text-[#ece6dd] hover:bg-white/10 hover:text-white"
                    : "text-[#2c241a] hover:bg-gray-100 hover:text-[#1a1a1a]",
                )}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close voice modal"
                className={cn(
                  "h-9 w-9 rounded-none shrink-0 cursor-pointer",
                  isDarkMode
                    ? "text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                    : "text-[#2c241a] hover:bg-gray-100 hover:text-[#1a1a1a] dark:hover:bg-gray-100 dark:hover:text-[#1a1a1a]",
                )}
              >
                <X className="w-5 h-5" />
              </Button>
            </div>
          </div>

          {statusMessage && (
            <div
              role={statusMessage.type === "error" ? "alert" : "status"}
              className={cn(
                "px-6 py-2.5 text-xs border-b flex items-center justify-between gap-2 shrink-0",
                statusMessage.type === "error"
                  ? isDarkMode
                    ? "bg-[#2b1a17] border-[#5c3028] text-[#f3b6ad]"
                    : "bg-[#fdf3f2] border-[#e7c3bd] text-[#8b2c20]"
                  : isDarkMode
                    ? "bg-[#16261d] border-[#264d36] text-[#9de2b8]"
                    : "bg-emerald-50 border-emerald-200 text-emerald-800",
              )}
            >
              <span>{statusMessage.text}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="underline text-[11px] shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {isVoiceSearchView ? (
            <SearchVoiceLibraryPanel
              character={character}
              currentVoiceId={currentVoiceId}
              existingVoiceIds={existingVoiceIdSet}
              isDarkMode={isDarkMode}
              onRefreshVoices={onRefreshVoices}
              onAssignVoice={async (voiceId, voiceName) => {
                onUpdateVoiceProvider(character.id, "ElevenLabs");
                await onUpdateVoiceId(character.id, voiceId);
                setIsVoiceSearchView(false);
                setStatusMessage({
                  type: "success",
                  text: `Assigned "${voiceName}" from Voice Library to ${character.name}.`,
                });
              }}
              onCancel={() => setIsVoiceSearchView(false)}
            />
          ) : isVoiceDesignView ? (
            /* Custom Voice Design View */
            <>
              <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar">
                {userSubscription &&
                  (userSubscription.tier === "free" ||
                    userSubscription.tier === "starter") && (
                    <div
                      className={cn(
                        "p-3 text-xs border",
                        isDarkMode
                          ? "bg-[#2b2215] border-[#594423] text-[#f0d095]"
                          : "bg-amber-50 border-amber-200 text-amber-900",
                      )}
                    >
                      Note: Your ElevenLabs plan ({userSubscription.tier}) may
                      not support Voice Design generation via API (Creator plan
                      is typically required).
                    </div>
                  )}

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355]">
                      Voice Description
                    </label>
                    <span className={cn("text-[10px] tabular-nums", mutedTextClass)}>
                      {voiceDesignParams.description.trim().length} / 20+ chars
                    </span>
                  </div>
                  <textarea
                    value={voiceDesignParams.description}
                    onChange={(e) =>
                      setVoiceDesignParams((prev) => ({
                        ...prev,
                        description: e.target.value,
                      }))
                    }
                    placeholder="Describe how the voice should sound (e.g. A deep, warm narrator with a poised Mid-Atlantic cadence, at least 20 characters)..."
                    className={cn(
                      "w-full h-28 p-3 text-sm border rounded-none outline-none resize-y",
                      inputClass,
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] block mb-2">
                      Gender
                    </label>
                    <select
                      value={voiceDesignParams.gender}
                      onChange={(e) =>
                        setVoiceDesignParams((prev) => ({
                          ...prev,
                          gender: e.target.value as "male" | "female",
                        }))
                      }
                      className={cn(
                        "w-full h-10 px-3 border rounded-none text-sm outline-none",
                        isDarkMode
                          ? "bg-[#211c18] border-[#3d342b] text-[#ece6dd] [color-scheme:dark]"
                          : "bg-white border-[#d4c5b0] text-[#2c241a] [color-scheme:light]",
                      )}
                    >
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] block mb-2">
                      Age
                    </label>
                    <select
                      value={voiceDesignParams.age}
                      onChange={(e) =>
                        setVoiceDesignParams((prev) => ({
                          ...prev,
                          age: e.target.value as
                            | "young"
                            | "middle_aged"
                            | "old",
                        }))
                      }
                      className={cn(
                        "w-full h-10 px-3 border rounded-none text-sm outline-none",
                        isDarkMode
                          ? "bg-[#211c18] border-[#3d342b] text-[#ece6dd] [color-scheme:dark]"
                          : "bg-white border-[#d4c5b0] text-[#2c241a] [color-scheme:light]",
                      )}
                    >
                      <option value="young">Young</option>
                      <option value="middle_aged">Middle Aged</option>
                      <option value="old">Old</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] block mb-2">
                      Accent
                    </label>
                    <select
                      value={voiceDesignParams.accent}
                      onChange={(e) =>
                        setVoiceDesignParams((prev) => ({
                          ...prev,
                          accent: e.target.value,
                        }))
                      }
                      className={cn(
                        "w-full h-10 px-3 border rounded-none text-sm outline-none",
                        isDarkMode
                          ? "bg-[#211c18] border-[#3d342b] text-[#ece6dd] [color-scheme:dark]"
                          : "bg-white border-[#d4c5b0] text-[#2c241a] [color-scheme:light]",
                      )}
                    >
                      <option value="american">American</option>
                      <option value="british">British</option>
                      <option value="african">African</option>
                      <option value="australian">Australian</option>
                      <option value="indian">Indian</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] block mb-2 tabular-nums">
                      Accent Strength ({voiceDesignParams.accentStrength.toFixed(1)})
                    </label>
                    <input
                      type="range"
                      min="0.3"
                      max="2.0"
                      step="0.1"
                      value={voiceDesignParams.accentStrength}
                      onChange={(e) =>
                        setVoiceDesignParams((prev) => ({
                          ...prev,
                          accentStrength: parseFloat(e.target.value),
                        }))
                      }
                      className="w-full accent-[#8b7355] mt-2"
                    />
                  </div>
                </div>

                {designPreviewAudio && (
                  <div
                    className={cn(
                      "p-3.5 border space-y-2.5",
                      isDarkMode
                        ? "bg-[#241c2b] border-[#4b3860] text-[#e5d4f7]"
                        : "bg-purple-50 border-purple-200 text-purple-800",
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Volume2 className="w-4 h-4 shrink-0" />
                        <span className="text-xs font-bold uppercase tracking-wider">
                          Preview Ready
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => playAudio(designPreviewAudio, readingSpeed)}
                        className={cn(
                          "h-8 px-3 rounded-none cursor-pointer",
                          isDarkMode
                            ? "text-[#e5d4f7] hover:bg-purple-900/50 hover:text-white"
                            : "text-purple-700 hover:bg-purple-100 hover:text-purple-900",
                        )}
                      >
                        Play Again
                      </Button>
                    </div>
                    {designPreviewOptions.length > 1 && (
                      <div className="flex flex-wrap gap-2">
                        {designPreviewOptions.map((opt, idx) => {
                          const isSelected = lastPreviewId === opt.previewId;
                          return (
                            <Button
                              key={opt.previewId}
                              type="button"
                              size="sm"
                              variant={isSelected ? "default" : "outline"}
                              onClick={() => {
                                setLastPreviewId(opt.previewId);
                                setDesignPreviewAudio(opt.base64Data);
                                void playAudio(opt.base64Data, readingSpeed);
                              }}
                              className={cn(
                                "h-7 px-2.5 text-xs rounded-none cursor-pointer",
                                isSelected
                                  ? "bg-purple-700 hover:bg-purple-800 text-white"
                                  : isDarkMode
                                    ? "border-[#4b3860] text-[#e5d4f7] hover:bg-purple-900/40"
                                    : "border-purple-200 text-purple-700 hover:bg-purple-100",
                              )}
                            >
                              Option {idx + 1}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div
                className={cn(
                  "p-6 border-t flex flex-col gap-3 shrink-0",
                  borderClass,
                  subSurfaceClass,
                )}
              >
                <Button
                  type="button"
                  onClick={handleGenerateDesignPreview}
                  disabled={
                    isGeneratingDesignPreview ||
                    isCreatingVoice ||
                    !voiceDesignParams.description.trim()
                  }
                  className="w-full h-11 rounded-none bg-purple-700 hover:bg-purple-800 text-white font-bold tracking-widest uppercase text-xs cursor-pointer"
                >
                  {isGeneratingDesignPreview ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Sparkles className="w-4 h-4 mr-2" />
                  )}
                  {designPreviewAudio ? "Regenerate Preview" : "Generate Preview"}
                </Button>

                <div className="flex gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsVoiceDesignView(false)}
                    className={cn(
                      "flex-1 h-11 rounded-none font-bold uppercase tracking-widest text-[10px] cursor-pointer",
                      subtleOutlineBtnClass,
                    )}
                  >
                    Back
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSaveDesignVoice}
                    disabled={!lastPreviewId || isCreatingVoice}
                    className="flex-1 h-11 rounded-none bg-[#8b7355] hover:bg-[#755f45] text-white font-bold uppercase tracking-widest text-[10px] cursor-pointer"
                  >
                    {isCreatingVoice ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <CheckCircle className="w-4 h-4 mr-2" />
                    )}
                    Use This Voice
                  </Button>
                </div>
              </div>
            </>
          ) : (
            /* Main Voice Assignment View */
            <>
              <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
                {/* Quick Actions Bar (mirrors AdminPanel + Voice Settings) */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleTestAssignedVoice}
                    disabled={isTestingAssigned}
                    className={cn(
                      "h-9 px-3 rounded-none text-xs gap-1.5 cursor-pointer",
                      subtleOutlineBtnClass,
                    )}
                  >
                    {isTestingAssigned ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-[#8b7355]" />
                    )}
                    Test Voice
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onOpenPreviewAllVoices}
                    className={cn(
                      "h-9 px-3 rounded-none text-xs gap-1.5 cursor-pointer",
                      subtleOutlineBtnClass,
                    )}
                  >
                    <Play className="w-3.5 h-3.5 fill-current text-[#8b7355]" />
                    Preview All Voices
                  </Button>

                  {isAdmin && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleOpenCreateVoice}
                        className={cn(
                          "h-9 px-3 rounded-none text-xs gap-1.5 cursor-pointer",
                          subtleOutlineBtnClass,
                        )}
                      >
                        <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                        Create Voice
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleOpenSearchVoice}
                        className={cn(
                          "h-9 px-3 rounded-none text-xs gap-1.5 cursor-pointer",
                          subtleOutlineBtnClass,
                        )}
                      >
                        <Search className="w-3.5 h-3.5 text-[#8b7355]" />
                        Search Voice
                      </Button>
                    </>
                  )}
                </div>

                {/* Current Voice ID & Reset */}
                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-bold tracking-widest text-[#8b7355] block">
                    Current Voice ID
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      className={cn(
                        "flex-1 border px-3 py-2 text-sm font-mono focus:outline-none rounded-none",
                        inputClass,
                      )}
                      placeholder={defaultVoiceId || "Enter ElevenLabs Voice ID..."}
                      value={currentVoiceId}
                      onChange={(e) => {
                        onUpdateVoiceProvider(character.id, "ElevenLabs");
                        onUpdateVoiceId(character.id, e.target.value);
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className={cn(
                        "rounded-none px-4 h-auto cursor-pointer",
                        subtleOutlineBtnClass,
                      )}
                      onClick={() => onUpdateVoiceId(character.id, null)}
                    >
                      Reset
                    </Button>
                  </div>
                </div>

                {/* ElevenLabs Library Picker */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-[10px] uppercase font-bold tracking-widest text-[#8b7355]">
                      ElevenLabs Library ({elevenLabsVoices.length})
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="relative">
                        <Search
                          className={cn(
                            "w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none",
                            mutedTextClass,
                          )}
                        />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search voices..."
                          className={cn(
                            "text-xs h-8 pl-8 pr-2.5 border rounded-none outline-none w-44 sm:w-52",
                            inputClass,
                          )}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        disabled={isFetchingVoices}
                        onClick={() => onRefreshVoices()}
                        title="Refresh ElevenLabs voice list"
                        aria-label="Refresh ElevenLabs voice list"
                        className={cn(
                          "h-8 w-8 rounded-none cursor-pointer",
                          subtleOutlineBtnClass,
                        )}
                      >
                        <RefreshCw
                          className={cn(
                            "w-3.5 h-3.5",
                            isFetchingVoices && "animate-spin",
                          )}
                        />
                      </Button>
                    </div>
                  </div>

                  {allAssignedTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={cn(
                          "text-[10px] uppercase tracking-wider font-bold inline-flex items-center gap-1 mr-1",
                          mutedTextClass,
                        )}
                      >
                        <Tag className="w-3 h-3" />
                        Tag filter:
                      </span>
                      {selectedTagFilter && (
                        <button
                          type="button"
                          onClick={() => setSelectedTagFilter(null)}
                          className={cn(
                            "text-[10px] px-2 py-0.5 border cursor-pointer transition-colors",
                            isDarkMode
                              ? "border-[#3d342b] text-[#cfc7bc] hover:bg-[#2a231c]"
                              : "border-[#d4c5b0] text-[#5c5347] hover:bg-[#f5efe6]",
                          )}
                        >
                          All
                        </button>
                      )}
                      {allAssignedTags.map((tag) => {
                        const active =
                          selectedTagFilter?.toLowerCase() === tag.toLowerCase();
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() =>
                              setSelectedTagFilter((prev) =>
                                prev?.toLowerCase() === tag.toLowerCase()
                                  ? null
                                  : tag,
                              )
                            }
                            className={cn(
                              "text-[10px] px-2 py-0.5 border cursor-pointer transition-colors",
                              active
                                ? "border-[#8b7355] bg-[#8b7355] text-white"
                                : isDarkMode
                                  ? "border-[#352c23] bg-[#191613] text-[#d4c5b0] hover:border-[#8b7355]"
                                  : "border-[#dcd2c2] bg-white text-[#5c4e3e] hover:border-[#8b7355]",
                            )}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div
                    className={cn(
                      "max-h-64 overflow-y-auto custom-scrollbar border",
                      borderClass,
                      subSurfaceClass,
                    )}
                  >
                    {isFetchingVoices ? (
                      <div
                        className={cn(
                          "p-12 flex flex-col items-center justify-center gap-3",
                          mutedTextClass,
                        )}
                      >
                        <Loader2 className="w-6 h-6 animate-spin" />
                        <span className="text-[10px] uppercase tracking-widest">
                          Fetching Voices...
                        </span>
                      </div>
                    ) : groupedVoices.length === 0 ? (
                      <div className={cn("p-12 text-center space-y-2", mutedTextClass)}>
                        <span className="text-[10px] uppercase tracking-widest block">
                          {elevenLabsVoices.length === 0 && pinnedVoices.length === 0
                            ? "No Voices Found or API Key Missing"
                            : selectedTagFilter
                              ? `No Voices Tagged "${selectedTagFilter}"`
                              : `No Voices Matching "${searchQuery}"`}
                        </span>
                        {selectedTagFilter && (
                          <button
                            type="button"
                            onClick={() => setSelectedTagFilter(null)}
                            className="text-[11px] underline text-[#8b7355] cursor-pointer"
                          >
                            Clear tag filter
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className={cn("divide-y", borderClass)}>
                        {groupedVoices.map(([category, voices]) => (
                          <div key={category}>
                            <div
                              className={cn(
                                "px-3 py-1.5 sticky top-0 z-10 border-b flex items-center justify-between gap-2",
                                isDarkMode
                                  ? "bg-[#221d18] border-[#2e2822]"
                                  : "bg-gray-100/95 border-gray-200",
                              )}
                            >
                              <span className="text-[9px] font-black uppercase tracking-widest text-[#8b7355] inline-flex items-center gap-1.5">
                                {category === "Pinned Voices" && (
                                  <Pin className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                                )}
                                {category}
                              </span>
                              {category === "Pinned Voices" && (
                                <span className={cn("text-[9px] font-sans", mutedTextClass)}>
                                  {voices.length}
                                </span>
                              )}
                            </div>
                            <div className={cn("divide-y", borderClass)}>
                              {voices.map((voice) => {
                                const isAssigned =
                                  currentVoiceId === voice.voice_id ||
                                  (!currentVoiceId &&
                                    defaultVoiceId === voice.voice_id);
                                const isPreviewing =
                                  previewingVoiceId === voice.voice_id;
                                const isAssigning =
                                  assigningVoiceId === voice.voice_id;
                                const isPinned = pinnedVoiceIdSet.has(voice.voice_id);

                                return (
                                  <div
                                    key={`${category}:${voice.voice_id}`}
                                    className={cn(
                                      "p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors",
                                      isDarkMode
                                        ? "hover:bg-[#221d18]"
                                        : "hover:bg-white",
                                      isAssigned &&
                                        (isDarkMode
                                          ? "bg-[#26201a]"
                                          : "bg-white"),
                                    )}
                                    onClick={() => void handleSelectLibraryVoice(voice)}
                                  >
                                    <div className="flex flex-col min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span
                                          className={cn(
                                            "text-sm font-medium truncate",
                                            isAssigned &&
                                              "text-[#8b7355] font-bold",
                                          )}
                                        >
                                          {voice.name}
                                        </span>
                                        {isAssigning && (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8b7355] shrink-0" />
                                        )}
                                        {isAssigned && !isAssigning && (
                                          <Check className="w-4 h-4 text-[#8b7355] shrink-0" />
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                        {voice.labels ? (
                                          <span
                                            className={cn(
                                              "text-[10px] font-sans",
                                              mutedTextClass,
                                            )}
                                          >
                                            {Object.values(voice.labels)
                                              .filter(Boolean)
                                              .join(" · ")}
                                          </span>
                                        ) : (
                                          <span
                                            className={cn(
                                              "text-[10px] font-sans",
                                              mutedTextClass,
                                            )}
                                          >
                                            {voice.category || "ElevenLabs"}
                                          </span>
                                        )}
                                      </div>
                                      <VoiceTagsControl
                                        voiceId={voice.voice_id}
                                        voiceName={voice.name}
                                        tags={getTagsForVoice(voice.voice_id)}
                                        allAssignedTags={allAssignedTags}
                                        onAddTag={addVoiceTag}
                                        onRemoveTag={removeVoiceTag}
                                        isDarkMode={isDarkMode}
                                        compact
                                      />
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className={cn(
                                          "h-8 w-8 rounded-none shrink-0 cursor-pointer",
                                          isPinned
                                            ? "text-amber-500 hover:text-amber-400 hover:bg-amber-500/10"
                                            : isDarkMode
                                              ? "text-[#8c7f70] hover:text-amber-400 hover:bg-[#2f2821]"
                                              : "text-[#8b7e70] hover:text-amber-700 hover:bg-[#efe6d8]",
                                        )}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          togglePinVoice({
                                            voice_id: voice.voice_id,
                                            public_owner_id: voice.public_owner_id,
                                            name: voice.name,
                                            category: voice.category,
                                            description: voice.description,
                                            preview_url: voice.preview_url,
                                            labels: voice.labels,
                                            is_added_by_user: existingVoiceIdSet.has(
                                              voice.voice_id,
                                            ),
                                          });
                                        }}
                                        title={
                                          isPinned
                                            ? `Unpin ${voice.name}`
                                            : `Pin ${voice.name}`
                                        }
                                        aria-label={
                                          isPinned
                                            ? `Unpin ${voice.name}`
                                            : `Pin ${voice.name}`
                                        }
                                        aria-pressed={isPinned}
                                      >
                                        <Pin
                                          className={cn(
                                            "w-3.5 h-3.5",
                                            isPinned && "fill-current",
                                          )}
                                        />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className={cn(
                                          "h-8 w-8 rounded-none shrink-0 cursor-pointer",
                                          isDarkMode
                                            ? "text-[#cfc3b3] hover:text-white hover:bg-[#2f2821] dark:hover:bg-[#2f2821] dark:hover:text-white"
                                            : "text-[#5c4e3e] hover:text-[#1a140f] hover:bg-[#efe6d8] dark:hover:bg-[#efe6d8] dark:hover:text-[#1a140f]",
                                        )}
                                        onClick={(e) =>
                                          handlePreviewLibraryVoice(e, voice)
                                        }
                                        title={`Preview ${voice.name}`}
                                        aria-label={`Preview ${voice.name}`}
                                      >
                                        {isPreviewing ? (
                                          <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                          <Volume2 className="w-4 h-4" />
                                        )}
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Google Fallback Voices (Backgrounded Disclosure) */}
                <div
                  className={cn(
                    "border transition-colors",
                    borderClass,
                    subSurfaceClass,
                  )}
                >
                  <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setShowGoogleFallbackVoices((prev) => !prev)
                      }
                      aria-expanded={showGoogleFallbackVoices}
                      className={cn(
                        "flex items-center gap-2 text-left cursor-pointer min-w-0",
                        mutedTextClass,
                        isDarkMode
                          ? "hover:text-[#ece6dd]"
                          : "hover:text-[#2c241a]",
                      )}
                    >
                      <ChevronDown
                        className={cn(
                          "w-3.5 h-3.5 shrink-0 transition-transform",
                          !showGoogleFallbackVoices && "-rotate-90",
                        )}
                      />
                      <span className="text-[10px] uppercase font-bold tracking-widest">
                        Google Fallback Voices ({GOOGLE_FALLBACK_VOICES.length})
                      </span>
                      {effectiveProvider !== "ElevenLabs" && (
                        <span
                          className={cn(
                            "text-[10px] px-1.5 py-0.5 border font-sans",
                            isDarkMode
                              ? "border-amber-700/60 bg-amber-950/40 text-amber-300"
                              : "border-amber-300 bg-amber-50 text-amber-800",
                          )}
                        >
                          Active: {effectiveProvider}
                        </span>
                      )}
                    </button>

                    {effectiveProvider !== "ElevenLabs" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onUpdateVoiceProvider(character.id, "ElevenLabs")
                        }
                        className={cn(
                          "h-7 px-2.5 rounded-none text-[10px] uppercase tracking-wider cursor-pointer",
                          subtleOutlineBtnClass,
                        )}
                      >
                        Switch to ElevenLabs
                      </Button>
                    ) : (
                      <span className={cn("text-[10px]", mutedTextClass)}>
                        Using ElevenLabs
                      </span>
                    )}
                  </div>

                  {showGoogleFallbackVoices && (
                    <div
                      className={cn(
                        "px-3.5 pb-3.5 pt-2 border-t space-y-2.5",
                        borderClass,
                      )}
                    >
                      <p className={cn("text-[11px]", mutedTextClass)}>
                        Optional secondary Google voices used only if selected instead of ElevenLabs.
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {GOOGLE_FALLBACK_VOICES.map((voiceName) => {
                          const isSelected = effectiveProvider === voiceName;
                          return (
                            <Button
                              key={voiceName}
                              type="button"
                              size="sm"
                              variant={isSelected ? "default" : "outline"}
                              onClick={() =>
                                onUpdateVoiceProvider(character.id, voiceName)
                              }
                              className={cn(
                                "h-8 rounded-none text-[11px] px-2 cursor-pointer transition-colors",
                                isSelected
                                  ? isDarkMode
                                    ? "bg-[#8b7355] hover:bg-[#776145] text-white border-[#8b7355]"
                                    : "bg-[#1a1a1a] hover:bg-[#333333] text-white border-[#1a1a1a]"
                                  : subtleOutlineBtnClass,
                              )}
                            >
                              {voiceName}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div
                className={cn(
                  "p-6 border-t shrink-0",
                  borderClass,
                  subSurfaceClass,
                )}
              >
                <Button
                  type="button"
                  className={cn(
                    "w-full rounded-none uppercase tracking-widest text-[10px] h-11 cursor-pointer",
                    isDarkMode
                      ? "bg-[#ece6dd] text-[#191613] hover:bg-[#d4c5b0]"
                      : "bg-[#1a1a1a] text-white hover:bg-[#333333]",
                  )}
                  onClick={onClose}
                >
                  Done
                </Button>
              </div>
            </>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
