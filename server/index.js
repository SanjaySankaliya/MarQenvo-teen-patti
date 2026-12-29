import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import {
  createRoom,
  createRoomCode,
  markSeen,
  newPlayer,
  performAction,
  publicState,
  removePlayer,
  startRound,
  MAX_PLAYERS,
} from './game.js';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 10_000,
  pingInterval: 25_000,
  pingTimeout: 20_000,
});
const rooms = new Map();
const socketRooms = new Map();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(__dirname, '../dist');

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));
app.use(express.static(dist));
app.use((req, res, next) => {
  if (req.method === 'GET' && req.accepts('html')) return res.sendFile(path.join(dist, 'index.html'));
  return next();
});

function acknowledge(ack, result) {
  if (typeof ack === 'function') ack(result);
}

function sendRoomState(room) {
  room.players.forEach((player) => {
    const socket = io.sockets.sockets.get(player.socketId);
    if (socket?.connected) socket.emit('gameState', publicState(room, player.id));
  });
}

function enterRoom(socket, room, name, ack) {
  if (room.phase === 'playing') {
    acknowledge(ack, { error: 'Game is already in progress' });
    return;
  }
  if (room.players.length >= MAX_PLAYERS) {
    acknowledge(ack, { error: 'Room is full (maximum 6 players)' });
    return;
  }
  const player = newPlayer(name, socket.id);
  room.players.push(player);
  socket.join(room.id);
  socketRooms.set(socket.id, { roomId: room.id, playerId: player.id });
  acknowledge(ack, { ok: true, roomId: room.id, playerId: player.id });
  sendRoomState(room);
}

function leaveRoom(socket) {
  const membership = socketRooms.get(socket.id);
  if (!membership) return;
  socketRooms.delete(socket.id);
  const room = rooms.get(membership.roomId);
  if (!room) return;
  removePlayer(room, membership.playerId);
  if (room.phase === 'closed') rooms.delete(room.id);
  else sendRoomState(room);
}

io.on('connection', (socket) => {
  socket.on('createRoom', (payload = {}, ack) => {
    if (socketRooms.has(socket.id)) return acknowledge(ack, { error: 'You are already in a room' });
    const name = typeof payload?.name === 'string' ? payload.name.trim().slice(0, 20) : '';
    if (!name) return acknowledge(ack, { error: 'Enter a player name' });
    if (rooms.size >= 1000) return acknowledge(ack, { error: 'Room limit reached; try later' });
    const code = createRoomCode(rooms);
    const host = newPlayer(name, socket.id);
    const room = createRoom(code, host);
    rooms.set(code, room);
    socket.join(code);
    socketRooms.set(socket.id, { roomId: code, playerId: host.id });
    acknowledge(ack, { ok: true, roomId: code, playerId: host.id });
    sendRoomState(room);
  });

  socket.on('joinRoom', (payload = {}, ack) => {
    if (socketRooms.has(socket.id)) return acknowledge(ack, { error: 'You are already in a room' });
    const name = typeof payload?.name === 'string' ? payload.name.trim().slice(0, 20) : '';
    const roomId = typeof payload?.roomId === 'string' ? payload.roomId.trim().toUpperCase() : '';
    if (!name) return acknowledge(ack, { error: 'Enter a player name' });
    if (!/^\d{6}$/.test(roomId)) return acknowledge(ack, { error: 'Enter a valid 6-digit room code' });
    const room = rooms.get(roomId);
    if (!room) return acknowledge(ack, { error: 'Room not found' });
    enterRoom(socket, room, name, ack);
  });

  socket.on('startGame', (_payload, ack) => {
    const membership = socketRooms.get(socket.id);
    const room = membership && rooms.get(membership.roomId);
    if (!room) return acknowledge(ack, { error: 'Join a room first' });
    if (room.hostId !== membership.playerId) return acknowledge(ack, { error: 'Only the host can start the game' });
    const previousPlayers = new Map(room.players.map((player) => [player.id, player.socketId]));
    const result = startRound(room);
    acknowledge(ack, result.error ? result : { ok: true });
    if (!result.error) {
      room.players.forEach((player) => previousPlayers.delete(player.id));
      previousPlayers.forEach((socketId) => {
        const eliminated = io.sockets.sockets.get(socketId);
        if (eliminated) {
          eliminated.emit('removedFromRoom', { message: 'Not enough virtual coins to join this round.' });
          socketRooms.delete(eliminated.id);
          eliminated.leave(room.id);
        }
      });
    }
    sendRoomState(room);
  });

  socket.on('seeCards', (_payload, ack) => {
    const membership = socketRooms.get(socket.id);
    const room = membership && rooms.get(membership.roomId);
    if (!room) return acknowledge(ack, { error: 'Join a room first' });
    const result = markSeen(room, membership.playerId);
    acknowledge(ack, result.error ? result : { ok: true });
    sendRoomState(room);
  });

  socket.on('playerAction', (payload = {}, ack) => {
    const membership = socketRooms.get(socket.id);
    const room = membership && rooms.get(membership.roomId);
    if (!room) return acknowledge(ack, { error: 'Join a room first' });
    const result = performAction(room, membership.playerId, payload?.action);
    acknowledge(ack, result.error ? result : { ok: true });
    sendRoomState(room);
  });

  socket.on('disconnect', () => leaveRoom(socket));
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3001;
  server.listen(port, '0.0.0.0', () => {
    console.log(`MarQenvo Teen Patti listening on http://0.0.0.0:${port}`);
  });
}

export { app, io, rooms, server };
