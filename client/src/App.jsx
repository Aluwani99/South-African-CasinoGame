import { useEffect, useState } from 'react';
import { api } from './api.js';

const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const playerName = (player) => (player === 0 ? 'You' : `Bot ${player}`);
const moveKey = (game, move) =>
  `${game.id}:${game.round}:${move.player}:${move.playedCard?.id ?? ''}:${(move.cards ?? []).map((card) => card.id).join('-')}`;
const CAREER_STORAGE_KEY = 'south-african-casino.career-progress';
const ONLINE_SESSION_KEY = 'south-african-casino.online-session';
const DIFFICULTIES = [
  { id: 'easy', title: 'Easy', note: 'Relaxed play · learn the table' },
  { id: 'middle', title: 'Middle', note: 'Balanced moves · steady challenge' },
  { id: 'hard', title: 'Hard', note: 'Sharper captures · fewer giveaways' },
  { id: 'hardest', title: 'Hardest', note: 'Strong play · looks one move ahead' },
];
const RULE_STEPS = [
  {
    title: 'The goal',
    text: 'Be the first player to reach 21 points. Number cards keep their value and an Ace is worth 1.',
  },
  {
    title: 'Choose a move',
    text: 'Select a card in your hand, then choose Capture, TOP, Build, or Drift. The hint under your hand explains legal options.',
  },
  {
    title: 'Capture cards',
    text: 'Play a card to take matching table cards, or a valid group that adds to its value. Matching exposed cards from other players’ capture piles transfer automatically.',
  },
  {
    title: 'TOP and Build',
    text: 'TOP stacks a matching card. Build combines cards into a value you can capture later; keep a matching card in your hand. You can own one build at a time.',
  },
  {
    title: 'Drift and score',
    text: 'Drift leaves a card on the table. In the first deal, a player who owns a build may drift only when no other legal move is available. Rounds score cards, spades, 2♠, 10♦, and Aces.',
  },
];

function readCareerProgress() {
  const saved = window.localStorage.getItem(CAREER_STORAGE_KEY);
  if (!saved) return { points: 0, awardedRounds: [] };
  try {
    const progress = JSON.parse(saved);
    if (
      progress &&
      typeof progress === 'object' &&
      Number.isSafeInteger(progress.points) &&
      progress.points >= 0 &&
      Array.isArray(progress.awardedRounds) &&
      progress.awardedRounds.every((round) => typeof round === 'string')
    ) {
      return progress;
    }
    return { points: 0, awardedRounds: [] };
  } catch (error) {
    if (error instanceof SyntaxError) return { points: 0, awardedRounds: [] };
    throw error;
  }
}

function readOnlineSession() {
  const saved = window.localStorage.getItem(ONLINE_SESSION_KEY);
  if (!saved) return null;
  try {
    const session = JSON.parse(saved);
    if (
      session &&
      typeof session.sessionId === 'string' &&
      typeof session.playerToken === 'string' &&
      typeof session.matchmaking === 'boolean'
    ) {
      return session;
    }
    window.localStorage.removeItem(ONLINE_SESSION_KEY);
    return null;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    window.localStorage.removeItem(ONLINE_SESSION_KEY);
    return null;
  }
}

const cardValue = (card) => (card.rank === 'A' ? 1 : Number(card.rank));

