import {
  AssignedSlot,
  FinishType,
  Meld,
  OkeyDef,
  OpenType,
  RoomSettings,
  TILE_COLORS,
  Tile,
  TileColor,
} from './types.js';

export function createDeck(): Tile[] {
  const deck: Tile[] = [];
  for (const color of TILE_COLORS) {
    for (let num = 1; num <= 13; num++) {
      for (const copyIndex of [0, 1] as const) {
        deck.push({
          id: `${color}-${num}-${copyIndex}`,
          color,
          number: num,
          isFakeOkey: false,
          copyIndex,
        });
      }
    }
  }
  // 2 fake okeys (sahte okey)
  for (const copyIndex of [0, 1] as const) {
    deck.push({
      id: `fake-0-${copyIndex}`,
      color: 'red',
      number: 0,
      isFakeOkey: true,
      copyIndex,
    });
  }
  return deck;
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function getOkeyFromIndicator(indicator: Tile): OkeyDef {
  if (indicator.isFakeOkey) {
    throw new Error('Indicator (gösterge) cannot be a fake okey');
  }
  return {
    color: indicator.color,
    number: indicator.number === 13 ? 1 : indicator.number + 1,
  };
}

export function isOkeyTile(tile: Tile, okeyDef: OkeyDef): boolean {
  return !tile.isFakeOkey && tile.color === okeyDef.color && tile.number === okeyDef.number;
}

export function getEffectiveTile(tile: Tile, okeyDef: OkeyDef): { color: TileColor; number: number; isWildcard: boolean } {
  if (isOkeyTile(tile, okeyDef)) {
    return { color: tile.color, number: tile.number, isWildcard: true };
  }
  if (tile.isFakeOkey) {
    // Fake okey strictly represents the okey tile itself (NOT a wildcard)
    return { color: okeyDef.color, number: okeyDef.number, isWildcard: false };
  }
  return { color: tile.color, number: tile.number, isWildcard: false };
}

export function getTileFaceValue(tile: Tile, okeyDef: OkeyDef): number {
  if (isOkeyTile(tile, okeyDef)) return 101;
  if (tile.isFakeOkey) return okeyDef.number;
  return tile.number;
}

export function dealRound(dealerSeat: number, rng: () => number = Math.random): {
  indicator: Tile;
  okeyDef: OkeyDef;
  hands: [Tile[], Tile[], Tile[], Tile[]];
  drawPile: Tile[];
  startingSeat: number;
} {
  const deck = shuffle(createDeck(), rng);
  // Pick first non-fake-okey tile as indicator (gösterge)
  const indIdx = deck.findIndex((t) => !t.isFakeOkey);
  const [indicator] = deck.splice(indIdx, 1);
  const okeyDef = getOkeyFromIndicator(indicator);

  const startingSeat = (dealerSeat + 1) % 4;
  const hands: [Tile[], Tile[], Tile[], Tile[]] = [[], [], [], []];

  for (let i = 0; i < 4; i++) {
    const seat = (startingSeat + i) % 4;
    const count = i === 0 ? 22 : 21;
    hands[seat] = deck.splice(0, count);
  }

  return {
    indicator,
    okeyDef,
    hands,
    drawPile: deck,
    startingSeat,
  };
}

export interface MeldValidationResult {
  valid: boolean;
  type: 'run' | 'group' | 'pair';
  orderedTiles: Tile[];
  assignments: AssignedSlot[];
  points: number;
  error?: string;
}

/**
 * Validates a run (seri per):
 * - At least 3 tiles (max 13)
 * - Same effective color
 * - Strictly consecutive numbers within 1..13 (12-13-1 is STRICTLY INVALID!)
 * - Real Okeys act as wildcards and take the value of the slot they fill
 */
export function validateRun(tiles: Tile[], okeyDef: OkeyDef): MeldValidationResult {
  const fail = (error: string): MeldValidationResult => ({
    valid: false,
    type: 'run',
    orderedTiles: [],
    assignments: [],
    points: 0,
    error,
  });

  if (tiles.length < 3) return fail('Seri per en az 3 taş olmalıdır.');
  if (tiles.length > 13) return fail('Seri per en fazla 13 taş olabilir.');

  const okeys: Tile[] = [];
  const fixed: { tile: Tile; color: TileColor; number: number }[] = [];

  for (const t of tiles) {
    const eff = getEffectiveTile(t, okeyDef);
    if (eff.isWildcard) {
      okeys.push(t);
    } else {
      fixed.push({ tile: t, color: eff.color, number: eff.number });
    }
  }

  if (fixed.length === 0) {
    // Only okeys (impossible in standard 2-okey deck since min length is 3)
    return fail('Geçersiz seri.');
  }

  const color = fixed[0].color;
  if (fixed.some((f) => f.color !== color)) {
    return fail('Seri perde tüm taşlar aynı renkte olmalıdır.');
  }

  // Sort fixed tiles by number and reject duplicates
  fixed.sort((a, b) => a.number - b.number);
  for (let i = 1; i < fixed.length; i++) {
    if (fixed[i].number === fixed[i - 1].number) {
      return fail('Seri perde aynı sayıdan iki taş olamaz.');
    }
  }

  const minNum = fixed[0].number;
  const maxNum = fixed[fixed.length - 1].number;

  // Number of okeys required strictly between fixed tiles
  let gapsNeeded = 0;
  for (let i = 1; i < fixed.length; i++) {
    gapsNeeded += fixed[i].number - fixed[i - 1].number - 1;
  }

  if (gapsNeeded > okeys.length) {
    return fail('Taşlar ardışık değil (12-13-1 geçersizdir).');
  }

  const extraOkeys = okeys.length - gapsNeeded;
  // Choose start number so the run stays within 1..13.
  // Prefer placing extra okeys at the HIGH end (higher points) when valid!
  const maxExtendHigh = 13 - maxNum;
  const extendHigh = Math.min(extraOkeys, maxExtendHigh);
  const extendLow = extraOkeys - extendHigh;
  const startNum = minNum - extendLow;
  const endNum = maxNum + extendHigh;

  if (startNum < 1 || endNum > 13 || endNum - startNum + 1 !== tiles.length) {
    return fail('Seri 1 ile 13 arasında olmalıdır (12-13-1 geçersizdir).');
  }

  // Build ordered tiles and assignments
  const fixedByNum = new Map<number, Tile>();
  for (const f of fixed) fixedByNum.set(f.number, f.tile);

  const orderedTiles: Tile[] = [];
  const assignments: AssignedSlot[] = [];
  let okeyIdx = 0;
  let points = 0;

  for (let n = startNum; n <= endNum; n++) {
    const fixedTile = fixedByNum.get(n);
    if (fixedTile) {
      orderedTiles.push(fixedTile);
      assignments.push({ tileId: fixedTile.id, color, number: n, isOkeyWildcard: false });
    } else {
      const okTile = okeys[okeyIdx++];
      orderedTiles.push(okTile);
      assignments.push({ tileId: okTile.id, color, number: n, isOkeyWildcard: true });
    }
    points += n;
  }

  return { valid: true, type: 'run', orderedTiles, assignments, points };
}

/**
 * Validates a group (grup / renkli per):
 * - 3 or 4 tiles
 * - Same effective number
 * - Distinct effective colors for all non-okey tiles
 */
export function validateGroup(tiles: Tile[], okeyDef: OkeyDef): MeldValidationResult {
  const fail = (error: string): MeldValidationResult => ({
    valid: false,
    type: 'group',
    orderedTiles: [],
    assignments: [],
    points: 0,
    error,
  });

  if (tiles.length < 3 || tiles.length > 4) {
    return fail('Grup per 3 veya 4 taş olmalıdır.');
  }

  const okeys: Tile[] = [];
  const fixed: { tile: Tile; color: TileColor; number: number }[] = [];

  for (const t of tiles) {
    const eff = getEffectiveTile(t, okeyDef);
    if (eff.isWildcard) okeys.push(t);
    else fixed.push({ tile: t, color: eff.color, number: eff.number });
  }

  if (fixed.length === 0) return fail('Geçersiz grup.');

  const num = fixed[0].number;
  if (fixed.some((f) => f.number !== num)) {
    return fail('Grup perde tüm taşların sayısı aynı olmalıdır.');
  }

  const seenColors = new Set<TileColor>();
  for (const f of fixed) {
    if (seenColors.has(f.color)) {
      return fail('Grup perde aynı renkten iki taş olamaz.');
    }
    seenColors.add(f.color);
  }

  const missingColors = TILE_COLORS.filter((c) => !seenColors.has(c));
  if (okeys.length > missingColors.length) {
    return fail('Grup perde fazla taş var.');
  }

  const colorOrder: Record<TileColor, number> = { red: 0, black: 1, blue: 2, yellow: 3 };
  const combined: { tile: Tile; color: TileColor; number: number; isOkeyWildcard: boolean }[] = [
    ...fixed.map((f) => ({ tile: f.tile, color: f.color, number: num, isOkeyWildcard: false })),
    ...okeys.map((t, i) => ({ tile: t, color: missingColors[i], number: num, isOkeyWildcard: true })),
  ];
  combined.sort((a, b) => colorOrder[a.color] - colorOrder[b.color]);

  return {
    valid: true,
    type: 'group',
    orderedTiles: combined.map((c) => c.tile),
    assignments: combined.map((c) => ({
      tileId: c.tile.id,
      color: c.color,
      number: c.number,
      isOkeyWildcard: c.isOkeyWildcard,
    })),
    points: num * tiles.length,
  };
}

/**
 * Validates a pair (çift):
 * - Exactly 2 tiles
 * - Same effective color and number (or 1+ real okey)
 */
export function validatePair(tiles: Tile[], okeyDef: OkeyDef): MeldValidationResult {
  const fail = (error: string): MeldValidationResult => ({
    valid: false,
    type: 'pair',
    orderedTiles: [],
    assignments: [],
    points: 0,
    error,
  });

  if (tiles.length !== 2) return fail('Çift tam olarak 2 taş olmalıdır.');

  const e0 = getEffectiveTile(tiles[0], okeyDef);
  const e1 = getEffectiveTile(tiles[1], okeyDef);

  if (e0.isWildcard && e1.isWildcard) {
    return {
      valid: true,
      type: 'pair',
      orderedTiles: [...tiles],
      assignments: tiles.map((t) => ({ tileId: t.id, color: okeyDef.color, number: okeyDef.number, isOkeyWildcard: true })),
      points: okeyDef.number * 2,
    };
  }
  if (e0.isWildcard && !e1.isWildcard) {
    return {
      valid: true,
      type: 'pair',
      orderedTiles: [tiles[1], tiles[0]],
      assignments: [
        { tileId: tiles[1].id, color: e1.color, number: e1.number, isOkeyWildcard: false },
        { tileId: tiles[0].id, color: e1.color, number: e1.number, isOkeyWildcard: true },
      ],
      points: e1.number * 2,
    };
  }
  if (!e0.isWildcard && e1.isWildcard) {
    return {
      valid: true,
      type: 'pair',
      orderedTiles: [tiles[0], tiles[1]],
      assignments: [
        { tileId: tiles[0].id, color: e0.color, number: e0.number, isOkeyWildcard: false },
        { tileId: tiles[1].id, color: e0.color, number: e0.number, isOkeyWildcard: true },
      ],
      points: e0.number * 2,
    };
  }

  if (e0.color === e1.color && e0.number === e1.number) {
    return {
      valid: true,
      type: 'pair',
      orderedTiles: [...tiles],
      assignments: tiles.map((t) => ({ tileId: t.id, color: e0.color, number: e0.number, isOkeyWildcard: false })),
      points: e0.number * 2,
    };
  }

  return fail('Çift taşların rengi ve sayısı aynı olmalıdır.');
}

export function validateAnyMeld(tiles: Tile[], okeyDef: OkeyDef): MeldValidationResult {
  const run = validateRun(tiles, okeyDef);
  if (run.valid) return run;
  const group = validateGroup(tiles, okeyDef);
  if (group.valid) return group;
  return {
    valid: false,
    type: 'run',
    orderedTiles: [],
    assignments: [],
    points: 0,
    error: tiles.length === 3 || tiles.length === 4 ? `${run.error} / ${group.error}` : run.error,
  };
}

export function validateRunOrGroup(tiles: Tile[], okeyDef: OkeyDef): MeldValidationResult {
  return validateAnyMeld(tiles, okeyDef);
}

/**
 * Checks whether a tile can legally be added to an existing table meld (işleme).
 * Only allowed for 'run' and 'group' melds (not 'pair').
 */
export function applyAddTileToMeld(
  meld: Meld,
  tile: Tile,
  okeyDef: OkeyDef
): { valid: boolean; updatedMeld?: Meld; error?: string } {
  if (meld.type === 'pair') {
    return { valid: false, error: 'Çiftlere taş işlenemez.' };
  }
  const combined = [...meld.tiles, tile];
  const res = meld.type === 'run' ? validateRun(combined, okeyDef) : validateGroup(combined, okeyDef);
  if (!res.valid) {
    return { valid: false, error: res.error || 'Bu taş bu pere işlenemez.' };
  }
  return {
    valid: true,
    updatedMeld: {
      ...meld,
      tiles: res.orderedTiles,
      assignments: res.assignments,
      points: res.points,
    },
  };
}

export function canAddTileToMeld(meld: Meld, tile: Tile, okeyDef: OkeyDef): boolean {
  return applyAddTileToMeld(meld, tile, okeyDef).valid;
}

/**
 * Checks whether a player can swap a real (non-okey) tile for an Okey wildcard inside a meld.
 * - For a 'run': player's tile must match the exact effective {color, number} assigned to an Okey in the run.
 * - For a 'group':
 *   - If 4 tiles: player's tile must match the Okey's assigned {color, number}.
 *   - If 3 tiles: player's tile can match either of the missing colors of the group's number (taking the Okey slot).
 */
export function applySwapOkeyInMeld(
  meld: Meld,
  tile: Tile,
  okeyDef: OkeyDef
): { valid: boolean; updatedMeld?: Meld; okeyTile?: Tile; error?: string } {
  if (meld.type === 'pair') {
    return { valid: false, error: 'Çiftlerden okey alınamaz.' };
  }
  const eff = getEffectiveTile(tile, okeyDef);
  if (eff.isWildcard) {
    return { valid: false, error: 'Okey yerine okey verilemez.' };
  }

  const wildcardSlots = meld.assignments.filter((a) => a.isOkeyWildcard);
  if (wildcardSlots.length === 0) {
    return { valid: false, error: 'Bu perde okey yok.' };
  }

  let matchSlot: AssignedSlot | undefined;
  if (meld.type === 'run') {
    matchSlot = wildcardSlots.find((s) => s.color === eff.color && s.number === eff.number);
    // Edge case: if run has extra okey placed at high end, check if tile could extend the low end instead
    if (!matchSlot) {
      const nums = meld.assignments.map((a) => a.number);
      const minNum = Math.min(...nums);
      const maxNum = Math.max(...nums);
      const runColor = meld.assignments[0].color;
      if (eff.color === runColor) {
        // Re-validate substituting the first wildcard tile with player's tile
        for (const ws of wildcardSlots) {
          const testTiles = meld.tiles.map((t) => (t.id === ws.tileId ? tile : t));
          const res = validateRun(testTiles, okeyDef);
          if (res.valid && minNum - 1 <= eff.number && eff.number <= maxNum + 1) {
            const okeyTile = meld.tiles.find((t) => t.id === ws.tileId)!;
            return {
              valid: true,
              okeyTile,
              updatedMeld: {
                ...meld,
                tiles: res.orderedTiles,
                assignments: res.assignments,
                points: res.points,
              },
            };
          }
        }
      }
      return { valid: false, error: 'Bu taş bu serideki okeyin yerini tutmuyor.' };
    }
  } else {
    // group: in official 101 Okey, swapping an Okey from a 3-tile group is ambiguous and NOT allowed
    // directly; the group must first be extended to 4 tiles via işleme so the Okey's color is fixed.
    if (meld.tiles.length !== 4) {
      return { valid: false, error: '3 taşlı gruptan doğrudan okey alınamaz; önce grubu 4 taşa tamamlayın.' };
    }
    const groupNum = meld.assignments[0].number;
    const fixedColors = new Set(meld.assignments.filter((a) => !a.isOkeyWildcard).map((a) => a.color));
    if (eff.number !== groupNum || fixedColors.has(eff.color)) {
      return { valid: false, error: 'Bu taş bu gruptaki okeyin yerini tutmuyor.' };
    }
    matchSlot = wildcardSlots.find((s) => s.color === eff.color) ?? wildcardSlots[0];
  }

  const okeyTile = meld.tiles.find((t) => t.id === matchSlot!.tileId);
  if (!okeyTile) {
    return { valid: false, error: 'Okey taşı bulunamadı.' };
  }

  const replacedTiles = meld.tiles.map((t) => (t.id === okeyTile.id ? tile : t));
  const res = meld.type === 'run' ? validateRun(replacedTiles, okeyDef) : validateGroup(replacedTiles, okeyDef);
  if (!res.valid) {
    return { valid: false, error: res.error || 'Okey takası geçersiz.' };
  }

  return {
    valid: true,
    okeyTile,
    updatedMeld: {
      ...meld,
      tiles: res.orderedTiles,
      assignments: res.assignments,
      points: res.points,
    },
  };
}

export function canSwapOkeyInMeld(meld: Meld, tile: Tile, okeyDef: OkeyDef): boolean {
  return applySwapOkeyInMeld(meld, tile, okeyDef).valid;
}

/**
 * Checks whether a tile is "işlek" (can be played onto an existing run/group on the table).
 * Note: real Okey is checked separately (okey discarding has its own penalty).
 */
export function isTilePlayableOnTable(tile: Tile, tableMelds: Meld[], okeyDef: OkeyDef): boolean {
  if (isOkeyTile(tile, okeyDef)) return false;
  for (const meld of tableMelds) {
    if (meld.type === 'pair') continue;
    if (canAddTileToMeld(meld, tile, okeyDef)) return true;
  }
  return false;
}

export function getRequiredOpening(
  seat: number,
  settings: RoomSettings,
  openedHistory: { seat: number; openType: OpenType; points: number; pairCount: number }[]
): { requiredPoints: number; requiredPairs: number; highestOpenPoints: number; highestOpenPairs: number } {
  const isOpponent = (otherSeat: number) => {
    if (settings.mode === 'pairs') {
      return otherSeat % 2 !== seat % 2;
    }
    return otherSeat !== seat;
  };

  let highestOpenPoints = 0;
  let highestOpenPairs = 0;
  for (const h of openedHistory) {
    if (!isOpponent(h.seat)) continue;
    if (h.openType === 'normal' && h.points > highestOpenPoints) {
      highestOpenPoints = h.points;
    }
    if (h.openType === 'pairs' && h.pairCount > highestOpenPairs) {
      highestOpenPairs = h.pairCount;
    }
  }

  const requiredPoints = settings.katlamali ? Math.max(101, highestOpenPoints + 1) : 101;
  const requiredPairs = settings.katlamali ? Math.max(5, highestOpenPairs + 1) : 5;

  return { requiredPoints, requiredPairs, highestOpenPoints, highestOpenPairs };
}

export interface OpeningValidationResult {
  valid: boolean;
  melds: Meld[];
  totalPoints: number;
  pairCount: number;
  isElden: boolean;
  error?: string;
}

export function validateOpening(params: {
  openType: 'normal' | 'pairs';
  groups: Tile[][];
  handSizeBeforeOpen: number;
  okeyDef: OkeyDef;
  requiredPoints: number;
  requiredPairs: number;
  tookDiscardTileId: string | null;
  didIslemeThisTurn: boolean;
  ownerSeat: number;
  idGenerator?: (index: number) => string;
}): OpeningValidationResult {
  const {
    openType,
    groups,
    handSizeBeforeOpen,
    okeyDef,
    requiredPoints,
    requiredPairs,
    tookDiscardTileId,
    didIslemeThisTurn,
    ownerSeat,
    idGenerator = (i) => `meld-${ownerSeat}-${Date.now()}-${i}`,
  } = params;

  const fail = (error: string): OpeningValidationResult => ({
    valid: false,
    melds: [],
    totalPoints: 0,
    pairCount: 0,
    isElden: false,
    error,
  });

  if (groups.length === 0) {
    return fail('Açmak için en az bir per seçmelisiniz.');
  }

  // Ensure no duplicate tile IDs across groups
  const usedIds = new Set<string>();
  for (const g of groups) {
    for (const t of g) {
      if (usedIds.has(t.id)) {
        return fail('Aynı taş birden fazla perde kullanılamaz.');
      }
      usedIds.add(t.id);
    }
  }

  // Left-discard rule: if drawn from left player's discard, that tile MUST be used in opening
  if (tookDiscardTileId && !usedIds.has(tookDiscardTileId)) {
    return fail('Yandan aldığınız taşı elinizi açarken kullanmak zorundasınız.');
  }

  const melds: Meld[] = [];
  let totalPoints = 0;

  for (let i = 0; i < groups.length; i++) {
    const res =
      openType === 'pairs'
        ? validatePair(groups[i], okeyDef)
        : validateRunOrGroup(groups[i], okeyDef);
    if (!res.valid) {
      return fail(`Per ${i + 1} geçersiz: ${res.error}`);
    }
    melds.push({
      id: idGenerator(i),
      type: res.type,
      tiles: res.orderedTiles,
      assignments: res.assignments,
      points: res.points,
      ownerSeat,
    });
    totalPoints += res.points;
  }

  // Elden Bitme check: laying down all tiles except 1 discard tile without touching table melds
  const isElden = !didIslemeThisTurn && handSizeBeforeOpen - usedIds.size === 1;

  if (openType === 'normal') {
    if (!isElden && totalPoints < requiredPoints) {
      return fail(`Yetersiz puan! ${totalPoints} / ${requiredPoints} puan gerekiyor.`);
    }
    // Note: if player tries to open normal AND leave 0 tiles (impossible to discard!), reject.
    if (handSizeBeforeOpen - usedIds.size < 1) {
      return fail('Bitmek için elinizde yere atacağınız 1 taş kalmalıdır.');
    }
    return {
      valid: true,
      melds,
      totalPoints,
      pairCount: 0,
      isElden,
    };
  } else {
    if (!isElden && melds.length < requiredPairs) {
      return fail(`Yetersiz çift! ${melds.length} / ${requiredPairs} çift gerekiyor.`);
    }
    if (handSizeBeforeOpen - usedIds.size < 1) {
      return fail('Bitmek için elinizde yere atacağınız 1 taş kalmalıdır.');
    }
    return {
      valid: true,
      melds,
      totalPoints,
      pairCount: melds.length,
      isElden,
    };
  }
}

export function calculateHandSum(tiles: Tile[], okeyDef: OkeyDef): number {
  return tiles.reduce((sum, t) => sum + getTileFaceValue(t, okeyDef), 0);
}

export interface RoundScoreInput {
  winnerSeat: number | null;
  discardedOkey: boolean;
  winnerElden: boolean;
  deckEmpty: boolean;
  mode: 'single' | 'pairs';
  okeyDef: OkeyDef;
  players: {
    seat: number;
    openType: OpenType;
    hand: Tile[];
    instantPenalties: number;
  }[];
}

export interface RoundScoreOutput {
  finishType: FinishType;
  finishFlags: { elden: boolean; okey: boolean; cift: boolean };
  multiplier: number;
  scores: {
    seat: number;
    handSum: number;
    handPenalty: number;
    totalRoundScore: number;
  }[];
}

export function calculateRoundScores(input: RoundScoreInput): RoundScoreOutput {
  const { winnerSeat, discardedOkey, winnerElden, deckEmpty, mode, okeyDef, players } = input;

  // All 4 players opened pairs -> void round (0 points, redeal)
  if (players.every((p) => p.openType === 'pairs') && winnerSeat === null && !deckEmpty) {
    return {
      finishType: 'four_pairs_void',
      finishFlags: { elden: false, okey: false, cift: false },
      multiplier: 0,
      scores: players.map((p) => ({
        seat: p.seat,
        handSum: 0,
        handPenalty: 0,
        totalRoundScore: 0,
      })),
    };
  }

  // Deck ran out with no winner
  if (winnerSeat === null || deckEmpty) {
    return {
      finishType: 'deck_empty',
      finishFlags: { elden: false, okey: false, cift: false },
      multiplier: 1,
      scores: players.map((p) => {
        const handSum = calculateHandSum(p.hand, okeyDef);
        const handPenalty =
          p.openType === 'none'
            ? 202
            : handSum * (p.openType === 'pairs' ? 2 : 1);
        return {
          seat: p.seat,
          handSum,
          handPenalty,
          totalRoundScore: handPenalty + p.instantPenalties,
        };
      }),
    };
  }

  const winner = players.find((p) => p.seat === winnerSeat)!;
  const cift = winner.openType === 'pairs';
  const elden = winnerElden;
  const okey = discardedOkey;

  let multiplier = 1;
  if (elden) multiplier *= 2;
  if (okey) multiplier *= 2;
  if (cift) multiplier *= 2;

  let finishType: FinishType = 'normal';
  if (elden) finishType = 'elden';
  else if (okey) finishType = 'okey';
  else if (cift) finishType = 'cift';

  return {
    finishType,
    finishFlags: { elden, okey, cift },
    multiplier,
    scores: players.map((p) => {
      const handSum = calculateHandSum(p.hand, okeyDef);
      if (p.seat === winnerSeat) {
        const bonus = -101 * multiplier;
        return {
          seat: p.seat,
          handSum,
          handPenalty: bonus,
          totalRoundScore: bonus + p.instantPenalties,
        };
      }
      // In pairs mode, winner's partner pays 0 hand penalty
      if (mode === 'pairs' && p.seat % 2 === winnerSeat % 2) {
        return {
          seat: p.seat,
          handSum,
          handPenalty: 0,
          totalRoundScore: p.instantPenalties,
        };
      }
      let handPenalty: number;
      if (p.openType === 'none') {
        handPenalty = 202 * multiplier;
      } else {
        handPenalty = handSum * multiplier * (p.openType === 'pairs' ? 2 : 1);
      }
      return {
        seat: p.seat,
        handSum,
        handPenalty,
        totalRoundScore: handPenalty + p.instantPenalties,
      };
    }),
  };
}
