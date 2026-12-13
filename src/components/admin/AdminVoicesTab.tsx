import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronDown,
  Eye,
  Loader2,
  Mic,
  Pin,
  Save,
  Search,
  Sparkles,
  Volume2,
} from "lucide-react";
import { shouldAutoFocusDropdownInput } from "../../lib/platform";
import { usePinnedElevenLabsVoices } from "../../services/pinnedVoicesService";
import { CachedAsset } from "../CachedAsset";
import { appendCacheBuster } from "./adminAssetUtils";
import type { Novel } from "../../types";

export interface VoicePickerProps {
  value: string;
  selectedVoiceName?: string;
  onChange: (voiceId: string) => void;
  availableVoices: any[];
  placeholder?: string;
  onPreview: (voiceId: string, voiceName: string) => Promise<void>;
  onRefreshVoices?: () => Promise<void>;
  isTesting?: boolean;
}

export function VoicePicker({
  value,
  selectedVoiceName,
  onChange,
  availableVoices,
  placeholder = "Select a voice...",
  onPreview,
}: VoicePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [addingVoiceId] = useState<string | null>(null);
  const { pinnedVoices, pinnedVoiceIdSet, togglePinVoice } =
    usePinnedElevenLabsVoices();

  const availableIdSet = useMemo(
    () => new Set(availableVoices.map((v) => v.voice_id)),
    [availableVoices],
  );

  const selectedVoice =
    availableVoices.find((v) => v.voice_id === value) ||
    pinnedVoices.find((v) => v.voice_id === value) ||
    (value
      ? {
          voice_id: value,
          name: selectedVoiceName || `Voice Library (${value.slice(0, 8)}…)`,
          category: "voice library",
        }
      : undefined);

  const groupedVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery = (v: any) =>
      !q ||
      v.name?.toLowerCase().includes(q) ||
      v.category?.toLowerCase().includes(q) ||
      v.description?.toLowerCase().includes(q) ||
      (v.labels &&
        Object.values(v.labels).some(
          (l) => typeof l === "string" && l.toLowerCase().includes(q),
        ));

    const availableMap = new Map(availableVoices.map((v) => [v.voice_id, v]));
    const pinnedGroup = pinnedVoices
      .map((pv) => {
        const match = availableMap.get(pv.voice_id);
        if (match) {
          return {
            ...match,
            public_owner_id: pv.public_owner_id,
            preview_url: match.preview_url || pv.preview_url,
          };
        }
        const labels: Record<string, string> = {};
        if (pv.gender) labels.gender = pv.gender;
        if (pv.age) labels.age = pv.age.replace(/_/g, " ");
        if (pv.accent) labels.accent = pv.accent;
        return {
          voice_id: pv.voice_id,
          name: pv.name,
          category: pv.category || "voice library",
          description: pv.description,
          preview_url: pv.preview_url,
          public_owner_id: pv.public_owner_id,
          labels: Object.keys(labels).length > 0 ? labels : undefined,
        };
      })
      .filter(matchesQuery);

    const filtered = availableVoices.filter(matchesQuery);
    const groups = filtered.reduce((acc: Record<string, any[]>, voice: any) => {
      const cat = voice.category || "Other";
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(voice);
      return acc;
    }, {});
    const sorted = Object.entries(groups).sort();
    if (pinnedGroup.length > 0) {
      return [["Pinned Voices", pinnedGroup], ...sorted] as Array<[string, any[]]>;
    }
    return sorted;
  }, [availableVoices, pinnedVoices, searchQuery]);

  const handleSelectVoice = (voice: any) => {
    onChange(voice.voice_id);
    setIsOpen(false);
  };

  return (
    <div className="relative w-full">
      <div
        className="w-full p-2 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] text-sm flex items-center justify-between cursor-pointer hover:border-[#8b7355] transition-colors"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="truncate flex-1">
          {selectedVoice ? (
            <div className="flex items-center gap-2">
              <span className="font-medium">{selectedVoice.name}</span>
              <span className="text-[10px] text-gray-400 dark:text-[#8c7f70] capitalize bg-[#d7c09c] dark:bg-[#211c18] px-1 rounded">
                {selectedVoice.category}
              </span>
            </div>
          ) : (
            <span className="text-gray-400 dark:text-[#8c7f70]">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-gray-400 dark:text-[#8c7f70] transition-transform",
            isOpen && "rotate-180",
          )}
        />
      </div>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />
          <div className="absolute top-full left-0 right-0 z-50 mt-1 bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] shadow-xl rounded overflow-hidden flex flex-col max-h-80">
            <div className="p-2 border-b border-[#b39770] dark:border-[#2e261f] flex items-center gap-2 bg-[#d7c09c] dark:bg-[#211c18]">
              <Search className="w-3.5 h-3.5 text-gray-400 dark:text-[#8c7f70]" />
              <input
                autoFocus={shouldAutoFocusDropdownInput()}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search voices..."
                className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400 dark:placeholder:text-[#786b59]"
                onClick={(e) => e.stopPropagation()}
              />
            </div>

            <div className="overflow-y-auto flex-1 custom-scrollbar min-h-0">
              {groupedVoices.length === 0 ? (
                <div className="p-4 text-center text-xs text-gray-400 dark:text-[#8c7f70]">
                  No voices found
                </div>
              ) : (
                groupedVoices.map(([category, voices]) => (
                  <div key={category}>
                    <div className="bg-[#c8af89] dark:bg-[#141210] px-2 py-1 sticky top-0 z-10 flex items-center justify-between">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] inline-flex items-center gap-1">
                        {category === "Pinned Voices" && (
                          <Pin className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                        )}
                        {category}
                      </span>
                    </div>
                    <div className="divide-y divide-gray-50 dark:divide-[#26201a]">
                      {(voices as any[]).map((voice: any) => {
                        const isPinned = pinnedVoiceIdSet.has(voice.voice_id);
                        const isAdding = addingVoiceId === voice.voice_id;
                        return (
                          <div
                            key={`${category}:${voice.voice_id}`}
                            className={cn(
                              "p-2 hover:bg-[#fcfaf7] dark:hover:bg-[#26211c] cursor-pointer flex items-center justify-between group",
                              value === voice.voice_id &&
                                "bg-[#fcfaf7] dark:bg-[#211c18]",
                            )}
                            onClick={() => void handleSelectVoice(voice)}
                          >
                            <div className="flex flex-col min-w-0">
                              <span
                                className={cn(
                                  "text-sm transition-colors",
                                  value === voice.voice_id
                                    ? "text-[#8b7355] dark:text-[#d4b88c] font-bold"
                                    : "text-[#21150c] dark:text-[#f5efe6]",
                                )}
                              >
                                {voice.name}
                              </span>
                              <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                {voice.labels &&
                                  Object.entries(voice.labels).map(([k, v]) => (
                                    <span
                                      key={k}
                                      className="text-[8px] px-1 bg-[#decaa9] dark:bg-[#191613] border border-[#b39770] dark:border-[#2e261f] text-gray-500 dark:text-[#a89b8b] rounded-sm font-mono whitespace-nowrap"
                                    >
                                      {v as string}
                                    </span>
                                  ))}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 ml-2 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className={cn(
                                  "w-8 h-8 sm:w-7 sm:h-7 transition-opacity",
                                  isPinned
                                    ? "text-amber-500 hover:text-amber-400 opacity-100"
                                    : "text-gray-400 hover:text-amber-600 dark:hover:text-amber-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100",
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
                                    is_added_by_user: availableIdSet.has(
                                      voice.voice_id,
                                    ),
                                  });
                                }}
                                title={
                                  isPinned
                                    ? `Unpin ${voice.name}`
                                    : `Pin ${voice.name}`
                                }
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
                                className="w-8 h-8 sm:w-7 sm:h-7 hover:bg-[#ebe5d9] dark:hover:bg-[#2a231d] hover:text-[#8b7355] dark:hover:text-[#d4b88c] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (
                                    voice.preview_url &&
                                    !availableIdSet.has(voice.voice_id)
                                  ) {
                                    const audio = new Audio(voice.preview_url);
                                    void audio.play().catch(console.warn);
                                    return;
                                  }
                                  await onPreview(voice.voice_id, voice.name);
                                }}
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </Button>
                              {isAdding ? (
                                <Loader2 className="w-4 h-4 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                              ) : (
                                value === voice.voice_id && (
                                  <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                                )
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export interface HoveredVoiceCharacterState {
  id: string;
  char: any;
  portraitUrl: string | null;
  rect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
  };
}

export interface AdminVoicesTabProps {
  novelId: string;
  novelData: Novel | null;
  assetVersion: number;
  availableVoices: any[];
  isFetchingVoices: boolean;
  voiceSearchQuery: string;
  setVoiceSearchQuery: (q: string) => void;
  voiceMappings: Record<string, string>;
  setVoiceMappings: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  voiceNameMappings: Record<string, string>;
  isTestingVoice: Record<string, boolean>;
  brokenAvatarKeys: Record<string, boolean>;
  setBrokenAvatarKeys: React.Dispatch<
    React.SetStateAction<Record<string, boolean>>
  >;
  hoveredVoiceCharacter: HoveredVoiceCharacterState | null;
  setHoveredVoiceCharacter: React.Dispatch<
    React.SetStateAction<HoveredVoiceCharacterState | null>
  >;
  voiceMessage: { type: "success" | "error"; text: string } | null;
  isSavingVoices: boolean;
  isFetchingPreview: boolean;
  onRefreshVoices?: () => Promise<void>;
  setIsPreviewAllVoicesOpen: (open: boolean) => void;
  resolveCharacterAvatarUrl: (id: string, char: any) => string | null;
  handleAutoMatchUnassignedVoices: () => void;
  handleOpenVoiceSearch: (char: any, id: string) => void;
  handleOpenVoiceDesign: (char: any) => void;
  handleTestVoice: (id: string, name: string, gender?: string) => void;
  handlePreviewVoice: (voiceId: string, voiceName: string) => Promise<void>;
  handleSaveVoices: () => void;
  handlePreviewS3Assignments: () => void;
}

export function AdminVoicesTab({
  novelId,
  novelData,
  assetVersion,
  availableVoices,
  isFetchingVoices,
  voiceSearchQuery,
  setVoiceSearchQuery,
  voiceMappings,
  setVoiceMappings,
  voiceNameMappings,
  isTestingVoice,
  brokenAvatarKeys,
  setBrokenAvatarKeys,
  hoveredVoiceCharacter,
  setHoveredVoiceCharacter,
  voiceMessage,
  isSavingVoices,
  isFetchingPreview,
  onRefreshVoices,
  setIsPreviewAllVoicesOpen,
  resolveCharacterAvatarUrl,
  handleAutoMatchUnassignedVoices,
  handleOpenVoiceSearch,
  handleOpenVoiceDesign,
  handleTestVoice,
  handlePreviewVoice,
  handleSaveVoices,
  handlePreviewS3Assignments,
}: AdminVoicesTabProps) {
  return (
    <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
      <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex-1 flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
          <h3 className="text-lg font-serif font-bold">
            Character Voice Assignments
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAutoMatchUnassignedVoices}
              disabled={
                !availableVoices ||
                availableVoices.length === 0 ||
                isFetchingVoices
              }
              className="h-8 px-3 border-[#96784e] dark:border-[#352c23] bg-[#decaa9] dark:bg-[#191613] hover:bg-[#e3d4bb] dark:hover:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] text-xs whitespace-nowrap gap-1.5"
              title="Assign the best-matching ElevenLabs library voice to any unassigned characters while preserving existing assignments"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#8b7355] dark:text-[#d4b88c]" />
              Auto-Match Unassigned
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsPreviewAllVoicesOpen(true)}
              className="h-8 px-3 border-[#96784e] dark:border-[#352c23] bg-[#decaa9] dark:bg-[#191613] hover:bg-[#e3d4bb] dark:hover:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] text-xs whitespace-nowrap gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#8b7355] dark:text-[#d4b88c]" />
              Preview All Voices
            </Button>
            <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase font-mono bg-[#c8af89] dark:bg-[#2a231d] px-2 py-1 rounded">
              Novel ID: {novelId}
            </p>
          </div>
        </div>

        <div className="mb-4">
          <input
            type="text"
            value={voiceSearchQuery}
            onChange={(e) => setVoiceSearchQuery(e.target.value)}
            placeholder="Search characters by name..."
            className="w-full p-2 pl-3 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] text-sm outline-none focus:ring-1 focus:ring-[#8b7355] placeholder:text-gray-400 dark:placeholder:text-[#786b59]"
          />
        </div>

        <div
          className="flex-1 overflow-y-auto pr-2 custom-scrollbar"
          onScroll={() => {
            if (hoveredVoiceCharacter) setHoveredVoiceCharacter(null);
          }}
        >
          {isFetchingVoices ? (
            <div className="flex items-center justify-center p-12">
              <Loader2 className="w-8 h-8 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {/* Narrator is special */}
              {(voiceSearchQuery.toLowerCase() === "" ||
                "narrator".includes(voiceSearchQuery.toLowerCase())) && (
                <div className="p-4 bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded flex flex-col md:flex-row md:items-center gap-4">
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-1">
                        Narrator
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 sm:h-6 px-2 text-[10px] text-[#8b7355] dark:text-[#d4b88c] hover:text-[#6d5940] dark:hover:text-[#e6cfa8]"
                          onClick={() =>
                            handleOpenVoiceSearch(
                              {
                                id: "narrator",
                                name: "Narrator",
                                description:
                                  "A clear, expressive literary narrator voice.",
                              },
                              "narrator",
                            )
                          }
                        >
                          <Search className="w-3 h-3 mr-1" />
                          Search Voice
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                          onClick={() =>
                            handleTestVoice("narrator", "the Narrator")
                          }
                          disabled={isTestingVoice["narrator"]}
                        >
                          {isTestingVoice["narrator"] ? (
                            <Loader2 className="w-3 h-3 animate-spin mr-1" />
                          ) : (
                            <Mic className="w-3 h-3 mr-1" />
                          )}
                          Test Voice
                        </Button>
                      </div>
                    </div>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] mb-2">
                      The default voice for non-dialogue text
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <VoicePicker
                        value={voiceMappings["narrator"] || ""}
                        selectedVoiceName={voiceNameMappings["narrator"]}
                        availableVoices={availableVoices}
                        onChange={(voiceId) =>
                          setVoiceMappings((prev) => ({
                            ...prev,
                            narrator: voiceId,
                          }))
                        }
                        onPreview={handlePreviewVoice}
                        onRefreshVoices={onRefreshVoices}
                        placeholder="Choose narrator voice..."
                      />
                      <input
                        type="text"
                        value={voiceMappings["narrator"] || ""}
                        onChange={(e) =>
                          setVoiceMappings((prev) => ({
                            ...prev,
                            narrator: e.target.value,
                          }))
                        }
                        placeholder="ID"
                        className="w-full sm:w-24 p-2 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] font-mono text-[10px] outline-none focus:ring-1 focus:ring-[#8b7355]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Character List */}
              {novelData &&
                Object.entries(novelData.characters)
                  .filter(
                    ([id, char]: [string, any]) =>
                      char.name
                        .toLowerCase()
                        .includes(voiceSearchQuery.toLowerCase()) ||
                      id.toLowerCase().includes(voiceSearchQuery.toLowerCase()),
                  )
                  .map(([id, char]: [string, any]) => {
                    const rawPortraitUrl = resolveCharacterAvatarUrl(id, char);
                    const portraitSrc =
                      rawPortraitUrl && !brokenAvatarKeys[id]
                        ? appendCacheBuster(rawPortraitUrl, assetVersion)
                        : null;
                    const hasHoverInfo = Boolean(
                      char.description ||
                        char.visualDescription ||
                        char.personality ||
                        char.relationships ||
                        char.significance ||
                        char.tone,
                    );

                    const showCharHoverCard = (
                      targetEl: HTMLElement | null,
                    ) => {
                      if (!hasHoverInfo || !targetEl) return;
                      const rect = targetEl.getBoundingClientRect();
                      setHoveredVoiceCharacter({
                        id,
                        char,
                        portraitUrl: portraitSrc,
                        rect: {
                          top: rect.top,
                          bottom: rect.bottom,
                          left: rect.left,
                          right: rect.right,
                          width: rect.width,
                        },
                      });
                    };

                    const hideCharHoverCard = () => {
                      setHoveredVoiceCharacter((prev) =>
                        prev?.id === id ? null : prev,
                      );
                    };

                    return (
                      <div
                        key={id}
                        className="p-4 bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded flex flex-col md:flex-row md:items-center gap-4"
                      >
                        <div
                          tabIndex={hasHoverInfo ? 0 : undefined}
                          onMouseEnter={(e) =>
                            showCharHoverCard(e.currentTarget)
                          }
                          onMouseLeave={hideCharHoverCard}
                          onFocus={(e) => showCharHoverCard(e.currentTarget)}
                          onBlur={hideCharHoverCard}
                          className={cn(
                            "w-12 h-12 rounded-full overflow-hidden bg-[#c8af89] dark:bg-[#2a231d] flex-shrink-0 border border-[#96784e] dark:border-[#352c23] transition-all outline-none",
                            hasHoverInfo &&
                              "cursor-help hover:border-[#8b7355] hover:ring-2 hover:ring-[#8b7355]/25 focus-visible:ring-2 focus-visible:ring-[#8b7355]",
                          )}
                        >
                          {portraitSrc ? (
                            <CachedAsset
                              src={portraitSrc}
                              alt={char.name}
                              store="sprites"
                              refreshKey={assetVersion}
                              className="w-full h-full object-cover object-top"
                              onError={() =>
                                setBrokenAvatarKeys((prev) => ({
                                  ...prev,
                                  [id]: true,
                                }))
                              }
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs font-bold text-gray-400 dark:text-[#8c7f70] capitalize bg-[#c8af89] dark:bg-[#141210]">
                              {char.name.charAt(0)}
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                            <label
                              tabIndex={hasHoverInfo ? 0 : undefined}
                              onMouseEnter={(e) =>
                                showCharHoverCard(e.currentTarget)
                              }
                              onMouseLeave={hideCharHoverCard}
                              onFocus={(e) =>
                                showCharHoverCard(e.currentTarget)
                              }
                              onBlur={hideCharHoverCard}
                              className={cn(
                                "text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] inline-flex items-center gap-1.5 w-fit rounded outline-none",
                                hasHoverInfo &&
                                  "cursor-help underline decoration-dotted decoration-[#8b7355]/45 underline-offset-4 hover:decoration-[#8b7355]",
                              )}
                            >
                              {char.name}
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 sm:h-6 px-2 text-[10px] text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300"
                                onClick={() => handleOpenVoiceDesign(char)}
                              >
                                <Sparkles className="w-3 h-3 mr-1" />
                                Create Voice
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 sm:h-6 px-2 text-[10px] text-[#8b7355] dark:text-[#d4b88c] hover:text-[#6d5940] dark:hover:text-[#e6cfa8]"
                                onClick={() => handleOpenVoiceSearch(char, id)}
                              >
                                <Search className="w-3 h-3 mr-1" />
                                Search Voice
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 sm:h-6 px-2 text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                                onClick={() =>
                                  handleTestVoice(id, char.name, char.gender)
                                }
                                disabled={isTestingVoice[id]}
                              >
                                {isTestingVoice[id] ? (
                                  <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                ) : (
                                  <Mic className="w-3 h-3 mr-1" />
                                )}
                                Test Voice
                              </Button>
                              <span className="text-[9px] font-mono text-gray-400 dark:text-[#8c7f70] uppercase">
                                {id}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <VoicePicker
                              value={voiceMappings[id] || ""}
                              selectedVoiceName={
                                voiceNameMappings[id] || char.voiceName
                              }
                              availableVoices={availableVoices}
                              onChange={(voiceId) =>
                                setVoiceMappings((prev) => ({
                                  ...prev,
                                  [id]: voiceId,
                                }))
                              }
                              onPreview={handlePreviewVoice}
                              onRefreshVoices={onRefreshVoices}
                              placeholder={`Choose voice for ${char.name}...`}
                            />
                            <input
                              type="text"
                              value={voiceMappings[id] || ""}
                              onChange={(e) =>
                                setVoiceMappings((prev) => ({
                                  ...prev,
                                  [id]: e.target.value,
                                }))
                              }
                              placeholder="ID"
                              className="w-full sm:w-24 p-2 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] font-mono text-[10px] outline-none focus:ring-1 focus:ring-[#8b7355]"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
            </div>
          )}
        </div>

        {hoveredVoiceCharacter &&
          typeof document !== "undefined" &&
          createPortal(
            (() => {
              const { char, portraitUrl, rect } = hoveredVoiceCharacter;
              const cardWidth = 320;
              const margin = 12;
              const viewportW =
                typeof window !== "undefined" ? window.innerWidth : 1024;
              const viewportH =
                typeof window !== "undefined" ? window.innerHeight : 768;
              const left = Math.min(
                Math.max(margin, rect.left),
                Math.max(margin, viewportW - cardWidth - margin),
              );
              const spaceBelow = viewportH - rect.bottom;
              const openAbove = spaceBelow < 220 && rect.top > 220;

              return (
                <div
                  role="tooltip"
                  style={{
                    position: "fixed",
                    left,
                    ...(openAbove
                      ? { bottom: Math.max(margin, viewportH - rect.top + 8) }
                      : { top: Math.min(viewportH - 120, rect.bottom + 8) }),
                    width: Math.min(cardWidth, viewportW - margin * 2),
                    zIndex: 450,
                  }}
                  className="pointer-events-none bg-[#decaa9] dark:bg-[#1b1713] text-[#21150c] dark:text-[#ece6dd] border border-[#96784e] dark:border-[#3d342b] shadow-2xl p-3.5 space-y-2.5"
                >
                  <div className="flex items-start gap-3">
                    {portraitUrl && (
                      <div className="w-12 h-14 overflow-hidden border border-[#96784e] dark:border-[#3d342b] bg-[#c8af89] dark:bg-[#141210] shrink-0">
                        <CachedAsset
                          src={portraitUrl}
                          alt={char.name}
                          store="sprites"
                          refreshKey={assetVersion}
                          className="w-full h-full object-cover object-top"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-serif font-bold text-sm truncate">
                          {char.name}
                        </h4>
                        {char.gender && (
                          <span className="text-[9px] font-sans font-bold uppercase tracking-wider px-1.5 py-0.5 border border-[#96784e] dark:border-[#3d342b] text-[#8b7355] dark:text-[#d4b88c] shrink-0">
                            {char.gender}
                          </span>
                        )}
                      </div>
                      {(char.relationships || char.relationship) && (
                        <p className="text-[11px] text-[#7a6345] dark:text-[#c4a77d] mt-0.5 line-clamp-2">
                          {char.relationships || char.relationship}
                        </p>
                      )}
                    </div>
                  </div>

                  {(char.description || char.visualDescription) && (
                    <p className="text-xs leading-relaxed text-[#3a3024] dark:text-[#d8cfc2]">
                      {char.description || char.visualDescription}
                    </p>
                  )}

                  {char.personality && (
                    <div className="pt-1.5 border-t border-[#e8dfd1] dark:border-[#2e261f] text-[11px] text-[#5c5042] dark:text-[#b5aa99]">
                      <span className="font-bold uppercase tracking-wider text-[9px] text-[#8b7355] dark:text-[#d4b88c] mr-1.5">
                        Personality:
                      </span>
                      {char.personality}
                    </div>
                  )}

                  {!char.personality && char.significance && (
                    <div className="pt-1.5 border-t border-[#e8dfd1] dark:border-[#2e261f] text-[11px] text-[#5c5042] dark:text-[#b5aa99]">
                      <span className="font-bold uppercase tracking-wider text-[9px] text-[#8b7355] dark:text-[#d4b88c] mr-1.5">
                        Role:
                      </span>
                      {char.significance}
                    </div>
                  )}
                </div>
              );
            })(),
            document.body,
          )}

        <div className="pt-6 mt-6 border-t border-[#b39770] dark:border-[#2e261f] space-y-4">
          {voiceMessage && (
            <div
              className={cn(
                "p-3 rounded text-sm text-center font-bold tracking-wider uppercase",
                voiceMessage.type === "success"
                  ? "bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300"
                  : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300",
              )}
            >
              {voiceMessage.text}
            </div>
          )}
          <Button
            onClick={handleSaveVoices}
            disabled={isSavingVoices || isFetchingVoices}
            className="w-full h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs"
          >
            {isSavingVoices ? (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            ) : (
              <Save className="w-4 h-4 mr-2" />
            )}
            Save Voice Assignments
          </Button>
          <Button
            onClick={handlePreviewS3Assignments}
            disabled={isSavingVoices || isFetchingVoices || isFetchingPreview}
            variant="outline"
            className="w-full h-12 border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#f3e8d5] dark:hover:bg-[#26211c] font-bold tracking-widest uppercase text-xs"
          >
            {isFetchingPreview ? (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            ) : (
              <Eye className="w-4 h-4 mr-2" />
            )}
            Preview S3 Assignments
          </Button>
        </div>
      </div>
    </div>
  );
}
