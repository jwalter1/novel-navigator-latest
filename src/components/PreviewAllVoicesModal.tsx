import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2, Pin, Play, Search, Square, Tag, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  GOOGLE_FALLBACK_VOICES,
  VoiceName,
  generateSpeechDetailed,
  playAudio,
  stopAudio,
} from "../services/ttsService";
import { usePinnedElevenLabsVoices } from "../services/pinnedVoicesService";
import { useElevenLabsVoiceTags } from "../services/voiceTagsService";
import { VoiceTagsControl } from "./VoiceTagsControl";
import { ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";

export interface ElevenLabsVoiceOption {
  voice_id: string;
  name: string;
  category?: string;
  description?: string;
  preview_url?: string;
  labels?: Record<string, string>;
}

interface PreviewAllVoicesModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode?: boolean;
  readingSpeed?: number;
  assetFilter?: string;
  elevenLabsVoices?: ElevenLabsVoiceOption[];
  isFetchingVoices?: boolean;
  onRefreshVoices?: () => Promise<void>;
  assignTargetName?: string;
  currentVoiceProvider?: VoiceName;
  currentVoiceId?: string;
  onAssignVoice?: (voiceProvider: VoiceName, voiceId?: string) => void;
}

interface BuiltInVoiceProfile {
  name: VoiceName;
  register: string;
  tone: string;
  description: string;
}

const BUILTIN_VOICE_PROFILES: BuiltInVoiceProfile[] = [
  {
    name: "Puck",
    register: "Tenor",
    tone: "Playful · Agile",
    description: "Bright, spirited delivery suited to witty or youthful characters.",
  },
  {
    name: "Charon",
    register: "Baritone",
    tone: "Measured · Deep",
    description: "Steady, authoritative cadence suited to seasoned or solemn roles.",
  },
  {
    name: "Kore",
    register: "Alto",
    tone: "Warm · Clear",
    description: "Balanced and expressive voice suited to poised lead characters.",
  },
  {
    name: "Fenrir",
    register: "Bass",
    tone: "Gravelly · Commanding",
    description: "Low, intense timbre suited to stern leaders and antagonists.",
  },
  {
    name: "Zephyr",
    register: "Soprano",
    tone: "Calm · Airy",
    description: "Soft, unhurried tone suited to reflective passages and gentle roles.",
  },
  {
    name: "Algieba",
    register: "Mid-range",
    tone: "Crisp · Narrative",
    description: "Clear diction and even pacing ideal for long-form narration.",
  },
  {
    name: "Algenib",
    register: "Low Baritone",
    tone: "Resonant · Dramatic",
    description: "Textured, theatrical voice with strong dramatic presence.",
  },
  {
    name: "Dipper",
    register: "Mid-range",
    tone: "Grounded · Conversational",
    description: "Natural, approachable delivery suited to everyday dialogue.",
  },
  {
    name: "ElevenLabs",
    register: "Studio Default",
    tone: "Expressive · Character",
    description: "Uses the default ElevenLabs studio character voice profile.",
  },
];

const DEFAULT_AUDITION_LINE =
  "In the quiet of the evening, every voice carries its own story.";

type VoiceFilterTab = "all" | "pinned" | "builtin" | "elevenlabs";

interface AuditionVoiceItem {
  key: string;
  kind: "builtin" | "elevenlabs";
  name: string;
  voiceProvider: VoiceName;
  voiceId?: string;
  publicOwnerId?: string;
  category?: string;
  labels?: Record<string, string>;
  previewUrl?: string;
  metadataLine: string;
  description: string;
  searchText: string;
}

