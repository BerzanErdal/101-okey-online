import { Server } from 'socket.io';
import {
  applyAddTileToMeld,
  applySwapOkeyInMeld,
  calculateRoundScores,
  dealRound,
  getRequiredOpening,
  getTileFaceValue,
  isOkeyTile,
  isTilePlayableOnTable,
  validateOpening,
  validatePair,
  validateRunOrGroup,
} from '../shared/rules.js';
import {
  ClientGameState,
  ClientToServerEvents,
  GameActionResult,
  GameEvent,
  PenaltyLog,
  PlayerPublicInfo,
  RoundSummary,
  ServerToClientEvents,
  Tile,
} from '../shared/types.js';
import { Room, RoomManager, TurnSnapshot } from './roomManager.js';
import { scheduleBotTurn } from './botAI.js';

export type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneMelds(melds: Room['tableMelds']): Room['tableMelds'] {
  return melds.map((m) => ({
    ...m,
    tiles: m.tiles.map((t) => ({ ...t })),
    assignments: m.assignments.map((a) => ({ ...a })),
  }));
}

export class GameController {
  constructor(
    private io: TypedIO,
    private roomManager: RoomManager
  ) {}

  public emitState(room: Room) {
    for (let seat = 0; seat < 4; seat++) {
      const p = room.players[seat];
      if (p && !p.isBot && p.socketId) {
        this.io.to(p.socketId).emit('game:state', this.buildClientState(room, seat));
      }
    }
  }

  public emitEvent(room: Room, event: Omit<GameEvent, 'id' | 'timestamp'>) {
    const full: GameEvent = {
      ...event,
      id: uid('ev'),
      timestamp: Date.now(),
    };
    this.io.to(room.code).emit('game:event', full);
  }

  public emitSystemChat(room: Room, text: string) {
    const msg = {
      id: uid('sys'),
      seat: -1,
      senderName: 'Masa',
      text,
      timestamp: Date.now(),
      isSystem: true,
    };
    room.chatMessages.push(msg);
    if (room.chatMessages.length > 100) room.chatMessages.shift();
    this.io.to(room.code).emit('chat:message', msg);
  }

  public buildClientState(room: Room, mySeat: number): ClientGameState {
    const me = room.players[mySeat];
    const req = getRequiredOpening(mySeat, room.settings, room.openedHistory);

    const players: PlayerPublicInfo[] = [];
    for (let seat = 0; seat < 4; seat++) {
      const p = room.players[seat];
      if (!p) continue;
      players.push({
        seat: p.seat,
        id: p.id,
        name: p.name,
        avatarColor: p.avatarColor,
        isBot: p.isBot,
        isHost: p.isHost,
        connected: p.connected,
        tileCount: p.hand.length,
        openType: p.openType,
        openedPoints: p.openedPoints,
        openedPairCount: p.openedPairCount,
        totalScore: p.totalScore,
        roundPenalty: p.instantPenalties,
        lastDiscard: p.discards.length > 0 ? p.discards[p.discards.length - 1] : null,
        discardCount: p.discards.length,
        discards: p.discards,
      });
    }

    return {
      roomCode: room.code,
      phase: room.phase,
      settings: room.settings,
      mySeat,
      isHost: Boolean(me?.isHost),
      players,
      round: room.round,
      dealerSeat: room.dealerSeat,
      currentTurnSeat: room.currentTurnSeat,
      turnPhase: room.turnPhase,
      turnDeadline: room.turnDeadline,
      indicator: room.indicator,
      okeyDef: room.okeyDef,
      drawPileCount: room.drawPile.length,
      tableMelds: room.tableMelds,
      myHand: me ? me.hand : [],
      tookDiscardTileId: room.currentTurnSeat === mySeat ? room.tookDiscardTileId : null,
      tookDiscardFromSeat: room.currentTurnSeat === mySeat ? room.tookDiscardFromSeat : null,
      canUndo: room.currentTurnSeat === mySeat && room.turnSnapshot !== null,
      requiredNormalPoints: req.requiredPoints,
      requiredPairCount: req.requiredPairs,
      highestOpenPoints: req.highestOpenPoints,
      highestOpenPairs: req.highestOpenPairs,
      lastRoundSummary: room.phase === 'round_end' || room.phase === 'game_end' ? room.lastRoundSummary : null,
      roundHistory: room.roundHistory,
      penaltyLogs: room.penaltyLogs,
      chatMessages: room.chatMessages,
      didIslemeThisTurn: room.currentTurnSeat === mySeat ? room.didIslemeThisTurn : false,
      openedInPreviousTurn: Boolean(me?.openedInPreviousTurn),
    };
  }

