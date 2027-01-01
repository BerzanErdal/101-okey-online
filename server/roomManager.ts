import {
  ChatMessage,
  DEFAULT_ROOM_SETTINGS,
  Meld,
  OkeyDef,
  OpenType,
  PenaltyLog,
  RoomPhase,
  RoomSettings,
  RoundSummary,
  Tile,
  TurnPhase,
  VoicePeerState,
} from '../shared/types.js';

export const BOT_NAMES = ['Ahmet Bot', 'Elif Bot', 'Mert Bot', 'Zeynep Bot'];
export const AVATAR_COLORS = ['#ef4444', '#3b82f6', '#f59e0b', '#10b981'];

export interface PlayerSlot {
  seat: number;
  id: string;
  token: string;
  socketId: string | null;
  name: string;
  avatarColor: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  // Per-round state
  hand: Tile[];
  discards: Tile[];
  openType: OpenType;
  openedPoints: number;
  openedPairCount: number;
  openedInPreviousTurn: boolean;
  instantPenalties: number;
  // Cumulative state
  totalScore: number;
}

export interface TurnSnapshot {
  turnPhase: TurnPhase;
  hand: Tile[];
  tableMelds: Meld[];
  discardsBySeat: Tile[][];
  openType: OpenType;
  openedPoints: number;
  openedPairCount: number;
  didIslemeThisTurn: boolean;
  tookDiscardTileId: string | null;
  tookDiscardFromSeat: number | null;
  openedHistoryLen: number;
  openedWithLeftDiscardPendingPenalty: {
    discarderSeat: number;
    tileValue: number;
    openType: 'normal' | 'pairs';
  } | null;
}

export interface OpenedHistoryEntry {
  seat: number;
  openType: OpenType;
  points: number;
  pairCount: number;
}

export interface Room {
  code: string;
  createdAt: number;
  lastActivityAt: number;
  phase: RoomPhase;
  settings: RoomSettings;
  players: (PlayerSlot | null)[];
  // Round state
  round: number;
  dealerSeat: number;
  currentTurnSeat: number;
  turnPhase: TurnPhase;
  turnDeadline: number | null;
  turnTimerHandle: NodeJS.Timeout | null;
  botTimerHandle: NodeJS.Timeout | null;
  indicator: Tile | null;
  okeyDef: OkeyDef | null;
  drawPile: Tile[];
  tableMelds: Meld[];
  openedHistory: OpenedHistoryEntry[];
  tookDiscardTileId: string | null;
  tookDiscardFromSeat: number | null;
  didIslemeThisTurn: boolean;
  turnSnapshot: TurnSnapshot | null;
  // Pending penalty triggered by opening with left discard (applied on discard/commit so Undo reverts it cleanly!)
  pendingLeftDiscardPenalty: {
    discarderSeat: number;
    tileValue: number;
    openType: 'normal' | 'pairs';
  } | null;
  meldCounter: number;
  // Logs & history
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  penaltyLogs: PenaltyLog[];
  roundPenaltyLogs: PenaltyLog[];
  chatMessages: ChatMessage[];
  // Voice chat state
  voicePeers: Map<number, VoicePeerState>;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private socketToRoom = new Map<string, { code: string; seat: number }>();

