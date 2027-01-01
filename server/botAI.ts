import {
  getRequiredOpening,
  getTileFaceValue,
  isOkeyTile,
  isTilePlayableOnTable,
} from '../shared/rules.js';
import { findBestNormalOpening, findPairs, getPlayableMeldsForTile } from '../shared/solver.js';
import type { GameController } from './gameController.js';
import type { Room } from './roomManager.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function scheduleBotTurn(room: Room, controller: GameController) {
  if (room.botTimerHandle) clearTimeout(room.botTimerHandle);
  room.botTimerHandle = setTimeout(() => {
    room.botTimerHandle = null;
    runBotTurn(room, controller).catch((err) => {
      console.error('Bot turn error:', err);
    });
  }, 650 + Math.floor(Math.random() * 450));
}

export async function runBotTurn(
  room: Room,
  controller: GameController,
  options?: { instant?: boolean }
) {
  const delay = (ms: number) => (options?.instant ? Promise.resolve() : sleep(ms));
  if (room.phase !== 'playing' || !room.okeyDef) return;
  const seat = room.currentTurnSeat;
  const bot = room.players[seat];
  if (!bot || !bot.isBot) return;

  const okeyDef = room.okeyDef;
  const req = getRequiredOpening(seat, room.settings, room.openedHistory);

  // 1. DRAW PHASE
  if (room.turnPhase === 'draw') {
    let drewFromDiscard = false;
    const leftSeat = (seat + 3) % 4;
    const leftDiscard = room.players[leftSeat]?.discards;
    const topLeft = leftDiscard && leftDiscard.length > 0 ? leftDiscard[leftDiscard.length - 1] : null;

    if (bot.openType === 'none' && topLeft) {
      const testHand = [...bot.hand, topLeft];
      const bestWithLeft = findBestNormalOpening(testHand, okeyDef, {
        requiredTileId: topLeft.id,
        maxSearchNodes: 700,
      });
      if (bestWithLeft.totalPoints >= req.requiredPoints) {
        const drawRes = controller.drawFromDiscard(room, seat);
        if (drawRes.ok) {
          drewFromDiscard = true;
          await delay(550);
          if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;
          const openRes = controller.openHand(
            room,
            seat,
            'normal',
            bestWithLeft.melds.map((m) => m.usedIds)
          );
          if (!openRes.ok) {
            controller.undoTurn(room, seat);
            drewFromDiscard = false;
          }
        }
      }
    }

    if (!drewFromDiscard) {
      controller.drawFromDeck(room, seat);
      if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;
    }
    await delay(600);
    if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;
  }

  // 2. OPEN HAND IF NOT YET OPENED
  if (bot.openType === 'none') {
    const bestNormal = findBestNormalOpening(bot.hand, okeyDef, { maxSearchNodes: 900 });
    const canNormalOpen = bestNormal.totalPoints >= req.requiredPoints;
    const pairs = findPairs(bot.hand, okeyDef, true);
    const canPairsOpen = pairs.length >= req.requiredPairs && bot.hand.length - pairs.length * 2 >= 1;

    if (canNormalOpen) {
      controller.openHand(
        room,
        seat,
        'normal',
        bestNormal.melds.map((m) => m.usedIds)
      );
      await delay(700);
      if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;
    } else if (canPairsOpen && pairs.length >= req.requiredPairs + 1) {
      controller.openHand(
        room,
        seat,
        'pairs',
        pairs.map((p) => p.usedIds)
      );
      await delay(700);
      if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;
    }
  }

  // 3. IF OPENED: Swap okeys, lay down additional melds, and işle tiles onto table
  if (bot.openType !== 'none') {
    // Try swapping okeys first
    let didAction = true;
    let safety = 0;
    while (didAction && safety++ < 15 && room.phase === 'playing' && room.currentTurnSeat === seat) {
      didAction = false;

      // Swap okey
      for (const tile of [...bot.hand]) {
        if (isOkeyTile(tile, okeyDef)) continue;
        const playable = getPlayableMeldsForTile(tile, room.tableMelds, okeyDef);
        if (playable.swapMeldIds.length > 0) {
          const res = controller.swapOkey(room, seat, playable.swapMeldIds[0], tile.id);
          if (res.ok) {
            didAction = true;
            await delay(500);
            break;
          }
        }
      }
      if (didAction) continue;

      // Add extra melds if normal-opened
      if (bot.openType === 'normal' && bot.hand.length >= 4) {
        const extra = findBestNormalOpening(bot.hand, okeyDef, { maxSearchNodes: 500 });
        if (extra.melds.length > 0) {
          for (const m of extra.melds) {
            if (bot.hand.length - m.usedIds.length >= 1) {
              const res = controller.addMeldAfterOpen(room, seat, m.usedIds, false);
              if (res.ok) {
                didAction = true;
                await delay(500);
                break;
              }
            }
          }
        }
      }
      if (didAction) continue;

      // Add extra pairs if pairs-opened
      if (bot.openType === 'pairs' && bot.hand.length >= 3) {
        const extraPairs = findPairs(bot.hand, okeyDef, true);
        if (extraPairs.length > 0 && bot.hand.length - 2 >= 1) {
          const res = controller.addMeldAfterOpen(room, seat, extraPairs[0].usedIds, true);
          if (res.ok) {
            didAction = true;
            await sleep(500);
            continue;
          }
        }
      }

      // İşleme tiles (avoid burning real okey unless finishing)
      for (const tile of [...bot.hand]) {
        if (bot.hand.length <= 1) break;
        if (isOkeyTile(tile, okeyDef) && bot.hand.length > 2) continue;
        const playable = getPlayableMeldsForTile(tile, room.tableMelds, okeyDef);
        if (playable.islemeMeldIds.length > 0) {
          const res = controller.islemeTile(room, seat, playable.islemeMeldIds[0], tile.id);
          if (res.ok) {
            didAction = true;
            await delay(450);
            break;
          }
        }
      }
    }
  }

  if (room.phase !== 'playing' || room.currentTurnSeat !== seat) return;

  // 4. DISCARD SAFEST DEADWOOD TILE
  const hand = [...bot.hand];
  if (hand.length === 0) return;

  // Build set of tiles currently in potential runs/groups/pairs to keep
  const keepIds = new Set<string>();
  if (bot.openType === 'none') {
    const potential = findBestNormalOpening(hand, okeyDef, { maxSearchNodes: 500 });
    for (const m of potential.melds) {
      for (const id of m.usedIds) keepIds.add(id);
    }
    const pairs = findPairs(hand, okeyDef, false);
    for (const p of pairs) {
      for (const id of p.usedIds) keepIds.add(id);
    }
  }

  hand.sort((a, b) => {
    // 1. Never discard real okey unless it's the only tile
    const aOk = isOkeyTile(a, okeyDef) ? 1 : 0;
    const bOk = isOkeyTile(b, okeyDef) ? 1 : 0;
    if (aOk !== bOk) return aOk - bOk;

    // 2. Avoid işlek tiles
    const aIsl = room.settings.islekPenalty && isTilePlayableOnTable(a, room.tableMelds, okeyDef) ? 1 : 0;
    const bIsl = room.settings.islekPenalty && isTilePlayableOnTable(b, room.tableMelds, okeyDef) ? 1 : 0;
    if (aIsl !== bIsl) return aIsl - bIsl;

    // 3. Prefer discarding tiles NOT in potential melds
    const aKeep = keepIds.has(a.id) ? 1 : 0;
    const bKeep = keepIds.has(b.id) ? 1 : 0;
    if (aKeep !== bKeep) return aKeep - bKeep;

    // 4. Discard highest value deadwood if opened (to reduce hand penalty), else lowest/isolated
    if (bot.openType !== 'none') {
      return getTileFaceValue(b, okeyDef) - getTileFaceValue(a, okeyDef);
    }
    return getTileFaceValue(a, okeyDef) - getTileFaceValue(b, okeyDef);
  });

  controller.discardTile(room, seat, hand[0].id);
}
