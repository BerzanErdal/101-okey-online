import { useMemo, useState } from 'react';
import type { Meld, OkeyDef, OpenType, Tile } from '@shared/types';
import { getEffectiveTile, isOkeyTile, validatePair, validateRunOrGroup } from '@shared/rules';
import { TileView } from './Tile';

interface TableMeldsProps {
  melds: Meld[];
  okeyDef: OkeyDef | null;
  playerNames: Record<number, string>;
  mySeat: number;
  selectedTile: Tile | null;
  draggedTile?: Tile | null;
  hoveredMeldId?: string | null;
  canInteract: boolean;
  myOpenType: OpenType;
  onIsleme: (meldId: string, tileId: string) => void;
  onSwapOkey: (meldId: string, tileId: string) => void;
}

export function TableMelds({
  melds,
  okeyDef,
  playerNames,
  selectedTile,
  draggedTile = null,
  hoveredMeldId = null,
  canInteract,
  myOpenType,
  onIsleme,
  onSwapOkey,
}: TableMeldsProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const activeTile = draggedTile ?? selectedTile;

  const runGroupMelds = useMemo(() => melds.filter((m) => m.type !== 'pair'), [melds]);
  const pairMelds = useMemo(() => melds.filter((m) => m.type === 'pair'), [melds]);

  const checkTarget = (meld: Meld): 'none' | 'isleme' | 'swap' => {
    if (!canInteract || myOpenType === 'none' || !activeTile || !okeyDef) return 'none';
    if (meld.type === 'pair') return 'none';

    // Check swap okey first (takes priority visually so user can claim okey!)
    if (!isOkeyTile(activeTile, okeyDef) && meld.assignments.some((a) => a.isOkeyWildcard)) {
      const eff = getEffectiveTile(activeTile, okeyDef);
      if (meld.type === 'run') {
        const match = meld.assignments.some((a) => a.isOkeyWildcard && a.color === eff.color && a.number === eff.number);
        if (match) return 'swap';
      } else if (meld.tiles.length === 4) {
        const num = meld.assignments[0].number;
        const fixedColors = new Set(meld.assignments.filter((a) => !a.isOkeyWildcard).map((a) => a.color));
        if (eff.number === num && !fixedColors.has(eff.color)) return 'swap';
      }
    }

    const res = validateRunOrGroup([...meld.tiles, activeTile], okeyDef);
    if (res.valid) return 'isleme';
    return 'none';
  };

  if (melds.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-emerald-100/35 text-xs sm:text-sm font-medium select-none px-4 text-center">
        Henüz kimse el açmadı. İlk 101 puanı veya 5 çifti açan taşlarını buraya serer.
      </div>
    );
  }

  const handleClick = (meld: Meld, target: 'none' | 'isleme' | 'swap') => {
    if (!selectedTile || target === 'none') return;
    if (target === 'swap') onSwapOkey(meld.id, selectedTile.id);
    else if (target === 'isleme') onIsleme(meld.id, selectedTile.id);
  };

  // suppress unused warning
  void validatePair;

  return (
    <div className="w-full h-full overflow-y-auto slim-scroll px-2 py-1.5 space-y-2">
      {/* Runs & Groups */}
      {runGroupMelds.length > 0 && (
        <div className="flex flex-wrap gap-2 items-start justify-center content-start">
          {runGroupMelds.map((meld) => {
            const target = checkTarget(meld);
            const isDropHover = hoveredMeldId === meld.id && target !== 'none';
            return (
              <div
                key={meld.id}
                data-table-meld-id={meld.id}
                data-table-meld-action={target}
                onMouseEnter={() => setHoveredId(meld.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => handleClick(meld, target)}
                className={[
                  'relative flex items-center gap-0.5 rounded-lg p-1 bg-black/25 border transition',
                  target === 'swap'
                    ? 'meld-target-glow border-amber-400 bg-amber-500/20 cursor-pointer'
                    : target === 'isleme'
                      ? 'meld-target-glow border-emerald-400 bg-emerald-500/15 cursor-pointer'
                      : 'border-white/10',
                  isDropHover ? 'scale-105 ring-2 ring-white z-20' : '',
                ].join(' ')}
                title={
                  target === 'swap'
                    ? 'Okeyi almak için tıkla!'
                    : target === 'isleme'
                      ? 'Taşı bu pere işlemek için tıkla!'
                      : `${playerNames[meld.ownerSeat] || ''} (${meld.points} puan)`
                }
              >
                {target !== 'none' && (
                  <span
                    className={`absolute -top-2.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shadow z-10 whitespace-nowrap ${
                      target === 'swap' ? 'bg-amber-400 text-stone-950' : 'bg-emerald-400 text-stone-950'
                    }`}
                  >
                    {target === 'swap' ? 'OKEY AL' : 'İŞLE'}
                  </span>
                )}
                {meld.tiles.map((t) => (
                  <TileView key={t.id} tile={t} okeyDef={okeyDef} size="xs" />
                ))}
                {hoveredId === meld.id && target === 'none' && (
                  <span className="absolute -bottom-2 right-1 px-1 rounded bg-black/80 text-[9px] text-amber-200 font-semibold pointer-events-none">
                    {meld.points}p
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pairs Section */}
      {pairMelds.length > 0 && (
        <div className="pt-1 border-t border-white/10">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-200/70 text-center mb-1">
            Çiftler ({pairMelds.length})
          </div>
          <div className="flex flex-wrap gap-1.5 justify-center">
            {pairMelds.map((meld) => (
              <div
                key={meld.id}
                className="flex items-center gap-0.5 rounded-lg p-1 bg-amber-950/35 border border-amber-400/20"
                title={`${playerNames[meld.ownerSeat] || ''} (Çift)`}
              >
                {meld.tiles.map((t) => (
                  <TileView key={t.id} tile={t} okeyDef={okeyDef} size="xs" />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
