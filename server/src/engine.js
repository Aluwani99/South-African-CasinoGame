// South African Casino: 40-card, two-to-four-player rules. Player 0 = human.
import { randomUUID } from 'node:crypto';

const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const WIN_SCORE = 21;
export const DIFFICULTIES = ['easy', 'middle', 'hard', 'hardest'];
const playerName = (state, player) =>
  state.playerNames?.[player] ?? (player === 0 ? 'You' : `Bot ${player}`);

export const cardValue = (card) => (card.rank === 'A' ? 1 : Number(card.rank));
export const itemValue = (item) => (item.type === 'build' ? item.value : cardValue(item.card));
export const itemCards = (item) => (item.type === 'build' ? item.cards : [item.card]);

function makeDeck() {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ id: `${rank}${suit}`, rank, suit })));
}

function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

const label = (card) => card.rank + { S: '♠', H: '♥', D: '♦', C: '♣' }[card.suit];

function canPartition(values, target) {
  if (!values.length) return true;
  if (values.reduce((sum, value) => sum + value, 0) % target) return false;
  const rest = values.slice(1);
  for (let mask = 0; mask < 1 << rest.length; mask++) {
    let sum = values[0];
    const left = [];
    rest.forEach((value, index) => (mask & (1 << index) ? (sum += value) : left.push(value)));
    if (sum === target && canPartition(left, target)) return true;
  }
  return false;
}

export function newGame(playerCount = 2, difficulty = 'middle', options = {}) {
  if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 4) {
    throw new Error('Choose a game with 2, 3, or 4 players.');
  }
  if (!DIFFICULTIES.includes(difficulty)) {
    throw new Error('Choose Easy, Middle, Hard, or Hardest difficulty.');
  }
  const mode = options.mode ?? 'bot';
  if (!['bot', 'local', 'online'].includes(mode)) {
    throw new Error('Choose bot, local, or online play.');
  }
  const playerNames = Array.from({ length: playerCount }, (_, player) => {
    const fallback = mode === 'bot'
      ? player === 0 ? 'You' : `Bot ${player}`
      : `Player ${player + 1}`;
    const suppliedName = options.playerNames?.[player];
    if (typeof suppliedName !== 'string') return fallback;
    return suppliedName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20) || fallback;
  });
  const state = {
    id: randomUUID(),
    playerCount,
    mode,
    playerNames,
    difficulty,
    round: 1,
    scores: Array(playerCount).fill(0),
    log: [],
    roundStarter: 0,
  };
  startRound(state);
  return state;
}

export function startRound(state) {
  state.deck = shuffle(makeDeck());
  state.table = state.playerCount === 3
    ? [{ id: 'initial-layout', type: 'card', card: state.deck.shift() }]
    : [];
  state.hands = Array.from({ length: state.playerCount }, () => []);
  state.captured = Array.from({ length: state.playerCount }, () => []);
  state.lastCapture = null;
  state.lastMove = null;
  state.moveHistory = [];
  state.undoState = null;
  state.nextBuildId = 1;
  state.summary = null;
  state.phase = 'playing';
  state.turn = state.roundStarter ?? 0;
  state.dealPhase = state.playerCount === 2 ? 'firstTen' : state.playerCount === 3 ? 'singleThirteen' : 'singleTen';
  const starter = state.turn === 0 && state.mode === 'bot'
    ? 'You play'
    : `${playerName(state, state.turn)} plays`;
  state.log.push(`Round ${state.round} started. ${starter} first.`);
  deal(state);
}

function deal(state) {
  const cardsPerPlayer = state.playerCount === 3 ? 13 : 10;
  for (let player = 0; player < state.playerCount; player++) {
    state.hands[player].push(...state.deck.splice(0, cardsPerPlayer));
  }
}

function pileId(player) {
  return `pile-${player}`;
}

function pilePlayers(state, player) {
  return state.captured
    .map((pile, index) => (index !== player && pile.length ? index : -1))
    .filter((index) => index >= 0);
}

function selectableIds(state, player) {
  return [...state.table.map((item) => item.id), ...pilePlayers(state, player).map(pileId)];
}

