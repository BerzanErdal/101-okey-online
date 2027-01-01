import { Award, Play, RotateCcw, Trophy } from 'lucide-react';
import type { ClientGameState } from '@shared/types';
import { TileView } from './Tile';

interface RoundEndModalProps {
  gameState: ClientGameState;
  onNextRound: () => void;
  onRestartGame: () => void;
  onLeaveRoom: () => void;
}

export function RoundEndModal({ gameState, onNextRound, onRestartGame, onLeaveRoom }: RoundEndModalProps) {
  const summary = gameState.lastRoundSummary;
  if (!summary) return null;
  const isGameEnd = gameState.phase === 'game_end';

  const sortedByTotal = [...summary.results].sort((a, b) => a.cumulativeScore - b.cumulativeScore);
  const champion = sortedByTotal[0];

  const finishLabel = () => {
    if (summary.finishType === 'four_pairs_void') return '4 Oyuncu Çift Açtı — El İptal!';
    if (summary.finishType === 'deck_empty') return 'Ortadaki Taşlar Bitti';
    const winner = summary.results.find((r) => r.seat === summary.winnerSeat);
    const tags: string[] = [];
    if (summary.finishFlags.elden) tags.push('Elden');
    if (summary.finishFlags.okey) tags.push('Okeyle');
    if (summary.finishFlags.cift) tags.push('Çiftle');
    return `${winner?.playerName ?? ''} Eli Bitirdi${tags.length ? ` (${tags.join(' + ')} • x${summary.multiplier})` : ''}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-2xl rounded-3xl bg-[#0d2119] border border-amber-400/35 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-6 py-4 bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-amber-500/20 border-b border-white/10 text-center">
          <div className="inline-flex items-center gap-2 text-amber-300 font-display text-xs font-bold uppercase tracking-widest mb-1">
            {isGameEnd ? <Trophy className="w-4 h-4" /> : <Award className="w-4 h-4" />}
            {isGameEnd ? 'Oyun Bitti!' : `${summary.round}. El Tamamlandı`}
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-black text-white">
            {isGameEnd
              ? gameState.settings.mode === 'pairs' && summary.teamTotals
                ? summary.teamTotals[0] <= summary.teamTotals[1]
                  ? `A Takımı Kazandı! (${summary.teamTotals[0]} - ${summary.teamTotals[1]})`
                  : `B Takımı Kazandı! (${summary.teamTotals[1]} - ${summary.teamTotals[0]})`
                : `Şampiyon: ${champion.playerName} (${champion.cumulativeScore} puan)`
              : finishLabel()}
          </h2>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto slim-scroll space-y-3">
          {summary.results.map((r) => (
            <div
              key={r.seat}
              className={`rounded-2xl p-3 border ${
                r.isWinner
                  ? 'bg-emerald-500/15 border-emerald-400/45'
                  : 'bg-black/30 border-white/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="font-display font-bold text-white text-sm">{r.playerName}</span>
                  {r.isWinner && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-stone-950 text-[10px] font-black">
                      BİTİRDİ
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-stone-300 font-semibold">
                    {r.openType === 'none' ? 'Açmadı' : r.openType === 'pairs' ? 'Çift Açtı (x2)' : 'Normal Açtı'}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs">
                  <span className="text-stone-400">
                    El:{' '}
                    <b className={r.handPenalty < 0 ? 'text-emerald-400' : 'text-stone-200'}>
                      {r.handPenalty > 0 ? `+${r.handPenalty}` : r.handPenalty}
                    </b>
                  </span>
                  {r.instantPenalties > 0 && (
                    <span className="text-rose-300 font-bold">Ceza: +{r.instantPenalties}</span>
                  )}
                  <span className="px-2.5 py-0.5 rounded-lg bg-black/50 font-display font-black text-amber-300">
                    Toplam: {r.cumulativeScore}
                  </span>
                </div>
              </div>

              {r.handTiles.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {r.handTiles.map((tile) => (
                    <TileView key={tile.id} tile={tile} okeyDef={gameState.okeyDef} size="xs" />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="px-5 py-4 border-t border-white/10 bg-black/30 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onLeaveRoom}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 text-xs font-bold cursor-pointer transition"
          >
            Masadan Çık
          </button>

          {gameState.isHost ? (
            isGameEnd ? (
              <button
                type="button"
                onClick={onRestartGame}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-display font-black text-sm shadow-lg cursor-pointer transition"
              >
                <RotateCcw className="w-4 h-4" /> Yeni Oyun Başlat
              </button>
            ) : (
              <button
                type="button"
                onClick={onNextRound}
                className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-stone-950 font-display font-black text-sm shadow-lg cursor-pointer transition"
              >
                <Play className="w-4 h-4 fill-current" /> Sonraki Ele Geç ({summary.round + 1}/{gameState.settings.totalRounds})
              </button>
            )
          ) : (
            <span className="text-xs text-emerald-200/80 font-semibold">
              Oda kurucusunun {isGameEnd ? 'yeni oyun' : 'sonraki eli'} başlatması bekleniyor...
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
