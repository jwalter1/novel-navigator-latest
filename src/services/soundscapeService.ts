// Ambient Atmosphere & Light Thematic Music Service using Web Audio API synthesis
// Provides smooth overlapping crossfades between procedural atmospheric soundscapes
// and adaptive resolution keyed to chapter/scene transitions + novel mood metadata.

export type EnvironmentAtmosphereId =
  | 'rainy-street'
  | 'crowded-marketplace'
  | 'distant-thunder'
  | 'hearth-study'
  | 'coastal-harbor'
  | 'night-woods'
  | 'cafe'
  | 'library';

export type MusicThemeId =
  | 'music-piano'
  | 'music-harp'
  | 'music-nocturne'
  | 'music-lute';

export type SoundscapeType =
  | 'none'
  | 'ambient-auto'
  | EnvironmentAtmosphereId
  | 'music-auto'
  | MusicThemeId;

export type ConcreteSoundscapeId = EnvironmentAtmosphereId | MusicThemeId;

export interface SoundscapeOption {
  id: SoundscapeType;
  label: string;
  shortLabel: string;
  description: string;
  iconName: string;
  category: 'none' | 'auto' | 'environment' | 'music';
}

export interface BookThemeContext {
  id?: string;
  title?: string;
  author?: string;
  genre?: string | string[];
  mood?: string | string[];
  description?: string;
  stylePrompt?: string;
}

export interface SceneAtmosphereContext {
  chapterIndex?: number;
  chapterTitle?: string;
  chapterMood?: string | string[];
  sceneIndex?: number;
  sceneTitle?: string;
  sceneBackground?: string;
  sceneBackgroundDescription?: string;
  scenePrecedence?: string;
  sceneMood?: string | string[];
  dialogueEmotion?: string;
}

export interface ResolvedBookMusicTheme {
  themeId: MusicThemeId;
  themeLabel: string;
  reason: string;
}

export interface ResolvedSceneAtmosphere {
  soundscapeId: EnvironmentAtmosphereId;
  label: string;
  shortLabel: string;
  reason: string;
  matchedMoods: string[];
  triggerSource: 'scene' | 'chapter' | 'mood-metadata';
}

export interface SoundscapeSnapshot {
  type: SoundscapeType;
  volume: number;
  activeConcreteId: ConcreteSoundscapeId | null;
  activeLabel: string;
  resolvedAtmosphere: ResolvedSceneAtmosphere | null;
  resolvedMusic: ResolvedBookMusicTheme;
  bookMoods: string[];
  isCrossfading: boolean;
  transitionLabel: string | null;
}

export const SOUNDSCAPE_OPTIONS: SoundscapeOption[] = [
  {
    id: 'none',
    label: 'Off',
    shortLabel: 'Off',
    description: 'Silent reading without ambient soundscapes or music',
    iconName: 'VolumeX',
    category: 'none',
  },
  {
    id: 'ambient-auto',
    label: 'Ambient Atmosphere (Auto)',
    shortLabel: 'Auto',
    description: 'Automatically crossfades atmospheres on chapter & scene changes matching book mood',
    iconName: 'Sparkles',
    category: 'auto',
  },
  {
    id: 'rainy-street',
    label: 'Rainy Street',
    shortLabel: 'Rainy St',
    description: 'Steady rainfall across wet cobblestones, awnings, and hushed evening streets',
    iconName: 'CloudRain',
    category: 'environment',
  },
  {
    id: 'crowded-marketplace',
    label: 'Crowded Marketplace',
    shortLabel: 'Market',
    description: 'Lively bazaar chatter, shifting crowd murmur, footsteps, and faint clinks',
    iconName: 'Store',
    category: 'environment',
  },
  {
    id: 'distant-thunder',
    label: 'Distant Thunder',
    shortLabel: 'Thunder',
    description: 'Deep rolling horizon thunder, brooding storm wind, and light mist',
    iconName: 'CloudLightning',
    category: 'environment',
  },
  {
    id: 'hearth-study',
    label: 'Warm Hearth & Study',
    shortLabel: 'Hearth',
    description: 'Gentle crackling fireplace embers and intimate timbered-study stillness',
    iconName: 'Flame',
    category: 'environment',
  },
  {
    id: 'coastal-harbor',
    label: 'Coastal Harbor',
    shortLabel: 'Harbor',
    description: 'Rhythmic ocean swells along pier pilings, salt breeze, and soft rigging creak',
    iconName: 'Anchor',
    category: 'environment',
  },
  {
    id: 'night-woods',
    label: 'Midnight Woods',
    shortLabel: 'Woods',
    description: 'Rustling pine canopy wind and tranquil twilight cricket chorus',
    iconName: 'Trees',
    category: 'environment',
  },
  {
    id: 'cafe',
    label: 'Café Murmur',
    shortLabel: 'Café',
    description: 'Warm coffeehouse chatter with soft porcelain cup clinks',
    iconName: 'Coffee',
    category: 'environment',
  },
  {
    id: 'library',
    label: 'Quiet Library',
    shortLabel: 'Library',
    description: 'Serene reading room presence with faint antique clock ticks and page turns',
    iconName: 'BookMarked',
    category: 'environment',
  },
  {
    id: 'music-auto',
    label: 'Thematic Music (Auto)',
    shortLabel: 'Thematic',
    description: 'Adapts generated chamber music to match the book’s mood & genre',
    iconName: 'Sparkles',
    category: 'music',
  },
  {
    id: 'music-piano',
    label: 'Parlor Piano',
    shortLabel: 'Piano',
    description: 'Light felt-piano arpeggios for romance, salons, and intimate drama',
    iconName: 'Music',
    category: 'music',
  },
  {
    id: 'music-harp',
    label: 'Pastoral Harp',
    shortLabel: 'Harp',
    description: 'Airy plucked harp & harmonic shimmer for epics, myths, and journeys',
    iconName: 'Music',
    category: 'music',
  },
  {
    id: 'music-nocturne',
    label: 'Moonlit Nocturne',
    shortLabel: 'Nocturne',
    description: 'Hushed minor-key chamber strings for tragedy, mystery, and gothic tales',
    iconName: 'Music',
    category: 'music',
  },
  {
    id: 'music-lute',
    label: 'Scholarly Lute',
    shortLabel: 'Lute',
    description: 'Contemplative plucked lute & soft fifths for philosophy and classics',
    iconName: 'Music',
    category: 'music',
  },
];

export const SOUNDSCAPE_ORDER: SoundscapeType[] = SOUNDSCAPE_OPTIONS.map((o) => o.id);

const VALID_SOUNDSCAPE_TYPES = new Set<SoundscapeType>(SOUNDSCAPE_ORDER);

const LEGACY_SOUNDSCAPE_ALIASES: Record<string, SoundscapeType> = {
  rain: 'rainy-street',
  storm: 'distant-thunder',
  thunder: 'distant-thunder',
  market: 'crowded-marketplace',
  marketplace: 'crowded-marketplace',
  hearth: 'hearth-study',
  fireplace: 'hearth-study',
  sea: 'coastal-harbor',
  ocean: 'coastal-harbor',
  forest: 'night-woods',
  woods: 'night-woods',
  auto: 'ambient-auto',
};

export function normalizeSoundscapeType(raw?: string | null): SoundscapeType | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (VALID_SOUNDSCAPE_TYPES.has(trimmed as SoundscapeType)) {
    return trimmed as SoundscapeType;
  }
  return LEGACY_SOUNDSCAPE_ALIASES[trimmed] ?? null;
}

export function isMusicSoundscape(type: SoundscapeType): boolean {
  return type === 'music-auto' || type.startsWith('music-');
}

export function isEnvironmentSoundscape(type: SoundscapeType): boolean {
  return (
    type === 'ambient-auto' ||
    (!isMusicSoundscape(type) && type !== 'none')
  );
}

export function getSoundscapeOption(type: SoundscapeType): SoundscapeOption {
  const normalized = normalizeSoundscapeType(type) || 'none';
  return SOUNDSCAPE_OPTIONS.find((o) => o.id === normalized) || SOUNDSCAPE_OPTIONS[0];
}

export function getSoundscapeLabel(type: SoundscapeType): string {
  return getSoundscapeOption(type).label;
}

export function getSoundscapeShortLabel(type: SoundscapeType): string {
  return getSoundscapeOption(type).shortLabel;
}

function toStringList(value?: string | string[] | null): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .flatMap((v) => String(v).split(/[,;|]+/))
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractBookMoodTags(context?: BookThemeContext | null): string[] {
  if (!context) return [];
  const explicit = toStringList(context.mood);
  if (explicit.length > 0) {
    return explicit.slice(0, 4);
  }

  const genres = toStringList(context.genre).map((g) => g.toLowerCase());
  const haystack = `${context.title || ''} ${context.description || ''} ${context.stylePrompt || ''} ${genres.join(' ')}`.toLowerCase();

  const inferred: string[] = [];
  const add = (label: string) => {
    if (!inferred.includes(label) && inferred.length < 4) {
      inferred.push(label);
    }
  };

  if (/\b(gothic|ghost|haunt|tragedy|dystopian|oppression|bleak|execution|nightmare|kafka|trial)\b/.test(haystack) || genres.some((g) => g.includes('tragedy') || g.includes('gothic') || g.includes('dystopian'))) {
    add('Brooding');
  }
  if (/\b(storm|tempest|thunder|lightning|sea|ship|ocean|whaling|sail|isle|voyage)\b/.test(haystack)) {
    add('Tempestuous');
  }
  if (/\b(psychological|guilt|confession|fever|conscience|solitude|isolation)\b/.test(haystack) || genres.some((g) => g.includes('psychological'))) {
    add('Tense');
  }
  if (/\b(philosoph|ethics|meditat|treatise|cognition|science|logic|mind|analogy|reason)\b/.test(haystack) || genres.some((g) => g.includes('philosophy') || g.includes('nonfiction'))) {
    add('Contemplative');
  }
  if (/\b(satire|salon|ball|society|comedy|wit|parlor|courtship|marriage|manners)\b/.test(haystack) || genres.some((g) => g.includes('satire') || g.includes('romance'))) {
    add('Spirited');
  }
  if (/\b(epic|myth|kingdom|war|hero|battle|odyssey|quest|folklore|legend)\b/.test(haystack) || genres.some((g) => g.includes('epic') || g.includes('adventure') || g.includes('myth'))) {
    add('Sweeping');
  }
  if (/\b(candle|hearth|autumn|rain|twilight|winter|london|petersburg|paris|dublin|rainy|mist)\b/.test(haystack)) {
    add('Atmospheric');
  }

  if (inferred.length === 0) {
    add('Reflective');
    add('Literary');
  } else if (inferred.length === 1) {
    add('Literary');
  }

  return inferred;
}