function findItem(state, player, id) {
  const tableItem = state.table.find((item) => item.id === id);
  if (tableItem) return tableItem;
  if (id.startsWith('pile-')) {
    const owner = Number(id.slice('pile-'.length));
    if (Number.isInteger(owner) && owner !== player && state.captured[owner]?.length) {
      return { id, type: 'pile', player: owner, card: state.captured[owner][0] };
    }
  }
  return null;
}

function removePileTop(state, player) {
  if (!state.captured[player].length) return null;
  return state.captured[player].shift();
}

function addCaptured(state, player, cards, capturingCard = null) {
  const remaining = capturingCard
    ? cards.filter((card) => card.id !== capturingCard.id)
    : cards;
  const sorted = [...remaining].sort((a, b) => cardValue(a) - cardValue(b));
  state.captured[player].unshift(...(capturingCard ? [capturingCard, ...sorted] : sorted));
}

function returnMatchingPileCardsToBuild(state, player, build) {
  const pileItems = [];
  const cards = [];
  for (let owner = 0; owner < state.playerCount; owner++) {
    if (owner === player) continue;
    const matchingCards = state.captured[owner].filter(
      (capturedCard) => cardValue(capturedCard) === build.value,
    );
    if (!matchingCards.length) continue;
    pileItems.push({ player: owner });
    cards.push(...matchingCards);
    state.captured[owner] = state.captured[owner].filter(
      (capturedCard) => cardValue(capturedCard) !== build.value,
    );
  }

  if (cards.length) {
    build.cards.push(...cards);
    build.kind = 'augmented';
  }
  return { pileItems, cards };
}

function addMatchingTableCardsToBuild(state, build) {
  const tableItems = state.table.filter(
    (item) => item.type === 'card' && cardValue(item.card) === build.value,
  );
  if (tableItems.length) {
    const tableItemIds = new Set(tableItems.map((item) => item.id));
    state.table = state.table.filter((item) => !tableItemIds.has(item.id));
    build.cards.unshift(...tableItems.map((item) => item.card));
    build.kind = 'augmented';
  }
  return tableItems.map((item) => item.card);
}

function describeBuildAdditions(state, tableCards, pileReturn) {
  const additions = [];
  if (tableCards.length) {
    additions.push(`matching ${tableCards.map(label).join(', ')} from the table`);
  }
  if (pileReturn.cards.length) {
    const owners = [...new Set(pileReturn.pileItems.map((item) => item.player))];
    const source = owners.length === 1
      ? `${playerName(state, owners[0])}'s capture pile`
      : `${owners.slice(0, -1).map((player) => playerName(state, player)).join(', ')} and ${playerName(state, owners.at(-1))}'s capture piles`;
    additions.push(`${pileReturn.cards.map(label).join(', ')} returned from ${source}`);
  }
  return additions.length ? ` Added ${additions.join(' and ')} to the build.` : '';
}

function hasOtherLegalMove(state, player) {
  const selectable = selectableIds(state, player);
  for (const card of state.hands[player]) {
    for (let mask = 1; mask < 1 << selectable.length; mask++) {
      const tableIds = selectable.filter((_, index) => mask & (1 << index));
      for (const type of ['capture', 'build', 'top']) {
        if (!validate(state, player, { type, cardId: card.id, tableIds })) return true;
      }
    }
  }
  return false;
}

function findOwnBuildForMove(state, player, card, items) {
  const selectedBuild = items.find((item) => item.type === 'build' && item.owner === player);
  if (selectedBuild || items.some((item) => item.type === 'build')) return selectedBuild ?? null;

  const addedValue = cardValue(card) + items.map(itemValue).reduce((sum, item) => sum + item, 0);
  return state.table.find(
    (item) => item.type === 'build' && item.owner === player && item.value === addedValue,
  ) ?? null;
}

