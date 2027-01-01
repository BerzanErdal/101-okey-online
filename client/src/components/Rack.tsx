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
}: RackProps) {
  const [slots, setSlots] = useState<(Tile | null)[]>(() => Array(SLOT_COUNT).fill(null));
  const [dragState, setDragState] = useState<{
    tile: Tile;
    fromIdx: number;
    x: number;
    y: number;
    overIdx: number | null;
    overDiscard: boolean;
  } | null>(null);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const selectedRef = useRef(selectedTileId);
  selectedRef.current = selectedTileId;
  const lastTapRef = useRef<{ tileId: string; time: number } | null>(null);
  const canPlayPhaseRef = useRef(false);
  const activePointerRef = useRef<{
    pointerId: number;
    fromIdx: number;
    tile: Tile;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);

  // Sync server hand with local 28-slot arrangement (preserving user order)
  useEffect(() => {
    setSlots((prev) => {
      const handMap = new Map(hand.map((t) => [t.id, t]));
      const next: (Tile | null)[] = prev.map((t) => (t && handMap.has(t.id) ? handMap.get(t.id)! : null));
      const placedIds = new Set(next.filter(Boolean).map((t) => t!.id));
      for (const t of hand) {
        if (!placedIds.has(t.id)) {
          let emptyIdx = -1;
          for (let i = SLOT_COUNT - 1; i >= 0; i--) {
            if (next[i] === null) {
              emptyIdx = i;
              break;
            }
          }
          if (emptyIdx === -1) emptyIdx = next.findIndex((s) => s === null);
          if (emptyIdx !== -1) next[emptyIdx] = t;
        }
      }
      return next;
    });
  }, [hand]);

  useEffect(() => {
    if (selectedTileId && !hand.some((t) => t.id === selectedTileId)) {
      onSelectTile(null);
    }
  }, [hand, selectedTileId, onSelectTile]);

  const canPlayPhase = isMyTurn && turnPhase === 'play';
  canPlayPhaseRef.current = canPlayPhase;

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

  // Unified pointer-based drag & drop (works identically on iOS, Android, and desktop!)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ap = activePointerRef.current;
      if (!ap || e.pointerId !== ap.pointerId) return;

      const dx = e.clientX - ap.startX;
      const dy = e.clientY - ap.startY;
      if (!ap.dragging && Math.hypot(dx, dy) < 8) return;
      ap.dragging = true;

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const slotEl = el?.closest('[data-rack-slot]') as HTMLElement | null;
      const discardEl = el?.closest('[data-discard-zone="true"]') as HTMLElement | null;

      const overIdx = slotEl ? Number(slotEl.dataset.rackSlot) : null;
      const overDiscard = Boolean(discardEl && canPlayPhaseRef.current);

      onDiscardHoverChange?.(overDiscard);
      setDragState({
        tile: ap.tile,
        fromIdx: ap.fromIdx,
        x: e.clientX,
        y: e.clientY,
        overIdx: Number.isNaN(overIdx as number) ? null : overIdx,
        overDiscard,
      });
    };

    const onUp = (e: PointerEvent) => {
      const ap = activePointerRef.current;
      if (!ap || e.pointerId !== ap.pointerId) return;
      activePointerRef.current = null;
      onDiscardHoverChange?.(false);

      if (ap.dragging) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const discardEl = el?.closest('[data-discard-zone="true"]') as HTMLElement | null;
        const slotEl = el?.closest('[data-rack-slot]') as HTMLElement | null;

        if (discardEl && canPlayPhaseRef.current) {
          safeDiscardRef.current(ap.tile.id);
        } else if (slotEl) {
          const toIdx = Number(slotEl.dataset.rackSlot);
          if (!Number.isNaN(toIdx) && toIdx !== ap.fromIdx) {
            moveTile(ap.fromIdx, toIdx);
          }
        }
        setDragState(null);
      } else {
        // Quick tap / click (no drag)
        const now = Date.now();
        const prevTap = lastTapRef.current;
        if (prevTap && prevTap.tileId === ap.tile.id && now - prevTap.time < 340 && canPlayPhaseRef.current) {
          lastTapRef.current = null;
          safeDiscardRef.current(ap.tile.id);
        } else {
          lastTapRef.current = { tileId: ap.tile.id, time: now };
          if (selectedRef.current === ap.tile.id) {
            onSelectTile(null);
          } else {
            onSelectTile(ap.tile.id);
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
      // Tapping an empty slot moves the currently selected tile there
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
    activePointerRef.current = {
      pointerId: e.pointerId,
      fromIdx: idx,
      tile,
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

  return (
    <div className="w-full max-w-[820px] mx-auto px-1.5 sm:px-2 pb-1.5 sm:pb-2 select-none">
      {/* Action Bar above rack */}
      <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-1.5 mb-1.5">
        {/* Left: Sort & Live score */}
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

        {/* Right: Contextual Turn Actions */}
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
      <div className="wood-rack rounded-xl sm:rounded-2xl p-1 sm:p-2.5">
        <div className="space-y-1 sm:space-y-1.5">
          {[0, 1].map((row) => (
            <div
              key={row}
              className="wood-groove rounded-md sm:rounded-lg p-[3px] sm:p-1 grid grid-cols-14 gap-[2px] sm:gap-1"
            >
              {Array.from({ length: 14 }).map((_, col) => {
                const idx = row * 14 + col;
                const tile = slots[idx];
                const isSelected = Boolean(tile && tile.id === selectedTileId);
                const isReq = Boolean(tile && tile.id === tookDiscardTileId);
                const isDraggingThis = Boolean(dragState && dragState.fromIdx === idx);
                const isDragOver = Boolean(dragState && dragState.overIdx === idx && dragState.fromIdx !== idx);

                return (
                  <div
                    key={idx}
                    data-rack-slot={idx}
                    onPointerDown={(e) => handleSlotPointerDown(idx, e)}
                    style={{ touchAction: 'none' }}
                    className={`aspect-[2/3] min-h-[38px] sm:min-h-[54px] flex items-center justify-center rounded-[4px] sm:rounded-md transition ${
                      isDragOver ? 'bg-amber-400/35 ring-1 ring-amber-300' : ''
                    } ${!tile && selectedTileId ? 'cursor-pointer hover:bg-white/10' : ''}`}
                  >
                    {tile ? (
                      <div
                        className={`w-full h-full flex items-center justify-center ${
                          isDraggingThis ? 'opacity-25 scale-90' : ''
                        }`}
                      >
                        <TileView
                          tile={tile}
                          okeyDef={okeyDef}
                          size="rack"
                          selected={isSelected}
                          highlight={isReq ? 'required' : 'none'}
                          className="pointer-events-none"
                        />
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
      <div className="mt-1 flex items-center justify-between text-[9px] sm:text-[10px] text-emerald-100/60 px-1">
        <span>Sürükle-bırak diz • Çift dokun / sağa sürükle: taş at</span>
        <span className="shrink-0 ml-2">{hand.length} taş</span>
      </div>

      {/* Floating dragged tile ghost (works seamlessly on mobile touch + desktop mouse) */}
      {dragState &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[9999] -translate-x-1/2 -translate-y-1/2 scale-110 drop-shadow-2xl"
            style={{ left: dragState.x, top: dragState.y }}
          >
            <TileView
              tile={dragState.tile}
              okeyDef={okeyDef}
              size="md"
              highlight={dragState.overDiscard ? 'required' : 'none'}
            />
          </div>,
          document.body
        )}
    </div>
  );
}
