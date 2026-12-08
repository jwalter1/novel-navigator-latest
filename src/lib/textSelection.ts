export interface TextOffsetRange {
  start: number;
  end: number;
}

export interface SelectionToolbarLayout {
  x: number;
  y: number;
  placement: "above" | "below";
}

export interface SelectionAnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SelectionCharacterOverlayLayout {
  mode: "desktop-row" | "mobile-split" | "mobile-stack";
  menuPlacement: "above" | "below";
  menuStyle: {
    left: number;
    top?: number;
    bottom?: number;
    transformX: string;
    transformY: string;
  };
  cardPlacement: "above" | "below";
  cardStyle: {
    left: number;
    top?: number;
    bottom?: number;
    width: number;
    maxHeight: number;
  };
  menuOrderFirst?: boolean;
}

export interface SelectionHandleCoords {
  start: { x: number; y: number; height: number };
  end: { x: number; y: number; height: number };
}

const WORD_CHAR_REGEX = /[\p{L}\p{N}'’-]/u;

export function getTextNodesInContainer(container: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.TEXT_NODE && (current.textContent?.length ?? 0) > 0) {
      nodes.push(current as Text);
    }
    current = walker.nextNode();
  }
  return nodes;
}

export function getGlobalOffsetFromNodePoint(
  container: HTMLElement,
  targetNode: Node,
  localOffset: number,
): number | null {
  if (!container.contains(targetNode) && container !== targetNode) {
    return null;
  }

  const textNodes = getTextNodesInContainer(container);
  if (textNodes.length === 0) return null;

  if (targetNode.nodeType === Node.TEXT_NODE) {
    let acc = 0;
    for (const tn of textNodes) {
      if (tn === targetNode) {
        return acc + Math.max(0, Math.min(localOffset, tn.length));
      }
      acc += tn.length;
    }
    return null;
  }

  // Element node: resolve child boundary
  const child =
    targetNode.childNodes[Math.min(localOffset, Math.max(0, targetNode.childNodes.length - 1))];
  if (!child) return null;

  let acc = 0;
  for (const tn of textNodes) {
    if (child.contains(tn)) {
      return localOffset >= targetNode.childNodes.length ? acc + tn.length : acc;
    }
    acc += tn.length;
  }
  return null;
}

function getCaretRangeFromViewportPoint(
  clientX: number,
  clientY: number,
): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (
      x: number,
      y: number,
    ) => { offsetNode: Node; offset: number } | null;
  };

  if (typeof document.caretRangeFromPoint === "function") {
    const range = document.caretRangeFromPoint(clientX, clientY);
    if (range) {
      return { node: range.startContainer, offset: range.startOffset };
    }
  }

  if (typeof doc.caretPositionFromPoint === "function") {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      return { node: pos.offsetNode, offset: pos.offset };
    }
  }

  return null;
}

export function getOffsetFromPoint(
  container: HTMLElement,
  clientX: number,
  clientY: number,
): number | null {
  const textNodes = getTextNodesInContainer(container);
  if (textNodes.length === 0) return null;

  const caret = getCaretRangeFromViewportPoint(clientX, clientY);
  if (caret && container.contains(caret.node)) {
    const resolved = getGlobalOffsetFromNodePoint(container, caret.node, caret.offset);
    if (resolved !== null) {
      // Verify hit isn't snapped wildly far when touching line padding
      const checkRange = getRangeForOffsets(
        container,
        Math.max(0, resolved - 1),
        Math.min(
          textNodes.reduce((s, n) => s + n.length, 0),
          Math.max(1, resolved),
        ),
      );
      if (checkRange) {
        const rect = checkRange.getBoundingClientRect();
        if (
          clientY >= rect.top - 14 &&
          clientY <= rect.bottom + 14 &&
          clientX >= rect.left - 24 &&
          clientX <= rect.right + 24
        ) {
          return resolved;
        }
      } else {
        return resolved;
      }
    }
  }

  // Fallback: measure character ranges directly to handle touch near margins / line gaps
  let bestOffset: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let running = 0;
  const probe = document.createRange();

  for (const tn of textNodes) {
    const len = tn.length;
    for (let i = 0; i < len; i++) {
      probe.setStart(tn, i);
      probe.setEnd(tn, i + 1);
      const rect = probe.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

      const dx =
        clientX < rect.left
          ? rect.left - clientX
          : clientX > rect.right
            ? clientX - rect.right
            : 0;
      const dy =
        clientY < rect.top
          ? rect.top - clientY
          : clientY > rect.bottom
            ? clientY - rect.bottom
            : 0;

      // Strongly weight vertical line distance so dragging stays on the intended line
      const score = dy * dy * 4 + dx * dx;
      if (score < bestScore) {
        bestScore = score;
        const centerX = rect.left + rect.width / 2;
        bestOffset = clientX > centerX ? running + i + 1 : running + i;
      }
    }
    running += len;
  }

  return bestOffset;
}

