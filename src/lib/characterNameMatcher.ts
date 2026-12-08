import { Character, DialogueLine } from "../types";
import { isCommonEnglishWord } from "./top10000CommonWords";

export interface CharacterWordMatchResult {
  character: Character;
  alternateCharacters: Character[];
  matchedToken: string;
}

interface ParsedCharacterTokens {
  character: Character;
  normalizedFullName: string;
  normalizedId: string;
  firstToken: string | null;
  nicknameTokens: Set<string>;
  allNameTokens: Set<string>;
  honorificHints: Set<string>;
}

const NON_NAME_TOKENS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "doctor",
  "prof",
  "professor",
  "sir",
  "lady",
  "lord",
  "dame",
  "madam",
  "madame",
  "monsieur",
  "mademoiselle",
  "signor",
  "signora",
  "herr",
  "frau",
  "king",
  "queen",
  "prince",
  "princess",
  "duke",
  "duchess",
  "earl",
  "count",
  "countess",
  "baron",
  "baroness",
  "captain",
  "capt",
  "colonel",
  "col",
  "major",
  "general",
  "gen",
  "sergeant",
  "sgt",
  "lieutenant",
  "lt",
  "reverend",
  "rev",
  "father",
  "mother",
  "brother",
  "sister",
  "uncle",
  "aunt",
  "cousin",
  "grandma",
  "grandmother",
  "grandfather",
  "grandpa",
  "grandson",
  "granddaughter",
  "st",
  "saint",
  "the",
  "a",
  "an",
  "of",
  "and",
  "in",
  "on",
  "at",
  "to",
  "for",
  "de",
  "la",
  "le",
  "du",
  "van",
  "von",
  "jr",
  "sr",
  "ii",
  "iii",
  "iv",
  "big",
  "old",
  "young",
  "little",
  "elder",
  "working",
  "orthodox",
  "literary",
  "friend",
  "children",
  "child",
  "man",
  "woman",
  "boy",
  "girl",
  "people",
  "person",
  "one",
  "two",
  "three",
  "four",
  "five",
  "narrator",
  "speaker",
  "voice",
  "chorus",
  "crowd",
  "citizen",
  "soldier",
  "servant",
  "messenger",
  "guard",
  "officer",
]);

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'")
    .toLowerCase();
}