export function validate(state, player, move) {
  if (state.phase !== 'playing') return 'The round is over.';
  if (state.turn !== player) return 'It is not your turn.';

  const card = state.hands[player].find((handCard) => handCard.id === move.cardId);
  if (!card) return 'That card is not in your hand.';

  const ids = move.tableIds || [];
  if (new Set(ids).size !== ids.length) return 'Invalid table selection.';
  const items = ids.map((id) => findItem(state, player, id));
  if (items.some((item) => !item)) return 'Invalid table selection.';
  if (items.some((item) => item.type === 'pile' && item.card.rank === 'A')) {
    // Aces are selectable; no special restriction is needed for the 40-card pack.
  }
  const value = cardValue(card);

  if (move.type === 'trail') {
    if (ids.length) return 'Do not select cards when drifting.';
    if (state.dealPhase === 'firstTen') {
      const ownBuild = state.table.find((item) => item.type === 'build' && item.owner === player);
      if (ownBuild && hasOtherLegalMove(state, player)) {
        return `You cannot drift while you own a build of ${ownBuild.value} during the first deal when another legal move is available.`;
      }
    }
    return null;
  }

  if (move.type === 'capture') {
    if (!ids.length) return 'Select the cards or build you want to capture.';
    if (items.some((item) => item.type === 'pile')) {
      return 'An opponent capture-pile card transfers automatically only when you capture a matching table card or build.';
    }
    if (!canPartition(items.map(itemValue), value)) {
      return `Selected cards must match ${value} (in separate sets of ${value}).`;
    }
    return null;
  }

  if (move.type === 'top') {
    const ownBuild = state.table.find((item) => item.type === 'build' && item.owner === player);
    const selectedBuild = items.length === 1 && items[0].type === 'build' ? items[0] : null;
    if (ownBuild && selectedBuild?.id !== ownBuild.id) {
      return `You already have a build of ${ownBuild.value}; add to it before starting another build.`;
    }
    if (ids.length !== 1) {
      return 'Select exactly one loose card or your own build to TOP.';
    }
    if (items[0].type === 'build') {
      if (items[0].owner !== player) {
        return "You cannot TOP an opponent's build; use Capture to take it.";
      }
      if (items[0].value !== value) {
        return 'TOP your build with a card matching its value.';
      }
      if (!state.hands[player].some((handCard) => handCard.id !== card.id && cardValue(handCard) === value)) {
        return `You need another ${value} in your hand to TOP; capture the build instead.`;
      }
      return null;
    }
    if (items[0].type !== 'card') {
      return 'Select exactly one loose table card or your own build to TOP.';
    }
    if (cardValue(items[0].card) !== value) {
      return 'TOP a loose card with another card of the same value.';
    }
    if (!state.hands[player].some((handCard) => handCard.id !== card.id && cardValue(handCard) === value)) {
      return `You need another ${value} in your hand to TOP; capture the loose card instead.`;
    }
    if (state.table.some((item) => item.type === 'build' && item.value === value)) {
      return `There is already a build of ${value}.`;
    }
    return null;
  }

  if (move.type === 'build') {
    if (!ids.length) return 'Select table cards, or one of your builds, to use in the build.';

    const ownBuild = findOwnBuildForMove(state, player, card, items);
    const existingOwnBuild = state.table.find((item) => item.type === 'build' && item.owner === player);
    if (existingOwnBuild && !ownBuild) {
      if (items.some((item) => item.type === 'pile')) {
        return 'A capture-pile card can only augment a build you already own.';
      }
      return `You already have a build of ${existingOwnBuild.value}; add to it before starting another build.`;
    }
    if (ownBuild) {
      if (items.some((item) => item.type === 'build' && item !== ownBuild)) {
        return 'Only one build can be augmented at a time.';
      }
      const auxiliaries = items.filter((item) => item !== ownBuild);
      const addedValue = value + auxiliaries.map(itemValue).reduce((sum, item) => sum + item, 0);
      if (addedValue !== ownBuild.value) {
        return `Add cards totaling ${ownBuild.value - value} to the build of ${ownBuild.value}.`;
      }
      return null;
    }

    const opponentBuild = items.find((item) => item.type === 'build' && item.owner !== player);
    if (opponentBuild) {
      if (items.length !== 1) return 'Select only the opponent build you want to take over.';
      if (opponentBuild.kind === 'augmented') return 'An augmented build cannot be changed.';
      const newValue = opponentBuild.value + value;
      if (newValue > 10) return 'A build cannot add up to more than 10.';
      if (!state.hands[player].some((handCard) => handCard.id !== card.id && cardValue(handCard) === newValue)) {
        return `You need another ${newValue} in your hand to take over this build.`;
      }
      if (state.table.some((item) => item.type === 'build' && item.id !== opponentBuild.id && item.value === newValue)) {
        return `There is already a build of ${newValue}.`;
      }
      return null;
    }

    if (items.some((item) => item.type === 'build')) return 'Select one build at a time.';
    if (items.some((item) => item.type === 'pile')) {
      return 'A capture-pile card can only augment a build you already own.';
    }
    const total = value + items.map(itemValue).reduce((sum, item) => sum + item, 0);
    if (total > 10) return 'A build cannot add up to more than 10.';
    if (!state.hands[player].some((handCard) => handCard.id !== card.id && cardValue(handCard) === total)) {
      return `You need another ${total} in your hand to build ${total}.`;
    }
    if (state.table.some((item) => item.type === 'build' && item.value === total)) {
      return `There is already a build of ${total}.`;
    }
    return null;
  }

  return 'Unknown move.';
}