export interface ResolvedWordSelection {
  start: number;
  end: number;
  word: string;
  range: Range;
  rect: SelectionAnchorRect;
}

const NON_ALNUM_CHAR_REGEX = /[^\p{L}\p{N}]/u;
const HAS_ALNUM_REGEX = /[\p{L}\p{N}]/u;

export function getWordBoundsAtOffset(text: string, rawOffset: number): TextOffsetRange {
  if (!text) return { start: 0, end: 0 };

  let idx = Math.max(0, Math.min(rawOffset, text.length - 1));

  // If offset fell on whitespace/punctuation, check immediate neighbors for a word
  if (!WORD_CHAR_REGEX.test(text[idx])) {
    if (idx > 0 && WORD_CHAR_REGEX.test(text[idx - 1])) {
      idx = idx - 1;
    } else if (idx + 1 < text.length && WORD_CHAR_REGEX.test(text[idx + 1])) {
      idx = idx + 1;
    } else {
      return { start: idx, end: Math.min(text.length, idx + 1) };
    }
  }

  let start = idx;
  while (start > 0 && WORD_CHAR_REGEX.test(text[start - 1])) {
    start--;
  }

  let end = idx + 1;
  while (end < text.length && WORD_CHAR_REGEX.test(text[end])) {
    end++;
  }

  return { start, end };
}

export function resolveWordSelectionAtPoint(
  container: HTMLElement,
  rawText: string,
  clientX: number,
  clientY: number,
): ResolvedWordSelection | null {
  const sourceText = rawText || container.textContent || "";
  if (!sourceText) return null;

  const offset = getOffsetFromPoint(container, clientX, clientY);
  if (offset === null) return null;

  const bounds = getWordBoundsAtOffset(sourceText, offset);
  let start = Math.max(0, Math.min(bounds.start, sourceText.length));
  let end = Math.max(start, Math.min(bounds.end, sourceText.length));

  while (start < end && NON_ALNUM_CHAR_REGEX.test(sourceText[start])) {
    start += 1;
  }
  while (end > start && NON_ALNUM_CHAR_REGEX.test(sourceText[end - 1])) {
    end -= 1;
  }

  const word = sourceText.slice(start, end);
  if (!word || !HAS_ALNUM_REGEX.test(word)) return null;

  const range = getRangeForOffsets(container, start, end);
  if (!range) return null;

  const clientRects = Array.from(range.getClientRects()).filter(
    (r) => r.width > 0.5 || r.height > 0.5,
  );
  if (clientRects.length === 0) return null;

  const isNearPoint = clientRects.some(
    (r) =>
      clientX >= r.left - 18 &&
      clientX <= r.right + 18 &&
      clientY >= r.top - 14 &&
      clientY <= r.bottom + 14,
  );
  if (!isNearPoint) return null;

  const bounding = range.getBoundingClientRect();
  return {
    start,
    end,
    word,
    range,
    rect: {
      left: bounding.left,
      top: bounding.top,
      right: bounding.right,
      bottom: bounding.bottom,
      width: bounding.width,
      height: bounding.height,
    },
  };
}