  private clearTimers(room: Room) {
    if (room.turnTimerHandle) {
      clearTimeout(room.turnTimerHandle);
      room.turnTimerHandle = null;
    }
    if (room.botTimerHandle) {
      clearTimeout(room.botTimerHandle);
      room.botTimerHandle = null;
    }
    room.turnDeadline = null;
  }

  private addPenalty(room: Room, seat: number, amount: number, reason: string) {
    const p = room.players[seat];
    if (!p) return;
    p.instantPenalties += amount;
    const log: PenaltyLog = {
      id: uid('pen'),
      round: room.round,
      seat,
      playerName: p.name,
      amount,
      reason,
      timestamp: Date.now(),
    };
    room.penaltyLogs.push(log);
    room.roundPenaltyLogs.push(log);
    this.emitEvent(room, {
      type: 'penalty',
      seat,
      amount,
      message: `${p.name}: +${amount} ceza (${reason})`,
    });
  }

  public startNewGame(room: Room): GameActionResult {
    // Auto-fill empty seats? Require 4 seats filled (host can add bots easily)
    for (let i = 0; i < 4; i++) {
      if (!room.players[i]) {
        return { ok: false, error: 'Oyunu başlatmak için 4 koltuk dolu olmalıdır (boş yerlere bot ekleyebilirsiniz).' };
      }
    }
    room.round = 0;
    room.dealerSeat = 2;
    room.roundHistory = [];
    room.penaltyLogs = [];
    room.lastRoundSummary = null;
    for (const p of room.players) {
      if (p) p.totalScore = 0;
    }
    this.startRound(room);
    return { ok: true };
  }

  public startRound(room: Room) {
    this.clearTimers(room);
    room.round += 1;
    room.dealerSeat = (room.dealerSeat + 1) % 4;
    const dealt = dealRound(room.dealerSeat);

    room.phase = 'playing';
    room.indicator = dealt.indicator;
    room.okeyDef = dealt.okeyDef;
    room.drawPile = dealt.drawPile;
    room.tableMelds = [];
    room.openedHistory = [];
    room.roundPenaltyLogs = [];
    room.currentTurnSeat = dealt.startingSeat;
    room.turnPhase = 'play'; // Starting player already has 22 tiles!
    room.tookDiscardTileId = null;
    room.tookDiscardFromSeat = null;
    room.didIslemeThisTurn = false;
    room.turnSnapshot = null;
    room.pendingLeftDiscardPenalty = null;
    room.lastRoundSummary = null;

    for (let i = 0; i < 4; i++) {
      const p = room.players[i]!;
      p.hand = dealt.hands[i];
      p.discards = [];
      p.openType = 'none';
      p.openedPoints = 0;
      p.openedPairCount = 0;
      p.openedInPreviousTurn = false;
      p.instantPenalties = 0;
    }

    const starter = room.players[dealt.startingSeat]!;
    this.emitEvent(room, {
      type: 'info',
      seat: dealt.startingSeat,
      message: `${room.round}. El başladı! İlk hamle: ${starter.name}`,
    });
    this.emitSystemChat(room, `🎲 ${room.round}. el başladı. İlk oyuncu: ${starter.name}.`);

    this.scheduleTurn(room);
    this.emitState(room);
  }

  public startNextRound(room: Room): GameActionResult {
    if (room.phase !== 'round_end') {
      return { ok: false, error: 'Yeni ele geçilecek durumda değil.' };
    }
    this.startRound(room);
    return { ok: true };
  }