export function applyMove(state, player, move) {
  const err = validate(state, player, move);
  if (err) throw new Error(err);

  const who = playerName(state, player);
  const hand = state.hands[player];
  const cardIndex = hand.findIndex((card) => card.id === move.cardId);
  const [card] = hand.splice(cardIndex, 1);
  const ids = move.tableIds || [];
  const items = ids.map((id) => findItem(state, player, id));
  const buildItem = items.find((item) => item.type === 'build') ??
    (move.type === 'build' ? findOwnBuildForMove(state, player, card, items) : null);
  let lastMove;

  if (move.type === 'trail') {
    state.table.push({ id: card.id, type: 'card', card });
    const text = `${who} drifted ${label(card)}.`;
    state.log.push(text);
    lastMove = { player, type: 'trail', text, cards: [card] };
  } else if (move.type === 'capture') {
    const selectedPilePlayers = new Set(
      items.filter((item) => item.type === 'pile').map((item) => item.player),
    );
    const selectedTableIds = new Set(items.map((item) => item.id));
    const automaticTableItems = state.table.filter(
      (item) =>
        item.type === 'card' &&
        !selectedTableIds.has(item.id) &&
        cardValue(item.card) === cardValue(card),
    );
    const captureItems = [...items, ...automaticTableItems];
    const automaticPileItems = pilePlayers(state, player)
      .filter((owner) => !selectedPilePlayers.has(owner))
      .map((owner) => findItem(state, player, pileId(owner)))
      .filter((pileItem) =>
        captureItems.some(
          (item) => item.type !== 'pile' && itemValue(item) === cardValue(pileItem.card),
        ),
      );
    const selectedCards = items.flatMap(itemCards);
    const automaticTableCards = automaticTableItems.flatMap(itemCards);
    const automaticCards = automaticPileItems.flatMap(itemCards);
    const capturedCards = [card, ...selectedCards, ...automaticTableCards, ...automaticCards];
    addCaptured(state, player, capturedCards, card);
    state.lastCapture = player;
    const pileOwners = [...new Set(items.filter((item) => item.type === 'pile').map((item) => item.player))];
    const pileSource = pileOwners.length
      ? ` from ${pileOwners.map((owner) => playerName(state, owner)).join(' and ')}'s capture pile${pileOwners.length > 1 ? 's' : ''}`
      : '';
    const automaticPileOwners = [...new Set(automaticPileItems.map((item) => item.player))];
    const automaticSource = automaticPileOwners.length
      ? ` from ${automaticPileOwners.map((owner) => playerName(state, owner)).join(' and ')}'s capture pile${automaticPileOwners.length > 1 ? 's' : ''}`
      : '';
    const automaticTableText = automaticTableCards.length
      ? ` and automatically took ${automaticTableCards.map(label).join(', ')} from the table`
      : '';
    const automaticText = automaticCards.length
      ? ` and automatically took ${automaticCards.map(label).join(', ')}${automaticSource}`
      : '';
    const text = `${who} captured ${selectedCards.map(label).join(', ')}${pileSource} with ${label(card)}${automaticTableText}${automaticText}.`;
    state.log.push(text);
    lastMove = {
      player,
      type: 'capture',
      text,
      cards: [...selectedCards, ...automaticTableCards, ...automaticCards],
    };

    for (const item of [...items, ...automaticTableItems, ...automaticPileItems]) {
      if (item.type === 'pile') removePileTop(state, item.player);
      else state.table = state.table.filter((tableItem) => tableItem.id !== item.id);
    }
  } else if (move.type === 'top') {
    const [item] = items;
    if (item.type === 'build') {
      item.cards.push(card);
      item.kind = 'augmented';
      const text = `${who} topped their build of ${item.value} with ${label(card)}.`;
      state.log.push(text);
      lastMove = { player, type: 'top', text, cards: [...item.cards] };
    } else {
      state.table = state.table.filter((tableItem) => tableItem.id !== item.id);
      const build = {
        id: `b${state.nextBuildId++}`,
        type: 'build',
        cards: [card, item.card],
        value: cardValue(card),
        owner: player,
        kind: 'augmented',
      };
      state.table.push(build);
      const tableCards = addMatchingTableCardsToBuild(state, build);
      const pileReturn = returnMatchingPileCardsToBuild(state, player, build);
      const additions = describeBuildAdditions(state, tableCards, pileReturn);
      const text = `${who} topped ${label(item.card)} with ${label(card)}, making a build of ${build.value}.${additions}`;
      state.log.push(text);
      lastMove = { player, type: 'top', text, cards: [...build.cards] };
    }
  } else if (buildItem && buildItem.owner !== player) {
    const previousValue = buildItem.value;
    buildItem.value += cardValue(card);
    buildItem.cards.push(card);
    buildItem.owner = player;
    const tableCards = addMatchingTableCardsToBuild(state, buildItem);
    const pileReturn = returnMatchingPileCardsToBuild(state, player, buildItem);
    const additions = describeBuildAdditions(state, tableCards, pileReturn);
    const text = `${who} took over the opponent's build: ${previousValue} + ${label(card)} = ${buildItem.value}.${additions}`;
    state.log.push(text);
    lastMove = { player, type: 'takeover', text, cards: [...buildItem.cards] };
  } else if (buildItem) {
    const addedCards = items
      .filter((item) => item !== buildItem)
      .flatMap(itemCards);
    for (const item of items) {
      if (item.type === 'pile') removePileTop(state, item.player);
      else if (item.type === 'card') state.table = state.table.filter((tableItem) => tableItem.id !== item.id);
    }
    buildItem.cards.push(card, ...addedCards);
    buildItem.kind = 'augmented';
    const tableCards = addMatchingTableCardsToBuild(state, buildItem);
    const pileReturn = returnMatchingPileCardsToBuild(state, player, buildItem);
    const addedText = addedCards.length ? ` with ${addedCards.map(label).join(', ')}` : '';
    const additions = describeBuildAdditions(state, tableCards, pileReturn);
    const text = `${who} augmented the build of ${buildItem.value}${addedText}.${additions}`;
    state.log.push(text);
    lastMove = { player, type: 'build', text, cards: [card, ...addedCards, ...tableCards, ...pileReturn.cards] };
  } else {
    const total = cardValue(card) + items.map(itemValue).reduce((sum, item) => sum + item, 0);
    for (const item of items) {
      state.table = state.table.filter((tableItem) => tableItem.id !== item.id);
    }
    const build = {
      id: `b${state.nextBuildId++}`,
      type: 'build',
      cards: [card, ...items.flatMap(itemCards)],
      value: total,
      owner: player,
      kind: 'single',
    };
    state.table.push(build);
    const tableCards = addMatchingTableCardsToBuild(state, build);
    const pileReturn = returnMatchingPileCardsToBuild(state, player, build);
    const additions = describeBuildAdditions(state, tableCards, pileReturn);
    const text = `${who} built ${total}.${additions}`;
    state.log.push(text);
    lastMove = { player, type: 'build', text, cards: [...build.cards] };
  }

  state.lastMove = { ...lastMove, playedCard: card };
  state.moveHistory.push(state.lastMove);
  state.turn = (player + 1) % state.playerCount;
  if (state.hands.every((hand) => hand.length === 0)) {
    if (state.dealPhase === 'firstTen') {
      state.dealPhase = 'secondTen';
      deal(state);
      state.log.push('Second deal: 10 cards each.');
    } else {
      endRound(state);
    }
  }
}

