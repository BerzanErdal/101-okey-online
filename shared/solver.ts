import { Meld, OkeyDef, TILE_COLORS, Tile, TileColor } from './types.js';
import { getEffectiveTile, isOkeyTile, validateGroup, validatePair, validateRun } from './rules.js';

export interface CandidateMeld {
  tiles: Tile[];
  type: 'run' | 'group' | 'pair';
  points: number;
  usedIds: string[];
}

/**
 * Finds all valid pairs in a hand (optionally using real okeys to complete singles).
 */
export function findPairs(hand: Tile[], okeyDef: OkeyDef, useOkeys = true): CandidateMeld[] {
  const okeys = hand.filter((t) => isOkeyTile(t, okeyDef));
  const nonOkeys = hand.filter((t) => !isOkeyTile(t, okeyDef));

  const buckets = new Map<string, Tile[]>();
  for (const t of nonOkeys) {
    const eff = getEffectiveTile(t, okeyDef);
    const key = `${eff.color}-${eff.number}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(t);
  }

  const pairs: CandidateMeld[] = [];
  const singles: Tile[] = [];

  for (const list of buckets.values()) {
    while (list.length >= 2) {
      const a = list.pop()!;
      const b = list.pop()!;
      const res = validatePair([a, b], okeyDef);
      if (res.valid) {
        pairs.push({
          tiles: res.orderedTiles,
          type: 'pair',
          points: res.points,
          usedIds: [a.id, b.id],
        });
      }
    }
    if (list.length === 1) singles.push(list[0]);
  }

  if (useOkeys && okeys.length > 0) {
    // Pair okeys with highest-value singles
    singles.sort((a, b) => getEffectiveTile(b, okeyDef).number - getEffectiveTile(a, okeyDef).number);
    let okeyIdx = 0;
    for (const s of singles) {
      if (okeyIdx >= okeys.length) break;
      const ok = okeys[okeyIdx++];
      const res = validatePair([s, ok], okeyDef);
      if (res.valid) {
        pairs.push({
          tiles: res.orderedTiles,
          type: 'pair',
          points: res.points,
          usedIds: [s.id, ok.id],
        });
      }
    }
    if (okeys.length - okeyIdx >= 2) {
      const a = okeys[okeyIdx++];
      const b = okeys[okeyIdx++];
      const res = validatePair([a, b], okeyDef);
      if (res.valid) {
        pairs.push({
          tiles: res.orderedTiles,
          type: 'pair',
          points: res.points,
          usedIds: [a.id, b.id],
        });
      }
    }
  }

  return pairs;
}

/**
 * Generates candidate runs and groups from a hand, with optional requiredTileId
 * (useful when a player took a tile from the left discard and must include it).
 */
export function generateCandidateMelds(hand: Tile[], okeyDef: OkeyDef): CandidateMeld[] {
  const okeys = hand.filter((t) => isOkeyTile(t, okeyDef));
  const nonOkeys = hand.filter((t) => !isOkeyTile(t, okeyDef));
  const candidates: CandidateMeld[] = [];
  const seenKey = new Set<string>();

  const pushCandidate = (tiles: Tile[], type: 'run' | 'group') => {
    const res = type === 'run' ? validateRun(tiles, okeyDef) : validateGroup(tiles, okeyDef);
    if (!res.valid) return;
    const key = res.orderedTiles
      .map((t) => t.id)
      .sort()
      .join('|');
    if (seenKey.has(key)) return;
    seenKey.add(key);
    candidates.push({
      tiles: res.orderedTiles,
      type,
      points: res.points,
      usedIds: res.orderedTiles.map((t) => t.id),
    });
  };

  // Deduplicate identical non-okey tiles by effective (color, number) for faster candidate gen
  const byColor = new Map<TileColor, Tile[]>();
  const byNumber = new Map<number, Tile[]>();
  for (const c of TILE_COLORS) byColor.set(c, []);
  for (let n = 1; n <= 13; n++) byNumber.set(n, []);

  for (const t of nonOkeys) {
    const eff = getEffectiveTile(t, okeyDef);
    byColor.get(eff.color)!.push(t);
    byNumber.get(eff.number)!.push(t);
  }

  // Generate runs per color
  for (const color of TILE_COLORS) {
    const tiles = byColor.get(color)!;
    // Map number -> available tiles (at most 2 copies)
    const numMap = new Map<number, Tile[]>();
    for (const t of tiles) {
      const n = getEffectiveTile(t, okeyDef).number;
      if (!numMap.has(n)) numMap.set(n, []);
      numMap.get(n)!.push(t);
    }

    // Distinct numbers sorted
    const nums = Array.from(numMap.keys()).sort((a, b) => a - b);

    // 1) Runs without okeys (length >= 3)
    for (let i = 0; i < nums.length; i++) {
      let runNums = [nums[i]];
      for (let j = i + 1; j < nums.length; j++) {
        if (nums[j] === runNums[runNums.length - 1] + 1) {
          runNums.push(nums[j]);
          if (runNums.length >= 3) {
            const firstCombo = runNums.map((n) => numMap.get(n)![0]);
            pushCandidate(firstCombo, 'run');
          }
        } else {
          break;
        }
      }
    }

    // 2) Runs with 1 or 2 okeys filling gaps or extending
    if (okeys.length >= 1) {
      for (let start = 1; start <= 11; start++) {
        for (let len = 3; len <= 6 && start + len - 1 <= 13; len++) {
          const present: Tile[] = [];
          let missing = 0;
          for (let n = start; n < start + len; n++) {
            const bucket = numMap.get(n);
            if (bucket && bucket.length > 0) {
              present.push(bucket[0]);
            } else {
              missing++;
            }
          }
          if (missing > 0 && missing <= okeys.length && present.length >= 2) {
            pushCandidate([...present, ...okeys.slice(0, missing)], 'run');
          }
        }
      }
    }
  }

  // Generate groups per number
  for (let num = 1; num <= 13; num++) {
    const tiles = byNumber.get(num)!;
    const colorMap = new Map<TileColor, Tile[]>();
    for (const t of tiles) {
      const c = getEffectiveTile(t, okeyDef).color;
      if (!colorMap.has(c)) colorMap.set(c, []);
      colorMap.get(c)!.push(t);
    }
    const colors = Array.from(colorMap.keys());
    const reps = colors.map((c) => colorMap.get(c)![0]);

    if (reps.length >= 3) {
      if (reps.length === 4) {
        pushCandidate(reps, 'group');
      }
      // All 3-color subsets
      for (let i = 0; i < reps.length; i++) {
        for (let j = i + 1; j < reps.length; j++) {
          for (let k = j + 1; k < reps.length; k++) {
            pushCandidate([reps[i], reps[j], reps[k]], 'group');
          }
        }
      }
    }
    if (okeys.length >= 1 && reps.length === 2) {
      pushCandidate([...reps, okeys[0]], 'group');
    }
    if (okeys.length >= 1 && reps.length === 3) {
      pushCandidate([...reps, okeys[0]], 'group');
    }
  }

  // Sort candidates by points descending, then prefer fewer okeys
  const countOkeys = (c: CandidateMeld) => c.tiles.filter((t) => isOkeyTile(t, okeyDef)).length;
  candidates.sort((a, b) => {
    const oa = countOkeys(a);
    const ob = countOkeys(b);
    if (b.points !== a.points) return b.points - a.points;
    return oa - ob;
  });

  return candidates;
}

/**
 * Key representing a tile's functional identity for copy-aware allocation.
 * Real okeys share the 'OKEY' bucket; fake okeys share the okey's effective color-number bucket.
 */
function tileBucketKey(tile: Tile, okeyDef: OkeyDef): string {
  if (isOkeyTile(tile, okeyDef)) return 'OKEY';
  const eff = getEffectiveTile(tile, okeyDef);
  return `${eff.color}-${eff.number}`;
}

/**
 * Finds a high-scoring set of non-overlapping runs/groups.
 * Resolves duplicate tile copies (copyIndex 0 / 1) dynamically so a tile present twice
 * can be used in two separate melds (e.g. yellow-13 in both 13-13-13 and 11-12-13).
 * Supports requiring a specific tile ID (left discard rule) and ensures at least 1 tile remains to discard.
 */
export function findBestNormalOpening(
  hand: Tile[],
  okeyDef: OkeyDef,
  options?: { requiredTileId?: string | null; maxSearchNodes?: number }
): { melds: CandidateMeld[]; totalPoints: number } {
  const requiredTileId = options?.requiredTileId ?? null;
  const maxNodes = options?.maxSearchNodes ?? 1500;
  const rawCandidates = generateCandidateMelds(hand, okeyDef);

  // Group available tiles in hand by bucket key, keeping exact copies
  const buckets = new Map<string, Tile[]>();
  for (const t of hand) {
    const k = tileBucketKey(t, okeyDef);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k)!.push(t);
  }
  const reqKey = requiredTileId
    ? (() => {
        const rt = hand.find((t) => t.id === requiredTileId);
        return rt ? tileBucketKey(rt, okeyDef) : null;
      })()
    : null;

  // Build candidate pattern pool (deduplicated by sorted bucket keys + points)
  interface PoolPattern {
    type: 'run' | 'group';
    points: number;
    keys: string[];
    hasReqKey: boolean;
  }
  const seenPattern = new Set<string>();
  const allPatterns: PoolPattern[] = [];
  for (const c of rawCandidates) {
    if (c.type === 'pair') continue;
    const keys = c.tiles.map((t) => tileBucketKey(t, okeyDef));
    const sig = `${c.type}:${[...keys].sort().join(',')}`;
    if (seenPattern.has(sig)) continue;
    seenPattern.add(sig);
    allPatterns.push({
      type: c.type,
      points: c.points,
      keys,
      hasReqKey: reqKey !== null && keys.includes(reqKey),
    });
  }
  allPatterns.sort((a, b) => b.points - a.points);

  const reqPool = requiredTileId ? allPatterns.filter((p) => p.hasReqKey).slice(0, 25) : [];
  const otherPool = allPatterns.filter((p) => !p.hasReqKey).slice(0, 50);
  const pool = [...reqPool, ...otherPool];
  pool.sort((a, b) => b.points - a.points);

  const used = new Set<string>();
  const current: CandidateMeld[] = [];
  let best: CandidateMeld[] = [];
  let bestScore = -1;
  let bestIncludesReq = false;
  let nodes = 0;

  // Try to allocate distinct unused tile copies for a pattern (preferring requiredTileId if matching)
  const tryAllocate = (p: PoolPattern): Tile[] | null => {
    const picked: Tile[] = [];
    const localUsed = new Set<string>();
    for (const k of p.keys) {
      const list = buckets.get(k);
      if (!list) return null;
      // Prefer requiredTileId if it hasn't been used yet
      let chosen: Tile | undefined;
      if (requiredTileId && !used.has(requiredTileId) && !localUsed.has(requiredTileId)) {
        chosen = list.find((t) => t.id === requiredTileId);
      }
      if (!chosen) {
        chosen = list.find((t) => !used.has(t.id) && !localUsed.has(t.id));
      }
      if (!chosen) return null;
      localUsed.add(chosen.id);
      picked.push(chosen);
    }
    return picked;
  };

  const updateBest = (score: number) => {
    if (used.size >= hand.length) return;
    const hasReq = !requiredTileId || used.has(requiredTileId);
    if (requiredTileId && !hasReq && bestIncludesReq) return;
    if ((hasReq && !bestIncludesReq) || (hasReq === bestIncludesReq && score > bestScore)) {
      bestScore = score;
      best = [...current];
      bestIncludesReq = hasReq;
    }
  };

  function dfs(idx: number, score: number) {
    nodes++;
    if (nodes > maxNodes) return;
    updateBest(score);
    if (idx >= pool.length) return;

    // Simple upper bound prune
    let remainingPossible = 0;
    for (let i = idx; i < pool.length && i < idx + 6; i++) {
      remainingPossible += pool[i].points;
    }
    if (bestIncludesReq && score + remainingPossible <= bestScore) return;

    for (let i = idx; i < pool.length; i++) {
      const p = pool[i];
      if (used.size + p.keys.length >= hand.length) continue;
      const allocated = tryAllocate(p);
      if (!allocated) continue;

      for (const t of allocated) used.add(t.id);
      current.push({
        tiles: allocated,
        type: p.type,
        points: p.points,
        usedIds: allocated.map((t) => t.id),
      });
      // Recurse at `i` so two identical melds using separate duplicate copies can both be selected
      dfs(i, score + p.points);
      current.pop();
      for (const t of allocated) used.delete(t.id);

      if (nodes > maxNodes) return;
    }
  }

  dfs(0, 0);

  if (requiredTileId && !bestIncludesReq) {
    return { melds: [], totalPoints: 0 };
  }

  return { melds: best, totalPoints: Math.max(0, bestScore) };
}

/**
 * Helper to place any accidentally unplaced tile safely, scanning from the end backwards
 * and avoiding protected meld-separator gap slots whenever possible.
 */
function placeRemainingSafely(slots: (Tile | null)[], hand: Tile[], gapSlots: Set<number>) {
  const placedIds = new Set(slots.filter(Boolean).map((t) => t!.id));
  for (const t of hand) {
    if (placedIds.has(t.id)) continue;
    let target = -1;
    // First pass: find empty slot backwards, skipping separator gaps between valid melds
    for (let i = 27; i >= 0; i--) {
      if (slots[i] === null && !gapSlots.has(i)) {
        target = i;
        break;
      }
    }
    // Second pass: only use a gap slot if the rack literally has no other space
    if (target === -1) {
      target = slots.findIndex((s) => s === null);
    }
    if (target !== -1) {
      slots[target] = t;
      placedIds.add(t.id);
    }
  }
}

/**
 * Sorts a rack visually by best runs/groups first, then leftover tiles grouped by color & number.
 * Returns a 28-slot array (Tile | null) matching the 2-row x 14-column wooden rack.
 */
export function sortRackByRuns(hand: Tile[], okeyDef: OkeyDef): (Tile | null)[] {
  const best = findBestNormalOpening(hand, okeyDef, { maxSearchNodes: 1500 });
  const usedIds = new Set(best.melds.flatMap((m) => m.usedIds));
  const leftovers = hand.filter((t) => !usedIds.has(t.id));

  const colorOrder: Record<TileColor, number> = { red: 0, black: 1, blue: 2, yellow: 3 };
  leftovers.sort((a, b) => {
    const ao = isOkeyTile(a, okeyDef) ? 1 : 0;
    const bo = isOkeyTile(b, okeyDef) ? 1 : 0;
    if (ao !== bo) return bo - ao;
    const ea = getEffectiveTile(a, okeyDef);
    const eb = getEffectiveTile(b, okeyDef);
    if (ea.color !== eb.color) return colorOrder[ea.color] - colorOrder[eb.color];
    return ea.number - eb.number;
  });

  const slots: (Tile | null)[] = Array(28).fill(null);
  const gapSlots = new Set<number>();
  let row = 0;
  let col = 0;

  for (const meld of best.melds) {
    const neededCols = meld.tiles.length + (col > 0 ? 1 : 0);
    if (col > 0 && col + neededCols > 14) {
      row++;
      col = 0;
    }
    if (row > 1) break;
    if (col > 0) {
      gapSlots.add(row * 14 + col);
      col++; // 1-slot separator gap between valid melds
    }
    for (const t of meld.tiles) {
      const idx = row * 14 + col;
      if (idx < 28) slots[idx] = t;
      col++;
    }
  }

  // Normalize cursor before placing leftovers (fixes row-wrap overwrite when row 0 ends at col === 14!)
  if (col >= 14) {
    row++;
    col = 0;
  } else if (col > 0) {
    gapSlots.add(row * 14 + col);
    col++;
    if (col >= 14) {
      row++;
      col = 0;
    }
  }

  for (const t of leftovers) {
    if (col >= 14) {
      row++;
      col = 0;
    }
    if (row > 1) break;
    slots[row * 14 + col] = t;
    col++;
  }

  placeRemainingSafely(slots, hand, gapSlots);
  return slots;
}

/**
 * Sorts a rack visually by pairs (çift) first, then remaining tiles.
 */
export function sortRackByPairs(hand: Tile[], okeyDef: OkeyDef): (Tile | null)[] {
  const pairs = findPairs(hand, okeyDef, true);
  const usedIds = new Set(pairs.flatMap((p) => p.usedIds));
  const leftovers = hand.filter((t) => !usedIds.has(t.id));

  const colorOrder: Record<TileColor, number> = { red: 0, black: 1, blue: 2, yellow: 3 };
  leftovers.sort((a, b) => {
    const ao = isOkeyTile(a, okeyDef) ? 1 : 0;
    const bo = isOkeyTile(b, okeyDef) ? 1 : 0;
    if (ao !== bo) return bo - ao;
    const ea = getEffectiveTile(a, okeyDef);
    const eb = getEffectiveTile(b, okeyDef);
    if (ea.number !== eb.number) return ea.number - eb.number;
    return colorOrder[ea.color] - colorOrder[eb.color];
  });

  const slots: (Tile | null)[] = Array(28).fill(null);
  const gapSlots = new Set<number>();
  let row = 0;
  let col = 0;

  for (const pair of pairs) {
    if (col + 2 > 14) {
      row++;
      col = 0;
    }
    if (row > 1) break;
    slots[row * 14 + col] = pair.tiles[0];
    slots[row * 14 + col + 1] = pair.tiles[1];
    col += 2;
    if (col >= 14) {
      row++;
      col = 0;
    } else {
      gapSlots.add(row * 14 + col);
      col++;
      if (col >= 14) {
        row++;
        col = 0;
      }
    }
  }

  for (const t of leftovers) {
    if (col >= 14) {
      row++;
      col = 0;
    }
    if (row > 1) break;
    slots[row * 14 + col] = t;
    col++;
  }

  placeRemainingSafely(slots, hand, gapSlots);
  return slots;
}

/**
 * Convenience helper to check if a table has any meld that accepts a tile (işleme) or okey swap.
 */
export function getPlayableMeldsForTile(
  tile: Tile,
  tableMelds: Meld[],
  okeyDef: OkeyDef
): { islemeMeldIds: string[]; swapMeldIds: string[] } {
  const islemeMeldIds: string[] = [];
  const swapMeldIds: string[] = [];
  for (const m of tableMelds) {
    if (m.type === 'pair') continue;
    const res = m.type === 'run' ? validateRun([...m.tiles, tile], okeyDef) : validateGroup([...m.tiles, tile], okeyDef);
    if (res.valid) islemeMeldIds.push(m.id);

    // Swap check: only non-okey tile can replace wildcard
    if (!isOkeyTile(tile, okeyDef) && m.assignments.some((a) => a.isOkeyWildcard)) {
      const eff = getEffectiveTile(tile, okeyDef);
      if (m.type === 'run') {
        const match = m.assignments.some((a) => a.isOkeyWildcard && a.color === eff.color && a.number === eff.number);
        if (match) swapMeldIds.push(m.id);
      } else if (m.tiles.length === 4) {
        const num = m.assignments[0].number;
        const fixedColors = new Set(m.assignments.filter((a) => !a.isOkeyWildcard).map((a) => a.color));
        if (eff.number === num && !fixedColors.has(eff.color)) {
          swapMeldIds.push(m.id);
        }
      }
    }
  }
  return { islemeMeldIds, swapMeldIds };
}
