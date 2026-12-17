interface NarrationMediaSessionOptions {
  title: string;
  artist?: string;
  onPlay: () => void;
  onPause: () => void;
}

export function installNarrationMediaSession(options: NarrationMediaSessionOptions): () => void {
  if (typeof navigator === "undefined" || !navigator.mediaSession) return () => {};

  const session = navigator.mediaSession;
  if (typeof MediaMetadata !== "undefined") {
    session.metadata = new MediaMetadata({
      title: options.title,
      artist: options.artist,
      album: "Novel Navigator",
    });
  }

  const registered: MediaSessionAction[] = [];
  for (const [action, handler] of [
    ["play", options.onPlay],
    ["pause", options.onPause],
  ] as const) {
    try {
      session.setActionHandler(action, handler);
      registered.push(action);
    } catch (error) {
      console.warn(`Media Session ${action} action is unavailable:`, error);
    }
  }

  return () => {
    for (const action of registered) {
      session.setActionHandler(action, null);
    }
    session.metadata = null;
    session.playbackState = "none";
  };
}

export function setNarrationMediaPlaybackState(state: MediaSessionPlaybackState): void {
  if (typeof navigator !== "undefined" && navigator.mediaSession) {
    navigator.mediaSession.playbackState = state;
  }
}
