import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  areAppRoutesEqual,
  formatAppRouteUrl,
  isStandaloneUtilityPath,
  parseAppRoute,
} from "../src/lib/appRouter.ts";
import { resolveJumpCoordinates } from "../src/lib/readerJumpResolver.ts";
import {
  ADMIN_ACTIVE_TAB_STORAGE_KEY,
  ADMIN_PANEL_OPEN_STORAGE_KEY,
  ADMIN_SELECTED_NOVEL_STORAGE_KEY,
  DEFAULT_ADMIN_ACTIVE_TAB,
  DEFAULT_ADMIN_NOVEL_ID,
  readInitialAdminActiveTab,
  readInitialAdminNovelId,
  readStoredAdminPanelOpen,
  useUIStore,
} from "../src/stores/useUIStore.ts";
import { useReaderStore } from "../src/stores/useReaderStore.ts";
import type { Novel } from "../src/types.ts";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function makeSampleNovel(): Novel {
  return {
    metadata: {
      id: "sample-novel",
      title: "Sample Novel",
      author: "Test Author",
      year: "1890",
      description: "Test description",
      coverImage: "/images/covers/sample.jpg",
      accentColor: "#5c4d3c",
    },
    version: "unabridged",
    characters: {},
    chapters: [
      {
        id: "ch-1",
        title: "Chapter 1: The Harbor",
        scenes: [
          {
            id: "ch-1-intro",
            title: "Chapter 1 Intro",
            background: "/bg/intro.jpg",
            dialogue: [
              {
                id: "d-intro-0",
                speaker: "Narrator",
                text: "Fog rolled silently across the harbor piers at dawn.",
              },
            ],
          },
          {
            id: "ch-1-sc-1",
            title: "The Old Pier",
            background: "/bg/pier.jpg",
            dialogue: [
              {
                id: "d-1-0",
                speaker: "Narrator",
                text: "Fog rolled silently across the harbor piers at dawn.",
              },
              {
                id: "d-1-1",
                speaker: "Captain",
                text: "We cast off before the tide turns against us, lads.",
              },
            ],
          },
        ],
      },
      {
        id: "ch-2",
        title: "Chapter 2: Open Water",
        scenes: [
          {
            id: "ch-2-sc-1",
            title: "The Quarterdeck",
            background: "/bg/deck.jpg",
            dialogue: [
              {
                id: "d-2-0",
                speaker: "First Mate",
                text: "The barometer has dropped three points since midnight, Captain.",
              },
              {
                id: "d-2-1",
                speaker: "Captain",
                text: "Reef the topsails and keep a steady watch on the northern horizon.",
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("appRouter URL parsing and formatting", () => {
  it("parses landing, book, and read routes with 1-based to 0-based coordinate conversion", () => {
    expect(parseAppRoute("/")).toEqual({ view: "landing" });
    expect(parseAppRoute("/index.html")).toEqual({ view: "landing" });
    expect(parseAppRoute("/unknown/path")).toEqual({ view: "landing" });

    expect(parseAppRoute("/book/moby-dick", "?version=abridged")).toEqual({
      view: "book",
      novelId: "moby-dick",
      version: "abridged",
    });

    expect(parseAppRoute("/read/moby-dick", "?version=unabridged&mode=visual")).toEqual({
      view: "read",
      novelId: "moby-dick",
      version: "unabridged",
      mode: "visual",
    });

    expect(parseAppRoute("/read/pride-and-prejudice/3/2/5", "?mode=stacked")).toEqual({
      view: "read",
      novelId: "pride-and-prejudice",
      chapter: 2,
      scene: 1,
      dialogue: 4,
      mode: "stacked",
    });
  });

  it("handles invalid segments, zero/negative indices, and invalid query values safely", () => {
    expect(parseAppRoute("/book/bad%20id%20with%20spaces")).toEqual({ view: "landing" });
    expect(parseAppRoute("/read/moby-dick/0/1/1", "?version=other&mode=invalid")).toEqual({
      view: "read",
      novelId: "moby-dick",
    });
    expect(parseAppRoute("/read/moby-dick/abc/2/3")).toEqual({
      view: "read",
      novelId: "moby-dick",
    });
  });

  it("round-trips formatted URLs and detects route equality", () => {
    const readRoute = {
      view: "read" as const,
      novelId: "animal-farm",
      chapter: 1,
      scene: 0,
      dialogue: 3,
      version: "abridged" as const,
      mode: "visual" as const,
    };
    const url = formatAppRouteUrl(readRoute);
    expect(url).toBe("/read/animal-farm/2/1/4?version=abridged&mode=visual");

    const [pathname, search] = url.split("?");
    const reparsed = parseAppRoute(pathname, search ? `?${search}` : "");
    expect(areAppRoutesEqual(readRoute, reparsed)).toBe(true);

    expect(formatAppRouteUrl({ view: "landing" })).toBe("/");
    expect(formatAppRouteUrl({ view: "book", novelId: "hamlet", version: "unabridged" })).toBe(
      "/book/hamlet?version=unabridged",
    );
    expect(
      areAppRoutesEqual(
        { view: "book", novelId: "hamlet" },
        { view: "book", novelId: "macbeth" },
      ),
    ).toBe(false);
  });

  it("identifies standalone utility paths", () => {
    expect(isStandaloneUtilityPath("/privacy")).toBe(true);
    expect(isStandaloneUtilityPath("/privacy-policy/")).toBe(true);
    expect(isStandaloneUtilityPath("/support")).toBe(true);
    expect(isStandaloneUtilityPath("/help")).toBe(true);
    expect(isStandaloneUtilityPath("/about")).toBe(true);
    expect(isStandaloneUtilityPath("/marketing")).toBe(true);
    expect(isStandaloneUtilityPath("/read/hamlet")).toBe(false);
  });
});

describe("readerJumpResolver coordinate matching", () => {
  it("resolves exact coordinates when direct line matches text", () => {
    const novel = makeSampleNovel();
    const resolved = resolveJumpCoordinates(novel, {
      chapterIndex: 1,
      sceneIndex: 0,
      dialogueIndex: 1,
      matchText: "Reef the topsails and keep a steady watch",
    });
    expect(resolved).toEqual({
      chapterIndex: 1,
      sceneIndex: 0,
      dialogueIndex: 1,
      matchedText: true,
    });
  });

  it("skips intro cards when matchText is provided and resolves to the real scene", () => {
    const novel = makeSampleNovel();
    const resolved = resolveJumpCoordinates(novel, {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      matchText: "Fog rolled silently across the harbor piers at dawn.",
    });
    expect(resolved).toEqual({
      chapterIndex: 0,
      sceneIndex: 1,
      dialogueIndex: 0,
      matchedText: true,
    });
  });

  it("searches across chapters when indices shifted due to edition changes", () => {
    const novel = makeSampleNovel();
    const resolved = resolveJumpCoordinates(novel, {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      chapterTitle: "Chapter 2: Open Water",
      sceneTitle: "The Quarterdeck",
      matchText: "barometer has dropped three points since midnight",
    });
    expect(resolved).toEqual({
      chapterIndex: 1,
      sceneIndex: 0,
      dialogueIndex: 0,
      matchedText: true,
    });
  });

  it("falls back to chapter/scene titles when text does not match and clamps empty novels safely", () => {
    const novel = makeSampleNovel();
    const byTitle = resolveJumpCoordinates(novel, {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 99,
      chapterTitle: "Chapter 2: Open Water",
      sceneTitle: "The Quarterdeck",
      matchText: "nonexistent quote text that appears nowhere",
    });
    expect(byTitle).toEqual({
      chapterIndex: 1,
      sceneIndex: 0,
      dialogueIndex: 1,
      matchedText: false,
    });

    const emptyNovel: Novel = { ...novel, chapters: [] };
    expect(
      resolveJumpCoordinates(emptyNovel, {
        chapterIndex: 5,
        sceneIndex: 3,
        dialogueIndex: 2,
      }),
    ).toEqual({
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      matchedText: false,
    });
  });
});

describe("Zustand useUIStore and useReaderStore actions", () => {
  beforeEach(() => {
    useUIStore.setState({
      isMenuOpen: true,
      isDarkMode: true,
      isSettingsOpen: false,
      stageTextureIntensity: 0.5,
      activeBookmarkTab: "highlights",
    });
    useReaderStore.setState({
      selectedNovelId: null,
      currentChapterIndex: 0,
      currentSceneIndex: 0,
      currentDialogueIndex: 0,
      readingSpeed: 1.0,
      pinnedNovelIds: [],
    });
  });

  it("supports direct values, functional updaters, dark mode toggling, and clamped texture intensity in useUIStore", () => {
    useUIStore.getState().setIsSettingsOpen(true);
    expect(useUIStore.getState().isSettingsOpen).toBe(true);

    useUIStore.getState().setIsSettingsOpen((prev) => !prev);
    expect(useUIStore.getState().isSettingsOpen).toBe(false);

    useUIStore.getState().toggleDarkMode();
    expect(useUIStore.getState().isDarkMode).toBe(false);

    useUIStore.getState().changeStageTextureIntensity(999);
    expect(useUIStore.getState().stageTextureIntensity).toBeLessThanOrEqual(1);
    useUIStore.getState().changeStageTextureIntensity(-5);
    expect(useUIStore.getState().stageTextureIntensity).toBeGreaterThanOrEqual(0);
  });

  it("supports direct values and functional updaters in useReaderStore", () => {
    useReaderStore.getState().setSelectedNovelId("moby-dick");
    useReaderStore.getState().setCurrentChapterIndex((c) => c + 2);
    useReaderStore.getState().setPinnedNovelIds((prev) => [...prev, "moby-dick"]);
    useReaderStore.getState().setReadingSpeed(1.25);

    const state = useReaderStore.getState();
    expect(state.selectedNovelId).toBe("moby-dick");
    expect(state.currentChapterIndex).toBe(2);
    expect(state.pinnedNovelIds).toEqual(["moby-dick"]);
    expect(state.readingSpeed).toBe(1.25);
  });

  it("persists and reloads Asset Admin selected book, tab, and open state via localStorage", () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      get length() {
        return store.size;
      },
    } as Storage;

    const originalStorageDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    Object.defineProperty(globalThis, "localStorage", {
      value: mockStorage,
      configurable: true,
      writable: true,
    });

    try {
      expect(readInitialAdminNovelId()).toBe(DEFAULT_ADMIN_NOVEL_ID);
      expect(readInitialAdminActiveTab()).toBe(DEFAULT_ADMIN_ACTIVE_TAB);
      expect(readStoredAdminPanelOpen()).toBe(false);

      useUIStore.getState().setAdminNovelId("moby-dick");
      useUIStore.getState().setAdminActiveTab("voices");
      useUIStore.getState().setIsAdminOpen(true);

      expect(mockStorage.getItem(ADMIN_SELECTED_NOVEL_STORAGE_KEY)).toBe("moby-dick");
      expect(mockStorage.getItem(ADMIN_ACTIVE_TAB_STORAGE_KEY)).toBe("voices");
      expect(mockStorage.getItem(ADMIN_PANEL_OPEN_STORAGE_KEY)).toBe("true");

      expect(readInitialAdminNovelId()).toBe("moby-dick");
      expect(readInitialAdminActiveTab()).toBe("voices");
      expect(readStoredAdminPanelOpen()).toBe(true);

      // Closing Asset Admin clears open flag while keeping remembered book and tab
      useUIStore.getState().setIsAdminOpen(false);
      expect(readStoredAdminPanelOpen()).toBe(false);
      expect(readInitialAdminNovelId()).toBe("moby-dick");
      expect(readInitialAdminActiveTab()).toBe("voices");

      // Invalid stored values fall back cleanly to safe defaults
      mockStorage.setItem(ADMIN_ACTIVE_TAB_STORAGE_KEY, "nonexistent-tab");
      mockStorage.setItem(ADMIN_SELECTED_NOVEL_STORAGE_KEY, "   ");
      expect(readInitialAdminActiveTab()).toBe(DEFAULT_ADMIN_ACTIVE_TAB);
      expect(readInitialAdminNovelId()).toBe(DEFAULT_ADMIN_NOVEL_ID);
    } finally {
      if (originalStorageDescriptor) {
        Object.defineProperty(globalThis, "localStorage", originalStorageDescriptor);
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    }
  });
});

describe("App shell decomposition & extracted host invariants", () => {
  it("verifies App.tsx wires Zustand stores, URL router, domain hooks, AppDomainProvider, and extracted hosts", () => {
    const appSrc = readSrc("src/App.tsx");
    const requiredTokens = [
      "useUIStore",
      "useReaderStore",
      "useAppRouter",
      "useAuthAndCloudSync",
      "useReadingSessionTracker",
      "resolveJumpCoordinates",
      "AppDomainProvider",
      "<StackedReaderHost",
      "<VisualStageReaderHost",
      "<AppModalsHost",
    ];
    for (const token of requiredTokens) {
      expect(appSrc, `src/App.tsx should wire ${token}`).toContain(token);
    }

    const mainSrc = readSrc("src/main.tsx");
    expect(mainSrc).toContain("AppRouterProvider");
  });

  it("preserves dual-theme styling (dark mode + warm parchment light mode) in extracted reader and modal hosts", () => {
    const hostFiles = [
      "src/components/StackedReaderHost.tsx",
      "src/components/VisualStageReaderHost.tsx",
      "src/components/AppModalsHost.tsx",
    ];
    for (const rel of hostFiles) {
      const src = readSrc(rel);
      expect(src, `${rel} must use useAppDomain`).toContain("useAppDomain");
      expect(src, `${rel} must use useUIStore`).toContain("useUIStore");
    }

    const stageSrc = readSrc("src/components/VisualStageReaderHost.tsx");
    expect(stageSrc).toMatch(/\bdark:|isDarkMode\b/);
    expect(stageSrc).toMatch(/#(faf7f2|f4efe6|decaa9|dcc7a5|2d241c|5c4d3c)|light-vellum/i);

    const modalsSrc = readSrc("src/components/AppModalsHost.tsx");
    expect(modalsSrc).toMatch(/\bdark:|isDarkMode\b/);
    expect(modalsSrc).toMatch(/#(faf7f2|f4efe6|decaa9|dcc7a5|2d241c|5c4d3c)|light-vellum/i);
  });
});
