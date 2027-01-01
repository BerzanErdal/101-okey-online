export type TileColor = 'red' | 'black' | 'blue' | 'yellow';

export const TILE_COLORS: TileColor[] = ['red', 'black', 'blue', 'yellow'];

export interface Tile {
  id: string;
  color: TileColor;
  /** 1..13 for normal tiles, 0 for fake okey */
  number: number;
  isFakeOkey: boolean;
  copyIndex: 0 | 1;
}

export interface OkeyDef {
  color: TileColor;
  number: number; // 1..13
}

export interface AssignedSlot {
  tileId: string;
  color: TileColor;
  number: number;
  isOkeyWildcard: boolean;
}

export type MeldType = 'run' | 'group' | 'pair';

export interface Meld {
  id: string;
  type: MeldType;
  tiles: Tile[];
  /** Ordered effective values matching tiles[] after validation */
  assignments: AssignedSlot[];
  points: number;
  ownerSeat: number;
}

export interface RoomSettings {
  mode: 'single' | 'pairs';
  katlamali: boolean;
  totalRounds: 1 | 3 | 5 | 7 | 11;
  turnTimeSeconds: 0 | 45 | 60 | 90;
  islekPenalty: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  mode: 'single',
  katlamali: true,
  totalRounds: 5,
  turnTimeSeconds: 60,
  islekPenalty: true,
};

export type RoomPhase = 'lobby' | 'playing' | 'round_end' | 'game_end';
export type TurnPhase = 'draw' | 'play';
export type OpenType = 'none' | 'normal' | 'pairs';

export interface PlayerPublicInfo {
  seat: number;
  id: string;
  name: string;
  avatarColor: string;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  tileCount: number;
  openType: OpenType;
  openedPoints: number;
  openedPairCount: number;
  totalScore: number;
  roundPenalty: number;
  lastDiscard: Tile | null;
  discardCount: number;
  discards: Tile[];
}

export interface PenaltyLog {
  id: string;
  round: number;
  seat: number;
  playerName: string;
  amount: number;
  reason: string;
  timestamp: number;
}

export type FinishType = 'normal' | 'elden' | 'okey' | 'cift' | 'deck_empty' | 'four_pairs_void';

export interface RoundPlayerResult {
  seat: number;
  playerName: string;
  team: 0 | 1;
  openType: OpenType;
  handTiles: Tile[];
  handSum: number;
  handPenalty: number;
  instantPenalties: number;
  totalRoundScore: number;
  cumulativeScore: number;
  isWinner: boolean;
}

export interface RoundSummary {
  round: number;
  winnerSeat: number | null;
  finishType: FinishType;
  finishFlags: {
    elden: boolean;
    okey: boolean;
    cift: boolean;
  };
  multiplier: number;
  results: RoundPlayerResult[];
  teamTotals?: [number, number];
  teamRoundScores?: [number, number];
  penalties: PenaltyLog[];
}

