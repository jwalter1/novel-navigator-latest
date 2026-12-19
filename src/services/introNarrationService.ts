/**
 * Service for generating and managing intro narration audio
 * This uses the existing backend ElevenLabs TTS API
 */

export interface IntroNarrationSegment {
  id: string;
  videoId: string;
  startSec: number;
  endSec: number;
  text: string;
  durationSec: number;
}

/**
 * Generates narration audio for a text segment using the backend ElevenLabs API
 */
export async function generateNarrationAudio(
  text: string,
  voiceName: string = "Frank Johnson - Deep and Calm",
): Promise<Blob | null> {
  try {
    console.log(
      `[IntroNarration] Generating audio for: "${text.substring(0, 50)}..."`,
    );

    const response = await fetch("/api/tts/elevenlabs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        voiceName,
        modelId: "eleven_monolingual_v1",
        voiceSettings: {
          stability: 0.5,
          similarity_boost: 0.75,
        },
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error(`[IntroNarration] API Error:`, errorData);
      return null;
    }

    return await response.blob();
  } catch (error) {
    console.error(`[IntroNarration] Failed to generate audio:`, error);
    return null;
  }
}

/**
 * Uploads generated audio to S3
 */
export async function uploadNarrationAudioToS3(
  audioBlob: Blob,
  segmentId: string,
): Promise<string | null> {
  try {
    const formData = new FormData();
    formData.append("file", audioBlob, `${segmentId}.mp3`);

    const response = await fetch(
      `/api/s3/upload?key=backgrounds/intro-narration/${segmentId}.mp3`,
      {
        method: "POST",
        body: formData,
      },
    );

    if (!response.ok) {
      console.error(`[IntroNarration] S3 upload failed for ${segmentId}`);
      return null;
    }

    return `/api/s3/get?key=backgrounds/intro-narration/${segmentId}.mp3`;
  } catch (error) {
    console.error(`[IntroNarration] Failed to upload to S3:`, error);
    return null;
  }
}

/**
 * Gets the S3 URL for a narration audio segment
 */
export function getNarrationAudioUrl(segmentId: string): string {
  return `/api/s3/get?key=backgrounds/intro-narration/${segmentId}.mp3`;
}

/**
 * Preloads narration audio for a video
 */
export async function preloadVideoNarrations(
  segments: IntroNarrationSegment[],
): Promise<Map<string, HTMLAudioElement>> {
  const audioMap = new Map<string, HTMLAudioElement>();

  for (const segment of segments) {
    const audioUrl = getNarrationAudioUrl(segment.id);
    const audio = new Audio(audioUrl);
    audio.preload = "auto";
    audioMap.set(segment.id, audio);
  }

  return audioMap;
}

/**
 * Plays narration audio for a specific segment
 */
export async function playNarration(
  audioMap: Map<string, HTMLAudioElement>,
  segmentId: string,
): Promise<void> {
  const audio = audioMap.get(segmentId);
  if (!audio) {
    console.warn(`[IntroNarration] Audio not found for segment: ${segmentId}`);
    return;
  }

  // Stop any currently playing audio
  audioMap.forEach((a) => {
    if (!a.paused) a.pause();
  });

  audio.currentTime = 0;
  await audio.play().catch((error) => {
    console.error(`[IntroNarration] Playback error:`, error);
  });
}

/**
 * Checks if narration is available for a segment
 */
export async function checkNarrationAvailability(
  segmentId: string,
): Promise<boolean> {
  try {
    const response = await fetch(getNarrationAudioUrl(segmentId), {
      method: "HEAD",
    });
    return response.ok;
  } catch (error) {
    return false;
  }
}
