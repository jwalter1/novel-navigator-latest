# 03.2 — App Shell Stores, URL Router & Extracted Reader/Modal Hosts

> **Parent Card**: [`docs/context/03-reader-and-progress-sync.md`](../03-reader-and-progress-sync.md)

## 1. Abstract

Documents the decomposed `src/App.tsx` shell architecture: Zustand UI and reader state stores (`src/stores/useUIStore.ts`, `src/stores/useReaderStore.ts`), History API deep-link URL router (`src/lib/appRouter.ts`, `src/contexts/AppRouterContext.tsx`), extracted auth/session/jump modules (`src/hooks/useAuthAndCloudSync.ts`, `src/hooks/useReadingSessionTracker.ts`, `src/lib/readerJumpResolver.ts`), `src/contexts/AppDomainContext.tsx`, and the three extracted presentation hosts (`src/components/StackedReaderHost.tsx`, `src/components/VisualStageReaderHost.tsx`, `src/components/AppModalsHost.tsx`).

## 2. Design Patterns, Algorithms & Mechanisms

- **Zustand State Slices (`src/stores/useUIStore.ts`, `src/stores/useReaderStore.ts`)**:
  - `useUIStore` owns modal visibility flags, active tab/target IDs, theme (`isDarkMode`), reader view mode (`stacked` | `visual`), and stage texture settings.
  - `useReaderStore` owns active novel metadata/content, 0-based reading coordinates (`currentChapterIndex`, `currentSceneIndex`, `currentDialogueIndex`), shelves (`pinnedNovelIds`, `currentlyReadingNovelIds`), and audio/pacing state.
  - Every setter implements React `Dispatch<SetStateAction<T>>` via `resolveUpdater()` so extracted hosts and legacy effects interoperate without wrapper shims.
- **Deep-Link URL Router (`src/lib/appRouter.ts`, `src/contexts/AppRouterContext.tsx`)**:
  - Pure bidirectional parser/formatter supporting `/` (landing), `/book/:novelId`, `/read/:novelId`, and `/read/:novelId/:chapter/:scene/:dialogue` (1-based URL segments converted to 0-based indices) plus `?version=` and `?mode=` query params.
  - Mounted at root in `src/main.tsx` via `<AppRouterProvider>`; ignores standalone utility paths (`/privacy`, `/support`, `/about`, `/marketing`).
- **Extracted Domain Hooks & Jump Resolver**:
  - `src/hooks/useAuthAndCloudSync.ts`: Firebase auth listener, cloud pull/reconciliation, and `syncOutboxService` flush orchestration (receives `user`/`setUser` from `App.tsx` to avoid circular dependency with `useCatalogState`).
  - `src/hooks/useReadingSessionTracker.ts`: Reading session timers, goal progress banners, and session persistence.
  - `src/lib/readerJumpResolver.ts`: Pure multi-tier coordinate resolver (exact line check skipping `-intro` scenes → scored full-novel passage search with chapter/scene title bonuses → fuzzy `matchQuoteToChapters` fallback → title fallback).
- **Domain Context & Three Extracted Hosts**:
  - `src/contexts/AppDomainContext.tsx` exposes shared reader refs, computed passage/character values, annotation sets, and action callbacks to descendant hosts.
  - `src/components/StackedReaderHost.tsx`: Lazy-loads `StackedReaderView` + `ReaderSideNotesPanel` and manages debounced scroll-focus TTS prefetch.
  - `src/components/VisualStageReaderHost.tsx`: Renders `StageTextureOverlay`, background/spotlight layers, `VisualStageHeader`, character portraits/dossiers, dialogue box, `ReaderBottomControls`, and docked Shakespeare/side-notes panels.
  - `src/components/AppModalsHost.tsx`: Mounted once unconditionally inside `<AppDomainProvider>` (replacing 4 duplicate `renderModals()` sites) to own all 22 lazy-loaded modals, touch/selection popups, banners, and offline indicator.

## 3. End-to-End Data Path & Control Sequence

1. **URL Hydration & Sync**: `AppRouterProvider` parses `window.location` on load and `popstate`; `src/App.tsx` hydrates the matching novel/view/coordinates and calls `syncRoute()` (pushing major view transitions and replacing passage-advance URLs).
2. **Reading & Modal Dispatch**: Reader interactions mutate `useUIStore` / `useReaderStore` directly or invoke callbacks from `useAppDomain()`, updating `StackedReaderHost`, `VisualStageReaderHost`, and `AppModalsHost` without prop-drilling through `src/App.tsx`.
3. **Verification**: `tests/appRouterAndStores.test.ts` verifies URL round-trips, jump coordinate resolution, Zustand store updaters, `App.tsx` delegation, and dark + warm parchment light-mode preservation across the hosts.

## 4. Pitfalls & Gotchas

- **Single Unconditional `<AppModalsHost />` Mount**: Keep `<AppModalsHost />` mounted once inside `<AppDomainProvider>` rather than per-view so open modals (e.g., Library Search, Auth, Settings) never unmount during Landing ↔ Book Menu ↔ Reader transitions.
- **Avoid Circular Hook Dependency**: `useCatalogState` needs `user` before `useAuthAndCloudSync` initializes; keep `user`/`setUser` owned in `src/App.tsx` and passed into both hooks.
- **Dual-Theme Parity Across Extracted Hosts**: Preserve both `dark:*` classes and warm parchment light-mode tokens (`#faf7f2`, `#f4efe6`, `#decaa9`, `#dcc7a5`, `#2d241c`, `#5c4d3c`, `light-vellum-*`) whenever editing `VisualStageReaderHost.tsx` or `AppModalsHost.tsx`.