function endRound(state) {
  if (state.lastCapture !== null) {
    const remaining = state.table.flatMap(itemCards);
    addCaptured(state, state.lastCapture, remaining);
  }
  state.table = [];

  const points = Array(state.playerCount).fill(0);
  const detail = Array.from({ length: state.playerCount }, () => []);
  const add = (player, amount, reason) => {
    points[player] += amount;
    detail[player].push(`${reason} (+${amount})`);
  };
  const cardCounts = state.captured.map((pile) => pile.length);
  const spadeCounts = state.captured.map((pile) => pile.filter((card) => card.suit === 'S').length);

  const mostCards = Math.max(...cardCounts);
  const cardLeaders = cardCounts
    .map((count, player) => (count === mostCards ? player : -1))
    .filter((player) => player >= 0);
  for (const player of cardLeaders) {
    add(player, cardLeaders.length === 1 ? 2 : 1, cardLeaders.length === 1 ? 'Most cards' : 'Most cards tie');
  }

  for (let player = 0; player < state.playerCount; player++) {
    if (spadeCounts[player] >= 5) add(player, 1, 'At least five spades');
  }

  for (let player = 0; player < state.playerCount; player++) {
    if (state.captured[player].some((card) => card.id === '2S')) add(player, 1, 'Spy two 2♠');
    if (state.captured[player].some((card) => card.id === '10D')) add(player, 2, 'Big ten 10♦');
    const aces = state.captured[player].filter((card) => card.rank === 'A').length;
    if (aces) add(player, aces, `${aces} Ace${aces > 1 ? 's' : ''}`);
  }

  for (let player = 0; player < state.playerCount; player++) {
    state.scores[player] += points[player];
  }
  state.summary = { points, detail, cards: cardCounts, spades: spadeCounts };

  const lowestRoundScore = Math.min(...points);
  const lowestPlayers = points
    .map((score, player) => (score === lowestRoundScore ? player : -1))
    .filter((player) => player >= 0);
  state.roundStarter = Array.from({ length: state.playerCount - 1 }, (_, step) =>
    (state.roundStarter + step + 1) % state.playerCount,
  ).find((player) => lowestPlayers.includes(player)) ?? state.roundStarter;

  const highestScore = Math.max(...state.scores);
  const tiedLeaders = state.scores.filter((score) => score === highestScore).length;
  state.phase = highestScore >= WIN_SCORE && tiedLeaders === 1 ? 'gameOver' : 'roundOver';
  state.log.push(`Round over. ${points.map((score, player) => `${playerName(state, player)} +${score}`).join(', ')}.`);
}

