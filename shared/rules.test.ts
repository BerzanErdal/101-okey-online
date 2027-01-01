import { describe, it, expect } from 'vitest';
import {
  applyAddTileToMeld,
  applySwapOkeyInMeld,
  calculateRoundScores,
  createDeck,
  dealRound,
  getEffectiveTile,
  getOkeyFromIndicator,
  getRequiredOpening,
  isOkeyTile,
  isTilePlayableOnTable,
  validateGroup,
  validateOpening,
  validatePair,
  validateRun,
} from './rules.js';
import { DEFAULT_ROOM_SETTINGS, Meld, OkeyDef, Tile, TileColor } from './types.js';
import { findBestNormalOpening, sortRackByRuns } from './solver.js';

const t = (color: TileColor, number: number, copyIndex: 0 | 1 = 0): Tile => ({
  id: `${color}-${number}-${copyIndex}`,
  color,
  number,
  isFakeOkey: false,
  copyIndex,
});

const fake = (copyIndex: 0 | 1 = 0): Tile => ({
  id: `fake-0-${copyIndex}`,
  color: 'red',
  number: 0,
  isFakeOkey: true,
  copyIndex,
});

const OKEY_RED_5: OkeyDef = { color: 'red', number: 5 };

describe('Deck & Deal', () => {
  it('creates 106 tiles (104 normal + 2 fake okeys)', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(106);
    expect(deck.filter((x) => x.isFakeOkey)).toHaveLength(2);
    expect(deck.filter((x) => !x.isFakeOkey)).toHaveLength(104);
  });

  it('wraps indicator 13 -> okey 1 of same color', () => {
    expect(getOkeyFromIndicator(t('blue', 13))).toEqual({ color: 'blue', number: 1 });
    expect(getOkeyFromIndicator(t('black', 4))).toEqual({ color: 'black', number: 5 });
  });

  it('deals 22 tiles to starter, 21 to others, leaves 20 in draw pile (1 indicator excluded)', () => {
    const dealt = dealRound(3);
    expect(dealt.startingSeat).toBe(0);
    expect(dealt.hands[0]).toHaveLength(22);
    expect(dealt.hands[1]).toHaveLength(21);
    expect(dealt.hands[2]).toHaveLength(21);
    expect(dealt.hands[3]).toHaveLength(21);
    expect(dealt.drawPile).toHaveLength(106 - 1 - 85);
    expect(dealt.indicator.isFakeOkey).toBe(false);
  });

  it('treats fake okey strictly as okey value (not wildcard)', () => {
    const f = fake(0);
    expect(isOkeyTile(f, OKEY_RED_5)).toBe(false);
    expect(getEffectiveTile(f, OKEY_RED_5)).toEqual({ color: 'red', number: 5, isWildcard: false });
    expect(isOkeyTile(t('red', 5), OKEY_RED_5)).toBe(true);
  });
});

describe('Meld Validation', () => {
  it('validates runs and rejects 12-13-1 wrap', () => {
    const okRun = validateRun([t('blue', 1), t('blue', 2), t('blue', 3)], OKEY_RED_5);
    expect(okRun.valid).toBe(true);
    expect(okRun.points).toBe(6);

    const wrapRun = validateRun([t('blue', 12), t('blue', 13), t('blue', 1)], OKEY_RED_5);
    expect(wrapRun.valid).toBe(false);
  });

  it('uses fake okey as its represented tile in a run and rejects it as wildcard', () => {
    const valid = validateRun([t('red', 4), fake(0), t('red', 6)], OKEY_RED_5);
    expect(valid.valid).toBe(true);
    expect(valid.points).toBe(15);

    const invalid = validateRun([t('blue', 7), fake(0), t('blue', 9)], OKEY_RED_5);
    expect(invalid.valid).toBe(false);
  });

  it('uses real okey as wildcard and places extra okey at high end for higher points', () => {
    const r = validateRun([t('blue', 10), t('blue', 11), t('red', 5)], OKEY_RED_5);
    expect(r.valid).toBe(true);
    expect(r.points).toBe(10 + 11 + 12);
    expect(r.assignments[2]).toMatchObject({ color: 'blue', number: 12, isOkeyWildcard: true });
  });

  it('validates 3- and 4-tile groups and rejects duplicate colors', () => {
    expect(validateGroup([t('red', 10), t('black', 10), t('blue', 10)], OKEY_RED_5).points).toBe(30);
    expect(validateGroup([t('red', 10), t('black', 10), t('blue', 10), t('yellow', 10)], OKEY_RED_5).points).toBe(40);
    expect(validateGroup([t('red', 10, 0), t('red', 10, 1), t('blue', 10)], OKEY_RED_5).valid).toBe(false);
    // Real okey completes group
    const gOk = validateGroup([t('black', 8), t('blue', 8), t('red', 5)], OKEY_RED_5);
    expect(gOk.valid).toBe(true);
    expect(gOk.points).toBe(24);
  });

  it('validates pairs', () => {
    expect(validatePair([t('blue', 7, 0), t('blue', 7, 1)], OKEY_RED_5).valid).toBe(true);
    expect(validatePair([t('blue', 7), t('red', 7)], OKEY_RED_5).valid).toBe(false);
    expect(validatePair([t('blue', 7), t('red', 5)], OKEY_RED_5).valid).toBe(true);
    expect(validatePair([t('red', 5, 0), fake(0)], OKEY_RED_5).valid).toBe(true);
  });
});

