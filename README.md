# MarQenvo Teen Patti

A real-time virtual-coin Teen Patti multiplayer web app built with React, Node.js, Express, and Socket.IO.

## Features

- Create a room or join with its six-digit code (2–6 players)
- Real-time server-authoritative game state over Socket.IO
- Blind, chaal, pack, and show actions
- Virtual 1,000-chip starting balance
- Private cards, shuffled and dealt by the server
- Teen Patti hand ranking and pot settlement
- No real money, deposits, or withdrawals

Each player starts with 1,000 virtual coins. A hand begins with a 10-coin ante; blind actions add 10 coins, chaal actions add 20, and a show charges 10 coins (blind) or 20 coins (seen).

## Run locally

```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal (usually `http://localhost:5173`). Socket.IO traffic is proxied to the Node server on port 3001.

## Production

```bash
npm run build
npm start
```

The app runs on `http://localhost:3001` by default. Set `PORT` to change it.

## Tests

```bash
npm test
```

Room state and card details are kept on the server. Client actions cannot set balances, cards, or bet amounts; the server validates player membership, turn order, chips, and action eligibility.
