import { randomBytes, randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { applyMove, newGame, publicState, startRound } from './engine.js';
import { botTurn } from './bot.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_TTL_MS = 3 * 60 * 60 * 1000;

function playerCountFrom(value) {
  if (!Number.isInteger(value) || value < 2 || value > 4) {
    throw new Error('Choose a game with 2, 3, or 4 players.');
  }
  return value;
}

function displayName(value, fallback) {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20) || fallback;
}

function createRoomCode() {
  return Array.from(randomBytes(8), (byte) => ROOM_CODE_ALPHABET[byte & 31]).join('');
}

export function createApp() {
  const app = express();
  const games = new Map();
  const sessions = new Map();
  const roomsByCode = new Map();

  app.use(cors());
  app.use(express.json());

  const runBots = (state) => {
    while (state.mode === 'bot' && state.phase === 'playing' && state.turn !== 0) {
      botTurn(state, state.turn, state.difficulty);
    }
  };

  const removeSession = (session) => {
    sessions.delete(session.id);
    if (session.roomCode) roomsByCode.delete(session.roomCode);
  };

  const pruneSessions = () => {
    const expiresBefore = Date.now() - SESSION_TTL_MS;
    for (const session of sessions.values()) {
      if (session.createdAt < expiresBefore) removeSession(session);
    }
  };

  const startOnlineGame = (session) => {
    if (!session.state && session.players.length === session.playerCount) {
      session.state = newGame(session.playerCount, 'middle', {
        mode: 'online',
        playerNames: session.players.map((player) => player.name),
      });
    }
  };

  const sessionView = (session, playerIndex) => ({
    sessionId: session.id,
    status: session.closed ? 'closed' : session.state ? 'playing' : 'waiting',
    roomCode: session.roomCode,
    matchmaking: session.matchmaking,
    playerCount: session.playerCount,
    playerIndex,
    closedBy: session.closed?.name ?? null,
    players: session.players.map((player, index) => ({
      player: index,
      name: player.name,
    })),
    game: session.state ? publicState(session.state, playerIndex) : null,
  });

  const sessionForRequest = (req, res) => {
    pruneSessions();
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Online game not found.' });
      return null;
    }
    const token = req.get('x-player-token');
    const playerIndex = session.players.findIndex((player) => player.token === token);
    if (playerIndex < 0) {
      res.status(401).json({ error: 'A valid player token is required.' });
      return null;
    }
    return { session, playerIndex };
  };

  const createOnlineSession = ({ playerCount, name, matchmaking }) => {
    const session = {
      id: randomUUID(),
      roomCode: matchmaking ? null : createRoomCode(),
      matchmaking,
      playerCount,
      createdAt: Date.now(),
      players: [{
        name: displayName(name, 'Player 1'),
        token: randomBytes(32).toString('hex'),
      }],
      state: null,
      closed: null,
    };
    sessions.set(session.id, session);
    if (session.roomCode) roomsByCode.set(session.roomCode, session.id);
    return session;
  };

  const addPlayer = (session, name) => {
    if (session.closed || session.state || session.players.length >= session.playerCount) {
      return false;
    }
    session.players.push({
      name: displayName(name, `Player ${session.players.length + 1}`),
      token: randomBytes(32).toString('hex'),
    });
    startOnlineGame(session);
    return true;
  };

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/games', (req, res) => {
    try {
      const mode = req.body?.mode ?? 'bot';
      if (mode !== 'bot' && mode !== 'local') {
        throw new Error('Choose bot or local play.');
      }
      const state = newGame(req.body?.playerCount, req.body?.difficulty, {
        mode,
        playerNames: req.body?.playerNames,
      });
      runBots(state);
      games.set(state.id, state);
      res.json(publicState(state, mode === 'local' ? state.turn : 0));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/games/:id', (req, res) => {
    const state = games.get(req.params.id);
    if (!state) return res.status(404).json({ error: 'Game not found.' });
    res.json(publicState(state, state.mode === 'local' ? state.turn : 0));
  });

  app.post('/api/games/:id/move', (req, res) => {
    const state = games.get(req.params.id);
    if (!state) return res.status(404).json({ error: 'Game not found.' });
    const player = state.mode === 'local' ? state.turn : 0;
    const rollbackState = structuredClone(state);
    const undoState = structuredClone(state);
    undoState.undoState = null;
    try {
      applyMove(state, player, req.body);
      state.undoState = undoState;
      runBots(state);
      res.json(publicState(state, state.mode === 'local' ? state.turn : 0));
    } catch (error) {
      games.set(state.id, rollbackState);
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/games/:id/undo', (req, res) => {
    const state = games.get(req.params.id);
    if (!state) return res.status(404).json({ error: 'Game not found.' });
    if (!state.undoState) {
      return res.status(400).json({ error: 'There is no turn to undo.' });
    }
    const previous = state.undoState;
    games.set(state.id, previous);
    res.json(publicState(previous, previous.mode === 'local' ? previous.turn : 0));
  });

  app.post('/api/games/:id/next', (req, res) => {
    const state = games.get(req.params.id);
    if (!state) return res.status(404).json({ error: 'Game not found.' });
    try {
      if (state.phase === 'roundOver') {
        state.round += 1;
        startRound(state);
        runBots(state);
      }
      res.json(publicState(state, state.mode === 'local' ? state.turn : 0));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/online/rooms', (req, res) => {
    try {
      pruneSessions();
      const count = playerCountFrom(req.body?.playerCount);
      const session = createOnlineSession({
        playerCount: count,
        name: req.body?.name,
        matchmaking: false,
      });
      res.status(201).json({
        ...sessionView(session, 0),
        playerToken: session.players[0].token,
      });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/online/rooms/:code/join', (req, res) => {
    pruneSessions();
    const roomCode = req.params.code.toUpperCase();
    const session = sessions.get(roomsByCode.get(roomCode));
    if (!session) return res.status(404).json({ error: 'Room code not found.' });
    const playerIndex = session.players.length;
    if (!addPlayer(session, req.body?.name)) {
      return res.status(409).json({ error: 'This room is full or the game has already started.' });
    }
    res.json({
      ...sessionView(session, playerIndex),
      playerToken: session.players[playerIndex].token,
    });
  });

  app.post('/api/online/matchmaking', (req, res) => {
    try {
      pruneSessions();
      const count = playerCountFrom(req.body?.playerCount);
      let session = [...sessions.values()].find(
        (candidate) =>
          candidate.matchmaking &&
          candidate.playerCount === count &&
          !candidate.closed &&
          !candidate.state &&
          candidate.players.length < count,
      );
      if (!session) {
        session = createOnlineSession({
          playerCount: count,
          name: req.body?.name,
          matchmaking: true,
        });
        res.status(201).json({
          ...sessionView(session, 0),
          playerToken: session.players[0].token,
        });
        return;
      }
      const playerIndex = session.players.length;
      addPlayer(session, req.body?.name);
      res.json({
        ...sessionView(session, playerIndex),
        playerToken: session.players[playerIndex].token,
      });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.get('/api/online/sessions/:id', (req, res) => {
    const access = sessionForRequest(req, res);
    if (!access) return;
    res.json(sessionView(access.session, access.playerIndex));
  });

  app.post('/api/online/sessions/:id/move', (req, res) => {
    const access = sessionForRequest(req, res);
    if (!access) return;
    const { session, playerIndex } = access;
    if (session.closed) return res.status(410).json({ error: 'This online game has ended.' });
    if (!session.state) return res.status(409).json({ error: 'Waiting for all players to join.' });
    if (session.state.turn !== playerIndex) {
      return res.status(409).json({ error: 'It is not your turn.' });
    }
    try {
      applyMove(session.state, playerIndex, req.body);
      res.json(sessionView(session, playerIndex));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.post('/api/online/sessions/:id/next', (req, res) => {
    const access = sessionForRequest(req, res);
    if (!access) return;
    const { session, playerIndex } = access;
    if (session.closed) return res.status(410).json({ error: 'This online game has ended.' });
    if (!session.state || session.state.phase !== 'roundOver') {
      return res.status(409).json({ error: 'The round is not ready to deal again.' });
    }
    session.state.round += 1;
    startRound(session.state);
    res.json(sessionView(session, playerIndex));
  });

  app.post('/api/online/sessions/:id/leave', (req, res) => {
    const access = sessionForRequest(req, res);
    if (!access) return;
    const { session, playerIndex } = access;
    if (session.state) {
      session.closed = { name: session.players[playerIndex].name };
    } else {
      session.players.splice(playerIndex, 1);
      if (!session.players.length) removeSession(session);
    }
    res.json({ status: 'closed', closedBy: session.closed?.name ?? null });
  });

  return app;
}