describe('Opening Validation & Katlamalı', () => {
  it('enforces katlamalı threshold in single vs pairs mode', () => {
    const singleSettings = { ...DEFAULT_ROOM_SETTINGS, mode: 'single' as const, katlamali: true };
    const reqSingle = getRequiredOpening(1, singleSettings, [{ seat: 0, openType: 'normal', points: 112, pairCount: 0 }]);
    expect(reqSingle.requiredPoints).toBe(113);

    const pairsSettings = { ...DEFAULT_ROOM_SETTINGS, mode: 'pairs' as const, katlamali: true };
    // Partner (seat 0) opened 120 -> seat 2 should still only need 101!
    const reqPartner = getRequiredOpening(2, pairsSettings, [{ seat: 0, openType: 'normal', points: 120, pairCount: 0 }]);
    expect(reqPartner.requiredPoints).toBe(101);
    // Opponent (seat 1) needs 121
    const reqOpp = getRequiredOpening(1, pairsSettings, [{ seat: 0, openType: 'normal', points: 120, pairCount: 0 }]);
    expect(reqOpp.requiredPoints).toBe(121);
  });

  it('enforces mandatory usage of left-discard tile when opening', () => {
    const g1 = [t('blue', 10), t('blue', 11), t('blue', 12), t('blue', 13)]; // 46
    const g2 = [t('black', 10), t('black', 11), t('black', 12), t('black', 13)]; // 46
    const g3 = [t('yellow', 5), t('yellow', 6), t('yellow', 7)]; // 18 => total 110

    const fail = validateOpening({
      openType: 'normal',
      groups: [g1, g2, g3],
      handSizeBeforeOpen: 22,
      okeyDef: OKEY_RED_5,
      requiredPoints: 101,
      requiredPairs: 5,
      tookDiscardTileId: 'yellow-9-0',
      didIslemeThisTurn: false,
      ownerSeat: 0,
    });
    expect(fail.valid).toBe(false);

    const ok = validateOpening({
      openType: 'normal',
      groups: [g1, g2, g3],
      handSizeBeforeOpen: 22,
      okeyDef: OKEY_RED_5,
      requiredPoints: 101,
      requiredPairs: 5,
      tookDiscardTileId: 'yellow-7-0',
      didIslemeThisTurn: false,
      ownerSeat: 0,
    });
    expect(ok.valid).toBe(true);
    expect(ok.totalPoints).toBe(110);
  });

  it('allows elden bitme even below katlamalı threshold', () => {
    const g1 = [t('blue', 1), t('blue', 2), t('blue', 3)]; // 6
    const ok = validateOpening({
      openType: 'normal',
      groups: [g1],
      handSizeBeforeOpen: 4, // leaves 1 discard tile
      okeyDef: OKEY_RED_5,
      requiredPoints: 130,
      requiredPairs: 5,
      tookDiscardTileId: null,
      didIslemeThisTurn: false,
      ownerSeat: 0,
    });
    expect(ok.valid).toBe(true);
    expect(ok.isElden).toBe(true);
  });
});

