import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Layers,
  LayoutGrid,
  PlusSquare,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { OkeyDef, OpenType, Tile } from '@shared/types';
import { isOkeyTile, isTilePlayableOnTable, validatePair, validateRunOrGroup } from '@shared/rules';
import { sortRackByPairs, sortRackByRuns } from '@shared/solver';
import type { Meld } from '@shared/types';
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
}: RackProps) {
  const [slots, setSlots] = useState<(Tile | null)[]>(() => Array(SLOT_COUNT).fill(null));
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const pointerStartRef = useRef<{ idx: number; x: number; y: number } | null>(null);

  // Sync server hand with local 28-slot arrangement (preserving user order)
  useEffect(() => {
    setSlots((prev) => {
      const handMap = new Map(hand.map((t) => [t.id, t]));
      const next: (Tile | null)[] = prev.map((t) => (t && handMap.has(t.id) ? handMap.get(t.id)! : null));
      const placedIds = new Set(next.filter(Boolean).map((t) => t!.id));
      for (const t of hand) {
        if (!placedIds.has(t.id)) {
          // Prefer placing new tile at end of row 1 or any empty slot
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

  // Clear selection if tile disappeared
  useEffect(() => {
    if (selectedTileId && !hand.some((t) => t.id === selectedTileId)) {
      onSelectTile(null);
    }
  }, [hand, selectedTileId, onSelectTile]);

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

  // Detect if the group containing selectedTile is a valid single meld/pair (for post-open addMeld)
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

  // Drag & Drop handlers (HTML5 desktop + touch-friendly pointer swap)
  const handleSlotPointerDown = (idx: number, e: React.PointerEvent) => {
    const tile = slots[idx];
    if (!tile) return;
    pointerStartRef.current = { idx, x: e.clientX, y: e.clientY };
  };

  const handleSlotClick = (idx: number) => {
    const tile = slots[idx];
    if (!tile) {
      // Clicking an empty slot moves the selected tile there (great for mobile!)
      if (selectedTileId) {
        const fromIdx = slots.findIndex((t) => t?.id === selectedTileId);
        if (fromIdx !== -1) {
          moveTile(fromIdx, idx);
          onSelectTile(null);
        }
      }
      return;
    }

    // Double-tap / swap when another tile is selected? Toggle select cleanly
    if (selectedTileId === tile.id) {
      onSelectTile(null);
    } else {
      onSelectTile(tile.id);
      soundFX.tileClick();
    }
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

  const canPlayPhase = isMyTurn && turnPhase === 'play';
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
    <div className="w-full max-w-[820px] mx-auto px-2 pb-2 select-none">
      {/* Action Bar above rack */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-2">
        {/* Left: Sort & Live score */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSortRuns}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/45 hover:bg-black/65 border border-white/15 text-stone-100 text-[11px] font-bold transition cursor-pointer"
            title="Otomatik seri/grup diz"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-amber-300" />
            Seri Diz
          </button>
          <button
            type="button"
            onClick={handleSortPairs}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/45 hover:bg-black/65 border border-white/15 text-stone-100 text-[11px] font-bold transition cursor-pointer"
            title="Otomatik çift diz"
          >
            <Layers className="w-3.5 h-3.5 text-sky-300" />
            Çift Diz
          </button>

          {myOpenType === 'none' ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/40 border border-white/10 text-[11px]">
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
                {analysis.pairCount}/{requiredPairCount} Çift
              </span>
            </div>
          ) : (
            <div className="px-2.5 py-1 rounded-lg bg-black/40 border border-white/10 text-[11px] text-emerald-200 font-semibold">
              El Toplamı: <span className="font-black text-amber-300">{analysis.totalHandPoints}</span>
            </div>
          )}
        </div>

        {/* Right: Contextual Turn Actions */}
        <div className="flex items-center gap-1.5">
          {canUndo && isMyTurn && (
            <button
              type="button"
              onClick={onUndo}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-white text-[11px] font-bold shadow cursor-pointer transition"
              title="Bu turdaki hamleleri geri al"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Geri Al
            </button>
          )}

          {myOpenType === 'none' && (
            <>
              <button
                type="button"
                disabled={!canOpenNormalNow}
                onClick={() => onOpenNormal(analysis.normalMelds.map((g) => g.map((t) => t.id)))}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-black shadow transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  isEldenNormal
                    ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 animate-pulse'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {isEldenNormal ? `Elden Bit (${analysis.normalPoints})` : `El Aç (${analysis.normalPoints})`}
              </button>
              <button
                type="button"
                disabled={!canOpenPairsNow}
                onClick={() => onOpenPairs(analysis.pairMelds.map((g) => g.map((t) => t.id)))}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-black shadow transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  isEldenPairs
                    ? 'bg-gradient-to-r from-sky-400 to-indigo-400 text-stone-950 animate-pulse'
                    : 'bg-sky-500 hover:bg-sky-400 text-stone-950'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                {isEldenPairs ? 'Çift Elden!' : `Çift Aç (${analysis.pairCount})`}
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
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-[11px] font-black shadow cursor-pointer"
            >
              <PlusSquare className="w-3.5 h-3.5" /> Per Ekle ({selectedGroup.points}p)
            </button>
          )}

          {myOpenType === 'pairs' && canPlayPhase && selectedGroup?.type === 'pair' && (
            <button
              type="button"
              onClick={() => {
                onAddPair(selectedGroup.ids);
                onSelectTile(null);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 text-[11px] font-black shadow cursor-pointer"
            >
              <PlusSquare className="w-3.5 h-3.5" /> Çift Ekle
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
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-black shadow cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed ${
                !selectedTileId
                  ? 'bg-stone-700/80 text-stone-200 border border-white/15'
                  : (isSelectedTileIslek || isSelectedTileOkey) && hand.length > 1
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-amber-400 hover:bg-amber-300 text-stone-950'
              }`}
              title="Seçili taşı yere at (veya taşa çift tıkla / sağa sürükle)"
            >
              {selectedTileId && hand.length === 1 ? <Sparkles className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
              {!selectedTileId
                ? 'Taş Seç & At'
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
        <div className="mb-1.5 px-3 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-100 text-[11px] font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-300" />
            Yandan taş aldın! Bu taşla elini açmalı ya da <b>Geri Al</b> ile bırakmalısın.
          </span>
        </div>
      )}

      {/* Wooden Rack (2 rows x 14 slots) */}
      <div className="wood-rack rounded-2xl p-2 sm:p-3 overflow-x-auto slim-scroll">
        <div className="min-w-[600px] space-y-1.5 sm:space-y-2">
          {[0, 1].map((row) => (
            <div key={row} className="wood-groove rounded-lg p-1 grid grid-cols-14 gap-1">
              {Array.from({ length: 14 }).map((_, col) => {
                const idx = row * 14 + col;
                const tile = slots[idx];
                const isSelected = Boolean(tile && tile.id === selectedTileId);
                const isReq = Boolean(tile && tile.id === tookDiscardTileId);
                const isDragOver = dragOverIdx === idx;
                return (
                  <div
                    key={idx}
                    draggable={Boolean(tile)}
                    onDragStart={(e) => {
                      if (!tile) return;
                      setDragFromIdx(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                      e.dataTransfer.setData('application/x-okey-tile', tile.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIdx !== idx) setDragOverIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (dragOverIdx === idx) setDragOverIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const from = dragFromIdx ?? Number(e.dataTransfer.getData('text/plain'));
                      if (!Number.isNaN(from)) moveTile(from, idx);
                      setDragFromIdx(null);
                      setDragOverIdx(null);
                    }}
                    onDragEnd={() => {
                      setDragFromIdx(null);
                      setDragOverIdx(null);
                    }}
                    onPointerDown={(e) => handleSlotPointerDown(idx, e)}
                    onClick={() => handleSlotClick(idx)}
                    onDoubleClick={() => {
                      if (tile && canPlayPhase) handleSafeDiscard(tile.id);
                    }}
                    className={`h-[56px] sm:h-[62px] flex items-center justify-center rounded-md transition ${
                      isDragOver ? 'bg-amber-400/25 ring-1 ring-amber-400' : ''
                    } ${!tile && selectedTileId ? 'cursor-pointer hover:bg-white/10' : ''}`}
                  >
                    {tile ? (
                      <TileView
                        tile={tile}
                        okeyDef={okeyDef}
                        size="md"
                        selected={isSelected}
                        highlight={isReq ? 'required' : 'none'}
                        className="cursor-grab active:cursor-grabbing"
                      />
                    ) : (
                      <div className="w-full h-full rounded-md" />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Subtle hint */}
      <div className="mt-1 flex items-center justify-between text-[10px] text-emerald-100/60 px-1">
        <span>Sürükle-bırak ile diz • Çift tıkla veya sağa sürükleyerek taş at</span>
        <span>{hand.length} taş elinde</span>
      </div>
    </div>
  );
}
