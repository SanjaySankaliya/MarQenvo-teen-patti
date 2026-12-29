import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { io as createClient } from 'socket.io-client';
import { io, rooms, server } from '../server/index.js';

const clients = [];

function connectClient() {
  const socket = createClient(`http://127.0.0.1:${server.address().port}`, {
    autoConnect: false,
    transports: ['websocket'],
  });
  clients.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
    socket.connect();
  });
}

function emitAck(socket, event, payload = {}) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function nextState(socket, predicate = () => true) {
  return new Promise((resolve) => {
    const handler = (state) => {
      if (!predicate(state)) return;
      socket.off('gameState', handler);
      resolve(state);
    };
    socket.on('gameState', handler);
  });
}

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  clients.forEach((socket) => socket.disconnect());
  await new Promise((resolve) => io.close(resolve));
  rooms.clear();
});

test('Socket.IO room creation, joining, private cards, and action authorization work', async () => {
  const host = await connectClient();
  const guest = await connectClient();
  assert.equal((await emitAck(host, 'createRoom', null)).error, 'Enter a player name');
  const created = await emitAck(host, 'createRoom', { name: 'Host' });
  assert.equal(created.ok, true);
  assert.equal((await emitAck(host, 'joinRoom', { name: 'Duplicate', roomId: created.roomId })).error, 'You are already in a room');

  const guestState = nextState(guest);
  assert.equal((await emitAck(guest, 'joinRoom', null)).error, 'Enter a player name');
  const joined = await emitAck(guest, 'joinRoom', { name: 'Guest', roomId: created.roomId });
  assert.equal(joined.ok, true);
  assert.equal((await guestState).players.length, 2);

  const hostState = nextState(host, (gameState) => gameState.phase === 'playing');
  assert.deepEqual(await emitAck(host, 'startGame'), { ok: true });
  const state = await hostState;
  assert.equal(state.phase, 'playing');
  assert.ok(state.players.find((player) => player.id === created.playerId).cards[0].rank);

  const guestPrivateState = nextState(guest);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const unauthorized = await emitAck(guest, 'playerAction', { action: 'blind' });
  assert.equal(unauthorized.error, 'Wait for your turn');
  assert.deepEqual((await guestPrivateState).players.find((player) => player.id === created.playerId).cards, [null, null, null]);
});

test('rooms accept up to six players and reject a seventh', async () => {
  const host = await connectClient();
  const created = await emitAck(host, 'createRoom', { name: 'Host' });
  const guests = [];
  for (let index = 0; index < 5; index += 1) {
    const guest = await connectClient();
    guests.push(guest);
    assert.equal((await emitAck(guest, 'joinRoom', {
      name: `Guest ${index + 1}`,
      roomId: created.roomId,
    })).ok, true);
  }
  const extra = await connectClient();
  assert.equal((await emitAck(extra, 'joinRoom', {
    name: 'Too many',
    roomId: created.roomId,
  })).error, 'Room is full (maximum 6 players)');
});
