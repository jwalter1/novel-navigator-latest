import type { Character, NovelMetadata } from "../types.ts";
import { DEFAULT_NARRATOR_VOICE } from "../data/voiceAssignments.ts";

export interface ElevenLabsLibraryVoice {
  voice_id: string;
  name: string;
  category?: string;
  description?: string;
  labels?: Record<string, string>;
  preview_url?: string;
  // Shared Voice Library (/v1/shared-voices) top-level fields
  gender?: string;
  age?: string;
  accent?: string;
  descriptive?: string;
  use_case?: string;
  language?: string;
  public_owner_id?: string;
  cloned_by_count?: number;
  featured?: boolean;
}

export type VoiceAccent =
  | "british"
  | "american"
  | "russian"
  | "french"
  | "german"
  | "spanish"
  | "italian"
  | "irish"
  | "scottish"
  | "indian"
  | "australian"
  | "african"
  | "neutral";

export type VoiceAge = "young" | "middle_aged" | "old";
export type VoiceGender = "male" | "female" | "neutral";

export type VoiceTrait =
  | "narrator"
  | "authoritative"
  | "villain"
  | "warrior"
  | "wise"
  | "grumpy"
  | "pompous"
  | "charming"
  | "comic"
  | "timid"
  | "sweet"
  | "regal"
  | "bold"
  | "aloof"
  | "bookish"
  | "playful"
  | "haggard"
  | "gentle"
  | "calm"
  | "creature"
  | "energetic"
  | "formal"
  | "warm";

export type SpecializedVoiceKind =
  | "none"
  | "creature"
  | "comic"
  | "villain"
  | "haggard"
  | "crone";

export interface NormalizedVoiceProfile {
  voiceId: string;
  name: string;
  category: string;
  useCase: string;
  language: string;
  gender: VoiceGender;
  accent: VoiceAccent;
  age: VoiceAge;
  traits: Set<VoiceTrait>;
  specializedKind: SpecializedVoiceKind;
  isSocialMediaStyle: boolean;
  isAsmrOrGimmick: boolean;
  isFeatured: boolean;
  popularityBonus: number;
  namesakeHints: Array<{ novelIds?: string[]; charPatterns: RegExp[] }>;
}

const KNOWN_VOICE_OVERRIDES: Record<
  string,
  Partial<{
    gender: VoiceGender;
    accent: VoiceAccent;
    age: VoiceAge;
    traits: VoiceTrait[];
    specializedKind: SpecializedVoiceKind;
    namesakeHints: Array<{ novelIds?: string[]; charPatterns: RegExp[] }>;
  }>
> = {
  // Professional English voices with Russian / Eastern European accents
  XaEUesE01wKIKaa0xI0h: {
    gender: "male",
    accent: "russian",
    age: "middle_aged",
    traits: ["calm", "wise", "authoritative", "bookish", "narrator"],
  },
  Xh5OictnmgRO4dff7pLm: {
    gender: "male",
    accent: "russian",
    age: "middle_aged",
    traits: ["warm", "charming", "bold"],
  },
  "5UMgKj4onct4FrNhrI4c": {
    gender: "female",
    accent: "russian",
    age: "young",
    traits: ["bold", "warm", "charming", "narrator"],
  },

  // Premade villain / trickster / warrior voices
  zYcjlYFOd3taleS0gkk3: {
    gender: "male",
    accent: "american",
    age: "middle_aged",
    traits: ["villain", "charming", "bold"],
    specializedKind: "villain",
  },
  N2lVS1w4EtoT3dr4eOWO: {
    gender: "male",
    accent: "american",
    age: "middle_aged",
    traits: ["villain", "comic"],
    specializedKind: "villain",
  },
  SOYHLrjzK2X1ezoPC6cr: {
    gender: "male",
    accent: "american",
    age: "young",
    traits: ["warrior", "bold", "energetic"],
  },

  // Custom Crime & Punishment voices
  vy0K3tu6Jh6RFdNgJLD6: {
    gender: "male",
    accent: "russian",
    age: "young",
    traits: ["bookish", "aloof", "calm"],
    namesakeHints: [{ novelIds: ["crime-punishment"], charPatterns: [/\braskolnikov\b/i, /\brodion\b/i] }],
  },
  NT2vTySK9NJjCs8oyBRk: {
    gender: "female",
    accent: "russian",
    age: "young",
    traits: ["sweet", "gentle", "timid"],
    namesakeHints: [{ novelIds: ["crime-punishment"], charPatterns: [/\bsonya\b/i, /\bsofya\b/i] }],
  },
  YM7VB9b2wFfUMu68Qpff: {
    gender: "female",
    accent: "russian",
    age: "young",
    traits: ["bold", "regal", "warm"],
    namesakeHints: [{ novelIds: ["crime-punishment"], charPatterns: [/\bdunya\b/i, /\bavdotya\b/i] }],
  },
  XH8goumqCvags7Xb7eOL: {
    gender: "male",
    accent: "russian",
    age: "middle_aged",
    traits: ["charming", "wise", "authoritative", "formal"],
    namesakeHints: [{ novelIds: ["crime-punishment"], charPatterns: [/\bporfiry\b/i] }],
  },
  JyGqGrP82mEKsXaKbFwC: {
    gender: "male",
    accent: "russian",
    age: "old",
    traits: ["haggard", "grumpy"],
    specializedKind: "haggard",
    namesakeHints: [{ novelIds: ["crime-punishment"], charPatterns: [/\bmarmeladov\b/i, /\bsemyon\b/i] }],
  },
  Un3njnlppqgqbR6hdY1K: {
    gender: "female",
    accent: "russian",
    age: "old",
    traits: ["grumpy", "villain", "haggard"],
    specializedKind: "crone",
    namesakeHints: [{ novelIds: ["crime-punishment"], charPatterns: [/\balyona\b/i, /\bpawnbroker\b/i] }],
  },

  // Custom Gatsby voices
  "6T2lwZxUBjXNMH6EDorg": {
    gender: "male",
    accent: "american",
    age: "middle_aged",
    traits: ["charming", "formal", "warm"],
    namesakeHints: [{ novelIds: ["great-gatsby"], charPatterns: [/\bgatsby\b/i] }],
  },
  er53jlLWUM50SYdEiyPg: {
    gender: "female",
    accent: "american",
    age: "young",
    traits: ["sweet", "playful", "aloof"],
    namesakeHints: [{ novelIds: ["great-gatsby"], charPatterns: [/\bdaisy\b/i] }],
  },
  moo9NBpO9ElqIS624OTn: {
    gender: "male",
    accent: "american",
    age: "middle_aged",
    traits: ["authoritative", "villain", "warrior"],
    namesakeHints: [{ novelIds: ["great-gatsby"], charPatterns: [/\btom\b/i] }],
  },
  NQAgcBPvVHl3KIMAHA6Z: {
    gender: "female",
    accent: "american",
    age: "young",
    traits: ["aloof", "bold", "regal"],
    namesakeHints: [{ novelIds: ["great-gatsby"], charPatterns: [/\bjordan\b/i] }],
  },

  // Custom Regency / Pride & Prejudice voices
  pRmuAdMfWKpAUQsFEdcX: {
    gender: "male",
    accent: "british",
    age: "middle_aged",
    traits: ["aloof", "regal", "authoritative", "formal"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bdarcy\b/i] }],
  },
  jsVTtGjzE0XdX8oouuwA: {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["charming", "bold", "warm", "regal"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\belizabeth\b/i, /\blizzy\b/i] }],
  },
  PTyTN8TukbdyDcKIUcgu: {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["sweet", "gentle", "warm"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bjane\b/i] }],
  },
  meK2ApIs7hFfB6qKkc7g: {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["regal", "formal", "warm"],
  },
  rWCJdxYgmJHLqe5gPqdn: {
    gender: "female",
    accent: "british",
    age: "middle_aged",
    traits: ["calm", "wise", "gentle", "bookish"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bcharlotte\b/i] }],
  },
  "9KFC9oy7jNpnZuStIkNm": {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["bookish", "formal", "pompous"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bmary\b/i] }],
  },
  "3nhy3G62R6gHf6A08QU2": {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["playful", "energetic", "bold"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\blydia\b/i] }],
  },
  iFKTMSbjft5CuZnruZLs: {
    gender: "female",
    accent: "british",
    age: "old",
    traits: ["authoritative", "regal", "pompous"],
    specializedKind: "crone",
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\blady[-_\s]*catherine\b/i] }],
  },
  TpMzwtynHUUD1BnP3qXf: {
    gender: "male",
    accent: "british",
    age: "old",
    traits: ["grumpy", "wise", "aloof"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bmr[-_\s]*bennet\b/i] }],
  },
  ZAoB6Mpjo0oSLP7rKuSI: {
    gender: "male",
    accent: "british",
    age: "middle_aged",
    traits: ["pompous", "formal", "comic"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bcollins\b/i] }],
  },
  zXZNEIDmpn2ka5C4eSAg: {
    gender: "male",
    accent: "british",
    age: "young",
    traits: ["charming", "villain", "bold"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bwickham\b/i] }],
  },
  ZxmUjfjoiHmPagR5cG3x: {
    gender: "male",
    accent: "british",
    age: "young",
    traits: ["warm", "charming", "energetic", "gentle"],
    namesakeHints: [{ novelIds: ["pride-prejudice"], charPatterns: [/\bbingley\b/i] }],
  },
  iQLo49PAY96rjbBg9reW: {
    gender: "male",
    accent: "british",
    age: "young",
    traits: ["playful", "energetic"],
  },

  // Custom Alice in Wonderland / Creature / Comic voices
  Sf99KVKs8qfHmjxrg3EH: {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["sweet", "gentle", "formal", "warm"],
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\balice\b/i] }],
  },
  wZiQgdvBqBIKBKRdA65E: {
    gender: "female",
    accent: "british",
    age: "old",
    traits: ["grumpy", "villain", "comic"],
    specializedKind: "crone",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\bduchess\b/i] }],
  },
  UmXGcUag1GHRc8AOvAwU: {
    gender: "male",
    accent: "british",
    age: "middle_aged",
    traits: ["comic", "energetic"],
    specializedKind: "comic",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\bhatter\b/i] }],
  },
  ciQDlBGouebS3mHg9fhf: {
    gender: "male",
    accent: "british",
    age: "middle_aged",
    traits: ["timid", "comic", "creature"],
    specializedKind: "creature",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\brabbit\b/i] }],
  },
  Qi4HI3SPklMwSjjhkSip: {
    gender: "male",
    accent: "british",
    age: "middle_aged",
    traits: ["timid", "comic", "creature"],
    specializedKind: "creature",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\blizard\b/i] }],
  },
  hz7ZFEMXhx1UJqjRS5Mk: {
    gender: "male",
    accent: "british",
    age: "old",
    traits: ["aloof", "calm", "comic", "creature"],
    specializedKind: "creature",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\bcaterpillar\b/i] }],
  },
  qAjk3Kxe2dKccHoUaN1B: {
    gender: "male",
    accent: "british",
    age: "old",
    traits: ["pompous", "authoritative", "comic", "creature"],
    specializedKind: "creature",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\bdodo\b/i] }],
  },
  nBtO9gHSfXXIN8Cjh3oG: {
    gender: "female",
    accent: "british",
    age: "young",
    traits: ["timid", "playful", "creature"],
    specializedKind: "creature",
    namesakeHints: [{ novelIds: ["alice-wonderland"], charPatterns: [/\bmouse\b/i, /\bdormouse\b/i] }],
  },
};