function PlayerAvatar({ player, active = false, compact = false }) {
  return (
    <span
      className={`player-avatar tone-${player % 4} ${active ? 'active' : ''} ${compact ? 'compact' : ''}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" focusable="false">
        <circle className="avatar-disc" cx="24" cy="24" r="22" />
        <path className="avatar-body" d="M7 43c2-9 7.5-13 17-13s15 4 17 13" />
        <circle className="avatar-face" cx="24" cy="18" r="10" />
        <circle className="avatar-eye" cx="20.5" cy="17" r="1.25" />
        <circle className="avatar-eye" cx="27.5" cy="17" r="1.25" />
        <path className="avatar-smile" d="M21 21q3 2 6 0" />
      </svg>
    </span>
  );
}

function getCardHint(hand, selectedCardId, table, opponentPiles, selectedTableIds, playerNames = [], viewerPlayer = 0) {
  const getPlayerName = (player) => playerNames[player] ?? playerName(player);
  const card = hand.find((item) => item.id === selectedCardId);
  if (!card) return 'Choose a card from your hand, then select matching table cards.';

  const value = cardValue(card);
  const matchingPiles = opponentPiles
    .filter(({ pile }) => pile[0] && cardValue(pile[0]) === value);
  if (matchingPiles.length) {
    const matchingTableItem = table.some(
      (item) => (item.type === 'build' ? item.value : cardValue(item.card)) === value,
    );
    if (matchingTableItem) {
      return `Select the table card or build of ${value} and press Capture; matching exposed ${value} cards from opponents' piles transfer automatically. Do not select the pile.`;
    }
    const sources = matchingPiles.map(({ player }) => `${getPlayerName(player)}'s pile`).join(' or ');
    return `You cannot capture the top ${value} directly from ${sources}. It transfers automatically only when you capture a matching table card or build.`;
  }

  const takeover = table.find(
    (item) =>
      item.type === 'build' &&
      item.owner !== viewerPlayer &&
      item.kind !== 'augmented' &&
      item.value + value <= 10 &&
      hand.some(
        (handCard) =>
          handCard.id !== card.id && cardValue(handCard) === item.value + value,
      ),
  );
  if (takeover) {
    const newValue = takeover.value + value;
    return `Add this ${value} to the opponent's build of ${takeover.value} to take it over as ${newValue}. Keep a ${newValue} in your hand. Select the build and press Build.`;
  }

  const looseMatches = table
    .filter((item) => item.type === 'card' && cardValue(item.card) === value)
    .map((item) => `${item.card.rank}${SUIT[item.card.suit]}`);
  const buildMatches = table
    .filter((item) => item.type === 'build' && item.value === value)
    .map((item) => `build ${item.value}`);

  const captures = [...looseMatches, ...buildMatches];
  const hasTopReserve = hand.some(
    (handCard) => handCard.id !== card.id && cardValue(handCard) === value,
  );
  const matchingOwnBuild = table.find(
    (item) => item.type === 'build' && item.owner === viewerPlayer && item.value === value,
  );
  const tableCards = table.filter((item) => item.type === 'card').map((item) => item.card);
  const combinations = [];
  for (let mask = 1; mask < (1 << tableCards.length); mask++) {
    const selected = tableCards.filter((_, index) => mask & (1 << index));
    if (selected.length > 1 && selected.reduce((sum, item) => sum + cardValue(item), 0) === value) {
      combinations.push(selected.map((item) => `${item.rank}${SUIT[item.suit]}`).join(' + '));
      if (combinations.length === 3) break;
    }
  }

  const canTop =
    looseMatches.length > 0 &&
    hasTopReserve &&
    !table.some((item) => item.type === 'build' && item.value === value);
  if (looseMatches.length && !hasTopReserve) {
    if (combinations.length) {
      return `You can capture a loose ${value} and ${combinations[0]} together with this card; other loose ${value}s are collected automatically. TOP needs another ${value} in your hand.`;
    }
    return `You only have one ${value}: select the loose ${value} and Capture; other loose ${value}s are collected automatically. TOP needs another ${value} in your hand.`;
  }
  if (canTop && buildMatches.length) {
    if (combinations.length) {
      return `You can capture ${buildMatches.join(' or ')} or TOP a loose ${value}; you can also capture a loose ${value} and ${combinations[0]} together.`;
    }
    return `You can capture ${buildMatches.join(' or ')} or select a loose ${value} and choose TOP to stack it.`;
  }
  if (canTop) {
    if (combinations.length) {
      return `You can capture or TOP a loose ${value}; select it with ${combinations[0]} to capture both sets together.`;
    }
    return `Select the loose ${value}, then choose Capture to take it or TOP to make a build of ${value}.`;
  }
  if (matchingOwnBuild && hasTopReserve) {
    if (selectedTableIds.includes(matchingOwnBuild.id)) {
      return `Ready: press TOP to add this ${value} on your build of ${value}. Keep another ${value} in your hand.`;
    }
    return `Select your build of ${value}, then choose TOP to add this ${value}. Keep another ${value} in your hand.`;
  }
  if (captures.length) {
    if (combinations.length) {
      return `This ${card.rank}${SUIT[card.suit]} can capture ${captures.join(' or ')} or ${combinations.join(' or ')}. Select a matching ${value} and a set such as ${combinations[0]} together to capture both sets.`;
    }
    return `This ${card.rank}${SUIT[card.suit]} can capture ${captures.join(' or ')}.`;
  }

  if (combinations.length) {
    return `This ${card.rank}${SUIT[card.suit]} can capture ${combinations.join(' or ')}.`;
  }

  const ownBuild = table.find((item) => item.type === 'build' && item.owner === viewerPlayer);
  if (ownBuild) {
    const needed = ownBuild.value - value;
    if (needed > 0) {
      const looseCard = table.find(
        (item) => item.type === 'card' && cardValue(item.card) === needed,
      );
      if (looseCard) {
        const label = `${looseCard.card.rank}${SUIT[looseCard.card.suit]}`;
        const buildSelected = selectedTableIds.includes(ownBuild.id);
        const looseCardSelected = selectedTableIds.includes(looseCard.id);
        if (buildSelected && looseCardSelected) {
          return `Ready: press Build to add this ${value} and ${label} to your build of ${ownBuild.value}.`;
        }
        if (buildSelected) {
          return `Also select the table ${label}, then press Build to add this ${value} to your build of ${ownBuild.value}.`;
        }
        if (looseCardSelected) {
          return `Ready: press Build to add this ${value} and ${label} to your build of ${ownBuild.value}.`;
        }
        return `Add this ${value} and the table ${label} to your build of ${ownBuild.value}: select the build and ${label}, then press Build.`;
      }

      const matchingPile = opponentPiles
        .find(({ pile }) => pile[0] && cardValue(pile[0]) === needed);
      if (matchingPile) {
        const label = `${matchingPile.pile[0].rank}${SUIT[matchingPile.pile[0].suit]}`;
        const buildSelected = selectedTableIds.includes(ownBuild.id);
        const pileSelected = selectedTableIds.includes(`pile-${matchingPile.player}`);
        if (buildSelected && pileSelected) {
          return `Ready: press Build to add this ${value} and ${label} to your build of ${ownBuild.value}.`;
        }
        if (buildSelected) {
          return `Select ${getPlayerName(matchingPile.player)}'s top captured ${label}, then press Build to augment your build of ${ownBuild.value}.`;
        }
        if (pileSelected) {
          return `Ready: press Build to add this ${value} and ${label} to your build of ${ownBuild.value}.`;
        }
        return `Add this ${value} and ${getPlayerName(matchingPile.player)}'s top captured ${label} to your build of ${ownBuild.value}: select the build and that pile, then press Build.`;
      }
    }
  }

  if (value <= 10) {
    const buildPartners = hand
      .filter((item) => item.id !== card.id)
      .filter((item) => cardValue(item) === value)
      .length;
    if (buildPartners) {
      return `You may build ${value} if table cards plus this ${card.rank}${SUIT[card.suit]} reach ${value} and you keep a matching card.`;
    }
  }

  const availablePile = opponentPiles.find(({ pile }) => pile.length > 0);
  if (availablePile) {
    const top = availablePile.pile[0];
    return `An opponent's top capture is ${top.rank}${SUIT[top.suit]}. A build you own can use it with a card from your hand.`;
  }

  return `No direct capture found. You can build from matching table cards or drift this card.`;
}

function Card({ card, selected, onClick, mini = false, back = false, staticCard = false, draggable = false, onDragStart }) {
  const red = card?.suit === 'H' || card?.suit === 'D';
  if (back) return <div className={`card back ${mini ? 'mini' : ''}`} aria-hidden="true" />;
  if (staticCard) {
    return (
      <div className={`card ${red ? 'red' : ''} ${mini ? 'mini' : ''}`} aria-hidden="true">
        <span className="rank">{card.rank}</span>
        <span className="suit">{SUIT[card.suit]}</span>
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`card ${red ? 'red' : ''} ${selected ? 'selected' : ''} ${mini ? 'mini' : ''}`}
      onClick={onClick}
      disabled={!onClick}
      aria-pressed={selected}
      aria-label={`${card.rank} of ${card.suit}`}
      draggable={draggable}
      onDragStart={onDragStart}
    >
      <span className="rank">{card.rank}</span>
      <span className="suit">{SUIT[card.suit]}</span>
    </button>
  );
}

