import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  Layers,
  LayoutGrid,
  PlusSquare,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Meld, OkeyDef, OpenType, Tile } from '@shared/types';
import { isOkeyTile, isTilePlayableOnTable, validatePair, validateRunOrGroup } from '@shared/rules';
import { sortRackByPairs, sortRackByRuns } from '@shared/solver';
import { TileView } from './Tile';
import { soundFX } from '../utils/sound';

const SLOT_COUNT = 28; // 2 rows x 14 columns

interface RackProps {
  hand: Tile[];
  okeyDef: OkeyDef | null;
  tableMelds: Meld[];
  isMyTurn: boolean;
  turnPhase: 'draw' | 'play';
  myOpenType: OpenType;
  requiredNormalPoints: number;
  requiredPairCount: number;
  tookDiscardTileId: string | null;
  canUndo: boolean;
  islekPenalty: boolean;
  selectedTileId: string | null;
  onSelectTile: (tileId: string | null) => void;
  onOpenNormal: (groups: string[][]) => void;
  onOpenPairs: (groups: string[][]) => void;
  onAddMeld: (tileIds: string[]) => void;
  onAddPair: (tileIds: string[]) => void;
  onDiscard: (tileId: string) => void;
  onUndo: () => void;
  onDiscardHoverChange?: (hovering: boolean) => void;
  onDragTileChange?: (tile: Tile | null) => void;
  onHoverMeldChange?: (meldId: string | null) => void;
  onDropOnMeld?: (meldId: string, action: 'isleme' | 'swap', tileId: string) => void;
  onTableDropHoverChange?: (hovering: boolean) => void;
  onDropGroupOnTable?: (tileIds: string[], isPair: boolean) => void;
  preferredDropSlotRef?: React.MutableRefObject<number | null>;
  drawDragOverRack?: boolean;
  drawDragOverSlot?: number | null;
}

/** Extracts contiguous horizontal tile runs on the 2×14 rack */
function extractRackGroups(slots: (Tile | null)[]): Tile[][] {
  const groups: Tile[][] = [];
  for (let row = 0; row < 2; row++) {
    let current: Tile[] = [];
    for (let col = 0; col < 14; col++) {
      const tile = slots[row * 14 + col];
      if (tile) {
        current.push(tile);
      } else if (current.length > 0) {
        groups.push(current);
        current = [];
      }
    }
    if (current.length > 0) groups.push(current);
  }
  return groups;
}

/**
 * Determines which tile(s) move when grabbing slot `idx`:
 * If `idx` is the rightmost tile of a valid pair or run/group, returns the WHOLE group;
 * otherwise returns just the single tile so players can still split/edit groups easily.
 */
function getDraggableGroup(
  slots: (Tile | null)[],
  idx: number,
  okeyDef: OkeyDef | null
): { indices: number[]; tiles: Tile[] } {
  const tile = slots[idx];
  if (!tile) return { indices: [], tiles: [] };

  const col = idx % 14;
  const isRightmost = col === 13 || slots[idx + 1] === null;

  if (isRightmost && okeyDef) {
    const indices: number[] = [];
    const tiles: Tile[] = [];
    const rowStart = Math.floor(idx / 14) * 14;
    let c = idx;
    while (c >= rowStart && slots[c] !== null) {
      indices.unshift(c);
      tiles.unshift(slots[c]!);
      c--;
    }

    if (tiles.length === 2 && validatePair(tiles, okeyDef).valid) {
      return { indices, tiles };
    }
    if (tiles.length >= 3 && validateRunOrGroup(tiles, okeyDef).valid) {
      return { indices, tiles };
    }
  }

  return { indices: [idx], tiles: [tile] };
}

/**
 * Maps a drop target slot `targetIdx` (anchored at the rightmost tile) to a valid
 * contiguous range of `groupLen` slots on the same row.
 */
function computeGroupDropRange(targetIdx: number, groupLen: number): number[] {
  const row = Math.floor(targetIdx / 14);
  const col = targetIdx % 14;
  const startCol = Math.max(0, Math.min(14 - groupLen, col - (groupLen - 1)));
  const range: number[] = [];
  for (let i = 0; i < groupLen; i++) {
    range.push(row * 14 + startCol + i);
  }
  return range;
}

