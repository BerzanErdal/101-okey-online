import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Bot,
  Check,
  Clock,
  Copy,
  LogOut,
  MessageCircle,
  MicOff,
  ScrollText,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ClientGameState, GameEvent, PlayerPublicInfo, Tile as TileType } from '@shared/types';
import { isOkeyTile, isTilePlayableOnTable } from '@shared/rules';
import type { UseVoiceChatResult } from '../hooks/useVoiceChat';
import { TileView } from './Tile';
import { TableMelds } from './TableMelds';
import { Rack } from './Rack';
import { VoicePanel } from './VoicePanel';

interface GameTableProps {
  gameState: ClientGameState;
  voice: UseVoiceChatResult;
  toasts: GameEvent[];
  sfxMuted: boolean;
  onToggleSfx: () => void;
  onDrawDeck: () => void;
  onDrawDiscard: () => void;
  onOpenNormal: (groups: string[][]) => void;
  onOpenPairs: (groups: string[][]) => void;
  onAddMeld: (tileIds: string[]) => void;
  onAddPair: (tileIds: string[]) => void;
  onIsleme: (meldId: string, tileId: string) => void;
  onSwapOkey: (meldId: string, tileId: string) => void;
  onDiscard: (tileId: string) => void;
  onUndo: () => void;
  onOpenScoreboard: () => void;
  onOpenRules: () => void;
  onToggleChat: () => void;
  unreadChat: number;
  onLeaveRoom: () => void;
}

