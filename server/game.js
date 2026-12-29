import { randomInt, randomUUID } from 'node:crypto';

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const MAX_PLAYERS = 6;
export const STARTING_CHIPS = 1000;
export const BOOT = 10;

export function createDeck() {
  const deck = SUITS.flatMap((suit) => RANKS.map((rank) => ({ suit, rank })));
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [deck[index], deck[swapIndex]] = [deck[swapIndex], deck[index]];
  }
  return deck;
}

function isSequence(values) {
  if (values[0] - values[1] === 1 && values[1] - values[2] === 1) return true;
  return values.join(',') === '14,3,2' || values.join(',') === '14,13,12';
}

export function evaluateHand(cards) {
  const values = cards.map(({ rank }) => rank).sort((a, b) => b - a);
  const counts = new Map();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = new Set(cards.map(({ suit }) => suit)).size === 1;
  const sequence = isSequence(values);
  const high = values.join(',') === '14,13,12'
    ? 14
    : values.join(',') === '14,3,2' ? 13 : values[0] - 1;

  if (groups[0][1] === 3) return { category: 6, tie: [values[0]] };
  if (sequence && flush) return { category: 5, tie: [high] };
  if (sequence) return { category: 4, tie: [high] };
  if (flush) return { category: 3, tie: values };
  if (groups[0][1] === 2) {
    return {
      category: 2,
      tie: [groups[0][0], ...values.filter((value) => value !== groups[0][0])],
    };
  }
  return { category: 1, tie: values };
}

