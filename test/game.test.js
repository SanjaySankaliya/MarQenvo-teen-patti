import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOT,
  compareHands,
  createDeck,
  createRoom,
  createRoomCode,
  evaluateHand,
  markSeen,
  newPlayer,
  performAction,
  publicState,
  startRound,
} from '../server/game.js';

function makeRoom(playerCount = 2) {
  const players = Array.from({ length: playerCount }, (_, index) => newPlayer(`Player ${index + 1}`, `socket-${index + 1}`));
  const room = createRoom('123456', players[0]);
  room.players.push(...players.slice(1));
  assert.deepEqual(startRound(room), {});
  return { room, players };
}

test('shuffled deck has all 52 unique cards', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((card) => `${card.rank}${card.suit}`)).size, 52);
});

test('Teen Patti hands compare in the correct order, including A-2-3', () => {
  const hand = (values, suits = ['♠', '♥', '♦']) => values.map((rank, index) => ({ rank, suit: suits[index] }));
  const trail = hand([7, 7, 7]);
  const pureSequence = hand([14, 13, 12], ['♣', '♣', '♣']);
  const sequence = hand([14, 3, 2]);
  const lowerSequence = hand([13, 12, 11]);
  const flush = hand([14, 10, 4], ['♥', '♥', '♥']);
  const pair = hand([9, 9, 2]);
  const high = hand([14, 10, 3]);

  assert.ok(compareHands(trail, pureSequence) > 0);
  assert.ok(compareHands(pureSequence, sequence) > 0);
  assert.ok(compareHands(sequence, lowerSequence) > 0);
  assert.ok(compareHands(lowerSequence, flush) > 0);
  assert.ok(compareHands(flush, pair) > 0);
  assert.ok(compareHands(pair, high) > 0);
  assert.equal(evaluateHand(sequence).category, 4);
});

test('players only receive other players cards after a settled hand', () => {
  const { room, players } = makeRoom();
  const firstView = publicState(room, players[0].id);
  assert.ok(firstView.players[0].cards[0].rank);
  assert.deepEqual(firstView.players[1].cards, [null, null, null]);
  assert.equal(room.pot, BOOT * players.length);
});

test('turn, seen-card, blind, chaal, and show rules are enforced server-side', () => {
  const { room, players } = makeRoom();
  const [first, second] = players;
  assert.equal(performAction(room, second.id, 'blind').error, 'Wait for your turn');
  assert.deepEqual(markSeen(room, first.id), {});
  assert.equal(performAction(room, first.id, 'blind').error, 'You have seen your cards; play chaal');
  assert.deepEqual(performAction(room, first.id, 'chaal'), {});
  assert.deepEqual(performAction(room, second.id, 'blind'), {});
  assert.equal(room.currentTurn, first.id);

  const totalBeforeShow = players.reduce((sum, player) => sum + player.chips, 0) + room.pot;
  assert.deepEqual(performAction(room, first.id, 'show'), {});
  assert.equal(room.phase, 'settled');
  assert.equal(room.pot, 0);
  assert.equal(players.reduce((sum, player) => sum + player.chips, 0), totalBeforeShow);
  assert.ok(publicState(room, first.id).players.every((player) => player.cards.every(Boolean)));
});

test('pack awards the pot to the last player and conserves chips', () => {
  const { room, players } = makeRoom();
  const [first, second] = players;
  assert.deepEqual(performAction(room, first.id, 'pack'), {});
  assert.equal(room.phase, 'settled');
  assert.deepEqual(room.winnerIds, [second.id]);
  assert.equal(second.chips, 1000 + BOOT);
  assert.equal(room.pot, 0);
});

test('show splits tied pots and gives any remainder to the first winner', () => {
  const { room, players } = makeRoom();
  players[1].cards = players[0].cards.map((card) => ({ ...card }));
  room.pot = 31;
  const totalBeforeShow = players.reduce((sum, player) => sum + player.chips, 0) + room.pot;

  assert.deepEqual(performAction(room, players[0].id, 'show'), {});
  assert.equal(room.winnerIds.length, 2);
  assert.equal(players[0].chips, 1000 - (BOOT * 2) + 21);
  assert.equal(players[1].chips, 1000 - BOOT + 20);
  assert.equal(players.reduce((sum, player) => sum + player.chips, 0), totalBeforeShow);
});

test('show is rejected unless exactly two players remain', () => {
  const { room, players } = makeRoom(3);
  assert.equal(performAction(room, players[0].id, 'show').error, 'Show is only available with 2 players left');
});

test('room codes are six digits and do not collide with existing rooms', () => {
  const existing = new Map([['123456', true]]);
  const code = createRoomCode(existing);
  assert.match(code, /^\d{6}$/);
  assert.notEqual(code, '123456');
});
