import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Character } from "../types";
import { CharacterMoodBadgeInfo } from "../utils/characterMood";
import { CachedAsset } from "./CachedAsset";

interface CharacterHoverCardProps {
  character: Character;
  mood?: CharacterMoodBadgeInfo | null;
  isDarkMode: boolean;
  actionHint?: string;
  className?: string;
  showFullDescription?: boolean;
  showSignificance?: boolean;
  maxHeight?: number;
  onClose?: () => void;
  alternateCharacters?: Character[];
  onSelectAlternateCharacter?: (character: Character) => void;
  portraitUrl?: string;
  portraitRefreshKey?: number;
}

function getCharacterInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

export const CharacterHoverCard: React.FC<CharacterHoverCardProps> = ({
  character,
  mood,
  isDarkMode,
  actionHint,
  className,
  showFullDescription = false,
  showSignificance = false,
  maxHeight,
  onClose,
  alternateCharacters,
  onSelectAlternateCharacter,
  portraitUrl,
  portraitRefreshKey,
}) => {
  const [portraitFailed, setPortraitFailed] = useState(false);

  useEffect(() => {
    setPortraitFailed(false);
  }, [portraitUrl, portraitRefreshKey, character.id]);

  const roleLabel =
    character.id === "narrator"
      ? "Narrator"
      : character.isMain
        ? "Main Cast"
        : "Character";

  const genderLabel =
    character.gender === "female"
      ? "Female"
      : character.gender === "male"
        ? "Male"
        : null;

  const metaParts = [roleLabel, genderLabel, mood?.label].filter(Boolean);
  const accentColor = character.color || "#8b7355";
  const temperament = character.personality || character.tone;
  const hasPortrait = Boolean(portraitUrl);

  return (
    <div
      role={onClose ? "dialog" : "tooltip"}
      aria-label={onClose ? `${character.name} description` : undefined}
      style={maxHeight ? { maxHeight: `${maxHeight}px` } : undefined}
      className={cn(
        "relative border shadow-[0_18px_42px_rgba(0,0,0,0.34)] backdrop-blur-md overflow-hidden rounded-none flex flex-col",
        isDarkMode
          ? "bg-[#1a1714]/96 border-[#3d342b] text-[#ece6dd]"
          : "bg-[#dcc7a5]/96 border-[#96784e] text-[#21150c]",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="absolute left-0 top-0 bottom-0 w-1"
        style={{ backgroundColor: accentColor }}
      />

      <div
        className={cn(
          "pl-4 pr-3.5 py-3 min-h-0",
          hasPortrait ? "flex items-start gap-3.5" : "flex flex-col",
        )}
      >
        {hasPortrait && (
          <div
            className={cn(
              "relative w-[104px] sm:w-[132px] aspect-[3/4] shrink-0 overflow-hidden border flex items-center justify-center self-start",
              isDarkMode
                ? "bg-[#1d1915] border-[#3d342b]"
                : "bg-[#efeae0] border-[#96784e]",
            )}
          >
            <div
              aria-hidden={!portraitFailed}
              className="flex flex-col items-center justify-center p-2 text-center select-none"
            >
              <span
                className="text-2xl font-serif font-bold tracking-wider"
                style={{ color: accentColor }}
              >
                {getCharacterInitials(character.name)}
              </span>
            </div>
            {!portraitFailed && portraitUrl && (
              <CachedAsset
                src={portraitUrl}
                alt={character.name}
                store="sprites"
                refreshKey={portraitRefreshKey}
                hideSpinner
                smoothFade
                className="absolute inset-0 w-full h-full object-cover object-top grayscale-[0.06] sepia-[0.1]"
                onError={() => setPortraitFailed(true)}
              />
            )}
            <div
              aria-hidden="true"
              className={cn(
                "absolute inset-0 pointer-events-none border",
                isDarkMode ? "border-white/5" : "border-black/5",
              )}
            />
          </div>
        )}

        <div className="flex flex-col min-w-0 flex-1 min-h-0">
          <div
            className={cn(
              "pb-2 border-b shrink-0 flex items-start justify-between gap-2",
              isDarkMode ? "border-[#3d342b]/80" : "border-[#96784e]/60",
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 shrink-0"
                  style={{ backgroundColor: accentColor }}
                />
                <h4 className="font-serif font-bold text-sm sm:text-base leading-snug truncate">
                {character.name}
              </h4>
            </div>
            {metaParts.length > 0 && (
              <p
                className={cn(
                  "mt-0.5 text-[10px] uppercase tracking-[0.14em] font-sans font-semibold truncate",
                  isDarkMode ? "text-[#b6a48e]" : "text-[#7a654b]",
                )}
              >
                {metaParts.join(" · ")}
              </p>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              aria-label="Dismiss character popup"
              className={cn(
                "h-6 w-6 flex items-center justify-center shrink-0 transition-colors cursor-pointer",
                isDarkMode
                  ? "text-[#b6a48e] hover:bg-white/10 hover:text-white"
                  : "text-[#7a654b] hover:bg-black/5 hover:text-[#2d1f13]",
              )}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div
          className={cn(
            "space-y-2.5 pt-2.5 min-h-0",
            showFullDescription && "overflow-y-auto pr-1 custom-scrollbar",
          )}
        >
          {character.description ? (
            <p
              className={cn(
                "text-xs leading-relaxed font-serif italic",
                !showFullDescription && "line-clamp-3",
                isDarkMode ? "text-[#e5ddd1]" : "text-[#21150c]/90",
              )}
            >
              “{character.description}”
            </p>
          ) : (
            <p
              className={cn(
                "text-xs leading-relaxed font-serif italic",
                isDarkMode ? "text-[#a99b88]" : "text-[#6e5f4d]",
              )}
            >
              Appearing in the current passage.
            </p>
          )}

          {temperament && (
            <div className="space-y-0.5">
              <span
                className={cn(
                  "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                  isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                )}
              >
                Temperament
              </span>
              <p
                className={cn(
                  "text-[11px] leading-snug font-serif",
                  !showFullDescription && "line-clamp-2",
                  isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                )}
              >
                {temperament}
              </p>
            </div>
          )}

          {character.relationships && (
            <div className="space-y-0.5">
              <span
                className={cn(
                  "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                  isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                )}
              >
                Connections
              </span>
              <p
                className={cn(
                  "text-[11px] leading-snug font-serif",
                  !showFullDescription && "line-clamp-2",
                  isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                )}
              >
                {character.relationships}
              </p>
            </div>
          )}

          {showSignificance && character.significance && (
            <div className="space-y-0.5">
              <span
                className={cn(
                  "block text-[9px] uppercase tracking-[0.16em] font-sans font-semibold",
                  isDarkMode ? "text-[#9f8d77]" : "text-[#8b7355]",
                )}
              >
                Significance
              </span>
              <p
                className={cn(
                  "text-[11px] leading-snug font-serif",
                  isDarkMode ? "text-[#cfc5b7]" : "text-[#3f3529]",
                )}
              >
                {character.significance}
              </p>
            </div>
          )}
        </div>

        {(alternateCharacters && alternateCharacters.length > 0 && onSelectAlternateCharacter) && (
          <div
            className={cn(
              "mt-2.5 pt-2 border-t flex flex-wrap items-center gap-1 shrink-0",
              isDarkMode ? "border-[#3d342b]/70" : "border-[#96784e]/55",
            )}
          >
            <span
              className={cn(
                "text-[9px] uppercase tracking-[0.12em] font-sans font-semibold mr-0.5",
                isDarkMode ? "text-[#9c8c79]" : "text-[#7a654b]",
              )}
            >
              Also:
            </span>
            {alternateCharacters.map((alt) => (
              <button
                key={alt.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectAlternateCharacter(alt);
                }}
                className={cn(
                  "text-[10px] font-sans px-1.5 py-0.5 border transition-colors cursor-pointer",
                  isDarkMode
                    ? "border-[#3d342b] text-[#d9cebf] hover:bg-white/10"
                    : "border-[#96784e] text-[#4a3e30] hover:bg-black/5",
                )}
              >
                {alt.name}
              </button>
            ))}
          </div>
        )}

        {(character.voiceName || actionHint) && (
          <div
            className={cn(
              "mt-2.5 pt-2 border-t flex items-center justify-between gap-2 text-[10px] font-sans shrink-0",
              isDarkMode
                ? "border-[#3d342b]/70 text-[#9c8c79]"
                : "border-[#96784e]/55 text-[#7a654b]",
            )}
          >
            {character.voiceName ? (
              <span className="truncate">Voice: {character.voiceName}</span>
            ) : (
              <span />
            )}
            {actionHint && (
              <span className="uppercase tracking-[0.1em] font-semibold shrink-0">
                {actionHint}
              </span>
            )}
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
