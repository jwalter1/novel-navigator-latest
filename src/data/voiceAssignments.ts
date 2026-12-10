export interface VoiceAssignment {
  voiceId?: string; // ElevenLabs Voice ID
  voiceName?: string;
  voiceProvider?: string; // eg ElevenLabs, Puck, etc.
  tone?: string;
}

// Default fallback for narrator when a novel does not specify one in S3 voice assignments
export const DEFAULT_NARRATOR_VOICE: VoiceAssignment = {
  voiceId: "VzzQxirNxoUBjt9JX9x1",
  voiceName: "Frank Johnson - Deep and Calm",
  voiceProvider: "ElevenLabs",
  tone: "deep, calm, and clear storytelling",
};
