export type SessionGoalStatus = "idle" | "running" | "paused" | "completed";

export interface SessionGoalTimerState {
  status: SessionGoalStatus;
  targetSeconds: number;
  remainingSeconds: number;
  endsAtMs: number | null;
  label: string;
  chimeEnabled: boolean;
  pauseAudioOnFinish: boolean;
  pausedByReading: boolean;
  completedAtMs: number | null;
  bannerDismissed: boolean;
}

type Listener = () => void;
type CompletionListener = (state: SessionGoalTimerState) => void;

const listeners = new Set<Listener>();
const completionListeners = new Set<CompletionListener>();

let state: SessionGoalTimerState = {
  status: "idle",
  targetSeconds: 15 * 60,
  remainingSeconds: 0,
  endsAtMs: null,
  label: "",
  chimeEnabled: true,
  pauseAudioOnFinish: false,
  pausedByReading: false,
  completedAtMs: null,
  bannerDismissed: false,
};

let tickIntervalId: number | null = null;

function emitChange() {
  listeners.forEach((listener) => listener());
}

function playGentleSessionChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Warm two-note bell chime (C5 -> G5) with soft exponential decay
    const notes = [
      { freq: 523.25, start: 0, duration: 1.4, peak: 0.11 },
      { freq: 783.99, start: 0.22, duration: 1.8, peak: 0.09 },
      { freq: 1046.5, start: 0.44, duration: 2.0, peak: 0.05 },
    ];

    notes.forEach(({ freq, start, duration, peak }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(peak, now + start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + start);
      osc.stop(now + start + duration + 0.05);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 2800);
  } catch {
    // Audio playback blocked or unavailable; visual completion banner still notifies user
  }
}

function stopTicker() {
  if (tickIntervalId !== null && typeof window !== "undefined") {
    window.clearInterval(tickIntervalId);
    tickIntervalId = null;
  }
}

function syncTick() {
  if (state.status !== "running" || state.endsAtMs === null) {
    stopTicker();
    return;
  }

  const now = Date.now();
  const remainingMs = state.endsAtMs - now;

  if (remainingMs <= 0) {
    stopTicker();
    const completedState: SessionGoalTimerState = {
      ...state,
      status: "completed",
      remainingSeconds: 0,
      endsAtMs: null,
      completedAtMs: now,
      bannerDismissed: false,
    };
    state = completedState;
    if (completedState.chimeEnabled) {
      playGentleSessionChime();
    }
    emitChange();
    completionListeners.forEach((cb) => cb(completedState));
    return;
  }

  const nextSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  if (nextSeconds !== state.remainingSeconds) {
    state = {
      ...state,
      remainingSeconds: nextSeconds,
    };
    emitChange();
  }
}

function ensureTicker() {
  if (typeof window === "undefined") return;
  if (tickIntervalId !== null) return;
  tickIntervalId = window.setInterval(syncTick, 250);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.status === "running") {
      syncTick();
    }
  });
}

export function getSessionGoalTimerSnapshot(): SessionGoalTimerState {
  return state;
}