export function normalizeElevenLabsVoice(
  voice: ElevenLabsLibraryVoice,
): NormalizedVoiceProfile {
  const labels = voice.labels || {};
  const rawUseCase = (labels.use_case || voice.use_case || "").toLowerCase();
  const rawDescriptive = (labels.descriptive || voice.descriptive || "").toLowerCase();
  const desc = `${voice.name || ""} ${voice.description || ""} ${rawDescriptive} ${rawUseCase}`.toLowerCase();
  const override = KNOWN_VOICE_OVERRIDES[voice.voice_id] || {};

  // Language
  const language = (labels.language || voice.language || "en").toLowerCase();

  // Gender
  let gender: VoiceGender = override.gender || "neutral";
  if (!override.gender) {
    const rawGender = (labels.gender || voice.gender || "").toLowerCase();
    if (rawGender === "male" || rawGender === "female" || rawGender === "neutral") {
      gender = rawGender;
    } else if (
      /\b(female|woman|lady|girl|actress|sister|mother|queen|princess|duchess|she|her)\b/.test(
        desc,
      )
    ) {
      gender = "female";
    } else if (
      /\b(male|man|gentleman|boy|king|prince|sir|mr\b|he|his|father|brother)\b/.test(
        desc,
      )
    ) {
      gender = "male";
    }
  }

  // Accent — check explicit accent field FIRST before scanning descriptions!
  let accent: VoiceAccent = override.accent || "neutral";
  if (!override.accent) {
    const rawAccent = (labels.accent || voice.accent || "").toLowerCase();
    if (rawAccent.includes("russian") || rawAccent.includes("moscow") || rawAccent.includes("slavic") || rawAccent.includes("polish") || rawAccent.includes("eastern")) {
      accent = "russian";
    } else if (rawAccent.includes("french") || rawAccent.includes("paris")) {
      accent = "french";
    } else if (rawAccent.includes("german") || rawAccent.includes("austrian") || rawAccent.includes("swiss")) {
      accent = "german";
    } else if (rawAccent.includes("spanish") || rawAccent.includes("castilian") || rawAccent.includes("latin")) {
      accent = "spanish";
    } else if (rawAccent.includes("italian")) {
      accent = "italian";
    } else if (rawAccent.includes("irish")) {
      accent = "irish";
    } else if (rawAccent.includes("scottish")) {
      accent = "scottish";
    } else if (rawAccent.includes("indian") || rawAccent.includes("hindi")) {
      accent = "indian";
    } else if (rawAccent.includes("african") || rawAccent.includes("nigerian") || rawAccent.includes("south african")) {
      accent = "african";
    } else if (rawAccent.includes("british") || rawAccent.includes("rp") || rawAccent.includes("cockney")) {
      accent = "british";
    } else if (rawAccent.includes("australian")) {
      accent = "australian";
    } else if (rawAccent.includes("american") || rawAccent.includes("us")) {
      accent = "american";
    } else if (/\b(russian|slavic|eastern european)\b/.test(desc)) {
      accent = "russian";
    } else if (/\b(french|parisian)\b/.test(desc)) {
      accent = "french";
    } else if (/\b(german|austrian|bavarian)\b/.test(desc)) {
      accent = "german";
    } else if (/\b(spanish|castilian)\b/.test(desc)) {
      accent = "spanish";
    } else if (/\b(italian)\b/.test(desc)) {
      accent = "italian";
    } else if (/\b(irish|dublin)\b/.test(desc)) {
      accent = "irish";
    } else if (/\b(scottish|highland)\b/.test(desc)) {
      accent = "scottish";
    } else if (/\b(indian|bollywood)\b/.test(desc)) {
      accent = "indian";
    } else if (/\b(british|regency|england|englishman|english lady|english gentleman|oxford|rp)\b/.test(desc)) {
      accent = "british";
    } else if (/\baustralian\b/.test(desc)) {
      accent = "australian";
    } else if (/\bamerican\b/.test(desc)) {
      accent = "american";
    }
  }

  // Age
  let age: VoiceAge = override.age || "middle_aged";
  if (!override.age) {
    const rawAge = (labels.age || voice.age || "").toLowerCase();
    if (rawAge === "young" || /\b(young|youth|boy|girl|teen|17|18|20s|millennial)\b/.test(desc)) {
      age = "young";
    } else if (rawAge === "old" || /\b(old|elder|elderly|grandpa|grandma|grandfather|grandmother|aged|senior|veteran|haggard)\b/.test(desc)) {
      age = "old";
    }
  }

  const traits = new Set<VoiceTrait>(override.traits || []);
  if (
    rawUseCase === "narrative_story" ||
    rawUseCase === "audiobook" ||
    /\b(narrat|storytell|audiobook|fiction|literary)\b/.test(desc)
  ) {
    traits.add("narrator");
  }
  if (/\b(authoritat|dominant|firm|strong|broadcaster|command|loud|baritone|deep)\b/.test(desc)) {
    traits.add("authoritative");
  }
  if (/\b(villain|cocky|smug|wicked|trickster|unsettling|merciless|aggressive|condescending|sinister|menacing|evil|dark)\b/.test(desc)) {
    traits.add("villain");
  }
  if (/\b(warrior|fierce|rough|gritty|raspy|gravelly|rugged|charge|battle)\b/.test(desc)) {
    traits.add("warrior");
  }
  if (/\b(wise|mentor|sage|knowledgeable|educator|informative|philosoph|professor|scholarly)\b/.test(desc)) {
    traits.add("wise");
  }
  if (/\b(grumpy|unamused|shrill|volatile|harsh|suspicious|haggard|gruff|cynical|sarcastic)\b/.test(desc)) {
    traits.add("grumpy");
  }
  if (/\b(pompous|obsequious|pedantic|boisterous|snobbish|aristocratic|posh)\b/.test(desc)) {
    traits.add("pompous");
  }
  if (/\b(charming|smooth|charismatic|wily|classy|trustworthy|captivating|suave|silky)\b/.test(desc)) {
    traits.add("charming");
  }
  if (/\b(zany|quirky|cheeky|prankster|frenzied|mischievous|whiny|goofy|wacky|comedic|funny)\b/.test(desc)) {
    traits.add("comic");
  }
  if (/\b(timid|shaky|nervous|panicked|shy|feeble|squeak|anxious|soft-spoken)\b/.test(desc)) {
    traits.add("timid");
  }
  if (/\b(sweet|innocent|kind|cute|gentle|soft|comforting|tender|delicate)\b/.test(desc)) {
    traits.add("sweet");
    traits.add("gentle");
  }
  if (/\b(regal|refined|elegant|velvety|polished|noble|classy|sophisticated|poised|theatrical)\b/.test(desc)) {
    traits.add("regal");
  }
  if (/\b(bold|confident|magnetic|sassy|strong-willed|brash|assertive|fierce)\b/.test(desc)) {
    traits.add("bold");
  }
  if (/\b(aloof|reserved|detached|haughty|flat affect|dazed|melanchol|brooding|mysterious|somber)\b/.test(desc)) {
    traits.add("aloof");
  }
  if (/\b(bookish|educator|documentary|explanatory|factual|neutral|articulate|intellectual|clear)\b/.test(desc)) {
    traits.add("bookish");
  }
  if (/\b(playful|enthusiast|sunny|upbeat|happy|friendly|cheerful|bright|lively)\b/.test(desc)) {
    traits.add("playful");
  }
  if (/\b(calm|soothing|relaxed|steady|measured|meditative|intimate|serene)\b/.test(desc)) {
    traits.add("calm");
  }
  if (/\b(warm|reassuring|friendly|comforting|down-to-earth|inviting|rich)\b/.test(desc)) {
    traits.add("warm");
  }
  if (/\b(formal|professional|broadcast|eloquent|classic)\b/.test(desc)) {
    traits.add("formal");
  }
  if (/\b(energetic|hyped|lively|dynamic|expressive)\b/.test(desc)) {
    traits.add("energetic");
  }

  // Dynamically detect specialized / cartoon / creature / gimmick voices from the public library
  let specializedKind: SpecializedVoiceKind = override.specializedKind || "none";
  if (specializedKind === "none") {
    if (
      /\b(goblin|monster|creature|ogre|troll|orc|demon|dragon|alien|robot|droid|lizard|mouse|frog|rat|cartoon|anime|squeak|chipmunk|elf|imp|gremlin|pirate|santa)\b/.test(
        desc,
      )
    ) {
      specializedKind = "creature";
      traits.add("creature");
    } else if (
      /\b(witch|crone|hag|wicked old)\b/.test(desc)
    ) {
      specializedKind = "crone";
    } else if (
      /\b(drunk|haggard|raspy old beggar)\b/.test(desc)
    ) {
      specializedKind = "haggard";
    } else if (
      /\b(villain|evil mastermind|supervillain|sinister laugh|menacing villain|cocky villain)\b/.test(
        desc,
      )
    ) {
      specializedKind = "villain";
    } else if (
      /\b(clown|jester|goofy|wacky|zany|comedic cartoon|buffoon)\b/.test(desc)
    ) {
      specializedKind = "comic";
    }
  }

  const isSocialMediaStyle =
    rawUseCase === "social_media" ||
    rawUseCase === "advertisement" ||
    rawUseCase === "entertainment_tv" ||
    /\b(reels|shorts|tiktok|youtube|influencer|podcast host|commercial|promo|hype|sales|marketing|customer support|ivr|phone agent|ai assistant)\b/.test(
      desc,
    );

  const isAsmrOrGimmick =
    /\b(asmr|whisper|murmur|seductive|sultry|flirty|bedroom|hypnosis|meditation guide|sleep story|nsfw|baby voice|toddler)\b/.test(
      desc,
    );

  const clones = Number(voice.cloned_by_count || 0);
  const popularityBonus = clones > 0 ? Math.min(8, Math.log10(clones + 1) * 2.2) : 0;

  return {
    voiceId: voice.voice_id,
    name: voice.name,
    category: voice.category || "unknown",
    useCase: rawUseCase,
    language,
    gender,
    accent,
    age,
    traits,
    specializedKind,
    isSocialMediaStyle,
    isAsmrOrGimmick,
    isFeatured: Boolean(voice.featured),
    popularityBonus,
    namesakeHints: override.namesakeHints || [],
  };
}