export function legalMoves(state, player) {
  const moves = [];
  for (const card of state.hands[player]) {
    const base = { cardId: card.id };
    if (!validate(state, player, { ...base, type: 'trail', tableIds: [] })) {
      moves.push({ ...base, type: 'trail', tableIds: [] });
    }

    const selectable = selectableIds(state, player);
    const itemCount = selectable.length;
    for (let mask = 1; mask < 1 << itemCount; mask++) {
      const tableIds = selectable.filter((_, index) => mask & (1 << index));

      for (const type of ['capture', 'build', 'top']) {
        if (!validate(state, player, { ...base, type, tableIds })) {
          moves.push({ ...base, type, tableIds });
        }
      }
    }
  }
  return moves;
}

export function publicState(state, viewerPlayer = 0) {
  if (!Number.isInteger(viewerPlayer) || viewerPlayer < 0 || viewerPlayer >= state.playerCount) {
    throw new Error('Choose a valid player perspective.');
  }
  return {
    id: state.id,
    phase: state.phase,
    turn: state.turn,
    round: state.round,
    playerCount: state.playerCount,
    mode: state.mode ?? 'bot',
    viewerPlayer,
    playerNames: state.playerNames ?? Array.from({ length: state.playerCount }, (_, player) => playerName(state, player)),
    difficulty: state.difficulty,
    scores: state.scores,
    table: state.table,
    hand: state.hands[viewerPlayer],
    opponentCounts: state.hands.map((hand, player) => (player === viewerPlayer ? 0 : hand.length)),
    deckCount: state.deck.length,
    capturedPile: state.captured.map((pile) => pile.slice(0, 12)),
    capturedCount: state.captured.map((pile) => pile.length),
    dealPhase: state.dealPhase,
    summary: state.summary,
    lastMove: state.lastMove,
    recentMoves: state.moveHistory.slice(-8),
    canUndo: state.mode !== 'online' && Boolean(state.undoState),
    log: state.log.slice(-12),
    winScore: WIN_SCORE,
  };
}
