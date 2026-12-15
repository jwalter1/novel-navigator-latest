import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Users,
  Search,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Network,
  ArrowRightLeft,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  UserCheck,
  Crosshair,
  ChevronDown,
} from 'lucide-react';
import { Character } from '../types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { shouldAutoFocusDropdownInput } from '../lib/platform';
import {
  buildRelationshipLinks,
  getCharacterInitials,
  TYPE_CONFIG,
  CharacterNode,
  ConnectionType,
  RelationshipLink,
} from '../lib/relationshipGraph';
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

export type { CharacterNode, ConnectionType, RelationshipLink };
export { TYPE_CONFIG };

interface RelationshipMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  novelId?: string;
  novelTitle: string;
  characters: Record<string, Character>;
  isDarkMode?: boolean;
  initialCharacterId?: string | null;
  resolveCharacterSprite?: (characterId: string) => string;
  assetVersion?: number;
  onOpenDramatisPersonae?: (characterId: string) => void;
}

function compactSvgLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

const MAX_NEIGHBORS_PER_RING_PAGE = 12;

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: RectBox, b: RectBox, pad = 4): boolean {
  return !(
    a.x + a.w / 2 + pad < b.x - b.w / 2 ||
    a.x - a.w / 2 - pad > b.x + b.w / 2 ||
    a.y + a.h / 2 + pad < b.y - b.h / 2 ||
    a.y - a.h / 2 - pad > b.y + b.h / 2
  );
}