type NovelCulture =
  | "russian"
  | "british"
  | "american"
  | "french"
  | "german"
  | "spanish"
  | "irish"
  | "indian"
  | "classical"
  | "european";

const NOVEL_CULTURE_MAP: Record<string, NovelCulture> = {
  // Russian
  "crime-punishment": "russian",
  "the-brothers-karamazov": "russian",
  "the-idiot": "russian",
  "war-and-peace": "russian",
  resurrection: "russian",
  "a-confession": "russian",
  "hadji-murad": "russian",
  "what-is-art": "russian",
  "tolstoy-biography": "russian",
  "a-calendar-of-wisdom": "russian",

  // British / Regency / Victorian / Shakespeare / Tolkien
  "pride-prejudice": "british",
  emma: "british",
  "sense-and-sensibility": "british",
  persuasion: "british",
  "mansfield-park": "british",
  "jane-eyre": "british",
  "wuthering-heights": "british",
  "great-expectations": "british",
  "a-tale-of-two-cities": "british",
  "alice-wonderland": "british",
  "1984": "british",
  "animal-farm": "british",
  "the-screwtape-letters": "british",
  island: "british",
  "brave-new-world": "british",
  "origin-of-species": "british",
  hamlet: "british",
  "king-lear": "british",
  "romeo-juliet": "british",
  "the-tempest": "british",
  "lord-of-the-rings": "british",
  "robinson-crusoe": "british",
  "mrs-dalloway": "british",
  "to-the-lighthouse": "british",
  "the-waste-land": "british",
  "harry-potter-philosophers-stone": "british",
  "harry-potter-chamber-of-secrets": "british",
  "harry-potter-prisoner-of-azkaban": "british",
  "harry-potter-goblet-of-fire": "british",
  "harry-potter-order-of-the-phoenix": "british",
  "harry-potter-half-blood-prince": "british",
  "harry-potter-deathly-hallows": "british",
  "hitchhikers-guide-to-the-galaxy": "british",
  "doctor-faustus": "british",
  "the-invisible-man": "british",
  "paradise-lost": "british",
  "jekyll-and-hyde": "british",
  "just-so-stories": "british",
  "the-man-who-would-be-king": "british",
  "poems-of-rudyard-kipling": "british",

  // Irish
  "the-dead": "irish",
  "gullivers-travels": "irish",
  "ulysses": "irish",

  // American
  "my-life-with-the-walter-boys": "american",
  "great-gatsby": "american",
  "the-sun-also-rises": "american",
  "huckleberry-finn": "american",
  "moby-dick": "american",
  "essays-of-mark-twain": "american",
  "collected-short-stories-mark-twain": "american",
  "atlas-shrugged": "american",
  "gravity-rainbow": "american",
  "parable-of-the-sower": "american",
  "autobiography-of-benjamin-franklin": "american",
  "caged-bird-sings": "american",
  "wherever-you-go": "american",
  "problem-solving-group-therapy": "american",
  "a-chosen-faith": "american",
  "incomplete-nature": "american",
  "godel-escher-bach": "american",
  "surfaces-and-essences": "american",
  "synergistic-selection": "american",
  "nonviolent-communication": "american",
  "theory-and-practice-of-group-psychotherapy": "american",
  "how-to-win-friends-and-influence-people": "american",
  "the-hero-with-a-thousand-faces": "american",
  "leaves-of-grass": "american",
  "poems-of-emily-dickinson": "american",
  "maps-of-meaning": "american",
  "infinite-jest": "american",
  "invisible-man": "american",
  "the-bell-jar": "american",
  "a-wrinkle-in-time": "american",
  "the-myth-of-normal": "american",
  "the-symbolic-and-the-real": "american",
  ubik: "american",
  "assimilative-memory": "american",
  "the-sound-and-the-fury": "american",
  "as-i-lay-dying": "american",
  "captains-courageous": "american",
  "streams-in-the-desert": "american",
  "the-catcher-in-the-rye": "american",
  "to-kill-a-mockingbird": "american",
  "the-grapes-of-wrath": "american",

  // French
  candide: "french",
  "lost-time": "french",
  "the-stranger": "french",
  "madame-bovary": "french",
  "sentimental-education": "french",
  "the-social-contract": "french",
  "the-second-sex": "french",
  "a-room-of-ones-own": "british",
  "if-this-is-a-man": "european",
  "the-diary-of-a-young-girl": "european",
  "the-histories": "classical",
  "history-of-the-peloponnesian-war": "classical",
  "the-analects": "classical",
  "the-oresteia": "classical",
  "medea": "classical",
  "antigone": "classical",
  "politics": "classical",
  "the-dhammapada": "indian",
  "julius-caesar": "british",
  "the-gulag-archipelago": "russian",
  "vanity-fair": "british",
  "tess-of-the-durbervilles": "british",
  "pere-goriot": "french",
  "the-charterhouse-of-parma": "european",
  "buddenbrooks": "german",
  "sons-and-lovers": "british",
  "nostromo": "british",
  "for-whom-the-bell-tolls": "spanish",
  "a-farewell-to-arms": "american",
  "east-of-eden": "american",
  "of-mice-and-men": "american",
  "the-age-of-innocence": "american",
  "the-little-prince": "french",

  "the-merchant-of-venice": "british",
  "name-of-the-rose": "european",
  "the-man-without-qualities": "german",
  "berlin-alexanderplatz": "german",
  "waiting-for-godot": "european",

  "molloy": "european",
  "under-the-volcano": "british",
  "pale-fire": "american",
  "the-good-soldier": "british",
  "jude-the-obscure": "british",

  "in-cold-blood": "american",
  "silent-spring": "american",
  "the-history-of-the-decline-and-fall-of-the-roman-empire": "british",
  "the-varieties-of-religious-experience": "american",
  "a-brief-history-of-time": "british",

  "germinal": "french",
  "the-hunchback-of-notre-dame": "french",
  "the-three-musketeers": "french",
  "oliver-twist": "british",
  "a-christmas-carol": "british",

  "the-awakening": "american",
  "my-antonia": "american",
  "native-son": "american",
  "go-tell-it-on-the-mountain": "american",
  "song-of-solomon": "american",

  "on-the-road": "american",
  "a-clockwork-orange": "british",
  "one-flew-over-the-cuckoos-nest": "american",
  "all-quiet-on-the-western-front": "german",
  "darkness-at-noon": "european",

  "much-ado-about-nothing": "british",
  "as-you-like-it": "british",

  "the-lion-the-witch-and-the-wardrobe": "british",
  "the-road-to-serfdom": "european",
  "blood-meridian": "american",
  "the-handmaids-tale": "american",
  "philosophical-investigations": "german",
  "a-theory-of-justice": "american",

  "dream-of-the-red-chamber": "classical",
  "the-mahabharata": "indian",
  "the-ramayana": "indian",
  "beowulf": "british",
  "the-shahnameh": "classical",

  "ethics": "european",
  "meditations-on-first-philosophy": "french",
  "an-enquiry-concerning-human-understanding": "british",
  "being-and-time": "german",
  "the-federalist-papers": "american",
  "the-souls-of-black-folk": "american",
  "the-autobiography-of-malcolm-x": "american",

  "henry-iv-part-1": "british",
  "henry-v": "british",

  "the-savage-detectives": "spanish",
  "the-remains-of-the-day": "british",
  "never-let-me-go": "british",
  "atonement": "british",
  "rebecca": "british",
  "brideshead-revisited": "british",
  "the-secret-history": "american",

  "the-confessions-of-jean-jacques-rousseau": "french",
  "doctor-zhivago": "russian",
  "the-leopard": "european",
  "charlottes-web": "american",
  "2666": "spanish",
  "the-unbearable-lightness-of-being": "european",
  "love-in-the-time-of-cholera": "spanish",

  "speak-memory": "russian",
  "foundation": "american",
  "the-dispossessed": "american",
  "neuromancer": "american",
  "childhoods-end": "british",
  "solaris": "european",

  "the-elements-of-style": "american",
  "the-dream-of-a-ridiculous-man": "russian",
  "the-rebel": "french",
  "eichmann-in-jerusalem": "german",
  "the-human-condition": "german",

  "the-winters-tale": "british",
  "measure-for-measure": "british",
  "the-taming-of-the-shrew": "british",

  "richard-ii": "british",
  "henry-iv-part-2": "british",
  "troilus-and-cressida": "british",

  "richard-iii": "british",
  "antony-and-cleopatra": "british",
  "coriolanus": "british",

  "cymbeline": "british",
  "the-comedy-of-errors": "british",
  "loves-labours-lost": "british",

  "titus-andronicus": "british",
  "timon-of-athens": "british",
  "pericles-prince-of-tyre": "british",

  "the-merry-wives-of-windsor": "british",
  "king-john": "british",
  "alls-well-that-ends-well": "british",

  "venus-and-adonis": "british",
  "the-rape-of-lucrece": "british",

  "little-dorrit": "british",
  "hard-times": "british",
  "our-mutual-friend": "british",
  "the-pickwick-papers": "british",
  "nicholas-nickleby": "british",

  "the-cossacks": "russian",
  "the-house-of-the-dead": "russian",
  "the-kingdom-of-god-is-within-you": "russian",
  "poor-folk": "russian",
  "the-gambler": "russian",

  "in-our-time": "american",
  "men-without-women": "american",
  "in-the-penal-colony": "german",
  "amerika": "german",
  "a-hunger-artist": "german",

  "dombey-and-son": "british",
  "martin-chuzzlewit": "british",
  "the-old-curiosity-shop": "british",
  "the-double": "russian",
  "the-judgment": "german",

  "barnaby-rudge": "british",
  "the-mystery-of-edwin-drood": "british",
  "sketches-by-boz": "british",
  "the-second-common-reader": "british",

  "father-sergius": "russian",
  "what-i-believe": "russian",
  "the-fruits-of-enlightenment": "russian",
  "a-writers-diary": "russian",
  "winter-notes-on-summer-impressions": "russian",

  "letter-to-his-father": "german",
  "a-country-doctor": "german",
  "letters-to-milena": "german",
  "the-great-wall-of-china": "german",
  "the-common-reader": "british",
  "moments-of-being": "british",

  "white-nights": "russian",
  "humiliated-and-insulted": "russian",
  "the-eternal-husband": "russian",
  "the-adolescent": "russian",
  "a-gentle-creature": "russian",

  "american-notes": "british",
  "pictures-from-italy": "british",
  "mosquitoes": "american",
  "contemplation": "german",

  "the-chimes": "british",
  "the-cricket-on-the-hearth": "british",
  "the-haunted-man-and-the-ghosts-bargain": "british",
  "the-battle-of-life": "british",
  "a-childs-history-of-england": "british",

  "netochka-nezvanova": "russian",
  "the-village-of-stepanchikovo": "russian",
  "uncles-dream": "russian",
  "the-stoker": "german",

  "cosmos": "american",
  "the-art-of-loving": "german",
  "escape-from-freedom": "german",
  "the-denial-of-death": "american",

  "zen-and-the-art-of-motorcycle-maintenance": "american",
  "mere-christianity": "british",
  "guns-germs-and-steel": "american",
  "sapiens-a-brief-history-of-humankind": "european",

  "the-war-of-the-worlds": "british",
  "twenty-thousand-leagues-under-the-sea": "french",
  "around-the-world-in-eighty-days": "british",
  "a-dolls-house": "european",
  "cyrano-de-bergerac": "french",

  "the-cherry-orchard": "russian",
  "uncle-vanya": "russian",
  "the-seagull": "russian",
  "the-importance-of-being-earnest": "british",

  // German / Swiss / Austrian
  "grimms-fairy-tales": "german",
  steppenwolf: "german",
  "the-glass-bead-game": "german",
  demian: "german",
  "the-magic-mountain": "german",
  "death-in-venice": "german",
  "the-trial": "german",
  "the-castle": "german",
  "thus-spoke-zarathustra": "german",
  "das-kapital": "german",
  synchronicity: "german",
  "economy-and-society": "german",
  "the-drama-of-the-gifted-child": "german",
  "the-body-never-lies": "german",
  faust: "german",
  "critique-of-pure-reason": "german",
  "interpretation-of-dreams": "german",
  "catch-22": "american",
  "dead-souls": "russian",

  // Spanish & Latin American
  "don-quixote": "spanish",
  ficciones: "spanish",
  "el-aleph": "spanish",

  // Indian / Eastern spiritual
  "bhagavad-gita": "indian",
  "the-upanishads": "indian",
  siddhartha: "indian",
  "the-jungle-book": "indian",
  "the-second-jungle-book": "indian",
  kim: "indian",

  // Ancient / Biblical / Classical
  genesis: "classical",
  ecclesiastes: "classical",
  job: "classical",
  gilgamesh: "classical",
  "the-odyssey": "classical",
  "the-republic": "classical",
  laches: "classical",
  "nicomachean-ethics": "classical",
  meditations: "classical",
  "aesop-fables": "classical",
  "romance-of-the-three-kingdoms": "classical",
  "the-courage-to-be-disliked": "classical",
  metamorphoses: "classical",
  "divine-comedy": "classical",
  "oedipus-rex": "classical",

  // Nordic / European
  "andersen-fairy-tales": "european",
  "all-the-light-we-cannot-see": "european",
  "the-death-of-the-beautiful-deer": "european",
  "how-i-came-to-know-fish": "european",
  "sophies-world": "european",
  "the-decameron": "european",
  "unfuk-yourself": "american",
  "rumi": "classical",
  "the-addiction-manifesto": "american",
  "the-story-of-my-life": "american",
  "the-open-society-and-its-enemies": "european",
  "knowing-the-score": "british",
  "the-archetypes-and-the-collective-unconscious": "german",
  "hackers-and-painters": "american",
  "tao-te-ching": "classical",
  "modern-man-in-search-of-a-soul": "german",
  "the-metamorphosis": "german",
  "notes-from-underground": "russian",
  "the-fountainhead": "american",
  "protestant-ethic-spirit-of-capitalism": "german",
  "canterbury-tales": "british",
  "master-and-margarita": "russian",
  "wind-in-the-willows": "british",
  "call-of-the-wild": "american",
  "northanger-abbey": "british",
  "anna-karenina": "russian",
  "david-copperfield": "british",
  "portrait-of-the-artist": "irish",
  "walden": "american",
  "beyond-good-and-evil": "german",
  "midsummer-nights-dream": "british",
  "othello": "british",
  "macbeth": "british",
  "absalom-absalom": "american",
  "les-miserables": "french",
  "the-iliad": "classical",
  "frankenstein": "british",
  "parable-of-the-talents": "american",
  "complete-fairy-tales-wilde": "irish",
  "beloved": "american",
  "dune": "american",
  "fahrenheit-451": "american",
  "one-hundred-years-of-solitude": "spanish",
  "slaughterhouse-five": "american",
  "the-grasshopper": "american",
  "old-man-and-the-sea": "spanish",
  "death-of-ivan-ilyich": "russian",
  "picture-of-dorian-gray": "british",
  "time-machine": "british",
  "we-zamyatin": "russian",
  "symposium-plato": "classical",
  "consciousness-explained": "american",
  "villette": "british",
  "through-the-looking-glass": "british",
  "celestine-prophecy": "american",
  "middlemarch": "british",
  "the-aeneid": "classical",
  "one-thousand-and-one-nights": "classical",
  "heart-of-darkness": "british",
  "their-eyes-were-watching-god": "american",
  "origins-of-totalitarianism": "german",
  "structure-of-scientific-revolutions": "american",
  "mans-search-for-meaning": "german",
  "the-hobbit": "british",
  "night-elie-wiesel": "european",
  "invisible-cities": "european",
  "left-hand-of-darkness": "american",
  "myth-of-sisyphus": "french",
  "thinking-fast-and-slow": "american",
  "the-selfish-gene": "british",
  "crying-of-lot-49": "american",
  "white-noise": "american",
  "logic-of-scientific-discovery": "german",
  "homage-to-catalonia": "british",
  "wizard-of-earthsea": "american",
  "do-androids-dream-of-electric-sheep": "american",
  "memories-dreams-reflections": "german",
  "the-silmarillion": "british",
  "man-and-his-symbols": "german",
  "poverty-of-historicism": "german",
  "power-of-myth": "american",
  "restaurant-at-end-of-universe": "british",
  "flow-psychology-of-optimal-experience": "american",
  "origins-and-history-of-consciousness": "german",
  "the-body-keeps-the-score": "american",
  "finite-and-infinite-games": "american",
  "soul-of-a-new-machine": "american",
  "loves-executioner": "american",
  "the-power-of-now": "american",
  "in-the-realm-of-hungry-ghosts": "american",
  "atomic-habits": "american",
  "crucial-conversations": "american",
  "essays-montaigne": "french",
  "confessions-augustine": "classical",
  "wealth-of-nations": "british",
  "book-of-psalms": "classical",
  "scarlet-letter": "american",
  "the-prince": "european",
  "leviathan": "british",
  "demons-dostoevsky": "russian",
  "democracy-in-america": "french",
  "fathers-and-sons": "russian",
  "on-liberty": "british",
  "art-of-war": "classical",
  "count-of-monte-cristo": "french",
  "adventures-of-tom-sawyer": "american",
  "dracula": "british",
  "narrative-frederick-douglass": "american",
  "letters-from-a-stoic": "classical",
  "discourses-and-enchiridion": "classical",
  "treasure-island": "british",
  "imitation-of-christ": "european",
  "panchatantra": "classical",
  "the-prophet": "classical",
  "plain-tales-from-the-hills": "british",
  "journey-to-the-west": "classical",
  "fear-and-trembling": "european",
  "civilized-to-death": "american",
  "amusing-ourselves-to-death": "american",
  "bleak-house": "british",
  "the-red-and-the-black": "french",
  "tristram-shandy": "british",
  "gargantua-and-pantagruel": "french",
  "the-tale-of-genji": "classical",
  "things-fall-apart": "classical",
  "shakespeares-sonnets": "british",
  "twelfth-night": "british",
  "lord-of-the-flies": "british",
  "a-passage-to-india": "indian",
  "the-plague": "french",
  "the-tin-drum": "german",
  "midnights-children": "indian",
  "pedro-paramo": "spanish",
  "the-portrait-of-a-lady": "american",
  "the-education-of-henry-adams": "american",
  "creative-evolution": "french",
  "the-poisonwood-bible": "american",
  "history-of-the-american-frontier": "american",
  "collected-poems-of-robert-frost": "american",
  "uncle-toms-cabin": "american",
  "gone-with-the-wind": "american",
  "henderson-the-rain-king": "american",
  "the-problems-of-philosophy": "british",
  "the-world-crisis": "british",
  "the-adventures-of-sherlock-holmes": "british",
  "a-room-with-a-view": "british",
  "the-yellow-wallpaper": "american",
  "little-women": "american",
  "the-legend-of-sleepy-hollow": "american",
  "the-blue-castle": "american",
  "a-modest-proposal": "irish",
  "the-enchiridion": "classical",
  "lysistrata": "classical",
  "the-everlasting": "british",
  "the-tainted-cup": "british",
  "someone-you-can-build-a-nest-in": "american",
  "a-desolation-called-peace": "american",
  "network-effect": "american",
  "foundation-and-empire": "american",
  "second-foundation": "american",
  "foundations-edge": "american",
  "foundation-and-earth": "american",
  "prelude-to-foundation": "american",
  "forward-the-foundation": "american",
  "the-conquest-of-happiness": "british",
  "exhalation": "american",
  "three-moments-of-an-explosion": "british",
  "hugo-and-nebula-masters": "american",
  "the-color-purple": "american",
};