export function resolveThematicMusicForBook(
  context?: BookThemeContext | null,
): ResolvedBookMusicTheme {
  const rawGenre = context?.genre;
  const genres = (
    Array.isArray(rawGenre) ? rawGenre : rawGenre ? [rawGenre] : []
  ).map((g) => g.toLowerCase());
  const moods = extractBookMoodTags(context).map((m) => m.toLowerCase());
  const title = (context?.title || '').toLowerCase();
  const id = (context?.id || '').toLowerCase();
  const hasGenre = (needles: string[]) =>
    needles.some((needle) => genres.some((g) => g.includes(needle)) || moods.some((m) => m.includes(needle)));

  if (
    hasGenre(['tragedy', 'mystery', 'psychological', 'expressionist', 'dystopian', 'horror', 'gothic', 'science fiction', 'brooding', 'noir', 'tense']) ||
    title.includes('crime') ||
    title.includes('trial') ||
    title.includes('hamlet') ||
    title.includes('lear') ||
    title.includes('macbeth') ||
    title.includes('1984') ||
    id === '1984'
  ) {
    return {
      themeId: 'music-nocturne',
      themeLabel: 'Moonlit Nocturne',
      reason: 'Dark, contemplative, or dramatic atmosphere',
    };
  }

  if (
    hasGenre(['epic', 'mythology', 'adventure', 'fantasy', 'folklore', 'sweeping', 'mythic']) ||
    title.includes('odyssey') ||
    title.includes('gilgamesh') ||
    title.includes('moby') ||
    title.includes('wonderland')
  ) {
    return {
      themeId: 'music-harp',
      themeLabel: 'Pastoral Harp',
      reason: 'Sweeping journey, myth, or imaginative setting',
    };
  }

  if (
    hasGenre(['philosophy', 'religious', 'political science', 'nonfiction', 'historical', 'contemplative']) ||
    title.includes('republic') ||
    title.includes('ethics') ||
    title.includes('gita') ||
    title.includes('genesis') ||
    title.includes('war and peace') ||
    title.includes('two cities')
  ) {
    return {
      themeId: 'music-lute',
      themeLabel: 'Scholarly Lute',
      reason: 'Classical treatise, historical, or reflective prose',
    };
  }

  if (
    hasGenre(['romance', 'coming-of-age', 'satire', 'drama', 'modernist', 'literary', 'spirited'])
  ) {
    return {
      themeId: 'music-piano',
      themeLabel: 'Parlor Piano',
      reason: 'Intimate character drama or parlor setting',
    };
  }

  return {
    themeId: 'music-piano',
    themeLabel: 'Parlor Piano',
    reason: 'Balanced light literary accompaniment',
  };
}

const ATMOSPHERE_KEYWORDS: Record<
  EnvironmentAtmosphereId,
  { patterns: RegExp[]; shortHint: string }
> = {
  'distant-thunder': {
    patterns: [
      /\b(thunder|lightning|storm|tempest|gale|hurricane|monsoon|thunderstorm|ominous|execution|catastrophe|apocalypse|inferno|battlefield|clash|cliffs_blazing|red_cliffs|battle|siege)\b/gi,
    ],
    shortHint: 'storm & dramatic tension',
  },
  'rainy-street': {
    patterns: [
      /\b(rain|rainy|drizzle|wet|puddle|cobblestone|umbrella|mist|fog|foggy|damp|overcast|pavement|gutter|alley|street|london|dublin|petersburg|midnight_street|boulevard|slums|dusk_street|canal)\b/gi,
    ],
    shortHint: 'wet streets & mist',
  },
  'crowded-marketplace': {
    patterns: [
      /\b(market|marketplace|bazaar|crowd|crowded|plaza|square|forum|courtyard|fair|festival|street_market|tavern|inn|banquet|ballroom|train|station|carriage|courtroom|senate|gathering|throng|theater|theatre|merchants|dockside_crowd|village_square)\b/gi,
    ],
    shortHint: 'bustling crowd & gathering',
  },
  'coastal-harbor': {
    patterns: [
      /\b(sea|ocean|harbor|harbour|port|ship|vessel|deck|voyage|island|shore|coast|coastal|beach|waves|surf|tide|sail|maritime|whale|river|yangtze|ferry|boat|pier|wharf|cliff)\b/gi,
    ],
    shortHint: 'waves & open water',
  },
  'hearth-study': {
    patterns: [
      /\b(hearth|fireplace|firelight|candle|candlelight|parlor|parlour|drawing_room|cottage|hearthside|salon|dining|kitchen|winter|snow|hearth_room|study_lamp|bedroom|chamber|warmth)\b/gi,
    ],
    shortHint: 'warm hearth & candlelit room',
  },
  'night-woods': {
    patterns: [
      /\b(forest|woods|woodland|pine|oak|garden|orchard|meadow|ridge|mountain|valley|campus_quad|park|twilight|moonlight|stars|night|grove|wilderness|path|trail|countryside|glade|anthill|hillside|peach_garden)\b/gi,
    ],
    shortHint: 'open air & woodland calm',
  },
  cafe: {
    patterns: [
      /\b(cafe|café|coffee|espresso|bistro|tea|teahouse|patisserie|bakery|paris_cafe|lunch|breakfast|terrace)\b/gi,
    ],
    shortHint: 'warm café ambience',
  },
  library: {
    patterns: [
      /\b(library|archive|study|desk|observatory|laboratory|classroom|sanctuary|temple|monastery|chapel|cathedral|museum|office|cell|clinic|reading_room|atelier|workshop|seminary)\b/gi,
    ],
    shortHint: 'quiet scholarly space',
  },
};

export function resolveAtmosphereForScene(
  bookContext?: BookThemeContext | null,
  sceneContext?: SceneAtmosphereContext | null,
): ResolvedSceneAtmosphere {
  const bookMoods = extractBookMoodTags(bookContext);
  const moodHaystack = `${bookMoods.join(' ')} ${toStringList(bookContext?.genre).join(' ')} ${bookContext?.stylePrompt || ''} ${bookContext?.description || ''}`.toLowerCase();

  const sceneHaystack = [
    sceneContext?.sceneBackground || '',
    sceneContext?.sceneTitle || '',
    sceneContext?.sceneBackgroundDescription || '',
    sceneContext?.scenePrecedence || '',
    toStringList(sceneContext?.sceneMood).join(' '),
    sceneContext?.dialogueEmotion || '',
  ]
    .join(' ')
    .toLowerCase()
    .replace(/_/g, ' ');

  const chapterHaystack = [
    sceneContext?.chapterTitle || '',
    toStringList(sceneContext?.chapterMood).join(' '),
  ]
    .join(' ')
    .toLowerCase();

  const scores: Record<EnvironmentAtmosphereId, number> = {
    'rainy-street': 0,
    'crowded-marketplace': 0,
    'distant-thunder': 0,
    'hearth-study': 0,
    'coastal-harbor': 0,
    'night-woods': 0,
    cafe: 0,
    library: 0,
  };

  let bestSceneCandidate: { id: EnvironmentAtmosphereId; score: number } | null = null;
  let bestChapterCandidate: { id: EnvironmentAtmosphereId; score: number } | null = null;

  (Object.keys(ATMOSPHERE_KEYWORDS) as EnvironmentAtmosphereId[]).forEach((envId) => {
    const { patterns } = ATMOSPHERE_KEYWORDS[envId];
    let sceneHits = 0;
    let chapterHits = 0;
    let moodHits = 0;

    for (const pat of patterns) {
      const sMatches = sceneHaystack.match(new RegExp(pat.source, 'gi'));
      if (sMatches) sceneHits += sMatches.length;

      const cMatches = chapterHaystack.match(new RegExp(pat.source, 'gi'));
      if (cMatches) chapterHits += cMatches.length;

      const mMatches = moodHaystack.match(new RegExp(pat.source, 'gi'));
      if (mMatches) moodHits += mMatches.length;
    }

    // Extra nuance weighting so explicit mood metadata colors ambiguous scenes
    const sceneScore = sceneHits * 4.0;
    const chapterScore = chapterHits * 2.2;
    const moodScore = moodHits * 1.1;

    scores[envId] += sceneScore + chapterScore + moodScore;

    if (sceneScore > 0 && (!bestSceneCandidate || sceneScore > bestSceneCandidate.score)) {
      bestSceneCandidate = { id: envId, score: sceneScore };
    }
    if (chapterScore > 0 && (!bestChapterCandidate || chapterScore > bestChapterCandidate.score)) {
      bestChapterCandidate = { id: envId, score: chapterScore };
    }
  });

  // Mood metadata boosts even when keywords aren't literal weather/place nouns
  if (/\b(brooding|gothic|dystopian|tragic|doom|menacing|turbulent|tempestuous|stormy|grim|suspenseful)\b/.test(moodHaystack)) {
    scores['distant-thunder'] += 2.2;
    scores['rainy-street'] += 1.6;
  }
  if (/\b(melanchol|noir|urban|alienat|bleak|gloomy|rain-swept|lonely)\b/.test(moodHaystack)) {
    scores['rainy-street'] += 2.4;
  }
  if (/\b(satir|bustl|social|festive|lively|civic|vibrant|witty|chaotic)\b/.test(moodHaystack)) {
    scores['crowded-marketplace'] += 2.1;
    scores.cafe += 1.4;
  }
  if (/\b(contemplative|philosophical|intellectual|scholarly|meditative|reflective|analytical)\b/.test(moodHaystack)) {
    scores.library += 2.2;
    scores['hearth-study'] += 1.5;
  }
  if (/\b(intimate|romantic|warm|cozy|domestic|tender)\b/.test(moodHaystack)) {
    scores['hearth-study'] += 2.1;
    scores.cafe += 1.2;
  }
  if (/\b(pastoral|mythic|naturalist|serene|wander|folklore|bucolic)\b/.test(moodHaystack)) {
    scores['night-woods'] += 2.0;
  }
  if (/\b(maritime|seafaring|voyage|nautical|sweeping)\b/.test(moodHaystack)) {
    scores['coastal-harbor'] += 2.4;
  }

  // Subtle deterministic variation across chapters/scenes when scores are closely tied
  // so chapter/scene changes organically shift atmosphere within the book's mood palette
  const chIdx = sceneContext?.chapterIndex ?? 0;
  const scIdx = sceneContext?.sceneIndex ?? 0;
  const ranked = (Object.keys(scores) as EnvironmentAtmosphereId[]).sort(
    (a, b) => scores[b] - scores[a],
  );

  let chosen = ranked[0];
  const topScore = scores[chosen];
  const runnerUp = ranked[1];
  const runnerUpScore = scores[runnerUp];

  // If no strong explicit scene match locked in one atmosphere and top two mood-matched
  // atmospheres are very close, gently alternate on chapter/scene transitions
  if (
    !bestSceneCandidate &&
    topScore > 0 &&
    topScore - runnerUpScore <= 1.2 &&
    (chIdx + scIdx) % 2 === 1
  ) {
    chosen = runnerUp;
  } else if (topScore <= 0.1) {
    // Pure fallback rotation anchored around calm literary environments
    const fallbackPalette: EnvironmentAtmosphereId[] = [
      'hearth-study',
      'library',
      'rainy-street',
      'night-woods',
    ];
    chosen = fallbackPalette[(chIdx + scIdx) % fallbackPalette.length];
  }

  const opt = getSoundscapeOption(chosen);

  let triggerSource: ResolvedSceneAtmosphere['triggerSource'] = 'mood-metadata';
  let reason = `Mood match (${bookMoods.slice(0, 2).join(' · ') || 'Literary'})`;

  if (bestSceneCandidate && bestSceneCandidate.id === chosen) {
    triggerSource = 'scene';
    const sceneLabel = sceneContext?.sceneTitle || sceneContext?.sceneBackground?.replace(/_/g, ' ');
    reason = sceneLabel
      ? `Scene “${sceneLabel}” (${ATMOSPHERE_KEYWORDS[chosen].shortHint})`
      : `Scene cue: ${ATMOSPHERE_KEYWORDS[chosen].shortHint}`;
  } else if (bestChapterCandidate && bestChapterCandidate.id === chosen) {
    triggerSource = 'chapter';
    reason = sceneContext?.chapterTitle
      ? `Chapter “${sceneContext.chapterTitle}” · ${bookMoods[0] || 'Mood'}`
      : `Chapter shift · ${ATMOSPHERE_KEYWORDS[chosen].shortHint}`;
  } else if (bookMoods.length > 0) {
    reason = `Mood: ${bookMoods.slice(0, 2).join(' & ')} (${ATMOSPHERE_KEYWORDS[chosen].shortHint})`;
  }

  return {
    soundscapeId: chosen,
    label: opt.label,
    shortLabel: opt.shortLabel,
    reason,
    matchedMoods: bookMoods,
    triggerSource,
  };
}