/**
 * Moves a contiguous group of tiles from `fromIndices` to `toIndices` losslessly.
 * Any existing tiles displaced by the group are placed into the vacated source slots
 * first, or remaining empty slots if overlapping.
 */
function applyMoveGroup(
  prev: (Tile | null)[],
  fromIndices: number[],
  toIndices: number[]
): (Tile | null)[] {
  const next = [...prev];
  const fromSet = new Set(fromIndices);
  const toSet = new Set(toIndices);

  const movingTiles = fromIndices.map((i) => next[i]);
  // Collect tiles that currently sit in destination slots outside the moving group itself
  const displaced: Tile[] = [];
  for (const ti of toIndices) {
    if (!fromSet.has(ti) && next[ti] !== null) {
      displaced.push(next[ti]!);
    }
  }

  // Clear source slots
  for (const fi of fromIndices) {
    next[fi] = null;
  }
  // Place moving group into destination slots
  for (let i = 0; i < toIndices.length; i++) {
    next[toIndices[i]] = movingTiles[i];
  }

  // Refill vacated source slots (those not covered by destination) with displaced tiles
  const freeSourceSlots = fromIndices.filter((fi) => !toSet.has(fi));
  let dIdx = 0;
  for (const slot of freeSourceSlots) {
    if (dIdx >= displaced.length) break;
    next[slot] = displaced[dIdx++];
  }
  // Fallback: place any remaining displaced tiles into nearest empty slots (guaranteed lossless)
  if (dIdx < displaced.length) {
    for (let i = 0; i < SLOT_COUNT && dIdx < displaced.length; i++) {
      if (next[i] === null) {
        next[i] = displaced[dIdx++];
      }
    }
  }

  return next;
}

