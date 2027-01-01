import { useEffect, useMemo, useState } from 'react';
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
import type { ClientGameState, GameEvent, PlayerPublicInfo } from '@shared/types';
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

  // Turn countdown timer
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
    <div className="h-[100dvh] felt-table felt-pattern flex flex-col overflow-hidden relative">
      {/* Top Bar */}
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-black/35 border-b border-white/10 backdrop-blur-md z-30">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/icon-192.png"
            alt="101 Okey"
            className="w-8 h-8 rounded-lg shadow object-cover ring-1 ring-amber-400/40 shrink-0"
          />
          <button
            type="button"
            onClick={copyRoomCode}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold text-amber-300 tracking-wider cursor-pointer transition"
            title="Davet linkini kopyala"
          >
            {gameState.roomCode}
            {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-stone-300" />}
          </button>
          <span className="hidden md:inline text-xs text-emerald-100/80 font-semibold whitespace-nowrap">
            El {gameState.round}/{gameState.settings.totalRounds} •{' '}
            {gameState.settings.mode === 'pairs' ? 'Eşli' : 'Tekli'} •{' '}
            {gameState.settings.katlamali ? 'Katlamalı' : 'Normal'}
          </span>
        </div>

        {/* Center turn pill */}
        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shadow transition ${
              isMyTurn
                ? 'bg-amber-400 text-stone-950'
                : 'bg-white/10 text-stone-200'
            }`}
          >
            <span>
              {isMyTurn
                ? gameState.turnPhase === 'draw'
                  ? 'Sıra Sende: Taş Çek'
                  : 'Sıra Sende: Aç / Taş At'
                : `${playerNames[gameState.currentTurnSeat] || ''} oynuyor`}
            </span>
            {remainingSec !== null && (
              <span
                className={`flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  remainingSec <= 10 ? 'bg-rose-600 text-white animate-pulse' : 'bg-black/25'
                }`}
              >
                <Clock className="w-2.5 h-2.5" />
                {remainingSec}
              </span>
            )}
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <VoicePanel voice={voice} players={gameState.players} mySeat={mySeat} />
          <button
            type="button"
            onClick={onOpenScoreboard}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-100 text-xs font-semibold cursor-pointer transition"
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
            <MessageCircle className="w-4 h-4" />
            {unreadChat > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                {unreadChat}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onToggleSfx}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-100 cursor-pointer transition"
            title={sfxMuted ? 'Ses efektlerini aç' : 'Ses efektlerini kapat'}
          >
            {sfxMuted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4" />}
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
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Event Toasts (top-right so top player badge stays unobstructed) */}
      <div className="pointer-events-none fixed top-16 right-3 z-40 flex flex-col items-end gap-1.5 w-full max-w-xs px-1">
        {toasts.map((ev) => (
          <div
            key={ev.id}
            className={`animate-toast-in px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-xl backdrop-blur-md border ${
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
      <main className="flex-1 min-h-0 flex flex-col px-2 sm:px-4 pt-2 pb-1 gap-1.5 relative">
        {/* Top Opponent Seat */}
        <div className="shrink-0 flex justify-center items-center gap-4">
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
        <div className="flex-1 min-h-0 grid grid-cols-[auto_1fr_auto] items-stretch gap-2 sm:gap-3">
          {/* Left Opponent + Drawable Discard */}
          <div className="flex flex-col items-center justify-center gap-2 min-w-[78px] sm:min-w-[116px]">
            {leftP && (
              <>
                <PlayerBadge
                  player={leftP}
                  isTurn={gameState.currentTurnSeat === leftP.seat}
                  speaking={voice.speakingSeats.has(leftP.seat)}
                  voicePeer={voice.peers.find((v) => v.seat === leftP.seat)}
                  isPairsMode={gameState.settings.mode === 'pairs'}
                  okeyDef={gameState.okeyDef}
                />
                <div className="flex flex-col items-center gap-1">
                  <span className="text-[10px] font-semibold text-emerald-200/70">Sol Taş</span>
                  {leftP.lastDiscard ? (
                    <div className="relative">
                      <TileView
                        tile={leftP.lastDiscard}
                        okeyDef={gameState.okeyDef}
                        size="sm"
                        highlight={canTakeLeftDiscard ? 'required' : 'none'}
                        onClick={canTakeLeftDiscard ? onDrawDiscard : undefined}
                        title={canTakeLeftDiscard ? 'Yandan al (elini açmak zorundasın!)' : undefined}
                      />
                      {canTakeLeftDiscard && (
                        <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-emerald-400 text-stone-950 text-[9px] font-black whitespace-nowrap shadow">
                          AL
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="w-8 h-11 rounded-[5px] border border-dashed border-white/20 bg-black/20" />
                  )}
                </div>
              </>
            )}
          </div>

          {/* Center Area: Deck/Indicator bar + Opened Melds Board */}
          <div className="min-h-0 flex flex-col gap-2 rounded-2xl bg-black/20 border border-emerald-300/15 p-2 sm:p-3 overflow-hidden">
            {/* Deck & Gösterge Strip */}
            <div className="shrink-0 flex flex-wrap items-center justify-center gap-3 sm:gap-5 pb-2 border-b border-white/10">
              {/* Indicator (Gösterge) */}
              {gameState.indicator && (
                <div className="flex items-center gap-1.5">
                  <div className="text-right">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-emerald-200/70">Gösterge</div>
                    <div className="text-[10px] font-bold text-amber-300">
                      Okey: {gameState.okeyDef?.number}
                    </div>
                  </div>
                  <TileView tile={gameState.indicator} okeyDef={null} size="sm" />
                </div>
              )}

              {/* Draw Pile */}
              <button
                type="button"
                onClick={canDrawDeck ? onDrawDeck : undefined}
                disabled={!canDrawDeck}
                className={`relative flex items-center gap-2 px-3 py-1.5 rounded-xl transition ${
                  canDrawDeck
                    ? 'bg-emerald-500/25 hover:bg-emerald-500/40 ring-2 ring-amber-400 cursor-pointer shadow-lg animate-pulse'
                    : 'bg-black/25 opacity-85 cursor-default'
                }`}
                title={canDrawDeck ? 'Ortadan taş çek' : undefined}
              >
                <div className="okey-tile-back w-7 h-10 rounded-[5px] flex items-center justify-center font-display font-black text-xs text-stone-700">
                  {gameState.drawPileCount}
                </div>
                <div className="text-left">
                  <div className="text-[11px] font-black text-white">
                    {canDrawDeck ? 'Taş Çek!' : 'Orta Deste'}
                  </div>
                  <div className="text-[10px] text-emerald-200/80">{gameState.drawPileCount} taş kaldı</div>
                </div>
              </button>

              {/* Required Opening Bar */}
              <div className="flex items-center gap-2 px-3 py-1 rounded-xl bg-black/30 border border-white/10 text-[11px]">
                <span className="text-stone-400">Baraj:</span>
                <span className="font-black text-amber-300">{gameState.requiredNormalPoints}p</span>
                <span className="text-white/20">|</span>
                <span className="font-black text-sky-300">{gameState.requiredPairCount} Çift</span>
              </div>
            </div>

            {/* Opened Melds */}
            <div className="flex-1 min-h-0">
              <TableMelds
                melds={gameState.tableMelds}
                okeyDef={gameState.okeyDef}
                playerNames={playerNames}
                mySeat={mySeat}
                selectedTile={selectedTile}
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

          {/* Right Opponent + My Last Discard */}
          <div className="flex flex-col items-center justify-center gap-2 min-w-[78px] sm:min-w-[116px]">
            {rightP && (
              <>
                <PlayerBadge
                  player={rightP}
                  isTurn={gameState.currentTurnSeat === rightP.seat}
                  speaking={voice.speakingSeats.has(rightP.seat)}
                  voicePeer={voice.peers.find((v) => v.seat === rightP.seat)}
                  isPairsMode={gameState.settings.mode === 'pairs'}
                  okeyDef={gameState.okeyDef}
                />
                <div
                  onDragOver={(e) => {
                    if (!canDiscardNow) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (!discardDragOver) setDiscardDragOver(true);
                  }}
                  onDragLeave={() => {
                    if (discardDragOver) setDiscardDragOver(false);
                  }}
                  onDrop={(e) => {
                    setDiscardDragOver(false);
                    if (!canDiscardNow) return;
                    e.preventDefault();
                    const tileId = e.dataTransfer.getData('application/x-okey-tile');
                    if (tileId) handleSafeDiscardFromTable(tileId);
                  }}
                  onClick={() => {
                    if (canDiscardNow && selectedTileId) {
                      handleSafeDiscardFromTable(selectedTileId);
                    }
                  }}
                  className={`flex flex-col items-center gap-1.5 px-3 py-2.5 rounded-2xl border-2 border-dashed transition ${
                    discardDragOver
                      ? 'border-amber-300 bg-amber-400/25 scale-105 shadow-[0_0_24px_rgba(251,191,36,0.45)]'
                      : canDiscardNow
                        ? 'border-amber-400/70 bg-amber-500/10 hover:bg-amber-500/20 cursor-pointer'
                        : 'border-transparent'
                  }`}
                  title={canDiscardNow ? 'Taş atmak için buraya sürükle veya tıkla' : undefined}
                >
                  <span className={`text-[10px] font-bold whitespace-nowrap ${canDiscardNow ? 'text-amber-300' : 'text-amber-200/70'}`}>
                    {discardDragOver ? 'Bırak & At!' : canDiscardNow ? 'Buraya At' : 'Attığın'}
                  </span>
                  {me.lastDiscard ? (
                    <TileView tile={me.lastDiscard} okeyDef={gameState.okeyDef} size="sm" />
                  ) : (
                    <div
                      className={`w-9 h-12 rounded-[6px] border-2 border-dashed flex items-center justify-center text-[9px] font-bold text-center leading-tight px-0.5 ${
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

      {/* Bottom: Player's own status strip + Wooden Rack */}
      <footer className="shrink-0 bg-gradient-to-t from-black/55 via-black/25 to-transparent pt-1">
        <div className="max-w-[820px] mx-auto px-3 mb-1 flex items-center justify-between text-[11px]">
          <div className="flex items-center gap-2">
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-white text-[10px] ${
                voice.speakingSeats.has(mySeat) ? 'speaking-ring ring-2 ring-emerald-400' : ''
              }`}
              style={{ backgroundColor: me.avatarColor }}
            >
              {me.name.slice(0, 1).toUpperCase()}
            </div>
            <span className="font-bold text-white">{me.name}</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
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
                  ? `${me.openedPairCount} Çift Açtı`
                  : `${me.openedPoints}p Açtı`}
            </span>
            {me.roundPenalty > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 font-bold">
                Ceza: +{me.roundPenalty}
              </span>
            )}
          </div>
          <div className="text-amber-300 font-display font-black">Skor: {me.totalScore}</div>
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
        />
      </footer>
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
}: {
  player: PlayerPublicInfo;
  isTurn: boolean;
  speaking: boolean;
  voicePeer?: { muted: boolean; joined: boolean };
  isPairsMode: boolean;
  isPartner?: boolean;
  okeyDef: ClientGameState['okeyDef'];
  showLastDiscard?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded-2xl px-2.5 py-1.5 border backdrop-blur-md transition max-w-[175px] ${
        isTurn
          ? 'bg-amber-500/25 border-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.3)]'
          : 'bg-black/40 border-white/15'
      } ${!player.connected ? 'opacity-50' : ''}`}
    >
      <div className="relative shrink-0">
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-white text-xs shadow ${
            speaking ? 'speaking-ring ring-2 ring-emerald-400' : ''
          }`}
          style={{ backgroundColor: player.avatarColor }}
        >
          {player.isBot ? <Bot className="w-4 h-4" /> : player.name.slice(0, 1).toUpperCase()}
        </div>
        {voicePeer?.joined && voicePeer.muted && (
          <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-600 flex items-center justify-center ring-1 ring-black">
            <MicOff className="w-2 h-2 text-white" />
          </span>
        )}
      </div>

      <div className="min-w-0 leading-tight">
        <div className="flex items-center gap-1">
          <span className="text-xs font-bold text-white truncate">{player.name}</span>
          {isPairsMode && isPartner && (
            <span className="text-[8px] font-black uppercase px-1 rounded bg-sky-500/30 text-sky-200">Eş</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-emerald-200/80">
          <span>{player.tileCount} taş</span>
          <span>•</span>
          <span className="text-amber-300 font-bold">{player.totalScore}p</span>
        </div>
        <div className="flex items-center gap-1 mt-0.5">
          {player.openType !== 'none' && (
            <span
              className={`text-[9px] font-bold px-1 rounded ${
                player.openType === 'pairs' ? 'bg-sky-500/30 text-sky-200' : 'bg-emerald-500/30 text-emerald-200'
              }`}
            >
              {player.openType === 'pairs' ? `${player.openedPairCount} çift` : `${player.openedPoints}p`}
            </span>
          )}
          {player.roundPenalty > 0 && (
            <span className="text-[9px] font-bold px-1 rounded bg-rose-500/30 text-rose-200">
              +{player.roundPenalty}
            </span>
          )}
        </div>
      </div>

      {showLastDiscard && player.lastDiscard && (
        <div className="ml-1 shrink-0">
          <TileView tile={player.lastDiscard} okeyDef={okeyDef} size="xs" />
        </div>
      )}
    </div>
  );
}