function CapturePile({ title, cards, count, opponent, selected, onClick }) {
  const top = cards?.[0];
  return (
    <div className="capture-zone">
      <span className="zone-label">{title}</span>
      <button
        type="button"
        className={`capture-pile ${selected ? 'selected' : ''}`}
        onClick={top && opponent ? onClick : undefined}
        disabled={!top || !opponent || !onClick}
        aria-label={`${title}, ${count} captured cards${top ? `, top card ${top.rank} of ${top.suit}` : ''}`}
      >
        {top ? (
          <Card card={top} mini staticCard />
        ) : (
          <span className="empty-pile">No cards</span>
        )}
        {count > 1 && <span className="pile-count">{count}</span>}
      </button>
      {opponent && top && (
        <span className="pile-action-hint">
          {selected ? 'Selected' : onClick ? 'Select top card' : 'Top card only'}
        </span>
      )}
    </div>
  );
}

function TableItem({ item, selected, onClick, ownerName, mine }) {
  if (item.type === 'card') {
    return <Card card={item.card} selected={selected} onClick={onClick} />;
  }
  return (
    <button
      type="button"
      className={`build ${selected ? 'selected' : ''}`}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={`Build ${item.value}, ${mine ? 'yours' : ownerName}'s`}
    >
      <div className="build-cards">
        {item.cards.map((card) => (
          <Card key={card.id} card={card} mini staticCard />
        ))}
      </div>
      <span className="build-tag">
        Build {item.value} · {mine ? 'Yours' : ownerName}{selected ? ' · Selected' : ''}
      </span>
    </button>
  );
}

