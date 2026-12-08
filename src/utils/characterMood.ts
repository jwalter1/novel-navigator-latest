import { Character, DialogueLine, Scene } from '../types';

export type CharacterMoodId =
  | 'calm'
  | 'tense'
  | 'happy'
  | 'warm'
  | 'urgent'
  | 'defiant'
  | 'melancholy'
  | 'wary'
  | 'wry'
  | 'earnest'
  | 'reflective';

export interface CharacterMoodBadgeInfo {
  id: CharacterMoodId;
  label: string;
  summary: string;
  /** Subtle curatorial border & text accent classes for dark archival portrait plaques */
  plaqueAccentClass: string;
  labelAccentClass: string;
}

const MOOD_CATALOG: Record<CharacterMoodId, Omit<CharacterMoodBadgeInfo, 'id'>> = {
  calm: {
    label: 'Calm',
    summary: 'Measured and composed in the current exchange',
    plaqueAccentClass: 'border-[#d4c5b0]/45',
    labelAccentClass: 'text-[#efe7da]',
  },
  tense: {
    label: 'Tense',
    summary: 'Strained or confrontational scene atmosphere',
    plaqueAccentClass: 'border-rose-400/55',
    labelAccentClass: 'text-rose-200',
  },
  happy: {
    label: 'Happy',
    summary: 'Bright, delighted, or spirited tone',
    plaqueAccentClass: 'border-amber-300/60',
    labelAccentClass: 'text-amber-200',
  },
  warm: {
    label: 'Warm',
    summary: 'Affectionate, gracious, or reassuring tone',
    plaqueAccentClass: 'border-orange-300/55',
    labelAccentClass: 'text-orange-100',
  },
  urgent: {
    label: 'Urgent',
    summary: 'Pressing, insistent, or alarmed delivery',
    plaqueAccentClass: 'border-amber-400/65',
    labelAccentClass: 'text-amber-200',
  },
  defiant: {
    label: 'Defiant',
    summary: 'Proud, unyielding, or indignant stance',
    plaqueAccentClass: 'border-red-300/55',
    labelAccentClass: 'text-red-100',
  },
  melancholy: {
    label: 'Melancholy',
    summary: 'Sorrowful, weary, or wistful undertone',
    plaqueAccentClass: 'border-sky-300/45',
    labelAccentClass: 'text-sky-100',
  },
  wary: {
    label: 'Wary',
    summary: 'Guarded, doubtful, or cautious demeanor',
    plaqueAccentClass: 'border-stone-300/50',
    labelAccentClass: 'text-stone-200',
  },
  wry: {
    label: 'Wry',
    summary: 'Dry wit, irony, or playful skepticism',
    plaqueAccentClass: 'border-yellow-200/50',
    labelAccentClass: 'text-yellow-100',
  },
  earnest: {
    label: 'Earnest',
    summary: 'Sincere conviction, plea, or moral resolve',
    plaqueAccentClass: 'border-emerald-300/50',
    labelAccentClass: 'text-emerald-100',
  },
  reflective: {
    label: 'Reflective',
    summary: 'Thoughtful, inward, or philosophical pause',
    plaqueAccentClass: 'border-indigo-300/45',
    labelAccentClass: 'text-indigo-100',
  },
};