export function extractSingleCharacterWordToken(rawText: string): {
  raw: string;
  normalized: string;
  isCapitalized: boolean;
} | null {
  const trimmed = (rawText || "").trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  const stripped = trimmed
    .replace(/^[^A-Za-zÀ-ÖØ-öø-ÿ]+|[^A-Za-zÀ-ÖØ-öø-ÿ'’]+$/g, "")
    .replace(/['’]s$/i, "")
    .replace(/['’]+$/g, "");

  if (!stripped || stripped.length < 2) return null;
  if (
    !/^[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’-][A-Za-zÀ-ÖØ-öø-ÿ]+)*$/.test(stripped)
  ) {
    return null;
  }

  return {
    raw: stripped,
    normalized: normalizeText(stripped),
    isCapitalized: /^[A-ZÀ-ÖØ-Þ]/.test(stripped),
  };
}

function tokenizeSegment(segment: string): {
  validTokens: string[];
  honorificTokens: string[];
} {
  const rawParts = segment
    .split(/[\s,/]+/)
    .map((p) =>
      normalizeText(p)
        .replace(/^[^a-z]+|[^a-z']+$/g, "")
        .replace(/['’]s$/i, "")
        .replace(/['’]+$/g, ""),
    )
    .filter(Boolean);

  const validTokens: string[] = [];
  const honorificTokens: string[] = [];

  for (const part of rawParts) {
    if (part.length < 2) continue;
    if (NON_NAME_TOKENS.has(part)) {
      honorificTokens.push(part);
      continue;
    }
    validTokens.push(part);
    if (part.includes("-")) {
      for (const sub of part.split("-")) {
        if (sub.length >= 3 && !NON_NAME_TOKENS.has(sub)) {
          validTokens.push(sub);
        }
      }
    }
  }

  return { validTokens, honorificTokens };
}

function parseCharacterTokens(character: Character): ParsedCharacterTokens {
  const name = character.name || "";
  const nicknameMatches = Array.from(name.matchAll(/\(([^)]+)\)/g)).map(
    (m) => m[1],
  );
  const primarySegment = name.replace(/\([^)]*\)/g, " ").trim();

  const primary = tokenizeSegment(primarySegment);
  const nicknameTokens = new Set<string>();
  const honorificHints = new Set<string>(primary.honorificTokens);

  for (const nickSeg of nicknameMatches) {
    const nick = tokenizeSegment(nickSeg);
    nick.validTokens.forEach((t) => nicknameTokens.add(t));
    nick.honorificTokens.forEach((h) => honorificHints.add(h));
  }

  const allNameTokens = new Set<string>([
    ...primary.validTokens,
    ...nicknameTokens,
  ]);

  const rawIdNorm = normalizeText(character.id || "");
  const normalizedId = /^[a-z][a-z'’-]{1,}$/.test(rawIdNorm) ? rawIdNorm : "";

  return {
    character,
    normalizedFullName: normalizeText(primarySegment).replace(/\s+/g, " ").trim(),
    normalizedId,
    firstToken: primary.validTokens[0] ?? null,
    nicknameTokens,
    allNameTokens,
    honorificHints,
  };
}

function getPrecedingContextTokens(precedingText?: string): string[] {
  if (!precedingText) return [];
  const cleaned = normalizeText(precedingText)
    .replace(/[“”"()[\],;:!?—–]+/g, " ")
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s+/)
    .slice(-3)
    .map((w) => w.replace(/\.+$/g, ""))
    .filter(Boolean);
}

export function findCharactersBySelectedWord(params: {
  selectedText: string;
  characters?: Record<string, Character>;
  precedingText?: string;
  activeSpeakerId?: string;
  sceneDialogue?: DialogueLine[];
}): CharacterWordMatchResult | null {
  const {
    selectedText,
    characters,
    precedingText,
    activeSpeakerId,
    sceneDialogue,
  } = params;

  if (!characters) return null;
  const token = extractSingleCharacterWordToken(selectedText);
  if (!token) return null;

  if (NON_NAME_TOKENS.has(token.normalized)) {
    return null;
  }

  // Avoid popping up character cards on lowercase everyday English words
  // (e.g., "will", "hope", "rose", "smith", "man") unless capitalized as a proper noun.
  if (!token.isCapitalized && isCommonEnglishWord(token.normalized)) {
    return null;
  }

  const sceneSpeakerIds = new Set<string>();
  if (sceneDialogue && sceneDialogue.length > 0) {
    for (const line of sceneDialogue) {
      if (line.characterId && line.characterId !== "narrator") {
        sceneSpeakerIds.add(line.characterId);
      }
    }
  }

  const prevWords = getPrecedingContextTokens(precedingText);
  const immediatePrev = prevWords[prevWords.length - 1] || "";

  const candidates: Array<{ character: Character; score: number }> = [];

  for (const char of Object.values(characters)) {
    if (!char || char.id === "narrator") continue;
    const parsed = parseCharacterTokens(char);

    const matchesToken =
      parsed.allNameTokens.has(token.normalized) ||
      (parsed.normalizedId && parsed.normalizedId === token.normalized);

    if (!matchesToken) continue;

    let score = 0;

    if (parsed.normalizedFullName === token.normalized) {
      score += 120;
    } else if (
      parsed.firstToken === token.normalized ||
      parsed.nicknameTokens.has(token.normalized) ||
      parsed.normalizedId === token.normalized
    ) {
      score += 65;
    } else {
      score += 35;
    }

    // Disambiguate using words immediately preceding the highlighted name (e.g. "Mrs. Dalloway", "Richard Dalloway")
    if (immediatePrev) {
      if (
        immediatePrev !== token.normalized &&
        parsed.allNameTokens.has(immediatePrev)
      ) {
        score += 220;
      } else if (parsed.honorificHints.has(immediatePrev)) {
        score += 200;
      } else if (immediatePrev === "mrs") {
        if (char.gender === "female") {
          score += char.isMain ? 120 : 85;
        }
      } else if (immediatePrev === "mr") {
        if (char.gender === "male") {
          score += char.isMain ? 110 : 85;
        }
      } else if (immediatePrev === "miss" || immediatePrev === "ms") {
        if (char.gender === "female") {
          score += 75;
        }
      } else if (immediatePrev === "dr" || immediatePrev === "doctor") {
        if (
          parsed.honorificHints.has("dr") ||
          parsed.honorificHints.has("doctor")
        ) {
          score += 200;
        }
      } else if (
        immediatePrev === "sir" ||
        immediatePrev === "lady" ||
        immediatePrev === "lord" ||
        immediatePrev === "madam" ||
        immediatePrev === "madame"
      ) {
        if (parsed.honorificHints.has(immediatePrev)) {
          score += 200;
        }
      }
    }

    if (activeSpeakerId && char.id === activeSpeakerId) {
      score += 30;
    } else if (sceneSpeakerIds.has(char.id)) {
      score += 15;
    }

    if (char.isMain) {
      score += 12;
    }

    candidates.push({ character: char, score });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.character.name.localeCompare(b.character.name);
  });

  const primary = candidates[0].character;
  const alternateCharacters = candidates
    .slice(1, 4)
    .map((c) => c.character);

  return {
    character: primary,
    alternateCharacters,
    matchedToken: token.raw,
  };
}