export function subscribeSessionGoalTimer(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function onSessionGoalComplete(listener: CompletionListener): () => void {
  completionListeners.add(listener);
  return () => {
    completionListeners.delete(listener);
  };
}

export function startSessionGoal(
  durationMinutes: number,
  options?: {
    label?: string;
    chimeEnabled?: boolean;
    pauseAudioOnFinish?: boolean;
  },
) {
  const clampedMinutes = Math.max(1, Math.min(240, Math.round(durationMinutes)));
  const totalSeconds = clampedMinutes * 60;
  const now = Date.now();

  state = {
    status: "running",
    targetSeconds: totalSeconds,
    remainingSeconds: totalSeconds,
    endsAtMs: now + totalSeconds * 1000,
    label: options?.label !== undefined ? options.label.trim() : state.label,
    chimeEnabled:
      options?.chimeEnabled !== undefined
        ? options.chimeEnabled
        : state.chimeEnabled,
    pauseAudioOnFinish:
      options?.pauseAudioOnFinish !== undefined
        ? options.pauseAudioOnFinish
        : state.pauseAudioOnFinish,
    pausedByReading: false,
    completedAtMs: null,
    bannerDismissed: false,
  };

  ensureTicker();
  emitChange();
}

export function pauseSessionGoal() {
  if (state.status !== "running" || state.endsAtMs === null) return;
  const remaining = Math.max(
    1,
    Math.ceil((state.endsAtMs - Date.now()) / 1000),
  );
  stopTicker();
  state = {
    ...state,
    status: "paused",
    remainingSeconds: remaining,
    endsAtMs: null,
    pausedByReading: false,
  };
  emitChange();
}

export function pauseSessionGoalForReadingPause() {
  if (state.status !== "running" || state.endsAtMs === null) return;
  const remaining = Math.max(
    1,
    Math.ceil((state.endsAtMs - Date.now()) / 1000),
  );
  stopTicker();
  state = {
    ...state,
    status: "paused",
    remainingSeconds: remaining,
    endsAtMs: null,
    pausedByReading: true,
  };
  emitChange();
}

export function resumeSessionGoalFromReadingPause() {
  if (
    state.status !== "paused" ||
    !state.pausedByReading ||
    state.remainingSeconds <= 0
  ) {
    return;
  }
  state = {
    ...state,
    status: "running",
    endsAtMs: Date.now() + state.remainingSeconds * 1000,
    pausedByReading: false,
  };
  ensureTicker();
  emitChange();
}

export function resumeSessionGoal() {
  if (state.status !== "paused" || state.remainingSeconds <= 0) return;
  state = {
    ...state,
    status: "running",
    endsAtMs: Date.now() + state.remainingSeconds * 1000,
    pausedByReading: false,
  };
  ensureTicker();
  emitChange();
}

export function addSessionGoalMinutes(minutes: number) {
  const deltaSeconds = Math.max(60, Math.round(minutes) * 60);

  if (state.status === "completed") {
    const now = Date.now();
    state = {
      ...state,
      status: "running",
      targetSeconds: state.targetSeconds + deltaSeconds,
      remainingSeconds: deltaSeconds,
      endsAtMs: now + deltaSeconds * 1000,
      pausedByReading: false,
      completedAtMs: null,
      bannerDismissed: false,
    };
    ensureTicker();
    emitChange();
    return;
  }

  if (state.status === "running" && state.endsAtMs !== null) {
    const newEndsAt = state.endsAtMs + deltaSeconds * 1000;
    const newRemaining = Math.max(1, Math.ceil((newEndsAt - Date.now()) / 1000));
    state = {
      ...state,
      targetSeconds: state.targetSeconds + deltaSeconds,
      remainingSeconds: newRemaining,
      endsAtMs: newEndsAt,
    };
    emitChange();
    return;
  }

  if (state.status === "paused") {
    state = {
      ...state,
      targetSeconds: state.targetSeconds + deltaSeconds,
      remainingSeconds: state.remainingSeconds + deltaSeconds,
    };
    emitChange();
  }
}

export function resetSessionGoal() {
  if (state.status === "idle") return;
  const target = Math.max(60, state.targetSeconds);
  const now = Date.now();
  state = {
    ...state,
    status: "running",
    remainingSeconds: target,
    endsAtMs: now + target * 1000,
    pausedByReading: false,
    completedAtMs: null,
    bannerDismissed: false,
  };
  ensureTicker();
  emitChange();
}

export function clearSessionGoal() {
  stopTicker();
  state = {
    ...state,
    status: "idle",
    remainingSeconds: 0,
    endsAtMs: null,
    pausedByReading: false,
    completedAtMs: null,
    bannerDismissed: true,
  };
  emitChange();
}

export function dismissSessionGoalBanner(clearAfterDismiss = false) {
  if (clearAfterDismiss) {
    clearSessionGoal();
    return;
  }
  state = {
    ...state,
    bannerDismissed: true,
  };
  emitChange();
}

export function setSessionGoalPreferences(prefs: {
  chimeEnabled?: boolean;
  pauseAudioOnFinish?: boolean;
}) {
  state = {
    ...state,
    chimeEnabled:
      prefs.chimeEnabled !== undefined
        ? prefs.chimeEnabled
        : state.chimeEnabled,
    pauseAudioOnFinish:
      prefs.pauseAudioOnFinish !== undefined
        ? prefs.pauseAudioOnFinish
        : state.pauseAudioOnFinish,
  };
  emitChange();
}

export function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatGoalDurationLabel(totalSeconds: number): string {
  const mins = Math.max(1, Math.round(totalSeconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs} hr${hrs > 1 ? "s" : ""}`;
}