export function getRangeForOffsets(
  container: HTMLElement,
  startOffset: number,
  endOffset: number,
): Range | null {
  const start = Math.max(0, Math.min(startOffset, endOffset));
  const end = Math.max(start, endOffset);
  if (end <= start) return null;

  const textNodes = getTextNodesInContainer(container);
  if (textNodes.length === 0) return null;

  let startNode: Text | null = null;
  let startLocal = 0;
  let endNode: Text | null = null;
  let endLocal = 0;

  let acc = 0;
  for (const tn of textNodes) {
    const nextAcc = acc + tn.length;
    if (!startNode && start >= acc && start <= nextAcc) {
      startNode = tn;
      startLocal = start - acc;
    }
    if (!endNode && end >= acc && end <= nextAcc) {
      endNode = tn;
      endLocal = end - acc;
    }
    acc = nextAcc;
    if (startNode && endNode) break;
  }

  if (!startNode || !endNode) return null;

  const range = document.createRange();
  range.setStart(startNode, startLocal);
  range.setEnd(endNode, endLocal);
  return range;
}

export function getHandleCoordsForRange(range: Range): SelectionHandleCoords | null {
  const rects = Array.from(range.getClientRects()).filter(
    (r) => r.width > 0.5 || r.height > 0.5,
  );
  if (rects.length === 0) {
    const fallback = range.getBoundingClientRect();
    if (fallback.width === 0 && fallback.height === 0) return null;
    return {
      start: { x: fallback.left, y: fallback.top, height: fallback.height },
      end: { x: fallback.right, y: fallback.top, height: fallback.height },
    };
  }

  const first = rects[0];
  const last = rects[rects.length - 1];
  return {
    start: { x: first.left, y: first.top, height: first.height },
    end: { x: last.right, y: last.top, height: last.height },
  };
}

export function computeSelectionToolbarLayout(
  rect: Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">,
  viewportWidth = window.innerWidth,
  viewportHeight = window.innerHeight,
  estimatedHeight = 192,
): SelectionToolbarLayout {
  const rawX = rect.left + rect.width / 2;
  const horizontalMargin = Math.min(112, Math.max(96, viewportWidth / 2 - 12));
  const minX = horizontalMargin;
  const maxX = Math.max(minX, viewportWidth - horizontalMargin);
  const clampedX = Math.max(minX, Math.min(maxX, rawX));

  const spaceAbove = rect.top - 58;
  const spaceBelow = viewportHeight - rect.bottom - 18;
  const shouldPlaceAbove =
    spaceAbove >= estimatedHeight ||
    (spaceAbove >= spaceBelow && spaceAbove >= 148);

  if (shouldPlaceAbove) {
    const y = Math.max(estimatedHeight + 16, rect.top - 12);
    return {
      x: clampedX,
      y,
      placement: "above",
    };
  }

  const maxTop = Math.max(16, viewportHeight - estimatedHeight - 16);
  const y = Math.max(16, Math.min(rect.bottom + 14, maxTop));
  return {
    x: clampedX,
    y,
    placement: "below",
  };
}

