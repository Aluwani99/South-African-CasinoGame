# South African Casino – React + Node

## Run
```bash
npm run install:all
npm run dev:server     # http://localhost:3001
npm run dev:client     # http://localhost:5173  (proxies /api to the server)
npm test --prefix server   # engine simulations and API tests
```

## Deploy

The client is deployed to GitHub Pages, while the Express API runs as a Render web service.

1. In Render, create a Blueprint from this repository and deploy `render.yaml`. The API URL is `https://south-african-casinogame-aluwani99-api.onrender.com`.
2. In GitHub, open **Settings → Pages** and set the source to **GitHub Actions**.
3. The **Casino CI / CD** workflow runs server tests and builds the client on pushes and pull requests to `main`. A successful push to `main` deploys the client. If Pages was enabled after the first workflow run, rerun **Casino CI / CD** from the Actions tab.

The live client is served from `/South-African-CasinoGame/` and calls the Render API. Render's free service may sleep when idle, so the first game request can take a little longer. Games and online rooms are held in memory and will be lost if the API restarts.

## Structure
- server/src/engine.js  – 40-card, 2–4-player South African rules, deal phases, captures, builds and scoring
- server/src/bot.js     – opponent AI with four selectable difficulty levels
- server/src/app.js     – Express API for games, invite rooms and matchmaking
- server/src/index.js   – starts the Express API
- client/src/App.jsx    – game UI; client/src/api.js – fetch wrapper

## API
POST /api/games            -> bot or pass-and-play game; optional "mode": "bot"|"local"
GET  /api/games/:id        -> current state
POST /api/games/:id/move   -> { type: capture|build|top|trail, cardId, tableIds[] }
POST /api/games/:id/undo   -> restore the state before your most recent turn and bot replies
POST /api/games/:id/next   -> start next round
POST /api/online/rooms     -> create a private invite-code room
POST /api/online/rooms/:code/join -> join a private room
POST /api/online/matchmaking -> join or create a public player queue
GET/POST /api/online/sessions/:id/... -> token-authenticated status, moves, next round and leave

## Implemented
- 40-card deck; play with 2, 3 or 4 individual players (you plus bots)
- Pass-and-play games for 2–4 people sharing one device, with a privacy handoff between turns
- Online games through private invite-code rooms or public matchmaking; online sessions are in-memory
- A paginated rules walkthrough when a game starts
- In-game menu for move-hint settings, rules, selection clearing, undo, room-code copying, and safely quitting to the lobby
- Two players: two 10-card deals; three players: 13 cards each plus one starting layout card; four players: 10 cards each
- Captures, drifting, builds and opponent capture-pile cards
- Captures automatically collect remaining loose table cards matching the played card's value and transfer matching exposed opponent pile tops
- Matching loose table cards and every matching card in opponents' capture piles are added to builds of the same value, even when buried
- One capture can take multiple table sets when each set adds up to the played card's value
- TOP: stack a matching card on a loose table card or your own matching build when you keep another matching card in hand; otherwise capture it
- A player may own only one build at a time; cards that add up to its value automatically extend it, while players may still capture their own or opponents' builds
- Take over an opponent's single build by adding a card and keeping a card of the new value
- Keep the latest player-and-bot turn cycle visible, including each played and captured card
- Drag a hand card onto Capture, Build or TOP
- Toggle move hints and undo your previous turn, including bot replies
- During the first 10-card deal, a player who owns a build cannot drift while another legal move exists; drifting is allowed as a forced fallback when stuck and remains unrestricted in the second deal
- South African round scoring
- Easy, Middle, Hard, and Hardest bot play; career points persist in the browser and 10,000 points unlock every difficulty together
- Bots prefer a legal capture over drifting; Easy chooses the least valuable available capture and otherwise drifts when allowed
- Captured piles sit in each player's corner of the table; the move panel shows only the latest play
- Responsive casino-table interface
