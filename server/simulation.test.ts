import { describe, it, expect } from 'vitest';
import { validateGroup, validatePair, validateRun } from '../shared/rules.js';
import { RoomSettings } from '../shared/types.js';
import { GameController, TypedIO } from './gameController.js';
import { RoomManager } from './roomManager.js';
import { runBotTurn } from './botAI.js';

/** Minimal fake Socket.IO server that records emitted messages without opening ports */
function createMockIO(): TypedIO {
  const emitter = {
    emit: () => true,
  };
  return {
    to: () => emitter,
    emit: () => true,
  } as unknown as TypedIO;
}

describe('40-Round Bot AI & Rules Invariant Stress Test', () => {
  const configs: { label: string; settings: Partial<RoomSettings>; rounds: number }[] = [
    { label: 'Single Katlamalı', settings: { mode: 'single', katlamali: true, totalRounds: 11, turnTimeSeconds: 0, islekPenalty: true }, rounds: 12 },
    { label: 'Single Normal', settings: { mode: 'single', katlamali: false, totalRounds: 11, turnTimeSeconds: 0, islekPenalty: true }, rounds: 10 },
    { label: 'Pairs Katlamalı', settings: { mode: 'pairs', katlamali: true, totalRounds: 11, turnTimeSeconds: 0, islekPenalty: true }, rounds: 12 },
    { label: 'Pairs Normal', settings: { mode: 'pairs', katlamali: false, totalRounds: 11, turnTimeSeconds: 0, islekPenalty: false }, rounds: 10 },
  ];

  for (const cfg of configs) {
    it(`completes ${cfg.rounds} full bot rounds cleanly (${cfg.label})`, async () => {
      const rm = new RoomManager();
      const io = createMockIO();
      const gc = new GameController(io, rm);
      const room = rm.createRoom('Bot0', 'tok-0', 'sock-0', cfg.settings);
      // Convert seat 0 to bot as well for autonomous 4-bot play
      room.players[0]!.isBot = true;
      room.players[0]!.socketId = null;
      rm.addBot(room, 1);
      rm.addBot(room, 2);
      rm.addBot(room, 3);

      let totalOpenings = 0;
      let totalFinishes = 0;
      let totalDeckEmpty = 0;

      for (let r = 0; r < cfg.rounds; r++) {
        if (r === 0) {
          const started = gc.startNewGame(room);
          expect(started.ok).toBe(true);
        } else {
          room.phase = 'round_end';
          const next = gc.startNextRound(room);
          expect(next.ok).toBe(true);
        }

        // Prevent scheduled timeouts from firing during synchronous simulation
        if (room.botTimerHandle) {
          clearTimeout(room.botTimerHandle);
          room.botTimerHandle = null;
        }

        let turns = 0;
        const maxTurns = 120;
        while (room.phase === 'playing' && turns < maxTurns) {
          turns++;
          await runBotTurn(room, gc, { instant: true });
          if (room.botTimerHandle) {
            clearTimeout(room.botTimerHandle);
            room.botTimerHandle = null;
          }

          // Conservation invariant: exactly 106 unique tiles exist at all times!
          const allIds: string[] = [];
          if (room.indicator) allIds.push(room.indicator.id);
          for (const t of room.drawPile) allIds.push(t.id);
          for (const m of room.tableMelds) {
            for (const t of m.tiles) allIds.push(t.id);
            // Every table meld must strictly satisfy 101 Okey rules
            const check =
              m.type === 'run'
                ? validateRun(m.tiles, room.okeyDef!)
                : m.type === 'group'
                  ? validateGroup(m.tiles, room.okeyDef!)
                  : validatePair(m.tiles, room.okeyDef!);
            expect(check.valid, `Invalid ${m.type} meld in ${cfg.label} round ${r + 1}: ${check.error}`).toBe(true);
          }
          for (const p of room.players) {
            for (const t of p!.hand) allIds.push(t.id);
            for (const t of p!.discards) allIds.push(t.id);
          }
          expect(allIds.length, `Tile count mismatch in ${cfg.label} round ${r + 1} turn ${turns}`).toBe(106);
          expect(new Set(allIds).size, `Duplicate tile detected in ${cfg.label} round ${r + 1} turn ${turns}`).toBe(106);
        }

        // Clear any leftover timer
        if (room.botTimerHandle) {
          clearTimeout(room.botTimerHandle);
          room.botTimerHandle = null;
        }

        expect(room.phase === 'round_end' || room.phase === 'game_end', `Deadlock in ${cfg.label} round ${r + 1}`).toBe(true);
        expect(room.lastRoundSummary).not.toBeNull();
        totalOpenings += room.openedHistory.length;
        if (room.lastRoundSummary!.winnerSeat !== null) totalFinishes++;
        else totalDeckEmpty++;
      }

      expect(totalOpenings).toBeGreaterThan(0);
      expect(totalFinishes + totalDeckEmpty).toBe(cfg.rounds);
      rm.destroyRoom(room.code);
    });
  }

  it('reverts turnPhase cleanly to draw when undoing after taking left discard AND opening', () => {
    const rm = new RoomManager();
    const io = createMockIO();
    const gc = new GameController(io, rm);
    const room = rm.createRoom('P0', 't0', 's0', { katlamali: false, turnTimeSeconds: 0 });
    rm.addBot(room, 1);
    rm.addBot(room, 2);
    rm.addBot(room, 3);
    gc.startNewGame(room);

    // Seat 0 discards a tile that seat 1 can use to open
    const okey = room.okeyDef!;
    const pick = (color: 'red' | 'black' | 'blue' | 'yellow', num: number, copy: 0 | 1 = 0) => ({
      id: `${color}-${num}-${copy}`,
      color,
      number: num,
      isFakeOkey: false,
      copyIndex: copy,
    });
    // Use fixed distinct non-okey colors (okey is yellow-2)
    const testColor = 'blue';
    room.indicator = { id: 'yellow-1-0', color: 'yellow', number: 1, isFakeOkey: false, copyIndex: 0 };
    room.okeyDef = { color: 'yellow', number: 2 };
    room.players[0]!.discards = [pick(testColor, 13)];
    room.currentTurnSeat = 1;
    room.turnPhase = 'draw';
    room.players[1]!.hand = [
      pick(testColor, 10), pick(testColor, 11), pick(testColor, 12), // +13 = 46
      pick('red', 10), pick('red', 11), pick('red', 12), pick('red', 13), // 46
      pick('black', 10), pick('black', 11), pick('black', 12), // 33 => total 125
      pick('red', 1),
    ];

    expect(gc.drawFromDiscard(room, 1).ok).toBe(true);
    expect(room.turnPhase).toBe('play');
    expect(room.tookDiscardTileId).toBe(`${testColor}-13-0`);

    const openRes = gc.openHand(room, 1, 'normal', [
      [`${testColor}-10-0`, `${testColor}-11-0`, `${testColor}-12-0`, `${testColor}-13-0`],
      ['red-10-0', 'red-11-0', 'red-12-0', 'red-13-0'],
      ['black-10-0', 'black-11-0', 'black-12-0'],
    ]);
    expect(openRes.ok).toBe(true);
    expect(room.players[1]!.openType).toBe('normal');

    // Now UNDO — must restore BOTH tableMelds/hand AND turnPhase === 'draw' AND return tile to seat 0 discard!
    const undoRes = gc.undoTurn(room, 1);
    expect(undoRes.ok).toBe(true);
    expect(room.turnPhase).toBe('draw');
    expect(room.players[1]!.openType).toBe('none');
    expect(room.tableMelds).toHaveLength(0);
    expect(room.players[0]!.discards).toHaveLength(1);
    expect(room.tookDiscardTileId).toBeNull();
    rm.destroyRoom(room.code);
  });
});
