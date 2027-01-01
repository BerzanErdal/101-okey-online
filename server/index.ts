import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import cors from 'cors';
import { Server } from 'socket.io';
import { ClientToServerEvents, ServerToClientEvents } from '../shared/types.js';
import { RoomManager } from './roomManager.js';
import { GameController } from './gameController.js';
import { emitVoicePeers, registerVoiceHandlers } from './voiceSignaling.js';

const PORT = Number(process.env.PORT || 3001);
const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: '101-okey-online', time: new Date().toISOString() });
});

// Serve built Vite client in production
const clientDist = path.resolve(process.cwd(), 'dist', 'client');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const server = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
  },
  pingTimeout: 20000,
  pingInterval: 10000,
});

const roomManager = new RoomManager();
const controller = new GameController(io, roomManager);

// Periodic stale room cleanup
setInterval(() => roomManager.cleanupStaleRooms(), 5 * 60 * 1000);

io.on('connection', (socket) => {
  registerVoiceHandlers(io, socket, roomManager);

  socket.on('room:create', (payload, cb) => {
    try {
      const room = roomManager.createRoom(
        payload?.name || 'Oyuncu',
        payload?.playerToken || socket.id,
        socket.id,
        payload?.settings
      );
      socket.join(room.code);
      controller.emitState(room);
      cb?.({ ok: true, roomCode: room.code });
    } catch (err) {
      cb?.({ ok: false, error: 'Oda oluşturulamadı.' });
    }
  });

  socket.on('room:join', (payload, cb) => {
    const res = roomManager.joinRoom(
      (payload?.roomCode || '').trim().toUpperCase(),
      payload?.name || 'Oyuncu',
      payload?.playerToken || socket.id,
      socket.id
    );
    if (!res.ok) {
      cb?.({ ok: false, error: res.error });
      return;
    }
    socket.join(res.room.code);
    controller.emitState(res.room);
    emitVoicePeers(io, res.room);
    if (res.reconnected) {
      controller.emitEvent(res.room, {
        type: 'info',
        seat: res.seat,
        message: `${res.room.players[res.seat]?.name} yeniden bağlandı.`,
      });
    } else {
      controller.emitSystemChat(res.room, `${res.room.players[res.seat]?.name} odaya katıldı.`);
    }
    cb?.({ ok: true, roomCode: res.room.code });
  });

  socket.on('room:leave', () => {
    const res = roomManager.leaveRoomExplicitly(socket.id);
    if (!res) return;
    socket.leave(res.room.code);
    if (!res.deleted) {
      controller.emitState(res.room);
      emitVoicePeers(io, res.room);
    }
  });

  socket.on('room:updateSettings', (settings, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind || !bind.player.isHost) {
      cb?.({ ok: false, error: 'Sadece oda kurucusu ayarları değiştirebilir.' });
      return;
    }
    if (bind.room.phase !== 'lobby') {
      cb?.({ ok: false, error: 'Oyun sırasında ayar değiştirilemez.' });
      return;
    }
    bind.room.settings = { ...bind.room.settings, ...settings };
    controller.emitState(bind.room);
    cb?.({ ok: true });
  });

  socket.on('room:addBot', ({ seat }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind || !bind.player.isHost) {
      cb?.({ ok: false, error: 'Sadece oda kurucusu bot ekleyebilir.' });
      return;
    }
    const res = roomManager.addBot(bind.room, seat);
    if (res.ok) controller.emitState(bind.room);
    cb?.(res);
  });

  socket.on('room:removeBot', ({ seat }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind || !bind.player.isHost) {
      cb?.({ ok: false, error: 'Sadece oda kurucusu bot çıkarabilir.' });
      return;
    }
    const res = roomManager.removeBot(bind.room, seat);
    if (res.ok) controller.emitState(bind.room);
    cb?.(res);
  });

  socket.on('room:swapSeat', ({ targetSeat }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) {
      cb?.({ ok: false, error: 'Odada değilsiniz.' });
      return;
    }
    const res = roomManager.swapSeat(bind.room, bind.seat, targetSeat);
    if (res.ok) controller.emitState(bind.room);
    cb?.(res);
  });

  socket.on('room:startGame', (cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind || !bind.player.isHost) {
      cb?.({ ok: false, error: 'Sadece oda kurucusu oyunu başlatabilir.' });
      return;
    }
    const res = controller.startNewGame(bind.room);
    cb?.(res);
  });

  socket.on('room:nextRound', (cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind || !bind.player.isHost) {
      cb?.({ ok: false, error: 'Sadece oda kurucusu yeni eli başlatabilir.' });
      return;
    }
    const res = controller.startNextRound(bind.room);
    cb?.(res);
  });

  socket.on('room:restartGame', (cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind || !bind.player.isHost) {
      cb?.({ ok: false, error: 'Sadece oda kurucusu oyunu sıfırlayabilir.' });
      return;
    }
    const res = controller.startNewGame(bind.room);
    cb?.(res);
  });

  // Gameplay actions
  socket.on('game:drawDeck', (cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.drawFromDeck(bind.room, bind.seat));
  });

  socket.on('game:drawDiscard', (cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.drawFromDiscard(bind.room, bind.seat));
  });

  socket.on('game:openNormal', ({ groups }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.openHand(bind.room, bind.seat, 'normal', groups));
  });

  socket.on('game:openPairs', ({ groups }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.openHand(bind.room, bind.seat, 'pairs', groups));
  });

  socket.on('game:addMeld', ({ tileIds }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.addMeldAfterOpen(bind.room, bind.seat, tileIds, false));
  });

  socket.on('game:addPair', ({ tileIds }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.addMeldAfterOpen(bind.room, bind.seat, tileIds, true));
  });

  socket.on('game:isleme', ({ meldId, tileId }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.islemeTile(bind.room, bind.seat, meldId, tileId));
  });

  socket.on('game:swapOkey', ({ meldId, tileId }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.swapOkey(bind.room, bind.seat, meldId, tileId));
  });

  socket.on('game:undo', (cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.undoTurn(bind.room, bind.seat));
  });

  socket.on('game:discard', ({ tileId }, cb) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return cb?.({ ok: false, error: 'Odada değilsiniz.' });
    cb?.(controller.discardTile(bind.room, bind.seat, tileId));
  });

  socket.on('chat:send', ({ text }) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const clean = (text || '').trim().slice(0, 240);
    if (!clean) return;
    const msg = {
      id: `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      seat: bind.seat,
      senderName: bind.player.name,
      text: clean,
      timestamp: Date.now(),
    };
    bind.room.chatMessages.push(msg);
    if (bind.room.chatMessages.length > 100) bind.room.chatMessages.shift();
    io.to(bind.room.code).emit('chat:message', msg);
  });

  socket.on('disconnect', () => {
    const info = roomManager.handleDisconnect(socket.id);
    if (!info) return;
    io.to(info.room.code).emit('voice:peerLeft', { seat: info.seat });
    emitVoicePeers(io, info.room);
    controller.emitState(info.room);
  });
});

server.listen(PORT, () => {
  console.log(`101 Okey server listening on http://localhost:${PORT}`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
