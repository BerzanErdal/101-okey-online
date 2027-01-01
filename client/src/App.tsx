import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage, ClientGameState, GameActionResult, GameEvent, RoomSettings } from '@shared/types';
import { getOrCreatePlayerToken, useSocket } from './hooks/useSocket';
import { useVoiceChat } from './hooks/useVoiceChat';
import { soundFX } from './utils/sound';
import { Lobby } from './components/Lobby';
import { GameTable } from './components/GameTable';
import { ScoreboardModal } from './components/ScoreboardModal';
import { RoundEndModal } from './components/RoundEndModal';
import { RulesModal } from './components/RulesModal';
import { ChatDrawer } from './components/ChatDrawer';

export default function App() {
  const { socket, connected } = useSocket();
  const [gameState, setGameState] = useState<ClientGameState | null>(null);
  const [toasts, setToasts] = useState<GameEvent[]>([]);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [sfxMuted, setSfxMuted] = useState(false);

  const prevTurnRef = useRef<{ seat: number; phase: string } | null>(null);
  const showChatRef = useRef(false);
  showChatRef.current = showChat;

  const voice = useVoiceChat(socket, gameState?.mySeat ?? null);

  const pushToast = useCallback((ev: GameEvent) => {
    setToasts((prev) => [...prev.slice(-3), ev]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== ev.id));
    }, 3600);
  }, []);

  const showError = useCallback(
    (msg: string) => {
      soundFX.penalty();
      pushToast({
        id: `err-${Date.now()}-${Math.random()}`,
        type: 'penalty',
        message: msg,
        timestamp: Date.now(),
      });
    },
    [pushToast]
  );

  // Sync socket events
  useEffect(() => {
    if (!socket) return;

    const onState = (state: ClientGameState) => {
      setGameState(state);
      setChatMessages(state.chatMessages);

      // Update URL with room code for easy sharing
      const url = new URL(window.location.href);
      if (url.searchParams.get('room') !== state.roomCode) {
        url.searchParams.set('room', state.roomCode);
        window.history.replaceState({}, '', url.toString());
      }

      // Notify when it becomes my turn
      if (state.phase === 'playing') {
        const prev = prevTurnRef.current;
        if (
          state.currentTurnSeat === state.mySeat &&
          (!prev || prev.seat !== state.mySeat)
        ) {
          soundFX.turnAlert();
        }
        prevTurnRef.current = { seat: state.currentTurnSeat, phase: state.turnPhase };
      } else {
        prevTurnRef.current = null;
      }
    };

    const onEvent = (ev: GameEvent) => {
      pushToast(ev);
      if (ev.type === 'penalty') soundFX.penalty();
      else if (ev.type === 'open' || ev.type === 'swap') soundFX.meldOpen();
      else if (ev.type === 'finish') soundFX.roundEnd();
    };

    const onChat = (msg: ChatMessage) => {
      setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-99), msg]));
      if (!showChatRef.current && !msg.isSystem) {
        setUnreadChat((c) => c + 1);
      }
    };

    socket.on('game:state', onState);
    socket.on('game:event', onEvent);
    socket.on('chat:message', onChat);

    return () => {
      socket.off('game:state', onState);
      socket.off('game:event', onEvent);
      socket.off('chat:message', onChat);
    };
  }, [socket, pushToast]);

  // Auto-reconnect on page refresh if room code is stored
  const autoJoinedRef = useRef(false);
  useEffect(() => {
    if (!socket || !connected || gameState || autoJoinedRef.current) return;
    const savedRoom = new URLSearchParams(window.location.search).get('room') || sessionStorage.getItem('okey101_last_room');
    const savedName = localStorage.getItem('okey101_player_name');
    if (savedRoom && savedName && sessionStorage.getItem('okey101_last_room') === savedRoom.toUpperCase()) {
      autoJoinedRef.current = true;
      socket.emit(
        'room:join',
        { roomCode: savedRoom.toUpperCase(), name: savedName, playerToken: getOrCreatePlayerToken() },
        (res) => {
          if (!res.ok) {
            sessionStorage.removeItem('okey101_last_room');
          }
        }
      );
    }
  }, [socket, connected, gameState]);

  const handleCreateRoom = (name: string, settings: RoomSettings): Promise<string | null> =>
    new Promise((resolve) => {
      if (!socket) return resolve('Sunucuya bağlanılamadı.');
      socket.emit('room:create', { name, playerToken: getOrCreatePlayerToken(), settings }, (res) => {
        if (res.ok && res.roomCode) {
          sessionStorage.setItem('okey101_last_room', res.roomCode);
          resolve(null);
        } else {
          resolve(res.error || 'Oda oluşturulamadı.');
        }
      });
    });

  const handleJoinRoom = (roomCode: string, name: string): Promise<string | null> =>
    new Promise((resolve) => {
      if (!socket) return resolve('Sunucuya bağlanılamadı.');
      socket.emit('room:join', { roomCode, name, playerToken: getOrCreatePlayerToken() }, (res) => {
        if (res.ok && res.roomCode) {
          sessionStorage.setItem('okey101_last_room', res.roomCode);
          resolve(null);
        } else {
          resolve(res.error || 'Odaya katılınamadı.');
        }
      });
    });

  const handleLeaveRoom = () => {
    if (voice.joined) voice.leaveVoice();
    socket?.emit('room:leave');
    sessionStorage.removeItem('okey101_last_room');
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
    setGameState(null);
    setShowScoreboard(false);
    setShowChat(false);
    setUnreadChat(0);
  };

  const handleActionResult = (res?: GameActionResult) => {
    if (res && !res.ok && res.error) showError(res.error);
  };

  const toggleSfx = () => {
    setSfxMuted((m) => {
      soundFX.muted = !m;
      return !m;
    });
  };

  if (!gameState || gameState.phase === 'lobby') {
    return (
      <>
        <Lobby
          gameState={gameState}
          connected={connected}
          voice={voice}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onUpdateSettings={(s) => socket?.emit('room:updateSettings', s, handleActionResult)}
          onAddBot={(seat) => socket?.emit('room:addBot', { seat }, handleActionResult)}
          onRemoveBot={(seat) => socket?.emit('room:removeBot', { seat }, handleActionResult)}
          onSwapSeat={(targetSeat) => socket?.emit('room:swapSeat', { targetSeat }, handleActionResult)}
          onStartGame={() => socket?.emit('room:startGame', handleActionResult)}
          onOpenRules={() => setShowRules(true)}
        />
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      </>
    );
  }

  return (
    <>
      <GameTable
        gameState={gameState}
        voice={voice}
        toasts={toasts}
        sfxMuted={sfxMuted}
        onToggleSfx={toggleSfx}
        onDrawDeck={() => {
          soundFX.tileClick();
          socket?.emit('game:drawDeck', handleActionResult);
        }}
        onDrawDiscard={() => {
          soundFX.tileClick();
          socket?.emit('game:drawDiscard', handleActionResult);
        }}
        onOpenNormal={(groups) => socket?.emit('game:openNormal', { groups }, handleActionResult)}
        onOpenPairs={(groups) => socket?.emit('game:openPairs', { groups }, handleActionResult)}
        onAddMeld={(tileIds) => {
          soundFX.meldOpen();
          socket?.emit('game:addMeld', { tileIds }, handleActionResult);
        }}
        onAddPair={(tileIds) => {
          soundFX.meldOpen();
          socket?.emit('game:addPair', { tileIds }, handleActionResult);
        }}
        onIsleme={(meldId, tileId) => {
          soundFX.tileClick();
          socket?.emit('game:isleme', { meldId, tileId }, handleActionResult);
        }}
        onSwapOkey={(meldId, tileId) => socket?.emit('game:swapOkey', { meldId, tileId }, handleActionResult)}
        onDiscard={(tileId) => {
          soundFX.tileDiscard();
          socket?.emit('game:discard', { tileId }, handleActionResult);
        }}
        onUndo={() => {
          soundFX.tileClick();
          socket?.emit('game:undo', handleActionResult);
        }}
        onOpenScoreboard={() => setShowScoreboard(true)}
        onOpenRules={() => setShowRules(true)}
        onToggleChat={() => {
          setShowChat((v) => !v);
          setUnreadChat(0);
        }}
        unreadChat={unreadChat}
        onLeaveRoom={handleLeaveRoom}
      />

      {showScoreboard && <ScoreboardModal gameState={gameState} onClose={() => setShowScoreboard(false)} />}
      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {showChat && (
        <ChatDrawer
          messages={chatMessages}
          mySeat={gameState.mySeat}
          onSend={(text) => socket?.emit('chat:send', { text })}
          onClose={() => setShowChat(false)}
        />
      )}
      {(gameState.phase === 'round_end' || gameState.phase === 'game_end') && (
        <RoundEndModal
          gameState={gameState}
          onNextRound={() => socket?.emit('room:nextRound', handleActionResult)}
          onRestartGame={() => socket?.emit('room:restartGame', handleActionResult)}
          onLeaveRoom={handleLeaveRoom}
        />
      )}
    </>
  );
}
