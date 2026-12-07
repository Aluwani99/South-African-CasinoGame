const apiBaseUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

async function call(path, method = 'GET', body, token) {
  const res = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-player-token': token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

export const api = {
  newGame: (playerCount = 2, difficulty = 'middle', mode = 'bot') =>
    call('/api/games', 'POST', { playerCount, difficulty, mode }),
  move: (id, move) => call(`/api/games/${id}/move`, 'POST', move),
  undo: (id) => call(`/api/games/${id}/undo`, 'POST'),
  nextRound: (id) => call(`/api/games/${id}/next`, 'POST'),
  createOnlineRoom: (playerCount, name) =>
    call('/api/online/rooms', 'POST', { playerCount, name }),
  joinOnlineRoom: (roomCode, name) =>
    call(`/api/online/rooms/${encodeURIComponent(roomCode)}/join`, 'POST', { name }),
  findOnlineMatch: (playerCount, name) =>
    call('/api/online/matchmaking', 'POST', { playerCount, name }),
  onlineState: (sessionId, token) =>
    call(`/api/online/sessions/${sessionId}`, 'GET', undefined, token),
  onlineMove: (sessionId, token, move) =>
    call(`/api/online/sessions/${sessionId}/move`, 'POST', move, token),
  onlineNextRound: (sessionId, token) =>
    call(`/api/online/sessions/${sessionId}/next`, 'POST', {}, token),
  leaveOnline: (sessionId, token) =>
    call(`/api/online/sessions/${sessionId}/leave`, 'POST', {}, token),
};