export function Rack({
  hand,
  okeyDef,
  tableMelds,
  isMyTurn,
  turnPhase,
  myOpenType,
  requiredNormalPoints,
  requiredPairCount,
  tookDiscardTileId,
  canUndo,
  islekPenalty,
  selectedTileId,
  onSelectTile,
  onOpenNormal,
  onOpenPairs,
  onAddMeld,
  onAddPair,
  onDiscard,
  onUndo,
  onDiscardHoverChange,
  onDragTileChange,
  onHoverMeldChange,
  onDropOnMeld,
  onTableDropHoverChange,
  onDropGroupOnTable,
  preferredDropSlotRef,
  drawDragOverRack = false,
  drawDragOverSlot = null,
}: RackProps) {
  const [slots, setSlots] = useState<(Tile | null)[]>(() => Array(SLOT_COUNT).fill(null));
  const [newlyAddedIds, setNewlyAddedIds] = useState<Set<string>>(new Set());
  const prevHandIdsRef = useRef<Set<string> | null>(null);
  const [dragState, setDragState] = useState<{
    indices: number[];
    tiles: Tile[];
    grabbedTile: Tile;
    x: number;
    y: number;
    overIndices: number[];
    overDiscard: boolean;
    overMeldAction: 'none' | 'isleme' | 'swap';
    overTableDrop: boolean;
  } | null>(null);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const okeyDefRef = useRef(okeyDef);
  okeyDefRef.current = okeyDef;
  const selectedRef = useRef(selectedTileId);
  selectedRef.current = selectedTileId;
  const lastTapRef = useRef<{ tileId: string; time: number } | null>(null);
  const canPlayPhaseRef = useRef(false);
  const activePointerRef = useRef<{
    pointerId: number;
    fromIdx: number;
    indices: number[];
    tiles: Tile[];
    grabbedTile: Tile;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);

  // Sync server hand with local 28-slot arrangement (preserving user order, placing drawn tiles at preferred slot)
  useEffect(() => {
    const prevIds = prevHandIdsRef.current;
    const incomingIds = new Set(hand.map((t) => t.id));
    const addedIds: string[] = [];
    if (prevIds !== null) {
      for (const t of hand) {
        if (!prevIds.has(t.id)) addedIds.push(t.id);
      }
    }
    prevHandIdsRef.current = incomingIds;

    if (addedIds.length > 0 && addedIds.length <= 2) {
      setNewlyAddedIds((cur) => {
        const next = new Set(cur);
        for (const id of addedIds) next.add(id);
        return next;
      });
      const timer = window.setTimeout(() => {
        setNewlyAddedIds((cur) => {
          const next = new Set(cur);
          for (const id of addedIds) next.delete(id);
          return next;
        });
      }, 650);
      // don't cancel early on rapid updates — let tile settle naturally
      void timer;
    }

    const findNearestEmpty = (arr: (Tile | null)[], preferred: number): number => {
      if (preferred >= 0 && preferred < SLOT_COUNT && arr[preferred] === null) return preferred;
      for (let dist = 1; dist < SLOT_COUNT; dist++) {
        const right = preferred + dist;
        if (right < SLOT_COUNT && arr[right] === null) return right;
        const left = preferred - dist;
        if (left >= 0 && arr[left] === null) return left;
      }
      return arr.findIndex((s) => s === null);
    };

    setSlots((prev) => {
      const handMap = new Map(hand.map((t) => [t.id, t]));
      const next: (Tile | null)[] = prev.map((t) => (t && handMap.has(t.id) ? handMap.get(t.id)! : null));
      const placedIds = new Set(next.filter(Boolean).map((t) => t!.id));
      for (const t of hand) {
        if (!placedIds.has(t.id)) {
          let emptyIdx = -1;
          const pref = preferredDropSlotRef?.current ?? null;
          if (pref !== null) {
            emptyIdx = findNearestEmpty(next, pref);
            if (preferredDropSlotRef) preferredDropSlotRef.current = null;
          } else {
            for (let i = SLOT_COUNT - 1; i >= 0; i--) {
              if (next[i] === null) {
                emptyIdx = i;
                break;
              }
            }
          }
          if (emptyIdx === -1) emptyIdx = next.findIndex((s) => s === null);
          if (emptyIdx !== -1) next[emptyIdx] = t;
        }
      }
      return next;
    });
  }, [hand, preferredDropSlotRef]);

  useEffect(() => {
    if (selectedTileId && !hand.some((t) => t.id === selectedTileId)) {
      onSelectTile(null);
    }
  }, [hand, selectedTileId, onSelectTile]);

  const canPlayPhase = isMyTurn && turnPhase === 'play';
  canPlayPhaseRef.current = canPlayPhase;
  const myOpenTypeRef = useRef<OpenType>(myOpenType);
  myOpenTypeRef.current = myOpenType;
  const handLengthRef = useRef(hand.length);
  handLengthRef.current = hand.length;

  const canDropGroupToTable = (tiles: Tile[]): boolean => {
    if (!canPlayPhaseRef.current) return false;
    if (handLengthRef.current - tiles.length < 1) return false;
    if (myOpenTypeRef.current === 'normal' && tiles.length >= 3) return true;
    if (myOpenTypeRef.current === 'pairs' && tiles.length === 2) return true;
    return false;
  };

  const handleSafeDiscard = (tileId: string) => {
    const tile = hand.find((t) => t.id === tileId);
    if (!tile) return;
    if (okeyDef && hand.length > 1) {
      if (isOkeyTile(tile, okeyDef)) {
        if (!window.confirm('DİKKAT: Okey taşını yere atarsanız +101 ceza yersiniz! Yine de atılsın mı?')) return;
      } else if (islekPenalty && isTilePlayableOnTable(tile, tableMelds, okeyDef)) {
        if (!window.confirm('DİKKAT: Bu taş masada işlek (+101 ceza olabilir)! Yine de atılsın mı?')) return;
      }
    }
    onDiscard(tileId);
    onSelectTile(null);
  };
  const safeDiscardRef = useRef(handleSafeDiscard);
  safeDiscardRef.current = handleSafeDiscard;

  const moveTile = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    setSlots((prev) => {
      const next = [...prev];
      const temp = next[toIdx];
      next[toIdx] = next[fromIdx];
      next[fromIdx] = temp;
      return next;
    });
    soundFX.tileClick();
  };

  const moveGroup = (fromIndices: number[], toIndices: number[]) => {
    if (
      fromIndices.length === toIndices.length &&
      fromIndices.every((v, i) => v === toIndices[i])
    ) {
      return;
    }
    setSlots((prev) => applyMoveGroup(prev, fromIndices, toIndices));
    soundFX.tileClick();
  };

  const onDragTileChangeRef = useRef(onDragTileChange);
  onDragTileChangeRef.current = onDragTileChange;
  const onHoverMeldChangeRef = useRef(onHoverMeldChange);
  onHoverMeldChangeRef.current = onHoverMeldChange;
  const onDropOnMeldRef = useRef(onDropOnMeld);
  onDropOnMeldRef.current = onDropOnMeld;
  const onTableDropHoverChangeRef = useRef(onTableDropHoverChange);
  onTableDropHoverChangeRef.current = onTableDropHoverChange;
  const onDropGroupOnTableRef = useRef(onDropGroupOnTable);
  onDropGroupOnTableRef.current = onDropGroupOnTable;

  // Unified pointer-based drag & drop (single tile, whole group, discard, drag-to-meld işleme/swap, OR drag-group-to-table!)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ap = activePointerRef.current;
      if (!ap || e.pointerId !== ap.pointerId) return;

      const dx = e.clientX - ap.startX;
      const dy = e.clientY - ap.startY;
      if (!ap.dragging && Math.hypot(dx, dy) < 8) return;
      if (!ap.dragging) {
        ap.dragging = true;
        onDragTileChangeRef.current?.(ap.grabbedTile);
      }

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const slotEl = el?.closest('[data-rack-slot]') as HTMLElement | null;
      const discardEl = el?.closest('[data-discard-zone="true"]') as HTMLElement | null;
      const meldEl = el?.closest('[data-table-meld-id]') as HTMLElement | null;
      const tableDropEl = el?.closest('[data-table-drop-meld="true"]') as HTMLElement | null;

      const meldActionAttr = meldEl?.dataset.tableMeldAction as 'none' | 'isleme' | 'swap' | undefined;
      const overMeldId =
        meldEl && (meldActionAttr === 'isleme' || meldActionAttr === 'swap')
          ? meldEl.dataset.tableMeldId ?? null
          : null;
      const overMeldAction: 'none' | 'isleme' | 'swap' = overMeldId && meldActionAttr ? meldActionAttr : 'none';

      const rawOverIdx = slotEl ? Number(slotEl.dataset.rackSlot) : null;
      const overDiscard = Boolean(discardEl && canPlayPhaseRef.current);
      const overTableDrop = Boolean(
        !overDiscard && !overMeldId && tableDropEl && canDropGroupToTable(ap.tiles)
      );
      const overIndices =
        !overDiscard && !overMeldId && !overTableDrop && rawOverIdx !== null && !Number.isNaN(rawOverIdx)
          ? ap.indices.length > 1
            ? computeGroupDropRange(rawOverIdx, ap.indices.length)
            : [rawOverIdx]
          : [];

      onDiscardHoverChange?.(overDiscard);
      onHoverMeldChangeRef.current?.(overMeldId);
      onTableDropHoverChangeRef.current?.(overTableDrop);
      setDragState({
        indices: ap.indices,
        tiles: ap.tiles,
        grabbedTile: ap.grabbedTile,
        x: e.clientX,
        y: e.clientY,
        overIndices,
        overDiscard,
        overMeldAction,
        overTableDrop,
      });
    };

    const onUp = (e: PointerEvent) => {
      const ap = activePointerRef.current;
      if (!ap || e.pointerId !== ap.pointerId) return;
      activePointerRef.current = null;
      onDiscardHoverChange?.(false);
      onHoverMeldChangeRef.current?.(null);
      onDragTileChangeRef.current?.(null);
      onTableDropHoverChangeRef.current?.(false);

      if (ap.dragging) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const meldEl = el?.closest('[data-table-meld-id]') as HTMLElement | null;
        const meldActionAttr = meldEl?.dataset.tableMeldAction;
        const tableDropEl = el?.closest('[data-table-drop-meld="true"]') as HTMLElement | null;
        const discardEl = el?.closest('[data-discard-zone="true"]') as HTMLElement | null;
        const slotEl = el?.closest('[data-rack-slot]') as HTMLElement | null;

        if (meldEl && (meldActionAttr === 'isleme' || meldActionAttr === 'swap') && meldEl.dataset.tableMeldId) {
          onDropOnMeldRef.current?.(meldEl.dataset.tableMeldId, meldActionAttr, ap.grabbedTile.id);
          onSelectTile(null);
        } else if (discardEl && canPlayPhaseRef.current) {
          // Dropping onto the discard zone discards just the single grabbed tile
          safeDiscardRef.current(ap.grabbedTile.id);
        } else if (tableDropEl && canDropGroupToTable(ap.tiles)) {
          onDropGroupOnTableRef.current?.(
            ap.tiles.map((t) => t.id),
            ap.tiles.length === 2
          );
          onSelectTile(null);
        } else if (slotEl) {
          const rawTarget = Number(slotEl.dataset.rackSlot);
          if (!Number.isNaN(rawTarget)) {
            if (ap.indices.length > 1) {
              const targetRange = computeGroupDropRange(rawTarget, ap.indices.length);
              moveGroup(ap.indices, targetRange);
            } else if (rawTarget !== ap.fromIdx) {
              moveTile(ap.fromIdx, rawTarget);
            }
          }
        }
        setDragState(null);
      } else {
        // Quick tap / click (no drag)
        const now = Date.now();
        const prevTap = lastTapRef.current;
        if (prevTap && prevTap.tileId === ap.grabbedTile.id && now - prevTap.time < 340 && canPlayPhaseRef.current) {
          lastTapRef.current = null;
          safeDiscardRef.current(ap.grabbedTile.id);
        } else {
          lastTapRef.current = { tileId: ap.grabbedTile.id, time: now };
          if (selectedRef.current === ap.grabbedTile.id) {
            onSelectTile(null);
          } else {
            onSelectTile(ap.grabbedTile.id);
            soundFX.tileClick();
          }
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [onSelectTile, onDiscardHoverChange]);

  const handleSlotPointerDown = (idx: number, e: React.PointerEvent) => {
    const tile = slots[idx];
    if (!tile) {
      if (selectedTileId) {
        const fromIdx = slots.findIndex((t) => t?.id === selectedTileId);
        if (fromIdx !== -1) {
          moveTile(fromIdx, idx);
          onSelectTile(null);
        }
      }
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const grp = getDraggableGroup(slotsRef.current, idx, okeyDefRef.current);
    activePointerRef.current = {
      pointerId: e.pointerId,
      fromIdx: idx,
      indices: grp.indices,
      tiles: grp.tiles,
      grabbedTile: tile,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  };

  // Live rack meld detection
  const analysis = useMemo(() => {
    if (!okeyDef) return { normalMelds: [] as Tile[][], normalPoints: 0, pairMelds: [] as Tile[][], pairCount: 0, totalHandPoints: 0 };
    const groups = extractRackGroups(slots);
    const normalMelds: Tile[][] = [];
    let normalPoints = 0;
    const pairMelds: Tile[][] = [];

    for (const g of groups) {
      if (g.length >= 3) {
        const res = validateRunOrGroup(g, okeyDef);
        if (res.valid) {
          normalMelds.push(res.orderedTiles);
          normalPoints += res.points;
        }
      } else if (g.length === 2) {
        const res = validatePair(g, okeyDef);
        if (res.valid) pairMelds.push(res.orderedTiles);
      }
    }

    const totalHandPoints = hand.reduce((sum, t) => {
      if (isOkeyTile(t, okeyDef)) return sum + 101;
      if (t.isFakeOkey) return sum + okeyDef.number;
      return sum + t.number;
    }, 0);

    return {
      normalMelds,
      normalPoints,
      pairMelds,
      pairCount: pairMelds.length,
      totalHandPoints,
    };
  }, [slots, okeyDef, hand]);

  // Precompute rightmost-handle indices of valid groups for a subtle visual cue
  const groupHandleIndices = useMemo(() => {
    const handles = new Set<number>();
    if (!okeyDef) return handles;
    for (let row = 0; row < 2; row++) {
      let start = -1;
      for (let col = 0; col <= 14; col++) {
        const t = col < 14 ? slots[row * 14 + col] : null;
        if (t && start === -1) start = col;
        if (!t && start !== -1) {
          const end = col - 1;
          const len = end - start + 1;
          const seg = slots.slice(row * 14 + start, row * 14 + end + 1) as Tile[];
          if (
            (len === 2 && validatePair(seg, okeyDef).valid) ||
            (len >= 3 && validateRunOrGroup(seg, okeyDef).valid)
          ) {
            handles.add(row * 14 + end);
          }
          start = -1;
        }
      }
    }
    return handles;
  }, [slots, okeyDef]);

  const selectedGroup = useMemo(() => {
    if (!selectedTileId || !okeyDef) return null;
    const groups = extractRackGroups(slots);
    const found = groups.find((g) => g.some((t) => t.id === selectedTileId));
    if (!found) return null;
    if (found.length >= 3) {
      const res = validateRunOrGroup(found, okeyDef);
      if (res.valid) return { type: 'meld' as const, ids: found.map((t) => t.id), points: res.points };
    }
    if (found.length === 2) {
      const res = validatePair(found, okeyDef);
      if (res.valid) return { type: 'pair' as const, ids: found.map((t) => t.id), points: res.points };
    }
    return null;
  }, [selectedTileId, slots, okeyDef]);

  const handleSortRuns = () => {
    if (!okeyDef) return;
    setSlots(sortRackByRuns(hand, okeyDef));
    soundFX.tileClick();
  };

  const handleSortPairs = () => {
    if (!okeyDef) return;
    setSlots(sortRackByPairs(hand, okeyDef));
    soundFX.tileClick();
  };

  const isSelectedTileIslek =
    Boolean(selectedTileId && okeyDef && islekPenalty) &&
    isTilePlayableOnTable(hand.find((t) => t.id === selectedTileId!)!, tableMelds, okeyDef!);
  const isSelectedTileOkey =
    Boolean(selectedTileId && okeyDef) && isOkeyTile(hand.find((t) => t.id === selectedTileId!)!, okeyDef!);

  const canOpenNormalNow =
    canPlayPhase &&
    myOpenType === 'none' &&
    analysis.normalMelds.length > 0 &&
    (analysis.normalPoints >= requiredNormalPoints ||
      hand.length - analysis.normalMelds.flat().length === 1);

  const canOpenPairsNow =
    canPlayPhase &&
    myOpenType === 'none' &&
    analysis.pairCount > 0 &&
    (analysis.pairCount >= requiredPairCount || hand.length - analysis.pairCount * 2 === 1);

  const isEldenNormal =
    canPlayPhase &&
    myOpenType === 'none' &&
    analysis.normalMelds.length > 0 &&
    hand.length - analysis.normalMelds.flat().length === 1;

  const isEldenPairs =
    canPlayPhase &&
    myOpenType === 'none' &&
    analysis.pairCount > 0 &&
    hand.length - analysis.pairCount * 2 === 1;

  const draggingIndexSet = useMemo(
    () => new Set(dragState ? dragState.indices : []),
    [dragState]
  );
  const overIndexSet = useMemo(
    () => new Set(dragState ? dragState.overIndices : []),
    [dragState]
  );

  return (
    <div className="okey-rack-wrap w-full max-w-[820px] mx-auto px-1.5 sm:px-2 pb-1.5 sm:pb-2 select-none">
      {/* Action Bar above rack */}
      <div className="okey-rack-bar flex flex-wrap items-center justify-between gap-1 sm:gap-1.5 mb-1.5">
        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={handleSortRuns}
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-black/45 hover:bg-black/65 border border-white/15 text-stone-100 text-[10px] sm:text-[11px] font-bold transition cursor-pointer"
          >
            <LayoutGrid className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-300" />
            Seri Diz
          </button>
          <button
            type="button"
            onClick={handleSortPairs}
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-black/45 hover:bg-black/65 border border-white/15 text-stone-100 text-[10px] sm:text-[11px] font-bold transition cursor-pointer"
          >
            <Layers className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-300" />
            Çift Diz
          </button>

          {myOpenType === 'none' ? (
            <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-black/40 border border-white/10 text-[10px] sm:text-[11px]">
              <span
                className={`font-black ${
                  analysis.normalPoints >= requiredNormalPoints ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {analysis.normalPoints}/{requiredNormalPoints}
              </span>
              <span className="text-white/25">|</span>
              <span
                className={`font-black ${
                  analysis.pairCount >= requiredPairCount ? 'text-emerald-400' : 'text-sky-300'
                }`}
              >
                {analysis.pairCount}/{requiredPairCount} Ç
              </span>
            </div>
          ) : (
            <div className="px-2 py-1 rounded-lg bg-black/40 border border-white/10 text-[10px] sm:text-[11px] text-emerald-200 font-semibold">
              El: <span className="font-black text-amber-300">{analysis.totalHandPoints}p</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5">
          {canUndo && isMyTurn && (
            <button
              type="button"
              onClick={onUndo}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-[10px] sm:text-[11px] font-bold shadow cursor-pointer transition"
            >
              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Geri Al
            </button>
          )}

          {myOpenType === 'none' && (
            <>
              <button
                type="button"
                disabled={!canOpenNormalNow}
                onClick={() => onOpenNormal(analysis.normalMelds.map((g) => g.map((t) => t.id)))}
                className={`flex items-center gap-1 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black shadow transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  isEldenNormal
                    ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 animate-pulse'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'
                }`}
              >
                <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                {isEldenNormal ? `Elden (${analysis.normalPoints})` : `El Aç (${analysis.normalPoints})`}
              </button>
              <button
                type="button"
                disabled={!canOpenPairsNow}
                onClick={() => onOpenPairs(analysis.pairMelds.map((g) => g.map((t) => t.id)))}
                className={`flex items-center gap-1 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black shadow transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  isEldenPairs
                    ? 'bg-gradient-to-r from-sky-400 to-indigo-400 text-stone-950 animate-pulse'
                    : 'bg-sky-500 hover:bg-sky-400 text-stone-950'
                }`}
              >
                <Layers className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                {isEldenPairs ? 'Çift Elden!' : `Çift (${analysis.pairCount})`}
              </button>
            </>
          )}

          {myOpenType === 'normal' && canPlayPhase && selectedGroup?.type === 'meld' && (
            <button
              type="button"
              onClick={() => {
                onAddMeld(selectedGroup.ids);
                onSelectTile(null);
              }}
              className="flex items-center gap-1 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-[10px] sm:text-[11px] font-black shadow cursor-pointer"
            >
              <PlusSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Per Ekle ({selectedGroup.points}p)
            </button>
          )}

          {myOpenType === 'pairs' && canPlayPhase && selectedGroup?.type === 'pair' && (
            <button
              type="button"
              onClick={() => {
                onAddPair(selectedGroup.ids);
                onSelectTile(null);
              }}
              className="flex items-center gap-1 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 text-[10px] sm:text-[11px] font-black shadow cursor-pointer"
            >
              <PlusSquare className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> Çift Ekle
            </button>
          )}

          {canPlayPhase && (
            <button
              type="button"
              disabled={!selectedTileId}
              onClick={() => {
                if (!selectedTileId) return;
                handleSafeDiscard(selectedTileId);
              }}
              className={`flex items-center gap-1 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-black shadow cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed ${
                !selectedTileId
                  ? 'bg-stone-700/80 text-stone-200 border border-white/15'
                  : (isSelectedTileIslek || isSelectedTileOkey) && hand.length > 1
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-amber-400 hover:bg-amber-300 text-stone-950'
              }`}
            >
              {selectedTileId && hand.length === 1 ? (
                <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              ) : (
                <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              )}
              {!selectedTileId
                ? 'Taşı At'
                : hand.length === 1
                  ? 'Bitir!'
                  : isSelectedTileIslek
                    ? 'At (İşlek!)'
                    : isSelectedTileOkey
                      ? 'At (Okey!)'
                      : 'Taşı At'}
            </button>
          )}
        </div>
      </div>

      {/* Warning banner when left discard was taken */}
      {tookDiscardTileId && isMyTurn && myOpenType === 'none' && (
        <div className="mb-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-[10px] sm:text-[11px] font-semibold flex items-center gap-1.5">
          <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
          <span>Yandan taş aldın! Bu taşla elini açmalı ya da <b>Geri Al</b> ile bırakmalısın.</span>
        </div>
      )}

      {/* Wooden Rack — 100% fluid 2×14 grid, ZERO horizontal scroll on mobile! */}
      <div
        data-rack-container="true"
        className={`okey-rack-wood wood-rack rounded-xl sm:rounded-2xl p-1 sm:p-2.5 transition-shadow duration-150 ${
          drawDragOverRack
            ? 'ring-2 ring-emerald-400 shadow-[0_0_28px_rgba(52,211,153,0.45)]'
            : ''
        }`}
      >
        <div className="okey-rack-grooves space-y-1 sm:space-y-1.5">
          {[0, 1].map((row) => (
            <div
              key={row}
              className="okey-rack-groove wood-groove rounded-md sm:rounded-lg p-[3px] sm:p-1 grid grid-cols-14 gap-[2px] sm:gap-1"
            >
              {Array.from({ length: 14 }).map((_, col) => {
                const idx = row * 14 + col;
                const tile = slots[idx];
                const isSelected = Boolean(tile && tile.id === selectedTileId);
                const isReq = Boolean(tile && tile.id === tookDiscardTileId);
                const isDraggingThis = draggingIndexSet.has(idx);
                const isDragOver = overIndexSet.has(idx) && !draggingIndexSet.has(idx);
                const isDrawTargetSlot = drawDragOverRack && drawDragOverSlot === idx;
                const isGroupHandle = Boolean(tile && groupHandleIndices.has(idx));
                const isNewlyAdded = Boolean(tile && newlyAddedIds.has(tile.id));

                return (
                  <div
                    key={idx}
                    data-rack-slot={idx}
                    onPointerDown={(e) => handleSlotPointerDown(idx, e)}
                    style={{ touchAction: 'none' }}
                    className={`okey-rack-slot relative aspect-[2/3] min-h-[38px] sm:min-h-[54px] flex items-center justify-center rounded-[4px] sm:rounded-md transition ${
                      isDrawTargetSlot
                        ? 'bg-emerald-400/40 ring-2 ring-emerald-300'
                        : isDragOver
                          ? 'bg-amber-400/35 ring-1 ring-amber-300'
                          : ''
                    } ${!tile && selectedTileId ? 'cursor-pointer hover:bg-white/10' : ''}`}
                  >
                    {tile ? (
                      <div
                        className={`relative w-full h-full flex items-center justify-center ${
                          isDraggingThis ? 'opacity-25 scale-90' : ''
                        } ${isNewlyAdded ? 'tile-land-in' : ''}`}
                      >
                        <TileView
                          tile={tile}
                          okeyDef={okeyDef}
                          size="rack"
                          selected={isSelected}
                          highlight={isReq ? 'required' : 'none'}
                          className="pointer-events-none"
                        />
                        {isGroupHandle && !isDraggingThis && (
                          <span
                            className="pointer-events-none absolute -right-[1px] top-1/2 -translate-y-1/2 w-[3px] h-3.5 sm:h-5 rounded-full bg-emerald-400/80 shadow"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    ) : (
                      <div className="w-full h-full rounded-[4px]" />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Subtle hint */}
      <div className="okey-rack-hint mt-1 flex items-center justify-between text-[9px] sm:text-[10px] text-emerald-100/60 px-1">
        <span>Perin en sağından tut: tüm grup birlikte taşınır</span>
        <span className="shrink-0 ml-2">{hand.length} taş</span>
      </div>

      {/* Floating dragged tile(s) ghost — shows full group side-by-side when dragging from rightmost tile! */}
      {dragState &&
        createPortal(
          dragState.overDiscard || dragState.overMeldAction !== 'none' || dragState.tiles.length === 1 ? (
            <div
              className="pointer-events-none fixed z-[9999] -translate-x-1/2 -translate-y-1/2 scale-110 drop-shadow-2xl"
              style={{ left: dragState.x, top: dragState.y }}
            >
              <TileView
                tile={dragState.grabbedTile}
                okeyDef={okeyDef}
                size="md"
                highlight={
                  dragState.overDiscard || dragState.overMeldAction !== 'none' ? 'required' : 'none'
                }
              />
            </div>
          ) : (
            <div
              className={`pointer-events-none fixed z-[9999] flex items-center gap-0.5 p-1 rounded-xl shadow-2xl backdrop-blur-sm ${
                dragState.overTableDrop
                  ? 'bg-emerald-900/80 ring-2 ring-emerald-300 shadow-[0_0_24px_rgba(52,211,153,0.65)]'
                  : 'bg-emerald-950/60 ring-2 ring-amber-400/90'
              }`}
              style={{
                left: dragState.x,
                top: dragState.y,
                transform: `translate(-85%, -50%) scale(${dragState.overTableDrop ? 1.08 : 1.02})`,
              }}
            >
              {dragState.tiles.map((t) => (
                <TileView key={t.id} tile={t} okeyDef={okeyDef} size="sm" />
              ))}
            </div>
          ),
          document.body
        )}
    </div>
  );
}
