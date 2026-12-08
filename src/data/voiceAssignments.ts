export interface VoiceAssignment {
  voiceId?: string; // ElevenLabs Voice ID
  voiceName?: string;
  voiceProvider?: string; // eg ElevenLabs, Puck, etc.
  tone?: string;
}

export const NOVEL_VOICE_ASSIGNMENTS: Record<string, Record<string, VoiceAssignment>> = {
  "great-gatsby": {
    "narrator": { voiceId: "VzzQxirNxoUBjt9JX9x1", voiceProvider: "ElevenLabs", tone: "brisk, engaging, and clear storytelling" },
    "nick": { voiceId: "VzzQxirNxoUBjt9JX9x1", voiceProvider: "ElevenLabs", tone: "reserved, observant, and thoughtful" },
    "gatsby": { voiceId: "6T2lwZxUBjXNMH6EDorg", voiceProvider: "ElevenLabs", tone: "charismatic, hopeful, and slightly mysterious" },
    "daisy": { voiceId: "pFZP5JQG7iQjIQuC4Bku", voiceProvider: "ElevenLabs", tone: "delicate, charming, and superficial with a 'voice full of money'" },
    "tom": { voiceId: "TpMzwtynHUUD1BnP3qXf", voiceProvider: "ElevenLabs", tone: "sturdy, supercilious, and aggressive" },
    "jordan": { voiceId: "PTyTN8TukbdyDcKIUcgu", voiceProvider: "ElevenLabs", tone: "wan, charming, and discontented" },
    "george": { voiceId: "ZAoB6Mpjo0oSLP7rKuSI", voiceProvider: "ElevenLabs", tone: "spiritless, anaemic, and defeated" },
    "myrtle": { voiceProvider: "ElevenLabs", tone: "coarse, energetic, and vital" },
  },
  "pride-prejudice": {
    "narrator": { voiceId: "VzzQxirNxoUBjt9JX9x1", voiceProvider: "ElevenLabs", tone: "brisk, engaging, and clear storytelling" },
    "elizabeth": { voiceId: "jsVTtGjzE0XdX8oouuwA", voiceProvider: "ElevenLabs", tone: "intelligent, witty, and lively" },
    "darcy": { voiceId: "pRmuAdMfWKpAUQsFEdcX", voiceProvider: "ElevenLabs", tone: "proud, noble, and initially aloof" },
    "mrs-bennet": { voiceId: "pFZP5JQG7iQjIQuC4Bku", voiceProvider: "ElevenLabs", tone: "excitable, nervous, and obsessed with marriage" },
    "mr-bennet": { voiceId: "TpMzwtynHUUD1BnP3qXf", voiceProvider: "ElevenLabs", tone: "sarcastic, cynical, and detached" },
    "jane": { voiceId: "PTyTN8TukbdyDcKIUcgu", voiceProvider: "ElevenLabs", tone: "gentle, kind, and optimistic" },
    "bingley": { voiceId: "ZxmUjfjoiHmPagR5cG3x", voiceProvider: "ElevenLabs", tone: "friendly, cheerful, and agreeable" },
    "collins": { voiceId: "ZAoB6Mpjo0oSLP7rKuSI", voiceProvider: "ElevenLabs", tone: "pompous, obsequious, and formal" },
    "mary": { voiceId: "9KFC9oy7jNpnZuStIkNm", voiceProvider: "ElevenLabs", tone: "pedantic, moralizing, and serious" },
    "charlotte": { voiceId: "rWCJdxYgmJHLqe5gPqdn", voiceProvider: "ElevenLabs", tone: "sensible, practical, and pragmatic" },
    "lady-catherine": { voiceId: "iFKTMSbjft5CuZnruZLs", voiceProvider: "ElevenLabs", tone: "authoritative, condescending, and arrogant" },
    "lydia": { voiceId: "3nhy3G62R6gHf6A08QU2", voiceProvider: "ElevenLabs", tone: "wild, noisy, and flirtatious" },
    "mrs-gardiner": { voiceId: "pFZP5JQG7iQjIQuC4Bku", voiceProvider: "ElevenLabs", tone: "perceptive, gentle, and elegant" },
    "mr-gardiner": { voiceId: "TpMzwtynHUUD1BnP3qXf", voiceProvider: "ElevenLabs", tone: "sensible, intelligent, and kindly" },
  },
  "the-sun-also-rises": {
    "narrator": { voiceId: "VzzQxirNxoUBjt9JX9x1", voiceProvider: "ElevenLabs", tone: "understated, journalistic, and clear" },
    "jake": { voiceId: "VzzQxirNxoUBjt9JX9x1", voiceProvider: "ElevenLabs", tone: "observant, weary, and stoic" },
    "brett": { voiceId: "jsVTtGjzE0XdX8oouuwA", voiceProvider: "ElevenLabs", tone: "independent, charming, and slightly breathless" },
    "cohn": { voiceId: "6T2lwZxUBjXNMH6EDorg", voiceProvider: "ElevenLabs", tone: "sensitive, eager to please, and persistent" },
    "bill": { voiceId: "ZxmUjfjoiHmPagR5cG3x", voiceProvider: "ElevenLabs", tone: "humorous, hearty, and loyal" },
    "mike": { voiceId: "TpMzwtynHUUD1BnP3qXf", voiceProvider: "ElevenLabs", tone: "boisterous, irritable, and Scottish" },
    "romero": { voiceId: "iQLo49PAY96rjbBg9reW", voiceProvider: "ElevenLabs", tone: "youthful, dignified, and brave" },
    "count": { voiceId: "ZAoB6Mpjo0oSLP7rKuSI", voiceProvider: "ElevenLabs", tone: "pompous yet enthusiastic and worldly" }
  }
};

// Fallback for narrator if a novel doesn't specify one
export const DEFAULT_NARRATOR_VOICE: VoiceAssignment = {
  voiceId: "VzzQxirNxoUBjt9JX9x1",
  voiceName: "Frank Johnson - Deep and Calm",
  voiceProvider: "ElevenLabs",
  tone: "deep, calm, and clear storytelling"
};
