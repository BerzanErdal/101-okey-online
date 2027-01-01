import { useEffect, useState } from 'react';
import {
  Bot,
  BookOpen,
  Check,
  Copy,
  Crown,
  LogOut,
  MicOff,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  Users,
} from 'lucide-react';
import type { ClientGameState, RoomSettings } from '@shared/types';
import { DEFAULT_ROOM_SETTINGS } from '@shared/types';
import type { UseVoiceChatResult } from '../hooks/useVoiceChat';
import { VoicePanel } from './VoicePanel';

interface LobbyProps {
  gameState: ClientGameState | null;
  connected: boolean;
  voice: UseVoiceChatResult;
  onCreateRoom: (name: string, settings: RoomSettings) => Promise<string | null>;
  onJoinRoom: (roomCode: string, name: string) => Promise<string | null>;
  onLeaveRoom: () => void;
  onUpdateSettings: (settings: Partial<RoomSettings>) => void;
  onAddBot: (seat: number) => void;
  onRemoveBot: (seat: number) => void;
  onSwapSeat: (targetSeat: number) => void;
  onStartGame: () => void;
  onOpenRules: () => void;
}

export function Lobby({
  gameState,
  connected,
  voice,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUpdateSettings,
  onAddBot,
  onRemoveBot,
  onSwapSeat,
  onStartGame,
  onOpenRules,
}: LobbyProps) {
  const [name, setName] = useState(() => localStorage.getItem('okey101_player_name') || '');
  const [joinCode, setJoinCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  });
  const [modeTab, setModeTab] = useState<'create' | 'join'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room') ? 'join' : 'create';
  });
  const [draftSettings, setDraftSettings] = useState<RoomSettings>(DEFAULT_ROOM_SETTINGS);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (name.trim()) localStorage.setItem('okey101_player_name', name.trim());
  }, [name]);

  const handleCreate = async () => {
    const clean = name.trim() || 'Oyuncu';
    setBusy(true);
    setError(null);
    const err = await onCreateRoom(clean, draftSettings);
    setBusy(false);
    if (err) setError(err);
  };

  const handleJoin = async () => {
    const clean = name.trim() || 'Oyuncu';
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4) {
      setError('Lütfen geçerli bir oda kodu girin.');
      return;
    }
    setBusy(true);
    setError(null);
    const err = await onJoinRoom(code, clean);
    setBusy(false);
    if (err) setError(err);
  };

  const copyInviteLink = () => {
    if (!gameState) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${gameState.roomCode}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  // --- ROOM WAITING SCREEN ---
  if (gameState && gameState.phase === 'lobby') {
    const isHost = gameState.isHost;
    const fullCount = gameState.players.length;
    const seats = [0, 1, 2, 3];
    const teamLabel = (seat: number) => (seat % 2 === 0 ? 'A Takımı' : 'B Takımı');

    return (
      <div className="min-h-screen felt-table felt-pattern flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-4xl space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-black/30 border border-white/10 rounded-2xl px-5 py-3.5 backdrop-blur-md">
            <div className="flex items-center gap-3">
              <img
                src="/icon-192.png"
                alt="101 Okey"
                className="w-10 h-10 rounded-xl shadow-lg object-cover ring-1 ring-amber-400/40 shrink-0"
              />
              <div>
                <h1 className="font-display text-lg font-extrabold tracking-tight text-white">
                  Oda: <span className="text-amber-300 tracking-widest">{gameState.roomCode}</span>
                </h1>
                <p className="text-xs text-emerald-200/80">
                  {fullCount}/4 Oyuncu • {gameState.settings.mode === 'pairs' ? 'Eşli' : 'Tekli'} •{' '}
                  {gameState.settings.katlamali ? 'Katlamalı' : 'Katlamasız'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <VoicePanel voice={voice} players={gameState.players} mySeat={gameState.mySeat} />
              <button
                type="button"
                onClick={copyInviteLink}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold shadow cursor-pointer transition"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Link Kopyalandı!' : 'Davet Linki'}
              </button>
              <button
                type="button"
                onClick={onOpenRules}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-stone-100 cursor-pointer transition"
                title="Kurallar"
              >
                <BookOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="p-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer transition"
                title="Odadan ayrıl"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            {/* 4-Seat Table */}
            <div className="lg:col-span-3 wood-rim rounded-3xl p-3">
              <div className="felt-table rounded-2xl p-5 border border-emerald-400/20">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-200/80 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Masa Düzeni
                  </span>
                  {gameState.settings.mode === 'pairs' && (
                    <span className="text-[11px] text-amber-200/90">Karşılıklı oturanlar eştir</span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {seats.map((seat) => {
                    const pl = gameState.players.find((p) => p.seat === seat);
                    const isMe = seat === gameState.mySeat;
                    const isTeamA = seat % 2 === 0;
                    const isSpeaking = voice.speakingSeats.has(seat);
                    const voicePeer = voice.peers.find((v) => v.seat === seat);
                    return (
                      <div
                        key={seat}
                        className={`rounded-2xl p-3.5 border transition ${
                          pl
                            ? isMe
                              ? 'bg-amber-500/15 border-amber-400/60 shadow-lg'
                              : 'bg-black/30 border-white/15'
                            : 'bg-black/15 border-dashed border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                              gameState.settings.mode === 'pairs'
                                ? isTeamA
                                  ? 'bg-sky-500/25 text-sky-200'
                                  : 'bg-rose-500/25 text-rose-200'
                                : 'bg-white/10 text-stone-300'
                            }`}
                          >
                            {gameState.settings.mode === 'pairs' ? teamLabel(seat) : `Koltuk ${seat + 1}`}
                          </span>
                          {pl?.isHost && <Crown className="w-3.5 h-3.5 text-amber-400" />}
                        </div>

                        {pl ? (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="relative shrink-0">
                                <div
                                  className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-white shadow ${
                                    isSpeaking ? 'speaking-ring ring-2 ring-emerald-400' : ''
                                  }`}
                                  style={{ backgroundColor: pl.avatarColor }}
                                >
                                  {pl.isBot ? <Bot className="w-4 h-4" /> : pl.name.slice(0, 1).toUpperCase()}
                                </div>
                                {voicePeer?.joined && voicePeer.muted && (
                                  <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-600 flex items-center justify-center ring-1 ring-black">
                                    <MicOff className="w-2.5 h-2.5 text-white" />
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-white truncate">
                                  {pl.name} {isMe && <span className="text-amber-300 text-xs">(Sen)</span>}
                                </div>
                                <div className="text-[11px] text-emerald-200/70">
                                  {pl.isBot ? 'Akıllı Bot' : pl.connected ? 'Çevrimiçi' : 'Bağlantı koptu'}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {!isMe && pl.isBot && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onSwapSeat(seat)}
                                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
                                    title="Bu koltuğa geç"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  </button>
                                  {isHost && (
                                    <button
                                      type="button"
                                      onClick={() => onRemoveBot(seat)}
                                      className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 cursor-pointer"
                                      title="Botu çıkar"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 py-1">
                            <span className="text-xs text-stone-400">Boş koltuk</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onSwapSeat(seat)}
                                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-stone-100 cursor-pointer"
                              >
                                Geç
                              </button>
                              {isHost && (
                                <button
                                  type="button"
                                  onClick={() => onAddBot(seat)}
                                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" /> Bot
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isHost && fullCount < 4 && (
                  <div className="mt-4 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        seats.forEach((s) => {
                          if (!gameState.players.some((p) => p.seat === s)) onAddBot(s);
                        });
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-emerald-100 cursor-pointer transition"
                    >
                      <Bot className="w-3.5 h-3.5" /> Boş Koltukları Botla Doldur
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Settings Panel */}
            <div className="lg:col-span-2 bg-black/35 border border-white/10 rounded-3xl p-5 backdrop-blur-md flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-amber-300 font-display font-bold text-sm">
                  <Settings2 className="w-4 h-4" /> Masa Kuralları
                </div>

                <SettingsFields
                  settings={gameState.settings}
                  disabled={!isHost}
                  onChange={onUpdateSettings}
                />

                {!isHost && (
                  <p className="text-[11px] text-stone-400">Ayarları sadece oda kurucusu değiştirebilir.</p>
                )}
              </div>

              {isHost ? (
                <button
                  type="button"
                  onClick={onStartGame}
                  disabled={fullCount < 4}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 disabled:from-stone-700 disabled:to-stone-700 disabled:text-stone-400 text-stone-950 font-display font-black text-base shadow-xl flex items-center justify-center gap-2 transition cursor-pointer disabled:cursor-not-allowed"
                >
                  <Play className="w-5 h-5 fill-current" />
                  {fullCount < 4 ? `Oyuncular Bekleniyor (${fullCount}/4)` : 'Oyunu Başlat'}
                </button>
              ) : (
                <div className="w-full py-3 rounded-2xl bg-white/5 border border-white/10 text-center text-xs text-emerald-200 font-semibold">
                  Oda kurucusunun oyunu başlatması bekleniyor...
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- LANDING / CREATE OR JOIN SCREEN ---
  return (
    <div className="min-h-screen felt-table felt-pattern flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg space-y-6">
        {/* Hero */}
        <div className="text-center space-y-2.5">
          <div className="flex justify-center">
            <img
              src="/icon-192.png"
              alt="101 Okey Masası"
              className="w-20 h-20 rounded-2xl shadow-2xl ring-2 ring-amber-400/45 object-cover"
            />
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-300 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            {connected ? 'Sunucuya Bağlı • Sesli Sohbet Destekli' : 'Bağlanılıyor...'}
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight text-white drop-shadow-lg">
            101 <span className="text-amber-400">OKEY</span>
          </h1>
          <p className="text-sm text-emerald-100/80 max-w-md mx-auto">
            Arkadaşlarınla gerçek kurallarla online oyna. Katlamalı, eşli, elden bitme, okey takası ve canlı sesli sohbet.
          </p>
        </div>

        {/* Main Card */}
        <div className="bg-black/40 border border-white/15 rounded-3xl p-5 sm:p-6 shadow-2xl backdrop-blur-md space-y-5">
          {/* Name Input */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-emerald-200/80 mb-1.5">
              Oyuncu Adın
            </label>
            <input
              type="text"
              maxLength={18}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Örn: Berzan"
              className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/15 text-white placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-400 font-semibold"
            />
          </div>

          {/* Tabs */}
          <div className="grid grid-cols-2 p-1 rounded-xl bg-black/40 border border-white/10">
            <button
              type="button"
              onClick={() => {
                setModeTab('create');
                setError(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                modeTab === 'create' ? 'bg-amber-500 text-stone-950 shadow' : 'text-stone-300 hover:text-white'
              }`}
            >
              Yeni Masa Kur
            </button>
            <button
              type="button"
              onClick={() => {
                setModeTab('join');
                setError(null);
              }}
              className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                modeTab === 'join' ? 'bg-amber-500 text-stone-950 shadow' : 'text-stone-300 hover:text-white'
              }`}
            >
              Odaya Katıl
            </button>
          </div>

          {modeTab === 'create' ? (
            <div className="space-y-4">
              <SettingsFields
                settings={draftSettings}
                disabled={false}
                onChange={(patch) => setDraftSettings((prev) => ({ ...prev, ...patch }))}
              />
              <button
                type="button"
                onClick={handleCreate}
                disabled={!connected || busy}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 disabled:opacity-50 text-stone-950 font-display font-black text-base shadow-xl transition cursor-pointer"
              >
                {busy ? 'Masa Kuruluyor...' : 'Masa Oluştur'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-emerald-200/80 mb-1.5">
                  Oda Kodu
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Örn: A7K3M9"
                  className="w-full px-4 py-3 rounded-xl bg-white/10 border border-white/15 text-amber-300 placeholder-stone-500 focus:outline-none focus:ring-2 focus:ring-amber-400 font-display font-black tracking-[0.25em] text-center text-xl uppercase"
                />
              </div>
              <button
                type="button"
                onClick={handleJoin}
                disabled={!connected || busy}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 disabled:opacity-50 text-white font-display font-black text-base shadow-xl transition cursor-pointer"
              >
                {busy ? 'Katılınıyor...' : 'Odaya Katıl'}
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-medium text-center">
              {error}
            </div>
          )}
        </div>

        {/* Footer Rules Button */}
        <div className="text-center">
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200/80 hover:text-amber-300 transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" /> 101 Okey Kuralları & Cezalar
          </button>
        </div>
      </div>
    </div>
  );
}

function SettingsFields({
  settings,
  disabled,
  onChange,
}: {
  settings: RoomSettings;
  disabled: boolean;
  onChange: (patch: Partial<RoomSettings>) => void;
}) {
  return (
    <div className="space-y-3 text-xs">
      {/* Mode */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-stone-300 font-medium">Oyun Modu</span>
        <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10">
          {(['single', 'pairs'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ mode: m })}
              className={`px-3 py-1 rounded-md font-bold transition cursor-pointer disabled:cursor-default ${
                settings.mode === m ? 'bg-emerald-600 text-white' : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {m === 'single' ? 'Tekli' : 'Eşli'}
            </button>
          ))}
        </div>
      </div>

      {/* Katlamalı */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-stone-300 font-medium">Katlamalı</span>
        <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10">
          {[true, false].map((val) => (
            <button
              key={String(val)}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ katlamali: val })}
              className={`px-3 py-1 rounded-md font-bold transition cursor-pointer disabled:cursor-default ${
                settings.katlamali === val ? 'bg-amber-500 text-stone-950' : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {val ? 'Açık' : 'Kapalı'}
            </button>
          ))}
        </div>
      </div>

      {/* İşlek Penalty */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-stone-300 font-medium">İşlek Taş Cezası (+101)</span>
        <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10">
          {[true, false].map((val) => (
            <button
              key={String(val)}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ islekPenalty: val })}
              className={`px-3 py-1 rounded-md font-bold transition cursor-pointer disabled:cursor-default ${
                settings.islekPenalty === val ? 'bg-rose-500 text-white' : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {val ? 'Açık' : 'Kapalı'}
            </button>
          ))}
        </div>
      </div>

      {/* Total Rounds */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-stone-300 font-medium">El Sayısı</span>
        <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10">
          {([1, 3, 5, 7, 11] as const).map((r) => (
            <button
              key={r}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ totalRounds: r })}
              className={`px-2 py-1 rounded-md font-bold transition cursor-pointer disabled:cursor-default ${
                settings.totalRounds === r ? 'bg-emerald-600 text-white' : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Turn timer */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-stone-300 font-medium">Süre Limiti</span>
        <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10">
          {([0, 45, 60, 90] as const).map((sec) => (
            <button
              key={sec}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ turnTimeSeconds: sec })}
              className={`px-2 py-1 rounded-md font-bold transition cursor-pointer disabled:cursor-default ${
                settings.turnTimeSeconds === sec ? 'bg-emerald-600 text-white' : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {sec === 0 ? 'Sınırsız' : `${sec}s`}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
