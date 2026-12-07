import assert from 'node:assert/strict';
import { createApp } from './app.js';

const server = createApp().listen(0, '127.0.0.1');
await new Promise((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});

const baseUrl = `http://127.0.0.1:${server.address().port}`;
async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { 'x-player-token': token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

try {
  const localStart = await request('/api/games', {
    method: 'POST',
    body: { playerCount: 2, mode: 'local' },
  });
  assert.equal(localStart.status, 200);
  assert.equal(localStart.data.mode, 'local');
  assert.deepEqual(localStart.data.playerNames, ['Player 1', 'Player 2']);
  const localMove = await request(`/api/games/${localStart.data.id}/move`, {
    method: 'POST',
    body: { type: 'trail', cardId: localStart.data.hand[0].id, tableIds: [] },
  });
  assert.equal(localMove.status, 200);
  assert.equal(localMove.data.turn, 1);
  assert.equal(localMove.data.viewerPlayer, 1);
  assert.equal(localMove.data.hand.length, 10);
  assert.equal(localMove.data.opponentCounts[0], 9);
  const localUndo = await request(`/api/games/${localStart.data.id}/undo`, { method: 'POST' });
  assert.equal(localUndo.status, 200);
  assert.equal(localUndo.data.viewerPlayer, 0);
  assert.equal(localUndo.data.hand.length, 10);

  const host = await request('/api/online/rooms', {
    method: 'POST',
    body: { playerCount: 2, name: 'Host' },
  });
  assert.equal(host.status, 201);
  assert.match(host.data.roomCode, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(host.data.status, 'waiting');
  const unauthorized = await request(`/api/online/sessions/${host.data.sessionId}`);
  assert.equal(unauthorized.status, 401);

  const guest = await request(`/api/online/rooms/${host.data.roomCode}/join`, {
    method: 'POST',
    body: { name: 'Guest' },
  });
  assert.equal(guest.status, 200);
  assert.equal(guest.data.status, 'playing');
  assert.equal(guest.data.playerIndex, 1);
  assert.equal(guest.data.game.viewerPlayer, 1);
  assert.deepEqual(guest.data.game.playerNames, ['Host', 'Guest']);

  const hostView = await request(`/api/online/sessions/${host.data.sessionId}`, {
    token: host.data.playerToken,
  });
  const guestView = await request(`/api/online/sessions/${host.data.sessionId}`, {
    token: guest.data.playerToken,
  });
  assert.equal(hostView.data.game.viewerPlayer, 0);
  assert.equal(guestView.data.game.viewerPlayer, 1);
  assert.equal(hostView.data.game.hand.length, 10);
  assert.equal(guestView.data.game.hand.length, 10);
  assert.equal(Object.hasOwn(hostView.data.game, 'hands'), false);

  const hostMove = await request(`/api/online/sessions/${host.data.sessionId}/move`, {
    method: 'POST',
    token: host.data.playerToken,
    body: { type: 'trail', cardId: hostView.data.game.hand[0].id, tableIds: [] },
  });
  assert.equal(hostMove.status, 200);
  assert.equal(hostMove.data.game.turn, 1);
  const outOfTurnMove = await request(`/api/online/sessions/${host.data.sessionId}/move`, {
    method: 'POST',
    token: host.data.playerToken,
    body: { type: 'trail', cardId: hostMove.data.game.hand[0].id, tableIds: [] },
  });
  assert.equal(outOfTurnMove.status, 409);

  const queueFirst = await request('/api/online/matchmaking', {
    method: 'POST',
    body: { playerCount: 2, name: 'Queue 1' },
  });
  const queueSecond = await request('/api/online/matchmaking', {
    method: 'POST',
    body: { playerCount: 2, name: 'Queue 2' },
  });
  assert.equal(queueFirst.data.sessionId, queueSecond.data.sessionId);
  assert.equal(queueSecond.data.status, 'playing');
  assert.deepEqual(queueSecond.data.game.playerNames, ['Queue 1', 'Queue 2']);

  console.log('OK: local, invite-code, and matchmaking APIs.');
} finally {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