export interface ChatMessage {
  id: string;
  seat: number;
  senderName: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface GameEvent {
  id: string;
  type: 'info' | 'open' | 'penalty' | 'swap' | 'finish' | 'turn';
  message: string;
  seat?: number;
  amount?: number;
  timestamp: number;
}

export interface ClientGameState {
  roomCode: string;
  phase: RoomPhase;
  settings: RoomSettings;
  mySeat: number;
  isHost: boolean;
  players: PlayerPublicInfo[];
  // Game state (when phase !== 'lobby')
  round: number;
  dealerSeat: number;
  currentTurnSeat: number;
  turnPhase: TurnPhase;
  turnDeadline: number | null;
  indicator: Tile | null;
  okeyDef: OkeyDef | null;
  drawPileCount: number;
  tableMelds: Meld[];
  myHand: Tile[];
  /** Non-null if current player drew from left discard this turn and has not yet committed opening */
  tookDiscardTileId: string | null;
  tookDiscardFromSeat: number | null;
  /** True if player made reversible actions this turn (opening/işleme/swap) and can undo before discarding */
  canUndo: boolean;
  requiredNormalPoints: number;
  requiredPairCount: number;
  highestOpenPoints: number;
  highestOpenPairs: number;
  /** Only populated in round_end / game_end */
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  penaltyLogs: PenaltyLog[];
  chatMessages: ChatMessage[];
  /** Whether current player already played onto an existing table meld this turn (disables elden) */
  didIslemeThisTurn: boolean;
  /** Whether player opened in an earlier turn */
  openedInPreviousTurn: boolean;
}

export interface VoicePeerState {
  seat: number;
  muted: boolean;
  deafened: boolean;
  joined: boolean;
}

export interface GameActionResult {
  ok: boolean;
  error?: string;
}

export interface ClientToServerEvents {
  'room:create': (payload: { name: string; playerToken: string; settings?: Partial<RoomSettings> }, cb: (res: { ok: boolean; roomCode?: string; error?: string }) => void) => void;
  'room:join': (payload: { roomCode: string; name: string; playerToken: string }, cb: (res: { ok: boolean; roomCode?: string; error?: string }) => void) => void;
  'room:leave': () => void;
  'room:updateSettings': (settings: Partial<RoomSettings>, cb?: (res: GameActionResult) => void) => void;
  'room:addBot': (payload: { seat: number }, cb?: (res: GameActionResult) => void) => void;
  'room:removeBot': (payload: { seat: number }, cb?: (res: GameActionResult) => void) => void;
  'room:swapSeat': (payload: { targetSeat: number }, cb?: (res: GameActionResult) => void) => void;
  'room:startGame': (cb?: (res: GameActionResult) => void) => void;
  'room:nextRound': (cb?: (res: GameActionResult) => void) => void;
  'room:restartGame': (cb?: (res: GameActionResult) => void) => void;
  'game:drawDeck': (cb?: (res: GameActionResult) => void) => void;
  'game:drawDiscard': (cb?: (res: GameActionResult) => void) => void;
  'game:openNormal': (payload: { groups: string[][] }, cb?: (res: GameActionResult) => void) => void;
  'game:openPairs': (payload: { groups: string[][] }, cb?: (res: GameActionResult) => void) => void;
  'game:addMeld': (payload: { tileIds: string[] }, cb?: (res: GameActionResult) => void) => void;
  'game:addPair': (payload: { tileIds: string[] }, cb?: (res: GameActionResult) => void) => void;
  'game:isleme': (payload: { meldId: string; tileId: string }, cb?: (res: GameActionResult) => void) => void;
  'game:swapOkey': (payload: { meldId: string; tileId: string }, cb?: (res: GameActionResult) => void) => void;
  'game:undo': (cb?: (res: GameActionResult) => void) => void;
  'game:discard': (payload: { tileId: string }, cb?: (res: GameActionResult) => void) => void;
  'chat:send': (payload: { text: string }) => void;
  'voice:join': () => void;
  'voice:leave': () => void;
  'voice:offer': (payload: { targetSeat: number; sdp: unknown }) => void;
  'voice:answer': (payload: { targetSeat: number; sdp: unknown }) => void;
  'voice:ice': (payload: { targetSeat: number; candidate: unknown }) => void;
  'voice:state': (payload: { muted: boolean; deafened: boolean }) => void;
}

export interface ServerToClientEvents {
  'game:state': (state: ClientGameState) => void;
  'game:event': (event: GameEvent) => void;
  'chat:message': (msg: ChatMessage) => void;
  'voice:peers': (peers: VoicePeerState[]) => void;
  'voice:offer': (payload: { fromSeat: number; sdp: unknown }) => void;
  'voice:answer': (payload: { fromSeat: number; sdp: unknown }) => void;
  'voice:ice': (payload: { fromSeat: number; candidate: unknown }) => void;
  'voice:peerLeft': (payload: { seat: number }) => void;
}