const ENVIRONMENT_AUDIO_URLS: Partial<Record<ConcreteSoundscapeId, string>> = {
  'rainy-street': '/audio/rainy-street.mp3',
  'crowded-marketplace': '/audio/crowded-marketplace.mp3',
  'distant-thunder': '/audio/distant-thunder.mp3',
  'hearth-study': '/audio/hearth-study.mp3',
  'coastal-harbor': '/audio/coastal-harbor.mp3',
  'night-woods': '/audio/night-woods.mp3',
  'cafe': '/audio/cafe.mp3',
  'library': '/audio/library.mp3',
};

interface ActiveAudioChannel {
  token: string;
  targetId: ConcreteSoundscapeId;
  gain: GainNode;
  nodes: AudioNode[];
  intervals: number[];
  timeouts: number[];
  isActive: boolean;
}

class SoundscapeEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbImpulse: AudioBuffer | null = null;
  private decodedAudioCache: Map<ConcreteSoundscapeId, AudioBuffer> = new Map();
  private pendingAudioLoads: Map<ConcreteSoundscapeId, Promise<AudioBuffer | null>> = new Map();
  private currentType: SoundscapeType = 'none';
  private currentVolume: number = 0.4;
  private activeChannel: ActiveAudioChannel | null = null;
  private fadingOutChannels: Map<string, { channel: ActiveAudioChannel; timerId: number }> = new Map();
  private isMuted: boolean = false;
  private bookContext: BookThemeContext | null = null;
  private sceneContext: SceneAtmosphereContext | null = null;
  private isCrossfading: boolean = false;
  private playbackAllowed: boolean = false;
  private suspendTimer: number | null = null;
  private transitionLabel: string | null = null;
  private transitionBannerTimer: number | null = null;
  private listeners: Set<(type: SoundscapeType, volume: number) => void> = new Set();
  private snapshotListeners: Set<(snapshot: SoundscapeSnapshot) => void> = new Set();

  constructor() {
    if (typeof localStorage === 'undefined') return;
    try {
      const savedRaw = localStorage.getItem('ambient_soundscape_type');
      const savedType = normalizeSoundscapeType(savedRaw);
      const savedVolume = localStorage.getItem('ambient_soundscape_volume');

      if (savedType && VALID_SOUNDSCAPE_TYPES.has(savedType)) {
        this.currentType = savedType;
      }
      if (savedVolume !== null) {
        const parsed = parseFloat(savedVolume);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 1) {
          this.currentVolume = parsed;
        }
      }
    } catch {
      // ignore storage access errors
    }
  }

  private initContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.isMuted || !this.playbackAllowed ? 0 : this.currentVolume,
        this.ctx.currentTime,
      );
      this.masterGain.connect(this.ctx.destination);
      this.reverbImpulse = null;
      this.decodedAudioCache.clear();
      this.pendingAudioLoads.clear();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getOrCreateReverb(ctx: AudioContext): ConvolverNode {
    if (!this.reverbImpulse || this.reverbImpulse.sampleRate !== ctx.sampleRate) {
      const seconds = 2.4;
      const decay = 3.0;
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * seconds);
      const impulse = ctx.createBuffer(2, length, sampleRate);

      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < length; i++) {
          const t = i / length;
          const env = Math.pow(1 - t, decay);
          const white = Math.random() * 2 - 1;
          // Warm acoustic hall impulse (rolls off harsh high hiss)
          lp = lp * 0.84 + white * 0.16;
          data[i] = lp * env * 0.65;
        }
      }
      this.reverbImpulse = impulse;
    }

    const convolver = ctx.createConvolver();
    convolver.buffer = this.reverbImpulse;
    return convolver;
  }

  private createEnvironmentBuses(
    ctx: AudioContext,
    channel: ActiveAudioChannel,
    wetAmount = 0.38,
    reverbCutoffHz = 2200,
  ) {
    const dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.85, ctx.currentTime);
    dryBus.connect(channel.gain);

    const wetBus = ctx.createGain();
    wetBus.gain.setValueAtTime(wetAmount, ctx.currentTime);

    const reverb = this.getOrCreateReverb(ctx);
    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = 'lowpass';
    reverbFilter.frequency.setValueAtTime(reverbCutoffHz, ctx.currentTime);

    wetBus.connect(reverb);
    reverb.connect(reverbFilter);
    reverbFilter.connect(channel.gain);

    channel.nodes.push(dryBus, wetBus, reverb, reverbFilter);
    return { dryBus, wetBus };
  }

  private routeToStereoBuses(
    ctx: AudioContext,
    node: AudioNode,
    dryBus: GainNode,
    wetBus: GainNode,
    pan: number,
  ) {
    const clampedPan = Math.max(-0.9, Math.min(0.9, pan));
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampedPan, ctx.currentTime);
      node.connect(panner);
      panner.connect(dryBus);
      panner.connect(wetBus);
      return panner;
    }
    node.connect(dryBus);
    node.connect(wetBus);
    return node;
  }

  private scheduleChannelTimeout(channel: ActiveAudioChannel, fn: () => void, delayMs: number) {
    const id = window.setTimeout(() => {
      channel.timeouts = channel.timeouts.filter((t) => t !== id);
      if (channel.isActive && this.playbackAllowed) fn();
    }, delayMs);
    channel.timeouts.push(id);
  }

  private scheduleChannelInterval(channel: ActiveAudioChannel, fn: () => void, intervalMs: number) {
    const id = window.setInterval(() => {
      if (channel.isActive && this.playbackAllowed) fn();
    }, intervalMs);
    channel.intervals.push(id);
  }

  // Crossfade loop ends seamlessly using an extra tail segment so sample L-1 connects directly into sample 0
  private applySeamlessTailCrossfade(
    target: Float32Array,
    continuousSource: Float32Array,
    fadeSamples: number,
  ) {
    const len = target.length;
    target.set(continuousSource.subarray(0, len));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      target[i] = continuousSource[len + i] * (1 - t) + continuousSource[i] * t;
    }
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const bufferSize = sampleRate * seconds;
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.25), Math.floor(bufferSize / 4));
    const buffer = ctx.createBuffer(2, bufferSize, sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const continuous = new Float32Array(bufferSize + fadeSamples);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < continuous.length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        continuous[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
        b6 = white * 0.115926;
      }
      this.applySeamlessTailCrossfade(buffer.getChannelData(channel), continuous, fadeSamples);
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds = 6): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const bufferSize = sampleRate * seconds;
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.3), Math.floor(bufferSize / 4));
    const buffer = ctx.createBuffer(2, bufferSize, sampleRate);

    for (let channel = 0; channel < 2; channel++) {
      const continuous = new Float32Array(bufferSize + fadeSamples);
      let lastOut = 0.0;
      for (let i = 0; i < continuous.length; i++) {
        const white = Math.random() * 2 - 1;
        // Leaky integrator prevents DC drift while staying ultra-smooth
        lastOut = lastOut * 0.985 + white * 0.03;
        continuous[i] = Math.max(-0.6, Math.min(0.6, lastOut * 1.8));
      }
      this.applySeamlessTailCrossfade(buffer.getChannelData(channel), continuous, fadeSamples);
    }
    return buffer;
  }

  // Helper: subtle warm low-frequency air floor (strictly <= 200Hz cascaded, never white hiss)
  private attachSubtleRoomFloor(
    ctx: AudioContext,
    channel: ActiveAudioChannel,
    brownBuffer: AudioBuffer,
    cutoffHz: number,
    gainAmount: number,
  ) {
    const src = ctx.createBufferSource();
    src.buffer = brownBuffer;
    src.loop = true;

    const lp1 = ctx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.setValueAtTime(cutoffHz, ctx.currentTime);

    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.setValueAtTime(cutoffHz * 1.15, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainAmount, ctx.currentTime);

    src.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(gain);
    gain.connect(channel.gain);
    src.start();
    channel.nodes.push(src, lp1, lp2, gain);
  }

  // Helper: single water-droplet chirp (sine pitch glide + crisp micro-splash)
  private spawnWaterDrop(
    ctx: AudioContext,
    dryBus: GainNode,
    wetBus: GainNode,
    pinkBuffer: AudioBuffer,
    options: { heavy?: boolean } = {},
  ) {
    try {
      const now = ctx.currentTime;
      const pan = Math.random() * 1.5 - 0.75;
      const isGutterDrip = options.heavy ? Math.random() < 0.48 : Math.random() < 0.28;

      if (isGutterDrip) {
        // Resonant water-droplet plop (classic Minnaert bubble chirp)
        const baseFreq = 480 + Math.random() * 440;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.75, now + 0.036);

        const g = ctx.createGain();
        const peak = 0.024 + Math.random() * 0.024;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

        osc.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
        osc.start(now);
        osc.stop(now + 0.065);
      } else {
        // Tiny individual droplet tap on cobblestone or awning (tightly filtered 16ms transient)
        const dropSrc = ctx.createBufferSource();
        dropSrc.buffer = pinkBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(950 + Math.random() * 1650, now);
        bp.Q.setValueAtTime(6.0, now);

        const g = ctx.createGain();
        const peak = 0.032 + Math.random() * 0.032;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

        dropSrc.connect(bp);
        bp.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
        dropSrc.start(now, Math.random() * 4.2, 0.028);
      }
    } catch {
      // ignore
    }
  }

  // Helper: natural human vocal syllable burst using glottal waveform + dual vowel formants
  private spawnVoiceMurmurBurst(
    ctx: AudioContext,
    dryBus: GainNode,
    wetBus: GainNode,
    pan: number,
    warmCalm = false,
  ) {
    try {
      const now = ctx.currentTime;
      const isFemale = Math.random() > 0.5;
      const f0 = isFemale
        ? 175 + Math.random() * 55
        : 100 + Math.random() * 45;
      const duration = (warmCalm ? 0.22 : 0.16) + Math.random() * 0.28;

      const glottis = ctx.createOscillator();
      glottis.type = 'sawtooth';
      glottis.frequency.setValueAtTime(f0, now);
      // Slight pitch cadence fall or rise like natural speech
      const inflection = (Math.random() - 0.45) * 18;
      glottis.frequency.linearRampToValueAtTime(Math.max(75, f0 + inflection), now + duration);

      // Soften raw sawtooth harmonics before vowel formants
      const preLowpass = ctx.createBiquadFilter();
      preLowpass.type = 'lowpass';
      preLowpass.frequency.setValueAtTime(1650, now);

      // Vowel formant bank (uh / ah / eh / oh)
      const vowels = [
        { f1: 480, f2: 1120 },
        { f1: 660, f2: 1240 },
        { f1: 420, f2: 1620 },
        { f1: 390, f2: 920 },
      ];
      const vowel = vowels[Math.floor(Math.random() * vowels.length)];

      const formant1 = ctx.createBiquadFilter();
      formant1.type = 'bandpass';
      formant1.frequency.setValueAtTime(vowel.f1, now);
      formant1.Q.setValueAtTime(4.5, now);

      const formant2 = ctx.createBiquadFilter();
      formant2.type = 'bandpass';
      formant2.frequency.setValueAtTime(vowel.f2, now);
      formant2.Q.setValueAtTime(5.0, now);

      const env = ctx.createGain();
      const peak = warmCalm
        ? 0.02 + Math.random() * 0.015
        : 0.025 + Math.random() * 0.022;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.045);
      env.gain.setValueAtTime(peak * 0.8, now + duration * 0.6);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      glottis.connect(preLowpass);
      preLowpass.connect(formant1);
      preLowpass.connect(formant2);
      formant1.connect(env);
      formant2.connect(env);

      // Send murmurs primarily into reverb for authentic room-distance feel
      this.routeToStereoBuses(ctx, env, dryBus, wetBus, pan);

      glottis.start(now);
      glottis.stop(now + duration + 0.02);
    } catch {
      // ignore
    }
  }

  // --- 1. Rainy Street ---
  private startRainyStreet(ctx: AudioContext, channel: ActiveAudioChannel) {
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 6);
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.48, 2400);

    // Subtle soft distant rainwash floor (cascaded 210 Hz, NO static hiss)
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 210, 0.11);

    // Dense organic individual raindrops & cobblestone splashes
    const spawnRainCluster = () => {
      if (!channel.isActive) return;
      const dropsInBeat = 1 + (Math.random() > 0.4 ? 1 : 0) + (Math.random() > 0.78 ? 1 : 0);
      for (let i = 0; i < dropsInBeat; i++) {
        this.scheduleChannelTimeout(
          channel,
          () => this.spawnWaterDrop(ctx, dryBus, wetBus, pinkBuffer),
          Math.floor(Math.random() * 90),
        );
      }
    };

    // Prompt first drops
    spawnRainCluster();
    this.scheduleChannelInterval(channel, spawnRainCluster, 95);

    // Subtle wet street gutter trickle / awning drip
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.3) return;
      this.spawnWaterDrop(ctx, dryBus, wetBus, pinkBuffer, { heavy: true });
    }, 640);
  }

  // --- 2. Crowded Marketplace ---
  private startCrowdedMarketplace(ctx: AudioContext, channel: ActiveAudioChannel) {
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.55, 2200);

    // Quiet warm stone-square floor (very low, zero white hiss)
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 185, 0.08);

    // Six spatial conversational clusters across the market square
    const speakerPans = [-0.72, -0.45, -0.18, 0.22, 0.5, 0.76];
    const spawnChatterPhrase = () => {
      if (!channel.isActive) return;
      const pan = speakerPans[Math.floor(Math.random() * speakerPans.length)];
      const syllables = 2 + Math.floor(Math.random() * 3);
      for (let s = 0; s < syllables; s++) {
        this.scheduleChannelTimeout(
          channel,
          () => this.spawnVoiceMurmurBurst(ctx, dryBus, wetBus, pan, false),
          s * (160 + Math.floor(Math.random() * 75)),
        );
      }
    };

    spawnChatterPhrase();
    this.scheduleChannelTimeout(channel, spawnChatterPhrase, 240);
    this.scheduleChannelInterval(channel, spawnChatterPhrase, 430);

    // Soft cobblestone footsteps in stereo
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.35) return;
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(105 + Math.random() * 35, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.045);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(260, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.038, now + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

        osc.connect(lp);
        lp.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, Math.random() * 1.3 - 0.65);
        osc.start(now);
        osc.stop(now + 0.07);
      } catch {
        // ignore
      }
    }, 520);

    // Distant vendor bell / ceramic & coin clink
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.35) return;
      try {
        const now = ctx.currentTime;
        const tones = [1320, 1568, 1975, 2349];
        const freq = tones[Math.floor(Math.random() * tones.length)];
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.026, now + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

        osc.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, Math.random() * 1.4 - 0.7);
        osc.start(now);
        osc.stop(now + 0.3);
      } catch {
        // ignore
      }
    }, 2900);
  }

  // --- 3. Distant Thunder ---
  private startDistantThunder(ctx: AudioContext, channel: ActiveAudioChannel) {
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.6, 900);

    // Ultra-quiet dark low atmospheric pressure bed (no noisy hiss)
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 130, 0.08);

    const triggerThunderRoll = (intensity = 1.0) => {
      if (!channel.isActive) return;
      const pan = Math.random() * 1.2 - 0.6;

      // 3-stage rolling thunder echoes decaying across the horizon
      const echoes = [
        { delay: 0, peak: 0.45 * intensity, cutStart: 210, cutEnd: 65, dur: 4.2, subF: 58 },
        { delay: 0.85, peak: 0.36 * intensity, cutStart: 150, cutEnd: 52, dur: 4.8, subF: 48 },
        { delay: 2.0, peak: 0.22 * intensity, cutStart: 115, cutEnd: 42, dur: 5.2, subF: 39 },
      ];

      echoes.forEach((echo, idx) => {
        try {
          const t0 = ctx.currentTime + echo.delay;
          const rumbleSrc = ctx.createBufferSource();
          rumbleSrc.buffer = brownBuffer;
          rumbleSrc.loop = true;

          const f1 = ctx.createBiquadFilter();
          f1.type = 'lowpass';
          f1.frequency.setValueAtTime(echo.cutStart, t0);
          f1.frequency.exponentialRampToValueAtTime(echo.cutEnd, t0 + echo.dur);

          const f2 = ctx.createBiquadFilter();
          f2.type = 'lowpass';
          f2.frequency.setValueAtTime(echo.cutStart * 1.2, t0);

          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(echo.peak, t0 + 0.28);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + echo.dur);

          rumbleSrc.connect(f1);
          f1.connect(f2);
          f2.connect(g);
          this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan + idx * 0.15);
          rumbleSrc.start(t0, Math.random() * 2.0, echo.dur + 0.1);

          // Deep warm chest-resonance sub roll
          const sub = ctx.createOscillator();
          sub.type = 'sine';
          sub.frequency.setValueAtTime(echo.subF, t0);
          sub.frequency.exponentialRampToValueAtTime(28, t0 + echo.dur * 0.85);
          const subG = ctx.createGain();
          subG.gain.setValueAtTime(0.0001, t0);
          subG.gain.linearRampToValueAtTime(0.14 * intensity, t0 + 0.22);
          subG.gain.exponentialRampToValueAtTime(0.0001, t0 + echo.dur * 0.9);
          sub.connect(subG);
          this.routeToStereoBuses(ctx, subG, dryBus, wetBus, pan);
          sub.start(t0);
          sub.stop(t0 + echo.dur);
        } catch {
          // ignore
        }
      });
    };

    // Prompt first distant roll immediately + periodic rolling storms
    this.scheduleChannelTimeout(channel, () => triggerThunderRoll(0.9), 420);
    this.scheduleChannelInterval(channel, () => {
      if (Math.random() > 0.2) {
        triggerThunderRoll(0.72 + Math.random() * 0.35);
      }
    }, 8500);

    // Sparse heavy pre-storm droplets rather than steady hiss
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.45) return;
      this.spawnWaterDrop(ctx, dryBus, wetBus, pinkBuffer, { heavy: true });
    }, 460);
  }

  // --- 4. Warm Hearth & Study ---
  private startHearthStudy(ctx: AudioContext, channel: ActiveAudioChannel) {
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.35, 2400);

    // Very soft low hearth warmth (135 Hz cutoff, minimal hiss)
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 135, 0.08);

    // Crisp individual wood crackles & ember snaps
    const spawnFireCrackle = () => {
      if (!channel.isActive) return;
      try {
        const now = ctx.currentTime;
        const pan = Math.random() * 0.6 - 0.3;

        // Sharp tiny ember snap (4-12ms)
        const snapSrc = ctx.createBufferSource();
        snapSrc.buffer = pinkBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2200 + Math.random() * 2800, now);
        bp.Q.setValueAtTime(3.8, now);

        const g = ctx.createGain();
        const peak = 0.045 + Math.random() * 0.065;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.018 + Math.random() * 0.02);

        snapSrc.connect(bp);
        bp.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
        snapSrc.start(now, Math.random() * 4.5, 0.045);

        // Occasional resonant wood-log pop
        if (Math.random() < 0.24) {
          const pop = ctx.createOscillator();
          pop.type = 'triangle';
          pop.frequency.setValueAtTime(220 + Math.random() * 140, now);
          pop.frequency.exponentialRampToValueAtTime(75, now + 0.04);
          const popG = ctx.createGain();
          popG.gain.setValueAtTime(0.0001, now);
          popG.gain.linearRampToValueAtTime(0.055, now + 0.003);
          popG.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
          pop.connect(popG);
          this.routeToStereoBuses(ctx, popG, dryBus, wetBus, pan);
          pop.start(now);
          pop.stop(now + 0.055);
        }
      } catch {
        // ignore
      }
    };

    spawnFireCrackle();
    this.scheduleChannelInterval(channel, () => {
      if (Math.random() > 0.25) spawnFireCrackle();
    }, 175);
  }

  // --- 5. Coastal Harbor ---
  private startCoastalHarbor(ctx: AudioContext, channel: ActiveAudioChannel) {
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 6);
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.45, 1600);

    // Faint horizon stillness
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 110, 0.04);

    // Individual ocean wave swells rising from silence, cresting softly, and receding cleanly
    const spawnOceanWave = () => {
      if (!channel.isActive) return;
      try {
        const now = ctx.currentTime;
        const pan = Math.random() * 0.5 - 0.25;
        const swellDur = 5.8 + Math.random() * 1.4;
        const peakAt = swellDur * 0.42;

        // Low rolling swell
        const waveSrc = ctx.createBufferSource();
        waveSrc.buffer = brownBuffer;
        waveSrc.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(115, now);
        lp.frequency.exponentialRampToValueAtTime(420, now + peakAt);
        lp.frequency.exponentialRampToValueAtTime(110, now + swellDur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.24, now + peakAt);
        g.gain.exponentialRampToValueAtTime(0.0001, now + swellDur);

        waveSrc.connect(lp);
        lp.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
        waveSrc.start(now, Math.random() * 2.0, swellDur + 0.1);

        // Delicate shingle-shore foam hiss only at crest
        const foamSrc = ctx.createBufferSource();
        foamSrc.buffer = pinkBuffer;
        foamSrc.loop = true;
        const foamBp = ctx.createBiquadFilter();
        foamBp.type = 'bandpass';
        foamBp.frequency.setValueAtTime(720, now);
        foamBp.Q.setValueAtTime(1.1, now);
        const foamG = ctx.createGain();
        foamG.gain.setValueAtTime(0.0001, now + peakAt * 0.55);
        foamG.gain.linearRampToValueAtTime(0.055, now + peakAt * 1.05);
        foamG.gain.exponentialRampToValueAtTime(0.0001, now + swellDur * 0.85);
        foamSrc.connect(foamBp);
        foamBp.connect(foamG);
        this.routeToStereoBuses(ctx, foamG, dryBus, wetBus, pan);
        foamSrc.start(now, Math.random() * 2.5, swellDur);
      } catch {
        // ignore
      }
    };

    spawnOceanWave();
    this.scheduleChannelInterval(channel, spawnOceanWave, 5200);

    // Distant harbor bell buoy chime
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.3) return;
      try {
        const now = ctx.currentTime;
        const pan = Math.random() > 0.5 ? 0.55 : -0.55;
        [523.25, 783.99].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.04);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, now + idx * 0.04);
          g.gain.linearRampToValueAtTime(idx === 0 ? 0.028 : 0.016, now + idx * 0.04 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.04 + 1.8);
          osc.connect(g);
          this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
          osc.start(now + idx * 0.04);
          osc.stop(now + idx * 0.04 + 1.9);
        });
      } catch {
        // ignore
      }
    }, 9500);
  }

  // --- 6. Midnight Woods ---
  private startNightWoods(ctx: AudioContext, channel: ActiveAudioChannel) {
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 6);
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.48, 2800);

    // Whisper-quiet forest night air
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 120, 0.035);

    // Periodic gentle pine-breeze swell (fades cleanly back down, never constant hiss)
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.35) return;
      try {
        const now = ctx.currentTime;
        const dur = 4.2;
        const src = ctx.createBufferSource();
        src.buffer = pinkBuffer;
        src.loop = true;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(280, now);
        bp.frequency.exponentialRampToValueAtTime(540, now + 1.8);
        bp.frequency.exponentialRampToValueAtTime(260, now + dur);
        bp.Q.setValueAtTime(1.5, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.075, now + 1.8);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        src.connect(bp);
        bp.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, Math.random() * 1.2 - 0.6);
        src.start(now, Math.random() * 2.0, dur + 0.1);
      } catch {
        // ignore
      }
    }, 5200);

    // Lively stereo nocturnal crickets
    const spawnCricketChirp = (pan: number, baseFreq: number) => {
      if (!channel.isActive) return;
      try {
        const now = ctx.currentTime;
        const pulses = 3 + Math.floor(Math.random() * 2);
        for (let i = 0; i < pulses; i++) {
          const t0 = now + i * 0.058;
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(baseFreq, t0);

          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(0.018, t0 + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);

          osc.connect(g);
          this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
          osc.start(t0);
          osc.stop(t0 + 0.05);
        }
      } catch {
        // ignore
      }
    };

    spawnCricketChirp(-0.55, 3960);
    this.scheduleChannelInterval(channel, () => {
      if (Math.random() > 0.2) spawnCricketChirp(-0.6 + Math.random() * 0.3, 3920 + Math.random() * 120);
    }, 1500);
    this.scheduleChannelInterval(channel, () => {
      if (Math.random() > 0.3) spawnCricketChirp(0.4 + Math.random() * 0.35, 4240 + Math.random() * 120);
    }, 2150);

    // Occasional distant woodland owl hoot
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.4) return;
      try {
        const now = ctx.currentTime;
        const pan = Math.random() * 1.1 - 0.55;
        const notes = [
          { start: 0, dur: 0.24, freqStart: 350, freqEnd: 330 },
          { start: 0.42, dur: 0.65, freqStart: 340, freqEnd: 295 },
        ];
        notes.forEach((n) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(n.freqStart, now + n.start);
          osc.frequency.exponentialRampToValueAtTime(n.freqEnd, now + n.start + n.dur);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, now + n.start);
          g.gain.linearRampToValueAtTime(0.025, now + n.start + 0.06);
          g.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
          osc.connect(g);
          this.routeToStereoBuses(ctx, g, dryBus, wetBus, pan);
          osc.start(now + n.start);
          osc.stop(now + n.start + n.dur + 0.04);
        });
      } catch {
        // ignore
      }
    }, 11500);
  }

  // --- 7. Café Murmur ---
  private startCafe(ctx: AudioContext, channel: ActiveAudioChannel) {
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.45, 2100);

    // Subtle warm coffeehouse room presence
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 170, 0.06);

    // Intimate nearby table murmur bursts
    const tablePans = [-0.65, -0.25, 0.3, 0.68];
    const spawnTableMurmur = () => {
      if (!channel.isActive) return;
      const pan = tablePans[Math.floor(Math.random() * tablePans.length)];
      const syllables = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < syllables; i++) {
        this.scheduleChannelTimeout(
          channel,
          () => this.spawnVoiceMurmurBurst(ctx, dryBus, wetBus, pan, true),
          i * 210,
        );
      }
    };

    spawnTableMurmur();
    this.scheduleChannelInterval(channel, () => {
      if (Math.random() > 0.2) spawnTableMurmur();
    }, 880);

    // Delicate ceramic cup & spoon clinks
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.3) return;
      try {
        const now = ctx.currentTime;
        const freqs = [2180, 2690, 3160, 3680];
        const f = freqs[Math.floor(Math.random() * freqs.length)];
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.032, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

        osc.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, Math.random() * 1.2 - 0.6);
        osc.start(now);
        osc.stop(now + 0.16);
      } catch {
        // ignore
      }
    }, 3600);
  }

  // --- 8. Quiet Library ---
  private startLibrary(ctx: AudioContext, channel: ActiveAudioChannel) {
    const brownBuffer = this.createBrownNoiseBuffer(ctx, 6);
    const pinkBuffer = this.createPinkNoiseBuffer(ctx, 6);
    const { dryBus, wetBus } = this.createEnvironmentBuses(ctx, channel, 0.42, 1800);

    // Whisper-quiet warm study room (virtually silent air)
    this.attachSubtleRoomFloor(ctx, channel, brownBuffer, 115, 0.04);

    // Crisp alternating antique pendulum clock tick-tock
    let isTick = true;
    const triggerPendulum = () => {
      if (!channel.isActive) return;
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        const startF = isTick ? 620 : 480;
        const endF = isTick ? 190 : 150;
        isTick = !isTick;

        osc.frequency.setValueAtTime(startF, now);
        osc.frequency.exponentialRampToValueAtTime(endF, now + 0.028);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(880, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.038, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

        osc.connect(filter);
        filter.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, 0.35);
        osc.start(now);
        osc.stop(now + 0.045);
      } catch {
        // ignore
      }
    };

    triggerPendulum();
    this.scheduleChannelInterval(channel, triggerPendulum, 1100);

    // Soft crisp parchment page turn
    this.scheduleChannelInterval(channel, () => {
      if (!channel.isActive || Math.random() < 0.3) return;
      try {
        const now = ctx.currentTime;
        const pageSrc = ctx.createBufferSource();
        pageSrc.buffer = pinkBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1450, now);
        filter.Q.setValueAtTime(1.8, now);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.034, now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

        pageSrc.connect(filter);
        filter.connect(g);
        this.routeToStereoBuses(ctx, g, dryBus, wetBus, Math.random() * 0.7 - 0.35);
        pageSrc.start(now, Math.random() * 3.0, 0.32);
      } catch {
        // ignore
      }
    }, 9500);
  }

  // --- Shared Warm Musical Bus Helper ---
  private createMusicBuses(ctx: AudioContext, channel: ActiveAudioChannel) {
    const targetGain = channel.gain;
    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'lowpass';
    warmthFilter.frequency.setValueAtTime(2100, ctx.currentTime);
    warmthFilter.Q.setValueAtTime(0.5, ctx.currentTime);
    warmthFilter.connect(targetGain);

    const dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.58, ctx.currentTime);
    dryBus.connect(warmthFilter);

    const wetBus = ctx.createGain();
    wetBus.gain.setValueAtTime(0.45, ctx.currentTime);
    const reverb = this.getOrCreateReverb(ctx);
    wetBus.connect(reverb);
    reverb.connect(warmthFilter);

    channel.nodes.push(warmthFilter, dryBus, wetBus, reverb);
    return { dryBus, wetBus };
  }

  private midiToFreq(midi: number): number {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  private playFeltPianoNote(
    ctx: AudioContext,
    dryBus: GainNode,
    wetBus: GainNode,
    midi: number,
    velocity: number,
    durationSec: number,
    delaySec = 0,
  ) {
    try {
      const start = ctx.currentTime + delaySec;
      const freq = this.midiToFreq(midi);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, start);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2, start);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.08, start);
      overtoneGain.gain.exponentialRampToValueAtTime(0.004, start + 0.35);

      const noteFilter = ctx.createBiquadFilter();
      noteFilter.type = 'lowpass';
      noteFilter.frequency.setValueAtTime(Math.min(1800, freq * 4.2), start);
      noteFilter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.4), start + durationSec * 0.7);

      const env = ctx.createGain();
      const peak = Math.max(0.015, Math.min(0.24, velocity));
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peak, start + 0.022);
      env.gain.exponentialRampToValueAtTime(peak * 0.42, start + 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      osc1.connect(noteFilter);
      osc2.connect(overtoneGain);
      overtoneGain.connect(noteFilter);
      noteFilter.connect(env);
      env.connect(dryBus);
      env.connect(wetBus);

      osc1.start(start);
      osc2.start(start);
      osc1.stop(start + durationSec + 0.08);
      osc2.stop(start + durationSec + 0.08);
    } catch {
      // ignore
    }
  }

  private playHarpPluckNote(
    ctx: AudioContext,
    dryBus: GainNode,
    wetBus: GainNode,
    midi: number,
    velocity: number,
    durationSec: number,
    delaySec = 0,
  ) {
    try {
      const start = ctx.currentTime + delaySec;
      const freq = this.midiToFreq(midi);

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 1.003, start);
      osc.frequency.exponentialRampToValueAtTime(freq, start + 0.018);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, start);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(2400, freq * 4.5), start);
      filter.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 1.3), start + durationSec * 0.65);

      const env = ctx.createGain();
      const peak = Math.max(0.012, Math.min(0.2, velocity));
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peak, start + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(env);
      env.connect(dryBus);
      env.connect(wetBus);

      osc.start(start);
      sub.start(start);
      osc.stop(start + durationSec + 0.08);
      sub.stop(start + durationSec + 0.08);
    } catch {
      // ignore
    }
  }

  private playStringPadTone(
    ctx: AudioContext,
    dryBus: GainNode,
    wetBus: GainNode,
    midi: number,
    peakGain: number,
    durationSec: number,
    delaySec = 0,
  ) {
    try {
      const start = ctx.currentTime + delaySec;
      const freq = this.midiToFreq(midi);

      const oscA = ctx.createOscillator();
      oscA.type = 'triangle';
      oscA.frequency.setValueAtTime(freq, start);
      oscA.detune.setValueAtTime(-4, start);

      const oscB = ctx.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.setValueAtTime(freq, start);
      oscB.detune.setValueAtTime(4, start);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(860, start);

      const env = ctx.createGain();
      const attack = Math.min(1.6, durationSec * 0.28);
      const release = Math.min(2.6, durationSec * 0.4);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(peakGain, start + attack);
      env.gain.setValueAtTime(peakGain * 0.9, start + Math.max(attack, durationSec - release));
      env.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(env);
      env.connect(dryBus);
      env.connect(wetBus);

      oscA.start(start);
      oscB.start(start);
      oscA.stop(start + durationSec + 0.1);
      oscB.stop(start + durationSec + 0.1);
    } catch {
      // ignore
    }
  }

  private startMusicPiano(ctx: AudioContext, channel: ActiveAudioChannel) {
    const { dryBus, wetBus } = this.createMusicBuses(ctx, channel);
    const progression = [
      { bass: 53, chord: [60, 64, 67, 69, 72] },
      { bass: 50, chord: [57, 60, 64, 67, 69] },
      { bass: 46, chord: [58, 62, 65, 69, 72] },
      { bass: 48, chord: [55, 60, 64, 67, 69] },
    ];
    let barIdx = 0;

    const scheduleBar = () => {
      if (!channel.isActive) return;
      const bar = progression[barIdx % progression.length];
      barIdx++;

      this.playFeltPianoNote(ctx, dryBus, wetBus, bar.bass, 0.12, 4.4, 0);
      const pattern = [0, 1, 2, 3, 2];
      pattern.forEach((chordPos, idx) => {
        if (idx === 4 && Math.random() < 0.35) return;
        const midi = bar.chord[chordPos % bar.chord.length];
        const vel = 0.085 + (idx === 3 ? 0.02 : 0) + (Math.random() * 0.015 - 0.007);
        this.playFeltPianoNote(ctx, dryBus, wetBus, midi, vel, 2.8, 0.42 + idx * 0.68);
      });

      if (Math.random() > 0.35) {
        const highNote = bar.chord[Math.floor(Math.random() * 3) + 2] + 12;
        this.playFeltPianoNote(ctx, dryBus, wetBus, highNote, 0.06, 3.1, 2.75);
      }

      this.scheduleChannelTimeout(channel, scheduleBar, 4400);
    };

    scheduleBar();
  }

  private startMusicHarp(ctx: AudioContext, channel: ActiveAudioChannel) {
    const { dryBus, wetBus } = this.createMusicBuses(ctx, channel);
    const progression = [
      [55, 62, 66, 67, 71, 74],
      [52, 59, 62, 67, 71, 74],
      [48, 55, 60, 64, 67, 74],
      [50, 57, 62, 67, 69, 74],
    ];
    let barIdx = 0;

    const schedulePhrase = () => {
      if (!channel.isActive) return;
      const notes = progression[barIdx % progression.length];
      barIdx++;

      const ascending = Math.random() > 0.25;
      const count = 4 + (Math.random() > 0.5 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const pick = ascending ? notes[i % notes.length] : notes[notes.length - 1 - (i % notes.length)];
        const jitter = Math.random() * 0.04;
        this.playHarpPluckNote(ctx, dryBus, wetBus, pick, 0.085, 3.0, i * 0.28 + jitter);
      }

      if (Math.random() > 0.3) {
        const echoMidi = notes[notes.length - 1];
        this.playHarpPluckNote(ctx, dryBus, wetBus, echoMidi, 0.055, 3.2, 2.35);
      }

      this.scheduleChannelTimeout(channel, schedulePhrase, 4600);
    };

    schedulePhrase();
  }

  private startMusicNocturne(ctx: AudioContext, channel: ActiveAudioChannel) {
    const { dryBus, wetBus } = this.createMusicBuses(ctx, channel);
    const progression = [
      { pads: [48, 55, 63, 67], bell: [74, 79] },
      { pads: [44, 56, 60, 67], bell: [75, 79] },
      { pads: [41, 53, 60, 63], bell: [72, 77] },
      { pads: [43, 55, 60, 62], bell: [74, 79] },
    ];
    let barIdx = 0;

    const scheduleMovement = () => {
      if (!channel.isActive) return;
      const chord = progression[barIdx % progression.length];
      barIdx++;

      chord.pads.forEach((midi, idx) => {
        this.playStringPadTone(
          ctx,
          dryBus,
          wetBus,
          midi,
          idx === 0 ? 0.065 : 0.045,
          6.8,
          idx * 0.18,
        );
      });

      if (Math.random() > 0.25) {
        this.playFeltPianoNote(ctx, dryBus, wetBus, chord.bell[0], 0.055, 3.4, 1.8);
      }
      if (Math.random() > 0.5) {
        this.playFeltPianoNote(ctx, dryBus, wetBus, chord.bell[1], 0.045, 3.2, 3.7);
      }

      this.scheduleChannelTimeout(channel, scheduleMovement, 5800);
    };

    scheduleMovement();
  }

  private startMusicLute(ctx: AudioContext, channel: ActiveAudioChannel) {
    const { dryBus, wetBus } = this.createMusicBuses(ctx, channel);
    const progression = [
      { drone: 50, voices: [57, 62, 65, 69, 72] },
      { drone: 43, voices: [55, 59, 62, 64, 67] },
      { drone: 48, voices: [55, 60, 64, 67, 71] },
      { drone: 45, voices: [52, 57, 62, 64, 69] },
    ];
    let barIdx = 0;

    const scheduleMeasure = () => {
      if (!channel.isActive) return;
      const bar = progression[barIdx % progression.length];
      barIdx++;

      this.playStringPadTone(ctx, dryBus, wetBus, bar.drone, 0.045, 4.9, 0);

      const seq = [0, 2, 1, 3, 4, 2];
      seq.forEach((vIdx, step) => {
        if (step === 5 && Math.random() < 0.4) return;
        const midi = bar.voices[vIdx % bar.voices.length];
        this.playHarpPluckNote(ctx, dryBus, wetBus, midi, 0.078, 2.2, 0.15 + step * 0.65);
      });

      this.scheduleChannelTimeout(channel, scheduleMeasure, 4500);
    };

    scheduleMeasure();
  }

  private disposeChannelImmediate(channel: ActiveAudioChannel) {
    channel.isActive = false;
    channel.intervals.forEach((id) => clearInterval(id));
    channel.intervals = [];
    channel.timeouts.forEach((id) => clearTimeout(id));
    channel.timeouts = [];

    channel.nodes.forEach((node) => {
      try {
        if ('stop' in node && typeof (node as any).stop === 'function') {
          (node as any).stop();
        }
        node.disconnect();
      } catch {
        // ignore
      }
    });
    channel.nodes = [];
    try {
      channel.gain.disconnect();
    } catch {
      // ignore
    }
  }

  private fadeOutChannel(channel: ActiveAudioChannel, durationSec: number) {
    channel.isActive = false;
    channel.intervals.forEach((id) => clearInterval(id));
    channel.intervals = [];
    channel.timeouts.forEach((id) => clearTimeout(id));
    channel.timeouts = [];

    const ctx = this.ctx;
    if (!ctx) {
      this.disposeChannelImmediate(channel);
      return;
    }

    const now = ctx.currentTime;
    try {
      const currentVal = Math.max(0.0001, channel.gain.gain.value);
      channel.gain.gain.cancelScheduledValues(now);
      channel.gain.gain.setValueAtTime(currentVal, now);
      channel.gain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
    } catch {
      // ignore
    }

    const cleanupTimer = window.setTimeout(() => {
      this.fadingOutChannels.delete(channel.token);
      this.disposeChannelImmediate(channel);
    }, Math.ceil((durationSec + 0.25) * 1000));

    this.fadingOutChannels.set(channel.token, { channel, timerId: cleanupTimer });
  }

  // Trim MP3 encoder/decoder edge silence and smoothly wrap loop boundaries for zero-gap playback
  private trimDecodedLoopPadding(ctx: AudioContext, raw: AudioBuffer): AudioBuffer {
    const channels = raw.numberOfChannels;
    const sampleRate = raw.sampleRate;
    const len = raw.length;
    if (len < sampleRate * 2) return raw;

    const maxTrim = Math.floor(sampleRate * 0.15);
    const threshold = 0.0008;

    let startIdx = 0;
    while (startIdx < maxTrim && startIdx < len - sampleRate) {
      let peak = 0;
      for (let ch = 0; ch < channels; ch++) {
        const v = Math.abs(raw.getChannelData(ch)[startIdx]);
        if (v > peak) peak = v;
      }
      if (peak > threshold) break;
      startIdx++;
    }

    let endIdx = len - 1;
    const minEnd = Math.max(startIdx + sampleRate, len - maxTrim);
    while (endIdx > minEnd) {
      let peak = 0;
      for (let ch = 0; ch < channels; ch++) {
        const v = Math.abs(raw.getChannelData(ch)[endIdx]);
        if (v > peak) peak = v;
      }
      if (peak > threshold) break;
      endIdx--;
    }

    const trimmedLen = endIdx - startIdx + 1;
    if (trimmedLen <= sampleRate) return raw;

    const fadeSamples = Math.min(Math.floor(sampleRate * 0.045), Math.floor(trimmedLen / 8));
    const loopLen = trimmedLen - fadeSamples;
    const out = ctx.createBuffer(channels, loopLen, sampleRate);

    for (let ch = 0; ch < channels; ch++) {
      const srcData = raw.getChannelData(ch);
      const dstData = out.getChannelData(ch);
      dstData.set(srcData.subarray(startIdx, startIdx + loopLen));
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const tailVal = srcData[startIdx + loopLen + i];
        dstData[i] = tailVal * (1 - t) + dstData[i] * t;
      }
    }
    return out;
  }

  private async loadEnvironmentAudioBuffer(
    ctx: AudioContext,
    targetId: ConcreteSoundscapeId,
  ): Promise<AudioBuffer | null> {
    const cached = this.decodedAudioCache.get(targetId);
    if (cached) return cached;

    const existing = this.pendingAudioLoads.get(targetId);
    if (existing) return existing;

    const url = ENVIRONMENT_AUDIO_URLS[targetId];
    if (!url || typeof fetch === 'undefined') return null;

    const loadPromise = (async (): Promise<AudioBuffer | null> => {
      try {
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const arrayBuf = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        const loopBuffer = this.trimDecodedLoopPadding(ctx, decoded);
        if (this.ctx === ctx) {
          this.decodedAudioCache.set(targetId, loopBuffer);
        }
        return loopBuffer;
      } catch {
        return null;
      } finally {
        this.pendingAudioLoads.delete(targetId);
      }
    })();

    this.pendingAudioLoads.set(targetId, loadPromise);
    return loadPromise;
  }

  private attachDecodedSampleToChannel(
    ctx: AudioContext,
    channel: ActiveAudioChannel,
    buffer: AudioBuffer,
  ) {
    if (!channel.isActive || !this.playbackAllowed) return;
    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const sampleGain = ctx.createGain();
      sampleGain.gain.setValueAtTime(0.0001, now);
      sampleGain.gain.linearRampToValueAtTime(0.95, now + 0.25);

      src.connect(sampleGain);
      sampleGain.connect(channel.gain);
      src.start(now);
      channel.nodes.push(src, sampleGain);
    } catch {
      // ignore
    }
  }

  private startSampleOrFallback(
    ctx: AudioContext,
    channel: ActiveAudioChannel,
    targetId: ConcreteSoundscapeId,
    fallbackFn: () => void,
  ) {
    if (!channel.isActive || !this.playbackAllowed) return;
    const cached = this.decodedAudioCache.get(targetId);
    if (cached) {
      this.attachDecodedSampleToChannel(ctx, channel, cached);
      return;
    }

    this.loadEnvironmentAudioBuffer(ctx, targetId).then((buffer) => {
      if (!channel.isActive || !this.playbackAllowed) return;
      if (buffer) {
        this.attachDecodedSampleToChannel(ctx, channel, buffer);
      } else {
        fallbackFn();
      }
    });
  }

  private startConcreteTarget(
    ctx: AudioContext,
    channel: ActiveAudioChannel,
    targetId: ConcreteSoundscapeId,
  ) {
    switch (targetId) {
      case 'rainy-street':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startRainyStreet(ctx, channel));
        break;
      case 'crowded-marketplace':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startCrowdedMarketplace(ctx, channel));
        break;
      case 'distant-thunder':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startDistantThunder(ctx, channel));
        break;
      case 'hearth-study':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startHearthStudy(ctx, channel));
        break;
      case 'coastal-harbor':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startCoastalHarbor(ctx, channel));
        break;
      case 'night-woods':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startNightWoods(ctx, channel));
        break;
      case 'cafe':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startCafe(ctx, channel));
        break;
      case 'library':
        this.startSampleOrFallback(ctx, channel, targetId, () => this.startLibrary(ctx, channel));
        break;
      case 'music-piano':
        this.startMusicPiano(ctx, channel);
        break;
      case 'music-harp':
        this.startMusicHarp(ctx, channel);
        break;
      case 'music-nocturne':
        this.startMusicNocturne(ctx, channel);
        break;
      case 'music-lute':
        this.startMusicLute(ctx, channel);
        break;
    }
  }

  private resolveConcreteTarget(type: SoundscapeType): ConcreteSoundscapeId | null {
    if (type === 'none') return null;
    if (type === 'ambient-auto') {
      return resolveAtmosphereForScene(this.bookContext, this.sceneContext).soundscapeId;
    }
    if (type === 'music-auto') {
      return resolveThematicMusicForBook(this.bookContext).themeId;
    }
    return type as ConcreteSoundscapeId;
  }

  private transitionToSoundscape(
    type: SoundscapeType,
    options: { crossfadeSec?: number; isAutoSceneShift?: boolean } = {},
  ) {
    const crossfadeSec = options.crossfadeSec ?? 1.0;

    if (type === 'none') {
      if (this.activeChannel) {
        this.fadeOutChannel(this.activeChannel, 0.55);
        this.activeChannel = null;
      }
      this.isCrossfading = false;
      this.transitionLabel = null;
      if (this.transitionBannerTimer !== null) {
        clearTimeout(this.transitionBannerTimer);
        this.transitionBannerTimer = null;
      }
      this.notifyListeners();
      return;
    }

    if (!this.playbackAllowed) {
      this.notifyListeners();
      return;
    }

    const targetId = this.resolveConcreteTarget(type);
    if (!targetId) return;

    // Avoid restarting identical concrete track on automatic scene shift
    if (this.activeChannel && this.activeChannel.targetId === targetId) {
      this.notifyListeners();
      return;
    }

    const ctx = this.initContext();
    if (!this.masterGain) return;

    const hadPreviousChannel = Boolean(this.activeChannel);
    if (this.activeChannel) {
      this.fadeOutChannel(this.activeChannel, crossfadeSec);
      this.activeChannel = null;
    }

    const now = ctx.currentTime;
    const channelGain = ctx.createGain();
    const startGain = hadPreviousChannel ? 0.0001 : 0.001;
    channelGain.gain.setValueAtTime(startGain, now);
    channelGain.gain.linearRampToValueAtTime(1.0, now + crossfadeSec);
    channelGain.connect(this.masterGain);

    const token = `${targetId}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
    const nextChannel: ActiveAudioChannel = {
      token,
      targetId,
      gain: channelGain,
      nodes: [],
      intervals: [],
      timeouts: [],
      isActive: true,
    };

    this.activeChannel = nextChannel;
    this.startConcreteTarget(ctx, nextChannel, targetId);

    if (hadPreviousChannel && options.isAutoSceneShift) {
      this.isCrossfading = true;
      this.transitionLabel = getSoundscapeLabel(targetId);
      if (this.transitionBannerTimer !== null) {
        clearTimeout(this.transitionBannerTimer);
      }
      this.transitionBannerTimer = window.setTimeout(() => {
        this.isCrossfading = false;
        this.transitionLabel = null;
        this.transitionBannerTimer = null;
        this.notifyListeners();
      }, Math.ceil(crossfadeSec * 1000));
    }

    this.notifyListeners();
  }

  public setBookContext(context: BookThemeContext | null | undefined) {
    const prevMusic = resolveThematicMusicForBook(this.bookContext).themeId;
    const prevAtmo = resolveAtmosphereForScene(this.bookContext, this.sceneContext).soundscapeId;

    this.bookContext = context || null;

    const nextMusic = resolveThematicMusicForBook(this.bookContext).themeId;
    const nextAtmo = resolveAtmosphereForScene(this.bookContext, this.sceneContext).soundscapeId;

    if (this.playbackAllowed && this.currentType === 'ambient-auto' && this.activeChannel && prevAtmo !== nextAtmo) {
      this.transitionToSoundscape('ambient-auto', {
        crossfadeSec: 2.2,
        isAutoSceneShift: true,
      });
    } else if (this.playbackAllowed && this.currentType === 'music-auto' && this.activeChannel && prevMusic !== nextMusic) {
      this.transitionToSoundscape('music-auto', {
        crossfadeSec: 1.6,
        isAutoSceneShift: false,
      });
    } else {
      this.notifyListeners();
    }
  }

  public setSceneContext(context: SceneAtmosphereContext | null | undefined) {
    const prevAtmo = resolveAtmosphereForScene(this.bookContext, this.sceneContext).soundscapeId;
    const prevSceneKey = `${this.sceneContext?.chapterIndex ?? ''}:${this.sceneContext?.sceneIndex ?? ''}:${this.sceneContext?.sceneTitle ?? ''}`;

    this.sceneContext = context || null;

    const nextResolved = resolveAtmosphereForScene(this.bookContext, this.sceneContext);
    const nextSceneKey = `${this.sceneContext?.chapterIndex ?? ''}:${this.sceneContext?.sceneIndex ?? ''}:${this.sceneContext?.sceneTitle ?? ''}`;

    if (
      this.playbackAllowed &&
      this.currentType === 'ambient-auto' &&
      this.activeChannel &&
      prevAtmo !== nextResolved.soundscapeId
    ) {
      this.transitionToSoundscape('ambient-auto', {
        crossfadeSec: 2.4,
        isAutoSceneShift: true,
      });
    } else if (prevSceneKey !== nextSceneKey) {
      this.notifyListeners();
    }
  }

  public getMatchedThemeInfo(): ResolvedBookMusicTheme {
    return resolveThematicMusicForBook(this.bookContext);
  }

  public getResolvedAtmosphereInfo(): ResolvedSceneAtmosphere {
    return resolveAtmosphereForScene(this.bookContext, this.sceneContext);
  }

  public getBookMoodTags(): string[] {
    return extractBookMoodTags(this.bookContext);
  }

  public getSnapshot(): SoundscapeSnapshot {
    const resolvedMusic = resolveThematicMusicForBook(this.bookContext);
    const resolvedAtmosphere =
      this.currentType === 'ambient-auto' || this.sceneContext || this.bookContext
        ? resolveAtmosphereForScene(this.bookContext, this.sceneContext)
        : null;
    const activeConcreteId = this.resolveConcreteTarget(this.currentType);
    return {
      type: this.currentType,
      volume: this.currentVolume,
      activeConcreteId,
      activeLabel: activeConcreteId
        ? getSoundscapeLabel(activeConcreteId)
        : getSoundscapeLabel(this.currentType),
      resolvedAtmosphere,
      resolvedMusic,
      bookMoods: extractBookMoodTags(this.bookContext),
      isCrossfading: this.isCrossfading,
      transitionLabel: this.transitionLabel,
    };
  }

  public setSoundscape(rawType: SoundscapeType | string) {
    const normalized = normalizeSoundscapeType(rawType);
    if (!normalized || !VALID_SOUNDSCAPE_TYPES.has(normalized)) return;
    if (
      this.currentType === normalized &&
      (!this.playbackAllowed || normalized === 'none' || this.activeChannel)
    ) {
      return;
    }

    this.currentType = normalized;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('ambient_soundscape_type', normalized);
      } catch {
        // ignore storage errors
      }
    }
    if (this.playbackAllowed || normalized === 'none') {
      this.transitionToSoundscape(normalized, { crossfadeSec: 1.0, isAutoSceneShift: false });
    } else {
      this.notifyListeners();
    }
  }

  public setVolume(volume: number) {
    const clamped = Math.max(0, Math.min(1, volume));
    this.currentVolume = clamped;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('ambient_soundscape_volume', clamped.toString());
      } catch {
        // ignore storage errors
      }
    }

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.isMuted || !this.playbackAllowed ? 0 : clamped,
        this.ctx.currentTime,
        0.05,
      );
    }
    this.notifyListeners();
  }

  public getSoundscape(): SoundscapeType {
    return this.currentType;
  }

  public getVolume(): number {
    return this.currentVolume;
  }

  public unlockContext() {
    if (this.currentType === 'none' && !this.ctx) return;
    if (this.ctx && this.ctx.state === 'suspended') {
      if (!this.playbackAllowed && this.masterGain) {
        try {
          this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
        } catch {
          // ignore
        }
      }
      this.ctx.resume().catch(() => {});
    } else if (!this.ctx && this.currentType !== 'none' && typeof window !== 'undefined') {
      this.initContext();
    }
  }

  public setPlaybackAllowed(allowed: boolean) {
    if (this.playbackAllowed === allowed) return;
    this.playbackAllowed = allowed;

    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (!allowed) {
      // Immediately clear any previously fading channels so nothing lingers outside the reader view
      this.fadingOutChannels.forEach((entry) => {
        clearTimeout(entry.timerId);
        this.disposeChannelImmediate(entry.channel);
      });
      this.fadingOutChannels.clear();

      const hadActive = Boolean(this.activeChannel);
      if (this.activeChannel) {
        this.fadeOutChannel(this.activeChannel, 0.18);
        this.activeChannel = null;
      }

      if (this.masterGain && this.ctx) {
        try {
          const now = this.ctx.currentTime;
          this.masterGain.gain.cancelScheduledValues(now);
          this.masterGain.gain.setValueAtTime(
            Math.max(0.0001, this.masterGain.gain.value),
            now,
          );
          this.masterGain.gain.linearRampToValueAtTime(0, now + (hadActive ? 0.18 : 0.02));
        } catch {
          // ignore
        }
      }

      if (this.ctx && this.ctx.state === 'running') {
        const delayMs = hadActive ? 240 : 30;
        this.suspendTimer = window.setTimeout(() => {
          this.suspendTimer = null;
          if (!this.playbackAllowed && this.ctx && this.ctx.state === 'running') {
            this.ctx.suspend().catch(() => {});
          }
        }, delayMs);
      }

      this.isCrossfading = false;
      this.transitionLabel = null;
      if (this.transitionBannerTimer !== null) {
        clearTimeout(this.transitionBannerTimer);
        this.transitionBannerTimer = null;
      }
      this.notifyListeners();
      return;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.masterGain && this.ctx) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setTargetAtTime(
          this.isMuted ? 0 : this.currentVolume,
          now,
          0.06,
        );
      } catch {
        // ignore
      }
    }

    if (this.currentType !== 'none' && !this.activeChannel) {
      this.transitionToSoundscape(this.currentType, { crossfadeSec: 0.8 });
    }
  }

  public resume() {
    this.unlockContext();
    if (!this.playbackAllowed) return;
    if (this.masterGain && this.ctx) {
      try {
        this.masterGain.gain.setTargetAtTime(
          this.isMuted ? 0 : this.currentVolume,
          this.ctx.currentTime,
          0.05,
        );
      } catch {
        // ignore
      }
    }
    if (this.currentType !== 'none' && !this.activeChannel) {
      this.transitionToSoundscape(this.currentType, { crossfadeSec: 0.8 });
    }
  }

  public subscribe(callback: (type: SoundscapeType, volume: number) => void) {
    this.listeners.add(callback);
    callback(this.currentType, this.currentVolume);
    return () => {
      this.listeners.delete(callback);
    };
  }

  public subscribeSnapshot(callback: (snapshot: SoundscapeSnapshot) => void) {
    this.snapshotListeners.add(callback);
    callback(this.getSnapshot());
    return () => {
      this.snapshotListeners.delete(callback);
    };
  }

  private notifyListeners() {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((cb) => {
      try {
        cb(this.currentType, this.currentVolume);
      } catch {
        // ignore
      }
    });
    this.snapshotListeners.forEach((cb) => {
      try {
        cb(snapshot);
      } catch {
        // ignore
      }
    });
  }
}

export const soundscapeEngine = new SoundscapeEngine();