export function compareHands(left, right) {
  const a = Array.isArray(left) ? evaluateHand(left) : left;
  const b = Array.isArray(right) ? evaluateHand(right) : right;
  if (a.category !== b.category) return a.category - b.category;
  for (let index = 0; index < Math.max(a.tie.length, b.tie.length); index += 1) {
    const difference = (a.tie[index] ?? 0) - (b.tie[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

const HAND_NAMES = ['High Card', 'Pair', 'Color', 'Sequence', 'Pure Sequence', 'Trail'];

export function createRoom(id, host) {
  return {
    id,
    hostId: host.id,
    phase: 'waiting',
    players: [host],
    pot: 0,
    currentTurn: null,
    actedIds: new Set(),
    message: 'Waiting for players',
    winnerIds: [],
    handName: null,
  };
}

export function publicState(room, viewerId) {
  return {
    roomId: room.id,
    hostId: room.hostId,
    phase: room.phase,
    pot: room.pot,
    currentTurn: room.currentTurn,
    message: room.message,
    winnerIds: room.winnerIds,
    handName: room.handName,
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      chips: player.chips,
      bet: player.bet,
      seen: player.seen,
      folded: player.folded,
      connected: player.connected,
      cards: player.id === viewerId || player.folded || room.phase === 'settled'
        ? player.cards
        : [null, null, null],
    })),
  };
}

function eligiblePlayers(room) {
  return room.players.filter((player) => !player.folded);
}

function nextTurn(room, fromId) {
  const from = room.players.findIndex((player) => player.id === fromId);
  for (let offset = 1; offset <= room.players.length; offset += 1) {
    const player = room.players[(from + offset + room.players.length) % room.players.length];
    if (!player.folded && player.connected) return player.id;
  }
  return null;
}

function settleFold(room) {
  const survivors = eligiblePlayers(room);
  if (survivors.length !== 1) return false;
  survivors[0].chips += room.pot;
  room.pot = 0;
  room.winnerIds = [survivors[0].id];
  room.handName = 'Last player standing';
  room.phase = 'settled';
  room.currentTurn = null;
  room.message = `${survivors[0].name} wins the pot`;
  return true;
}

function settleShowdown(room) {
  const players = eligiblePlayers(room);
  if (!players.length) return;
  const best = players.reduce((winner, player) =>
    compareHands(player.cards, winner.cards) > 0 ? player : winner);
  const winners = players.filter((player) => compareHands(player.cards, best.cards) === 0);
  const share = Math.floor(room.pot / winners.length);
  winners.forEach((player) => { player.chips += share; });
  winners[0].chips += room.pot - (share * winners.length);
  room.winnerIds = winners.map((player) => player.id);
  room.handName = HAND_NAMES[evaluateHand(best.cards).category - 1];
  room.phase = 'settled';
  room.currentTurn = null;
  room.message = `${winners.map((player) => player.name).join(', ')} wins`;
  room.pot = 0;
}

export function startRound(room) {
  if (room.phase === 'playing') return { error: 'Round is already in progress' };
  const ready = room.players.filter((player) => player.connected && player.chips >= BOOT);
  if (ready.length < 2) return { error: 'At least 2 connected players with chips are required' };
  room.players = ready;
  room.hostId = room.players.some((player) => player.id === room.hostId)
    ? room.hostId
    : room.players[0].id;
  const deck = createDeck();
  room.pot = 0;
  room.winnerIds = [];
  room.handName = null;
  room.actedIds.clear();
  room.players.forEach((player) => {
    player.cards = deck.splice(0, 3);
    player.bet = BOOT;
    player.chips -= BOOT;
    player.seen = false;
    player.folded = false;
    room.pot += BOOT;
  });
  room.phase = 'playing';
  room.currentTurn = room.players[0].id;
  room.message = 'Cards dealt - first player acts blind or sees cards';
  return {};
}

export function markSeen(room, playerId) {
  const player = room.players.find((item) => item.id === playerId);
  if (room.phase !== 'playing' || !player || player.folded) return { error: 'Cards cannot be seen now' };
  player.seen = true;
  return {};
}

export function performAction(room, playerId, action) {
  const player = room.players.find((item) => item.id === playerId);
  if (room.phase !== 'playing') return { error: 'Round is not active' };
  if (!player || player.folded || !player.connected) return { error: 'Player is not active' };
  if (room.currentTurn !== playerId) return { error: 'Wait for your turn' };
  if (!['blind', 'chaal', 'pack', 'show'].includes(action)) return { error: 'Invalid action' };

  if (action === 'pack') {
    player.folded = true;
  } else if (action === 'show') {
    if (eligiblePlayers(room).length !== 2) return { error: 'Show is only available with 2 players left' };
    const fee = player.seen ? BOOT * 2 : BOOT;
    if (player.chips < fee) return { error: 'Not enough virtual coins to show' };
    player.chips -= fee;
    player.bet += fee;
    room.pot += fee;
    settleShowdown(room);
    return {};
  } else {
    if (action === 'blind' && player.seen) return { error: 'You have seen your cards; play chaal' };
    if (action === 'chaal' && !player.seen) return { error: 'See your cards before playing chaal' };
    const amount = action === 'blind' ? BOOT : BOOT * 2;
    if (player.chips < amount) return { error: 'Not enough virtual coins' };
    player.chips -= amount;
    player.bet += amount;
    room.pot += amount;
    room.lastAction = action;
  }

  room.actedIds.add(playerId);
  if (settleFold(room)) return {};
  const active = eligiblePlayers(room);
  if (active.every((activePlayer) => room.actedIds.has(activePlayer.id))) {
    room.actedIds.clear();
    room.message = 'Betting round complete - next player may act';
  }
  const next = nextTurn(room, playerId);
  if (!next) return { error: 'No connected players remain' };
  room.currentTurn = next;
  room.message = action === 'pack' ? `${player.name} packed` : `${player.name} played ${action}`;
  return {};
}

export function newPlayer(name, socketId) {
  return {
    id: randomUUID(),
    socketId,
    name: String(name).trim().slice(0, 20),
    chips: STARTING_CHIPS,
    bet: 0,
    cards: [],
    seen: false,
    folded: false,
    connected: true,
  };
}

export function createRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = randomInt(100000, 1000000).toString();
    if (!existingRooms.has(code)) return code;
  }
  throw new Error('Unable to allocate a unique room code');
}

export function removePlayer(room, playerId) {
  const oldPlayers = room.players;
  const removedIndex = oldPlayers.findIndex((player) => player.id === playerId);
  if (removedIndex < 0) return;
  const wasCurrentTurn = room.currentTurn === playerId;
  room.players = oldPlayers.filter((player) => player.id !== playerId);
  room.actedIds.delete(playerId);
  if (room.hostId === playerId && room.players.length) room.hostId = room.players[0].id;
  if (!room.players.length) {
    room.phase = 'closed';
    return;
  }
  if (room.phase === 'playing') {
    if (wasCurrentTurn) {
      const previousIndex = removedIndex === 0 ? room.players.length - 1 : removedIndex - 1;
      room.currentTurn = nextTurn(room, room.players[previousIndex]?.id);
    }
    if (!settleFold(room) && eligiblePlayers(room).every((player) => room.actedIds.has(player.id))) room.actedIds.clear();
  }
}