function inferNovelCulture(
  novelId: string,
  metadata?: Partial<NovelMetadata>,
): NovelCulture {
  if (NOVEL_CULTURE_MAP[novelId]) return NOVEL_CULTURE_MAP[novelId];
  const blob = `${metadata?.author || ""} ${metadata?.title || ""} ${metadata?.description || ""}`.toLowerCase();
  if (/(dostoevsky|tolstoy|chekhov|gogol|turgenev|russia|moscow|petersburg)/.test(blob)) {
    return "russian";
  }
  if (/(austen|dickens|shakespeare|bronte|brontë|orwell|carroll|tolkien|joyce|swift|huxley|darwin|lewis|england|london|british)/.test(blob)) {
    return "british";
  }
  if (/(twain|fitzgerald|hemingway|melville|pynchon|butler|rand|america|mississippi|new york)/.test(blob)) {
    return "american";
  }
  if (/(cervantes|borges|cortazar|marquez|argentin|buenos aires|spain|spanish|madrid|la mancha)/.test(blob)) {
    return "spanish";
  }
  if (/(plato|aristotle|homer|marcus aurelius|bible|gita|gilgamesh|aesop|hesse|buddha|ancient)/.test(blob)) {
    return "classical";
  }
  return "european";
}

function inferCharacterGender(charId: string, char: Partial<Character>): VoiceGender {
  if (char.gender === "male" || char.gender === "female") return char.gender;

  const nameAndId = `${charId} ${char.name || ""}`.toLowerCase();
  if (charId === "narrator") return "male";
  if (/\b(ariel)\b/.test(nameAndId)) return "neutral";

  const text = `${nameAndId} ${(char.description || "").split(".")[0] || ""}`.toLowerCase();

  const femaleHits = (
    text.match(
      /\b(she|her|hers|woman|lady|girl|queen|princess|duchess|countess|baroness|mother|mama|mom|daughter|sister|aunt|wife|widow|maiden|bride|miss|mrs|ms|madame|mademoiselle|dame|goddess|witch|nymph|governess|maid|nurse|abbess|heroine|hen|goose|vixen)\b/g,
    ) || []
  ).length;
  const maleHits = (
    text.match(
      /\b(he|him|his|man|gentleman|boy|king|prince|duke|count|baron|lord|father|papa|son|brother|uncle|husband|mr|sir|captain|general|colonel|major|doctor|dr|professor|priest|monk|friar|bishop|rabbi|prophet|knight|warrior|soldier|sailor|shepherd|merchant|judge|magistrate|emperor|tsar|god|hero|rooster|bull|lion)\b/g,
    ) || []
  ).length;

  if (femaleHits > maleHits) return "female";
  if (maleHits > femaleHits) return "male";
  return "neutral";
}