  private captureSnapshotIfNeeded(room: Room, seat: number) {
    if (room.turnSnapshot !== null) return;
    const p = room.players[seat]!;
    const snap: TurnSnapshot = {
      hand: p.hand.map((t) => ({ ...t })),
      tableMelds: cloneMelds(room.tableMelds),
      discardsBySeat: room.players.map((pl) => (pl ? pl.discards.map((t) => ({ ...t })) : [])),
      openType: p.openType,
      openedPoints: p.openedPoints,
      openedPairCount: p.openedPairCount,
      didIslemeThisTurn: room.didIslemeThisTurn,
      tookDiscardTileId: room.tookDiscardTileId,
      tookDiscardFromSeat: room.tookDiscardFromSeat,
      openedHistoryLen: room.openedHistory.length,
      openedWithLeftDiscardPendingPenalty: room.pendingLeftDiscardPenalty
        ? { ...room.pendingLeftDiscardPenalty }
        : null,
    };
    room.turnSnapshot = snap;
  }

  public scheduleTurn(room: Room) {
    this.clearTimers(room);
    if (room.phase !== 'playing') return;

    const current = room.players[room.currentTurnSeat];
    if (!current) return;

    if (current.isBot) {
      room.turnDeadline = null;
      scheduleBotTurn(room, this);
      return;
    }

    if (room.settings.turnTimeSeconds > 0) {
      const ms = room.settings.turnTimeSeconds * 1000;
      room.turnDeadline = Date.now() + ms;
      room.turnTimerHandle = setTimeout(() => {
        this.handleTurnTimeout(room, room.currentTurnSeat);
      }, ms);
    } else {
      room.turnDeadline = null;
    }
  }

  private handleTurnTimeout(room: Room, seat: number) {
    if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;
    const p = room.players[seat];
    if (!p || !room.okeyDef) return;

    if (room.turnPhase === 'draw') {
      this.drawFromDeck(room, seat);
      if (room.phase !== 'playing') return;
    }

    // If player took left discard and never opened, undo so they don't get stuck
    if (room.tookDiscardTileId && p.openType === 'none') {
      this.undoTurn(room, seat);
      if (room.turnPhase === 'draw') {
        this.drawFromDeck(room, seat);
        if (room.phase !== 'playing') return;
      }
    }

    // Pick safest tile to discard (avoid okey and işlek)
    const candidates = [...p.hand];
    candidates.sort((a, b) => {
      const aOk = isOkeyTile(a, room.okeyDef!) ? 1 : 0;
      const bOk = isOkeyTile(b, room.okeyDef!) ? 1 : 0;
      if (aOk !== bOk) return aOk - bOk;
      const aIsl = isTilePlayableOnTable(a, room.tableMelds, room.okeyDef!) ? 1 : 0;
      const bIsl = isTilePlayableOnTable(b, room.tableMelds, room.okeyDef!) ? 1 : 0;
      if (aIsl !== bIsl) return aIsl - bIsl;
      return getTileFaceValue(a, room.okeyDef!) - getTileFaceValue(b, room.okeyDef!);
    });
    if (candidates.length > 0) {
      this.emitEvent(room, {
        type: 'info',
        seat,
        message: `${p.name} süresi doldu, otomatik taş atıldı.`,
      });
      this.discardTile(room, seat, candidates[0].id);
    }
  }

  public drawFromDeck(room: Room, seat: number): GameActionResult {
    if (room.phase !== 'playing') return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'draw') return { ok: false, error: 'Zaten taş çektiniz.' };
    if (room.drawPile.length === 0) {
      this.finishRound(room, null, false, false, true);
      return { ok: true };
    }

