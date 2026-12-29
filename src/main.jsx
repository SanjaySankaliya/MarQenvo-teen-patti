import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import './styles.css';

function Card({ card }) {
  if (!card) return <div className="card back">M</div>;
  const labels = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  const red = card.suit === '♥' || card.suit === '♦';
  return (
    <div className={`card ${red ? 'red' : ''}`}>
      <strong>{labels[card.rank] || card.rank}</strong>
      <span>{card.suit}</span>
    </div>
  );
}

function App() {
  const [name, setName] = useState('');
  const [roomId, setRoomId] = useState('MAIN');
  const [joined, setJoined] = useState(false);
  const [playerId, setPlayerId] = useState('');
  const [game, setGame] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const socketRef = useRef(null);

  useEffect(() => {
    const socket = io({ autoConnect: false });
    socketRef.current = socket;
    socket.on('gameState', setGame);
    socket.on('removedFromRoom', ({ message }) => {
      setJoined(false);
      setGame(null);
      setError(message);
    });
    socket.on('connect_error', () => setError('Could not connect to the game server'));
    socket.on('disconnect', () => {
      setJoined(false);
      setGame(null);
      setError('Disconnected from the room. Join again to continue.');
    });
    return () => socket.disconnect();
  }, []);

  const enter = (event, eventName) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    const socket = socketRef.current;
    const joinRoom = () => socket.emit(eventName, {
      name: name.trim(),
      roomId: roomId.trim(),
    }, (result) => {
      setBusy(false);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setPlayerId(result.playerId);
      setRoomId(result.roomId);
      setJoined(true);
    });
    if (socket.connected) joinRoom();
    else {
      socket.connect();
      socket.once('connect', joinRoom);
      socket.once('connect_error', () => setBusy(false));
    }
  };

  const send = (eventName, payload = {}) => {
    socketRef.current?.emit(eventName, payload, (result) => {
      if (result?.error) setError(result.error);
      else setError('');
    });
  };
  const me = useMemo(() => game?.players.find((player) => player.id === playerId), [game, playerId]);
  const isMyTurn = game?.phase === 'playing' && game.currentTurn === playerId;
  const activeCount = game?.players.filter((player) => !player.folded).length || 0;

  if (!joined) {
    return (
      <main className="login-shell">
        <div className="brand">
          <span>MARQENVO</span>
          <h1>Teen Patti</h1>
          <p>Multiplayer · Virtual coins only</p>
        </div>
        <form className="join-card" onSubmit={(event) => enter(event, 'joinRoom')}>
          <label>Player name
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={20} placeholder="Enter name" />
          </label>
          <label>Room code to join
            <input value={roomId} onChange={(event) => setRoomId(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="6-digit code" />
          </label>
          {error && <div className="error">{error}</div>}
          <button type="submit" disabled={busy}>{busy ? 'Connecting…' : 'Join room'}</button>
          <div className="or-divider">or</div>
          <button className="create-room" type="button" disabled={busy} onClick={(event) => enter(event, 'createRoom')}>Create a room</button>
          <small className="virtual-note">No real money, deposits, or withdrawals.</small>
        </form>
      </main>
    );
  }

  return (
    <main className="table-shell">
      <header>
        <div><strong>MARQENVO</strong><span>Teen Patti</span></div>
        <div className="room-code">ROOM CODE <strong>{game?.roomId}</strong></div>
      </header>
      <section className="table">
        <div className="pot"><span>POT</span><strong>{game?.pot || 0}</strong></div>
        <div className="players">
          {game?.players.map((player) => (
            <article className={`player ${game.currentTurn === player.id ? 'active' : ''} ${player.id === playerId ? 'me' : ''}`} key={player.id}>
              <div className="avatar">{player.name.slice(0, 1).toUpperCase()}</div>
              <div className="player-info"><strong>{player.name}{player.id === game.hostId && ' · Host'}</strong><span>◉ {player.chips} coins</span></div>
              {player.folded && <small>PACKED</small>}
              <div className="hand">{player.cards.map((card, index) => (
                <Card key={index} card={player.id === playerId && !player.seen && game.phase === 'playing' ? null : card} />
              ))}</div>
            </article>
          ))}
        </div>
      </section>
      <footer>
        <div className="status">
          <strong>{isMyTurn ? 'Your turn' : game?.message}</strong>
          <span>{game?.message}{game?.handName ? ` · ${game.handName}` : ''}</span>
          {error && <span className="error">{error}</span>}
        </div>
        {game?.phase === 'waiting' && game.hostId === playerId && (
          <button className="primary" disabled={game.players.length < 2} onClick={() => send('startGame')}>Deal cards</button>
        )}
        {game?.phase === 'settled' && game.hostId === playerId && (
          <button className="primary" disabled={game.players.filter((player) => player.chips >= 10).length < 2} onClick={() => send('startGame')}>New round</button>
        )}
        {isMyTurn && (
          <div className="actions">
            {!me?.seen && <button onClick={() => send('seeCards')}>See cards</button>}
            {!me?.seen && <button className="primary" disabled={me?.chips < 10} onClick={() => send('playerAction', { action: 'blind' })}>Blind · 10</button>}
            {me?.seen && <button className="primary" disabled={me?.chips < 20} onClick={() => send('playerAction', { action: 'chaal' })}>Chaal · 20</button>}
            <button className="danger" onClick={() => send('playerAction', { action: 'pack' })}>Pack</button>
            {activeCount === 2 && <button disabled={me?.chips < (me?.seen ? 20 : 10)} onClick={() => send('playerAction', { action: 'show' })}>Show</button>}
          </div>
        )}
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