export function computeCharacterSelectionOverlayLayout(
  rect: SelectionAnchorRect,
  viewportWidth = window.innerWidth,
  viewportHeight = window.innerHeight,
): SelectionCharacterOverlayLayout {
  const menuWidth = viewportWidth >= 640 ? 188 : 178;
  const gap = 10;
  const edgePad = 12;
  const anchorCenterX = rect.left + rect.width / 2;

  if (viewportWidth >= 560) {
    const cardWidth = Math.min(312, Math.max(248, viewportWidth - menuWidth - gap - edgePad * 2));
    const totalWidth = menuWidth + gap + cardWidth;
    const maxGroupLeft = Math.max(edgePad, viewportWidth - totalWidth - edgePad);
    const groupLeft = Math.max(
      edgePad,
      Math.min(maxGroupLeft, anchorCenterX - totalWidth / 2),
    );

    const spaceAbove = rect.top - 58;
    const spaceBelow = viewportHeight - rect.bottom - 18;
    const placeAbove = spaceAbove >= 220 || (spaceAbove >= spaceBelow && spaceAbove >= 170);

    const menuFirst = anchorCenterX <= viewportWidth * 0.58;
    const menuLeft = menuFirst ? groupLeft : groupLeft + cardWidth + gap;
    const cardLeft = menuFirst ? groupLeft + menuWidth + gap : groupLeft;

    if (placeAbove) {
      const bottomOffset = Math.max(16, viewportHeight - rect.top + 12);
      const maxHeight = Math.max(150, Math.min(320, viewportHeight - bottomOffset - 16));
      return {
        mode: "desktop-row",
        menuPlacement: "above",
        menuStyle: {
          left: menuLeft,
          bottom: bottomOffset,
          transformX: "0px",
          transformY: "0px",
        },
        cardPlacement: "above",
        cardStyle: {
          left: cardLeft,
          bottom: bottomOffset,
          width: cardWidth,
          maxHeight,
        },
        menuOrderFirst: menuFirst,
      };
    }

    const topOffset = Math.max(16, Math.min(rect.bottom + 14, viewportHeight - 210));
    const maxHeight = Math.max(150, Math.min(320, viewportHeight - topOffset - 16));
    return {
      mode: "desktop-row",
      menuPlacement: "below",
      menuStyle: {
        left: menuLeft,
        top: topOffset,
        transformX: "0px",
        transformY: "0px",
      },
      cardPlacement: "below",
      cardStyle: {
        left: cardLeft,
        top: topOffset,
        width: cardWidth,
        maxHeight,
      },
      menuOrderFirst: menuFirst,
    };
  }

  // Mobile (< 560px): split card & vertically stacked context menu cleanly on opposite sides when room allows
  const cardWidth = Math.min(316, Math.max(220, viewportWidth - edgePad * 2));
  const cardLeft = Math.max(
    edgePad,
    Math.min(viewportWidth - cardWidth - edgePad, anchorCenterX - cardWidth / 2),
  );
  const menuHalfWidth = menuWidth / 2;
  const menuCenterX = Math.max(
    edgePad + menuHalfWidth,
    Math.min(viewportWidth - edgePad - menuHalfWidth, anchorCenterX),
  );

  const spaceAbove = rect.top - 54;
  const spaceBelow = viewportHeight - rect.bottom - 18;

  if (spaceAbove >= 165 && spaceBelow >= 175) {
    const cardBottom = viewportHeight - rect.top + 10;
    return {
      mode: "mobile-split",
      menuPlacement: "below",
      menuStyle: {
        left: menuCenterX,
        top: Math.min(rect.bottom + 14, viewportHeight - 190),
        transformX: "-50%",
        transformY: "0px",
      },
      cardPlacement: "above",
      cardStyle: {
        left: cardLeft,
        bottom: cardBottom,
        width: cardWidth,
        maxHeight: Math.max(145, Math.min(240, viewportHeight - cardBottom - 12)),
      },
    };
  }

  if (spaceBelow >= spaceAbove) {
    const topOffset = Math.max(14, rect.bottom + 12);
    const available = Math.max(180, viewportHeight - topOffset - 14);
    const cardMaxHeight = Math.max(125, Math.min(200, available - 160));
    return {
      mode: "mobile-stack",
      menuPlacement: "below",
      menuStyle: {
        left: menuCenterX,
        top: topOffset,
        transformX: "-50%",
        transformY: "0px",
      },
      cardPlacement: "below",
      cardStyle: {
        left: cardLeft,
        top: topOffset,
        width: cardWidth,
        maxHeight: cardMaxHeight,
      },
    };
  }

  const bottomOffset = Math.max(14, viewportHeight - rect.top + 10);
  const available = Math.max(180, viewportHeight - bottomOffset - 14);
  const cardMaxHeight = Math.max(125, Math.min(200, available - 160));
  return {
    mode: "mobile-stack",
    menuPlacement: "above",
    menuStyle: {
      left: menuCenterX,
      bottom: bottomOffset,
      transformX: "-50%",
      transformY: "0px",
    },
    cardPlacement: "above",
    cardStyle: {
      left: cardLeft,
      bottom: bottomOffset,
      width: cardWidth,
      maxHeight: cardMaxHeight,
    },
  };
}
