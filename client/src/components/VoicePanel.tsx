import { useState } from 'react';
import { HeadphoneOff, Headphones, Mic, MicOff, PhoneCall, PhoneOff, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import type { PlayerPublicInfo } from '@shared/types';
import type { UseVoiceChatResult } from '../hooks/useVoiceChat';

interface VoicePanelProps {
  voice: UseVoiceChatResult;
  players: PlayerPublicInfo[];
  mySeat: number;
}

export function VoicePanel({ voice, players, mySeat }: VoicePanelProps) {
  const [openMixer, setOpenMixer] = useState(false);

  const remotePeers = voice.peers.filter((p) => p.seat !== mySeat);

  return (
    <div className="relative flex items-center gap-1.5">
      {!voice.joined ? (
        <button
          type="button"
          onClick={voice.joinVoice}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600/90 hover:bg-emerald-500 text-white text-xs font-semibold shadow-md transition cursor-pointer"
          title="Sesli sohbete katıl"
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sesli Katıl</span>
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={voice.toggleMute}
            disabled={voice.listenOnly}
            className={`p-1.5 rounded-full text-white transition cursor-pointer shadow ${
              voice.muted || voice.listenOnly
                ? 'bg-rose-600 hover:bg-rose-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            } ${voice.listenOnly ? 'opacity-60 cursor-not-allowed' : ''}`}
            title={voice.listenOnly ? 'Mikrofon yok (dinleme modu)' : voice.muted ? 'Mikrofonu aç (M)' : 'Mikrofonu kapat (M)'}
          >
            {voice.muted || voice.listenOnly ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={voice.toggleDeafen}
            className={`p-1.5 rounded-full text-white transition cursor-pointer shadow ${
              voice.deafened ? 'bg-amber-600 hover:bg-amber-500' : 'bg-stone-700/90 hover:bg-stone-600'
            }`}
            title={voice.deafened ? 'Sesi aç' : 'Tüm sesleri kapat'}
          >
            {voice.deafened ? <HeadphoneOff className="w-3.5 h-3.5" /> : <Headphones className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setOpenMixer((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1.5 rounded-full text-xs font-medium text-stone-100 transition cursor-pointer ${
              openMixer ? 'bg-amber-500/30 ring-1 ring-amber-400' : 'bg-stone-800/80 hover:bg-stone-700'
            }`}
            title="Ses ayarları"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="text-[11px] font-bold">{voice.peers.length}</span>
          </button>

          <button
            type="button"
            onClick={voice.leaveVoice}
            className="p-1.5 rounded-full bg-rose-800/90 hover:bg-rose-700 text-rose-100 transition cursor-pointer shadow"
            title="Sesli sohbetten çık"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
        </>
      )}

      {openMixer && voice.joined && (
        <div className="absolute right-0 top-10 z-50 w-64 rounded-2xl bg-[#0e1f18]/95 border border-emerald-500/25 shadow-2xl p-3 backdrop-blur-md">
          <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-white/10">
            <span className="text-xs font-bold text-emerald-200">Sesli Sohbet ({voice.peers.length})</span>
            <button
              type="button"
              onClick={() => setOpenMixer(false)}
              className="text-xs text-stone-400 hover:text-white cursor-pointer"
            >
              Kapat
            </button>
          </div>
          {voice.micError && (
            <div className="mb-2 text-[11px] text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded-lg px-2 py-1.5">
              {voice.micError}
            </div>
          )}
          {remotePeers.length === 0 ? (
            <p className="text-xs text-stone-400 py-2 text-center">Henüz başka kimse sese katılmadı.</p>
          ) : (
            <div className="space-y-2.5">
              {remotePeers.map((peer) => {
                const pl = players.find((p) => p.seat === peer.seat);
                const vol = voice.peerVolumes[peer.seat] ?? 1;
                const locMuted = Boolean(voice.peerLocalMuted[peer.seat]);
                const speaking = voice.speakingSeats.has(peer.seat);
                return (
                  <div key={peer.seat} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            speaking ? 'bg-emerald-400 animate-pulse' : peer.muted ? 'bg-rose-400' : 'bg-stone-500'
                          }`}
                        />
                        <span className="text-xs font-medium text-stone-100 truncate">
                          {pl?.name ?? `Oyuncu ${peer.seat + 1}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => voice.togglePeerLocalMute(peer.seat)}
                        className="p-1 rounded hover:bg-white/10 text-stone-300 cursor-pointer"
                        title={locMuted ? 'Sesini aç' : 'Bu kişiyi sustur'}
                      >
                        {locMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={locMuted ? 0 : vol}
                      onChange={(e) => voice.setPeerVolume(peer.seat, Number(e.target.value))}
                      className="w-full accent-emerald-400 h-1.5 cursor-pointer"
                    />
                  </div>
                );
              })}
            </div>
          )}
          <div className="mt-2.5 pt-1.5 border-t border-white/10 text-[10px] text-stone-400 text-center">
            Kısayol: Mikrofon aç/kapa için <kbd className="px-1 py-0.5 bg-white/10 rounded text-stone-200">M</kbd>
          </div>
        </div>
      )}
    </div>
  );
}