  createRoom(hostName: string, playerToken: string, socketId: string, settings?: Partial<RoomSettings>): Room {
    let code = makeCode();
    while (this.rooms.has(code)) code = makeCode();

    const cleanName = (hostName || 'Oyuncu').trim().slice(0, 18) || 'Oyuncu';
    const host: PlayerSlot = {
      seat: 0,
      id: `p-${playerToken.slice(0, 12)}`,
      token: playerToken,
      socketId,
      name: cleanName,
      avatarColor: AVATAR_COLORS[0],
      isBot: false,
      isHost: true,
      connected: true,
      disconnectedAt: null,
      hand: [],
      discards: [],
      openType: 'none',
      openedPoints: 0,
      openedPairCount: 0,
      openedInPreviousTurn: false,
      instantPenalties: 0,
      totalScore: 0,
    };

    const room: Room = {
      code,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      phase: 'lobby',
      settings: { ...DEFAULT_ROOM_SETTINGS, ...(settings || {}) },
      players: [host, null, null, null],
      round: 0,
      dealerSeat: 2, // Round 1 increments to 3 so seat (3+1)%4 = 0 (Host) starts first
      currentTurnSeat: 0,
      turnPhase: 'draw',
      turnDeadline: null,
      turnTimerHandle: null,
      botTimerHandle: null,
      indicator: null,
      okeyDef: null,
      drawPile: [],
      tableMelds: [],
      openedHistory: [],
      tookDiscardTileId: null,
      tookDiscardFromSeat: null,
      didIslemeThisTurn: false,
      turnSnapshot: null,
      pendingLeftDiscardPenalty: null,
      meldCounter: 0,
      lastRoundSummary: null,
      roundHistory: [],
      penaltyLogs: [],
      roundPenaltyLogs: [],
      chatMessages: [],
      voicePeers: new Map(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, { code, seat: 0 });
    return room;
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  getBindingBySocket(socketId: string): { room: Room; seat: number; player: PlayerSlot } | null {
    const bind = this.socketToRoom.get(socketId);
    if (!bind) return null;
    const room = this.rooms.get(bind.code);
    if (!room) {
      this.socketToRoom.delete(socketId);
      return null;
    }
    const player = room.players[bind.seat];
    if (!player) return null;
    return { room, seat: bind.seat, player };
  }

  joinRoom(
    roomCode: string,
    name: string,
    playerToken: string,
    socketId: string
  ): { ok: true; room: Room; seat: number; reconnected: boolean } | { ok: false; error: string } {
    const room = this.getRoom(roomCode);
    if (!room) {
      return { ok: false, error: 'Oda bulunamadı. Oda kodunu kontrol edin.' };
    }
    room.lastActivityAt = Date.now();
    const cleanName = (name || 'Oyuncu').trim().slice(0, 18) || 'Oyuncu';

    // Check reconnect by playerToken
    const existingSeat = room.players.findIndex((p) => p && !p.isBot && p.token === playerToken);
    if (existingSeat !== -1) {
      const slot = room.players[existingSeat]!;
      if (slot.socketId && slot.socketId !== socketId) {
        this.socketToRoom.delete(slot.socketId);
      }
      slot.socketId = socketId;
      slot.connected = true;
      slot.disconnectedAt = null;
      if (cleanName) slot.name = cleanName;
      this.socketToRoom.set(socketId, { code: room.code, seat: existingSeat });
      return { ok: true, room, seat: existingSeat, reconnected: true };
    }

    if (room.phase !== 'lobby') {
      // Allow taking over a disconnected human or bot? For now reject if full/started
      return { ok: false, error: 'Bu oda zaten oyuna başlamış.' };
    }

    const emptySeat = room.players.findIndex((p) => p === null);
    if (emptySeat === -1) {
      return { ok: false, error: 'Oda dolu (4/4 oyuncu).' };
    }

    const slot: PlayerSlot = {
      seat: emptySeat,
      id: `p-${playerToken.slice(0, 12)}-${emptySeat}`,
      token: playerToken,
      socketId,
      name: cleanName,
      avatarColor: AVATAR_COLORS[emptySeat],
      isBot: false,
      isHost: false,
      connected: true,
      disconnectedAt: null,
      hand: [],
      discards: [],
      openType: 'none',
      openedPoints: 0,
      openedPairCount: 0,
      openedInPreviousTurn: false,
      instantPenalties: 0,
      totalScore: 0,
    };

    room.players[emptySeat] = slot;
    this.socketToRoom.set(socketId, { code: room.code, seat: emptySeat });
    return { ok: true, room, seat: emptySeat, reconnected: false };
  }

  addBot(room: Room, seat: number): { ok: true } | { ok: false; error: string } {
    if (room.phase !== 'lobby') return { ok: false, error: 'Oyun başladıktan sonra bot eklenemez.' };
    if (seat < 0 || seat > 3) return { ok: false, error: 'Geçersiz koltuk.' };
    if (room.players[seat] !== null) return { ok: false, error: 'Bu koltuk zaten dolu.' };

    room.players[seat] = {
      seat,
      id: `bot-${room.code}-${seat}`,
      token: `bot-${seat}`,
      socketId: null,
      name: BOT_NAMES[seat],
      avatarColor: AVATAR_COLORS[seat],
      isBot: true,
      isHost: false,
      connected: true,
      disconnectedAt: null,
      hand: [],
      discards: [],
      openType: 'none',
      openedPoints: 0,
      openedPairCount: 0,
      openedInPreviousTurn: false,
      instantPenalties: 0,
      totalScore: 0,
    };
    return { ok: true };
  }

  removeBot(room: Room, seat: number): { ok: true } | { ok: false; error: string } {
    if (room.phase !== 'lobby') return { ok: false, error: 'Oyun başladıktan sonra bot çıkarılamaz.' };
    const slot = room.players[seat];
    if (!slot || !slot.isBot) return { ok: false, error: 'Bu koltukta bot yok.' };
    room.players[seat] = null;
    return { ok: true };
  }

  swapSeat(room: Room, fromSeat: number, targetSeat: number): { ok: true } | { ok: false; error: string } {
    if (room.phase !== 'lobby') return { ok: false, error: 'Oyun başladıktan sonra yer değiştirilemez.' };
    if (targetSeat < 0 || targetSeat > 3 || fromSeat === targetSeat) return { ok: false, error: 'Geçersiz koltuk.' };
    const a = room.players[fromSeat];
    const b = room.players[targetSeat];
    if (!a) return { ok: false, error: 'Oyuncu bulunamadı.' };
    if (b && !b.isBot) return { ok: false, error: 'Dolu oyuncu koltuğuna geçilemez.' };

    // Swap positions
    room.players[targetSeat] = a;
    a.seat = targetSeat;
    a.avatarColor = AVATAR_COLORS[targetSeat];
    if (a.socketId) {
      this.socketToRoom.set(a.socketId, { code: room.code, seat: targetSeat });
    }

    if (b) {
      room.players[fromSeat] = b;
      b.seat = fromSeat;
      b.avatarColor = AVATAR_COLORS[fromSeat];
    } else {
      room.players[fromSeat] = null;
    }
    return { ok: true };
  }

  handleDisconnect(socketId: string): { room: Room; seat: number } | null {
    const bind = this.socketToRoom.get(socketId);
    if (!bind) return null;
    this.socketToRoom.delete(socketId);
    const room = this.rooms.get(bind.code);
    if (!room) return null;
    const player = room.players[bind.seat];
    if (!player) return null;

    if (player.socketId === socketId) {
      player.socketId = null;
      player.connected = false;
      player.disconnectedAt = Date.now();
    }
    room.voicePeers.delete(bind.seat);
    return { room, seat: bind.seat };
  }

  leaveRoomExplicitly(socketId: string): { room: Room; seat: number; deleted: boolean } | null {
    const bind = this.socketToRoom.get(socketId);
    if (!bind) return null;
    this.socketToRoom.delete(socketId);
    const room = this.rooms.get(bind.code);
    if (!room) return null;

    const slot = room.players[bind.seat];
    if (!slot) return null;

    room.voicePeers.delete(bind.seat);

    if (room.phase === 'lobby') {
      const wasHost = slot.isHost;
      room.players[bind.seat] = null;
      if (wasHost) {
        const nextHuman = room.players.find((p) => p && !p.isBot);
        if (nextHuman) {
          nextHuman.isHost = true;
        }
      }
      const anyHumanLeft = room.players.some((p) => p && !p.isBot);
      if (!anyHumanLeft) {
        this.destroyRoom(room.code);
        return { room, seat: bind.seat, deleted: true };
      }
      return { room, seat: bind.seat, deleted: false };
    } else {
      slot.socketId = null;
      slot.connected = false;
      slot.disconnectedAt = Date.now();
      return { room, seat: bind.seat, deleted: false };
    }
  }

  destroyRoom(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    if (room.turnTimerHandle) clearTimeout(room.turnTimerHandle);
    if (room.botTimerHandle) clearTimeout(room.botTimerHandle);
    this.rooms.delete(code);
  }

  cleanupStaleRooms() {
    const now = Date.now();
    const MAX_IDLE_MS = 2 * 60 * 60 * 1000; // 2 hours
    for (const [code, room] of this.rooms.entries()) {
      const anyConnectedHuman = room.players.some((p) => p && !p.isBot && p.connected);
      if (!anyConnectedHuman && now - room.lastActivityAt > 15 * 60 * 1000) {
        this.destroyRoom(code);
      } else if (now - room.lastActivityAt > MAX_IDLE_MS) {
        this.destroyRoom(code);
      }
    }
  }
}
