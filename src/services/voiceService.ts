import { uploadMetadata, getS3Metadata } from './imageService';
import { getAssignmentsKey } from '../lib/resolutionUtils';

export interface VoiceAssignment {
  voiceId?: string; // ElevenLabs Voice ID
  voiceName?: string; // Human-readable ElevenLabs voice name (especially for Voice Library voices)
  voiceProvider?: string; // eg ElevenLabs, Puck, etc.
  tone?: string;
  updatedAt?: string;
}

export type AllVoiceAssignments = Record<string, Record<string, VoiceAssignment>>;

const ALL_VOICES_S3_KEY = 'metadata/all_voice_assignments.json';

export async function saveAllVoiceAssignments(assignments: AllVoiceAssignments): Promise<void> {
  try {
    console.log(`[VoiceService] Saving all voice assignments to S3: ${ALL_VOICES_S3_KEY}`);
    await uploadMetadata(ALL_VOICES_S3_KEY, assignments);
  } catch (error) {
    console.error(`[VoiceService] Failed to save all voice assignments to S3: ${error}`);
  }
}

export async function loadAllVoiceAssignments(): Promise<AllVoiceAssignments | null> {
  try {
    const s3Data = await getS3Metadata(ALL_VOICES_S3_KEY);
    if (s3Data) {
      console.log(`[VoiceService] Loaded all voice assignments from S3`);
      return s3Data as AllVoiceAssignments;
    }
  } catch (error) {
    console.warn(`[VoiceService] Failed to load all voice assignments from S3: ${error}`);
  }
  return null;
}

export async function loadNovelVoiceAssignments(novelId: string, version: string = 'abridged'): Promise<Record<string, VoiceAssignment> | null> {
  const s3Key = getAssignmentsKey(novelId, version);
  try {
    const s3Data = await getS3Metadata(s3Key);
    if (s3Data && (s3Data as any).voices) {
      console.log(`[VoiceService] Loaded voice assignments from ${s3Key} for novel: ${novelId}`);
      return (s3Data as any).voices as Record<string, VoiceAssignment>;
    }
  } catch (error) {
    console.warn(`[VoiceService] Failed to load novel-specific assignments: ${s3Key}, ${error}`);
  }
  return null;
}

// Deprecated: Individual novel loading (kept for compatibility during migration, but should be phased out)
export async function loadNovelVoiceConfigOld(novelId: string): Promise<Record<string, string> | null> {
  const s3Key = `metadata/${novelId}_voices.json`;
  try {
    const s3Data = await getS3Metadata(s3Key);
    return s3Data ? (s3Data as any).voiceMappings : null;
  } catch (error) {
    return null;
  }
}
