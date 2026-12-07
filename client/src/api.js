const apiBaseUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

async function call(path, method = 'GET', body) {
  const res = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

export const api = {
  newGame: (playerCount = 2, difficulty = 'middle') =>
    call('/api/games', 'POST', { playerCount, difficulty }),
  move: (id, move) => call(`/api/games/${id}/move`, 'POST', move),
  undo: (id) => call(`/api/games/${id}/undo`, 'POST'),
  nextRound: (id) => call(`/api/games/${id}/next`, 'POST'),
};