function inferCharacterAge(charId: string, char: Partial<Character>): VoiceAge {
  const nameAndId = `${charId} ${char.name || ""}`.toLowerCase();
  // Use only the first sentence of description so mentions of other characters ("daughter of old Polonius", "mother of young Hamlet") don't invert age!
  const leadDesc = ((char.description || "").split(/(?<=[.!?])\s+/)[0] || "").toLowerCase();

  // High-priority canonical name cues
  if (
    /\b(ophelia|juliet|romeo|miranda|ferdinand|ariel|huck|huckleberry|tom sawyer|pip|alice|candide|siddhartha|frodo|samwise|pippin|merry|natasha|sonya|lydia|mary|kitty|marianne|fanny|jane eyre|lauren|elizabeth|raskolnikov|telemachus|cordelia|edgar|desdemona|perdita|ben rogers|young man|young woman|boy|girl)\b/.test(
      nameAndId,
    )
  ) {
    return "young";
  }

  if (
    /\b(king lear|lear|prospero|polonius|nestor|tiresias|abraham|noah|moses|gandalf|saruman|bilbo|preacher|ecclesiastes|marcus aurelius|socrates|aristotle|darwin|marx|jung|twain|tolstoy|quixote|old man|old woman|grandfather|grandmother|elder|patriarch|matriarch|ghost|charrington|aunt|uncle|friar|gonzalo|gloucester|kent|paine|wilhelm|marmeladov|alyona|zossima|fyodor)\b/.test(
      nameAndId,
    )
  ) {
    return "old";
  }

  if (
    /\b(gertrude|claudius|odysseus|penelope|winston|o'brien|obrien|big brother|parsons|goldstein|gatsby|tom buchanan|darcy|knightley|ahab|ishmael|jim|myrtle|wolfsheim|alonso|antonio|sebastian|porfiry|svidrigailov|katerina|karamazov|ivan|dmitri|pierre|andrei)\b/.test(
      nameAndId,
    )
  ) {
    return "middle_aged";
  }

  // Fallback to lead description sentence (avoiding possessive references to other people like "of old..." or hyphenated ages like "nineteen-year-old")
  const cleanedLead = leadDesc
    .replace(/\b(daughter|son|wife|husband|mother|father|sister|brother|friend|servant|companion)\s+of\s+[^,.;]+/g, "")
    .replace(/\b(her|his|their)\s+(old|elderly|aged|young|youthful)\s+(father|mother|son|daughter|brother|sister|king|queen|master|husband|wife)\b/g, "")
    .replace(/\b(?:\w+|\d+)-years?-old\b|\b(?:\w+|\d+)\s+years?\s+old\b/g, "");

  if (
    /\b(old|elder|elderly|aged|ancient|grandfather|grandmother|patriarch|matriarch|crone|hag|white-haired|gray-haired|grey-haired|veteran|retired|weathered|sage|elderly)\b/.test(
      cleanedLead,
    )
  ) {
    return "old";
  }

  if (
    /\b(young|youth|youthful|boy|girl|child|kid|teen|teenage|adolescent|maiden|student|apprentice|lad|lass|schoolboy|schoolgirl|orphan|debutante|flapper|in her (teens|twenties)|in his (teens|twenties))\b/.test(
      cleanedLead,
    )
  ) {
    return "young";
  }

  return "middle_aged";
}