export const PreviewAllVoicesModal: React.FC<PreviewAllVoicesModalProps> = ({
  isOpen,
  onClose,
  isDarkMode = true,
  readingSpeed = 1.0,
  assetFilter = "abridged",
  elevenLabsVoices = [],
  isFetchingVoices = false,
  onRefreshVoices,
  assignTargetName,
  currentVoiceProvider,
  currentVoiceId,
  onAssignVoice,
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [searchQuery, setSearchQuery] = useState("");
  const [sampleText, setSampleText] = useState(DEFAULT_AUDITION_LINE);
  const [activeFilter, setActiveFilter] = useState<VoiceFilterTab>(() =>
    elevenLabsVoices.length > 0 ? "elevenlabs" : "all",
  );
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [assigningKey, setAssigningKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);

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

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const playbackRequestIdRef = useRef(0);

  const stopAllPreviews = () => {
    playbackRequestIdRef.current += 1;
    stopAudio();
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      previewAudioRef.current = null;
    }
    setLoadingKey(null);
    setPlayingKey(null);
  };

  useEffect(() => {
    if (!isOpen) {
      stopAllPreviews();
      setErrorMsg(null);
    }
    return () => {
      stopAllPreviews();
    };
  }, [isOpen]);

  const allVoiceItems = useMemo<AuditionVoiceItem[]>(() => {
    const profileMap = new Map(
      BUILTIN_VOICE_PROFILES.map((profile) => [profile.name, profile]),
    );

    const builtinItems: AuditionVoiceItem[] = GOOGLE_FALLBACK_VOICES.map((voiceName) => {
      const profile = profileMap.get(voiceName);
      const register = profile?.register || "Character";
      const tone = profile?.tone || "Fallback";
      const description =
        profile?.description || `Fallback Google ${voiceName} character voice.`;
      return {
        key: `builtin:${voiceName}`,
        kind: "builtin",
        name: voiceName,
        voiceProvider: voiceName,
        metadataLine: `${tone} · ${register} · Google Fallback`,
        description,
        searchText: `${voiceName} ${tone} ${register} google fallback ${description}`.toLowerCase(),
      };
    });

    const studioMap = new Map<string, AuditionVoiceItem>();

    elevenLabsVoices.forEach((voice) => {
      const labelValues = voice.labels
        ? Object.values(voice.labels)
            .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
            .map((v) => v.trim())
        : [];
      const uniqueTraits = Array.from(new Set(labelValues));
      const metaParts = [
        ...uniqueTraits.slice(0, 3),
        voice.category ? voice.category : "ElevenLabs",
      ];
      const metadataLine = metaParts.join(" · ");
      const description =
        voice.description?.trim() ||
        `Studio character voice from the ElevenLabs library.`;

      studioMap.set(voice.voice_id, {
        key: `elevenlabs:${voice.voice_id}`,
        kind: "elevenlabs",
        name: voice.name,
        voiceProvider: "ElevenLabs",
        voiceId: voice.voice_id,
        category: voice.category,
        labels: voice.labels,
        previewUrl: voice.preview_url,
        metadataLine,
        description,
        searchText: `${voice.name} ${metadataLine} ${description}`.toLowerCase(),
      });
    });

    pinnedVoices.forEach((pv) => {
      const existing = studioMap.get(pv.voice_id);
      if (existing) {
        if (!existing.previewUrl && pv.preview_url) existing.previewUrl = pv.preview_url;
        if (!existing.publicOwnerId && pv.public_owner_id) {
          existing.publicOwnerId = pv.public_owner_id;
        }
        return;
      }
      const metaParts = [
        pv.gender,
        pv.age?.replace(/_/g, " "),
        pv.accent,
        pv.descriptive,
        pv.category || "ElevenLabs",
      ].filter((v): v is string => Boolean(v));
      const metadataLine = metaParts.join(" · ");
      const description =
        pv.description?.trim() ||
        `Pinned studio character voice from the ElevenLabs library.`;
      studioMap.set(pv.voice_id, {
        key: `elevenlabs:${pv.voice_id}`,
        kind: "elevenlabs",
        name: pv.name,
        voiceProvider: "ElevenLabs",
        voiceId: pv.voice_id,
        publicOwnerId: pv.public_owner_id,
        category: pv.category,
        previewUrl: pv.preview_url,
        metadataLine,
        description,
        searchText: `${pv.name} ${metadataLine} ${description}`.toLowerCase(),
      });
    });

    const studioItems = Array.from(studioMap.values()).map((item) => {
      const tags = item.voiceId ? voiceTagsMap[item.voiceId] || [] : [];
      if (tags.length === 0) return item;
      return {
        ...item,
        searchText: `${item.searchText} ${tags.join(" ").toLowerCase()}`,
      };
    });

    if (studioItems.length === 0) {
      const elProfile = profileMap.get("ElevenLabs");
      studioItems.push({
        key: "builtin:ElevenLabs",
        kind: "builtin",
        name: "ElevenLabs",
        voiceProvider: "ElevenLabs",
        metadataLine: `${elProfile?.tone || "Expressive · Character"} · ${elProfile?.register || "Studio Default"}`,
        description:
          elProfile?.description ||
          "Uses the default ElevenLabs studio character voice profile.",
        searchText: `elevenlabs studio character default ${elProfile?.description || ""}`.toLowerCase(),
      });
    }

    return [...studioItems, ...builtinItems];
  }, [elevenLabsVoices, pinnedVoices, voiceTagsMap]);

  const filteredVoices = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allVoiceItems.filter((item) => {
      if (activeFilter === "builtin" && item.kind !== "builtin") return false;
      if (activeFilter === "elevenlabs" && item.kind !== "elevenlabs") return false;
      if (
        activeFilter === "pinned" &&
        (!item.voiceId || !pinnedVoiceIdSet.has(item.voiceId))
      ) {
        return false;
      }
      if (selectedTagFilter) {
        if (!item.voiceId) return false;
        const itemTags = voiceTagsMap[item.voiceId] || [];
        if (
          !itemTags.some(
            (t) => t.toLowerCase() === selectedTagFilter.toLowerCase(),
          )
        ) {
          return false;
        }
      }
      if (query && !item.searchText.includes(query)) return false;
      return true;
    });
  }, [
    allVoiceItems,
    activeFilter,
    searchQuery,
    pinnedVoiceIdSet,
    selectedTagFilter,
    voiceTagsMap,
  ]);

  const hasElevenLabs = elevenLabsVoices.length > 0 || pinnedVoices.length > 0;

  useEffect(() => {
    if (isOpen && hasElevenLabs && activeFilter === "all" && !searchQuery) {
      setActiveFilter("elevenlabs");
    }
  }, [isOpen, hasElevenLabs]);

  const handleToggleAudition = async (item: AuditionVoiceItem) => {
    if (playingKey === item.key || loadingKey === item.key) {
      stopAllPreviews();
      return;
    }

    stopAllPreviews();
    const requestId = ++playbackRequestIdRef.current;
    setErrorMsg(null);
    setLoadingKey(item.key);

    const trimmedSample = sampleText.trim();
    const isDefaultLine =
      trimmedSample.length === 0 || trimmedSample === DEFAULT_AUDITION_LINE;

    try {
      // If an ElevenLabs library voice includes a preview URL and the user hasn't
      // entered a custom audition line, play the instant preview sample directly.
      if (item.kind === "elevenlabs" && item.previewUrl && isDefaultLine) {
        const audio = new Audio(item.previewUrl);
        audio.playbackRate = readingSpeed;
        previewAudioRef.current = audio;

        audio.onended = () => {
          if (playbackRequestIdRef.current === requestId) {
            setPlayingKey(null);
            previewAudioRef.current = null;
          }
        };
        audio.onerror = () => {
          if (playbackRequestIdRef.current === requestId) {
            setLoadingKey(null);
            setPlayingKey(null);
            previewAudioRef.current = null;
            setErrorMsg(`Unable to play preview for ${item.name}.`);
          }
        };

        await audio.play();
        if (playbackRequestIdRef.current !== requestId) {
          audio.pause();
          return;
        }
        setLoadingKey(null);
        setPlayingKey(item.key);
        return;
      }

      const lineToSpeak =
        trimmedSample || `Hello, this is the ${item.name} character voice.`;

      const speechResult = await generateSpeechDetailed(
        lineToSpeak,
        "preview",
        item.voiceProvider,
        false,
        undefined,
        undefined,
        item.voiceId,
        undefined,
        assetFilter,
        readingSpeed,
      );

      if (playbackRequestIdRef.current !== requestId) return;

      if (!speechResult.audio) {
        setLoadingKey(null);
        setErrorMsg(`Could not generate audio preview for ${item.name}.`);
        return;
      }

      setLoadingKey(null);
      setPlayingKey(item.key);

      await playAudio(speechResult.audio, speechResult.playbackRate, () => {
        if (playbackRequestIdRef.current === requestId) {
          setPlayingKey(null);
        }
      });
    } catch (err) {
      if (playbackRequestIdRef.current === requestId) {
        console.error("Voice preview failed:", err);
        setLoadingKey(null);
        setPlayingKey(null);
        setErrorMsg(`Audio preview failed for ${item.name}.`);
      }
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={cn(
            "fixed inset-0 z-[220] flex items-center justify-center modal-safe-backdrop bg-black/80 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={() => {
            stopAllPreviews();
            onClose();
          }}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className={cn(
              "w-full max-w-5xl max-h-[min(94dvh,var(--modal-safe-max-h))] sm:max-h-[min(90vh,var(--modal-safe-max-h))] flex flex-col border shadow-2xl rounded-none overflow-hidden",
              isDarkMode
                ? "bg-[#191613] border-[#2e2822] text-[#f5efe6]"
                : "bg-[#fdfbf7] border-[#d4c5b0] text-[#1a1a1a]",
              isMaximized && "modal-maximized-panel",
            )}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              className={cn(
                "px-4 sm:px-6 py-4 sm:py-5 border-b flex items-center justify-between gap-3 sm:gap-4 shrink-0",
                isDarkMode ? "border-[#2e2822]" : "border-[#e6dccb]",
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Volume2 className="w-5 h-5 text-[#8b7355] shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-2xl font-bold font-serif tracking-tight">
                    Preview All Voices
                  </h2>
                  <p
                    className={cn(
                      "text-xs mt-0.5",
                      isDarkMode ? "text-[#a89f91]" : "text-[#6e6457]",
                    )}
                  >
                    {assignTargetName
                      ? `Audition voices and assign one directly to ${assignTargetName}.`
                      : "Audition every available character voice side by side before assigning."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {playingKey && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={stopAllPreviews}
                    className={cn(
                      "rounded-none h-9 px-3 whitespace-nowrap gap-1.5 text-xs uppercase tracking-wider",
                      isDarkMode
                        ? "border-[#3d342b] text-[#f5efe6] hover:bg-white/10"
                        : "border-[#d4c5b0] text-[#1a1a1a] hover:bg-[#f2ece1]",
                    )}
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Stop
                  </Button>
                )}
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    "rounded-none h-9 w-9",
                    isDarkMode ? "hover:bg-white/10" : "hover:bg-[#f2ece1]",
                  )}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close voice preview modal"
                  onClick={() => {
                    stopAllPreviews();
                    onClose();
                  }}
                  className={cn(
                    "rounded-none h-9 w-9",
                    isDarkMode ? "hover:bg-white/10" : "hover:bg-[#f2ece1]",
                  )}
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            {/* Filter & Audition Phrase Bar */}
            <div
              className={cn(
                "px-4 sm:px-6 py-3 sm:py-4 border-b space-y-3 shrink-0",
                isDarkMode
                  ? "bg-[#15120f] border-[#2e2822]"
                  : "bg-[#f8f4ec] border-[#e6dccb]",
              )}
            >
              <div className="flex flex-col md:flex-row gap-3">
                <div className="flex-1">
                  <label
                    htmlFor="voice-audition-line"
                    className={cn(
                      "block text-[11px] font-semibold uppercase tracking-wider mb-1",
                      isDarkMode ? "text-[#a89f91]" : "text-[#6e6457]",
                    )}
                  >
                    Audition Line
                  </label>
                  <input
                    id="voice-audition-line"
                    type="text"
                    value={sampleText}
                    onChange={(e) => setSampleText(e.target.value)}
                    placeholder={DEFAULT_AUDITION_LINE}
                    className={cn(
                      "w-full h-10 px-3 text-sm border outline-none transition-colors rounded-none",
                      isDarkMode
                        ? "bg-[#1f1b17] border-[#352e27] text-[#f5efe6] placeholder:text-[#786f64] focus:border-[#8b7355]"
                        : "bg-white border-[#d4c5b0] text-[#1a1a1a] placeholder:text-[#9c9284] focus:border-[#8b7355]",
                    )}
                  />
                </div>

                <div className="w-full md:w-72">
                  <label
                    htmlFor="voice-audition-search"
                    className={cn(
                      "block text-[11px] font-semibold uppercase tracking-wider mb-1",
                      isDarkMode ? "text-[#a89f91]" : "text-[#6e6457]",
                    )}
                  >
                    Filter Voices
                  </label>
                  <div className="relative">
                    <Search
                      className={cn(
                        "w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none",
                        isDarkMode ? "text-[#8c8275]" : "text-[#8b7e70]",
                      )}
                    />
                    <input
                      id="voice-audition-search"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, tone, accent..."
                      className={cn(
                        "w-full h-10 pl-9 pr-3 text-sm border outline-none transition-colors rounded-none",
                        isDarkMode
                          ? "bg-[#1f1b17] border-[#352e27] text-[#f5efe6] placeholder:text-[#786f64] focus:border-[#8b7355]"
                          : "bg-white border-[#d4c5b0] text-[#1a1a1a] placeholder:text-[#9c9284] focus:border-[#8b7355]",
                      )}
                    />
                  </div>
                </div>
              </div>

              {hasElevenLabs && (
                <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                  <div
                    className={cn(
                      "inline-flex max-w-full overflow-x-auto border p-0.5",
                      isDarkMode
                        ? "bg-[#1f1b17] border-[#352e27]"
                        : "bg-white border-[#d4c5b0]",
                    )}
                  >
                    {(
                      [
                        {
                          id: "elevenlabs",
                          label: `ElevenLabs (${Math.max(elevenLabsVoices.length, allVoiceItems.filter((v) => v.kind === "elevenlabs").length)})`,
                        },
                        ...(pinnedVoices.length > 0
                          ? [
                              {
                                id: "pinned" as const,
                                label: `Pinned (${pinnedVoices.length})`,
                              },
                            ]
                          : []),
                        { id: "all", label: `All (${allVoiceItems.length})` },
                        {
                          id: "builtin",
                          label: `Google Fallback (${GOOGLE_FALLBACK_VOICES.length})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveFilter(tab.id)}
                        className={cn(
                          "px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors",
                          activeFilter === tab.id
                            ? isDarkMode
                              ? "bg-[#8b7355] text-white"
                              : "bg-[#1a1a1a] text-white"
                            : isDarkMode
                              ? "text-[#b8afa2] hover:text-[#f5efe6]"
                              : "text-[#5c5347] hover:text-[#1a1a1a]",
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  {isFetchingVoices && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs",
                        isDarkMode ? "text-[#a89f91]" : "text-[#6e6457]",
                      )}
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Loading studio voices...
                    </span>
                  )}
                </div>
              )}

              {allAssignedTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span
                    className={cn(
                      "text-[10px] uppercase tracking-wider font-semibold inline-flex items-center gap-1 mr-1",
                      isDarkMode ? "text-[#a89f91]" : "text-[#6e6457]",
                    )}
                  >
                    <Tag className="w-3 h-3" />
                    Tags:
                  </span>
                  {selectedTagFilter && (
                    <button
                      type="button"
                      onClick={() => setSelectedTagFilter(null)}
                      className={cn(
                        "text-[11px] px-2 py-0.5 border cursor-pointer transition-colors",
                        isDarkMode
                          ? "border-[#352e27] text-[#cfc7bc] hover:bg-white/10"
                          : "border-[#d4c5b0] text-[#5c5347] hover:bg-[#f2ece1]",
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
                            prev?.toLowerCase() === tag.toLowerCase() ? null : tag,
                          )
                        }
                        className={cn(
                          "text-[11px] px-2 py-0.5 border cursor-pointer transition-colors",
                          active
                            ? "border-[#8b7355] bg-[#8b7355] text-white"
                            : isDarkMode
                              ? "border-[#352e27] bg-[#1f1b17] text-[#d4c5b0] hover:border-[#8b7355]"
                              : "border-[#d4c5b0] bg-white text-[#5c5347] hover:border-[#8b7355]",
                        )}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className={cn(
                    "px-3 py-2 text-xs border flex items-center justify-between gap-2",
                    isDarkMode
                      ? "bg-[#2b1a17] border-[#5c3028] text-[#f3b6ad]"
                      : "bg-[#fdf3f2] border-[#e7c3bd] text-[#8b2c20]",
                  )}
                >
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    className="underline text-xs shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>

            {/* Voice Grid */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar">
              {filteredVoices.length === 0 ? (
                <div
                  className={cn(
                    "py-16 text-center border border-dashed",
                    isDarkMode
                      ? "border-[#2e2822] text-[#a89f91]"
                      : "border-[#d4c5b0] text-[#6e6457]",
                  )}
                >
                  <p className="font-serif text-base">
                    {selectedTagFilter
                      ? `No voices match the tag "${selectedTagFilter}"${searchQuery ? ` and "${searchQuery}"` : ""}.`
                      : `No character voices match "${searchQuery}".`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSelectedTagFilter(null);
                      setActiveFilter("all");
                    }}
                    className="mt-3 text-xs uppercase tracking-wider underline text-[#8b7355]"
                  >
                    Clear filter
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredVoices.map((item) => {
                    const isLoading = loadingKey === item.key;
                    const isPlaying = playingKey === item.key;

                    return (
                      <div
                        key={item.key}
                        className={cn(
                          "border p-4 flex flex-col justify-between gap-4 transition-colors",
                          isPlaying
                            ? isDarkMode
                              ? "bg-[#251f19] border-[#8b7355]"
                              : "bg-[#f5efe4] border-[#8b7355]"
                            : isDarkMode
                              ? "bg-[#1f1b17] border-[#2e2822] hover:border-[#4b4034]"
                              : "bg-white border-[#e4dacb] hover:border-[#b9a890]",
                        )}
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <h3 className="font-serif font-semibold text-base truncate">
                              {item.name}
                            </h3>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {item.kind === "elevenlabs" && item.voiceId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    togglePinVoice({
                                      voice_id: item.voiceId!,
                                      public_owner_id: item.publicOwnerId,
                                      name: item.name,
                                      category: item.category,
                                      description: item.description,
                                      preview_url: item.previewUrl,
                                      labels: item.labels,
                                    })
                                  }
                                  aria-label={
                                    pinnedVoiceIdSet.has(item.voiceId)
                                      ? `Unpin ${item.name}`
                                      : `Pin ${item.name}`
                                  }
                                  aria-pressed={pinnedVoiceIdSet.has(item.voiceId)}
                                  title={
                                    pinnedVoiceIdSet.has(item.voiceId)
                                      ? `Unpin ${item.name}`
                                      : `Pin ${item.name}`
                                  }
                                  className={cn(
                                    "p-1 transition-colors cursor-pointer",
                                    pinnedVoiceIdSet.has(item.voiceId)
                                      ? "text-amber-500 hover:text-amber-400"
                                      : isDarkMode
                                        ? "text-[#8c8275] hover:text-amber-400"
                                        : "text-[#8b7e70] hover:text-amber-700",
                                  )}
                                >
                                  <Pin
                                    className={cn(
                                      "w-3.5 h-3.5",
                                      pinnedVoiceIdSet.has(item.voiceId) &&
                                        "fill-current",
                                    )}
                                  />
                                </button>
                              )}
                              <span
                                className={cn(
                                  "text-[11px] uppercase tracking-wider shrink-0",
                                  isPlaying
                                    ? "text-[#8b7355] font-semibold"
                                    : isDarkMode
                                      ? "text-[#8c8275]"
                                      : "text-[#8b7e70]",
                                )}
                              >
                                {isPlaying
                                  ? "Playing"
                                  : item.kind === "builtin"
                                    ? "Google"
                                    : "Studio"}
                              </span>
                            </div>
                          </div>

                          <p
                            className={cn(
                              "text-xs truncate",
                              isDarkMode ? "text-[#b8afa2]" : "text-[#6e6457]",
                            )}
                            title={item.metadataLine}
                          >
                            {item.metadataLine}
                          </p>

                          <p
                            className={cn(
                              "text-xs leading-relaxed line-clamp-2 pt-1",
                              isDarkMode ? "text-[#9c9284]" : "text-[#5c5347]",
                            )}
                          >
                            {item.description}
                          </p>

                          {item.kind === "elevenlabs" && item.voiceId && (
                            <VoiceTagsControl
                              voiceId={item.voiceId}
                              voiceName={item.name}
                              tags={getTagsForVoice(item.voiceId)}
                              allAssignedTags={allAssignedTags}
                              onAddTag={addVoiceTag}
                              onRemoveTag={removeVoiceTag}
                              isDarkMode={isDarkMode}
                              compact
                            />
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant={isPlaying ? "default" : "outline"}
                            onClick={() => handleToggleAudition(item)}
                            aria-label={
                              isPlaying
                                ? `Stop ${item.name} preview`
                                : `Play ${item.name} preview`
                            }
                            className={cn(
                              "flex-1 h-10 rounded-none whitespace-nowrap justify-center gap-2 text-xs font-medium uppercase tracking-wider transition-colors cursor-pointer",
                              isPlaying
                                ? "bg-[#8b7355] hover:bg-[#776145] text-white border-[#8b7355]"
                                : isDarkMode
                                  ? "border-[#3d342b] bg-transparent text-[#f5efe6] hover:bg-white/10 hover:text-white dark:bg-transparent dark:hover:bg-white/10 dark:hover:text-white"
                                  : "border-[#d4c5b0] bg-transparent text-[#1a1a1a] hover:bg-[#f6f1e7] hover:text-[#1a1a1a] dark:bg-transparent dark:hover:bg-[#f6f1e7] dark:hover:text-[#1a1a1a]",
                            )}
                          >
                            {isLoading ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                Loading
                              </>
                            ) : isPlaying ? (
                              <>
                                <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                                Stop Preview
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                                Play Voice
                              </>
                            )}
                          </Button>
                          {onAssignVoice && (() => {
                            const isAssigned =
                              item.kind === "elevenlabs"
                                ? Boolean(item.voiceId && currentVoiceId === item.voiceId)
                                : currentVoiceProvider === item.voiceProvider;
                            const isAssigningThis = assigningKey === item.key;
                            return (
                              <Button
                                type="button"
                                variant={isAssigned ? "default" : "outline"}
                                disabled={Boolean(assigningKey)}
                                onClick={() => {
                                  onAssignVoice(item.voiceProvider, item.voiceId);
                                }}
                                className={cn(
                                  "h-10 px-3 rounded-none whitespace-nowrap gap-1.5 text-xs font-medium uppercase tracking-wider transition-colors cursor-pointer shrink-0",
                                  isAssigned
                                    ? "bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700"
                                    : isDarkMode
                                      ? "border-[#3d342b] bg-transparent text-[#f5efe6] hover:bg-[#2c241d] hover:text-white dark:bg-transparent dark:hover:bg-[#2c241d] dark:hover:text-white"
                                      : "border-[#d4c5b0] bg-transparent text-[#1a1a1a] hover:bg-[#efe6d8] hover:text-[#1a1a1a] dark:bg-transparent dark:hover:bg-[#efe6d8] dark:hover:text-[#1a1a1a]",
                                )}
                              >
                                {isAssigningThis ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                ) : (
                                  isAssigned && (
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                  )
                                )}
                                {isAssigningThis
                                  ? "Adding..."
                                  : isAssigned
                                    ? "Assigned"
                                    : "Assign"}
                              </Button>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              className={cn(
                "px-4 sm:px-6 py-3 sm:py-4 border-t flex flex-wrap items-center justify-between gap-3 sm:gap-4 shrink-0",
                isDarkMode
                  ? "bg-[#15120f] border-[#2e2822]"
                  : "bg-[#f8f4ec] border-[#e6dccb]",
              )}
            >
              <span
                className={cn(
                  "text-xs",
                  isDarkMode ? "text-[#a89f91]" : "text-[#6e6457]",
                )}
              >
                Showing {filteredVoices.length} of {allVoiceItems.length} voices
              </span>
              <Button
                type="button"
                onClick={() => {
                  stopAllPreviews();
                  onClose();
                }}
                className={cn(
                  "rounded-none h-10 px-6 whitespace-nowrap uppercase tracking-widest text-xs",
                  isDarkMode
                    ? "bg-[#f5efe6] text-[#191613] hover:bg-[#e6dccb]"
                    : "bg-[#1a1a1a] text-white hover:bg-[#333333]",
                )}
              >
                Done
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
