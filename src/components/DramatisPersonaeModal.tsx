import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Network,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Character } from '../types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CachedAsset } from './CachedAsset';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

interface DramatisPersonaeModalProps {
  isOpen: boolean;
  onClose: () => void;
  novelTitle: string;
  novelAuthor?: string;
  novelYear?: string;
  characters: Record<string, Character>;
  isDarkMode?: boolean;
  initialCharacterId?: string | null;
  resolveCharacterSprite?: (charId: string) => string;
  assetVersion?: number;
  onOpenRelationshipMap?: (characterId?: string) => void;
}

type GenderFilter = 'all' | 'female' | 'male';

function getInitials(name: string): string {
  const words = name
    .replace(/[()“”"']/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'DP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

function normalizeCharacterLookupKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function stripCharacterHonorific(normalized: string): string {
  return normalized.replace(
    /^(captain|capt|mr|mrs|ms|miss|dr|doctor|prof|professor|sir|lady|lord|king|queen|prince|princess|count|countess|duke|duchess|general|colonel|major|lieutenant|father|mother|brother|sister|reverend|rev|saint|st)\s+/,
    '',
  );
}

function resolveTargetCharacter(
  targetId: string | null | undefined,
  characters: Record<string, Character>,
  characterList: Character[],
): Character | null {
  const raw = (targetId || '').trim();
  if (!raw || raw.toLowerCase() === 'narrator') return null;

  const byKey = characters[raw];
  if (byKey && byKey.id !== 'narrator') {
    return byKey;
  }

  const byExactId = characterList.find((c) => c.id === raw);
  if (byExactId) return byExactId;

  const normalizedTarget = normalizeCharacterLookupKey(raw);
  if (!normalizedTarget) return null;

  for (const [key, char] of Object.entries(characters)) {
    if (!char || char.id === 'narrator') continue;
    if (
      normalizeCharacterLookupKey(key) === normalizedTarget ||
      normalizeCharacterLookupKey(char.id) === normalizedTarget ||
      normalizeCharacterLookupKey(char.name) === normalizedTarget
    ) {
      return char;
    }
  }

  const strippedTarget = stripCharacterHonorific(normalizedTarget);
  if (strippedTarget && strippedTarget !== normalizedTarget) {
    for (const [key, char] of Object.entries(characters)) {
      if (!char || char.id === 'narrator') continue;
      if (
        stripCharacterHonorific(normalizeCharacterLookupKey(key)) === strippedTarget ||
        stripCharacterHonorific(normalizeCharacterLookupKey(char.id)) === strippedTarget ||
        stripCharacterHonorific(normalizeCharacterLookupKey(char.name)) === strippedTarget
      ) {
        return char;
      }
    }
  }

  return null;
}

export function DramatisPersonaeModal({
  isOpen,
  onClose,
  novelTitle,
  novelAuthor,
  novelYear,
  characters,
  isDarkMode = true,
  initialCharacterId = null,
  resolveCharacterSprite,
  assetVersion,
  onOpenRelationshipMap,
}: DramatisPersonaeModalProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [searchQuery, setSearchQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [failedPortraits, setFailedPortraits] = useState<Record<string, boolean>>({});
  const castListRef = useRef<HTMLDivElement | null>(null);

  // Order Principal Figures (isMain) ahead of Supporting Figures while preserving curated relative order
  const characterList = useMemo(() => {
    const raw = Object.values(characters).filter((c) => c.id !== 'narrator');
    const principals = raw.filter((c) => c.isMain);
    const supporting = raw.filter((c) => !c.isMain);
    return [...principals, ...supporting];
  }, [characters]);

  const [selectedCharId, setSelectedCharId] = useState<string | null>(() => {
    const matched = resolveTargetCharacter(initialCharacterId, characters, characterList);
    return matched?.id ?? characterList[0]?.id ?? null;
  });
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(() =>
    Boolean(resolveTargetCharacter(initialCharacterId, characters, characterList)),
  );

  const filteredCharacters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return characterList.filter((char) => {
      if (genderFilter !== 'all' && char.gender !== genderFilter) {
        return false;
      }
      if (!q) return true;
      return (
        char.name.toLowerCase().includes(q) ||
        (char.description || '').toLowerCase().includes(q) ||
        (char.personality || '').toLowerCase().includes(q) ||
        (char.relationships || '').toLowerCase().includes(q) ||
        (char.significance || '').toLowerCase().includes(q)
      );
    });
  }, [characterList, genderFilter, searchQuery]);

  const hasBothTiers = useMemo(() => {
    let hasMain = false;
    let hasSupporting = false;
    for (const c of filteredCharacters) {
      if (c.isMain) hasMain = true;
      else hasSupporting = true;
      if (hasMain && hasSupporting) return true;
    }
    return false;
  }, [filteredCharacters]);

  const principalCount = useMemo(
    () => filteredCharacters.filter((c) => c.isMain).length,
    [filteredCharacters],
  );
  const supportingCount = filteredCharacters.length - principalCount;

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setGenderFilter('all');
    setFailedPortraits({});
    const matched = resolveTargetCharacter(initialCharacterId, characters, characterList);
    if (matched) {
      setSelectedCharId(matched.id);
      setMobileShowDetail(true);
    } else if (characterList.length > 0) {
      setSelectedCharId(characterList[0].id);
      setMobileShowDetail(false);
    } else {
      setSelectedCharId(null);
      setMobileShowDetail(false);
    }
  }, [isOpen, initialCharacterId, characters, characterList]);

  useEffect(() => {
    if (!isOpen) return;
    if (filteredCharacters.length === 0) return;
    setSelectedCharId((current) => {
      if (current && filteredCharacters.some((c) => c.id === current)) {
        return current;
      }
      return filteredCharacters[0].id;
    });
  }, [filteredCharacters, isOpen]);

  useEffect(() => {
    if (!isOpen || !initialCharacterId) return;
    const matched = resolveTargetCharacter(initialCharacterId, characters, characterList);
    if (!matched) return;
    const listEl = castListRef.current;
    if (!listEl) return;
    const rowEl = listEl.querySelector<HTMLElement>(
      `[data-char-id="${CSS.escape(matched.id)}"]`,
    );
    if (rowEl) {
      rowEl.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, initialCharacterId, characters, characterList]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const selectedIndex = useMemo(() => {
    if (!selectedCharId) return -1;
    return filteredCharacters.findIndex((c) => c.id === selectedCharId);
  }, [filteredCharacters, selectedCharId]);

  const activeCharacter = useMemo(() => {
    if (selectedIndex >= 0) return filteredCharacters[selectedIndex];
    if (selectedCharId && characters[selectedCharId]) return characters[selectedCharId];
    return filteredCharacters[0] || null;
  }, [selectedIndex, filteredCharacters, selectedCharId, characters]);

  const handleStepCharacter = (delta: number) => {
    if (filteredCharacters.length === 0) return;
    const baseIndex = selectedIndex >= 0 ? selectedIndex : 0;
    const nextIndex =
      (baseIndex + delta + filteredCharacters.length) % filteredCharacters.length;
    setSelectedCharId(filteredCharacters[nextIndex].id);
  };

  if (!isOpen) return null;

  const activePortraitSrc =
    activeCharacter && resolveCharacterSprite
      ? resolveCharacterSprite(activeCharacter.id)
      : activeCharacter?.image || activeCharacter?.avatarUrl || '';

  const portraitFailureKey = activeCharacter
    ? `${novelTitle}::${activeCharacter.id}::${activePortraitSrc}`
    : '';

  const showActivePortrait =
    Boolean(activePortraitSrc) &&
    Boolean(activeCharacter) &&
    !failedPortraits[portraitFailureKey];

  return (
    <AnimatePresence>
      <div
        className={cn(
          'fixed inset-0 z-[250] flex items-center justify-center modal-safe-backdrop overflow-hidden',
          isMaximized && 'modal-maximized-backdrop',
        )}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 bg-black/75 backdrop-blur-md"
          onClick={onClose}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.98, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={{ duration: 0.2 }}
          className={cn(
            'relative w-full max-w-6xl h-[92vh] max-h-[min(880px,var(--modal-safe-max-h))] flex flex-col overflow-hidden border shadow-2xl',
            isDarkMode
              ? 'bg-[#141210] border-[#2c241c] text-[#ece6dd]'
              : 'bg-[#dcc7a5] border-[#dcd3c4] text-[#1b1109]',
            isMaximized && 'modal-maximized-panel',
          )}
        >
          {/* Editorial Archive Header */}
          <header
            className={cn(
              'px-5 sm:px-7 py-4 border-b flex items-center justify-between gap-4 shrink-0',
              isDarkMode
                ? 'border-[#2c241c] bg-[#191613]'
                : 'border-[#ae926a] bg-[#d0ba97]'
            )}
          >
            <div className="min-w-0">
              <div
                className={cn(
                  'flex flex-wrap items-center gap-x-2 gap-y-1 text-xs uppercase tracking-widest font-sans',
                  isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]'
                )}
              >
                <span>Dramatis Personae</span>
                {novelAuthor && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{novelAuthor}</span>
                  </>
                )}
                {novelYear && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{novelYear}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {characterList.length}{' '}
                  {characterList.length === 1 ? 'Figure' : 'Figures'}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-serif font-bold tracking-tight truncate mt-0.5">
                {novelTitle || 'Literary Archive'}
              </h2>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {onOpenRelationshipMap && characterList.length > 1 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    const targetId = activeCharacter?.id;
                    onOpenRelationshipMap(targetId);
                  }}
                  className={cn(
                    'hidden sm:inline-flex h-9 px-3.5 text-xs font-sans font-medium rounded-none whitespace-nowrap shrink-0 items-center gap-2 transition-colors',
                    isDarkMode
                      ? 'border-[#3d3329] bg-transparent text-[#ece6dd] hover:bg-[#26201b] hover:text-[#ece6dd]'
                      : 'border-[#c9beae] bg-[#decaa9] text-[#1b1109] hover:bg-[#b99d73] hover:text-[#241910]'
                  )}
                >
                  <Network className="w-3.5 h-3.5 shrink-0" />
                  <span>Relationship Map</span>
                </Button>
              )}
              <ModalMaximizeButton
                isMaximized={isMaximized}
                onToggle={toggleMaximize}
                className={cn(
                  'h-10 w-10 rounded-none transition-colors',
                  isDarkMode
                    ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]'
                    : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]',
                )}
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close Dramatis Personae"
                className={cn(
                  'h-10 w-10 rounded-none transition-colors',
                  isDarkMode
                    ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]'
                    : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]'
                )}
              >
                <X className="w-5 h-5" />
              </Button>
            </div>
          </header>

          {/* Two-Column Curatorial Body */}
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[300px_1fr] lg:grid-cols-[330px_1fr]">
            {/* Left Column: Cast Directory */}
            <aside
              className={cn(
                'flex flex-col min-h-0 border-b md:border-b-0 md:border-r',
                isDarkMode
                  ? 'border-[#2c241c] bg-[#171411]'
                  : 'border-[#ae926a] bg-[#cbb38e]',
                mobileShowDetail ? 'hidden md:flex' : 'flex'
              )}
            >
              {/* Search & Segmented Gender Filter */}
              <div
                className={cn(
                  'p-4 space-y-3 border-b shrink-0',
                  isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]'
                )}
              >
                <div className="relative">
                  <Search
                    className={cn(
                      'w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none',
                      isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]'
                    )}
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search cast, traits, or ties..."
                    aria-label="Search characters"
                    className={cn(
                      'w-full h-10 pl-9 pr-8 text-sm font-sans border outline-none transition-colors',
                      isDarkMode
                        ? 'bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59] focus:border-[#8b7355]'
                        : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109] placeholder:text-[#8c7d6b] focus:border-[#6e5f4d]'
                    )}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className={cn(
                        'absolute right-2.5 top-1/2 -translate-y-1/2 p-1 transition-colors',
                        isDarkMode
                          ? 'text-[#8c7d6b] hover:text-[#ece6dd]'
                          : 'text-[#786b59] hover:text-[#241910]'
                      )}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div
                  className={cn(
                    'grid grid-cols-3 gap-1 p-1 border',
                    isDarkMode
                      ? 'bg-[#120f0d] border-[#2c241c]'
                      : 'bg-[#ebe6dc] border-[#dcd3c4]'
                  )}
                >
                  {(
                    [
                      { key: 'all', label: 'All Figures' },
                      { key: 'female', label: 'Female' },
                      { key: 'male', label: 'Male' },
                    ] as const
                  ).map((tab) => {
                    const active = genderFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setGenderFilter(tab.key)}
                        className={cn(
                          'h-8 px-2 text-xs font-sans font-medium transition-colors whitespace-nowrap shrink-0 truncate',
                          active
                            ? isDarkMode
                              ? 'bg-[#2a231d] text-[#ece6dd] shadow-xs'
                              : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                            : isDarkMode
                            ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                            : 'text-[#665949] hover:text-[#241910]'
                        )}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Cast Roster List */}
              <div
                ref={castListRef}
                className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#e6dfd3] dark:divide-[#26201b]"
              >
                {filteredCharacters.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <Users
                      className={cn(
                        'w-7 h-7 mx-auto opacity-40',
                        isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]'
                      )}
                    />
                    <p
                      className={cn(
                        'text-sm font-serif',
                        isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]'
                      )}
                    >
                      No figures match your current filter.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setGenderFilter('all');
                      }}
                      className={cn(
                        'text-xs font-sans underline underline-offset-4 transition-colors',
                        isDarkMode
                          ? 'text-[#d4c5b0] hover:text-white'
                          : 'text-[#5c4d3c] hover:text-black'
                      )}
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  filteredCharacters.map((char, idx) => {
                    const isSelected = activeCharacter?.id === char.id;
                    const indexLabel = String(idx + 1).padStart(2, '0');
                    const prevChar = idx > 0 ? filteredCharacters[idx - 1] : null;
                    const showPrincipalHeader =
                      hasBothTiers && idx === 0 && Boolean(char.isMain);
                    const showSupportingHeader =
                      hasBothTiers && !char.isMain && Boolean(prevChar?.isMain);

                    return (
                      <React.Fragment key={char.id}>
                        {(showPrincipalHeader || showSupportingHeader) && (
                          <div
                            className={cn(
                              'px-4 py-2 text-[10px] uppercase tracking-widest font-sans font-semibold flex items-center justify-between',
                              isDarkMode
                                ? 'bg-[#120f0d] text-[#9e8f7c]'
                                : 'bg-[#ebe5da] text-[#665949]'
                            )}
                          >
                            <span>
                              {showPrincipalHeader
                                ? 'Principal Figures'
                                : 'Supporting Figures'}
                            </span>
                            <span className="tabular-nums">
                              {showPrincipalHeader ? principalCount : supportingCount}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          data-char-id={char.id}
                          onClick={() => {
                            setSelectedCharId(char.id);
                            setMobileShowDetail(true);
                          }}
                          className={cn(
                            'w-full text-left px-4 py-3.5 transition-colors flex items-start gap-3 focus-visible:outline-none',
                            isSelected
                              ? isDarkMode
                                ? 'bg-[#241e19] text-[#ece6dd]'
                                : 'bg-[#decaa9] text-[#1b1109]'
                              : isDarkMode
                              ? 'text-[#cfc5b7] hover:bg-[#1e1915] hover:text-[#ece6dd]'
                              : 'text-[#2e2720] hover:bg-[#b99d73] hover:text-[#241910]'
                          )}
                        >
                          <span
                            className={cn(
                              'text-xs font-mono tabular-nums mt-0.5 shrink-0',
                              isSelected
                                ? isDarkMode
                                  ? 'text-[#d4c5b0] font-semibold'
                                  : 'text-[#78350f] font-semibold'
                                : isDarkMode
                                ? 'text-[#786b59]'
                                : 'text-[#8c7d6b]'
                            )}
                          >
                            {indexLabel}.
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-serif font-semibold text-sm sm:text-base leading-snug truncate">
                                {char.name}
                              </span>
                              <ChevronRight
                                className={cn(
                                  'w-4 h-4 shrink-0 md:hidden',
                                  isDarkMode ? 'text-[#786b59]' : 'text-[#8c7d6b]'
                                )}
                              />
                            </div>
                            {char.description && (
                              <p
                                className={cn(
                                  'text-xs line-clamp-1 mt-0.5 font-sans',
                                  isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]'
                                )}
                              >
                                {char.description}
                              </p>
                            )}
                          </div>
                        </button>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Right Column: Archival Character Dossier */}
            <section
              className={cn(
                'flex-1 min-h-0 flex flex-col overflow-hidden',
                mobileShowDetail ? 'flex' : 'hidden md:flex'
              )}
            >
              {activeCharacter ? (
                <>
                  {/* Mobile Back & Step Strip */}
                  <div
                    className={cn(
                      'px-5 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 md:hidden',
                      isDarkMode
                        ? 'border-[#2c241c] bg-[#191613]'
                        : 'border-[#ae926a] bg-[#d0ba97]'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setMobileShowDetail(false)}
                      className={cn(
                        'inline-flex items-center gap-1.5 text-xs font-sans font-medium py-1.5 px-2 transition-colors whitespace-nowrap shrink-0',
                        isDarkMode
                          ? 'text-[#d4c5b0] hover:text-white'
                          : 'text-[#4a3f35] hover:text-black'
                      )}
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>All Figures ({filteredCharacters.length})</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleStepCharacter(-1)}
                        disabled={filteredCharacters.length <= 1}
                        aria-label="Previous character"
                        className={cn(
                          'h-8 w-8 rounded-none',
                          isDarkMode
                            ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-white'
                            : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-black'
                        )}
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleStepCharacter(1)}
                        disabled={filteredCharacters.length <= 1}
                        aria-label="Next character"
                        className={cn(
                          'h-8 w-8 rounded-none',
                          isDarkMode
                            ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-white'
                            : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-black'
                        )}
                      >
                        <ChevronRight className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Scrollable Dossier Content */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6 sm:px-10 sm:py-8">
                    <div className="max-w-3xl mx-auto space-y-8">
                      {/* Dossier Hero Block */}
                      <div
                        className={cn(
                          'flex flex-col sm:flex-row items-start gap-6 pb-7 border-b',
                          isDarkMode ? 'border-[#2c241c]' : 'border-[#e2dacb]'
                        )}
                      >
                        {/* Archival Portrait / Monogram Plate */}
                        <div
                          className={cn(
                            'w-28 sm:w-36 aspect-[3/4] shrink-0 border overflow-hidden relative flex items-center justify-center',
                            isDarkMode
                              ? 'bg-[#1d1915] border-[#332a22]'
                              : 'bg-[#efeae0] border-[#9b7d53]'
                          )}
                        >
                          {showActivePortrait ? (
                            <CachedAsset
                              src={activePortraitSrc}
                              alt={activeCharacter.name}
                              refreshKey={assetVersion}
                              store="sprites"
                              className="w-full h-full object-cover grayscale-[0.08] sepia-[0.12]"
                              onError={() =>
                                setFailedPortraits((prev) => ({
                                  ...prev,
                                  [portraitFailureKey]: true,
                                }))
                              }
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center p-3 text-center select-none">
                              <span
                                className="text-3xl font-serif font-bold tracking-wider"
                                style={{
                                  color: activeCharacter.color || '#8b7355',
                                }}
                              >
                                {getInitials(activeCharacter.name)}
                              </span>
                              <span
                                className={cn(
                                  'mt-2 text-[10px] uppercase tracking-widest font-sans',
                                  isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]'
                                )}
                              >
                                Archive Plate
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Primary Heading & Unboxed Metadata */}
                        <div className="min-w-0 flex-1 space-y-3">
                          <div
                            className={cn(
                              'flex flex-wrap items-center gap-x-2 gap-y-1 text-xs uppercase tracking-widest font-sans',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]'
                            )}
                          >
                            <span>
                              {activeCharacter.isMain
                                ? 'Principal Figure'
                                : 'Supporting Figure'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {activeCharacter.gender === 'female'
                                ? 'Female'
                                : 'Male'}
                            </span>
                            {selectedIndex >= 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  No. {String(selectedIndex + 1).padStart(2, '0')} of{' '}
                                  {String(filteredCharacters.length).padStart(2, '0')}
                                </span>
                              </>
                            )}
                          </div>

                          <h3
                            className="text-2xl sm:text-4xl font-serif font-bold tracking-tight leading-tight"
                            style={{ textWrap: 'balance' } as React.CSSProperties}
                          >
                            {activeCharacter.name}
                          </h3>

                          {activeCharacter.description && (
                            <p
                              className={cn(
                                'text-base sm:text-lg font-serif italic leading-relaxed max-w-prose',
                                isDarkMode ? 'text-[#dfd7ca]' : 'text-[#2d261e]'
                              )}
                            >
                              “{activeCharacter.description}”
                            </p>
                          )}
                        </div>
                      </div>

                      {/* 01-03 Structured Editorial Sections */}
                      <div className="space-y-7 max-w-prose">
                        {activeCharacter.personality && (
                          <div className="space-y-2">
                            <h4
                              className={cn(
                                'text-xs uppercase tracking-widest font-sans font-semibold',
                                isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]'
                              )}
                            >
                              01. Personality & Temperament
                            </h4>
                            <p
                              className={cn(
                                'text-[15px] sm:text-base font-serif leading-relaxed',
                                isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'
                              )}
                            >
                              {activeCharacter.personality}
                            </p>
                          </div>
                        )}

                        {activeCharacter.relationships && (
                          <div
                            className={cn(
                              'pt-6 border-t space-y-2',
                              isDarkMode ? 'border-[#26201b]' : 'border-[#ae926a]'
                            )}
                          >
                            <h4
                              className={cn(
                                'text-xs uppercase tracking-widest font-sans font-semibold',
                                isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]'
                              )}
                            >
                              02. Social Context & Connections
                            </h4>
                            <p
                              className={cn(
                                'text-[15px] sm:text-base font-serif leading-relaxed',
                                isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'
                              )}
                            >
                              {activeCharacter.relationships}
                            </p>
                          </div>
                        )}

                        {activeCharacter.significance && (
                          <div
                            className={cn(
                              'pt-6 border-t space-y-2',
                              isDarkMode ? 'border-[#26201b]' : 'border-[#ae926a]'
                            )}
                          >
                            <h4
                              className={cn(
                                'text-xs uppercase tracking-widest font-sans font-semibold',
                                isDarkMode ? 'text-[#b5a48e]' : 'text-[#6e5f4d]'
                              )}
                            >
                              03. Literary Significance
                            </h4>
                            <p
                              className={cn(
                                'text-[15px] sm:text-base font-serif leading-relaxed',
                                isDarkMode ? 'text-[#ece6dd]' : 'text-[#1b1109]'
                              )}
                            >
                              {activeCharacter.significance}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Quiet Archival Colophon & Previous/Next Controls */}
                      <footer
                        className={cn(
                          'pt-6 border-t flex flex-wrap items-center justify-between gap-4 text-xs font-sans',
                          isDarkMode
                            ? 'border-[#2c241c] text-[#8c7d6b]'
                            : 'border-[#e2dacb] text-[#786b59]'
                        )}
                      >
                        <div className="flex items-center gap-2">
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {novelAuthor
                              ? `${novelAuthor} Archives`
                              : 'Literary Archives'}
                          </span>
                          {novelYear && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {novelYear} Edition
                              </span>
                            </>
                          )}
                        </div>

                        {filteredCharacters.length > 1 && (
                          <div className="hidden md:flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleStepCharacter(-1)}
                              className={cn(
                                'h-8 px-3 text-xs rounded-none whitespace-nowrap shrink-0',
                                isDarkMode
                                  ? 'border-[#332a22] bg-transparent text-[#d4c5b0] hover:bg-[#241e19] hover:text-white'
                                  : 'border-[#9b7d53] bg-[#decaa9] text-[#2e2720] hover:bg-[#b99d73] hover:text-black'
                              )}
                            >
                              <ChevronLeft className="w-3.5 h-3.5 mr-1" />
                              Previous
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleStepCharacter(1)}
                              className={cn(
                                'h-8 px-3 text-xs rounded-none whitespace-nowrap shrink-0',
                                isDarkMode
                                  ? 'border-[#332a22] bg-transparent text-[#d4c5b0] hover:bg-[#241e19] hover:text-white'
                                  : 'border-[#9b7d53] bg-[#decaa9] text-[#2e2720] hover:bg-[#b99d73] hover:text-black'
                              )}
                            >
                              Next
                              <ChevronRight className="w-3.5 h-3.5 ml-1" />
                            </Button>
                          </div>
                        )}
                      </footer>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center p-8 text-center">
                  <p
                    className={cn(
                      'text-base font-serif',
                      isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]'
                    )}
                  >
                    Select a figure to view their Dramatis Personae dossier.
                  </p>
                </div>
              )}
            </section>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