function inferCharacterTraits(
  charId: string,
  char: Partial<Character>,
  novelCulture: NovelCulture,
): {
  traits: Set<VoiceTrait>;
  isAnimalOrCreature: boolean;
  isComicRole: boolean;
  isVillainRole: boolean;
  isHaggardRole: boolean;
  isCroneRole: boolean;
  isFormalLiterary: boolean;
} {
  const nameAndId = `${charId} ${char.name || ""}`.toLowerCase();
  const leadDesc = ((char.description || "").split(/(?<=[.!?])\s+/)[0] || "").toLowerCase();
  const fullText = `${nameAndId} ${char.description || ""} ${char.personality || ""} ${char.tone || ""}`.toLowerCase();
  const traits = new Set<VoiceTrait>();

  if (
    charId === "narrator" ||
    /\b(narrator|chronicler|storyteller|author|voice of|observer|essayist)\b/.test(leadDesc + " " + nameAndId)
  ) {
    traits.add("narrator");
    traits.add("warm");
  }
  if (
    /\b(king|queen|emperor|tsar|ruler|commander|general|captain|chief|leader|judge|magistrate|boss|big brother|dictator|master|director|lord|lady catherine|authority|authoritative|commanding|imperious|stern|telescreen|prospero|zeus|poseidon)\b/.test(
      fullText,
    )
  ) {
    traits.add("authoritative");
  }

  const isSympatheticCore = /\b(jim|huck|huckleberry|horatio|cordelia|ophelia|miranda|sonya|alyosha|myshkin|samwise|frodo|atticus|jean valjean|dignified.*loving|moral center|compassionate|gentle soul)\b/.test(
    nameAndId + " " + leadDesc + " " + (char.personality || "").toLowerCase(),
  );
  const villainSourceText = (
    nameAndId +
    " " +
    leadDesc +
    " " +
    (char.personality || "").toLowerCase().replace(/\b(than|against|oppos\w*|fighting|resisting)\s+[^,.;]+/g, "")
  );
  const isVillainRole =
    !isSympatheticCore &&
    /\b(villain|evil|cruel|schem|manipulat|deceit|treacher|tyrant|demon|devil|screwtape|sinister|wicked|cunning|ruthless|corrupt|antagonist|iago|claudius|edmund|sauron|saruman|gollum|napoleon|o'brien|obrien|wickham|heep|merciless|malicious|sly|svidrigailov|antinous|big brother|con man|swindler|fraud|polyphemus|antonio|sebastian)\b/.test(
      villainSourceText,
    );
  if (isVillainRole) {
    traits.add("villain");
  }

  if (
    /\b(warrior|soldier|knight|fighter|gladiator|captain|pirate|hunter|fierce|ferocious|brave|battle|combat|sword|spear|general|achilles|odysseus|gilgamesh|enkidu|aragorn|boromir|gimli|tybalt|macbeth|ahab|hadji murad|laertes|lion|bear|boar|pap finn)\b/.test(
      fullText,
    )
  ) {
    traits.add("warrior");
  }
  if (
    /\b(wise|sage|philosoph|mentor|teacher|scholar|professor|scientist|prophet|oracle|priest|monk|holy|spiritual|enlighten|psycholog|stoic|economist|socrates|plato|aristotle|gandalf|krishna|prospero|marcus|jung|pauli|zarathustra|zossima|buddha|counselor|advisor|gonzalo|horatio|charrington|wilhelm|rhine)\b/.test(
      fullText,
    )
  ) {
    traits.add("wise");
    traits.add("calm");
  }
  if (
    /\b(grumpy|cynic|bitter|irritable|cranky|miser|grudge|sour|cantankerous|suspicious|harsh|shrill|scold|nag|weary)\b/.test(
      fullText,
    )
  ) {
    traits.add("grumpy");
  }

  const isHaggardRole =
    /\b(drunk|drunken|alcoholic|haggard|beggar|pauper|destitute|broken drunk|marmeladov|semyon|pap finn)\b/.test(
      fullText,
    );
  if (isHaggardRole) {
    traits.add("haggard");
  }

  const isCroneRole =
    /\b(crone|hag|witch|shrill|scold|pawnbroker|alyona|duchess|stepmother|wicked queen|lady catherine|mrs\.?\s*gamp|miss havisham)\b/.test(
      nameAndId + " " + leadDesc,
    );

  if (
    /\b(pompous|pedantic|obsequious|pretentious|snob|vain|fop|bureaucr|official|clerk|clergyman|parson|polonius|collins|malvolio|squealer|pangloss|don quixote|boastful|self-important)\b/.test(
      fullText,
    )
  ) {
    traits.add("pompous");
  }
  if (
    /\b(charming|charismatic|witty|eloquent|suave|handsome|gallant|smooth|roguish|mercurial|silver-tongued|sociable|persuasive|clever|mercutio|gatsby|wickham|bingley|dashing)\b/.test(
      fullText,
    )
  ) {
    traits.add("charming");
  }

  const isComicRole =
    /\b(fool|jester|clown|comic|eccentric|absurd|zany|mad hatter|buffoon|trinculo|stephano|gravedigger|sancho|prankster|trickster)\b/.test(
      nameAndId + " " + leadDesc,
    );
  if (isComicRole) {
    traits.add("comic");
  }

  if (
    /\b(timid|shy|nervous|anxious|fearful|meek|humble|hesitant|frightened|coward|fragile|trembling)\b/.test(
      fullText,
    )
  ) {
    traits.add("timid");
  }
  if (
    /\b(sweet|innocent|kind|gentle|compassion|devoted|pure|tender|loving|caring|self-sacrificing|merciful|cordelia|ophelia|miranda|jane|sonya|alyosha|myshkin|jim|loyal|faithful|warm-hearted)\b/.test(
      fullText,
    )
  ) {
    traits.add("sweet");
    traits.add("gentle");
    traits.add("warm");
  }
  if (
    /\b(regal|noble|aristocrat|elegant|refined|dignified|graceful|royal|queen|princess|duchess|countess|lady|prince|duke|count|galadriel|elrond|arwen|penelope|portia|gertrude|athena)\b/.test(
      fullText,
    )
  ) {
    traits.add("regal");
  }
  if (
    /\b(bold|independent|spirited|strong-willed|defiant|rebel|confident|passionate|fiery|determined|outspoken|dagny|julia|elizabeth|emma|dunya|catherine|jane eyre|lauren|brett|circe)\b/.test(
      fullText,
    )
  ) {
    traits.add("bold");
  }
  if (
    /\b(aloof|reserved|stoic|brooding|melanchol|quiet|introspective|mysterious|detached|cold|proud|haughty|solitary|hamlet|darcy|heathcliff|rochester|haller|josef k|winston)\b/.test(
      fullText,
    )
  ) {
    traits.add("aloof");
  }
  if (
    /\b(bookish|intellectual|studious|academic|analytical|rational|thoughtful|contemplative|scholarly|writer|journalist|detective|inspector|investigator|lawyer|doctor|scientist|philologist|newspeak|syme)\b/.test(
      fullText,
    )
  ) {
    traits.add("bookish");
  }
  if (
    /\b(playful|cheerful|lively|flirtatious|jolly|merry|optimistic|enthusiastic|sunny|bright|pippin|merry|puck|ariel|lydia|bingley|tom sawyer|huck)\b/.test(
      fullText,
    )
  ) {
    traits.add("playful");
    traits.add("energetic");
  }

  // Only mark as animal/creature if the character's OWN name/id or primary noun is an animal/creature
  const isAnimalOrCreature =
    /\b(mouse|rat|rabbit|hare|cat|dog|hound|fox|wolf|lion|bear|frog|toad|bird|crow|raven|eagle|owl|dove|pigeon|hen|rooster|cock|goose|duck|swan|ant|grasshopper|bee|fly|spider|snake|serpent|tortoise|turtle|crab|fish|horse|donkey|ass|mule|ox|bull|cow|goat|sheep|lamb|pig|boar|hog|stag|deer|monkey|ape|lizard|caterpillar|dodo|dormouse|dragon|goblin|troll|ogre|caliban|gollum|cricket|gnat|bat|weasel|stork|crane|viper|jackdaw|lark|nightingale|sparrow|peacock|cuckoo|camel|elephant|panther|leopard|hyena|badger|hedgehog|squirrel|beaver|otter|seal|whale|moby)\b/.test(
      nameAndId,
    );

  if (isAnimalOrCreature) {
    traits.add("creature");
  }

  const isFormalLiterary =
    novelCulture === "classical" ||
    novelCulture === "british" ||
    novelCulture === "russian" ||
    novelCulture === "french" ||
    novelCulture === "german" ||
    novelCulture === "spanish" ||
    novelCulture === "irish" ||
    novelCulture === "indian" ||
    novelCulture === "european";

  return {
    traits,
    isAnimalOrCreature,
    isComicRole,
    isVillainRole,
    isHaggardRole,
    isCroneRole,
    isFormalLiterary,
  };
}

