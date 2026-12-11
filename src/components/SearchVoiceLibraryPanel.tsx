import React, { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import {
  Check,
  Loader2,
  Pin,
  Play,
  Search,
  Sparkles,
  Square,
  Tag,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  PinnedElevenLabsVoice,
  usePinnedElevenLabsVoices,
} from "../services/pinnedVoicesService";
import { useElevenLabsVoiceTags } from "../services/voiceTagsService";
import { VoiceTagsControl } from "./VoiceTagsControl";

export interface SharedLibraryVoice {
  voice_id: string;
  public_owner_id: string;
  name: string;
  category?: string;
  accent?: string;
  age?: string;
  gender?: string;
  description?: string;
  descriptive?: string;
  use_case?: string;
  preview_url?: string;
  is_added_by_user?: boolean;
  cloned_by_count?: number;
  featured?: boolean;
}

export interface SearchVoiceCharacterInfo {
  id: string;
  name: string;
  gender?: "male" | "female" | string;
  description?: string;
  personality?: string;
}

interface SearchVoiceLibraryPanelProps {
  character: SearchVoiceCharacterInfo;
  currentVoiceId?: string;
  existingVoiceIds?: Set<string>;
  isDarkMode?: boolean;
  onAssignVoice: (voiceId: string, voiceName: string) => Promise<void> | void;
  onRefreshVoices?: () => Promise<void>;
  onCancel?: () => void;
}

const ACCENT_PATTERNS: Array<{ pattern: RegExp; accent: string }> = [
  { pattern: /\b(british|english|london|uk|cockney|oxford|cambridge|victorian)\b/i, accent: "british" },
  { pattern: /\b(american|us|new york|midwest|southern|texas|california)\b/i, accent: "american" },
  { pattern: /\b(australian|aussie|sydney|melbourne)\b/i, accent: "australian" },
  { pattern: /\b(irish|dublin)\b/i, accent: "irish" },
  { pattern: /\b(scottish|scotland|highland|edinburgh)\b/i, accent: "scottish" },
  { pattern: /\b(french|paris|parisian|france)\b/i, accent: "french" },
  { pattern: /\b(russian|moscow|st\.?\s*petersburg)\b/i, accent: "russian" },
  { pattern: /\b(german|prussian|austrian|berlin|vienna)\b/i, accent: "german" },
  { pattern: /\b(italian|rome|venice|florence|milan)\b/i, accent: "italian" },
  { pattern: /\b(spanish|madrid|castilian)\b/i, accent: "spanish" },
  { pattern: /\b(indian|delhi|mumbai)\b/i, accent: "indian" },
  { pattern: /\b(african)\b/i, accent: "african" },
];

const VOCAL_KEYWORDS = [
  "warm", "deep", "gravelly", "raspy", "smooth", "soft", "gentle", "calm",
  "commanding", "authoritative", "aristocratic", "noble", "refined", "cynical",
  "witty", "playful", "cheerful", "bright", "sweet", "shy", "timid", "quiet",
  "melancholic", "brooding", "dark", "mysterious", "stern", "harsh", "gruff",
  "confident", "charismatic", "charming", "elegant", "poetic", "dramatic",
  "energetic", "wise", "patient", "kind", "cold", "proud", "scholarly",
  "eccentric", "weary", "tragic", "romantic", "heroic", "military", "mentor",
  "villain", "storyteller", "narrator", "husky", "resonant", "rich", "soothing",
];

function inferInitialFilters(character: SearchVoiceCharacterInfo) {
  const combinedDesc = [character.description, character.personality]
    .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    .join(" ");

  let gender =
    character.gender === "male" || character.gender === "female"
      ? character.gender
      : "all";
  if (gender === "all" && combinedDesc) {
    if (/\b(he|him|his|man|gentleman|boy|father|king|prince|brother|husband)\b/i.test(combinedDesc)) {
      gender = "male";
    } else if (/\b(she|her|hers|woman|lady|girl|mother|queen|princess|sister|wife)\b/i.test(combinedDesc)) {
      gender = "female";
    }
  }

  let age = "all";
  if (/\b(elderly|old|aged|ancient|grandfather|grandmother|patriarch|matriarch|wrinkled|white-haired)\b/i.test(combinedDesc)) {
    age = "old";
  } else if (/\b(middle-aged|middle aged|seasoned|mature|forty|fifty|father|mother)\b/i.test(combinedDesc)) {
    age = "middle_aged";
  } else if (/\b(young|youth|youthful|teen|adolescent|girl|boy|debutante|student)\b/i.test(combinedDesc)) {
    age = "young";
  }

  let accent = "all";
  for (const entry of ACCENT_PATTERNS) {
    if (entry.pattern.test(combinedDesc)) {
      accent = entry.accent;
      break;
    }
  }

  const lower = combinedDesc.toLowerCase();
  const matchedKeywords = VOCAL_KEYWORDS.filter((kw) =>
    new RegExp(`\\b${kw}\\b`, "i").test(lower),
  ).slice(0, 2);

  return {
    descriptionText: combinedDesc || `${character.name}`,
    keywords: matchedKeywords.join(" "),
    gender,
    age,
    accent,
  };
}

function formatMetaLabel(value?: string): string {
  if (!value) return "";
  return value.replace(/_/g, " ");
}

export const SearchVoiceLibraryPanel: React.FC<SearchVoiceLibraryPanelProps> = ({
  character,
  currentVoiceId,
  existingVoiceIds,
  isDarkMode = true,
  onAssignVoice,
  onRefreshVoices,
  onCancel,
}) => {
  const initial = inferInitialFilters(character);

  const [descriptionText, setDescriptionText] = useState(initial.descriptionText);
  const [keywordQuery, setKeywordQuery] = useState(initial.keywords);
  const [genderFilter, setGenderFilter] = useState(initial.gender);
  const [ageFilter, setAgeFilter] = useState(initial.age);
  const [accentFilter, setAccentFilter] = useState(initial.accent);
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [results, setResults] = useState<SharedLibraryVoice[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearchedOnce, setHasSearchedOnce] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [assigningVoiceId, setAssigningVoiceId] = useState<string | null>(null);
  const [listTab, setListTab] = useState<"results" | "pinned">("results");
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);

  const { pinnedVoices, isVoicePinned, togglePinVoice } =
    usePinnedElevenLabsVoices();
  const {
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

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreviewAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingVoiceId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, [stopPreviewAudio]);

  const executeSearch = useCallback(
    async (overrides?: {
      description?: string;
      search?: string;
      gender?: string;
      age?: string;
      accent?: string;
      category?: string;
    }) => {
      stopPreviewAudio();
      setIsSearching(true);
      setErrorMessage(null);
      setInfoMessage(null);

      try {
        const res = await fetch("/api/tts/elevenlabs/search-library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            description: overrides?.description ?? descriptionText,
            search: overrides?.search ?? keywordQuery,
            gender: overrides?.gender ?? genderFilter,
            age: overrides?.age ?? ageFilter,
            accent: overrides?.accent ?? accentFilter,
            category: overrides?.category ?? categoryFilter,
            pageSize: 35,
          }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(
            errData.message || errData.error || "Failed to search Voice Library.",
          );
        }

        const data = await res.json();
        const voices: SharedLibraryVoice[] = Array.isArray(data?.voices)
          ? data.voices
          : [];
        setResults(voices);
        setHasSearchedOnce(true);

        if (data?.usedSearchTerms && !keywordQuery && overrides?.search === undefined) {
          setInfoMessage(`Matched using character traits: "${data.usedSearchTerms}"`);
        }
      } catch (err: any) {
        console.error("Search Voice Library failed:", err);
        setErrorMessage(err?.message || "Failed to search ElevenLabs Voice Library.");
        setHasSearchedOnce(true);
      } finally {
        setIsSearching(false);
      }
    },
    [
      accentFilter,
      ageFilter,
      categoryFilter,
      descriptionText,
      genderFilter,
      keywordQuery,
      stopPreviewAudio,
    ],
  );

  // Sync & auto-search whenever switching characters
  useEffect(() => {
    const next = inferInitialFilters(character);
    setDescriptionText(next.descriptionText);
    setKeywordQuery(next.keywords);
    setGenderFilter(next.gender);
    setAgeFilter(next.age);
    setAccentFilter(next.accent);
    setCategoryFilter("all");
    void executeSearch({
      description: next.descriptionText,
      search: next.keywords,
      gender: next.gender,
      age: next.age,
      accent: next.accent,
      category: "all",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character.id]);

  const handleTogglePreview = (voice: SharedLibraryVoice | PinnedElevenLabsVoice) => {
    if (playingVoiceId === voice.voice_id) {
      stopPreviewAudio();
      return;
    }

    stopPreviewAudio();
    if (!voice.preview_url) {
      setErrorMessage(`No audio sample is available for ${voice.name}.`);
      return;
    }

    const audio = new Audio(voice.preview_url);
    audioRef.current = audio;
    setPlayingVoiceId(voice.voice_id);
    setErrorMessage(null);

    audio.onended = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlayingVoiceId(null);
      }
    };
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlayingVoiceId(null);
      }
      setErrorMessage(`Failed to play audio preview for ${voice.name}.`);
    };

    void audio.play().catch((err) => {
      console.warn("Voice preview playback failed:", err);
      setPlayingVoiceId(null);
      setErrorMessage(`Unable to play preview for ${voice.name}.`);
    });
  };

  const handleSelectAndAssign = async (
    voice: SharedLibraryVoice | PinnedElevenLabsVoice,
  ) => {
    if (assigningVoiceId) return;
    stopPreviewAudio();
    setErrorMessage(null);
    setAssigningVoiceId(voice.voice_id);

    try {
      // ElevenLabs Voice Library voices synthesize directly by voice_id without consuming custom voice slots
      await onAssignVoice(voice.voice_id, voice.name);
    } catch (err: any) {
      console.error("Assign library voice failed:", err);
      setErrorMessage(
        err?.message || "Failed to assign selected voice.",
      );
    } finally {
      setAssigningVoiceId(null);
    }
  };

  const labelClass = "text-[10px] font-bold uppercase tracking-widest text-[#8b7355] block mb-1.5";
  const inputClass = isDarkMode
    ? "bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#786c5e] focus:border-[#8b7355] [color-scheme:dark]"
    : "bg-[#decaa9] border-[#96784e] text-[#21150c] placeholder:text-gray-400 focus:border-[#8b7355] [color-scheme:light]";
  const borderClass = isDarkMode ? "border-[#2e2822]" : "border-[#e3dacb]";
  const mutedTextClass = isDarkMode ? "text-[#a89f91]" : "text-gray-500";
  const surfaceClass = isDarkMode ? "bg-[#141210]" : "bg-[#dcc7a5]";

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 custom-scrollbar">
        {/* Character Description Input */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355]">
              Character Description (used to rank &amp; match voices)
            </label>
            {character.description && descriptionText !== character.description && (
              <button
                type="button"
                onClick={() => {
                  const next = inferInitialFilters(character);
                  setDescriptionText(next.descriptionText);
                  setKeywordQuery(next.keywords);
                  setGenderFilter(next.gender);
                  setAgeFilter(next.age);
                  setAccentFilter(next.accent);
                }}
                className="text-[10px] underline text-[#8b7355] hover:opacity-80 cursor-pointer"
              >
                Reset to character bio
              </button>
            )}
          </div>
          <textarea
            value={descriptionText}
            onChange={(e) => setDescriptionText(e.target.value)}
            placeholder="Describe the character's voice, personality, age, or role..."
            className={cn(
              "w-full h-20 p-3 text-xs sm:text-sm border rounded-none outline-none resize-y",
              inputClass,
            )}
          />
        </div>

        {/* Search Keywords & Structured Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="sm:col-span-2 lg:col-span-2">
            <label className={labelClass}>Keywords (optional)</label>
            <div className="relative">
              <Search
                className={cn(
                  "w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none",
                  mutedTextClass,
                )}
              />
              <input
                type="text"
                value={keywordQuery}
                onChange={(e) => setKeywordQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void executeSearch();
                  }
                }}
                placeholder="e.g. warm baritone, calm narrator..."
                className={cn(
                  "w-full h-9 pl-8 pr-3 border text-xs outline-none rounded-none",
                  inputClass,
                )}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>Gender</label>
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              className={cn(
                "w-full h-9 px-2.5 border text-xs outline-none rounded-none",
                inputClass,
              )}
            >
              <option value="all">Any</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="neutral">Neutral</option>
            </select>
          </div>

          <div>
            <label className={labelClass}>Age</label>
            <select
              value={ageFilter}
              onChange={(e) => setAgeFilter(e.target.value)}
              className={cn(
                "w-full h-9 px-2.5 border text-xs outline-none rounded-none",
                inputClass,
              )}
            >
              <option value="all">Any</option>
              <option value="young">Young</option>
              <option value="middle_aged">Middle Aged</option>
              <option value="old">Older</option>
            </select>
          </div>

          <div>
            <label className={labelClass}>Accent</label>
            <select
              value={accentFilter}
              onChange={(e) => setAccentFilter(e.target.value)}
              className={cn(
                "w-full h-9 px-2.5 border text-xs outline-none rounded-none",
                inputClass,
              )}
            >
              <option value="all">Any</option>
              <option value="american">American</option>
              <option value="british">British</option>
              <option value="australian">Australian</option>
              <option value="irish">Irish</option>
              <option value="scottish">Scottish</option>
              <option value="french">French</option>
              <option value="russian">Russian</option>
              <option value="german">German</option>
              <option value="italian">Italian</option>
              <option value="spanish">Spanish</option>
              <option value="indian">Indian</option>
              <option value="african">African</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Category filter"
              className={cn(
                "h-10 sm:h-9 px-2.5 border text-xs outline-none rounded-none w-full sm:w-auto",
                inputClass,
              )}
            >
              <option value="all">All Categories</option>
              <option value="high_quality">High Quality</option>
              <option value="professional">Professional</option>
              <option value="famous">Famous</option>
            </select>

            {infoMessage && (
              <span className={cn("text-[11px]", mutedTextClass)}>
                {infoMessage}
              </span>
            )}
          </div>

          <Button
            type="button"
            onClick={() => void executeSearch()}
            disabled={isSearching}
            className={cn(
              "h-10 sm:h-9 px-4 rounded-none text-xs font-bold uppercase tracking-wider gap-2 cursor-pointer w-full sm:w-auto justify-center",
              isDarkMode
                ? "bg-[#8b7355] hover:bg-[#776145] text-white"
                : "bg-[#1a1a1a] hover:bg-[#333333] text-white",
            )}
          >
            {isSearching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            Search Voice Library
          </Button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className={cn(
              "p-3 text-xs border",
              isDarkMode
                ? "bg-[#2b1a17] border-[#5c3028] text-[#f3b6ad]"
                : "bg-[#fdf3f2] border-[#e7c3bd] text-[#8b2c20]",
            )}
          >
            {errorMessage}
          </div>
        )}

        {/* Segmented Tabs: Search Results vs Pinned Voices */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className={cn(
              "inline-flex border p-0.5",
              isDarkMode
                ? "bg-[#141210] border-[#2e2822]"
                : "bg-[#c7ae87] border-[#96784e]",
            )}
          >
            <button
              type="button"
              onClick={() => setListTab("results")}
              className={cn(
                "px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer",
                listTab === "results"
                  ? isDarkMode
                    ? "bg-[#8b7355] text-white"
                    : "bg-[#1a1a1a] text-white"
                  : isDarkMode
                    ? "text-[#a89f91] hover:text-[#ece6dd]"
                    : "text-[#5c5347] hover:text-[#241910]",
              )}
            >
              Search Results ({results.length})
            </button>
            <button
              type="button"
              onClick={() => setListTab("pinned")}
              className={cn(
                "px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors inline-flex items-center gap-1.5 cursor-pointer",
                listTab === "pinned"
                  ? isDarkMode
                    ? "bg-[#8b7355] text-white"
                    : "bg-[#1a1a1a] text-white"
                  : isDarkMode
                    ? "text-[#a89f91] hover:text-[#ece6dd]"
                    : "text-[#5c5347] hover:text-[#241910]",
              )}
            >
              <Pin
                className={cn(
                  "w-3 h-3",
                  pinnedVoices.length > 0 &&
                    listTab !== "pinned" &&
                    "text-amber-500 fill-amber-500/40",
                )}
              />
              Pinned Voices ({pinnedVoices.length})
            </button>
          </div>
          {pinnedVoices.length > 0 && listTab === "results" && (
            <span className={cn("text-[11px]", mutedTextClass)}>
              Click the pin icon to save voices across characters
            </span>
          )}
        </div>

        {allAssignedTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("text-[10px] uppercase tracking-wider font-bold inline-flex items-center gap-1 mr-1", mutedTextClass)}>
              <Tag className="w-3 h-3" />
              Filter tag:
            </span>
            {selectedTagFilter && (
              <button
                type="button"
                onClick={() => setSelectedTagFilter(null)}
                className={cn(
                  "text-[10px] px-2 py-0.5 border cursor-pointer transition-colors",
                  isDarkMode
                    ? "border-[#3d342b] text-[#cfc7bc] hover:bg-[#2a231c]"
                    : "border-[#96784e] text-[#5c5347] hover:bg-[#f5efe6]",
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
                    "text-[10px] px-2 py-0.5 border cursor-pointer transition-colors",
                    active
                      ? "border-[#8b7355] bg-[#8b7355] text-white"
                      : isDarkMode
                        ? "border-[#352c23] bg-[#191613] text-[#d4c5b0] hover:border-[#8b7355]"
                        : "border-[#dcd2c2] bg-[#decaa9] text-[#3d2817] hover:border-[#8b7355]",
                  )}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}

        {/* Voice Library Results / Pinned List */}
        {(() => {
          const baseList = listTab === "pinned" ? pinnedVoices : results;
          const displayedVoices = selectedTagFilter
            ? baseList.filter((v) =>
                getTagsForVoice(v.voice_id).some(
                  (t) => t.toLowerCase() === selectedTagFilter.toLowerCase(),
                ),
              )
            : baseList;
          return (
        <div
          className={cn(
            "border divide-y max-h-[340px] overflow-y-auto custom-scrollbar",
            borderClass,
            surfaceClass,
            isDarkMode ? "divide-[#2e2822]" : "divide-[#e3dacb]",
          )}
        >
          {listTab === "results" && isSearching ? (
            <div className={cn("p-10 flex flex-col items-center justify-center gap-2.5", mutedTextClass)}>
              <Loader2 className="w-6 h-6 animate-spin text-[#8b7355]" />
              <span className="text-[11px] uppercase tracking-widest font-medium">
                Searching ElevenLabs Voice Library...
              </span>
            </div>
          ) : listTab === "pinned" && pinnedVoices.length === 0 ? (
            <div className={cn("p-10 text-center space-y-1.5", mutedTextClass)}>
              <Pin className="w-6 h-6 mx-auto opacity-40" />
              <p className="text-xs font-medium">No pinned ElevenLabs voices yet.</p>
              <p className="text-[11px] opacity-80">
                Pin any voice from Search Results to keep it here for quick auditioning and assignment.
              </p>
            </div>
          ) : listTab === "results" && results.length === 0 ? (
            <div className={cn("p-10 text-center space-y-1.5", mutedTextClass)}>
              <Volume2 className="w-6 h-6 mx-auto opacity-40" />
              <p className="text-xs font-medium">
                {hasSearchedOnce
                  ? "No matching voices found for those filters."
                  : "Enter keywords or use the character description to search."}
              </p>
              {hasSearchedOnce && (
                <p className="text-[11px] opacity-80">
                  Try clearing Keywords or setting Age/Accent to Any and searching again.
                </p>
              )}
            </div>
          ) : displayedVoices.length === 0 && selectedTagFilter ? (
            <div className={cn("p-8 text-center space-y-2", mutedTextClass)}>
              <p className="text-xs font-medium">
                No voices in this view match the tag "{selectedTagFilter}".
              </p>
              <button
                type="button"
                onClick={() => setSelectedTagFilter(null)}
                className="text-[11px] underline text-[#8b7355] cursor-pointer"
              >
                Clear tag filter
              </button>
            </div>
          ) : (
            displayedVoices.map((voice) => {
              const isPlaying = playingVoiceId === voice.voice_id;
              const isAssigning = assigningVoiceId === voice.voice_id;
              const isCurrent = currentVoiceId === voice.voice_id;
              const isPinned = isVoicePinned(voice.voice_id);
              const inPersonal =
                voice.is_added_by_user || existingVoiceIds?.has(voice.voice_id);

              const metaChips = [
                voice.gender,
                formatMetaLabel(voice.age),
                voice.accent,
                voice.descriptive,
                formatMetaLabel(voice.use_case),
              ].filter(Boolean);

              return (
                <div
                  key={voice.voice_id}
                  className={cn(
                    "p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors",
                    isPinned &&
                      (isDarkMode ? "bg-[#1c1813]" : "bg-[#fcf8ef]"),
                    isDarkMode ? "hover:bg-[#1f1a16]" : "hover:bg-white",
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-serif font-bold truncate">
                        {voice.name}
                      </span>
                      {isPinned && (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-[9px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 border",
                            isDarkMode
                              ? "border-amber-700/60 text-amber-300 bg-amber-950/40"
                              : "border-amber-300 text-amber-800 bg-[#d5bb90]",
                          )}
                        >
                          <Pin className="w-2.5 h-2.5 fill-current" />
                          Pinned
                        </span>
                      )}
                      {voice.category && (
                        <span
                          className={cn(
                            "text-[9px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 border",
                            isDarkMode
                              ? "border-[#3d342b] text-[#c4a77d] bg-[#211c18]"
                              : "border-[#dcd2c2] text-[#7a6345] bg-[#c7ae87]",
                          )}
                        >
                          {formatMetaLabel(voice.category)}
                        </span>
                      )}
                      {inPersonal && (
                        <span
                          className={cn(
                            "text-[9px] font-sans font-semibold uppercase tracking-wider px-1.5 py-0.5",
                            isDarkMode
                              ? "bg-emerald-950/60 text-emerald-300"
                              : "bg-emerald-50 text-emerald-700",
                          )}
                        >
                          In Library
                        </span>
                      )}
                    </div>

                    {metaChips.length > 0 && (
                      <div className={cn("text-[11px] capitalize", mutedTextClass)}>
                        {metaChips.join(" · ")}
                      </div>
                    )}

                    {voice.description && (
                      <p
                        className={cn(
                          "text-xs leading-relaxed line-clamp-2",
                          isDarkMode ? "text-[#cfc7bc]" : "text-gray-700",
                        )}
                      >
                        {voice.description}
                      </p>
                    )}

                    <VoiceTagsControl
                      voiceId={voice.voice_id}
                      voiceName={voice.name}
                      tags={getTagsForVoice(voice.voice_id)}
                      allAssignedTags={allAssignedTags}
                      onAddTag={addVoiceTag}
                      onRemoveTag={removeVoiceTag}
                      isDarkMode={isDarkMode}
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        togglePinVoice({
                          ...voice,
                          is_added_by_user: Boolean(inPersonal),
                        })
                      }
                      aria-label={
                        isPinned
                          ? `Unpin ${voice.name}`
                          : `Pin ${voice.name}`
                      }
                      aria-pressed={isPinned}
                      title={
                        isPinned
                          ? `Unpin ${voice.name}`
                          : `Pin ${voice.name} for quick access`
                      }
                      className={cn(
                        "h-8 px-2.5 rounded-none text-xs gap-1.5 cursor-pointer transition-colors",
                        isPinned
                          ? isDarkMode
                            ? "border-amber-700/70 bg-amber-950/40 text-amber-300 hover:bg-amber-950/60"
                            : "border-amber-400 bg-[#d5bb90] text-amber-800 hover:bg-amber-100"
                          : isDarkMode
                            ? "border-[#3d342b] bg-transparent text-[#cfc7bc] hover:bg-[#2a231c] hover:text-white"
                            : "border-[#96784e] bg-[#decaa9] text-[#5c5347] hover:bg-[#f5efe6] hover:text-[#2d1f13]",
                      )}
                    >
                      <Pin
                        className={cn(
                          "w-3 h-3",
                          isPinned && "fill-current",
                        )}
                      />
                      <span className="hidden sm:inline">
                        {isPinned ? "Pinned" : "Pin"}
                      </span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!voice.preview_url}
                      onClick={() => handleTogglePreview(voice)}
                      className={cn(
                        "h-8 px-2.5 rounded-none text-xs gap-1.5 cursor-pointer",
                        isDarkMode
                          ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#2a231c]"
                          : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#f5efe6]",
                      )}
                      title={isPlaying ? "Stop preview" : `Play sample for ${voice.name}`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="w-3 h-3 fill-current text-amber-500" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current text-[#8b7355]" />
                          Preview
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(assigningVoiceId)}
                      onClick={() => void handleSelectAndAssign(voice)}
                      className={cn(
                        "h-8 px-3 rounded-none text-xs font-bold uppercase tracking-wider gap-1.5 cursor-pointer",
                        isCurrent
                          ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                          : "bg-[#8b7355] hover:bg-[#776145] text-white",
                      )}
                    >
                      {isAssigning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      {isAssigning ? "Assigning..." : isCurrent ? "Assigned" : "Assign"}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
          );
        })()}
      </div>

      {onCancel && (
        <div
          className={cn(
            "px-4 sm:px-6 py-3 sm:py-4 border-t flex justify-end shrink-0",
            borderClass,
            isDarkMode ? "bg-[#141210]" : "bg-[#decaa9]",
          )}
        >
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              stopPreviewAudio();
              onCancel();
            }}
            className={cn(
              "h-10 sm:h-9 px-4 rounded-none text-xs uppercase tracking-widest cursor-pointer w-full sm:w-auto",
              isDarkMode
                ? "border-[#3d342b] text-[#ece6dd] hover:bg-[#2a231c]"
                : "border-[#96784e] text-[#21150c] hover:bg-[#f5efe6]",
            )}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
};