    const p = room.players[seat]!;
    const tile = room.drawPile.pop()!;
    p.hand.push(tile);
    room.turnPhase = 'play';
    room.tookDiscardTileId = null;
    room.tookDiscardFromSeat = null;
    room.turnSnapshot = null;
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return { ok: true };
  }

  public drawFromDiscard(room: Room, seat: number): GameActionResult {
    if (room.phase !== 'playing') return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'draw') return { ok: false, error: 'Zaten taş çektiniz.' };

    const leftSeat = (seat + 3) % 4;
    const leftPlayer = room.players[leftSeat];
    if (!leftPlayer || leftPlayer.discards.length === 0) {
      return { ok: false, error: 'Yandan alınabilecek taş yok.' };
    }

    const p = room.players[seat]!;
    if (p.openType !== 'none') {
      return { ok: false, error: 'Elini açmış oyuncular yandan taş alamaz; ortadan çekin.' };
    }

    this.captureSnapshotIfNeeded(room, seat);
    const tile = leftPlayer.discards.pop()!;
    p.hand.push(tile);
    room.turnPhase = 'play';
    room.tookDiscardTileId = tile.id;
    room.tookDiscardFromSeat = leftSeat;
    room.lastActivityAt = Date.now();
    this.emitEvent(room, {
      type: 'info',
      seat,
      message: `${p.name} yandan taş aldı (açmak zorunda).`,
    });
    this.emitState(room);
    return { ok: true };
  }

  public openHand(
    room: Room,
    seat: number,
    openType: 'normal' | 'pairs',
    groupIds: string[][]
  ): GameActionResult {
    if (room.phase !== 'playing' || !room.okeyDef) return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'play') return { ok: false, error: 'Önce taş çekmelisiniz.' };

    const p = room.players[seat]!;
    if (p.openType !== 'none') {
      return { ok: false, error: 'Elinizi zaten açtınız.' };
    }

    const handMap = new Map(p.hand.map((t) => [t.id, t]));
    const groups: Tile[][] = [];
    for (const ids of groupIds) {
      const tiles: Tile[] = [];
      for (const id of ids) {
        const t = handMap.get(id);
        if (!t) return { ok: false, error: 'Seçilen taş elinizde bulunamadı.' };
        tiles.push(t);
      }
      groups.push(tiles);
    }

    const req = getRequiredOpening(seat, room.settings, room.openedHistory);
    const res = validateOpening({
      openType,
      groups,
      handSizeBeforeOpen: p.hand.length,
      okeyDef: room.okeyDef,
      requiredPoints: req.requiredPoints,
      requiredPairs: req.requiredPairs,
      tookDiscardTileId: room.tookDiscardTileId,
      didIslemeThisTurn: room.didIslemeThisTurn,
      ownerSeat: seat,
      idGenerator: (i) => `m-${room.round}-${++room.meldCounter}-${i}`,
    });

    if (!res.valid) {
      return { ok: false, error: res.error || 'Geçersiz açılış.' };
    }

    this.captureSnapshotIfNeeded(room, seat);

    // If player took left discard, record pending penalty for the discarder (applied on discard)
    if (room.tookDiscardTileId && room.tookDiscardFromSeat !== null) {
      const takenTile = handMap.get(room.tookDiscardTileId);
      const val = takenTile ? Math.min(13, getTileFaceValue(takenTile, room.okeyDef)) : 0;
      if (val > 0 && !isOkeyTile(takenTile!, room.okeyDef)) {
        room.pendingLeftDiscardPenalty = {
          discarderSeat: room.tookDiscardFromSeat,
          tileValue: val,
          openType,
        };
      }
    }

    const usedIds = new Set(groupIds.flat());
    p.hand = p.hand.filter((t) => !usedIds.has(t.id));
    p.openType = openType;
    p.openedPoints = res.totalPoints;
    p.openedPairCount = res.pairCount;
    room.tableMelds.push(...res.melds);
    room.openedHistory.push({
      seat,
      openType,
      points: res.totalPoints,
      pairCount: res.pairCount,
    });
    // Left discard requirement fulfilled
    room.tookDiscardTileId = null;
    room.tookDiscardFromSeat = null;
    room.lastActivityAt = Date.now();

    const label = openType === 'pairs' ? `${res.pairCount} Çift` : `${res.totalPoints} Puan`;
    this.emitEvent(room, {
      type: 'open',
      seat,
      message: res.isElden
        ? `${p.name} ELDEN ${label} açtı!`
        : `${p.name} ${label} ile elini açtı!`,
    });

    // Check if all 4 players opened pairs -> void round!
    if (room.players.every((pl) => pl && pl.openType === 'pairs')) {
      this.finishRound(room, null, false, false, false);
      return { ok: true };
    }

    this.emitState(room);
    return { ok: true };
  }

  public addMeldAfterOpen(
    room: Room,
    seat: number,
    tileIds: string[],
    asPair = false
  ): GameActionResult {
    if (room.phase !== 'playing' || !room.okeyDef) return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'play') return { ok: false, error: 'Önce taş çekmelisiniz.' };

    const p = room.players[seat]!;
    if (p.openType === 'none') return { ok: false, error: 'Önce elinizi açmalısınız.' };
    if (asPair && p.openType !== 'pairs') return { ok: false, error: 'Normal açtıktan sonra çift eklenemez.' };
    if (!asPair && p.openType === 'pairs') return { ok: false, error: 'Çift açan oyuncu normal per açamaz (işleme yapabilir).' };

    const handMap = new Map(p.hand.map((t) => [t.id, t]));
    const tiles: Tile[] = [];
    for (const id of tileIds) {
      const t = handMap.get(id);
      if (!t) return { ok: false, error: 'Taş elinizde bulunamadı.' };
      tiles.push(t);
    }
    if (p.hand.length - tiles.length < 1) {
      return { ok: false, error: 'Elinizde yere atacağınız en az 1 taş kalmalıdır.' };
    }

    const res = asPair
      ? validatePair(tiles, room.okeyDef)
      : validateRunOrGroup(tiles, room.okeyDef);
    if (!res.valid) return { ok: false, error: res.error || 'Geçersiz per.' };

    this.captureSnapshotIfNeeded(room, seat);
    const usedIds = new Set(tileIds);
    p.hand = p.hand.filter((t) => !usedIds.has(t.id));
    room.tableMelds.push({
      id: `m-${room.round}-${++room.meldCounter}`,
      type: res.type,
      tiles: res.orderedTiles,
      assignments: res.assignments,
      points: res.points,
      ownerSeat: seat,
    });
    if (asPair) p.openedPairCount += 1;
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return { ok: true };
  }

  public islemeTile(room: Room, seat: number, meldId: string, tileId: string): GameActionResult {
    if (room.phase !== 'playing' || !room.okeyDef) return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'play') return { ok: false, error: 'Önce taş çekmelisiniz.' };

    const p = room.players[seat]!;
    if (p.openType === 'none') return { ok: false, error: 'İşleme yapmak için önce elinizi açmalısınız.' };

    const meldIdx = room.tableMelds.findIndex((m) => m.id === meldId);
    if (meldIdx === -1) return { ok: false, error: 'Per bulunamadı.' };

    const tile = p.hand.find((t) => t.id === tileId);
    if (!tile) return { ok: false, error: 'Taş elinizde bulunamadı.' };

    if (p.hand.length - 1 < 1) {
      return { ok: false, error: 'Bitmek için elinizde yere atacağınız 1 taş kalmalıdır.' };
    }

    const res = applyAddTileToMeld(room.tableMelds[meldIdx], tile, room.okeyDef);
    if (!res.valid || !res.updatedMeld) {
      return { ok: false, error: res.error || 'Bu taş bu pere işlenemez.' };
    }

    this.captureSnapshotIfNeeded(room, seat);
    p.hand = p.hand.filter((t) => t.id !== tileId);
    room.tableMelds[meldIdx] = res.updatedMeld;
    room.didIslemeThisTurn = true;
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return { ok: true };
  }

  public swapOkey(room: Room, seat: number, meldId: string, tileId: string): GameActionResult {
    if (room.phase !== 'playing' || !room.okeyDef) return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'play') return { ok: false, error: 'Önce taş çekmelisiniz.' };

    const p = room.players[seat]!;
    if (p.openType === 'none') return { ok: false, error: 'Masadan okey almak için önce elinizi açmalısınız.' };

    const meldIdx = room.tableMelds.findIndex((m) => m.id === meldId);
    if (meldIdx === -1) return { ok: false, error: 'Per bulunamadı.' };

    const tile = p.hand.find((t) => t.id === tileId);
    if (!tile) return { ok: false, error: 'Taş elinizde bulunamadı.' };

    const res = applySwapOkeyInMeld(room.tableMelds[meldIdx], tile, room.okeyDef);
    if (!res.valid || !res.updatedMeld || !res.okeyTile) {
      return { ok: false, error: res.error || 'Okey takası yapılamaz.' };
    }

    this.captureSnapshotIfNeeded(room, seat);
    p.hand = p.hand.filter((t) => t.id !== tileId);
    p.hand.push(res.okeyTile);
    room.tableMelds[meldIdx] = res.updatedMeld;
    room.didIslemeThisTurn = true;
    room.lastActivityAt = Date.now();
    this.emitEvent(room, {
      type: 'swap',
      seat,
      message: `${p.name} yerden OKEY aldı!`,
    });
    this.emitState(room);
    return { ok: true };
  }

  public undoTurn(room: Room, seat: number): GameActionResult {
    if (room.phase !== 'playing') return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    const snap = room.turnSnapshot;
    if (!snap) return { ok: false, error: 'Geri alınacak bir hamle yok.' };

    const p = room.players[seat]!;
    const hadTakenFromDiscard = snap.tookDiscardTileId === null && room.tookDiscardTileId !== null;
    const drewDiscardInSnap = snap.tookDiscardFromSeat !== null;

    p.hand = snap.hand.map((t) => ({ ...t }));
    room.tableMelds = cloneMelds(snap.tableMelds);
    for (let i = 0; i < 4; i++) {
      const pl = room.players[i];
      if (pl) pl.discards = snap.discardsBySeat[i].map((t) => ({ ...t }));
    }
    p.openType = snap.openType;
    p.openedPoints = snap.openedPoints;
    p.openedPairCount = snap.openedPairCount;
    room.didIslemeThisTurn = snap.didIslemeThisTurn;
    room.openedHistory = room.openedHistory.slice(0, snap.openedHistoryLen);
    room.pendingLeftDiscardPenalty = snap.openedWithLeftDiscardPendingPenalty;

    if (hadTakenFromDiscard || (room.tookDiscardTileId !== null && !drewDiscardInSnap)) {
      // Returned the left discard tile back to discard pile -> back to draw phase
      room.tookDiscardTileId = null;
      room.tookDiscardFromSeat = null;
      room.turnPhase = 'draw';
    } else {
      room.tookDiscardTileId = snap.tookDiscardTileId;
      room.tookDiscardFromSeat = snap.tookDiscardFromSeat;
    }

    room.turnSnapshot = null;
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return { ok: true };
  }

  public discardTile(room: Room, seat: number, tileId: string): GameActionResult {
    if (room.phase !== 'playing' || !room.okeyDef) return { ok: false, error: 'Oyun devam etmiyor.' };
    if (room.currentTurnSeat !== seat) return { ok: false, error: 'Sıra sizde değil.' };
    if (room.turnPhase !== 'play') return { ok: false, error: 'Önce taş çekmelisiniz.' };

    const p = room.players[seat]!;
    if (room.tookDiscardTileId && p.openType === 'none') {
      return {
        ok: false,
        error: 'Yandan taş aldınız! Önce elinizi açmalısınız ya da "Geri Al" ile taşı bırakmalısınız.',
      };
    }

    const tileIdx = p.hand.findIndex((t) => t.id === tileId);
    if (tileIdx === -1) return { ok: false, error: 'Taş elinizde bulunamadı.' };

    const [tile] = p.hand.splice(tileIdx, 1);
    p.discards.push(tile);

    // Apply any pending left-discard opening penalty to the discarder now that the turn is committed
    if (room.pendingLeftDiscardPenalty) {
      const pen = room.pendingLeftDiscardPenalty;
      const mult = pen.openType === 'pairs' ? 20 : 10;
      const amt = pen.tileValue * mult;
      this.addPenalty(
        room,
        pen.discarderSeat,
        amt,
        pen.openType === 'pairs' ? 'Çift açmaya taş attı' : 'El açmaya taş attı'
      );
      room.pendingLeftDiscardPenalty = null;
    }

    const isFinishing = p.hand.length === 0;
    const isOkey = isOkeyTile(tile, room.okeyDef);

    if (isFinishing) {
      const isElden = !p.openedInPreviousTurn && !room.didIslemeThisTurn && p.openType !== 'none';
      this.finishRound(room, seat, isOkey, isElden, false);
      return { ok: true };
    }

    // Check penalties for non-finishing discard
    if (isOkey) {
      this.addPenalty(room, seat, 101, 'Yere okey attı');
    } else if (room.settings.islekPenalty && isTilePlayableOnTable(tile, room.tableMelds, room.okeyDef)) {
      this.addPenalty(room, seat, 101, 'İşlek taş attı');
    }

    // Commit turn
    if (p.openType !== 'none') p.openedInPreviousTurn = true;
    room.turnSnapshot = null;
    room.tookDiscardTileId = null;
    room.tookDiscardFromSeat = null;
    room.didIslemeThisTurn = false;
    room.lastActivityAt = Date.now();

    // Advance to next player
    room.currentTurnSeat = (seat + 1) % 4;
    room.turnPhase = 'draw';

    if (room.drawPile.length === 0) {
      // Next player can only take left discard? Standard 101: if deck empty and nobody finished, round ends.
      // Check if left discard is usable? Simplify: end round on empty draw pile cleanly.
      this.finishRound(room, null, false, false, true);
      return { ok: true };
    }

    this.scheduleTurn(room);
    this.emitState(room);
    return { ok: true };
  }

  private finishRound(
    room: Room,
    winnerSeat: number | null,
    discardedOkey: boolean,
    winnerElden: boolean,
    deckEmpty: boolean
  ) {
    this.clearTimers(room);
    if (!room.okeyDef) return;

    const scoreOut = calculateRoundScores({
      winnerSeat,
      discardedOkey,
      winnerElden,
      deckEmpty,
      mode: room.settings.mode,
      okeyDef: room.okeyDef,
      players: room.players.map((p, idx) => ({
        seat: idx,
        openType: p!.openType,
        hand: p!.hand,
        instantPenalties: p!.instantPenalties,
      })),
    });

    const results = room.players.map((p, seat) => {
      const s = scoreOut.scores.find((x) => x.seat === seat)!;
      p!.totalScore += s.totalRoundScore;
      return {
        seat,
        playerName: p!.name,
        team: (seat % 2) as 0 | 1,
        openType: p!.openType,
        handTiles: p!.hand,
        handSum: s.handSum,
        handPenalty: s.handPenalty,
        instantPenalties: p!.instantPenalties,
        totalRoundScore: s.totalRoundScore,
        cumulativeScore: p!.totalScore,
        isWinner: seat === winnerSeat,
      };
    });

    let teamTotals: [number, number] | undefined;
    let teamRoundScores: [number, number] | undefined;
    if (room.settings.mode === 'pairs') {
      teamTotals = [
        results[0].cumulativeScore + results[2].cumulativeScore,
        results[1].cumulativeScore + results[3].cumulativeScore,
      ];
      teamRoundScores = [
        results[0].totalRoundScore + results[2].totalRoundScore,
        results[1].totalRoundScore + results[3].totalRoundScore,
      ];
    }

    const summary: RoundSummary = {
      round: room.round,
      winnerSeat,
      finishType: scoreOut.finishType,
      finishFlags: scoreOut.finishFlags,
      multiplier: scoreOut.multiplier,
      results,
      teamTotals,
      teamRoundScores,
      penalties: [...room.roundPenaltyLogs],
    };

    room.lastRoundSummary = summary;
    room.roundHistory.push(summary);

    const isGameOver =
      scoreOut.finishType !== 'four_pairs_void' && room.round >= room.settings.totalRounds;
    room.phase = isGameOver ? 'game_end' : 'round_end';

    if (scoreOut.finishType === 'four_pairs_void') {
      this.emitEvent(room, { type: 'finish', message: 'Herkes çift açtı! El iptal edildi, yeniden dağıtılacak.' });
      this.emitSystemChat(room, '🔄 Herkes çift açtığı için el geçersiz sayıldı.');
    } else if (winnerSeat !== null) {
      const w = room.players[winnerSeat]!;
      const tags: string[] = [];
      if (scoreOut.finishFlags.elden) tags.push('ELDEN');
      if (scoreOut.finishFlags.okey) tags.push('OKEYLE');
      if (scoreOut.finishFlags.cift) tags.push('ÇİFTLE');
      const suffix = tags.length > 0 ? ` (${tags.join(' + ')})` : '';
      this.emitEvent(room, {
        type: 'finish',
        seat: winnerSeat,
        message: `${w.name} eli bitirdi${suffix}!`,
      });
      this.emitSystemChat(room, `🏆 ${room.round}. eli ${w.name} bitirdi${suffix}!`);
    } else {
      this.emitEvent(room, { type: 'finish', message: 'Ortadaki taşlar bitti! El puanlandı.' });
      this.emitSystemChat(room, `🃏 Ortadaki taşlar bitti. ${room.round}. el sonuçlandı.`);
    }

    this.emitState(room);
  }
}
