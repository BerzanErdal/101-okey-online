import { Socket } from 'socket.io';
import { ClientToServerEvents, ServerToClientEvents } from '../shared/types.js';
import { Room, RoomManager } from './roomManager.js';
import { TypedIO } from './gameController.js';

export function emitVoicePeers(io: TypedIO, room: Room) {
  const peers = Array.from(room.voicePeers.values());
  io.to(room.code).emit('voice:peers', peers);
}

export function registerVoiceHandlers(
  io: TypedIO,
  socket: Socket<ClientToServerEvents, ServerToClientEvents>,
  roomManager: RoomManager
) {
  socket.on('voice:join', () => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const { room, seat } = bind;
    room.voicePeers.set(seat, { seat, muted: false, deafened: false, joined: true });
    emitVoicePeers(io, room);
  });

  socket.on('voice:leave', () => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const { room, seat } = bind;
    room.voicePeers.delete(seat);
    io.to(room.code).emit('voice:peerLeft', { seat });
    emitVoicePeers(io, room);
  });

  socket.on('voice:state', ({ muted, deafened }) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const { room, seat } = bind;
    const existing = room.voicePeers.get(seat);
    if (!existing) return;
    room.voicePeers.set(seat, { seat, muted: Boolean(muted), deafened: Boolean(deafened), joined: true });
    emitVoicePeers(io, room);
  });

  socket.on('voice:offer', ({ targetSeat, sdp }) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const target = bind.room.players[targetSeat];
    if (!target || !target.socketId || target.isBot) return;
    io.to(target.socketId).emit('voice:offer', { fromSeat: bind.seat, sdp });
  });

  socket.on('voice:answer', ({ targetSeat, sdp }) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const target = bind.room.players[targetSeat];
    if (!target || !target.socketId || target.isBot) return;
    io.to(target.socketId).emit('voice:answer', { fromSeat: bind.seat, sdp });
  });

  socket.on('voice:ice', ({ targetSeat, candidate }) => {
    const bind = roomManager.getBindingBySocket(socket.id);
    if (!bind) return;
    const target = bind.room.players[targetSeat];
    if (!target || !target.socketId || target.isBot) return;
    io.to(target.socketId).emit('voice:ice', { fromSeat: bind.seat, candidate });
  });
}
