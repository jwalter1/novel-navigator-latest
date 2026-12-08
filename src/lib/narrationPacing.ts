export interface PassageCadenceInput {
  text: string;
  characterId?: string;
  nextCharacterId?: string;
  emotion?: string;
  readingSpeed?: number;
}

export type PassageCadenceKind =
  | "narrative"
  | "conversational"
  | "dialogue-heavy";

export interface PassageCadenceAnalysis {
  isCharacterTurn: boolean;
  quoteSegmentCount: number;
  quotedCharRatio: number;
  wordCount: number;
  questionOrExclamationCount: number;
  ellipsisOrDashCount: number;
  endsWithDramaticBeat: boolean;
  speakerTransition: boolean;
  dialogueIntensity: number;
  isDialogueHeavy: boolean;
  cadenceKind: PassageCadenceKind;
}

export interface SilentReadingTiming {
  readDurationMs: number;
  trailingPauseMs: number;
  totalDurationMs: number;
  analysis: PassageCadenceAnalysis;
}

const DOUBLE_QUOTE_SPAN_RE = /(?:“[^”]+”|"[^"\n]+")/g;
const SINGLE_QUOTE_SPAN_RE = /(?:^|[\s(])‘[^’\n]+’/g;

function extractQuotedSpans(text: string): string[] {
  const doubleSpans = text.match(DOUBLE_QUOTE_SPAN_RE) || [];
  if (doubleSpans.length > 0) return doubleSpans;
  return (text.match(SINGLE_QUOTE_SPAN_RE) || []).map((s) => s.trim());
}

/**
 * Evaluates how dialogue-heavy and conversationally dense a passage is so
 * dynamic pacing can add natural dramatic breathing room after spoken exchanges.
 */
export function analyzePassageCadence(
  input: PassageCadenceInput,
): PassageCadenceAnalysis {
  const rawText = input.text || "";
  const trimmed = rawText.trim();
  const isCharacterTurn = Boolean(
    input.characterId && input.characterId !== "narrator",
  );

  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  const quotedSpans = extractQuotedSpans(trimmed);
  const quoteSegmentCount = quotedSpans.length;
  const nonWsTotal = trimmed.replace(/\s+/g, "").length;
  const quotedChars = quotedSpans.reduce(
    (sum, span) => sum + span.replace(/[\s“”"‘’]/g, "").length,
    0,
  );
  const quotedCharRatio =
    nonWsTotal > 0 ? Math.max(0, Math.min(1, quotedChars / nonWsTotal)) : 0;

  const questionOrExclamationCount = (trimmed.match(/[?!]+/g) || []).length;
  const ellipsisOrDashCount = (trimmed.match(/(?:\.\.\.|…|—|--)/g) || [])
    .length;
  const endsWithDramaticBeat = /[?!…]["'”’)\]]*\s*$/.test(trimmed);

  const nextCharId = input.nextCharacterId;
  const nextIsCharacter = Boolean(nextCharId && nextCharId !== "narrator");
  const speakerTransition = Boolean(
    nextCharId !== undefined &&
      nextCharId !== input.characterId &&
      (isCharacterTurn || nextIsCharacter),
  );

  let rawIntensity = 0;

  if (isCharacterTurn) {
    // Character-voiced passages carry intrinsic spoken cadence, scaling up with
    // exchange length, expressive punctuation, and speaker turns.
    rawIntensity += 0.56;
    rawIntensity += Math.min(0.18, wordCount / 140);
    rawIntensity += quotedCharRatio * 0.12;
    rawIntensity += Math.min(0.16, quoteSegmentCount * 0.06);
  } else {
    // Narrator prose with embedded quotes scales strongly with quoted speech density
    // and multi-quote conversational exchanges.
    rawIntensity += quotedCharRatio * 0.72;
    rawIntensity += Math.min(0.28, quoteSegmentCount * 0.11);
  }

  const hasSpokenPresence = isCharacterTurn || quoteSegmentCount > 0;
  rawIntensity += Math.min(
    0.18,
    questionOrExclamationCount * (hasSpokenPresence ? 0.075 : 0.035) +
      ellipsisOrDashCount * (hasSpokenPresence ? 0.05 : 0.025),
  );

  if (endsWithDramaticBeat && hasSpokenPresence) {
    rawIntensity += 0.08;
  }

  if (speakerTransition) {
    rawIntensity += hasSpokenPresence ? 0.1 : 0.06;
  }

  if (
    isCharacterTurn &&
    input.emotion &&
    /sad|grief|sorrow|solemn|quiet|whisper|hesitan|reflect|angry|tense|dramatic|shock/i.test(
      input.emotion,
    )
  ) {
    rawIntensity += 0.05;
  }

  const dialogueIntensity = Math.max(0, Math.min(1, rawIntensity));
  const isDialogueHeavy =
    dialogueIntensity >= 0.48 ||
    quoteSegmentCount >= 2 ||
    quotedCharRatio >= 0.38 ||
    (isCharacterTurn &&
      (wordCount >= 8 || endsWithDramaticBeat || speakerTransition));

  const cadenceKind: PassageCadenceKind =
    isDialogueHeavy || dialogueIntensity >= 0.52
      ? "dialogue-heavy"
      : dialogueIntensity >= 0.22
        ? "conversational"
        : "narrative";

  return {
    isCharacterTurn,
    quoteSegmentCount,
    quotedCharRatio,
    wordCount,
    questionOrExclamationCount,
    ellipsisOrDashCount,
    endsWithDramaticBeat,
    speakerTransition,
    dialogueIntensity,
    isDialogueHeavy,
    cadenceKind,
  };
}

/**
 * Computes effective playback rate for narration audio.
 * - Static mode keeps uniform `readingSpeed` across all lines.
 * - Dynamic mode delivers light exposition slightly brisker while easing into
 *   measured cadence for dialogue-heavy prose and character lines.
 */
export function computeEffectiveNarrationSpeed(
  input: PassageCadenceInput & {
    readingSpeed: number;
    variablePacing: boolean;
  },
): number {
  const safeSpeed = Math.max(0.4, input.readingSpeed || 1);
  if (!input.variablePacing) {
    return safeSpeed;
  }

  const analysis = analyzePassageCadence(input);
  if (!analysis.isCharacterTurn) {
    const narratorBoost =
      1.14 - Math.min(0.12, analysis.dialogueIntensity * 0.16);
    return safeSpeed * narratorBoost;
  }

  if (analysis.dialogueIntensity >= 0.72) {
    return safeSpeed * 0.95;
  }
  return safeSpeed;
}

export const SCENE_TRANSITION_PAUSE_MS = 750;

/**
 * Computes how long to wait after narration audio finishes before auto-advancing.
 * - Static mode returns `baseDelaySeconds * 1000` (plus a 0.75s scene transition beat at scene boundaries).
 * - Dynamic mode adds natural breathing room (up to 0.5s for dialogue-heavy lines) and a
 *   0.75s scene transition pause when moving between scenes.
 */
export function computePostNarrationPauseMs(
  input: PassageCadenceInput & {
    baseDelaySeconds: number;
    variablePacing: boolean;
    readingSpeed?: number;
    isSceneTransition?: boolean;
  },
): number {
  const baseMs = Math.max(0, (input.baseDelaySeconds || 0) * 1000);
  if (input.isSceneTransition) {
    return Math.round(baseMs + SCENE_TRANSITION_PAUSE_MS);
  }
  if (!input.variablePacing) {
    return Math.round(baseMs);
  }

  const analysis = analyzePassageCadence(input);
  const safeSpeed = Math.max(0.5, input.readingSpeed || 1);
  const speedScale = Math.max(0.7, Math.min(1.25, 1 / Math.pow(safeSpeed, 0.35)));

  let extraMs: number;
  if (analysis.dialogueIntensity < 0.22) {
    // Light narrative exposition: crisp natural flow
    extraMs = 100 + analysis.dialogueIntensity * 280;
  } else if (analysis.dialogueIntensity < 0.52) {
    // Conversational / single-quote passage: subtle beat
    extraMs = 180 + (analysis.dialogueIntensity - 0.22) * 400;
  } else {
    // Dialogue-heavy passage or spoken turn: brief natural breath (up to 0.5s)
    extraMs = 320 + (analysis.dialogueIntensity - 0.52) * 280;
  }

  if (analysis.endsWithDramaticBeat) {
    extraMs += 50;
  }
  if (analysis.speakerTransition) {
    extraMs += 40;
  }

  const scaledExtraMs = Math.min(500, Math.round((extraMs * speedScale) / 50) * 50);
  return Math.round(baseMs + scaledExtraMs);
}

/**
 * Computes silent read-along timing (reading window + post-passage pause).
 * - Static mode progresses at a uniform base speed (plus a 0.75s scene transition pause at scene ends).
 * - Dynamic mode honors punctuation breath weights, pauses after dialogue-heavy passages,
 *   and adds a 0.75s pause between scenes.
 */
export function computeSilentReadingTiming(
  input: PassageCadenceInput & {
    readingSpeed: number;
    variablePacing: boolean;
    isSceneTransition?: boolean;
  },
): SilentReadingTiming {
  const text = input.text || "";
  const words = text.trim().split(/\s+/).filter(Boolean);
  const punctuationMatches = text.match(/[.!?;:,—–\n]/g)?.length || 0;
  const safeSpeed = Math.max(0.4, input.readingSpeed || 1);
  const analysis = analyzePassageCadence(input);

  if (!input.variablePacing) {
    const staticEffectiveWords = words.length + punctuationMatches * 0.2;
    const readDurationMs = Math.max(
      2000,
      Math.min(24000, (staticEffectiveWords / (205 * safeSpeed)) * 60000),
    );
    const trailingPauseMs = input.isSceneTransition
      ? SCENE_TRANSITION_PAUSE_MS
      : 0;
    return {
      readDurationMs,
      trailingPauseMs,
      totalDurationMs: readDurationMs + trailingPauseMs,
      analysis,
    };
  }

  const effectiveWords = words.length + punctuationMatches * 0.35;
  const dialoguePaceFactor = 1 + analysis.dialogueIntensity * 0.08;
  const readDurationMs = Math.max(
    2200,
    Math.min(
      24000,
      ((effectiveWords * dialoguePaceFactor) / (205 * safeSpeed)) * 60000,
    ),
  );
  const trailingPauseMs = computePostNarrationPauseMs({
    ...input,
    baseDelaySeconds: 0,
    variablePacing: true,
    readingSpeed: safeSpeed,
    isSceneTransition: input.isSceneTransition,
  });

  return {
    readDurationMs,
    trailingPauseMs,
    totalDurationMs: readDurationMs + trailingPauseMs,
    analysis,
  };
}