function scoreAccentForCulture(accent: VoiceAccent, culture: NovelCulture): number {
  switch (culture) {
    case "russian":
      if (accent === "russian") return 58;
      if (accent === "british") return 8;
      if (accent === "german") return 4;
      if (accent === "american") return 0;
      if (accent === "neutral") return 4;
      return -28;
    case "british":
      if (accent === "british") return 54;
      if (accent === "scottish" || accent === "irish") return 14;
      if (accent === "neutral") return 4;
      if (accent === "american") return -14;
      return -48;
    case "irish":
      if (accent === "irish") return 62;
      if (accent === "british" || accent === "scottish") return 16;
      if (accent === "neutral") return 2;
      return -42;
    case "american":
      if (accent === "american") return 54;
      if (accent === "neutral") return 4;
      if (accent === "british") return -16;
      return -48;
    case "french":
      if (accent === "french") return 62;
      if (accent === "british") return 16;
      if (accent === "neutral") return 6;
      if (accent === "american") return 4;
      return -38;
    case "german":
      if (accent === "german") return 60;
      if (accent === "british") return 20;
      if (accent === "neutral") return 8;
      if (accent === "american") return 6;
      return -42;
    case "spanish":
      if (accent === "spanish") return 62;
      if (accent === "italian") return 14;
      if (accent === "british") return 14;
      if (accent === "neutral") return 4;
      return -38;
    case "indian":
      if (accent === "indian") return 62;
      if (accent === "british") return 18;
      if (accent === "neutral") return 8;
      return -38;
    case "classical":
      if (accent === "british") return 38;
      if (accent === "american") return 22;
      if (accent === "italian" || accent === "irish" || accent === "scottish") return 14;
      if (accent === "neutral") return 14;
      return -34;
    case "european":
    default:
      if (accent === "british") return 28;
      if (accent === "french" || accent === "german" || accent === "italian") return 24;
      if (accent === "american") return 18;
      if (accent === "neutral") return 10;
      return -36;
  }
}

function scoreVoiceForCharacter(
  voice: NormalizedVoiceProfile,
  charId: string,
  char: Partial<Character>,
  novelId: string,
  novelCulture: NovelCulture,
  usageCountInNovel: number,
  globalUsageCount: number,
  totalNovelChars: number,
): number {
  let score = 0;

  // 1. Strongly prefer English-language voices for English literature text
  if (voice.language === "en") {
    score += 55;
  } else {
    score -= novelCulture === "russian" ? 45 : 130;
  }

  // 2. Exact namesake boost (voice was literally designed for this character!)
  const charTextForNamesake = `${charId} ${char.name || ""}`;
  let isExactNamesake = false;
  for (const hint of voice.namesakeHints) {
    const novelMatches = !hint.novelIds || hint.novelIds.includes(novelId);
    if (novelMatches && hint.charPatterns.some((rx) => rx.test(charTextForNamesake))) {
      score += 280;
      isExactNamesake = true;
    }
  }

  // 3. Strict gender matching
  const charGender = inferCharacterGender(charId, char);
  if (charGender === "male") {
    if (voice.gender === "male") score += 120;
    else if (voice.gender === "neutral") score += 10;
    else score -= 1000;
  } else if (charGender === "female") {
    if (voice.gender === "female") score += 120;
    else if (voice.gender === "neutral") score += 10;
    else score -= 1000;
  } else {
    if (voice.gender === "neutral") score += 90;
    else score += 25;
  }

  // 4. Cultural / accent match
  score += scoreAccentForCulture(voice.accent, novelCulture);

  // 5. Age match
  const charAge = inferCharacterAge(charId, char);
  if (voice.age === charAge) {
    score += 30;
  } else if (
    (charAge === "young" && voice.age === "old") ||
    (charAge === "old" && voice.age === "young")
  ) {
    score -= 42;
  } else {
    score += 4;
  }

  // 6. Personality / archetype traits
  const {
    traits: charTraits,
    isAnimalOrCreature,
    isComicRole,
    isVillainRole,
    isHaggardRole,
    isCroneRole,
    isFormalLiterary,
  } = inferCharacterTraits(charId, char, novelCulture);

  for (const trait of charTraits) {
    if (voice.traits.has(trait)) {
      if (trait === "narrator") score += 36;
      else if (trait === "villain" || trait === "warrior" || trait === "wise") score += 24;
      else if (trait === "creature" || trait === "comic") score += 22;
      else score += 15;
    }
  }

  // Strict guardrails for specialized character voices so they ONLY go to fitting archetypes
  if (!isExactNamesake) {
    if (voice.specializedKind === "creature" && !isAnimalOrCreature) {
      score -= 120;
    }
    if (voice.specializedKind === "comic" && !isComicRole && !isAnimalOrCreature) {
      score -= 95;
    }
    if (voice.specializedKind === "villain" && !isVillainRole) {
      score -= 70;
    }
    if (voice.specializedKind === "haggard" && !isHaggardRole) {
      score -= 90;
    }
    if (voice.specializedKind === "crone" && !isCroneRole) {
      score -= 80;
    }
  }

  // Keep ASMR / whisper / seductive / gimmick voices out of literary dialogue
  if (voice.isAsmrOrGimmick && !isExactNamesake) {
    score -= 95;
  }

  // Keep modern social-media / commercial / IVR voices away from literary characters
  if (voice.isSocialMediaStyle) {
    if (isFormalLiterary) {
      score -= charTraits.has("playful") || charTraits.has("energetic") ? 20 : 42;
    } else {
      score -= 18;
    }
  }

  // Literary use-case & Voice Library quality bonus
  if (!isExactNamesake) {
    if (voice.useCase === "narrative_story" || voice.useCase === "audiobook") {
      score += 18;
    } else if (voice.useCase === "characters_animation") {
      score += charId === "narrator" ? -12 : 12;
    } else if (voice.useCase === "conversational") {
      score += 6;
    }

    if (voice.category === "professional" || voice.category === "high_quality") {
      score += 10;
    } else if (voice.category === "premade") {
      score += 6;
    }

    if (voice.isFeatured) {
      score += 5;
    }
    score += voice.popularityBonus;
  }

  // Narrator quality boost for narrative/storyteller voices
  if (charId === "narrator") {
    if (voice.traits.has("narrator")) score += 38;
    if (voice.traits.has("warm") || voice.traits.has("calm")) score += 16;
    if (voice.specializedKind !== "none" || voice.isSocialMediaStyle || voice.isAsmrOrGimmick) {
      score -= 85;
    }
  }

  // 7. Intra-novel diversity penalty (strongly prevent duplicate voices within the same novel!)
  const intraWeight = char.isMain
    ? 95
    : totalNovelChars <= 20
      ? 72
      : totalNovelChars <= 50
        ? 58
        : 44;
  score -= usageCountInNovel * intraWeight;

  // 8. Cross-novel diversity penalty (keeps voices fresh across the entire 61-novel catalog)
  if (globalUsageCount > 0 && !isExactNamesake) {
    score -= Math.min(48, globalUsageCount * 12);
  }

  // 9. Tiny deterministic tie-breaker based on (novelId + charId + voiceId)
  let hash = 0;
  const seed = `${novelId}:${charId}:${voice.voiceId}`;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  score += (Math.abs(hash) % 100) * 0.04;

  return score;
}