const MOOD_PATTERNS: Record<Exclude<CharacterMoodId, 'calm'>, RegExp[]> = {
  happy: [
    /\b(happy|happiest|happiness|delight|delighted|delightful|joy|joyful|joyous|rejoice|pleasant|splendid|wonderful|magnificent|glorious|merry|cheerful|glad|ecstasy|thrilled|charming|laugh|laughed|laughing|beam|beamed|dance|dances|dancing|celebrate|fortune)\b/gi,
    /\b(fine thing|never met with so many pleasant|all the better|bravo|hurrah)\b/gi,
  ],
  warm: [
    /\b(my dear|dearest|beloved|darling|most kind|kindness|gentle|gently|tender|tenderly|affection|fond|fondly|grateful|gratitude|thank you|thanks|bless|blessing|forgive|comfort|welcome|cordial|sweet|friend)\b/gi,
  ],
  tense: [
    /\b(murder|blood|kill|killed|deadly|betray|betrayed|treason|threat|threaten|beware|liar|lie|lies|hate|hatred|curse|cursed|tremble|trembling|shudder|terror|terrified|dread|horrid|horrible|wicked|furious|fury|rage|angry|angrily|coldly|bitter|bitterly|crime|guilt|guilty|danger|dangerous|enemy|accuse|arrest|prison|knife|sword|dagger|pistol|trap|doom|ruin|disagreeable)\b/gi,
  ],
  urgent: [
    /\b(immediately|at once|instantly|hurry|haste|hasten|quick|quickly|fly|flee|escape|run|help|stop|wait|warn|warning|emergency|peril|must go|lose no time|for heaven's sake|for god's sake|nonsense!|hark|listen!)\b/gi,
  ],
  defiant: [
    /\b(refuse|never shall|i shall not|i will not|i don't care|i do not care|proud|pride|scorn|disdain|contempt|insult|forbid|defy|unyielding|intolerable|tolerable|no humour|no humor|audacity|impudent|impertinent|injustice|tyrant|rebel|dare you|how dare)\b/gi,
  ],
  melancholy: [
    /\b(weep|weeping|wept|tears|sorrow|sorrowful|grief|grieve|alas|mourn|mourning|lonely|alone|forsaken|abandoned|despair|hopeless|broken|heartbroken|farewell|goodbye|grave|tomb|dying|illness|weary|exhausted|suffer|suffering|misery|miserable|pity|regret|sigh|sighed|miss|missing|unable to leave)\b/gi,
  ],
  wary: [
    /\b(precarious|secret|strange|peculiar|uncertain|doubt|doubtful|suspect|suspicion|suspicious|careful|cautious|watchful|whisper|whispered|shadow|uneasy|afraid|fear|fearing|hesitate|hesitated|conceal|hide|hidden|perchance|beware)\b/gi,
  ],
  wry: [
    /\b(sarcastic|irony|ironic|flatter|dare say|silly|ridiculous|folly|absurd|amuse|amused|amusing|jest|wit|witty|caprice|pretend|tease|mock|mocking|humour|humor)\b/gi,
  ],
  earnest: [
    /\b(swear|sworn|promise|vow|believe|truth|true|truly|honour|honor|duty|implore|beseech|beg|pray|solemn|solemnly|sincere|sincerely|faith|faithful|devoted|conviction|resolute|determined|all i want|i shall|we must)\b/gi,
  ],
  reflective: [
    /\b(wonder|ponder|reflect|reflection|remember|memory|memories|think|thought|philosoph|understand|meaning|reason|nature|soul|time|eternity|dream|dreams|consider|suppose|question|meditat|contemplat|observe|extracts)\b/gi,
  ],
};

const NEGATED_POSITIVE_PATTERN =
  /\b(not|no|never|neither|hardly|scarcely|without)\s+(?:\w+\s+){0,2}(happy|pleasant|handsome|glad|joy|delight|kind|humour|humor|cordial|agreeable|tempt|flatter)\b/gi;

function scoreTextAgainstMoods(
  text: string,
  scores: Record<Exclude<CharacterMoodId, 'calm'>, number>,
  weight: number,
) {
  if (!text) return;

  for (const moodKey of Object.keys(MOOD_PATTERNS) as Array<Exclude<CharacterMoodId, 'calm'>>) {
    const patterns = MOOD_PATTERNS[moodKey];
    for (const regex of patterns) {
      const matches = text.match(regex);
      if (matches && matches.length > 0) {
        scores[moodKey] += matches.length * weight;
      }
    }
  }

  // Handle negated positive phrases (e.g., "not handsome enough", "in no humour", "not happy")
  const negations = text.match(NEGATED_POSITIVE_PATTERN);
  if (negations && negations.length > 0) {
    const penalty = negations.length * weight * 1.4;
    scores.happy = Math.max(0, scores.happy - penalty);
    scores.warm = Math.max(0, scores.warm - penalty);
    scores.defiant += negations.length * weight * 0.9;
    scores.tense += negations.length * weight * 0.7;
  }
}

/**
 * Deterministically derives a character's current emotional/conversational mood
 * from their spoken line, immediate narrator stage directions, and surrounding scene context.
 */
export function deriveCharacterMood(params: {
  dialogue: DialogueLine | null | undefined;
  scene: Scene | null | undefined;
  dialogueIndex: number;
  character: Character | null | undefined;
}): CharacterMoodBadgeInfo {
  const { dialogue, scene, dialogueIndex, character } = params;
  if (!dialogue || !character || character.id === 'narrator') {
    return { id: 'calm', ...MOOD_CATALOG.calm };
  }

  const scores: Record<Exclude<CharacterMoodId, 'calm'>, number> = {
    happy: 0,
    warm: 0,
    tense: 0,
    urgent: 0,
    defiant: 0,
    melancholy: 0,
    wary: 0,
    wry: 0,
    earnest: 0,
    reflective: 0,
  };

  const lineText = (dialogue.text || '').trim();
  scoreTextAgainstMoods(lineText, scores, 3.0);

  // Punctuation & typographic cadence cues on the spoken line
  const exclamations = (lineText.match(/!/g) || []).length;
  const questions = (lineText.match(/\?/g) || []).length;
  const ellipsesOrDashes = (lineText.match(/(\.\.\.|…|—|--)/g) || []).length;

  if (exclamations > 0) {
    const boost = Math.min(2, exclamations);
    if (scores.happy > 0 || scores.warm > 0) {
      scores.happy += 1.4 * boost;
    } else if (scores.defiant > 0 || scores.tense > 0) {
      scores.tense += 1.1 * boost;
      scores.defiant += 1.0 * boost;
    } else if (lineText.length < 70) {
      scores.urgent += 1.8 * boost;
    } else {
      scores.earnest += 1.1 * boost;
    }
  }

  if (questions > 0) {
    if (scores.tense > 0 || scores.defiant > 0) {
      scores.tense += 0.9;
    } else if (lineText.length < 45) {
      scores.wary += 1.1;
    } else {
      scores.reflective += 0.9;
    }
  }

  if (ellipsesOrDashes > 0) {
    if (scores.tense > 0 || scores.urgent > 0) {
      scores.tense += 0.7;
    } else if (scores.melancholy > 0) {
      scores.melancholy += 0.8;
    } else {
      scores.reflective += 0.85;
    }
  }

  if (dialogue.style === 'italic') {
    scores.reflective += 1.25;
    scores.earnest += 0.6;
  }

  // Immediate preceding narrator attribution / stage direction (e.g., "he coldly said:")
  if (scene?.dialogue && dialogueIndex > 0) {
    const prevLine = scene.dialogue[dialogueIndex - 1];
    if (prevLine && !prevLine.characterId && prevLine.text) {
      const charFirstOrLast = character.name
        .split(/\s+/)
        .filter((part) => part.length > 2 && !/^(mr\.|mrs\.|miss|lady|sir|lord|dr\.)$/i.test(part));
      const mentionsSpeaker =
        charFirstOrLast.length === 0 ||
        charFirstOrLast.some((token) =>
          prevLine.text.toLowerCase().includes(token.toLowerCase()),
        );
      scoreTextAgainstMoods(prevLine.text, scores, mentionsSpeaker ? 1.75 : 0.75);
    }

    // Light surrounding conversational atmosphere (2 lines back, 1 line ahead)
    const windowIndices = [dialogueIndex - 2, dialogueIndex + 1];
    for (const idx of windowIndices) {
      const neighbor = scene.dialogue[idx];
      if (neighbor?.text) {
        scoreTextAgainstMoods(neighbor.text, scores, 0.55);
      }
    }
  }

  // Scene title & atmospheric description provide subtle background context
  if (scene?.title) {
    scoreTextAgainstMoods(scene.title, scores, 0.6);
  }
  if (scene?.backgroundDescription) {
    scoreTextAgainstMoods(scene.backgroundDescription, scores, 0.35);
  }

  let bestMood: CharacterMoodId = 'calm';
  let bestScore = 0;

  for (const [mood, score] of Object.entries(scores) as Array<
    [Exclude<CharacterMoodId, 'calm'>, number]
  >) {
    if (score > bestScore) {
      bestScore = score;
      bestMood = mood;
    }
  }

  // Require a meaningful signal threshold so plain neutral exchanges stay "Calm"
  if (bestScore < 2.1) {
    return { id: 'calm', ...MOOD_CATALOG.calm };
  }

  return {
    id: bestMood,
    ...MOOD_CATALOG[bestMood],
  };
}

const MOOD_AUDIO_TAG: Record<CharacterMoodId, string | null> = {
  calm: null,
  tense: 'tense',
  happy: 'happy',
  warm: 'warm',
  urgent: 'urgent',
  defiant: 'defiant',
  melancholy: 'sorrowful',
  wary: 'cautious',
  wry: 'dryly',
  earnest: 'earnest',
  reflective: 'thoughtful',
};

const NEGATED_VOCAL_CUE_PREFIX = /\b(?:not|no|never|neither|hardly|scarcely|without)\s+(?:\w+\s+){0,2}$/i;

const VOCAL_DELIVERY_CUES: Array<{ tag: string; pattern: RegExp }> = [
  {
    tag: 'whispers',
    pattern: /\b(whisper|whispers|whispered|whispering|murmur|murmurs|murmured|murmuring|hushed)\b/i,
  },
  {
    tag: 'shouts',
    pattern: /\b(shout|shouts|shouted|shouting|yell|yells|yelled|yelling|scream|screams|screamed|screaming|roar|roars|roared|bellowed)\b/i,
  },
  {
    tag: 'sighs',
    pattern: /\b(sigh|sighs|sighed|sighing)\b/i,
  },
  {
    tag: 'soft chuckle',
    pattern: /\b(chuckle|chuckles|chuckled|chuckling)\b/i,
  },
  {
    tag: 'laughs',
    pattern: /\b(laugh|laughs|laughed|laughing)\b/i,
  },
  {
    tag: 'gasps',
    pattern: /\b(gasp|gasps|gasped|gasping)\b/i,
  },
];

function extractStageVocalCue(
  scene: Scene | null | undefined,
  dialogueIndex: number,
  character: Character,
): string | null {
  if (!scene?.dialogue || dialogueIndex <= 0) return null;
  const prevLine = scene.dialogue[dialogueIndex - 1];
  if (!prevLine || prevLine.characterId || !prevLine.text) return null;

  const charTokens = character.name
    .split(/\s+/)
    .filter((part) => part.length > 2 && !/^(mr\.|mrs\.|miss|lady|sir|lord|dr\.)$/i.test(part));
  const mentionsSpeaker =
    charTokens.length === 0 ||
    charTokens.some((token) =>
      prevLine.text.toLowerCase().includes(token.toLowerCase()),
    );
  if (!mentionsSpeaker) return null;

  for (const cue of VOCAL_DELIVERY_CUES) {
    const match = cue.pattern.exec(prevLine.text);
    if (!match) continue;
    const prefix = prevLine.text.slice(Math.max(0, match.index - 32), match.index);
    if (!NEGATED_VOCAL_CUE_PREFIX.test(prefix)) {
      return cue.tag;
    }
  }
  return null;
}

/**
 * Returns a natural-language ElevenLabs eleven_v4 audio tag (without brackets)
 * for a dialogue line, or undefined for neutral/narrator delivery.
 */
export function getDialogueAudioTag(params: {
  dialogue: DialogueLine | null | undefined;
  scene: Scene | null | undefined;
  dialogueIndex: number;
  character: Character | null | undefined;
}): string | undefined {
  const { dialogue, scene, dialogueIndex, character } = params;
  if (!dialogue) return undefined;

  // Explicit per-line tag or emotion takes precedence
  const explicitRaw = (dialogue.audioTag || dialogue.emotion || '').replace(/[\[\]]/g, '').trim();
  if (explicitRaw) {
    return explicitRaw.toLowerCase() === 'calm' || explicitRaw.toLowerCase() === 'neutral'
      ? undefined
      : explicitRaw;
  }

  // If the line already begins with an inline [audio tag], avoid double-tagging
  if (/^\s*\[[a-zA-Z][a-zA-Z\s-]{1,32}\]/.test(dialogue.text || '')) {
    return undefined;
  }

  if (!character || character.id === 'narrator') {
    return undefined;
  }

  const vocalCue = extractStageVocalCue(scene, dialogueIndex, character);
  if (vocalCue) {
    return vocalCue;
  }

  const mood = deriveCharacterMood({ dialogue, scene, dialogueIndex, character });
  return MOOD_AUDIO_TAG[mood.id] || undefined;
}