export default function App() {
  const [game, setGame] = useState(null);
  const [captureEvents, setCaptureEvents] = useState([]);
  const [playMode, setPlayMode] = useState('bot');
  const [playerCount, setPlayerCount] = useState(2);
  const [difficulty, setDifficulty] = useState('easy');
  const [displayName, setDisplayName] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [onlineSession, setOnlineSession] = useState(readOnlineSession);
  const [onlineRoom, setOnlineRoom] = useState(null);
  const [careerProgress, setCareerProgress] = useState(readCareerProgress);
  const [handId, setHandId] = useState(null);
  const [tableIds, setTableIds] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHints, setShowHints] = useState(true);
  const [showGameMenu, setShowGameMenu] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [roomCodeCopied, setRoomCodeCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [rulesStep, setRulesStep] = useState(0);
  const [localHandoffOpen, setLocalHandoffOpen] = useState(false);

  useEffect(() => {
    if (!showRules && !showGameMenu && !showExitConfirm) return undefined;
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      if (showExitConfirm) setShowExitConfirm(false);
      else if (showGameMenu) setShowGameMenu(false);
      else setShowRules(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [showRules, showGameMenu, showExitConfirm]);

  useEffect(() => {
    if (game?.id) {
      setRulesStep(0);
      setShowRules(true);
    }
  }, [game?.id]);

  useEffect(() => {
    if (!onlineSession) {
      setOnlineRoom(null);
      return undefined;
    }
    let active = true;
    let inFlight = false;
    let knownMoveKeys = null;
    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const response = await api.onlineState(onlineSession.sessionId, onlineSession.playerToken);
        if (!active) return;
        setOnlineRoom(response);
        if (response.status === 'closed') {
          window.localStorage.removeItem(ONLINE_SESSION_KEY);
          setOnlineSession(null);
          setGame(null);
          setError(response.closedBy ? `${response.closedBy} ended the online game.` : 'The online game ended.');
          return;
        }
        setError('');
        const nextGame = response.game
          ? {
            ...response.game,
            mode: 'online',
            roomCode: response.roomCode,
            matchmaking: response.matchmaking,
            sessionId: response.sessionId,
          }
          : null;
        if (nextGame) {
          const nextMoves = nextGame.recentMoves ?? (nextGame.lastMove ? [nextGame.lastMove] : []);
          const nextMoveKeys = new Set(nextMoves.map((move) => moveKey(nextGame, move)));
          if (knownMoveKeys) {
            setCaptureEvents(
              nextMoves
                .filter((move) =>
                  move.player !== nextGame.viewerPlayer &&
                  move.type === 'capture' &&
                  !knownMoveKeys.has(moveKey(nextGame, move)),
                )
                .map((move) => ({ ...move, key: moveKey(nextGame, move) })),
            );
          }
          knownMoveKeys = nextMoveKeys;
        }
        setGame(nextGame);
      } catch (sessionError) {
        if (active) setError(sessionError.message);
      } finally {
        inFlight = false;
      }
    };
    refresh();
    const interval = window.setInterval(refresh, 1500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [onlineSession?.sessionId, onlineSession?.playerToken]);

  const updateCareerProgress = (nextGame, isUndo) => {
    if (nextGame?.mode !== 'bot' || (isUndo ? !game?.summary : !nextGame.summary)) return;
    const roundKey = `${nextGame.id}:${nextGame.round}`;
    const hadFinishedRound = game?.id === nextGame.id && game.phase !== 'playing';
    const isUndoingFinishedRound = isUndo && hadFinishedRound && nextGame.phase === 'playing';
    const isNewlyFinishedRound = nextGame.phase !== 'playing';
    const alreadyAwarded = careerProgress.awardedRounds.includes(roundKey);
    if ((!isNewlyFinishedRound || alreadyAwarded) && (!isUndoingFinishedRound || !alreadyAwarded)) return;

    const points = (isUndo ? game.summary : nextGame.summary).points[0] ?? 0;
    const awardedRounds = isUndoingFinishedRound
      ? careerProgress.awardedRounds.filter((key) => key !== roundKey)
      : [...careerProgress.awardedRounds, roundKey].slice(-128);
    const nextProgress = {
      points: Math.max(0, careerProgress.points + (isUndoingFinishedRound ? -points : points)),
      awardedRounds,
    };
    window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(nextProgress));
    setCareerProgress(nextProgress);
  };

  const run = async (action, isUndo = false, options = {}) => {
    setBusy(true);
    setError('');
    try {
      const response = await action();
      const nextGame = response?.sessionId && Object.hasOwn(response, 'game')
        ? response.game && {
          ...response.game,
          mode: 'online',
          roomCode: response.roomCode,
          matchmaking: response.matchmaking,
          sessionId: response.sessionId,
        }
        : response;
      if (!nextGame) throw new Error('The game is not ready yet.');
      if (response?.sessionId) setOnlineRoom(response);
      const previousMoves = game?.recentMoves ?? (game?.lastMove ? [game.lastMove] : []);
      const previousMoveKeys = new Set(previousMoves.map((move) => moveKey(game, move)));
      const nextMoves = nextGame.recentMoves ?? (nextGame.lastMove ? [nextGame.lastMove] : []);
      setCaptureEvents(
        nextMoves
          .filter((move) =>
            move.player !== (nextGame.viewerPlayer ?? 0) &&
            move.type === 'capture' &&
            !previousMoveKeys.has(moveKey(nextGame, move)),
          )
          .map((move) => ({ ...move, key: moveKey(nextGame, move) })),
      );
      updateCareerProgress(nextGame, isUndo);
      setGame(nextGame);
      setHandId(null);
      setTableIds([]);
      setLocalHandoffOpen(Boolean(options.handoff && nextGame.mode === 'local' && nextGame.phase === 'playing'));
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleTable = (id) => {
    setError('');
    setTableIds((ids) => (ids.includes(id) ? ids.filter((selected) => selected !== id) : [...ids, id]));
  };

  const play = (type, cardId = handId) => {
    if (!cardId) {
      setError('Choose a card from your hand first.');
      return;
    }
    const move = {
      type,
      cardId,
      tableIds: type === 'trail' ? [] : tableIds,
    };
    const action = game.mode === 'online' && onlineSession
      ? () => api.onlineMove(onlineSession.sessionId, onlineSession.playerToken, move)
      : () => api.move(game.id, move);
    run(action, false, { handoff: game.mode === 'local' });
  };

  const startOnlineSession = async (action) => {
    setBusy(true);
    setError('');
    try {
      const response = await action();
      const session = {
        sessionId: response.sessionId,
        playerToken: response.playerToken,
        matchmaking: response.matchmaking,
      };
      window.localStorage.setItem(ONLINE_SESSION_KEY, JSON.stringify(session));
      setOnlineSession(session);
      setOnlineRoom(response);
      setGame(response.game
        ? {
          ...response.game,
          mode: 'online',
          roomCode: response.roomCode,
          matchmaking: response.matchmaking,
          sessionId: response.sessionId,
        }
        : null);
    } catch (sessionError) {
      setError(sessionError.message);
    } finally {
      setBusy(false);
    }
  };

  const leaveOnlineSession = async () => {
    if (!onlineSession) return;
    setBusy(true);
    setError('');
    try {
      await api.leaveOnline(onlineSession.sessionId, onlineSession.playerToken);
      window.localStorage.removeItem(ONLINE_SESSION_KEY);
      setOnlineSession(null);
      setOnlineRoom(null);
      setGame(null);
      setCaptureEvents([]);
      setLocalHandoffOpen(false);
      setShowGameMenu(false);
      setShowExitConfirm(false);
    } catch (sessionError) {
      setError(sessionError.message);
    } finally {
      setBusy(false);
    }
  };

  const quitGame = async () => {
    setShowExitConfirm(false);
    setShowGameMenu(false);
    if (game.mode === 'online') {
      await leaveOnlineSession();
      return;
    }
    setGame(null);
    setCaptureEvents([]);
    setHandId(null);
    setTableIds([]);
    setError('');
  };

  const dropToAction = (event, type) => {
    event.preventDefault();
    const cardId = event.dataTransfer.getData('text/plain');
    if (cardId) play(type, cardId);
  };

  const dragOverAction = (event) => event.preventDefault();

  if (!game && onlineSession) {
    const waitingPlayerCount = onlineRoom?.playerCount ?? playerCount;
    return (
      <main className="start-screen online-wait-screen">
        <header className="lobby-header">
          <div className="lobby-brand">
            <div className="start-mark" aria-hidden="true"><span>A</span><span>♠</span></div>
            <div><span className="lobby-kicker">South African card table</span><strong>CASINO</strong></div>
          </div>
          <span className="career-pill">Online players</span>
        </header>
        <section className="online-wait-card">
          <span className="section-kicker">{onlineSession.matchmaking ? 'Public match' : 'Private room'}</span>
          <h1>{onlineSession.matchmaking ? 'Finding your table' : 'Invite your players'}</h1>
          {onlineRoom?.roomCode && (
            <div className="invite-code-panel">
              <span>Share this room code</span>
              <strong>{onlineRoom.roomCode}</strong>
              <button
                type="button"
                className="tool-button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(onlineRoom.roomCode);
                  } catch {
                    setError('Could not copy the code. Select and copy it manually.');
                  }
                }}
              >
                Copy code
              </button>
            </div>
          )}
          <p>
            {onlineSession.matchmaking
              ? `Looking for ${waitingPlayerCount} players. The game starts as soon as the table is full.`
              : 'The game starts automatically when every seat is filled.'}
          </p>
          <div className="waiting-player-list" aria-label="Players joined">
            {Array.from({ length: waitingPlayerCount }, (_, index) => {
              const joinedPlayer = onlineRoom?.players?.find((player) => player.player === index);
              return (
                <div className={joinedPlayer ? 'waiting-player joined' : 'waiting-player'} key={index}>
                  <span>Player {index + 1}</span>
                  <strong>{joinedPlayer?.name ?? 'Waiting for player'}</strong>
                </div>
              );
            })}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="tool-button lobby-return" disabled={busy} onClick={leaveOnlineSession}>
            Leave and return
          </button>
        </section>
      </main>
    );
  }

  if (!game) {
    return (
      <main className="start-screen">
        <header className="lobby-header">
          <div className="lobby-brand">
            <div className="start-mark" aria-hidden="true"><span>A</span><span>♠</span></div>
            <div>
              <span className="lobby-kicker">South African card table</span>
              <strong>CASINO</strong>
            </div>
          </div>
          <div className="career-pill">
            <span className="career-star" aria-hidden="true">✦</span>
            <span><strong>{careerProgress.points.toLocaleString()}</strong> career points</span>
          </div>
        </header>

        <section className="lobby-hero">
          <div className="lobby-copy">
            <p className="eyebrow">The table is yours</p>
            <h1>Play your way<br /><span>to the top.</span></h1>
            <p className="intro">Gather your people, choose your challenge, and make every card count.</p>
            <div className="lobby-feature-row">
              <span><i /> 2–4 players</span>
              <span><i /> First to 21</span>
              <span><i /> Built for South Africa</span>
            </div>
          </div>
          <div className="lobby-art" aria-hidden="true">
            <div className="art-glow" />
            <div className="art-card art-card-back">♠</div>
            <div className="art-card art-card-front"><strong>A</strong><span>♥</span><small>A</small></div>
            <div className="art-chip">SA<br /><span>TABLE</span></div>
          </div>
        </section>

        <section className="career-track" aria-label="Career score">
          <div className="career-track-copy">
            <div>
              <span className="section-kicker">Your career</span>
              <strong>Lifetime career points</strong>
            </div>
            <span className="career-count">{careerProgress.points.toLocaleString()} <i>points</i></span>
          </div>
          <span className="career-footnote">Points earned at the end of each round add to your career total. All difficulty levels are available.</span>
        </section>

        <section className="lobby-options">
          <div className="lobby-section-heading">
            <div><span className="section-kicker">01 · Choose how to play</span><h2>Game mode</h2></div>
          </div>
          <div className="play-mode-picker" role="group" aria-label="Game mode">
            {[
              { id: 'bot', title: 'Play with bots', note: 'Solo game against computer players' },
              { id: 'local', title: 'Pass and play', note: 'Share one device with friends' },
              { id: 'online', title: 'Play online', note: 'Invite friends or find a public match' },
            ].map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`play-mode-card ${playMode === mode.id ? 'selected' : ''}`}
                aria-pressed={playMode === mode.id}
                onClick={() => {
                  setPlayMode(mode.id);
                  setError('');
                }}
              >
                <strong>{mode.title}</strong>
                <span>{mode.note}</span>
                <small>{playMode === mode.id ? 'Selected' : 'Choose'}</small>
              </button>
            ))}
          </div>

          {playMode === 'bot' && (
            <>
              <div className="lobby-section-heading">
                <div><span className="section-kicker">02 · Set your challenge</span><h2>Bot difficulty</h2></div>
              </div>
              <div className="difficulty-picker" role="group" aria-label="Bot difficulty">
                {DIFFICULTIES.map((level, index) => (
                  <button
                    key={level.id}
                    type="button"
                    className={`difficulty-card ${difficulty === level.id ? 'selected' : ''}`}
                    aria-pressed={difficulty === level.id}
                    onClick={() => setDifficulty(level.id)}
                  >
                    <span className="difficulty-level">LEVEL 0{index + 1}</span>
                    <strong>{level.title}</strong>
                    <span className="difficulty-note">{level.note}</span>
                    <span className="difficulty-state">{difficulty === level.id ? 'Selected' : 'Available'}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="lobby-bottom-row">
            <div>
              <div className="lobby-section-heading player-heading">
                <div><span className="section-kicker">{playMode === 'bot' ? '03' : '02'} · Set your table</span><h2>Players</h2></div>
              </div>
              <div className="player-count-picker" role="group" aria-label="Number of players">
                {[2, 3, 4].map((count) => (
                  <button
                    key={count}
                    type="button"
                    className={playerCount === count ? 'player-count selected' : 'player-count'}
                    aria-pressed={playerCount === count}
                    onClick={() => setPlayerCount(count)}
                  >
                    <strong>{count} players</strong>
                    <span>
                      {playMode === 'bot'
                        ? `You + ${count - 1} ${count === 2 ? 'bot' : 'bots'}`
                        : playMode === 'local' ? 'Shared device' : 'Online players'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {playMode === 'online' ? (
              <div className="online-entry">
                <label className="online-name-field">
                  Your display name
                  <input value={displayName} maxLength={20} onChange={(event) => setDisplayName(event.target.value)} />
                </label>
                <div className="online-entry-actions">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => startOnlineSession(() => api.createOnlineRoom(playerCount, displayName))}
                  >
                    Create invite room
                  </button>
                  <button
                    type="button"
                    className="online-secondary"
                    disabled={busy}
                    onClick={() => startOnlineSession(() => api.findOnlineMatch(playerCount, displayName))}
                  >
                    Find public match
                  </button>
                </div>
                <div className="room-join-row">
                  <input
                    aria-label="Invite code"
                    placeholder="Enter room code"
                    value={roomCodeInput}
                    maxLength={8}
                    onChange={(event) => setRoomCodeInput(event.target.value.toUpperCase())}
                  />
                  <button
                    type="button"
                    className="online-secondary"
                    disabled={busy}
                    onClick={() => {
                      const code = roomCodeInput.trim();
                      if (!code) {
                        setError('Enter the invite code first.');
                        return;
                      }
                      startOnlineSession(() => api.joinOnlineRoom(code, displayName));
                    }}
                  >
                    Join room
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="primary start-game-button"
                onClick={() => run(() => api.newGame(playerCount, difficulty, playMode))}
                disabled={busy}
              >
                <span>{playMode === 'local' ? 'Start pass-and-play' : 'Start a game'}</span><b aria-hidden="true">→</b>
              </button>
            )}
          </div>
        </section>
        {error && <p className="error" role="alert">{error}</p>}
        <footer className="lobby-footer"><span>♠</span> A South African table, wherever you play <span>♥</span></footer>
      </main>
    );
  }

  const viewerPlayer = game.viewerPlayer ?? 0;
  const getPlayerName = (player) => game.playerNames?.[player] ?? playerName(player);
  const opponentPiles = game.capturedPile
    .map((pile, player) => ({ pile, player }))
    .filter(({ player }) => player !== viewerPlayer);
  const myTurn = game.phase === 'playing' && game.turn === viewerPlayer;
  if (localHandoffOpen && game.mode === 'local') {
    return (
      <main className="start-screen handoff-screen">
        <section className="handoff-card">
          <span className="section-kicker">Pass the device</span>
          <div className="handoff-avatar"><PlayerAvatar player={viewerPlayer} active /></div>
          <h1>Hand over to {getPlayerName(viewerPlayer)}</h1>
          <p>Make sure the next player is ready before revealing their cards.</p>
          <button type="button" className="primary" onClick={() => setLocalHandoffOpen(false)}>
            I’m ready
          </button>
        </section>
      </main>
    );
  }
  const latestMoveKey = game.lastMove ? moveKey(game, game.lastMove) : null;
  const captureEventKeys = new Set(captureEvents.map((event) => event.key));
  const recentMoves = (game.recentMoves ?? (game.lastMove ? [game.lastMove] : []))
    .filter((move) => {
      const key = moveKey(game, move);
      return key === latestMoveKey || captureEventKeys.has(key);
    })
    .reverse();
  return (
    <main className="casino">
      <header className="game-header">
        <div className="game-brand">
          <div className="brand-mark" aria-hidden="true">
            <span>A</span><span>♠</span>
            <div className="sa-colour-bars">
              <i /><i /><i /><i /><i /><i />
            </div>
          </div>
          <div className="brand-copy">
            <span className="brand-eyebrow">South African card table</span>
            <h1>Casino</h1>
          </div>
        </div>
        <div className="match-meta">
          <span className="difficulty-chip">
            {game.mode === 'bot'
              ? DIFFICULTIES.find((level) => level.id === game.difficulty)?.title ?? 'Middle'
              : game.mode === 'local' ? 'Pass and play' : game.roomCode ? `Room ${game.roomCode}` : 'Public match'}
          </span>
          <span className="round-chip">Round {game.round}</span>
          <span>{game.dealPhase === 'firstTen'
            ? 'First ten'
            : game.dealPhase === 'secondTen'
              ? 'Second ten'
              : game.dealPhase === 'singleThirteen'
                ? '13 cards'
                : '10 cards'}</span>
          <span>First to {game.winScore}</span>
          <button
            type="button"
            className="help-button menu-trigger"
            aria-haspopup="dialog"
            aria-expanded={showGameMenu}
            onClick={() => {
              setRoomCodeCopied(false);
              setShowGameMenu(true);
            }}
          >
            <span aria-hidden="true">☰</span> Menu
          </button>
          <button type="button" className="help-button" onClick={() => {
            setRulesStep(0);
            setShowRules(true);
          }}>
            <span aria-hidden="true">?</span> How to play
          </button>
        </div>
      </header>

      <div className="game-shell">
        <aside className="player-rail" aria-label="Players at the table">
          <div className="rail-heading">
            <span>At the table</span>
            <span>{game.playerCount} seats</span>
          </div>
          <div className="rail-players">
            {game.scores.map((score, player) => {
              const isActive = game.phase === 'playing' && game.turn === player;
              const handCount = player === viewerPlayer ? game.hand.length : game.opponentCounts[player];
              return (
                <div
                  className={`rail-player ${isActive ? 'active' : ''} ${player === viewerPlayer ? 'human' : ''}`}
                  key={player}
                >
                  <PlayerAvatar player={player} active={isActive} />
                  <div className="rail-player-copy">
                    <strong>Player {player + 1}</strong>
                    <span>{getPlayerName(player)}</span>
                  </div>
                  <div className="rail-score">
                    <strong>{score}</strong>
                    <span>PTS</span>
                  </div>
                  <div className="rail-stats">
                    <span>{isActive ? 'Playing now' : 'At the table'}</span>
                    <span>{handCount} hand · {game.capturedCount[player]} captured</span>
                  </div>
                </div>
              );
            })}
          </div>
          <section className={`last-move ${recentMoves.length ? '' : 'empty'}`} aria-live="polite">
            {recentMoves.length ? (
              <div className="recent-moves">
                <div className="move-feed-heading">Last move</div>
                {recentMoves.map((move, index) => (
                  <div className="last-move-entry" key={`${move.player}-${move.text}-${index}`}>
                    <div className="last-move-copy">
                      <span className="last-move-label">{getPlayerName(move.player)}</span>
                      <span>{move.text}</span>
                    </div>
                    {move.playedCard && (
                      <div className="last-move-played">
                        <span>Played</span>
                        <Card card={move.playedCard} mini staticCard />
                      </div>
                    )}
                    {move.type === 'capture' && move.cards.length > 0 && (
                      <div className="last-move-cards" aria-label="Cards taken from the table or opponent piles">
                        {move.cards.slice(0, 6).map((card) => (
                          <Card key={card.id} card={card} mini staticCard />
                        ))}
                        {move.cards.length > 6 && (
                          <span className="more-cards">+{move.cards.length - 6}</span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <span className="last-move-placeholder">The last move will appear here.</span>
            )}
          </section>
          <div className="rail-footer">
            <span className="south-africa-dot" />
            <span>South Africa · First to {game.winScore}</span>
          </div>
        </aside>

        <div className="game-stage">
      <section className="opponent-row" aria-label="Opponent area">
        <div className="opponent-seats">
          {game.scores.map((score, player) => {
            if (player === viewerPlayer) return null;
            return (
              <div className="opponent-seat" key={player}>
                <div className="opponent-identity">
                  <PlayerAvatar player={player} active={game.phase === 'playing' && game.turn === player} compact />
                  <div>
                    <span className="seat-number">Player {player + 1}</span>
                    <span className="bot-name">{getPlayerName(player)} · {score} pts</span>
                  </div>
                </div>
                <div className="opponent-hand">
                  {Array.from({ length: Math.min(game.opponentCounts[player], 3) }, (_, cardIndex) => (
                    <Card key={cardIndex} back mini />
                  ))}
                  <span className="hand-count">{game.opponentCounts[player]}</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="deck">
          {game.deckCount > 0 ? (
            <>
              <Card back mini />
              <span>{game.deckCount}</span>
            </>
          ) : (
            <span className="empty-deck">Deck empty</span>
          )}
        </div>
      </section>

      <section className="table-layout" aria-label="Table layout">
        <div className="table-sheen" />
        <div className={`table-center-mark ${game.table.length ? '' : 'empty'}`} aria-hidden="true">
          <span>♠ · ♥</span>
          <strong>CASINO</strong>
          <small>SOUTH AFRICAN CARD TABLE</small>
        </div>
        <div className="table-capture-corners" aria-label="Players' captured cards">
          {game.scores.map((_, player) => {
            const captureEvent = captureEvents.find((event) => event.player === player);
            const captureKey = captureEvent?.key ?? player;
            return (
              <div className={`table-pile-corner corner-player-${player} ${captureEvent ? 'capture-event' : ''}`} key={captureKey}>
                <div className="corner-player-label">
                  <PlayerAvatar player={player} compact />
                  <span>Player {player + 1}{player === viewerPlayer ? ' · You' : ''}</span>
                </div>
                <CapturePile
                  title="Captured"
                  cards={game.capturedPile[player]}
                  count={game.capturedCount[player]}
                  opponent={player !== viewerPlayer}
                  selected={tableIds.includes(`pile-${player}`)}
                  onClick={myTurn && player !== viewerPlayer ? () => toggleTable(`pile-${player}`) : undefined}
                />
                {captureEvent && (
                  <div className="capture-feedback" key={captureKey} aria-hidden="true">
                    <strong>{getPlayerName(player)} captured</strong>
                    <div className="capture-feedback-cards">
                      {captureEvent.playedCard && <Card card={captureEvent.playedCard} mini staticCard />}
                      <span className="capture-feedback-arrow">→</span>
                      {captureEvent.cards.slice(0, 3).map((card) => (
                        <Card key={card.id} card={card} mini staticCard />
                      ))}
                      {captureEvent.cards.length > 3 && (
                        <span className="more-cards">+{captureEvent.cards.length - 3}</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="table-cards-area">
          {game.table.length === 0 ? (
            <p className="empty-layout">The table is clear</p>
          ) : (
            game.table.map((item) => (
              <TableItem
                key={item.id}
                item={item}
                selected={tableIds.includes(item.id)}
                ownerName={getPlayerName(item.owner)}
                mine={item.owner === viewerPlayer}
                onClick={myTurn ? () => toggleTable(item.id) : undefined}
              />
            ))
          )}
        </div>
      </section>

      <section className="player-row" aria-label={`${getPlayerName(viewerPlayer)}'s hand`}>
        <div className="hand-area">
          <div className="turn-status">
            <PlayerAvatar player={viewerPlayer} active={myTurn} compact />
            <div className="human-status-copy">
              <span className="seat-number">
                {game.mode === 'bot' ? 'Player 1 · You' : `${getPlayerName(viewerPlayer)} · ${game.mode === 'local' ? 'Pass and play' : 'You'}`}
              </span>
              <span className="turn-copy">
                <span className={myTurn ? 'turn-light active' : 'turn-light'} />
                {myTurn
                  ? game.mode === 'local' ? `${getPlayerName(viewerPlayer)}'s turn` : 'Your turn'
                  : game.phase === 'playing' ? `${getPlayerName(game.turn)} is playing` : 'Round complete'}
              </span>
            </div>
          </div>
          <div className="hand">
            {game.hand.map((card) => (
              <Card
                key={card.id}
                card={card}
                selected={handId === card.id}
                onClick={myTurn ? () => {
                  setError('');
                  setHandId(card.id);
                } : undefined}
                draggable={myTurn}
                onDragStart={(event) => event.dataTransfer.setData('text/plain', card.id)}
              />
            ))}
          </div>
          {myTurn && showHints && (
            <p className="move-hint">
              {getCardHint(game.hand, handId, game.table, opponentPiles, tableIds, game.playerNames ?? [], viewerPlayer)}
            </p>
          )}
          <div className="game-tools">
            <button
              type="button"
              className="tool-button"
              disabled={!game.canUndo || busy}
              onClick={() => run(() => api.undo(game.id), true, { handoff: game.mode === 'local' })}
            >
              Undo turn
            </button>
            <button
              type="button"
              className="tool-button"
              aria-pressed={showHints}
              onClick={() => setShowHints((visible) => !visible)}
            >
              {showHints ? 'Hide hints' : 'Hints'}
            </button>
          </div>
        </div>

        {game.phase === 'playing' && (
          <div className="action-panel" role="group" aria-label="Choose your move">
            <button
              className="action primary"
              disabled={!myTurn || busy}
              title="Take matching cards from the table."
              onClick={() => play('capture')}
              onDragOver={dragOverAction}
              onDrop={(event) => dropToAction(event, 'capture')}
            >
              <strong>Take cards</strong><small>Capture</small>
            </button>
            <button
              className="action"
              disabled={!myTurn || busy}
              title="Stack a matching card onto a loose card or your own build."
              onClick={() => play('top')}
              onDragOver={dragOverAction}
              onDrop={(event) => dropToAction(event, 'top')}
            >
              <strong>Stack card</strong><small>TOP</small>
            </button>
            <button
              className="action"
              disabled={!myTurn || busy}
              title="Combine cards into a build you can capture later."
              onClick={() => play('build')}
              onDragOver={dragOverAction}
              onDrop={(event) => dropToAction(event, 'build')}
            >
              <strong>Build a set</strong><small>Build</small>
            </button>
            <button
              className="action"
              disabled={!myTurn || busy}
              title="Put one card on the table."
              onClick={() => play('trail')}
            >
              <strong>Leave a card</strong><small>Drift</small>
            </button>
          </div>
        )}
      </section>

      {error && <p className="error table-error" role="alert">{error}</p>}

      <ol className="game-log" aria-label="Game log">
        {game.log.map((entry, index) => <li key={`${entry}-${index}`}>{entry}</li>)}
      </ol>
        </div>
      </div>

      {showGameMenu && (
        <div
          className="game-menu-overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowGameMenu(false);
          }}
        >
          <section className="game-menu-dialog" role="dialog" aria-modal="true" aria-labelledby="game-menu-title">
            <header className="game-menu-header">
              <div>
                <span className="section-kicker">At the table</span>
                <h2 id="game-menu-title">Game menu</h2>
              </div>
              <button
                type="button"
                className="rules-close"
                aria-label="Close game menu"
                autoFocus
                onClick={() => setShowGameMenu(false)}
              >
                ×
              </button>
            </header>
            <div className="game-menu-actions">
              <button
                type="button"
                className="game-menu-action"
                onClick={() => {
                  setHandId(null);
                  setTableIds([]);
                  setShowGameMenu(false);
                }}
              >
                Clear card selection
              </button>
              {game.canUndo && (
                <button
                  type="button"
                  className="game-menu-action"
                  disabled={busy}
                  onClick={() => {
                    setShowGameMenu(false);
                    run(() => api.undo(game.id), true, { handoff: game.mode === 'local' });
                  }}
                >
                  Undo last turn
                </button>
              )}
              {game.mode === 'online' && game.roomCode && (
                <button
                  type="button"
                  className="game-menu-action"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(game.roomCode);
                      setRoomCodeCopied(true);
                      setError('');
                    } catch {
                      setRoomCodeCopied(false);
                      setError('Could not copy the room code. Select and copy it manually.');
                    }
                  }}
                >
                  {roomCodeCopied ? 'Room code copied' : `Copy room code · ${game.roomCode}`}
                </button>
              )}
              <button
                type="button"
                className="game-menu-action"
                onClick={() => {
                  setShowGameMenu(false);
                  setRulesStep(0);
                  setShowRules(true);
                }}
              >
                How to play
              </button>
            </div>
            <fieldset className="game-settings">
              <legend>Settings</legend>
              <label>
                <input type="checkbox" checked={showHints} onChange={(event) => setShowHints(event.target.checked)} />
                <span>Show move hints</span>
              </label>
            </fieldset>
            <div className="game-menu-footer">
              <button type="button" className="game-menu-quit" onClick={() => setShowExitConfirm(true)}>
                Exit game
              </button>
            </div>
          </section>
        </div>
      )}

      {showExitConfirm && (
        <div
          className="game-exit-overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowExitConfirm(false);
          }}
        >
          <section className="game-exit-dialog" role="alertdialog" aria-modal="true" aria-labelledby="exit-game-title">
            <span className="section-kicker">Leave the table?</span>
            <h2 id="exit-game-title">Exit this game?</h2>
            <p>Your current game progress will be lost when you return to the lobby.</p>
            {game.mode === 'online' && (
              <p className="online-exit-warning">This will also end the online match for the other players.</p>
            )}
            <div className="game-exit-actions">
              <button type="button" className="online-secondary" onClick={() => setShowExitConfirm(false)}>
                Keep playing
              </button>
              <button type="button" className="game-menu-quit" disabled={busy} onClick={quitGame}>
                Quit to lobby
              </button>
            </div>
          </section>
        </div>
      )}

      {showRules && (
        <div
          className="rules-overlay"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setShowRules(false);
          }}
        >
          <section className="rules-dialog" role="dialog" aria-modal="true" aria-labelledby="rules-title">
            <header className="rules-header">
              <div>
                <span className="section-kicker">Quick guide · Step {rulesStep + 1} of {RULE_STEPS.length}</span>
                <h2 id="rules-title">{RULE_STEPS[rulesStep].title}</h2>
              </div>
              <button
                type="button"
                className="rules-close"
                aria-label="Close instructions"
                autoFocus
                onClick={() => setShowRules(false)}
              >
                ×
              </button>
            </header>
            <div className="rules-progress" aria-label={`Instruction ${rulesStep + 1} of ${RULE_STEPS.length}`}>
              {RULE_STEPS.map((step, index) => (
                <span className={index <= rulesStep ? 'complete' : ''} key={step.title} />
              ))}
            </div>
            <p className="rules-step-text">{RULE_STEPS[rulesStep].text}</p>
            <div className="rules-footer">
              <button
                type="button"
                className="online-secondary"
                disabled={rulesStep === 0}
                onClick={() => setRulesStep((step) => Math.max(0, step - 1))}
              >
                Back
              </button>
              <span>{rulesStep + 1} / {RULE_STEPS.length}</span>
              {rulesStep < RULE_STEPS.length - 1 ? (
                <button type="button" className="primary" onClick={() => setRulesStep((step) => step + 1)}>
                  Next
                </button>
              ) : (
                <button type="button" className="primary" onClick={() => setShowRules(false)}>
                  Start playing
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {game.phase !== 'playing' && (
        <section className="summary" role="dialog" aria-label="Round summary">
          <p className="eyebrow">{game.phase === 'gameOver' ? 'Match complete' : 'Round complete'}</p>
          <h2>
            {game.phase === 'gameOver'
              ? `${getPlayerName(game.scores.indexOf(Math.max(...game.scores)))} wins`
              : 'Scoreboard'}
          </h2>
          <div className="round-score">
            {game.summary.points.map((points, player) => (
              <div className="round-score-player" key={player}>
                <strong>{points}</strong>
                <span>{getPlayerName(player)}</span>
              </div>
            ))}
          </div>
          <div className="score-detail">
            {game.summary.detail.map((details, player) => (
              <ul key={player}>
                <li>{getPlayerName(player)}</li>
                {details.map((detail) => <li key={detail}>{detail}</li>)}
              </ul>
            ))}
          </div>
          {game.phase === 'roundOver' ? (
            <>
              {game.mode === 'bot' && (
                <p className="career-earned">You earned {game.summary.points[0]} career points this round.</p>
              )}
              <button
                className="primary"
                onClick={() => run(
                  () => game.mode === 'online'
                    ? api.onlineNextRound(onlineSession.sessionId, onlineSession.playerToken)
                    : api.nextRound(game.id),
                  false,
                  { handoff: game.mode === 'local' },
                )}
              >
                Deal next round
              </button>
              {game.mode === 'online' ? (
                <button className="tool-button lobby-return" disabled={busy} onClick={leaveOnlineSession}>Leave online game</button>
              ) : (
                <button className="tool-button lobby-return" onClick={() => setGame(null)}>Return to lobby</button>
              )}
            </>
          ) : (
            <>
              {game.mode === 'bot' && (
                <p className="career-earned">You earned {game.summary.points[0]} career points this round.</p>
              )}
              {game.mode === 'online' ? (
                <button className="primary" disabled={busy} onClick={leaveOnlineSession}>Leave online game</button>
              ) : (
                <>
                  <button
                    className="primary"
                    onClick={() => run(() => api.newGame(game.playerCount, game.difficulty, game.mode))}
                  >
                    Play again
                  </button>
                  <button className="tool-button lobby-return" onClick={() => setGame(null)}>Choose another table</button>
                </>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}