export interface AutoAssignResult {
  assignments: Record<string, string>;
  newlyAssigned: Record<string, { voiceId: string; voiceName: string }>;
  preservedCount: number;
  assignedCount: number;
}

/**
 * Assigns the best-matching ElevenLabs voice from the provided library to every
 * unassigned character (and narrator if unassigned) in a novel, while strictly
 * preserving all existing valid ElevenLabs assignments.
 */
export function assignBestElevenLabsVoicesForNovel(params: {
  novelId: string;
  metadata?: Partial<NovelMetadata>;
  characters: Record<string, Partial<Character>>;
  existingAssignments: Record<string, string | undefined>;
  libraryVoices: ElevenLabsLibraryVoice[];
  includeNarrator?: boolean;
  globalUsageCounts?: Map<string, number>;
}): AutoAssignResult {
  const {
    novelId,
    metadata,
    characters,
    existingAssignments,
    libraryVoices,
    includeNarrator = true,
    globalUsageCounts,
  } = params;

  const validVoiceIds = new Set(libraryVoices.map((v) => v.voice_id));
  const normalizedVoices = libraryVoices.map(normalizeElevenLabsVoice);
  const voiceNameById = new Map(libraryVoices.map((v) => [v.voice_id, v.name]));

  const novelCulture = inferNovelCulture(novelId, metadata);

  const assignments: Record<string, string> = {};
  const newlyAssigned: Record<string, { voiceId: string; voiceName: string }> = {};
  const usageCounts = new Map<string, number>();

  let preservedCount = 0;

  const allEntries: Array<[string, Partial<Character>]> = Object.entries(characters);
  if (includeNarrator && !characters["narrator"]) {
    allEntries.unshift([
      "narrator",
      {
        id: "narrator",
        name: "Narrator",
        gender: "male",
        description: `The literary narrator for ${metadata?.title || novelId}.`,
        isMain: true,
      },
    ]);
  }

  // First pass: preserve all existing valid ElevenLabs voice assignments
  // (including public Voice Library IDs assigned directly that aren't in My Voices)
  const isValidElevenLabsId = (id: string) =>
    validVoiceIds.has(id) || /^[A-Za-z0-9]{15,}$/.test(id);

  const unassignedEntries: Array<[string, Partial<Character>]> = [];
  for (const [charId, char] of allEntries) {
    const existingId = existingAssignments[charId];
    if (existingId && isValidElevenLabsId(existingId)) {
      assignments[charId] = existingId;
      usageCounts.set(existingId, (usageCounts.get(existingId) || 0) + 1);
      if (globalUsageCounts) {
        globalUsageCounts.set(existingId, (globalUsageCounts.get(existingId) || 0) + 1);
      }
      preservedCount++;
    } else {
      unassignedEntries.push([charId, char]);
    }
  }

  // Sort unassigned so exact namesake characters, narrator, and main characters get first pick
  const hasNamesakeVoice = (charId: string, char: Partial<Character>): number => {
    const text = `${charId} ${char.name || ""}`;
    for (const voice of normalizedVoices) {
      for (const hint of voice.namesakeHints) {
        const novelMatches = !hint.novelIds || hint.novelIds.includes(novelId);
        if (novelMatches && hint.charPatterns.some((rx) => rx.test(text))) {
          return 1;
        }
      }
    }
    return 0;
  };

  unassignedEntries.sort(([idA, a], [idB, b]) => {
    const nsA = hasNamesakeVoice(idA, a);
    const nsB = hasNamesakeVoice(idB, b);
    if (nsA !== nsB) return nsB - nsA;
    if (idA === "narrator") return -1;
    if (idB === "narrator") return 1;
    const mainA = a.isMain ? 1 : 0;
    const mainB = b.isMain ? 1 : 0;
    if (mainA !== mainB) return mainB - mainA;
    const richA = (a.description?.length || 0) + (a.personality?.length || 0);
    const richB = (b.description?.length || 0) + (b.personality?.length || 0);
    if (richA !== richB) return richB - richA;
    return idA.localeCompare(idB);
  });

  const totalNovelChars = allEntries.length;

  for (const [charId, char] of unassignedEntries) {
    if (charId === "narrator" && DEFAULT_NARRATOR_VOICE.voiceId) {
      const defaultId = DEFAULT_NARRATOR_VOICE.voiceId;
      const defaultName =
        voiceNameById.get(defaultId) ||
        DEFAULT_NARRATOR_VOICE.voiceName ||
        "Frank Johnson - Deep and Calm";
      assignments[charId] = defaultId;
      newlyAssigned[charId] = {
        voiceId: defaultId,
        voiceName: defaultName,
      };
      usageCounts.set(defaultId, (usageCounts.get(defaultId) || 0) + 1);
      if (globalUsageCounts) {
        globalUsageCounts.set(defaultId, (globalUsageCounts.get(defaultId) || 0) + 1);
      }
      continue;
    }

    let bestVoice: NormalizedVoiceProfile | null = null;
    let bestScore = -Infinity;

    for (const voice of normalizedVoices) {
      const usage = usageCounts.get(voice.voiceId) || 0;
      const globalUsage = globalUsageCounts ? globalUsageCounts.get(voice.voiceId) || 0 : 0;
      const score = scoreVoiceForCharacter(
        voice,
        charId,
        char,
        novelId,
        novelCulture,
        usage,
        globalUsage,
        totalNovelChars,
      );
      if (score > bestScore) {
        bestScore = score;
        bestVoice = voice;
      }
    }

    if (bestVoice) {
      assignments[charId] = bestVoice.voiceId;
      newlyAssigned[charId] = {
        voiceId: bestVoice.voiceId,
        voiceName: voiceNameById.get(bestVoice.voiceId) || bestVoice.name,
      };
      usageCounts.set(
        bestVoice.voiceId,
        (usageCounts.get(bestVoice.voiceId) || 0) + 1,
      );
      if (globalUsageCounts) {
        globalUsageCounts.set(
          bestVoice.voiceId,
          (globalUsageCounts.get(bestVoice.voiceId) || 0) + 1,
        );
      }
    }
  }

  return {
    assignments,
    newlyAssigned,
    preservedCount,
    assignedCount: Object.keys(newlyAssigned).length,
  };
}