export function RelationshipMapModal({
  isOpen,
  onClose,
  novelId,
  novelTitle,
  characters,
  isDarkMode = true,
  initialCharacterId = null,
  resolveCharacterSprite,
  assetVersion = 0,
  onOpenDramatisPersonae,
}: RelationshipMapModalProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [focusedCharId, setFocusedCharId] = useState<string | null>(null);
  const [focusHistory, setFocusHistory] = useState<string[]>([]);
  const [hoveredNeighborId, setHoveredNeighborId] = useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'character' | 'connection'>('character');

  const [castScope, setCastScope] = useState<'all' | 'main'>('main');
  const [activeFilter, setActiveFilter] = useState<ConnectionType | 'all'>('all');
  const [castSearchQuery, setCastSearchQuery] = useState('');
  const [isMobilePickerOpen, setIsMobilePickerOpen] = useState(false);
  const [ringPage, setRingPage] = useState(0);
  const [failedPortraits, setFailedPortraits] = useState<Record<string, boolean>>({});

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragPointerIdRef = useRef<number | null>(null);
  const dragOriginRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number }>({
    clientX: 0,
    clientY: 0,
    panX: 0,
    panY: 0,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const prevNodePositionsRef = useRef<
    Map<string, { x: number; y: number; wasCenter: boolean }>
  >(new Map());

  const characterList = useMemo(() => {
    return Object.values(characters).filter(c => c.id !== 'narrator');
  }, [characters]);

  const charById = useMemo(() => {
    const map = new Map<string, Character>();
    characterList.forEach(c => map.set(c.id, c));
    return map;
  }, [characterList]);

  const getPortraitUrl = useCallback(
    (char: Character | undefined | null): string => {
      if (!char) return '';
      const resolved = resolveCharacterSprite ? resolveCharacterSprite(char.id) : '';
      const candidate = resolved || char.avatarUrl || char.image || '';
      if (!candidate) return '';
      const cacheKey = `${novelTitle}::${char.id}::${candidate}::${assetVersion}`;
      if (failedPortraits[cacheKey]) return '';
      return candidate;
    },
    [resolveCharacterSprite, novelTitle, assetVersion, failedPortraits],
  );

  const markPortraitFailed = useCallback(
    (charId: string, src: string) => {
      if (!src) return;
      const cacheKey = `${novelTitle}::${charId}::${src}::${assetVersion}`;
      setFailedPortraits(prev => (prev[cacheKey] ? prev : { ...prev, [cacheKey]: true }));
    },
    [novelTitle, assetVersion],
  );

  // Build clean, entity-disambiguated relational edges across the cast
  const links = useMemo(() => {
    return buildRelationshipLinks(characters, novelTitle, novelId);
  }, [characters, novelTitle, novelId]);

  // Full-cast degree count per character across the novel
  const allDegreeMap = useMemo(() => {
    const map: Record<string, number> = {};
    links.forEach(l => {
      map[l.source] = (map[l.source] || 0) + 1;
      map[l.target] = (map[l.target] || 0) + 1;
    });
    return map;
  }, [links]);

  // Full cast sorted by richness of connections descending
  const sortedAllCast = useMemo(() => {
    return [...characterList].sort((a, b) => {
      const degDiff = (allDegreeMap[b.id] || 0) - (allDegreeMap[a.id] || 0);
      if (degDiff !== 0) return degDiff;
      return a.name.localeCompare(b.name);
    });
  }, [characterList, allDegreeMap]);

  // Principal / main character IDs (explicit curated/enriched `isMain` with degree fallback)
  const mainCharIds = useMemo(() => {
    const explicitMain = characterList.filter(c => c.isMain === true);
    if (explicitMain.length > 0) {
      return new Set(explicitMain.map(c => c.id));
    }
    const fallbackCount =
      sortedAllCast.length <= 4
        ? Math.max(1, sortedAllCast.length - 1)
        : Math.min(10, Math.max(3, Math.ceil(sortedAllCast.length * 0.45)));
    return new Set(sortedAllCast.slice(0, fallbackCount).map(c => c.id));
  }, [characterList, sortedAllCast]);

  const hasDistinctSupportingCast =
    mainCharIds.size > 0 && mainCharIds.size < characterList.length;

  // Links scoped to active cast filter ('all' vs 'main')
  const scopedLinks = useMemo(() => {
    if (castScope === 'all' || !hasDistinctSupportingCast) return links;
    return links.filter(l => mainCharIds.has(l.source) && mainCharIds.has(l.target));
  }, [links, castScope, mainCharIds, hasDistinctSupportingCast]);

  // Degree count within active cast scope
  const degreeMap = useMemo(() => {
    const map: Record<string, number> = {};
    scopedLinks.forEach(l => {
      map[l.source] = (map[l.source] || 0) + 1;
      map[l.target] = (map[l.target] || 0) + 1;
    });
    return map;
  }, [scopedLinks]);

  // Cast within active scope sorted by connection count descending so protagonists lead
  const sortedCast = useMemo(() => {
    const pool =
      castScope === 'main' && hasDistinctSupportingCast
        ? characterList.filter(c => mainCharIds.has(c.id))
        : characterList;
    return [...pool].sort((a, b) => {
      const scopedDiff = (degreeMap[b.id] || 0) - (degreeMap[a.id] || 0);
      if (scopedDiff !== 0) return scopedDiff;
      const totalDiff = (allDegreeMap[b.id] || 0) - (allDegreeMap[a.id] || 0);
      if (totalDiff !== 0) return totalDiff;
      return a.name.localeCompare(b.name);
    });
  }, [characterList, castScope, hasDistinctSupportingCast, mainCharIds, degreeMap, allDegreeMap]);

  // Filtered cast for the searchable character directory
  const filteredCast = useMemo(() => {
    const q = castSearchQuery.trim().toLowerCase();
    if (!q) return sortedCast;
    return sortedCast.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q),
    );
  }, [sortedCast, castSearchQuery]);

  // Initialize focus when modal opens: compact casts (<= 8 figures) or all-main casts default to 'all'
  useEffect(() => {
    if (!isOpen) return;
    setPan({ x: 0, y: 0 });
    setFocusHistory([]);
    setActiveFilter('all');
    setCastSearchQuery('');
    setIsMobilePickerOpen(false);
    setRingPage(0);
    setSelectedLinkId(null);
    setInspectorTab('character');
    setFailedPortraits({});

    const hasInitial = Boolean(initialCharacterId && charById.has(initialCharacterId));
    const initialIsSupporting = Boolean(
      hasInitial && initialCharacterId && !mainCharIds.has(initialCharacterId),
    );

    const shouldDefaultAll =
      characterList.length <= 8 || !hasDistinctSupportingCast || initialIsSupporting;
    setCastScope(shouldDefaultAll ? 'all' : 'main');

    if (hasInitial && initialCharacterId) {
      setFocusedCharId(initialCharacterId);
    } else {
      const primaryMain = sortedAllCast.find(c => mainCharIds.has(c.id));
      setFocusedCharId(primaryMain?.id || sortedAllCast[0]?.id || null);
    }
  }, [
    isOpen,
    novelTitle,
    initialCharacterId,
    charById,
    mainCharIds,
    sortedAllCast,
    characterList.length,
    hasDistinctSupportingCast,
  ]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isMobilePickerOpen) {
          setIsMobilePickerOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isMobilePickerOpen, onClose]);

  const focusedChar = useMemo(() => {
    if (!focusedCharId) return null;
    return charById.get(focusedCharId) || null;
  }, [focusedCharId, charById]);

  // If a main character in an anthology (e.g. Mother Holle) has 0 main-character ties but >0 full-cast ties,
  // automatically include their direct supporting ties so the canvas is never blank.
  const usingSupportingFallbackForFocused = useMemo(() => {
    if (!focusedChar || castScope !== 'main' || !hasDistinctSupportingCast) return false;
    const hasScopedTies = scopedLinks.some(
      l => l.source === focusedChar.id || l.target === focusedChar.id,
    );
    if (hasScopedTies) return false;
    return (allDegreeMap[focusedChar.id] || 0) > 0;
  }, [focusedChar, castScope, hasDistinctSupportingCast, scopedLinks, allDegreeMap]);

  const effectiveGraphLinks = useMemo(() => {
    if (usingSupportingFallbackForFocused) return links;
    return scopedLinks;
  }, [usingSupportingFallbackForFocused, links, scopedLinks]);

  // All direct ties belonging strictly to the ONE focused character
  const focusedConnections = useMemo(() => {
    if (!focusedChar) return [];
    const results = effectiveGraphLinks
      .filter(l => l.source === focusedChar.id || l.target === focusedChar.id)
      .map(l => {
        const otherId = l.source === focusedChar.id ? l.target : l.source;
        const otherChar = charById.get(otherId);
        if (!otherChar) return null;
        const isSource = l.source === focusedChar.id;
        return {
          link: l,
          otherChar,
          otherDegree: (usingSupportingFallbackForFocused ? allDegreeMap[otherId] : degreeMap[otherId]) || 0,
          label: l.label,
          type: l.type,
          description: l.description,
          perspective: isSource ? l.sourcePerspective : l.targetPerspective,
          otherPerspective: isSource ? l.targetPerspective : l.sourcePerspective,
          isCanonical: Boolean(l.isCanonical),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    results.sort((a, b) => {
      if (a.isCanonical !== b.isCanonical) return a.isCanonical ? -1 : 1;
      const degDiff = b.otherDegree - a.otherDegree;
      if (degDiff !== 0) return degDiff;
      return a.otherChar.name.localeCompare(b.otherChar.name);
    });

    return results;
  }, [
    focusedChar,
    effectiveGraphLinks,
    charById,
    usingSupportingFallbackForFocused,
    allDegreeMap,
    degreeMap,
  ]);

  // Cross-connections between characters attached to the focused character (1-hop induced subgraph)
  const allPeerConnections = useMemo(() => {
    if (!focusedChar || focusedConnections.length < 2) return [];
    const attachedSet = new Set(focusedConnections.map(c => c.otherChar.id));
    return effectiveGraphLinks
      .filter(
        l =>
          l.source !== focusedChar.id &&
          l.target !== focusedChar.id &&
          attachedSet.has(l.source) &&
          attachedSet.has(l.target),
      )
      .map(link => {
        const charA = charById.get(link.source);
        const charB = charById.get(link.target);
        if (!charA || !charB) return null;
        return {
          link,
          charA,
          charB,
          isCanonical: Boolean(link.isCanonical),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [focusedChar, focusedConnections, effectiveGraphLinks, charById]);

  const allSubgraphLinks = useMemo(() => {
    return [
      ...focusedConnections.map(c => c.link),
      ...allPeerConnections.map(p => p.link),
    ];
  }, [focusedConnections, allPeerConnections]);

  const filteredFocusedConnections = useMemo(() => {
    if (activeFilter === 'all') return focusedConnections;
    return focusedConnections.filter(c => c.type === activeFilter);
  }, [focusedConnections, activeFilter]);

  const filteredPeerConnections = useMemo(() => {
    if (activeFilter === 'all') return allPeerConnections;
    return allPeerConnections.filter(p => p.link.type === activeFilter);
  }, [allPeerConnections, activeFilter]);

  const activeNeighborCandidates = useMemo(() => {
    if (activeFilter === 'all') return focusedConnections;
    const peerEndpointIds = new Set<string>();
    filteredPeerConnections.forEach(p => {
      peerEndpointIds.add(p.charA.id);
      peerEndpointIds.add(p.charB.id);
    });
    return focusedConnections.filter(
      c => c.type === activeFilter || peerEndpointIds.has(c.otherChar.id),
    );
  }, [focusedConnections, activeFilter, filteredPeerConnections]);

  const totalRingPages = Math.max(
    1,
    Math.ceil(activeNeighborCandidates.length / MAX_NEIGHBORS_PER_RING_PAGE),
  );
  const safeRingPage = Math.min(ringPage, totalRingPages - 1);

  const visibleRingConnections = useMemo(() => {
    const start = safeRingPage * MAX_NEIGHBORS_PER_RING_PAGE;
    return activeNeighborCandidates.slice(start, start + MAX_NEIGHBORS_PER_RING_PAGE);
  }, [activeNeighborCandidates, safeRingPage]);

  const visiblePeerConnections = useMemo(() => {
    const visibleIds = new Set(visibleRingConnections.map(c => c.otherChar.id));
    const sourcePeers = activeFilter === 'all' ? allPeerConnections : filteredPeerConnections;
    return sourcePeers.filter(p => visibleIds.has(p.charA.id) && visibleIds.has(p.charB.id));
  }, [visibleRingConnections, activeFilter, allPeerConnections, filteredPeerConnections]);

  // Organic 1-hop induced network geometry
  const egoLayout = useMemo(() => {
    const centerX = 380;
    const centerY = 290;
    const count = visibleRingConnections.length;

    if (!focusedChar) {
      return {
        center: null,
        nodes: [] as Array<{
          conn: (typeof visibleRingConnections)[number];
          x: number;
          y: number;
          peerCount: number;
        }>,
        focalEdges: [] as Array<{
          conn: (typeof visibleRingConnections)[number];
          x1: number;
          y1: number;
          x2: number;
          y2: number;
          lx: number;
          ly: number;
          showDefaultLabel: boolean;
          isContextTether: boolean;
        }>,
        peerEdges: [] as Array<{
          peer: (typeof visiblePeerConnections)[number];
          pathD: string;
          lx: number;
          ly: number;
          showDefaultLabel: boolean;
        }>,
      };
    }

    if (count === 0) {
      return {
        center: { char: focusedChar, x: centerX, y: centerY },
        nodes: [],
        focalEdges: [],
        peerEdges: [],
      };
    }

    const peerAdj = new Map<string, Set<string>>();
    visibleRingConnections.forEach(c => peerAdj.set(c.otherChar.id, new Set()));
    visiblePeerConnections.forEach(p => {
      peerAdj.get(p.charA.id)?.add(p.charB.id);
      peerAdj.get(p.charB.id)?.add(p.charA.id);
    });

    const connById = new Map(visibleRingConnections.map(c => [c.otherChar.id, c]));
    const remaining = new Set(visibleRingConnections.map(c => c.otherChar.id));
    const orderedConns: typeof visibleRingConnections = [];

    while (remaining.size > 0) {
      let seedId = '';
      let bestSeedScore = -1;
      remaining.forEach(id => {
        const pDeg = peerAdj.get(id)?.size || 0;
        const c = connById.get(id)!;
        const score = pDeg * 100 + c.otherDegree;
        if (score > bestSeedScore) {
          bestSeedScore = score;
          seedId = id;
        }
      });

      remaining.delete(seedId);
      orderedConns.push(connById.get(seedId)!);

      let grew = true;
      while (grew && remaining.size > 0) {
        grew = false;
        const lastPlacedId = orderedConns[orderedConns.length - 1].otherChar.id;
        let nextId = '';
        let bestAffinity = 0;

        remaining.forEach(candId => {
          const neighbors = peerAdj.get(candId);
          if (!neighbors || neighbors.size === 0) return;
          let affinity = 0;
          if (neighbors.has(lastPlacedId)) affinity += 10;
          orderedConns.forEach(placed => {
            if (neighbors.has(placed.otherChar.id)) affinity += 3;
          });
          if (affinity > bestAffinity) {
            bestAffinity = affinity;
            nextId = candId;
          }
        });

        if (nextId && bestAffinity > 0) {
          remaining.delete(nextId);
          orderedConns.push(connById.get(nextId)!);
          grew = true;
        }
      }
    }

    const positions = orderedConns.map((conn, idx) => {
      const pDeg = peerAdj.get(conn.otherChar.id)?.size || 0;
      const angle = (idx / count) * 2 * Math.PI - Math.PI / 2;
      const radiusFactor =
        count <= 4
          ? 0.94
          : pDeg >= 2
            ? 0.88
            : idx % 2 === 0
              ? 1.04
              : 0.92;
      const rx = 232 * radiusFactor;
      const ry = 182 * radiusFactor;
      return {
        id: conn.otherChar.id,
        conn,
        x: centerX + rx * Math.cos(angle),
        y: centerY + ry * Math.sin(angle),
        peerCount: pDeg,
      };
    });

    const idxById = new Map(positions.map((p, i) => [p.id, i]));

    for (let step = 0; step < 60; step++) {
      const fx = new Array<number>(count).fill(0);
      const fy = new Array<number>(count).fill(0);
      const damping = 1 - step / 85;

      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          const dx = positions[j].x - positions[i].x;
          const dy = positions[j].y - positions[i].y;
          const normDx = dx / 1.32;
          const normDy = dy;
          const distSq = normDx * normDx + normDy * normDy + 1;
          const dist = Math.sqrt(distSq);

          let repulse = 2800 / (distSq + 250);
          if (dist < 115) {
            repulse += (115 - dist) * 0.45;
          }
          const ux = (dx / (Math.hypot(dx, dy) || 1)) * repulse;
          const uy = (dy / (Math.hypot(dx, dy) || 1)) * repulse;
          fx[i] -= ux;
          fy[i] -= uy;
          fx[j] += ux;
          fy[j] += uy;
        }
      }

      for (const peer of visiblePeerConnections) {
        const ia = idxById.get(peer.charA.id);
        const ib = idxById.get(peer.charB.id);
        if (ia === undefined || ib === undefined) continue;
        const dx = positions[ib].x - positions[ia].x;
        const dy = positions[ib].y - positions[ia].y;
        const dist = Math.hypot(dx, dy) || 1;
        const targetDist = 148;
        const pull = (dist - targetDist) * 0.045;
        const ux = (dx / dist) * pull;
        const uy = (dy / dist) * pull;
        fx[ia] += ux;
        fy[ia] += uy;
        fx[ib] -= ux;
        fy[ib] -= uy;
      }

      for (let i = 0; i < count; i++) {
        const dx = positions[i].x - centerX;
        const dy = positions[i].y - centerY;
        const ellipDist = Math.hypot(dx / 1.26, dy) || 1;
        const idealDist = positions[i].peerCount >= 2 ? 168 : 192;
        const radialPull = (idealDist - ellipDist) * 0.08;
        fx[i] += (dx / ellipDist) * radialPull;
        fy[i] += (dy / ellipDist) * radialPull;

        positions[i].x = Math.max(88, Math.min(672, positions[i].x + fx[i] * damping));
        positions[i].y = Math.max(58, Math.min(510, positions[i].y + fy[i] * damping));

        const cdx = positions[i].x - centerX;
        const cdy = positions[i].y - centerY;
        const cDist = Math.hypot(cdx / 1.18, cdy) || 1;
        if (cDist < 132) {
          const scale = 132 / cDist;
          positions[i].x = Math.max(88, Math.min(672, centerX + cdx * scale));
          positions[i].y = Math.max(58, Math.min(510, centerY + cdy * scale));
        }
      }
    }

    const posById = new Map(positions.map(p => [p.id, p]));

    const occupied: RectBox[] = [
      { x: centerX, y: centerY, w: 92, h: 92 },
      { x: centerX, y: centerY + 49, w: 150, h: 28 },
    ];
    positions.forEach(p => {
      const disp = compactSvgLabel(p.conn.otherChar.name, 20);
      const bw = Math.max(76, disp.length * 6.1 + 16);
      occupied.push({ x: p.x, y: p.y, w: 50, h: 50 });
      occupied.push({ x: p.x, y: p.y + 35, w: bw + 6, h: 22 });
    });

    const focalEdges = positions.map((p, idx) => {
      const candidateTs = idx % 2 === 0 ? [0.48, 0.37, 0.6] : [0.56, 0.42, 0.66];
      let chosenLx = centerX + (p.x - centerX) * candidateTs[0];
      let chosenLy = centerY + (p.y - centerY) * candidateTs[0];
      let placed = false;

      const isContextTether = activeFilter !== 'all' && p.conn.type !== activeFilter;

      if (!isContextTether) {
        for (const t of candidateTs) {
          const cx = centerX + (p.x - centerX) * t;
          const cy = centerY + (p.y - centerY) * t;
          const box: RectBox = { x: cx, y: cy, w: 108, h: 20 };
          if (!occupied.some(o => rectsOverlap(box, o, 3))) {
            chosenLx = cx;
            chosenLy = cy;
            occupied.push(box);
            placed = true;
            break;
          }
        }
      }

      return {
        conn: p.conn,
        x1: centerX,
        y1: centerY,
        x2: p.x,
        y2: p.y,
        lx: chosenLx,
        ly: chosenLy,
        showDefaultLabel: placed,
        isContextTether,
      };
    });

    const peerEdges = visiblePeerConnections.map(peer => {
      const pa = posById.get(peer.charA.id)!;
      const pb = posById.get(peer.charB.id)!;
      const mx = (pa.x + pb.x) / 2;
      const my = (pa.y + pb.y) / 2;

      let outX = mx - centerX;
      let outY = my - centerY;
      let outLen = Math.hypot(outX, outY);

      if (outLen < 12) {
        outX = -(pb.y - pa.y);
        outY = pb.x - pa.x;
        outLen = Math.hypot(outX, outY) || 1;
      }
      outX /= outLen;
      outY /= outLen;

      const abx = pb.x - pa.x;
      const aby = pb.y - pa.y;
      const abLenSq = abx * abx + aby * aby || 1;
      const proj = Math.max(
        0,
        Math.min(1, ((centerX - pa.x) * abx + (centerY - pa.y) * aby) / abLenSq),
      );
      const closestX = pa.x + proj * abx;
      const closestY = pa.y + proj * aby;
      const distToCenter = Math.hypot(closestX - centerX, closestY - centerY);

      const bow = distToCenter < 115 ? 68 + (115 - distToCenter) * 0.75 : 26;

      const qx = Math.max(44, Math.min(716, mx + outX * bow));
      const qy = Math.max(32, Math.min(548, my + outY * bow));

      const lx = 0.25 * pa.x + 0.5 * qx + 0.25 * pb.x;
      const ly = 0.25 * pa.y + 0.5 * qy + 0.25 * pb.y;

      const peerBox: RectBox = { x: lx, y: ly, w: 98, h: 18 };
      let showDefaultLabel = false;
      if (!occupied.some(o => rectsOverlap(peerBox, o, 3))) {
        occupied.push(peerBox);
        showDefaultLabel = true;
      }

      return {
        peer,
        pathD: `M ${pa.x} ${pa.y} Q ${qx} ${qy} ${pb.x} ${pb.y}`,
        lx,
        ly,
        showDefaultLabel,
      };
    });

    return {
      center: {
        char: focusedChar,
        x: centerX,
        y: centerY,
      },
      nodes: positions,
      focalEdges,
      peerEdges,
    };
  }, [focusedChar, visibleRingConnections, visiblePeerConnections, activeFilter]);

  const activeSelectedLink = useMemo(() => {
    if (!selectedLinkId) return null;
    return effectiveGraphLinks.find(l => l.id === selectedLinkId) || null;
  }, [selectedLinkId, effectiveGraphLinks]);

  const handleChangeCastScope = (nextScope: 'all' | 'main') => {
    if (nextScope === castScope) return;
    setCastScope(nextScope);
    setRingPage(0);
    setHoveredNeighborId(null);
    setHoveredLinkId(null);

    if (nextScope === 'main') {
      if (selectedLinkId) {
        const currentLink = links.find(l => l.id === selectedLinkId);
        if (
          !currentLink ||
          !mainCharIds.has(currentLink.source) ||
          !mainCharIds.has(currentLink.target)
        ) {
          setSelectedLinkId(null);
          setInspectorTab('character');
        }
      }

      const mainHistory = focusHistory.filter(id => mainCharIds.has(id));
      setFocusHistory(mainHistory);

      if (!focusedCharId || !mainCharIds.has(focusedCharId)) {
        const snapshot = new Map<string, { x: number; y: number; wasCenter: boolean }>();
        if (egoLayout.center) {
          snapshot.set(egoLayout.center.char.id, {
            x: egoLayout.center.x,
            y: egoLayout.center.y,
            wasCenter: true,
          });
        }
        for (const n of egoLayout.nodes) {
          snapshot.set(n.conn.otherChar.id, { x: n.x, y: n.y, wasCenter: false });
        }
        prevNodePositionsRef.current = snapshot;

        const fallbackMain =
          mainHistory[mainHistory.length - 1] ||
          sortedAllCast.find(c => mainCharIds.has(c.id))?.id ||
          null;
        setFocusedCharId(fallbackMain);
        setSelectedLinkId(null);
        setInspectorTab('character');
        setPan({ x: 0, y: 0 });
      }
    }
  };

  const handleFocusCharacter = (charId: string, pushHistory = true) => {
    if (charId === focusedCharId) {
      setSelectedLinkId(null);
      setInspectorTab('character');
      return;
    }
    // Snapshot current canvas coordinates so the new focal character glides into center
    // and existing/previous center nodes smoothly glide to their new orbital spots.
    const snapshot = new Map<string, { x: number; y: number; wasCenter: boolean }>();
    if (egoLayout.center) {
      snapshot.set(egoLayout.center.char.id, {
        x: egoLayout.center.x,
        y: egoLayout.center.y,
        wasCenter: true,
      });
    }
    for (const n of egoLayout.nodes) {
      snapshot.set(n.conn.otherChar.id, { x: n.x, y: n.y, wasCenter: false });
    }
    prevNodePositionsRef.current = snapshot;

    if (pushHistory && focusedCharId) {
      setFocusHistory(prev => [...prev.slice(-14), focusedCharId]);
    }
    // If focusing a supporting character while in 'main' scope, expand to 'all' so they appear in cast rail
    if (castScope === 'main' && hasDistinctSupportingCast && !mainCharIds.has(charId)) {
      setCastScope('all');
    }
    setFocusedCharId(charId);
    setHoveredNeighborId(null);
    setHoveredLinkId(null);
    setSelectedLinkId(null);
    setInspectorTab('character');
    setActiveFilter('all');
    setRingPage(0);
    setPan({ x: 0, y: 0 });
    setIsMobilePickerOpen(false);
  };

  const handleStepBack = () => {
    if (focusHistory.length === 0) return;
    const prevId = focusHistory[focusHistory.length - 1];
    setFocusHistory(prev => prev.slice(0, -1));
    handleFocusCharacter(prevId, false);
  };

  const handleSelectLink = (linkId: string) => {
    setSelectedLinkId(linkId);
    setInspectorTab('connection');
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element | null;
    if (target?.closest('[data-interactive="true"]')) return;
    dragPointerIdRef.current = e.pointerId;
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    setIsDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on synthetic events
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || dragPointerIdRef.current !== e.pointerId) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const scaleX = rect && rect.width > 0 ? 760 / rect.width : 1;
    const scaleY = rect && rect.height > 0 ? 580 / rect.height : 1;
    const scale = Math.max(scaleX, scaleY);
    const dx = (e.clientX - dragOriginRef.current.clientX) * scale;
    const dy = (e.clientY - dragOriginRef.current.clientY) * scale;
    setPan({
      x: Math.max(-420, Math.min(420, dragOriginRef.current.panX + dx)),
      y: Math.max(-340, Math.min(340, dragOriginRef.current.panY + dy)),
    });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current === e.pointerId) {
      dragPointerIdRef.current = null;
      setIsDragging(false);
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || Math.abs(e.deltaY) > 4) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom(z => Math.max(0.7, Math.min(1.9, +(z + delta).toFixed(2))));
    }
  };

  if (!isOpen) return null;

  const previousFocusChar =
    focusHistory.length > 0
      ? charById.get(focusHistory[focusHistory.length - 1]) || null
      : null;

  const renderAvatarBadge = (
    char: Character | undefined | null,
    sizeClass: string,
    textClass: string,
  ) => {
    const portraitUrl = getPortraitUrl(char);
    return (
      <div
        className={cn(
          'rounded-full shrink-0 flex items-center justify-center text-white font-bold font-sans overflow-hidden border',
          isDarkMode ? 'border-[#332a22]' : 'border-[#9b7d53]',
          sizeClass,
          textClass,
        )}
        style={{ backgroundColor: char?.color || '#8b7355' }}
      >
        {portraitUrl && char ? (
          <img
            src={portraitUrl}
            alt={char.name}
            className="w-full h-full object-cover object-top"
            onError={() => markPortraitFailed(char.id, portraitUrl)}
          />
        ) : (
          <span>{getCharacterInitials(char?.name || '')}</span>
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      <div
        className={cn(
          'fixed inset-0 z-[250] flex items-center justify-center modal-safe-backdrop overflow-hidden',
          isMaximized && 'modal-maximized-backdrop',
        )}
        onPointerDown={e => e.stopPropagation()}
        onPointerUp={e => e.stopPropagation()}
        onClick={e => e.stopPropagation()}
      >
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 bg-black/75 backdrop-blur-md"
          onClick={onClose}
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.98, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={{ duration: 0.2 }}
          className={cn(
            'relative w-full max-w-7xl h-[92vh] max-h-[min(900px,var(--modal-safe-max-h))] shadow-2xl flex flex-col overflow-hidden border',
            isDarkMode
              ? 'bg-[#141210] border-[#2c241c] text-[#ece6dd]'
              : 'bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109]',
            isMaximized && 'modal-maximized-panel',
          )}
        >
          {/* Header Bar */}
          <header
            className={cn(
              'px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0',
              isDarkMode
                ? 'border-[#2c241c] bg-[#191613]'
                : 'border-[#ae926a] bg-[#d0ba97]',
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  'w-9 h-9 border flex items-center justify-center shrink-0',
                  isDarkMode
                    ? 'bg-[#241e19] border-[#382e24] text-[#d4c5b0]'
                    : 'bg-[#decaa9] border-[#9b7d53] text-[#78350f]',
                )}
              >
                <Network className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h3 className="text-base md:text-lg font-serif font-bold tracking-tight truncate leading-tight">
                    Relationship Map
                  </h3>
                  <span
                    className={cn(
                      'text-xs font-sans hidden sm:inline',
                      isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                    )}
                  >
                    <span aria-hidden="true">· </span>
                    {novelTitle}
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">
                      {castScope === 'main' && hasDistinctSupportingCast
                        ? `${sortedCast.length} Principal Figures`
                        : `${characterList.length} Figures`}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">{scopedLinks.length} Ties</span>
                  </span>
                </div>
                <p
                  className={cn(
                    'hidden sm:block text-xs font-sans truncate mt-0.5',
                    isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                  )}
                >
                  Connected character web — showing focused ties and links among attached figures
                </p>
              </div>
            </div>

            {/* Zoom & Close Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div
                className={cn(
                  'flex items-center border p-0.5',
                  isDarkMode
                    ? 'border-[#2c241c] bg-[#120f0d]'
                    : 'border-[#9b7d53] bg-[#decaa9]',
                )}
              >
                <button
                  type="button"
                  onClick={() => setZoom(z => Math.max(0.7, +(z - 0.15).toFixed(2)))}
                  className={cn(
                    'p-1.5 transition-colors',
                    isDarkMode
                      ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-white'
                      : 'text-[#4a3f35] hover:bg-[#b99d73] hover:text-black',
                  )}
                  title="Zoom Out"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="hidden sm:inline text-[11px] font-mono tabular-nums px-1.5 opacity-80">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom(z => Math.min(1.9, +(z + 0.15).toFixed(2)))}
                  className={cn(
                    'p-1.5 transition-colors',
                    isDarkMode
                      ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-white'
                      : 'text-[#4a3f35] hover:bg-[#b99d73] hover:text-black',
                  )}
                  title="Zoom In"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className={cn(
                    'p-1.5 transition-colors',
                    isDarkMode
                      ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-white'
                      : 'text-[#4a3f35] hover:bg-[#b99d73] hover:text-black',
                  )}
                  title="Reset Canvas Center"
                  aria-label="Reset view"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <ModalMaximizeButton
                isMaximized={isMaximized}
                onToggle={toggleMaximize}
                className={cn(
                  'w-9 h-9 rounded-none transition-colors',
                  isDarkMode
                    ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-white'
                    : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-black',
                )}
              />

              <ModalCloseButton
                onClick={onClose}
                isDarkMode={isDarkMode}
                shape="square"
                ariaLabel="Close Relationship Map"
              />
            </div>
          </header>

          {/* Main 3-Pane Workspace: Cast Directory (Desktop) + Focus Graph + Inspector */}
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden relative">
            {/* Left Rail (lg+): Searchable Cast Focus Directory */}
            <aside
              className={cn(
                'hidden lg:flex w-64 shrink-0 flex-col min-h-0 border-r',
                isDarkMode
                  ? 'border-[#2c241c] bg-[#171411]'
                  : 'border-[#ae926a] bg-[#cbb38e]',
              )}
            >
              <div
                className={cn(
                  'p-3 border-b shrink-0 space-y-2',
                  isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                )}
              >
                <div className="flex items-center justify-between text-[11px] uppercase tracking-widest font-sans font-semibold opacity-70">
                  <span>
                    {castScope === 'main' && hasDistinctSupportingCast
                      ? 'Principal Figures'
                      : 'Focus Character'}
                  </span>
                  <span className="tabular-nums font-mono">{filteredCast.length}</span>
                </div>
                <div className="relative">
                  <Search
                    className={cn(
                      'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                      isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]',
                    )}
                  />
                  <input
                    type="text"
                    placeholder="Find in cast..."
                    value={castSearchQuery}
                    onChange={e => setCastSearchQuery(e.target.value)}
                    aria-label="Filter cast list"
                    className={cn(
                      'w-full h-9 pl-8 pr-7 text-xs font-sans border outline-none transition-colors',
                      isDarkMode
                        ? 'bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59] focus:border-[#8b7355]'
                        : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109] placeholder:text-[#8c7d6b] focus:border-[#6e5f4d]',
                    )}
                  />
                  {castSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setCastSearchQuery('')}
                      aria-label="Clear character search"
                      className={cn(
                        'absolute right-2 top-1/2 -translate-y-1/2',
                        isDarkMode
                          ? 'text-[#8c7d6b] hover:text-white'
                          : 'text-[#786b59] hover:text-black',
                      )}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div
                className={cn(
                  'flex-1 min-h-0 overflow-y-auto divide-y',
                  isDarkMode ? 'divide-[#26201b]' : 'divide-[#e6dfd3]/70',
                )}
              >
                {filteredCast.length === 0 ? (
                  <p className="p-4 text-xs text-center opacity-60 font-sans">
                    No matching characters.
                  </p>
                ) : (
                  filteredCast.map(char => {
                    const isFocused = focusedCharId === char.id;
                    const scopedCount = degreeMap[char.id] || 0;
                    const fullCount = allDegreeMap[char.id] || 0;
                    const tieCount = scopedCount > 0 ? scopedCount : fullCount;

                    return (
                      <button
                        key={char.id}
                        type="button"
                        onClick={() => handleFocusCharacter(char.id)}
                        className={cn(
                          'w-full text-left px-3.5 py-2.5 flex items-center gap-2.5 transition-colors',
                          isFocused
                            ? isDarkMode
                              ? 'bg-[#26201b] text-[#ece6dd]'
                              : 'bg-[#decaa9] text-[#1b1109]'
                            : isDarkMode
                              ? 'text-[#cfc5b7] hover:bg-[#1e1915] hover:text-white'
                              : 'text-[#2e2720] hover:bg-[#b99d73] hover:text-black',
                        )}
                      >
                        {renderAvatarBadge(char, 'w-7 h-7', 'text-[10px]')}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-serif font-semibold truncate">
                            {char.name}
                          </div>
                          <div
                            className={cn(
                              'text-[11px] font-sans tabular-nums',
                              isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                            )}
                          >
                            {tieCount} {tieCount === 1 ? 'tie' : 'ties'}
                          </div>
                        </div>
                        {isFocused && (
                          <Crosshair
                            className={cn(
                              'w-3.5 h-3.5 shrink-0',
                              isDarkMode ? 'text-amber-400' : 'text-amber-700',
                            )}
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* Center Workspace: Focused Constellation Canvas */}
            <div className="flex-1 min-w-0 flex flex-col overflow-hidden relative">
              {/* Focus Control & Filter Bar */}
              <div
                className={cn(
                  'px-3.5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-sans shrink-0 relative z-20',
                  isDarkMode
                    ? 'border-[#2c241c] bg-[#171411]'
                    : 'border-[#ae926a] bg-[#f8f5ee]',
                )}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {/* Mobile/Tablet Focus Switcher Button */}
                  <div className="relative lg:hidden">
                    <button
                      type="button"
                      onClick={() => setIsMobilePickerOpen(o => !o)}
                      className={cn(
                        'h-8 px-2.5 border flex items-center gap-1.5 text-xs font-serif font-semibold transition-colors whitespace-nowrap shrink-0 max-w-[200px]',
                        isDarkMode
                          ? 'bg-[#241e19] border-[#3d3329] text-[#ece6dd] hover:bg-[#2c241c]'
                          : 'bg-[#decaa9] border-[#c9beae] text-[#1b1109] hover:bg-[#b99d73]',
                      )}
                    >
                      <Crosshair
                        className={cn(
                          'w-3.5 h-3.5 shrink-0',
                          isDarkMode ? 'text-amber-400' : 'text-amber-700',
                        )}
                      />
                      <span className="truncate">
                        {focusedChar ? focusedChar.name : 'Select Character'}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    </button>

                    {isMobilePickerOpen && (
                      <div
                        className={cn(
                          'absolute left-0 top-full mt-1.5 w-72 max-h-56 sm:max-h-72 border shadow-2xl flex flex-col overflow-hidden z-50',
                          isDarkMode
                            ? 'bg-[#191613] border-[#382e24] text-[#ece6dd]'
                            : 'bg-[#decaa9] border-[#c9beae] text-[#1b1109]',
                        )}
                      >
                        <div
                          className={cn(
                            'p-2 border-b',
                            isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                          )}
                        >
                          <input
                            type="text"
                            placeholder="Search character..."
                            value={castSearchQuery}
                            onChange={e => setCastSearchQuery(e.target.value)}
                            autoFocus={shouldAutoFocusDropdownInput()}
                            className={cn(
                              'w-full h-8 px-2.5 text-xs border outline-none',
                              isDarkMode
                                ? 'bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59]'
                                : 'bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109] placeholder:text-[#8c7d6b]',
                            )}
                          />
                        </div>
                        <div
                          className={cn(
                            'flex-1 overflow-y-auto divide-y',
                            isDarkMode ? 'divide-[#26201b]' : 'divide-[#e6dfd3]/70',
                          )}
                        >
                          {filteredCast.map(char => {
                            const scopedCount = degreeMap[char.id] || 0;
                            const tieCount = scopedCount > 0 ? scopedCount : allDegreeMap[char.id] || 0;
                            const active = focusedCharId === char.id;
                            return (
                              <button
                                key={char.id}
                                type="button"
                                onClick={() => handleFocusCharacter(char.id)}
                                className={cn(
                                  'w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors',
                                  active
                                    ? isDarkMode
                                      ? 'bg-[#2a231d] font-semibold'
                                      : 'bg-[#cbb38e] font-semibold'
                                    : isDarkMode
                                      ? 'hover:bg-[#241e19]'
                                      : 'hover:bg-[#e6d7be]',
                                )}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {renderAvatarBadge(char, 'w-5 h-5', 'text-[9px]')}
                                  <span className="font-serif truncate">{char.name}</span>
                                </div>
                                <span className="font-mono text-[11px] opacity-65 shrink-0 tabular-nums">
                                  {tieCount}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Step Back in Focus Trail */}
                  {previousFocusChar && (
                    <button
                      type="button"
                      onClick={handleStepBack}
                      className={cn(
                        'h-8 px-2.5 border flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 max-w-[190px]',
                        isDarkMode
                          ? 'border-[#332a22] bg-[#1e1915] text-[#d4c5b0] hover:bg-[#2a231d] hover:text-white'
                          : 'border-[#9b7d53] bg-[#decaa9] text-[#4a3f35] hover:bg-[#b99d73] hover:text-black',
                      )}
                      title={`Return focus to ${previousFocusChar.name}`}
                    >
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Back to {previousFocusChar.name}</span>
                    </button>
                  )}

                  {/* Cast Scope Filter: shown when book has both Principal and Supporting cast */}
                  {hasDistinctSupportingCast && (
                    <>
                      <div
                        role="group"
                        aria-label="Character scope filter"
                        className={cn(
                          'inline-flex items-center border p-0.5 shrink-0',
                          isDarkMode
                            ? 'border-[#332a22] bg-[#120f0d]'
                            : 'border-[#9b7d53] bg-[#decaa9]',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => handleChangeCastScope('main')}
                          className={cn(
                            'h-7 px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                            castScope === 'main'
                              ? 'bg-amber-700 text-white font-semibold'
                              : isDarkMode
                                ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                                : 'text-[#6e5f4d] hover:text-[#241910]',
                          )}
                        >
                          Principal ({mainCharIds.size})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleChangeCastScope('all')}
                          className={cn(
                            'h-7 px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                            castScope === 'all'
                              ? isDarkMode
                                ? 'bg-[#2c241c] text-[#ece6dd] font-semibold'
                                : 'bg-[#ebe5da] text-[#1b1109] font-semibold'
                              : isDarkMode
                                ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                                : 'text-[#6e5f4d] hover:text-[#241910]',
                          )}
                        >
                          All Cast ({characterList.length})
                        </button>
                      </div>

                      <span
                        aria-hidden="true"
                        className={cn(
                          'hidden sm:inline-block h-5 w-px shrink-0',
                          isDarkMode ? 'bg-[#332a22]' : 'bg-[#d6cebe]',
                        )}
                      />
                    </>
                  )}

                  {/* Scoped Connection Type Filters across Focused Subgraph */}
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveFilter('all');
                        setRingPage(0);
                      }}
                      className={cn(
                        'h-8 px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 border',
                        activeFilter === 'all'
                          ? 'bg-amber-700 border-amber-700 text-white font-semibold'
                          : isDarkMode
                            ? 'bg-transparent border-[#332a22] text-[#cfc5b7] hover:bg-[#241e19] hover:text-white'
                            : 'bg-[#decaa9] border-[#9b7d53] text-[#2e2720] hover:bg-[#b99d73] hover:text-black',
                      )}
                    >
                      All Ties ({allSubgraphLinks.length})
                    </button>

                    {(Object.keys(TYPE_CONFIG) as ConnectionType[]).map(typeKey => {
                      const conf = TYPE_CONFIG[typeKey];
                      const count = allSubgraphLinks.filter(l => l.type === typeKey).length;
                      if (count === 0) return null;
                      const IconComponent = conf.icon;
                      const active = activeFilter === typeKey;

                      return (
                        <button
                          key={typeKey}
                          type="button"
                          onClick={() => {
                            setActiveFilter(typeKey);
                            setRingPage(0);
                          }}
                          className={cn(
                            'h-8 px-2.5 text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border',
                            active
                              ? 'text-white font-semibold border-transparent'
                              : isDarkMode
                                ? 'bg-transparent border-[#332a22] text-[#cfc5b7] hover:bg-[#241e19] hover:text-white'
                                : 'bg-[#decaa9] border-[#9b7d53] text-[#2e2720] hover:bg-[#b99d73] hover:text-black',
                          )}
                          style={
                            active
                              ? { backgroundColor: conf.color, borderColor: conf.color }
                              : undefined
                          }
                        >
                          <IconComponent className="w-3 h-3 shrink-0" />
                          <span>{conf.label.split(' / ')[0]}</span>
                          <span className="font-mono text-[10px] opacity-80 tabular-nums">
                            ({count})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Ring Pagination when Focused Character has >12 connections */}
                {totalRingPages > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-mono tabular-nums opacity-75">
                      Ring {safeRingPage + 1}/{totalRingPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeRingPage === 0}
                      onClick={() => setRingPage(p => Math.max(0, p - 1))}
                      aria-label="Previous connection ring"
                      className={cn(
                        'h-7 w-7 border flex items-center justify-center disabled:opacity-35 transition-colors',
                        isDarkMode
                          ? 'border-[#332a22] hover:bg-[#241e19]'
                          : 'border-[#9b7d53] bg-[#decaa9] hover:bg-[#b99d73]',
                      )}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={safeRingPage >= totalRingPages - 1}
                      onClick={() => setRingPage(p => Math.min(totalRingPages - 1, p + 1))}
                      aria-label="Next connection ring"
                      className={cn(
                        'h-7 w-7 border flex items-center justify-center disabled:opacity-35 transition-colors',
                        isDarkMode
                          ? 'border-[#332a22] hover:bg-[#241e19]'
                          : 'border-[#9b7d53] bg-[#decaa9] hover:bg-[#b99d73]',
                      )}
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* SVG Ego-Centric Canvas */}
              <div
                ref={containerRef}
                className={cn(
                  'flex-1 relative overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing min-h-[240px] sm:min-h-[300px]',
                  isDarkMode ? 'bg-[#110f0d]' : 'bg-[#f5f1ea]',
                )}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onWheel={handleCanvasWheel}
              >
                {/* Archival Subtle Dot Matrix */}
                <div
                  className="absolute inset-0 pointer-events-none opacity-25"
                  style={{
                    backgroundImage: `radial-gradient(${isDarkMode ? '#ffffff18' : '#00000018'} 1px, transparent 1px)`,
                    backgroundSize: '24px 24px',
                  }}
                />

                {egoLayout.center ? (
                  <svg
                    className="w-full h-full"
                    viewBox="0 0 760 580"
                    preserveAspectRatio="xMidYMid meet"
                  >
                    <defs>
                      <clipPath id="rm-focal-clip">
                        <circle cx="0" cy="0" r="34" />
                      </clipPath>
                      <clipPath id="rm-neighbor-clip">
                        <circle cx="0" cy="0" r="21" />
                      </clipPath>
                    </defs>

                    <g
                      transform={`translate(${380 + pan.x}, ${290 + pan.y}) scale(${zoom}) translate(-380, -290)`}
                    >
                      <motion.g
                        key={`edges-${egoLayout.center.char.id}-${ringPage}-${activeFilter}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.3, delay: 0.08, ease: 'easeOut' }}
                      >
                      {/* Layer 1: Cross-Connections Between Attached Characters (Curved Arcs) */}
                      {egoLayout.peerEdges.map(({ peer, pathD }) => {
                        const { link, charA, charB } = peer;
                        const conf = TYPE_CONFIG[link.type];
                        const isLinkSelected = selectedLinkId === link.id;
                        const isHovered =
                          hoveredLinkId === link.id ||
                          hoveredNeighborId === charA.id ||
                          hoveredNeighborId === charB.id;
                        const isHighlight = isLinkSelected || isHovered;
                        const isMuted =
                          Boolean(hoveredNeighborId || hoveredLinkId || selectedLinkId) &&
                          !isHighlight;

                        return (
                          <g
                            key={link.id}
                            data-interactive="true"
                            className="transition-opacity duration-150"
                            onMouseEnter={() => setHoveredLinkId(link.id)}
                            onMouseLeave={() => setHoveredLinkId(null)}
                          >
                            <path
                              d={pathD}
                              fill="none"
                              stroke="transparent"
                              strokeWidth="20"
                              className="cursor-pointer"
                              onClick={() => handleSelectLink(link.id)}
                            />
                            <path
                              d={pathD}
                              fill="none"
                              stroke={conf.color}
                              strokeWidth={isLinkSelected ? 3.2 : isHighlight ? 2.5 : 1.5}
                              strokeOpacity={isMuted ? 0.16 : isHighlight ? 0.92 : 0.48}
                              strokeDasharray={
                                link.type === 'rivalry'
                                  ? '5 4'
                                  : isHighlight
                                    ? undefined
                                    : '3 3'
                              }
                              className="cursor-pointer transition-all duration-150"
                              onClick={() => handleSelectLink(link.id)}
                            />
                            <title>{`${charA.name} ↔ ${charB.name}: ${link.label}`}</title>
                          </g>
                        );
                      })}

                      {/* Layer 2: Direct Connections to Focused Character */}
                      {egoLayout.focalEdges.map(
                        ({ conn, x1, y1, x2, y2, isContextTether }) => {
                          const { link, otherChar } = conn;
                          const conf = TYPE_CONFIG[link.type];
                          const isLinkSelected = selectedLinkId === link.id;
                          const isHovered =
                            hoveredLinkId === link.id || hoveredNeighborId === otherChar.id;
                          const isHighlight = isLinkSelected || isHovered;
                          const isMuted =
                            isContextTether ||
                            (Boolean(hoveredNeighborId || hoveredLinkId || selectedLinkId) &&
                              !isHighlight);

                          return (
                            <g
                              key={link.id}
                              data-interactive="true"
                              className="transition-opacity duration-150"
                              onMouseEnter={() => setHoveredLinkId(link.id)}
                              onMouseLeave={() => setHoveredLinkId(null)}
                            >
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke="transparent"
                                strokeWidth="22"
                                className="cursor-pointer"
                                onClick={() => handleSelectLink(link.id)}
                              />
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={
                                  isContextTether
                                    ? isDarkMode
                                      ? '#6e5f4d'
                                      : '#a89985'
                                    : conf.color
                                }
                                strokeWidth={
                                  isContextTether
                                    ? 1.1
                                    : isLinkSelected
                                      ? 3.5
                                      : isHighlight
                                        ? 2.75
                                        : 1.85
                                }
                                strokeOpacity={
                                  isContextTether
                                    ? 0.3
                                    : isMuted
                                      ? 0.2
                                      : isHighlight
                                        ? 0.95
                                        : 0.68
                                }
                                strokeDasharray={
                                  isContextTether
                                    ? '2 4'
                                    : link.type === 'rivalry'
                                      ? '5 4'
                                      : undefined
                                }
                                className="cursor-pointer transition-all duration-150"
                                onClick={() => handleSelectLink(link.id)}
                              />
                            </g>
                          );
                        },
                      )}

                      {/* Layer 3: Edge Relationship Badges */}
                      {egoLayout.peerEdges.map(({ peer, lx, ly, showDefaultLabel }) => {
                        const { link, charA, charB } = peer;
                        const conf = TYPE_CONFIG[link.type];
                        const isLinkSelected = selectedLinkId === link.id;
                        const isHovered =
                          hoveredLinkId === link.id ||
                          hoveredNeighborId === charA.id ||
                          hoveredNeighborId === charB.id;
                        const isHighlight = isLinkSelected || isHovered;
                        if (!showDefaultLabel && !isHighlight) return null;

                        const isMuted =
                          Boolean(hoveredNeighborId || hoveredLinkId || selectedLinkId) &&
                          !isHighlight;

                        return (
                          <g
                            key={`peer-badge-${link.id}`}
                            data-interactive="true"
                            transform={`translate(${lx}, ${ly})`}
                            className="cursor-pointer"
                            opacity={isMuted ? 0.32 : 1}
                            onMouseEnter={() => setHoveredLinkId(link.id)}
                            onMouseLeave={() => setHoveredLinkId(null)}
                            onClick={e => {
                              e.stopPropagation();
                              handleSelectLink(link.id);
                            }}
                          >
                            <rect
                              x="-48"
                              y="-9"
                              width="96"
                              height="18"
                              rx="3.5"
                              fill={
                                isLinkSelected
                                  ? conf.color
                                  : isDarkMode
                                    ? '#181411f0'
                                    : '#fcfaf7f0'
                              }
                              stroke={conf.color}
                              strokeWidth={isHighlight ? '1.5' : '1'}
                              strokeOpacity={isHighlight ? 1 : 0.75}
                            />
                            <text
                              textAnchor="middle"
                              y="3"
                              fontSize="8.5"
                              fontFamily="sans-serif"
                              fontWeight="600"
                              fill={
                                isLinkSelected
                                  ? '#ffffff'
                                  : isDarkMode
                                    ? '#e2d9cc'
                                    : '#292524'
                              }
                              pointerEvents="none"
                            >
                              {compactSvgLabel(link.label, 16)}
                            </text>
                            <title>{`${charA.name} ↔ ${charB.name}: ${link.label}`}</title>
                          </g>
                        );
                      })}

                      {egoLayout.focalEdges.map(
                        ({ conn, lx, ly, showDefaultLabel, isContextTether }) => {
                          const { link, otherChar } = conn;
                          const conf = TYPE_CONFIG[link.type];
                          const isLinkSelected = selectedLinkId === link.id;
                          const isHovered =
                            hoveredLinkId === link.id || hoveredNeighborId === otherChar.id;
                          const isHighlight = isLinkSelected || isHovered;
                          if (isContextTether && !isHighlight) return null;
                          if (!showDefaultLabel && !isHighlight) return null;

                          const isMuted =
                            Boolean(hoveredNeighborId || hoveredLinkId || selectedLinkId) &&
                            !isHighlight;

                          return (
                            <g
                              key={`focal-badge-${link.id}`}
                              data-interactive="true"
                              transform={`translate(${lx}, ${ly})`}
                              className="cursor-pointer"
                              opacity={isMuted ? 0.38 : 1}
                              onMouseEnter={() => setHoveredLinkId(link.id)}
                              onMouseLeave={() => setHoveredLinkId(null)}
                              onClick={e => {
                                e.stopPropagation();
                                handleSelectLink(link.id);
                              }}
                            >
                              <rect
                                x="-54"
                                y="-10"
                                width="108"
                                height="20"
                                rx="4"
                                fill={
                                  isLinkSelected
                                    ? conf.color
                                    : isDarkMode
                                      ? '#1c1814'
                                      : '#ffffff'
                                }
                                stroke={conf.color}
                                strokeWidth={isLinkSelected ? '2' : '1.25'}
                              />
                              <text
                                textAnchor="middle"
                                y="3.5"
                                fontSize="9"
                                fontFamily="sans-serif"
                                fontWeight="600"
                                fill={
                                  isLinkSelected
                                    ? '#ffffff'
                                    : isDarkMode
                                      ? '#ece6dd'
                                      : '#1c1917'
                                }
                                pointerEvents="none"
                              >
                                {compactSvgLabel(link.label, 18)}
                              </text>
                              <title>{`${egoLayout.center!.char.name} ↔ ${otherChar.name}: ${link.label}`}</title>
                            </g>
                          );
                        },
                      )}
                      </motion.g>

                      {/* Layer 4: Attached Character Nodes (Click to Shift Focus) */}
                      {egoLayout.nodes.map(({ conn, x, y }) => {
                        const { link, otherChar, otherDegree } = conn;
                        const isNeighborHovered = hoveredNeighborId === otherChar.id;
                        const isConnectedToHoveredNeighbor = Boolean(
                          hoveredNeighborId &&
                            egoLayout.peerEdges.some(
                              pe =>
                                (pe.peer.charA.id === hoveredNeighborId &&
                                  pe.peer.charB.id === otherChar.id) ||
                                (pe.peer.charB.id === hoveredNeighborId &&
                                  pe.peer.charA.id === otherChar.id),
                            ),
                        );
                        const isEndpointOfActiveEdge =
                          (selectedLinkId !== null &&
                            (activeSelectedLink?.source === otherChar.id ||
                              activeSelectedLink?.target === otherChar.id)) ||
                          (hoveredLinkId !== null &&
                            (hoveredLinkId === link.id ||
                              egoLayout.peerEdges.some(
                                pe =>
                                  pe.peer.link.id === hoveredLinkId &&
                                  (pe.peer.charA.id === otherChar.id ||
                                    pe.peer.charB.id === otherChar.id),
                              )));

                        const isHighlight = isNeighborHovered || isEndpointOfActiveEdge;
                        const isMuted =
                          Boolean(hoveredNeighborId || hoveredLinkId || selectedLinkId) &&
                          !isHighlight &&
                          !isConnectedToHoveredNeighbor;

                        const radius = 21;
                        const displayName = compactSvgLabel(otherChar.name, 20);
                        const boxWidth = Math.max(76, displayName.length * 6.1 + 16);
                        const neighborPortrait = getPortraitUrl(otherChar);

                        const prevPos = prevNodePositionsRef.current.get(otherChar.id);
                        const startX = prevPos
                          ? prevPos.x
                          : egoLayout.center!.x + (x - egoLayout.center!.x) * 0.35;
                        const startY = prevPos
                          ? prevPos.y
                          : egoLayout.center!.y + (y - egoLayout.center!.y) * 0.35;
                        const startScale = prevPos?.wasCenter ? 1.45 : prevPos ? 1 : 0.55;
                        const startOpacity = prevPos ? 1 : 0;

                        return (
                          <motion.g
                            key={otherChar.id}
                            data-interactive="true"
                            initial={{ x: startX, y: startY }}
                            animate={{ x, y }}
                            transition={{
                              type: 'spring',
                              stiffness: 240,
                              damping: 26,
                              mass: 0.9,
                            }}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredNeighborId(otherChar.id)}
                            onMouseLeave={() => setHoveredNeighborId(null)}
                            onClick={e => {
                              e.stopPropagation();
                              handleFocusCharacter(otherChar.id);
                            }}
                          >
                            <motion.g
                              initial={{ scale: startScale, opacity: startOpacity }}
                              animate={{ scale: 1, opacity: isMuted ? 0.42 : 1 }}
                              transition={{
                                scale: { type: 'spring', stiffness: 250, damping: 24 },
                                opacity: { duration: 0.22, ease: 'easeOut' },
                              }}
                              style={{ transformOrigin: '0px 0px' }}
                            >
                            <title>{`Click to focus map on ${otherChar.name} (${otherDegree} ties)`}</title>

                            {isHighlight && (
                              <circle
                                r={radius + 6}
                                fill="none"
                                stroke={otherChar.color || '#d97706'}
                                strokeWidth="2"
                                strokeDasharray="3 3"
                              />
                            )}

                            <circle
                              r={radius}
                              fill={otherChar.color || '#8b7355'}
                              stroke={isDarkMode ? '#141210' : '#ffffff'}
                              strokeWidth={isHighlight ? 3 : 2}
                            />

                            {neighborPortrait ? (
                              <image
                                href={neighborPortrait}
                                x={-radius}
                                y={-radius}
                                width={radius * 2}
                                height={radius * 2}
                                preserveAspectRatio="xMidYMin slice"
                                clipPath="url(#rm-neighbor-clip)"
                                onError={() => markPortraitFailed(otherChar.id, neighborPortrait)}
                              />
                            ) : (
                              <text
                                textAnchor="middle"
                                y="4"
                                fill="#ffffff"
                                fontSize="10.5"
                                fontFamily="sans-serif"
                                fontWeight="700"
                                pointerEvents="none"
                              >
                                {getCharacterInitials(otherChar.name)}
                              </text>
                            )}

                            {/* Ring border over portrait */}
                            <circle
                              r={radius}
                              fill="none"
                              stroke={
                                isHighlight
                                  ? otherChar.color || '#d97706'
                                  : isDarkMode
                                    ? '#141210'
                                    : '#ffffff'
                              }
                              strokeWidth={isHighlight ? 2.5 : 2}
                              pointerEvents="none"
                            />

                            {/* Name Label Plaque */}
                            <g transform={`translate(0, ${radius + 14})`}>
                              <rect
                                x={-boxWidth / 2}
                                y="-9"
                                width={boxWidth}
                                height="18"
                                rx="3"
                                fill={isDarkMode ? '#1a1612ee' : '#ffffffee'}
                                stroke={
                                  isHighlight
                                    ? otherChar.color || '#d97706'
                                    : isDarkMode
                                      ? '#3a3229'
                                      : '#d6cebe'
                                }
                                strokeWidth={isHighlight ? 1.5 : 1}
                              />
                              <text
                                textAnchor="middle"
                                y="3"
                                fontSize="9.5"
                                fontFamily="serif"
                                fontWeight={isHighlight ? '700' : '600'}
                                fill={isDarkMode ? '#f5efe6' : '#1c1917'}
                                pointerEvents="none"
                              >
                                {displayName}
                              </text>
                            </g>
                            </motion.g>
                          </motion.g>
                        );
                      })}

                      {/* Layer 5: Focal Center Character Node */}
                      {(() => {
                        const prevCenterPos = prevNodePositionsRef.current.get(
                          egoLayout.center.char.id,
                        );
                        const fromCanvas = Boolean(prevCenterPos && !prevCenterPos.wasCenter);
                        const startX = fromCanvas ? prevCenterPos!.x : egoLayout.center.x;
                        const startY = fromCanvas ? prevCenterPos!.y : egoLayout.center.y;
                        const startScale = fromCanvas ? 0.62 : 0.84;
                        const startOpacity = fromCanvas ? 0.92 : 0;

                        return (
                          <motion.g
                            key={`center-${egoLayout.center.char.id}`}
                            data-interactive="true"
                            initial={{ x: startX, y: startY }}
                            animate={{ x: egoLayout.center.x, y: egoLayout.center.y }}
                            transition={{
                              type: 'spring',
                              stiffness: 250,
                              damping: 26,
                              mass: 0.9,
                            }}
                            className="cursor-pointer"
                            onClick={() => {
                              setSelectedLinkId(null);
                              setInspectorTab('character');
                            }}
                          >
                            <motion.g
                              initial={{ scale: startScale, opacity: startOpacity }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{
                                scale: { type: 'spring', stiffness: 250, damping: 24 },
                                opacity: { duration: 0.22, ease: 'easeOut' },
                              }}
                              style={{ transformOrigin: '0px 0px' }}
                            >
                              <title>{egoLayout.center.char.name}</title>
                              <circle
                                r={44}
                                fill="none"
                                stroke={egoLayout.center.char.color || '#d97706'}
                                strokeWidth="1.5"
                                strokeOpacity="0.45"
                                strokeDasharray="4 3"
                              />
                              <circle
                                r={34}
                                fill={egoLayout.center.char.color || '#8b7355'}
                                stroke={isDarkMode ? '#141210' : '#ffffff'}
                                strokeWidth="3.5"
                              />

                              {(() => {
                                const focalPortrait = getPortraitUrl(egoLayout.center.char);
                                return focalPortrait ? (
                                  <image
                                    href={focalPortrait}
                                    x={-34}
                                    y={-34}
                                    width={68}
                                    height={68}
                                    preserveAspectRatio="xMidYMin slice"
                                    clipPath="url(#rm-focal-clip)"
                                    onError={() =>
                                      markPortraitFailed(egoLayout.center!.char.id, focalPortrait)
                                    }
                                  />
                                ) : (
                                  <text
                                    textAnchor="middle"
                                    y="6"
                                    fill="#ffffff"
                                    fontSize="16"
                                    fontFamily="sans-serif"
                                    fontWeight="700"
                                    pointerEvents="none"
                                  >
                                    {getCharacterInitials(egoLayout.center.char.name)}
                                  </text>
                                );
                              })()}

                              <circle
                                r={34}
                                fill="none"
                                stroke={egoLayout.center.char.color || '#8b7355'}
                                strokeWidth="2.5"
                                pointerEvents="none"
                              />

                              {(() => {
                                const centerLabel = compactSvgLabel(egoLayout.center.char.name, 26);
                                const centerBoxW = Math.max(100, centerLabel.length * 6.8 + 22);
                                return (
                                  <g transform="translate(0, 49)">
                                    <rect
                                      x={-centerBoxW / 2}
                                      y="-11"
                                      width={centerBoxW}
                                      height="22"
                                      rx="4"
                                      fill={isDarkMode ? '#1e1914' : '#ffffff'}
                                      stroke={egoLayout.center.char.color || '#8b7355'}
                                      strokeWidth="1.5"
                                    />
                                    <text
                                      textAnchor="middle"
                                      y="3.5"
                                      fontSize="11"
                                      fontFamily="serif"
                                      fontWeight="700"
                                      fill={isDarkMode ? '#f5efe6' : '#1c1917'}
                                      pointerEvents="none"
                                    >
                                      {centerLabel}
                                    </text>
                                  </g>
                                );
                              })()}
                            </motion.g>
                          </motion.g>
                        );
                      })()}
                    </g>
                  </svg>
                ) : (
                  <div className="h-full flex items-center justify-center p-6 text-sm font-serif opacity-60">
                    No characters available to map for this work.
                  </div>
                )}

                {/* Supporting-cast fallback notice for anthology tales */}
                {egoLayout.center && usingSupportingFallbackForFocused && (
                  <div className="absolute top-3 left-3 pointer-events-none">
                    <div
                      className={cn(
                        'px-3 py-1.5 text-[11px] font-sans border pointer-events-auto flex items-center gap-2',
                        isDarkMode
                          ? 'bg-[#1a1612]/90 border-[#332a22] text-[#cfc5b7]'
                          : 'bg-[#decaa9]/90 border-[#9b7d53] text-[#4a3f35]',
                      )}
                    >
                      <span>
                        Showing supporting companions for {egoLayout.center.char.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleChangeCastScope('all')}
                        className={cn(
                          'underline font-semibold whitespace-nowrap shrink-0',
                          isDarkMode ? 'text-amber-400' : 'text-amber-700',
                        )}
                      >
                        Switch to All Cast
                      </button>
                    </div>
                  </div>
                )}

                {/* Empty Tie State for Filtered / Isolated Character */}
                {egoLayout.center && activeNeighborCandidates.length === 0 && (
                  <div className="absolute inset-x-0 bottom-14 flex justify-center pointer-events-none px-4">
                    <div
                      className={cn(
                        'px-4 py-2 text-xs font-sans border pointer-events-auto flex flex-wrap items-center gap-2',
                        isDarkMode
                          ? 'bg-[#1a1612]/90 border-[#332a22] text-[#cfc5b7]'
                          : 'bg-[#decaa9]/90 border-[#9b7d53] text-[#4a3f35]',
                      )}
                    >
                      <span>
                        {activeFilter !== 'all'
                          ? `No ${TYPE_CONFIG[activeFilter].label.toLowerCase()} ties for ${egoLayout.center.char.name}.`
                          : `No interpersonal connections mapped for ${egoLayout.center.char.name}.`}
                      </span>
                      {activeFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setActiveFilter('all')}
                          className={cn(
                            'underline font-semibold whitespace-nowrap shrink-0',
                            isDarkMode ? 'text-amber-400' : 'text-amber-700',
                          )}
                        >
                          Show all ties
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Subtle Editorial Usage Caption */}
                <div
                  className={cn(
                    'hidden sm:block absolute bottom-3 left-3 pointer-events-none text-[11px] font-sans px-3 py-1.5 border backdrop-blur-sm',
                    isDarkMode
                      ? 'bg-[#171411]/85 border-[#2c241c] text-[#a89985]'
                      : 'bg-[#decaa9]/85 border-[#9b7d53] text-[#5c4d3c]',
                  )}
                >
                  Click any character to focus on them · Solid lines show direct ties; curved arcs show ties among attached characters
                </div>
              </div>
            </div>

            {/* Right Sidebar: Focused Character Profile & Relationship Details */}
            <div
              className={cn(
                'w-full h-[44%] md:h-auto md:w-80 lg:w-[390px] border-t md:border-t-0 md:border-l flex flex-col shrink-0 overflow-y-auto',
                isDarkMode ? 'border-[#2c241c] bg-[#171411]' : 'border-[#ae926a] bg-[#decaa9]',
              )}
            >
              {activeSelectedLink && (
                <div
                  className={cn(
                    'flex items-center border-b px-3 py-2 gap-1.5 shrink-0 text-xs font-sans',
                    isDarkMode
                      ? 'border-[#2c241c] bg-[#1a1714]'
                      : 'border-[#ae926a] bg-[#d0ba97]',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setInspectorTab('character')}
                    className={cn(
                      'px-3 py-1.5 flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap shrink-0',
                      inspectorTab === 'character'
                        ? 'bg-amber-700 text-white font-semibold'
                        : isDarkMode
                          ? 'text-[#cfc5b7] hover:bg-[#241e19] hover:text-white'
                          : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-black',
                    )}
                  >
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Focused Character</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('connection')}
                    className={cn(
                      'px-3 py-1.5 flex items-center gap-1.5 font-medium transition-colors whitespace-nowrap shrink-0',
                      inspectorTab === 'connection'
                        ? 'bg-amber-700 text-white font-semibold'
                        : isDarkMode
                          ? 'text-[#cfc5b7] hover:bg-[#241e19] hover:text-white'
                          : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-black',
                    )}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>Tie Details</span>
                  </button>
                </div>
              )}

              {/* VIEW 1: Dedicated Relationship Details Inspector */}
              {inspectorTab === 'connection' && activeSelectedLink ? (
                (() => {
                  const srcChar = charById.get(activeSelectedLink.source);
                  const tgtChar = charById.get(activeSelectedLink.target);
                  const conf = TYPE_CONFIG[activeSelectedLink.type];
                  const IconComp = conf.icon;

                  return (
                    <div className="p-5 flex flex-col gap-4">
                      <div
                        className={cn(
                          'pb-4 border-b',
                          isDarkMode ? 'border-white/10' : 'border-black/10',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span
                            className="text-[11px] uppercase font-sans font-semibold tracking-wider flex items-center gap-1.5"
                            style={{ color: conf.color }}
                          >
                            <IconComp className="w-3.5 h-3.5 shrink-0" />
                            <span>{conf.label}</span>
                          </span>
                          <span className="text-[11px] font-sans opacity-60">
                            Reciprocal Tie
                          </span>
                        </div>

                        <div
                          className={cn(
                            'grid grid-cols-2 gap-2 p-3 border items-center relative',
                            isDarkMode
                              ? 'border-white/10 bg-white/[0.03]'
                              : 'border-black/10 bg-black/[0.03]',
                          )}
                        >
                          <button
                            type="button"
                            className="flex items-center gap-2 text-left hover:opacity-80 transition-opacity min-w-0 pr-3"
                            onClick={() => handleFocusCharacter(activeSelectedLink.source)}
                          >
                            {renderAvatarBadge(srcChar, 'w-11 h-11', 'text-sm')}
                            <div className="min-w-0">
                              <p className="text-xs font-serif font-bold truncate">
                                {srcChar?.name}
                              </p>
                              <p className="text-[10px] font-sans opacity-60">Focus Map</p>
                            </div>
                          </button>

                          <div
                            className={cn(
                              'absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border flex items-center justify-center',
                              isDarkMode
                                ? 'bg-[#231e19] border-white/10 text-amber-400'
                                : 'bg-[#decaa9] border-stone-200 text-amber-700',
                            )}
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                          </div>

                          <button
                            type="button"
                            className="flex items-center gap-2 justify-end text-right hover:opacity-80 transition-opacity pl-3 min-w-0"
                            onClick={() => handleFocusCharacter(activeSelectedLink.target)}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-serif font-bold truncate">
                                {tgtChar?.name}
                              </p>
                              <p className="text-[10px] font-sans opacity-60">Focus Map</p>
                            </div>
                            {renderAvatarBadge(tgtChar, 'w-11 h-11', 'text-sm')}
                          </button>
                        </div>

                        <h4
                          className={cn(
                            'text-base font-serif font-bold text-center mt-3',
                            isDarkMode ? 'text-amber-400' : 'text-amber-800',
                          )}
                        >
                          {activeSelectedLink.label}
                        </h4>
                      </div>

                      <div className="space-y-1.5">
                        <div
                          className={cn(
                            'flex items-center gap-1.5 text-[11px] uppercase font-sans font-semibold tracking-widest',
                            isDarkMode ? 'text-amber-400' : 'text-amber-800',
                          )}
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>How They Are Related</span>
                        </div>
                        <p
                          className={cn(
                            'p-3.5 border leading-relaxed text-xs font-serif',
                            isDarkMode
                              ? 'bg-white/[0.03] border-white/10 text-stone-200'
                              : 'bg-[#dcc7a5] border-[#e2dacb] text-stone-800',
                          )}
                        >
                          {activeSelectedLink.description}
                        </p>
                      </div>

                      {(activeSelectedLink.sourcePerspective ||
                        activeSelectedLink.targetPerspective) && (
                        <div
                          className={cn(
                            'space-y-2.5 pt-2 border-t',
                            isDarkMode ? 'border-white/10' : 'border-black/10',
                          )}
                        >
                          <h5
                            className={cn(
                              'text-[11px] uppercase font-sans font-semibold tracking-widest',
                              isDarkMode ? 'text-amber-400' : 'text-amber-800',
                            )}
                          >
                            Reciprocal Story Context
                          </h5>

                          {activeSelectedLink.sourcePerspective && (
                            <div
                              className={cn(
                                'p-3 border text-xs space-y-1',
                                isDarkMode
                                  ? 'border-white/10 bg-white/[0.02]'
                                  : 'border-black/10 bg-black/[0.02]',
                              )}
                            >
                              <div
                                className={cn(
                                  'text-[11px] font-semibold font-sans',
                                  isDarkMode ? 'text-amber-400' : 'text-amber-700',
                                )}
                              >
                                {srcChar?.name}’s perspective
                              </div>
                              <p className="text-xs font-serif opacity-90 leading-relaxed italic">
                                “{activeSelectedLink.sourcePerspective}”
                              </p>
                            </div>
                          )}

                          {activeSelectedLink.targetPerspective && (
                            <div
                              className={cn(
                                'p-3 border text-xs space-y-1',
                                isDarkMode
                                  ? 'border-white/10 bg-white/[0.02]'
                                  : 'border-black/10 bg-black/[0.02]',
                              )}
                            >
                              <div
                                className={cn(
                                  'text-[11px] font-semibold font-sans',
                                  isDarkMode ? 'text-amber-400' : 'text-amber-700',
                                )}
                              >
                                {tgtChar?.name}’s perspective
                              </div>
                              <p className="text-xs font-serif opacity-90 leading-relaxed italic">
                                “{activeSelectedLink.targetPerspective}”
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="pt-2 flex flex-col gap-2">
                        {srcChar && focusedCharId !== srcChar.id && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleFocusCharacter(srcChar.id)}
                            className={cn(
                              'w-full text-xs rounded-none flex items-center justify-center gap-2',
                              isDarkMode
                                ? 'border-[#332a22] hover:bg-[#241e19] hover:text-white'
                                : 'border-[#9b7d53] hover:bg-[#b99d73] hover:text-black',
                            )}
                          >
                            <Crosshair className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span className="truncate">Focus Map on {srcChar.name}</span>
                          </Button>
                        )}
                        {tgtChar && focusedCharId !== tgtChar.id && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleFocusCharacter(tgtChar.id)}
                            className={cn(
                              'w-full text-xs rounded-none flex items-center justify-center gap-2',
                              isDarkMode
                                ? 'border-[#332a22] hover:bg-[#241e19] hover:text-white'
                                : 'border-[#9b7d53] hover:bg-[#b99d73] hover:text-black',
                            )}
                          >
                            <Crosshair className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span className="truncate">Focus Map on {tgtChar.name}</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })()
              ) : focusedChar ? (
                /* VIEW 2: Focused Character Profile & Connections */
                <div className="p-5 flex flex-col gap-4">
                  <div
                    className={cn(
                      'flex flex-col gap-3 pb-4 border-b',
                      isDarkMode ? 'border-white/10' : 'border-black/10',
                    )}
                  >
                    <div className="flex flex-col items-center text-center gap-3">
                      {(() => {
                        const portraitUrl = getPortraitUrl(focusedChar);
                        return (
                          <div
                            className={cn(
                              'w-32 h-40 rounded-lg shrink-0 flex items-center justify-center text-white font-bold font-serif text-3xl overflow-hidden border shadow-md',
                              isDarkMode ? 'border-[#4a3d31]' : 'border-[#8f7148]',
                            )}
                            style={{ backgroundColor: focusedChar.color || '#8b7355' }}
                          >
                            {portraitUrl ? (
                              <img
                                src={portraitUrl}
                                alt={focusedChar.name}
                                className="w-full h-full object-cover object-top"
                                onError={() => markPortraitFailed(focusedChar.id, portraitUrl)}
                              />
                            ) : (
                              <span>{getCharacterInitials(focusedChar.name)}</span>
                            )}
                          </div>
                        );
                      })()}
                      <div className="min-w-0 w-full">
                        <h4 className="text-lg lg:text-xl font-serif font-bold leading-snug">
                          {focusedChar.name}
                        </h4>
                        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs font-sans mt-1 opacity-75">
                          <span>
                            {mainCharIds.has(focusedChar.id)
                              ? 'Principal Figure'
                              : 'Supporting Figure'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{focusedChar.gender === 'female' ? 'Female' : 'Male'}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={cn(
                              'tabular-nums font-medium',
                              isDarkMode ? 'text-amber-400' : 'text-amber-700',
                            )}
                          >
                            {focusedConnections.length} direct
                            {allPeerConnections.length > 0 &&
                              ` · ${allPeerConnections.length} shared`}
                          </span>
                        </div>
                      </div>
                    </div>

                    {onOpenDramatisPersonae && (
                      <button
                        type="button"
                        onClick={() => onOpenDramatisPersonae(focusedChar.id)}
                        className={cn(
                          'w-full h-8 px-3 border text-xs font-sans font-medium flex items-center justify-center gap-1.5 transition-colors',
                          isDarkMode
                            ? 'border-[#332a22] bg-[#1e1915] text-[#d4c5b0] hover:bg-[#2a231d] hover:text-white'
                            : 'border-[#9b7d53] bg-[#d0ba97] text-[#4a3f35] hover:bg-[#b4976c] hover:text-black',
                        )}
                      >
                        <Users className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                        <span>View Dossier in Dramatis Personae</span>
                      </button>
                    )}
                  </div>

                  {focusedChar.description && (
                    <div className="space-y-1">
                      <h5
                        className={cn(
                          'text-[11px] uppercase font-sans font-semibold tracking-widest',
                          isDarkMode ? 'text-amber-400' : 'text-amber-800',
                        )}
                      >
                        Introduction
                      </h5>
                      <p className="text-xs font-serif leading-relaxed opacity-90 italic">
                        “{focusedChar.description}”
                      </p>
                    </div>
                  )}

                  {focusedChar.personality && (
                    <div className="space-y-1">
                      <h5
                        className={cn(
                          'text-[11px] uppercase font-sans font-semibold tracking-widest',
                          isDarkMode ? 'text-amber-400' : 'text-amber-800',
                        )}
                      >
                        Personality & Temperament
                      </h5>
                      <p className="text-xs font-serif leading-relaxed opacity-85">
                        {focusedChar.personality}
                      </p>
                    </div>
                  )}

                  {focusedChar.significance && (
                    <div className="space-y-1">
                      <h5
                        className={cn(
                          'text-[11px] uppercase font-sans font-semibold tracking-widest',
                          isDarkMode ? 'text-amber-400' : 'text-amber-800',
                        )}
                      >
                        Role & Significance
                      </h5>
                      <p className="text-xs font-serif leading-relaxed opacity-85">
                        {focusedChar.significance}
                      </p>
                    </div>
                  )}

                  {/* Direct Interpersonal Ties for Focused Character */}
                  <div
                    className={cn(
                      'space-y-2.5 pt-3 border-t',
                      isDarkMode ? 'border-white/10' : 'border-black/10',
                    )}
                  >
                    <h5
                      className={cn(
                        'text-[11px] uppercase font-sans font-semibold tracking-widest flex items-center justify-between',
                        isDarkMode ? 'text-amber-400' : 'text-amber-800',
                      )}
                    >
                      <span>Direct Ties</span>
                      <span className="font-mono text-[11px] opacity-75 tabular-nums">
                        {filteredFocusedConnections.length}
                      </span>
                    </h5>

                    {filteredFocusedConnections.length === 0 ? (
                      <p className="text-xs opacity-60 font-sans italic">
                        No matching ties for the active filter.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {filteredFocusedConnections.map(
                          ({ link, otherChar, label, type, description, perspective }) => {
                            const conf = TYPE_CONFIG[type];
                            const IconComponent = conf.icon;

                            return (
                              <div
                                key={otherChar.id}
                                className={cn(
                                  'p-3 border text-left transition-colors space-y-2',
                                  isDarkMode
                                    ? 'bg-[#1b1713] border-[#2c241c]'
                                    : 'bg-[#dcc7a5] border-[#e2dacb]',
                                )}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleFocusCharacter(otherChar.id)}
                                    className="flex items-center gap-2 min-w-0 hover:opacity-80 text-left"
                                  >
                                    {renderAvatarBadge(otherChar, 'w-5 h-5', 'text-[9px]')}
                                    <span className="text-xs font-serif font-bold truncate">
                                      {otherChar.name}
                                    </span>
                                  </button>
                                  <span
                                    className="text-[10px] font-sans font-semibold flex items-center gap-1 shrink-0"
                                    style={{ color: conf.color }}
                                  >
                                    <IconComponent className="w-3 h-3 shrink-0" />
                                    <span>{conf.label.split(' / ')[0]}</span>
                                  </span>
                                </div>

                                <p
                                  className={cn(
                                    'text-xs font-sans font-semibold',
                                    isDarkMode ? 'text-amber-400' : 'text-amber-800',
                                  )}
                                >
                                  {label}
                                </p>

                                <p className="text-xs font-serif leading-relaxed opacity-85">
                                  {description}
                                </p>

                                {perspective && (
                                  <p className="text-[11px] font-serif opacity-70 italic">
                                    “{perspective}”
                                  </p>
                                )}

                                <div className="pt-1 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSelectLink(link.id)}
                                    className={cn(
                                      'text-[11px] font-sans font-semibold flex items-center gap-1 px-2 py-1 border transition-colors whitespace-nowrap shrink-0',
                                      isDarkMode
                                        ? 'border-[#332a22] text-[#d4c5b0] hover:bg-[#26201b] hover:text-white'
                                        : 'border-[#9b7d53] text-[#5c4d3c] bg-[#decaa9] hover:bg-[#b99d73] hover:text-black',
                                    )}
                                  >
                                    <span>Inspect Perspectives</span>
                                    <ChevronRight className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleFocusCharacter(otherChar.id)}
                                    className={cn(
                                      'text-[11px] font-sans font-semibold flex items-center gap-1 px-2 py-1 border transition-colors whitespace-nowrap shrink-0',
                                      isDarkMode
                                        ? 'border-[#332a22] text-amber-400 hover:bg-[#26201b] hover:text-amber-300'
                                        : 'border-[#9b7d53] text-amber-800 bg-[#decaa9] hover:bg-[#b99d73] hover:text-amber-950',
                                    )}
                                  >
                                    <Crosshair className="w-3 h-3 shrink-0" />
                                    <span>Focus Map</span>
                                  </button>
                                </div>
                              </div>
                            );
                          },
                        )}
                      </div>
                    )}
                  </div>

                  {/* Cross-Connections Between Attached Characters */}
                  {filteredPeerConnections.length > 0 && (
                    <div
                      className={cn(
                        'space-y-2.5 pt-3 border-t',
                        isDarkMode ? 'border-white/10' : 'border-black/10',
                      )}
                    >
                      <h5
                        className={cn(
                          'text-[11px] uppercase font-sans font-semibold tracking-widest flex items-center justify-between',
                          isDarkMode ? 'text-amber-400' : 'text-amber-800',
                        )}
                      >
                        <span>Ties Among Attached Characters</span>
                        <span className="font-mono text-[11px] opacity-75 tabular-nums">
                          {filteredPeerConnections.length}
                        </span>
                      </h5>

                      <div className="space-y-2">
                        {filteredPeerConnections.map(({ link, charA, charB }) => {
                          const conf = TYPE_CONFIG[link.type];
                          const IconComponent = conf.icon;
                          return (
                            <div
                              key={link.id}
                              className={cn(
                                'p-3 border text-left transition-colors space-y-1.5',
                                isDarkMode
                                  ? 'bg-[#1b1713] border-[#2c241c]'
                                  : 'bg-[#dcc7a5] border-[#e2dacb]',
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0 text-xs font-serif font-bold">
                                  <button
                                    type="button"
                                    onClick={() => handleFocusCharacter(charA.id)}
                                    className="truncate hover:underline"
                                  >
                                    {charA.name}
                                  </button>
                                  <span className="opacity-50 shrink-0" aria-hidden="true">
                                    ↔
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleFocusCharacter(charB.id)}
                                    className="truncate hover:underline"
                                  >
                                    {charB.name}
                                  </button>
                                </div>
                                <span
                                  className="text-[10px] font-sans font-semibold flex items-center gap-1 shrink-0"
                                  style={{ color: conf.color }}
                                >
                                  <IconComponent className="w-3 h-3 shrink-0" />
                                  <span>{conf.label.split(' / ')[0]}</span>
                                </span>
                              </div>

                              <p
                                className={cn(
                                  'text-xs font-sans font-semibold',
                                  isDarkMode ? 'text-amber-400' : 'text-amber-800',
                                )}
                              >
                                {link.label}
                              </p>

                              <p className="text-xs font-serif leading-relaxed opacity-85 line-clamp-3">
                                {link.description}
                              </p>

                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleSelectLink(link.id)}
                                  className={cn(
                                    'text-[11px] font-sans font-semibold flex items-center gap-1 px-2 py-1 border transition-colors whitespace-nowrap shrink-0',
                                    isDarkMode
                                      ? 'border-[#332a22] text-[#d4c5b0] hover:bg-[#26201b] hover:text-white'
                                      : 'border-[#9b7d53] text-[#5c4d3c] bg-[#decaa9] hover:bg-[#b99d73] hover:text-black',
                                  )}
                                >
                                  <span>Inspect Perspectives</span>
                                  <ChevronRight className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 text-center flex flex-col items-center justify-center h-full opacity-65">
                  <Users className="w-9 h-9 mb-2 opacity-40 text-amber-600" />
                  <p className="text-sm font-serif font-medium">
                    Select a character to explore their network
                  </p>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
