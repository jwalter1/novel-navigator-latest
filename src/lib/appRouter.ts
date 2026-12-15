import type { BookVersion } from "../types";

export type AppRouteView = "landing" | "book" | "read";
export type ReaderModeParam = "stacked" | "visual";

export interface AppRouteState {
  view: AppRouteView;
  novelId?: string;
  chapter?: number;
  scene?: number;
  dialogue?: number;
  version?: BookVersion;
  mode?: ReaderModeParam;
}

const VALID_NOVEL_ID_RE = /^[a-z0-9._-]+$/i;

function parsePositiveIntOneBased(raw: string | undefined): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return undefined;
  return parsed - 1;
}

function normalizeNovelIdSegment(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const decoded = decodeURIComponent(raw).trim();
    if (!decoded || decoded.length > 160 || !VALID_NOVEL_ID_RE.test(decoded)) {
      return undefined;
    }
    return decoded;
  } catch {
    return undefined;
  }
}

export function isStandaloneUtilityPath(pathname: string): boolean {
  return (
    /^\/privacy(?:-policy)?\/?$/i.test(pathname) ||
    /^\/(?:support|help)\/?$/i.test(pathname) ||
    /^\/(?:marketing|about)\/?$/i.test(pathname) ||
    /^\/(?:features|guide)\/?$/i.test(pathname) ||
    /^\/(?:intro|introduction|welcome)\/?$/i.test(pathname)
  );
}

/**
 * Parses URL pathname + query string into a normalized SPA route state:
 * - `/` -> landing
 * - `/book/:novelId` -> book menu/title page
 * - `/read/:novelId` or `/read/:novelId/:chapter/:scene/:dialogue` (1-based segments -> 0-based indices)
 */
export function parseAppRoute(
  pathname: string,
  search = "",
): AppRouteState {
  const cleanPath = (pathname || "/").replace(/\/+$/, "") || "/";
  if (cleanPath === "/" || cleanPath === "/index.html") {
    return { view: "landing" };
  }

  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const rawVersion = params.get("version");
  const version: BookVersion | undefined =
    rawVersion === "abridged" || rawVersion === "unabridged"
      ? rawVersion
      : undefined;
  const rawMode = params.get("mode");
  const mode: ReaderModeParam | undefined =
    rawMode === "stacked" || rawMode === "visual" ? rawMode : undefined;

  const segments = cleanPath.split("/").filter(Boolean);
  if (segments[0] === "book" && segments.length === 2) {
    const novelId = normalizeNovelIdSegment(segments[1]);
    if (!novelId) return { view: "landing" };
    return {
      view: "book",
      novelId,
      ...(version ? { version } : {}),
    };
  }

  if (segments[0] === "read" && (segments.length === 2 || segments.length === 5)) {
    const novelId = normalizeNovelIdSegment(segments[1]);
    if (!novelId) return { view: "landing" };
    if (segments.length === 2) {
      return {
        view: "read",
        novelId,
        ...(version ? { version } : {}),
        ...(mode ? { mode } : {}),
      };
    }

    const chapter = parsePositiveIntOneBased(segments[2]);
    const scene = parsePositiveIntOneBased(segments[3]);
    const dialogue = parsePositiveIntOneBased(segments[4]);
    if (
      chapter === undefined ||
      scene === undefined ||
      dialogue === undefined
    ) {
      return {
        view: "read",
        novelId,
        ...(version ? { version } : {}),
        ...(mode ? { mode } : {}),
      };
    }

    return {
      view: "read",
      novelId,
      chapter,
      scene,
      dialogue,
      ...(version ? { version } : {}),
      ...(mode ? { mode } : {}),
    };
  }

  return { view: "landing" };
}

/**
 * Formats an AppRouteState into a normalized root-relative URL string.
 */
export function formatAppRouteUrl(route: AppRouteState): string {
  if (route.view === "landing" || !route.novelId) {
    return "/";
  }

  const encodedId = encodeURIComponent(route.novelId);
  const params = new URLSearchParams();
  if (route.version) {
    params.set("version", route.version);
  }
  if (route.view === "read" && route.mode) {
    params.set("mode", route.mode);
  }
  const qs = params.toString();
  const suffix = qs ? `?${qs}` : "";

  if (route.view === "book") {
    return `/book/${encodedId}${suffix}`;
  }

  if (
    typeof route.chapter === "number" &&
    typeof route.scene === "number" &&
    typeof route.dialogue === "number"
  ) {
    return `/read/${encodedId}/${Math.max(0, route.chapter) + 1}/${Math.max(0, route.scene) + 1}/${Math.max(0, route.dialogue) + 1}${suffix}`;
  }

  return `/read/${encodedId}${suffix}`;
}

export function areAppRoutesEqual(a: AppRouteState, b: AppRouteState): boolean {
  return (
    a.view === b.view &&
    a.novelId === b.novelId &&
    a.chapter === b.chapter &&
    a.scene === b.scene &&
    a.dialogue === b.dialogue &&
    a.version === b.version &&
    a.mode === b.mode
  );
}