export function GameTable({
  gameState,
  voice,
  toasts,
  sfxMuted,
  onToggleSfx,
  onDrawDeck,
  onDrawDiscard,
  onOpenNormal,
  onOpenPairs,
  onAddMeld,
  onAddPair,
  onIsleme,
  onSwapOkey,
  onDiscard,
  onUndo,
  onOpenScoreboard,
  onOpenRules,
  onToggleChat,
  unreadChat,
  onLeaveRoom,
}: GameTableProps) {
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [discardDragOver, setDiscardDragOver] = useState(false);
  const [draggedRackTile, setDraggedRackTile] = useState<TileType | null>(null);
  const [hoveredMeldId, setHoveredMeldId] = useState<string | null>(null);
  const [tableDropHover, setTableDropHover] = useState(false);

  // Drag-to-draw & fly-in animation state
  const preferredDropSlotRef = useRef<number | null>(null);
  const deckBtnRef = useRef<HTMLButtonElement | null>(null);
  const leftDiscardRef = useRef<HTMLDivElement | null>(null);
  const drawPointerRef = useRef<{
    pointerId: number;
    source: 'deck' | 'discard';
    tile?: TileType;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const [drawDrag, setDrawDrag] = useState<{
    source: 'deck' | 'discard';
    tile?: TileType;
    x: number;
    y: number;
    overRack: boolean;
    overSlot: number | null;
  } | null>(null);
  const [flyAnim, setFlyAnim] = useState<{
    source: 'deck' | 'discard';
    tile?: TileType;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    active: boolean;
  } | null>(null);

  const mySeat = gameState.mySeat;
  const isMyTurn = gameState.currentTurnSeat === mySeat;
  const me = gameState.players.find((p) => p.seat === mySeat)!;
  const rightSeat = (mySeat + 1) % 4;
  const topSeat = (mySeat + 2) % 4;
  const leftSeat = (mySeat + 3) % 4;

  const rightP = gameState.players.find((p) => p.seat === rightSeat);
  const topP = gameState.players.find((p) => p.seat === topSeat);
  const leftP = gameState.players.find((p) => p.seat === leftSeat);

  const playerNames = useMemo(() => {
    const m: Record<number, string> = {};
    for (const p of gameState.players) m[p.seat] = p.name;
    return m;
  }, [gameState.players]);

  const selectedTile = useMemo(
    () => gameState.myHand.find((t) => t.id === selectedTileId) ?? null,
    [gameState.myHand, selectedTileId]
  );

  useEffect(() => {
    if (!gameState.turnDeadline) {
      setRemainingSec(null);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((gameState.turnDeadline! - Date.now()) / 1000));
      setRemainingSec(diff);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [gameState.turnDeadline]);

  const copyRoomCode = () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${gameState.roomCode}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    });
  };

  const canTakeLeftDiscard =
    isMyTurn &&
    gameState.turnPhase === 'draw' &&
    me.openType === 'none' &&
    Boolean(leftP?.lastDiscard);

  const canDrawDeck = isMyTurn && gameState.turnPhase === 'draw' && gameState.drawPileCount > 0;
  const canDiscardNow = isMyTurn && gameState.turnPhase === 'play';

  const onDrawDeckRef = useRef(onDrawDeck);
  onDrawDeckRef.current = onDrawDeck;
  const onDrawDiscardRef = useRef(onDrawDiscard);
  onDrawDiscardRef.current = onDrawDiscard;

  const triggerFlyToRack = (source: 'deck' | 'discard', originEl: HTMLElement | null, tile?: TileType) => {
    const rackEl = document.querySelector('[data-rack-container="true"]');
    if (!originEl || !rackEl) return;
    const fromRect = originEl.getBoundingClientRect();
    const toRect = rackEl.getBoundingClientRect();
    setFlyAnim({
      source,
      tile,
      fromX: fromRect.left + fromRect.width / 2,
      fromY: fromRect.top + fromRect.height / 2,
      toX: toRect.left + toRect.width * 0.72,
      toY: toRect.top + toRect.height * 0.35,
      active: false,
    });
    window.requestAnimationFrame(() => {
      setFlyAnim((cur) => (cur ? { ...cur, active: true } : null));
    });
    window.setTimeout(() => setFlyAnim(null), 340);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const dp = drawPointerRef.current;
      if (!dp || e.pointerId !== dp.pointerId) return;
      const dist = Math.hypot(e.clientX - dp.startX, e.clientY - dp.startY);
      if (!dp.dragging && dist < 10) return;
      dp.dragging = true;

      const el = document.elementFromPoint(e.clientX, e.clientY);
      const slotEl = el?.closest('[data-rack-slot]') as HTMLElement | null;
      const rackEl = el?.closest('[data-rack-container="true"]');
      const overSlot = slotEl ? Number(slotEl.dataset.rackSlot) : null;
      setDrawDrag({
        source: dp.source,
        tile: dp.tile,
        x: e.clientX,
        y: e.clientY,
        overRack: Boolean(rackEl || slotEl),
        overSlot: overSlot !== null && !Number.isNaN(overSlot) ? overSlot : null,
      });
    };

    const onUp = (e: PointerEvent) => {
      const dp = drawPointerRef.current;
      if (!dp || e.pointerId !== dp.pointerId) return;
      drawPointerRef.current = null;

      if (dp.dragging) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const slotEl = el?.closest('[data-rack-slot]') as HTMLElement | null;
        const rackEl = el?.closest('[data-rack-container="true"]');
        if (rackEl || slotEl) {
          const slotIdx = slotEl ? Number(slotEl.dataset.rackSlot) : NaN;
          preferredDropSlotRef.current = !Number.isNaN(slotIdx) ? slotIdx : null;
          if (dp.source === 'deck') onDrawDeckRef.current();
          else onDrawDiscardRef.current();
        }
        setDrawDrag(null);
      } else {
        // Quick tap/click -> fly-in animation straight from source into rack!
        if (dp.source === 'deck') {
          triggerFlyToRack('deck', deckBtnRef.current);
          onDrawDeckRef.current();
        } else {
          triggerFlyToRack('discard', leftDiscardRef.current, dp.tile);
          onDrawDiscardRef.current();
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
  }, []);

  const startDrawPointer = (source: 'deck' | 'discard', e: React.PointerEvent, tile?: TileType) => {
    if (source === 'deck' && !canDrawDeck) return;
    if (source === 'discard' && !canTakeLeftDiscard) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    drawPointerRef.current = {
      pointerId: e.pointerId,
      source,
      tile,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  };

  const handleSafeDiscardFromTable = (tileId: string) => {
    const tile = gameState.myHand.find((t) => t.id === tileId);
    if (!tile || !canDiscardNow) return;
    if (gameState.okeyDef && gameState.myHand.length > 1) {
      if (isOkeyTile(tile, gameState.okeyDef)) {
        if (!window.confirm('DİKKAT: Okey taşını yere atarsanız +101 ceza yersiniz! Yine de atılsın mı?')) return;
      } else if (
        gameState.settings.islekPenalty &&
        isTilePlayableOnTable(tile, gameState.tableMelds, gameState.okeyDef)
      ) {
        if (!window.confirm('DİKKAT: Bu taş masada işlek (+101 ceza olabilir)! Yine de atılsın mı?')) return;
      }
    }
    onDiscard(tileId);
    setSelectedTileId(null);
  };

  return (
    <div className="okey-game-shell h-[100dvh] felt-table felt-pattern flex flex-col overflow-hidden relative">
      {/* Top Bar — compact on mobile */}
      <header className="okey-header shrink-0 flex items-center justify-between gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 bg-black/35 border-b border-white/10 backdrop-blur-md z-30">
        <div className="flex items-center gap-1.5 min-w-0">
          <img
            src="/icon-192.png"
            alt="101 Okey"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg shadow object-cover ring-1 ring-amber-400/40 shrink-0"
          />
          <button
            type="button"
            onClick={copyRoomCode}
            className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] sm:text-[11px] font-bold text-amber-300 tracking-wider cursor-pointer transition"
            title="Davet linkini kopyala"
          >
            <span className="hidden min-[380px]:inline">{gameState.roomCode}</span>
            {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-stone-300" />}
          </button>
          <span className="hidden md:inline text-xs text-emerald-100/80 font-semibold whitespace-nowrap">
            El {gameState.round}/{gameState.settings.totalRounds} •{' '}
            {gameState.settings.mode === 'pairs' ? 'Eşli' : 'Tekli'} •{' '}
            {gameState.settings.katlamali ? 'Katlamalı' : 'Normal'}
          </span>
        </div>

        {/* Center turn pill */}
        <div
          className={`flex items-center gap-1 px-2 sm:px-3 py-1 rounded-full text-[10px] sm:text-xs font-bold shadow transition truncate max-w-[145px] sm:max-w-none ${
            isMyTurn ? 'bg-amber-400 text-stone-950' : 'bg-white/10 text-stone-200'
          }`}
        >
          <span className="truncate sm:hidden">
            {isMyTurn
              ? gameState.turnPhase === 'draw'
                ? 'Taş Çek'
                : 'Aç / At'
              : `${playerNames[gameState.currentTurnSeat] || ''}`}
          </span>
          <span className="hidden sm:inline">
            {isMyTurn
              ? gameState.turnPhase === 'draw'
                ? 'Sıra Sende: Taş Çek'
                : 'Sıra Sende: Aç / Taş At'
              : `${playerNames[gameState.currentTurnSeat] || ''} oynuyor`}
          </span>
          {remainingSec !== null && (
            <span
              className={`flex items-center gap-0.5 px-1 rounded-full text-[9px] sm:text-[10px] font-black shrink-0 ${
                remainingSec <= 10 ? 'bg-rose-600 text-white animate-pulse' : 'bg-black/25'
              }`}
            >
              <Clock className="w-2.5 h-2.5" />
              {remainingSec}
            </span>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <VoicePanel voice={voice} players={gameState.players} mySeat={mySeat} />
          <button
            type="button"
            onClick={onOpenScoreboard}
            className="flex items-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-100 text-xs font-semibold cursor-pointer transition"
            title="Yazboz / Skor Tablosu"
          >
            <ScrollText className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Skor</span>
          </button>
          <button
            type="button"
            onClick={onToggleChat}
            className="relative p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-100 cursor-pointer transition"
            title="Sohbet"
          >
            <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            {unreadChat > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                {unreadChat}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onToggleSfx}
            className="hidden min-[420px]:flex p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-100 cursor-pointer transition"
            title={sfxMuted ? 'Ses efektlerini aç' : 'Ses efektlerini kapat'}
          >
            {sfxMuted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            className="hidden sm:flex p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-100 cursor-pointer transition"
            title="Kurallar"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer transition"
            title="Masadan ayrıl"
          >
            <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>
      </header>

      {/* Event Toasts (compact top-right so top player badge stays unobstructed on mobile) */}
      <div className="pointer-events-none fixed top-[52px] sm:top-16 right-1.5 sm:right-3 z-40 flex flex-col items-end gap-1 max-w-[180px] sm:max-w-xs">
        {toasts.map((ev) => (
          <div
            key={ev.id}
            className={`animate-toast-in px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] sm:text-xs font-bold shadow-xl backdrop-blur-md border ${
              ev.type === 'penalty'
                ? 'bg-rose-950/90 border-rose-400/60 text-rose-100'
                : ev.type === 'open' || ev.type === 'swap' || ev.type === 'finish'
                  ? 'bg-amber-950/90 border-amber-400/60 text-amber-200'
                  : 'bg-black/75 border-white/15 text-stone-100'
            }`}
          >
            {ev.message}
          </div>
        ))}
      </div>

      {/* Main Playing Area */}
      <main className="okey-main flex-1 min-h-0 flex flex-col px-1.5 sm:px-4 pt-1.5 sm:pt-2 pb-1 gap-1 sm:gap-1.5 relative">
        {/* Top Opponent Seat */}
        <div className="okey-top-seat shrink-0 flex justify-center items-center">
          {topP && (
            <PlayerBadge
              player={topP}
              isTurn={gameState.currentTurnSeat === topP.seat}
              speaking={voice.speakingSeats.has(topP.seat)}
              voicePeer={voice.peers.find((v) => v.seat === topP.seat)}
              isPairsMode={gameState.settings.mode === 'pairs'}
              isPartner={gameState.settings.mode === 'pairs'}
              okeyDef={gameState.okeyDef}
              showLastDiscard
            />
          )}
        </div>

        {/* Middle Row: Left Player | Center Table (Deck + Melds) | Right Player */}
        <div className="flex-1 min-h-0 grid grid-cols-[58px_1fr_58px] sm:grid-cols-[118px_1fr_118px] items-stretch gap-1 sm:gap-3">
          {/* Left Opponent + Drawable Discard */}
          <div className="flex flex-col items-center justify-center gap-1.5 sm:gap-2">
            {leftP && (
              <>
                <PlayerBadge
                  player={leftP}
                  isTurn={gameState.currentTurnSeat === leftP.seat}
                  speaking={voice.speakingSeats.has(leftP.seat)}
                  voicePeer={voice.peers.find((v) => v.seat === leftP.seat)}
                  isPairsMode={gameState.settings.mode === 'pairs'}
                  okeyDef={gameState.okeyDef}
                  compactMobile
                />
                <div className="flex flex-col items-center gap-0.5">
                  <span className="text-[9px] sm:text-[10px] font-semibold text-emerald-200/70">Sol</span>
                  {leftP.lastDiscard ? (
                    <div
                      ref={leftDiscardRef}
                      style={{ touchAction: canTakeLeftDiscard ? 'none' : 'auto' }}
                      onPointerDown={(e) => startDrawPointer('discard', e, leftP.lastDiscard!)}
                      className={`relative ${canTakeLeftDiscard ? 'cursor-grab active:cursor-grabbing' : ''} ${
                        drawDrag?.source === 'discard' ? 'opacity-30 scale-90' : ''
                      }`}
                    >
                      <TileView
                        tile={leftP.lastDiscard}
                        okeyDef={gameState.okeyDef}
                        size="sm"
                        highlight={canTakeLeftDiscard ? 'required' : 'none'}
                        title={canTakeLeftDiscard ? 'Sürükle veya dokun: yandan al (elini açmak zorundasın!)' : undefined}
                        className="pointer-events-none"
                      />
                      {canTakeLeftDiscard && (
                        <span className="pointer-events-none absolute -bottom-3.5 left-1/2 -translate-x-1/2 px-1 py-0.5 rounded bg-emerald-400 text-stone-950 text-[8px] sm:text-[9px] font-black whitespace-nowrap shadow">
                          AL
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="w-7 h-10 sm:w-8 sm:h-11 rounded-[5px] border border-dashed border-white/20 bg-black/20" />
                  )}
                </div>
              </>
            )}
          </div>

          {/* Center Area: Deck/Indicator bar + Opened Melds Board */}
          <div className="min-h-0 flex flex-col gap-1.5 sm:gap-2 rounded-2xl bg-black/20 border border-emerald-300/15 p-1.5 sm:p-3 overflow-hidden">
            {/* Deck & Gösterge Strip */}
            <div className="okey-deck-strip shrink-0 flex flex-wrap items-center justify-center gap-2 sm:gap-5 pb-1.5 sm:pb-2 border-b border-white/10">
              {gameState.indicator && (
                <div className="flex items-center gap-1 sm:gap-1.5">
                  <div className="text-right leading-tight">
                    <div className="text-[8px] sm:text-[9px] font-bold uppercase tracking-wider text-emerald-200/70">Gösterge</div>
                    <div className="text-[9px] sm:text-[10px] font-bold text-amber-300">
                      Ok: {gameState.okeyDef?.number}
                    </div>
                  </div>
                  <TileView tile={gameState.indicator} okeyDef={null} size="xs" />
                </div>
              )}

              {/* Draw Pile — tap OR drag onto any rack slot! */}
              <button
                ref={deckBtnRef}
                type="button"
                disabled={!canDrawDeck}
                style={{ touchAction: canDrawDeck ? 'none' : 'auto' }}
                onPointerDown={(e) => startDrawPointer('deck', e)}
                className={`relative flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl transition select-none ${
                  canDrawDeck
                    ? 'bg-emerald-500/25 hover:bg-emerald-500/40 ring-2 ring-amber-400 cursor-grab active:cursor-grabbing shadow-lg animate-pulse'
                    : 'bg-black/25 opacity-85 cursor-default'
                } ${drawDrag?.source === 'deck' ? 'scale-95 opacity-75' : ''}`}
                title={canDrawDeck ? 'Dokun veya ıstakaya sürükle!' : undefined}
              >
                <div className="okey-tile-back w-6 h-8 sm:w-7 sm:h-10 rounded-[4px] sm:rounded-[5px] flex items-center justify-center font-display font-black text-[10px] sm:text-xs text-stone-700 pointer-events-none">
                  {gameState.drawPileCount}
                </div>
                <div className="text-left leading-tight pointer-events-none">
                  <div className="text-[10px] sm:text-[11px] font-black text-white">
                    {canDrawDeck ? 'Çek!' : 'Deste'}
                  </div>
                  <div className="hidden sm:block text-[10px] text-emerald-200/80">
                    {canDrawDeck ? 'Dokun / Sürükle' : `${gameState.drawPileCount} taş kaldı`}
                  </div>
                </div>
              </button>

              {/* Required Opening Bar */}
              <div className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-0.5 sm:py-1 rounded-xl bg-black/30 border border-white/10 text-[9px] sm:text-[11px]">
                <span className="font-black text-amber-300">{gameState.requiredNormalPoints}p</span>
                <span className="text-white/20">|</span>
                <span className="font-black text-sky-300">{gameState.requiredPairCount}Ç</span>
              </div>
            </div>

            {/* Opened Melds (also accepts whole-group drops after opening!) */}
            <div
              data-table-drop-meld="true"
              className={`relative flex-1 min-h-0 rounded-xl transition ${
                tableDropHover
                  ? 'ring-2 ring-emerald-400 bg-emerald-500/15 shadow-[inset_0_0_24px_rgba(52,211,153,0.3)]'
                  : ''
              }`}
            >
              {tableDropHover && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                  <span className="px-3.5 py-1.5 rounded-full bg-emerald-400 text-stone-950 font-display font-black text-xs shadow-xl">
                    {me.openType === 'pairs' ? 'Masaya Bırak (Çift Ekle)' : 'Masaya Bırak (Per Ekle)'}
                  </span>
                </div>
              )}
              <TableMelds
                melds={gameState.tableMelds}
                okeyDef={gameState.okeyDef}
                playerNames={playerNames}
                mySeat={mySeat}
                selectedTile={selectedTile}
                draggedTile={draggedRackTile}
                hoveredMeldId={hoveredMeldId}
                canInteract={isMyTurn && gameState.turnPhase === 'play'}
                myOpenType={me.openType}
                onIsleme={(meldId, tileId) => {
                  onIsleme(meldId, tileId);
                  setSelectedTileId(null);
                }}
                onSwapOkey={(meldId, tileId) => {
                  onSwapOkey(meldId, tileId);
                  setSelectedTileId(null);
                }}
              />
            </div>
          </div>

          {/* Right Opponent + Discard Drop Zone (works with touch drag!) */}
          <div className="flex flex-col items-center justify-center gap-1.5 sm:gap-2">
            {rightP && (
              <>
                <PlayerBadge
                  player={rightP}
                  isTurn={gameState.currentTurnSeat === rightP.seat}
                  speaking={voice.speakingSeats.has(rightP.seat)}
                  voicePeer={voice.peers.find((v) => v.seat === rightP.seat)}
                  isPairsMode={gameState.settings.mode === 'pairs'}
                  okeyDef={gameState.okeyDef}
                  compactMobile
                />
                <div
                  data-discard-zone="true"
                  onClick={() => {
                    if (canDiscardNow && selectedTileId) {
                      handleSafeDiscardFromTable(selectedTileId);
                    }
                  }}
                  className={`flex flex-col items-center gap-1 px-1.5 sm:px-3 py-1.5 sm:py-2.5 rounded-xl sm:rounded-2xl border-2 border-dashed transition ${
                    discardDragOver
                      ? 'border-amber-300 bg-amber-400/30 scale-105 shadow-[0_0_24px_rgba(251,191,36,0.5)]'
                      : canDiscardNow
                        ? 'border-amber-400/70 bg-amber-500/10 hover:bg-amber-500/20 cursor-pointer'
                        : 'border-transparent'
                  }`}
                >
                  <span className={`text-[9px] sm:text-[10px] font-bold whitespace-nowrap ${canDiscardNow ? 'text-amber-300' : 'text-amber-200/70'}`}>
                    {discardDragOver ? 'Bırak!' : canDiscardNow ? 'At' : 'Attığın'}
                  </span>
                  {me.lastDiscard ? (
                    <TileView tile={me.lastDiscard} okeyDef={gameState.okeyDef} size="sm" />
                  ) : (
                    <div
                      className={`w-7 h-10 sm:w-9 sm:h-12 rounded-[5px] sm:rounded-[6px] border-2 border-dashed flex items-center justify-center text-[8px] sm:text-[9px] font-bold ${
                        canDiscardNow
                          ? 'border-amber-400/70 bg-amber-400/10 text-amber-200'
                          : 'border-white/20 bg-black/20 text-transparent'
                      }`}
                    >
                      {canDiscardNow ? 'AT' : ''}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Bottom: Player's own status strip + Fluid Wooden Rack */}
      <footer className="shrink-0 bg-gradient-to-t from-black/55 via-black/25 to-transparent pt-0.5 sm:pt-1">
        <div className="okey-player-strip max-w-[820px] mx-auto px-2 sm:px-3 mb-0.5 sm:mb-1 flex items-center justify-between text-[10px] sm:text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <div
              className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center font-bold text-white text-[9px] sm:text-[10px] shrink-0 ${
                voice.speakingSeats.has(mySeat) ? 'speaking-ring ring-2 ring-emerald-400' : ''
              }`}
              style={{ backgroundColor: me.avatarColor }}
            >
              {me.name.slice(0, 1).toUpperCase()}
            </div>
            <span className="font-bold text-white truncate">{me.name}</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-bold shrink-0 ${
                me.openType === 'none'
                  ? 'bg-white/10 text-stone-300'
                  : me.openType === 'pairs'
                    ? 'bg-sky-500/30 text-sky-200'
                    : 'bg-emerald-500/30 text-emerald-200'
              }`}
            >
              {me.openType === 'none'
                ? 'Açmadı'
                : me.openType === 'pairs'
                  ? `${me.openedPairCount} Çift`
                  : `${me.openedPoints}p`}
            </span>
            {me.roundPenalty > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 font-bold shrink-0">
                +{me.roundPenalty}
              </span>
            )}
          </div>
          <div className="text-amber-300 font-display font-black shrink-0">Skor: {me.totalScore}</div>
        </div>

        <Rack
          hand={gameState.myHand}
          okeyDef={gameState.okeyDef}
          tableMelds={gameState.tableMelds}
          isMyTurn={isMyTurn}
          turnPhase={gameState.turnPhase}
          myOpenType={me.openType}
          requiredNormalPoints={gameState.requiredNormalPoints}
          requiredPairCount={gameState.requiredPairCount}
          tookDiscardTileId={gameState.tookDiscardTileId}
          canUndo={gameState.canUndo}
          islekPenalty={gameState.settings.islekPenalty}
          selectedTileId={selectedTileId}
          onSelectTile={setSelectedTileId}
          onOpenNormal={onOpenNormal}
          onOpenPairs={onOpenPairs}
          onAddMeld={onAddMeld}
          onAddPair={onAddPair}
          onDiscard={onDiscard}
          onUndo={onUndo}
          onDiscardHoverChange={setDiscardDragOver}
          onDragTileChange={setDraggedRackTile}
          onHoverMeldChange={setHoveredMeldId}
          onDropOnMeld={(meldId, action, tileId) => {
            if (action === 'swap') onSwapOkey(meldId, tileId);
            else onIsleme(meldId, tileId);
            setSelectedTileId(null);
          }}
          onTableDropHoverChange={setTableDropHover}
          onDropGroupOnTable={(tileIds, isPair) => {
            if (isPair) onAddPair(tileIds);
            else onAddMeld(tileIds);
            setSelectedTileId(null);
          }}
          preferredDropSlotRef={preferredDropSlotRef}
          drawDragOverRack={Boolean(drawDrag?.overRack)}
          drawDragOverSlot={drawDrag?.overSlot ?? null}
        />
      </footer>

      {/* Floating drag-to-draw ghost tile */}
      {drawDrag &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[9999] drop-shadow-2xl transition-transform duration-75"
            style={{
              left: drawDrag.x,
              top: drawDrag.y,
              transform: `translate(-50%, -50%) scale(${drawDrag.overRack ? 1.15 : 1.05}) rotate(-4deg)`,
            }}
          >
            {drawDrag.source === 'discard' && drawDrag.tile ? (
              <TileView
                tile={drawDrag.tile}
                okeyDef={gameState.okeyDef}
                size="md"
                highlight={drawDrag.overRack ? 'required' : 'none'}
              />
            ) : (
              <div
                className={`okey-tile-back w-11 h-[60px] rounded-[7px] flex items-center justify-center font-display font-black text-sm text-stone-700 ${
                  drawDrag.overRack ? 'ring-2 ring-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.6)]' : 'ring-2 ring-amber-300'
                }`}
              >
                ★
              </div>
            )}
          </div>,
          document.body
        )}

      {/* Smooth tap-to-draw flying tile animation */}
      {flyAnim &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[9998] drop-shadow-2xl"
            style={{
              left: flyAnim.active ? flyAnim.toX : flyAnim.fromX,
              top: flyAnim.active ? flyAnim.toY : flyAnim.fromY,
              transform: `translate(-50%, -50%) scale(${flyAnim.active ? 0.92 : 1.12}) rotate(${flyAnim.active ? '0deg' : '-8deg'})`,
              opacity: flyAnim.active ? 0.35 : 1,
              transition: 'left 300ms cubic-bezier(0.22, 1, 0.36, 1), top 300ms cubic-bezier(0.22, 1, 0.36, 1), transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease-out',
            }}
          >
            {flyAnim.source === 'discard' && flyAnim.tile ? (
              <TileView tile={flyAnim.tile} okeyDef={gameState.okeyDef} size="md" highlight="required" />
            ) : (
              <div className="okey-tile-back w-11 h-[60px] rounded-[7px] flex items-center justify-center font-display font-black text-sm text-stone-700 ring-2 ring-amber-300">
                ★
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

function PlayerBadge({
  player,
  isTurn,
  speaking,
  voicePeer,
  isPairsMode,
  isPartner,
  okeyDef,
  showLastDiscard,
  compactMobile = false,
}: {
  player: PlayerPublicInfo;
  isTurn: boolean;
  speaking: boolean;
  voicePeer?: { muted: boolean; joined: boolean };
  isPairsMode: boolean;
  isPartner?: boolean;
  okeyDef: ClientGameState['okeyDef'];
  showLastDiscard?: boolean;
  compactMobile?: boolean;
}) {
  return (
    <div
      className={`flex items-center ${compactMobile ? 'flex-col sm:flex-row text-center sm:text-left px-1.5 sm:px-2.5 py-1.5 gap-1 sm:gap-2 w-full sm:w-auto' : 'gap-2 px-2.5 py-1.5'} rounded-2xl border backdrop-blur-md transition max-w-[180px] ${
        isTurn
          ? 'bg-amber-500/25 border-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.3)]'
          : 'bg-black/40 border-white/15'
      } ${!player.connected ? 'opacity-50' : ''}`}
    >
      <div className="relative shrink-0">
        <div
          className={`${compactMobile ? 'w-7 h-7 sm:w-8 sm:h-8' : 'w-8 h-8'} rounded-full flex items-center justify-center font-bold text-white text-xs shadow ${
            speaking ? 'speaking-ring ring-2 ring-emerald-400' : ''
          }`}
          style={{ backgroundColor: player.avatarColor }}
        >
          {player.isBot ? <Bot className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : player.name.slice(0, 1).toUpperCase()}
        </div>
        {voicePeer?.joined && voicePeer.muted && (
          <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-600 flex items-center justify-center ring-1 ring-black">
            <MicOff className="w-2 h-2 text-white" />
          </span>
        )}
      </div>

      <div className="min-w-0 leading-tight w-full sm:w-auto">
        <div className={`flex items-center gap-1 ${compactMobile ? 'justify-center sm:justify-start' : ''}`}>
          <span className="text-[10px] sm:text-xs font-bold text-white truncate max-w-[52px] sm:max-w-[92px]">
            {compactMobile ? player.name.split(' ')[0] : player.name}
          </span>
          {isPairsMode && isPartner && (
            <span className="text-[8px] font-black uppercase px-1 rounded bg-sky-500/30 text-sky-200">Eş</span>
          )}
        </div>
        <div className={`flex items-center gap-1 text-[9px] sm:text-[10px] text-emerald-200/80 ${compactMobile ? 'justify-center sm:justify-start' : ''}`}>
          <span>{player.tileCount}t</span>
          <span className="hidden sm:inline">•</span>
          <span className="text-amber-300 font-bold hidden sm:inline">{player.totalScore}p</span>
        </div>
        {(player.openType !== 'none' || player.roundPenalty > 0) && (
          <div className={`flex flex-wrap items-center gap-0.5 mt-0.5 ${compactMobile ? 'justify-center sm:justify-start' : ''}`}>
            {player.openType !== 'none' && (
              <span
                className={`text-[8px] sm:text-[9px] font-bold px-1 rounded ${
                  player.openType === 'pairs' ? 'bg-sky-500/30 text-sky-200' : 'bg-emerald-500/30 text-emerald-200'
                }`}
              >
                {player.openType === 'pairs' ? `${player.openedPairCount}ç` : `${player.openedPoints}p`}
              </span>
            )}
            {player.roundPenalty > 0 && (
              <span className="text-[8px] sm:text-[9px] font-bold px-1 rounded bg-rose-500/30 text-rose-200">
                +{player.roundPenalty}
              </span>
            )}
          </div>
        )}
      </div>

      {showLastDiscard && player.lastDiscard && (
        <div className="ml-0.5 shrink-0">
          <TileView tile={player.lastDiscard} okeyDef={okeyDef} size="xs" />
        </div>
      )}
    </div>
  );
}