describe('İşleme, Okey Swap & İşlek Detection', () => {
  it('allows extending runs and detects işlek tiles', () => {
    const r = validateRun([t('black', 4), t('black', 5), t('black', 6)], OKEY_RED_5);
    const meld: Meld = { id: 'm1', type: 'run', tiles: r.orderedTiles, assignments: r.assignments, points: r.points, ownerSeat: 0 };

    expect(isTilePlayableOnTable(t('black', 7), [meld], OKEY_RED_5)).toBe(true);
    expect(isTilePlayableOnTable(t('black', 3), [meld], OKEY_RED_5)).toBe(true);
    expect(isTilePlayableOnTable(t('red', 7), [meld], OKEY_RED_5)).toBe(false);

    const added = applyAddTileToMeld(meld, t('black', 7), OKEY_RED_5);
    expect(added.valid).toBe(true);
    expect(added.updatedMeld?.tiles).toHaveLength(4);
  });

  it('swaps real tile for okey inside a run and group', () => {
    const r = validateRun([t('yellow', 7), t('red', 5), t('yellow', 9)], OKEY_RED_5);
    const runMeld: Meld = { id: 'm2', type: 'run', tiles: r.orderedTiles, assignments: r.assignments, points: r.points, ownerSeat: 1 };
    const swapRes = applySwapOkeyInMeld(runMeld, t('yellow', 8), OKEY_RED_5);
    expect(swapRes.valid).toBe(true);
    expect(isOkeyTile(swapRes.okeyTile!, OKEY_RED_5)).toBe(true);
    expect(swapRes.updatedMeld?.assignments.every((a) => !a.isOkeyWildcard)).toBe(true);

    const g = validateGroup([t('black', 10), t('blue', 10), t('red', 5)], OKEY_RED_5);
    const group3: Meld = { id: 'm3', type: 'group', tiles: g.orderedTiles, assignments: g.assignments, points: g.points, ownerSeat: 1 };
    // Official 101 rule: 3-tile group swap is rejected (ambiguous missing color)
    expect(applySwapOkeyInMeld(group3, t('yellow', 10), OKEY_RED_5).valid).toBe(false);

    // Extend to 4 tiles first via işleme, THEN swap the 4th color for the Okey
    const extended = applyAddTileToMeld(group3, t('red', 10), OKEY_RED_5);
    expect(extended.valid).toBe(true);
    expect(extended.updatedMeld?.tiles).toHaveLength(4);
    const gSwap = applySwapOkeyInMeld(extended.updatedMeld!, t('yellow', 10), OKEY_RED_5);
    expect(gSwap.valid).toBe(true);
    expect(isOkeyTile(gSwap.okeyTile!, OKEY_RED_5)).toBe(true);
  });
});

describe('Round Scoring', () => {
  it('scores normal finish correctly (winner -101, unopened 202, opened sum, okey in hand = 101)', () => {
    const out = calculateRoundScores({
      winnerSeat: 0,
      discardedOkey: false,
      winnerElden: false,
      deckEmpty: false,
      mode: 'single',
      okeyDef: OKEY_RED_5,
      players: [
        { seat: 0, openType: 'normal', hand: [], instantPenalties: 0 },
        { seat: 1, openType: 'none', hand: [t('blue', 10)], instantPenalties: 0 },
        { seat: 2, openType: 'normal', hand: [t('blue', 10), t('red', 5)], instantPenalties: 0 }, // 10 + 101 = 111
        { seat: 3, openType: 'pairs', hand: [t('blue', 7)], instantPenalties: 101 }, // 7*2 + 101 = 115
      ],
    });
    expect(out.multiplier).toBe(1);
    expect(out.scores[0].totalRoundScore).toBe(-101);
    expect(out.scores[1].totalRoundScore).toBe(202);
    expect(out.scores[2].totalRoundScore).toBe(111);
    expect(out.scores[3].totalRoundScore).toBe(115);
  });

  it('multiplies properly for elden + okeyle + pairs partner immunity', () => {
    const out = calculateRoundScores({
      winnerSeat: 0,
      discardedOkey: true,
      winnerElden: true,
      deckEmpty: false,
      mode: 'pairs',
      okeyDef: OKEY_RED_5,
      players: [
        { seat: 0, openType: 'normal', hand: [], instantPenalties: 0 },
        { seat: 1, openType: 'none', hand: [], instantPenalties: 0 },
        { seat: 2, openType: 'none', hand: [], instantPenalties: 0 }, // Partner -> 0 penalty!
        { seat: 3, openType: 'normal', hand: [t('black', 10)], instantPenalties: 0 },
      ],
    });
    expect(out.multiplier).toBe(4);
    expect(out.scores[0].totalRoundScore).toBe(-404);
    expect(out.scores[1].totalRoundScore).toBe(808);
    expect(out.scores[2].totalRoundScore).toBe(0);
    expect(out.scores[3].totalRoundScore).toBe(40);
  });

  it('voids round when all 4 players open pairs', () => {
    const out = calculateRoundScores({
      winnerSeat: null,
      discardedOkey: false,
      winnerElden: false,
      deckEmpty: false,
      mode: 'single',
      okeyDef: OKEY_RED_5,
      players: [0, 1, 2, 3].map((seat) => ({
        seat,
        openType: 'pairs' as const,
        hand: [t('blue', 10)],
        instantPenalties: 0,
      })),
    });
    expect(out.finishType).toBe('four_pairs_void');
    expect(out.scores.every((s) => s.totalRoundScore === 0)).toBe(true);
  });
});

