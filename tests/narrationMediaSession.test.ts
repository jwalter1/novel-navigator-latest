import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installNarrationMediaSession,
  setNarrationMediaPlaybackState,
} from "../src/lib/narrationMediaSession.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("narration media session", () => {
  it("registers playback controls and clears them when the reader closes", () => {
    const handlers = new Map<string, (() => void) | null>();
    const session = {
      metadata: null,
      playbackState: "none",
      setActionHandler: vi.fn((action: string, handler: (() => void) | null) => {
        handlers.set(action, handler);
      }),
    };
    vi.stubGlobal("navigator", { mediaSession: session });
    vi.stubGlobal("MediaMetadata", class {
      constructor(public values: MediaMetadataInit) {}
    });

    const onPlay = vi.fn();
    const onPause = vi.fn();
    const cleanup = installNarrationMediaSession({
      title: "A Book",
      artist: "An Author",
      onPlay,
      onPause,
    });
    expect(session.metadata).toMatchObject({
      values: { title: "A Book", artist: "An Author", album: "Novel Navigator" },
    });
    handlers.get("play")?.();
    handlers.get("pause")?.();
    expect(onPlay).toHaveBeenCalledOnce();
    expect(onPause).toHaveBeenCalledOnce();

    setNarrationMediaPlaybackState("playing");
    expect(session.playbackState).toBe("playing");
    cleanup();
    expect(handlers.get("play")).toBeNull();
    expect(handlers.get("pause")).toBeNull();
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
  });

  it("works when the browser lacks Media Session support", () => {
    vi.stubGlobal("navigator", {});
    expect(() => {
      const cleanup = installNarrationMediaSession({
        title: "A Book",
        onPlay: () => {},
        onPause: () => {},
      });
      setNarrationMediaPlaybackState("paused");
      cleanup();
    }).not.toThrow();
  });

  it("keeps supported controls when one action is unsupported", () => {
    const setActionHandler = vi.fn((action: string) => {
      if (action === "pause") throw new Error("unsupported");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("navigator", {
      mediaSession: { metadata: null, playbackState: "none", setActionHandler },
    });
    const cleanup = installNarrationMediaSession({
      title: "A Book",
      onPlay: () => {},
      onPause: () => {},
    });
    cleanup();
    expect(setActionHandler).toHaveBeenCalledWith("play", null);
    expect(setActionHandler).not.toHaveBeenCalledWith("pause", null);
    expect(warn).toHaveBeenCalledOnce();
  });
});
