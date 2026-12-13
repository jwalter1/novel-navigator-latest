import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AppRouteState,
  areAppRoutesEqual,
  formatAppRouteUrl,
  isStandaloneUtilityPath,
  parseAppRoute,
  type ReaderModeParam,
} from "../lib/appRouter";
import type { BookVersion } from "../types";

export interface AppRouterContextValue {
  route: AppRouteState;
  initialRoute: AppRouteState;
  navigateToLanding: (options?: { replace?: boolean }) => void;
  navigateToBookMenu: (
    novelId: string,
    version?: BookVersion,
    options?: { replace?: boolean },
  ) => void;
  navigateToReader: (
    params: {
      novelId: string;
      chapter?: number;
      scene?: number;
      dialogue?: number;
      version?: BookVersion;
      mode?: ReaderModeParam;
    },
    options?: { replace?: boolean },
  ) => void;
  syncRouteState: (next: AppRouteState, options?: { replace?: boolean }) => void;
  subscribePopState: (listener: (route: AppRouteState) => void) => () => void;
}

const AppRouterContext = createContext<AppRouterContextValue | null>(null);

function readBrowserRoute(): AppRouteState {
  if (typeof window === "undefined") {
    return { view: "landing" };
  }
  if (isStandaloneUtilityPath(window.location.pathname)) {
    return { view: "landing" };
  }
  return parseAppRoute(window.location.pathname, window.location.search);
}

export function AppRouterProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialRouteRef = useRef<AppRouteState>(readBrowserRoute());
  const [route, setRoute] = useState<AppRouteState>(initialRouteRef.current);
  const routeRef = useRef<AppRouteState>(route);
  routeRef.current = route;
  const popListenersRef = useRef<Set<(nextRoute: AppRouteState) => void>>(
    new Set(),
  );

  const commitRoute = useCallback(
    (next: AppRouteState, options?: { replace?: boolean }) => {
      if (areAppRoutesEqual(routeRef.current, next)) return;
      const targetUrl = formatAppRouteUrl(next);
      const shouldReplace =
        options?.replace ??
        // Stepping dialogue coordinates within the same active book replaces history
        // so browser Back navigates cleanly from Reader -> Book Menu -> Landing.
        (routeRef.current.view === next.view &&
          routeRef.current.novelId === next.novelId);

      routeRef.current = next;
      setRoute(next);

      if (
        typeof window !== "undefined" &&
        !isStandaloneUtilityPath(window.location.pathname)
      ) {
        const currentFull = `${window.location.pathname}${window.location.search}`;
        if (currentFull !== targetUrl) {
          try {
            if (shouldReplace) {
              window.history.replaceState({ nnRoute: next }, "", targetUrl);
            } else {
              window.history.pushState({ nnRoute: next }, "", targetUrl);
            }
          } catch {
            // Ignore history restrictions in sandboxed environments
          }
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const parsed = readBrowserRoute();
      routeRef.current = parsed;
      setRoute(parsed);
      popListenersRef.current.forEach((listener) => {
        try {
          listener(parsed);
        } catch {
          // Isolate popstate listener failures
        }
      });
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigateToLanding = useCallback(
    (options?: { replace?: boolean }) => {
      commitRoute({ view: "landing" }, options);
    },
    [commitRoute],
  );

  const navigateToBookMenu = useCallback(
    (novelId: string, version?: BookVersion, options?: { replace?: boolean }) => {
      commitRoute({ view: "book", novelId, version }, options);
    },
    [commitRoute],
  );

  const navigateToReader = useCallback(
    (
      params: {
        novelId: string;
        chapter?: number;
        scene?: number;
        dialogue?: number;
        version?: BookVersion;
        mode?: ReaderModeParam;
      },
      options?: { replace?: boolean },
    ) => {
      commitRoute(
        {
          view: "read",
          novelId: params.novelId,
          chapter: params.chapter,
          scene: params.scene,
          dialogue: params.dialogue,
          version: params.version,
          mode: params.mode,
        },
        options,
      );
    },
    [commitRoute],
  );

  const subscribePopState = useCallback(
    (listener: (nextRoute: AppRouteState) => void) => {
      popListenersRef.current.add(listener);
      return () => {
        popListenersRef.current.delete(listener);
      };
    },
    [],
  );

  const value = useMemo<AppRouterContextValue>(
    () => ({
      route,
      initialRoute: initialRouteRef.current,
      navigateToLanding,
      navigateToBookMenu,
      navigateToReader,
      syncRouteState: commitRoute,
      subscribePopState,
    }),
    [
      route,
      navigateToLanding,
      navigateToBookMenu,
      navigateToReader,
      commitRoute,
      subscribePopState,
    ],
  );

  return (
    <AppRouterContext.Provider value={value}>
      {children}
    </AppRouterContext.Provider>
  );
}

export function useAppRouter(): AppRouterContextValue {
  const ctx = useContext(AppRouterContext);
  if (!ctx) {
    throw new Error("useAppRouter must be used inside <AppRouterProvider>");
  }
  return ctx;
}
