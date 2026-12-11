import React, { useMemo, useRef, useState } from "react";
import { Plus, Tag, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SUGGESTED_VOICE_TAGS } from "../services/voiceTagsService";

interface VoiceTagsControlProps {
  voiceId: string;
  voiceName: string;
  tags: string[];
  allAssignedTags: string[];
  onAddTag: (voiceId: string, tag: string) => void;
  onRemoveTag: (voiceId: string, tag: string) => void;
  isDarkMode?: boolean;
  compact?: boolean;
  useTailwindDark?: boolean;
}

export const VoiceTagsControl: React.FC<VoiceTagsControlProps> = ({
  voiceId,
  voiceName,
  tags,
  allAssignedTags,
  onAddTag,
  onRemoveTag,
  isDarkMode = true,
  compact = false,
  useTailwindDark = false,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [draftTag, setDraftTag] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const existingLower = useMemo(
    () => new Set(tags.map((t) => t.toLowerCase())),
    [tags],
  );

  const quickSuggestions = useMemo(() => {
    const query = draftTag.trim().toLowerCase();
    const combined: string[] = [];
    const seen = new Set<string>();

    for (const candidate of [...allAssignedTags, ...SUGGESTED_VOICE_TAGS]) {
      const lower = candidate.toLowerCase();
      if (existingLower.has(lower) || seen.has(lower)) continue;
      if (query && !lower.includes(query)) continue;
      seen.add(lower);
      combined.push(candidate);
      if (combined.length >= 6) break;
    }
    return combined;
  }, [allAssignedTags, existingLower, draftTag]);

  const handleSubmit = (value?: string) => {
    const candidate = (value ?? draftTag).trim();
    if (!candidate) return;
    // Support comma-separated quick entry if user types multiple tags
    const parts = candidate
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    parts.forEach((part) => onAddTag(voiceId, part));
    setDraftTag("");
    if (value) {
      inputRef.current?.focus();
    }
  };

  const pillClass = useTailwindDark
    ? "border-[#8b7355]/40 bg-[#f6efe2] text-[#6d5638] dark:border-[#6e5a40] dark:bg-[#2a2219] dark:text-[#e2c69c]"
    : isDarkMode
      ? "border-[#5d4b34] bg-[#261f17] text-[#e5c99f]"
      : "border-[#d8c4a6] bg-[#f8f1e5] text-[#6e5434]";

  const addButtonClass = useTailwindDark
    ? "border-dashed border-[#96784e] text-[#7a6852] hover:border-[#8b7355] hover:text-[#2d1f13] dark:border-[#3d342b] dark:text-[#a89b8b] dark:hover:border-[#8b7355] dark:hover:text-[#f5efe6]"
    : isDarkMode
      ? "border-dashed border-[#3d342b] text-[#a89f91] hover:border-[#8b7355] hover:text-[#ece6dd]"
      : "border-dashed border-[#96784e] text-[#6e6457] hover:border-[#8b7355] hover:text-[#2d1f13]";

  const editorPanelClass = useTailwindDark
    ? "border-[#96784e] bg-[#fbf8f2] dark:border-[#352c23] dark:bg-[#191613]"
    : isDarkMode
      ? "border-[#352c23] bg-[#191613]"
      : "border-[#ded3c1] bg-[#fbf8f2]";

  const inputClass = useTailwindDark
    ? "border-[#96784e] bg-white text-[#21150c] placeholder:text-gray-400 dark:border-[#3d342b] dark:bg-[#211c18] dark:text-[#ece6dd] dark:placeholder:text-[#786c5e]"
    : isDarkMode
      ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] placeholder:text-[#786c5e]"
      : "border-[#96784e] bg-[#decaa9] text-[#21150c] placeholder:text-gray-400";

  return (
    <div
      className={cn("space-y-1.5", compact ? "pt-1" : "pt-1.5")}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((tag) => (
          <span
            key={tag}
            className={cn(
              "inline-flex items-center gap-1 border font-sans font-medium leading-none transition-colors",
              compact
                ? "text-[9px] px-1.5 py-0.5 rounded-sm"
                : "text-[10px] px-1.5 py-0.5",
              pillClass,
            )}
          >
            <Tag className={cn(compact ? "w-2 h-2" : "w-2.5 h-2.5", "opacity-75 shrink-0")} />
            <span className="truncate max-w-[140px]">{tag}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveTag(voiceId, tag);
              }}
              aria-label={`Remove tag ${tag} from ${voiceName}`}
              title={`Remove "${tag}"`}
              className="opacity-70 hover:opacity-100 cursor-pointer ml-0.5 leading-none"
            >
              <X className={cn(compact ? "w-2.5 h-2.5" : "w-2.5 h-2.5")} />
            </button>
          </span>
        ))}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsAdding((prev) => {
              const next = !prev;
              if (next) {
                setTimeout(() => inputRef.current?.focus(), 0);
              }
              return next;
            });
          }}
          aria-expanded={isAdding}
          aria-label={`Assign new tag to ${voiceName}`}
          className={cn(
            "inline-flex items-center gap-1 border font-sans font-medium transition-colors cursor-pointer",
            compact
              ? "text-[9px] px-1.5 py-0.5 rounded-sm"
              : "text-[10px] px-1.5 py-0.5",
            addButtonClass,
          )}
        >
          <Plus className="w-2.5 h-2.5 shrink-0" />
          <span>{tags.length === 0 ? "Add Tag" : "Tag"}</span>
        </button>
      </div>

      {isAdding && (
        <div
          className={cn("p-2 border space-y-2", editorPanelClass)}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            <input
              ref={inputRef}
              type="text"
              value={draftTag}
              onChange={(e) => setDraftTag(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSubmit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setIsAdding(false);
                }
              }}
              maxLength={32}
              placeholder="New tag (e.g. Villain, Warm)..."
              className={cn(
                "flex-1 min-w-0 h-7 px-2 text-xs border outline-none focus:border-[#8b7355]",
                !useTailwindDark && "rounded-none",
                inputClass,
              )}
            />
            <button
              type="button"
              onClick={() => handleSubmit()}
              disabled={!draftTag.trim()}
              className={cn(
                "h-7 px-2.5 text-[10px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0",
                "bg-[#8b7355] hover:bg-[#776145] text-white",
              )}
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              aria-label="Close tag editor"
              className={cn(
                "h-7 w-7 flex items-center justify-center cursor-pointer shrink-0 opacity-70 hover:opacity-100",
                useTailwindDark
                  ? "text-[#3d2817] dark:text-[#a89b8b]"
                  : isDarkMode
                    ? "text-[#a89f91]"
                    : "text-gray-500",
              )}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {quickSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span
                className={cn(
                  "text-[9px] uppercase tracking-wider mr-1 opacity-75",
                  useTailwindDark
                    ? "text-[#7a6852] dark:text-[#a89b8b]"
                    : isDarkMode
                      ? "text-[#a89f91]"
                      : "text-gray-500",
                )}
              >
                Quick add:
              </span>
              {quickSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => handleSubmit(suggestion)}
                  className={cn(
                    "text-[10px] px-1.5 py-0.5 border cursor-pointer transition-colors",
                    useTailwindDark
                      ? "border-[#e2d7c5] bg-white text-[#3d2817] hover:border-[#8b7355] hover:text-[#2d1f13] dark:border-[#3d342b] dark:bg-[#211c18] dark:text-[#cfc3b3] dark:hover:border-[#8b7355] dark:hover:text-white"
                      : isDarkMode
                        ? "border-[#352c23] bg-[#211c18] text-[#cfc3b3] hover:border-[#8b7355] hover:text-white"
                        : "border-[#e2d7c5] bg-[#decaa9] text-[#3d2817] hover:border-[#8b7355] hover:text-[#2d1f13]",
                  )}
                >
                  + {suggestion}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
