import express from 'express';
import cors from 'cors';
import { newGame, startRound, applyMove, publicState } from './engine.js';
import { botTurn } from './bot.js';

const app = express();
app.use(cors());
app.use(express.json());

const games = new Map(); // in-memory; swap for Redis/DB later

function runBots(s) {
  while (s.phase === 'playing' && s.turn !== 0) botTurn(s, s.turn, s.difficulty);
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const find = (req, res) => {
  const s = games.get(req.params.id);
  if (!s) res.status(404).json({ error: 'Game not found.' });
  return s;
};

app.post('/api/games', (req, res) => {
  try {
    const s = newGame(req.body?.playerCount, req.body?.difficulty);
    runBots(s);
    games.set(s.id, s);
    res.json(publicState(s));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/games/:id', (req, res) => {
  const s = find(req, res);
  if (s) res.json(publicState(s));
});

app.post('/api/games/:id/move', (req, res) => {
  const s = find(req, res);
  if (!s) return;
  const rollbackState = structuredClone(s);
  const undoState = structuredClone(s);
  undoState.undoState = null;
  try {
    applyMove(s, 0, req.body);
    s.undoState = undoState;
    runBots(s);
    res.json(publicState(s));
  } catch (e) {
    games.set(s.id, rollbackState);
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/games/:id/undo', (req, res) => {
  const s = find(req, res);
  if (!s) return;
  if (!s.undoState) {
    return res.status(400).json({ error: 'There is no turn to undo.' });
  }
  const previous = s.undoState;
  games.set(s.id, previous);
  res.json(publicState(previous));
});

app.post('/api/games/:id/next', (req, res) => {
  const s = find(req, res);
  if (!s) return;
  try {
    if (s.phase === 'roundOver') {
      s.round += 1;
      startRound(s);
      runBots(s);
    }
    res.json(publicState(s));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Casino server on http://localhost:${port}`));
