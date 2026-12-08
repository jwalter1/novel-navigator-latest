import React, { useRef } from "react";
import {
  motion,
  AnimatePresence,
  useIsPresent,
  Variants,
} from "motion/react";
import { cn } from "@/lib/utils";

export type PageTurnDirection = 1 | -1;

interface ReadingCoordinates {
  novelId: string | null;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
}

/**
 * Tracks whether the reader navigated forward (+1) or backward (-1) across
 * linear reading steps, scene/chapter boundaries, and direct page jumps.
 * Leaves direction untouched on unrelated re-renders (e.g. audio/read-along ticks).
 */
export function useDialoguePageDirection(
  coords: ReadingCoordinates,
): PageTurnDirection {
  const prevCoordsRef = useRef<ReadingCoordinates | null>(null);
  const directionRef = useRef<PageTurnDirection>(1);

  const prev = prevCoordsRef.current;
  if (!prev) {
    prevCoordsRef.current = coords;
  } else if (
    prev.novelId !== coords.novelId ||
    prev.chapterIndex !== coords.chapterIndex ||
    prev.sceneIndex !== coords.sceneIndex ||
    prev.dialogueIndex !== coords.dialogueIndex
  ) {
    if (prev.novelId !== coords.novelId) {
      directionRef.current = 1;
    } else if (coords.chapterIndex !== prev.chapterIndex) {
      directionRef.current = coords.chapterIndex > prev.chapterIndex ? 1 : -1;
    } else if (coords.sceneIndex !== prev.sceneIndex) {
      directionRef.current = coords.sceneIndex > prev.sceneIndex ? 1 : -1;
    } else {
      directionRef.current = coords.dialogueIndex >= prev.dialogueIndex ? 1 : -1;
    }
    prevCoordsRef.current = coords;
  }

  return directionRef.current;
}

const pageTurnVariants: Variants = {
  enter: ({
    direction,
    reducedMotion,
  }: {
    direction: PageTurnDirection;
    reducedMotion: boolean;
  }) =>
    reducedMotion
      ? {
          opacity: 0,
        }
      : {
          opacity: 0,
          x: direction * 14,
        },
  center: ({
    reducedMotion,
  }: {
    direction: PageTurnDirection;
    reducedMotion: boolean;
  }) =>
    reducedMotion
      ? {
          opacity: 1,
          transition: {
            duration: 0.12,
            ease: "easeOut",
          },
        }
      : {
          opacity: 1,
          x: 0,
          transition: {
            duration: 0.22,
            ease: [0.22, 1, 0.36, 1],
            opacity: { duration: 0.18, ease: "easeOut" },
          },
        },
  exit: ({
    direction,
    reducedMotion,
  }: {
    direction: PageTurnDirection;
    reducedMotion: boolean;
  }) =>
    reducedMotion
      ? {
          opacity: 0,
          transition: {
            duration: 0.08,
            ease: "easeIn",
          },
        }
      : {
          opacity: 0,
          x: direction * -10,
          transition: {
            duration: 0.11,
            ease: [0.4, 0, 1, 1],
          },
        },
};

interface DialoguePageTurnFrameProps {
  pageKey: string;
  direction: PageTurnDirection;
  reducedMotion: boolean;
  children: React.ReactNode;
}

const DialoguePageTurnFrame = React.forwardRef<
  HTMLDivElement,
  DialoguePageTurnFrameProps
>(function DialoguePageTurnFrame(
  { direction, reducedMotion, children },
  ref,
) {
  const isPresent = useIsPresent();

  return (
    <motion.div
      ref={ref}
      custom={{ direction, reducedMotion }}
      variants={pageTurnVariants}
      initial="enter"
      animate="center"
      exit="exit"
      style={{
        willChange: reducedMotion ? "opacity" : "transform, opacity",
      }}
      className={cn(
        "relative w-full h-full flex-1 min-h-0 flex flex-col",
        !isPresent &&
          "pointer-events-none select-none [&_*]:!pointer-events-none",
      )}
    >
      {children}
    </motion.div>
  );
});

interface DialoguePageTurnContainerProps {
  pageKey: string;
  direction: PageTurnDirection;
  reducedMotion: boolean;
  className?: string;
  children: React.ReactNode;
}

export const DialoguePageTurnContainer: React.FC<
  DialoguePageTurnContainerProps
> = ({ pageKey, direction, reducedMotion, className, children }) => {
  return (
    <div
      className={cn(
        "relative flex-1 min-h-0 min-w-0 w-full h-full flex flex-col overflow-hidden",
        className,
      )}
    >
      <AnimatePresence
        mode="wait"
        custom={{ direction, reducedMotion }}
        initial={false}
      >
        <DialoguePageTurnFrame
          key={pageKey}
          pageKey={pageKey}
          direction={direction}
          reducedMotion={reducedMotion}
        >
          {children}
        </DialoguePageTurnFrame>
      </AnimatePresence>
    </div>
  );
};

interface PageTurnSheenProps {
  direction: PageTurnDirection;
  isDarkMode: boolean;
  reducedMotion: boolean;
}

/**
 * Subtle directional paper-sheen highlight that sweeps across the dialogue
 * card edge during a page turn to evoke turned parchment catching light.
 */
export const PageTurnSheen: React.FC<PageTurnSheenProps> = ({
  direction,
  isDarkMode,
  reducedMotion,
}) => {
  if (reducedMotion) return null;

  return (
    <motion.div
      aria-hidden="true"
      initial={{
        opacity: 0.16,
        x: direction > 0 ? "50%" : "-50%",
      }}
      animate={{
        opacity: 0,
        x: direction > 0 ? "-60%" : "60%",
      }}
      transition={{
        duration: 0.3,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={cn(
        "absolute inset-y-0 w-2/3 pointer-events-none z-20",
        isDarkMode
          ? "bg-gradient-to-r from-transparent via-[#f3e5cc]/12 to-transparent"
          : "bg-gradient-to-r from-transparent via-[#8b6b3e]/10 to-transparent",
      )}
    />
  );
};
