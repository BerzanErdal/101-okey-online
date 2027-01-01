import { X } from 'lucide-react';
import type { ClientGameState } from '@shared/types';

interface ScoreboardModalProps {
  gameState: ClientGameState;
  onClose: () => void;
}

export function ScoreboardModal({ gameState, onClose }: ScoreboardModalProps) {
  const players = [...gameState.players].sort((a, b) => a.seat - b.seat);
  const isPairs = gameState.settings.mode === 'pairs';
  const teamA = (players[0]?.totalScore ?? 0) + (players[2]?.totalScore ?? 0);
  const teamB = (players[1]?.totalScore ?? 0) + (players[3]?.totalScore ?? 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-[#0c1d16] border border-emerald-500/30 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-black/25">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">Yazboz (Skor Tablosu)</h2>
            <p className="text-xs text-emerald-200/70">
              {gameState.round} / {gameState.settings.totalRounds}. El • En düşük puan kazanır
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto slim-scroll space-y-5">
          {isPairs && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl p-3.5 bg-sky-500/15 border border-sky-400/30 text-center">
                <div className="text-[11px] font-bold uppercase text-sky-300">
                  A Takımı ({players[0]?.name} & {players[2]?.name})
                </div>
                <div className="font-display text-2xl font-black text-white mt-1">{teamA}</div>
              </div>
              <div className="rounded-2xl p-3.5 bg-rose-500/15 border border-rose-400/30 text-center">
                <div className="text-[11px] font-bold uppercase text-rose-300">
                  B Takımı ({players[1]?.name} & {players[3]?.name})
                </div>
                <div className="font-display text-2xl font-black text-white mt-1">{teamB}</div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full text-xs text-left">
              <thead className="bg-black/40 text-emerald-200/90 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="px-3 py-2.5">El</th>
                  {players.map((p) => (
                    <th key={p.seat} className="px-3 py-2.5 text-center font-bold">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {gameState.roundHistory.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-stone-400">
                      Henüz tamamlanan el yok.
                    </td>
                  </tr>
                ) : (
                  gameState.roundHistory.map((rh) => (
                    <tr key={rh.round} className="hover:bg-white/5">
                      <td className="px-3 py-2 font-bold text-amber-300">#{rh.round}</td>
                      {players.map((p) => {
                        const r = rh.results.find((x) => x.seat === p.seat);
                        if (!r) return <td key={p.seat} className="px-3 py-2 text-center">-</td>;
                        return (
                          <td
                            key={p.seat}
                            className={`px-3 py-2 text-center font-bold ${
                              r.isWinner
                                ? 'text-emerald-400'
                                : r.totalRoundScore > 0
                                  ? 'text-rose-300'
                                  : 'text-stone-200'
                            }`}
                          >
                            {r.totalRoundScore > 0 ? `+${r.totalRoundScore}` : r.totalRoundScore}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-black/50 border-t border-white/15">
                <tr>
                  <td className="px-3 py-3 font-black text-white uppercase text-[11px]">Toplam</td>
                  {players.map((p) => (
                    <td key={p.seat} className="px-3 py-3 text-center font-display text-base font-black text-amber-300">
                      {p.totalScore}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          {gameState.penaltyLogs.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-rose-300">Ceza Geçmişi</h3>
              <div className="space-y-1 max-h-40 overflow-y-auto slim-scroll">
                {gameState.penaltyLogs.slice().reverse().map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-400/20 text-xs"
                  >
                    <span className="text-stone-200">
                      <b className="text-amber-300">El {log.round}:</b> {log.playerName} — {log.reason}
                    </span>
                    <span className="font-black text-rose-300">+{log.amount}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