describe('Seri Diz Solver Regression Tests', () => {
  it('uses duplicate tile copies in separate melds (yellow 11-12-13 + 13-13-13 = 132p)', () => {
    const okeyY3: OkeyDef = { color: 'yellow', number: 3 };
    const hand: Tile[] = [
      t('blue', 9), t('blue', 10), t('yellow', 3), t('blue', 12), // 42
      t('red', 13), t('black', 13), t('yellow', 13, 0), // 39
      t('black', 5), t('blue', 5), t('yellow', 5), // 15
      t('yellow', 11), t('yellow', 12, 0), t('yellow', 12, 1), t('yellow', 13, 1), // 11-12-13 = 36
      t('red', 4), t('red', 9, 0), t('red', 9, 1),
      t('black', 7), t('black', 8, 0), t('black', 8, 1),
      fake(0), t('yellow', 7),
    ];

    const best = findBestNormalOpening(hand, okeyY3);
    expect(best.totalPoints).toBe(132);

    const slots = sortRackByRuns(hand, okeyY3);
    const placedIds = slots.filter(Boolean).map((x) => x!.id);
    expect(placedIds).toHaveLength(hand.length);
    expect(new Set(placedIds).size).toBe(hand.length);
  });

  it('never overwrites slot 14 or drops a leftover into a Row 0 meld separator gap', () => {
    const okeyB8: OkeyDef = { color: 'blue', number: 8 };
    const hand: Tile[] = [
      // Row 0 fills EXACTLY 14 columns: 5 + gap(1) + 3 + gap(1) + 4 = 14!
      t('blue', 5), t('blue', 6), t('blue', 8), fake(0), t('blue', 9), // 5 tiles
      t('red', 6), t('red', 7), t('red', 8), // 3 tiles
      t('red', 1), t('black', 1), t('blue', 1), t('yellow', 1), // 4 tiles
      // Leftovers (10 tiles, starting with red-10!)
      t('red', 10), t('red', 13), t('black', 4), t('black', 6),
      t('blue', 2), t('blue', 6, 1), t('yellow', 3), t('yellow', 5),
      t('yellow', 11), t('yellow', 9),
    ];

    const slots = sortRackByRuns(hand, okeyB8);
    // All 22 unique tiles preserved
    const placed = slots.filter(Boolean) as Tile[];
    expect(placed).toHaveLength(22);
    expect(new Set(placed.map((x) => x.id)).size).toBe(22);

    // Every contiguous segment in Row 0 must be either a valid meld (length >= 3) or separated by null gaps,
    // and specifically red-10 (which is NOT part of any valid meld on Row 0) must sit cleanly on Row 1.
    const row0 = slots.slice(0, 14);
    let seg: Tile[] = [];
    for (let i = 0; i <= 14; i++) {
      const tile = i < 14 ? row0[i] : null;
      if (tile) seg.push(tile);
      else if (seg.length > 0) {
        expect(seg.length).toBeGreaterThanOrEqual(3);
        seg = [];
      }
    }
    const red10Idx = slots.findIndex((s) => s?.id === 'red-10-0');
    expect(red10Idx).toBeGreaterThanOrEqual(14);
  });
});
