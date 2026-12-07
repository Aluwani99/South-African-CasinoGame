import { applyMove, legalMoves, itemCards, cardValue, itemValue } from './engine.js';

const worth = (card) =>
  card.id === '10D' ? 6 :
  card.id === '2S' ? 3 :
  card.rank === 'A' ? 2 :
  card.suit === 'S' ? 1.5 : 1;

function scoreMove(state, player, move, difficulty = 'middle') {
  const card = state.hands[player].find((handCard) => handCard.id === move.cardId);
  const items = move.tableIds.map((id) => {
    const tableItem = state.table.find((item) => item.id === id);
    if (tableItem) return tableItem;
    const pileMatch = /^pile-(\d+)$/.exec(id);
    if (pileMatch) {
      const owner = Number(pileMatch[1]);
      return { type: 'pile', player: owner, card: state.captured[owner][0] };
    }
    return null;
  }).filter(Boolean);

  if (move.type === 'capture') {
    const selectedIds = new Set(move.tableIds);
    const automaticTableItems = state.table.filter(
      (item) =>
        item.type === 'card' &&
        !selectedIds.has(item.id) &&
        cardValue(item.card) === cardValue(card),
    );
    const captureItems = [...items, ...automaticTableItems];
    const selectedPilePlayers = new Set(
      items.filter((item) => item.type === 'pile').map((item) => item.player),
    );
    const automaticPileCards = state.captured.flatMap((pile, owner) => {
      if (owner === player || selectedPilePlayers.has(owner) || !pile[0]) return [];
      return captureItems.some(
        (item) => item.type !== 'pile' && itemValue(item) === cardValue(pile[0]),
      ) ? [pile[0]] : [];
    });
    const cards = [
      card,
      ...items.flatMap(itemCards),
      ...automaticTableItems.flatMap(itemCards),
      ...automaticPileCards,
    ];
    const value = cards.reduce((score, gainedCard) => score + worth(gainedCard), 0);
    return difficulty === 'hard' || difficulty === 'hardest'
      ? value + cards.length * 0.15
      : value;
  }
  if (move.type === 'build') {
    const buildValue = items.reduce((total, item) => total + itemValue(item), cardValue(card));
    const reserve = state.hands[player].some(
      (handCard) => handCard.id !== card.id && cardValue(handCard) === buildValue,
    );
    return 2 + (difficulty === 'hard' || difficulty === 'hardest' ? Number(reserve) * 1.5 : 0);
  }
  if (move.type === 'top') return 1;
  const exposedValues = [
    ...state.table.map(itemValue),
    cardValue(card),
  ];
  const nextPlayer = (player + 1) % state.playerCount;
  const immediateThreat = state.hands[nextPlayer].some((opponentCard) =>
    exposedValues.includes(cardValue(opponentCard)),
  );
  return -worth(card) - (difficulty === 'hard' || difficulty === 'hardest' ? Number(immediateThreat) * 1.5 : 0);
}

export function botTurn(state, player, difficulty = 'middle') {
  const moves = legalMoves(state, player);
  if (!moves.length) throw new Error(`Bot ${player} has no legal move.`);

  if (difficulty === 'easy') {
    const captures = moves.filter((move) => move.type === 'capture');
    if (captures.length) {
      const captureScores = captures.map((move) => ({ move, score: scoreMove(state, player, move) }));
      const weakestScore = Math.min(...captureScores.map(({ score }) => score));
      const weakestCaptures = captureScores
        .filter(({ score }) => score === weakestScore)
        .map(({ move }) => move);
      applyMove(state, player, weakestCaptures[Math.floor(Math.random() * weakestCaptures.length)]);
      return;
    }

    const drifts = moves.filter((move) => move.type === 'trail');
    const choices = drifts.length ? drifts : moves;
    applyMove(state, player, choices[Math.floor(Math.random() * choices.length)]);
    return;
  }

  const rankedMoves = moves
    .map((move) => ({ move, score: scoreMove(state, player, move, difficulty) }))
    .sort((left, right) => right.score - left.score);

  if (difficulty === 'hardest') {
    const candidates = rankedMoves.slice(0, 5);
    let bestMove = candidates[0].move;
    let bestScore = -Infinity;
    for (const { move, score } of candidates) {
      const responseState = structuredClone(state);
      applyMove(responseState, player, move);
      let opponentThreat = 0;
      if (responseState.phase === 'playing') {
        const opponentMoves = legalMoves(responseState, responseState.turn);
        opponentThreat = opponentMoves.reduce(
          (best, response) => Math.max(best, scoreMove(responseState, responseState.turn, response)),
          0,
        );
      }
      const adjustedScore = score - opponentThreat * 0.6 + Math.random() * 0.01;
      if (adjustedScore > bestScore) {
        bestMove = move;
        bestScore = adjustedScore;
      }
    }
    applyMove(state, player, bestMove);
    return;
  }

  let best = moves[0];
  let bestScore = -Infinity;

  for (const { move, score: moveScore } of rankedMoves) {
    const score = moveScore + Math.random() * 0.01;
    if (score > bestScore) {
      best = move;
      bestScore = score;
    }
  }

  if (!best) throw new Error(`Bot ${player} has no legal move.`);
  applyMove(state, player, best);
}
