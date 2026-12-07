import { useEffect, useState } from 'react';
import { api } from './api.js';

const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const playerName = (player) => (player === 0 ? 'You' : `Bot ${player}`);
const moveKey = (game, move) =>
  `${game.id}:${game.round}:${move.player}:${move.playedCard?.id ?? ''}:${(move.cards ?? []).map((card) => card.id).join('-')}`;
const CAREER_STORAGE_KEY = 'south-african-casino.career-progress';
const DIFFICULTIES = [
  { id: 'easy', title: 'Easy', note: 'Relaxed play · learn the table' },
  { id: 'middle', title: 'Middle', note: 'Balanced moves · steady challenge' },
  { id: 'hard', title: 'Hard', note: 'Sharper captures · fewer giveaways' },
  { id: 'hardest', title: 'Hardest', note: 'Strong play · looks one move ahead' },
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

function getCardHint(hand, selectedCardId, table, opponentPiles, selectedTableIds) {
  const card = hand.find((item) => item.id === selectedCardId);
  if (!card) return 'Choose a card from your hand, then select matching table cards.';

  const value = cardValue(card);
  const matchingPiles = opponentPiles
    .map((pile, index) => ({ pile, player: index + 1 }))
    .filter(({ pile }) => pile[0] && cardValue(pile[0]) === value);
  if (matchingPiles.length) {
    const matchingTableItem = table.some(
      (item) => (item.type === 'build' ? item.value : cardValue(item.card)) === value,
    );
    if (matchingTableItem) {
      return `Select the table card or build of ${value} and press Capture; matching exposed ${value} cards from opponents' piles transfer automatically. Do not select the pile.`;
    }
    const sources = matchingPiles.map(({ player }) => `${playerName(player)}'s pile`).join(' or ');
    return `You cannot capture the top ${value} directly from ${sources}. It transfers automatically only when you capture a matching table card or build.`;
  }

  const takeover = table.find(
    (item) =>
      item.type === 'build' &&
      item.owner !== 0 &&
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
    (item) => item.type === 'build' && item.owner === 0 && item.value === value,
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

  const ownBuild = table.find((item) => item.type === 'build' && item.owner === 0);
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
        .map((pile, index) => ({ pile, player: index + 1 }))
        .find(({ pile }) => pile[0] && cardValue(pile[0]) === needed);
      if (matchingPile) {
        const label = `${matchingPile.pile[0].rank}${SUIT[matchingPile.pile[0].suit]}`;
        const buildSelected = selectedTableIds.includes(ownBuild.id);
        const pileSelected = selectedTableIds.includes(`pile-${matchingPile.player}`);
        if (buildSelected && pileSelected) {
          return `Ready: press Build to add this ${value} and ${label} to your build of ${ownBuild.value}.`;
        }
        if (buildSelected) {
          return `Select ${playerName(matchingPile.player)}'s top captured ${label}, then press Build to augment your build of ${ownBuild.value}.`;
        }
        if (pileSelected) {
          return `Ready: press Build to add this ${value} and ${label} to your build of ${ownBuild.value}.`;
        }
        return `Add this ${value} and ${playerName(matchingPile.player)}'s top captured ${label} to your build of ${ownBuild.value}: select the build and that pile, then press Build.`;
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

  const availablePile = opponentPiles?.find((pile) => pile.length > 0);
  if (availablePile) {
    const top = availablePile[0];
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

function TableItem({ item, selected, onClick }) {
  if (item.type === 'card') {
    return <Card card={item.card} selected={selected} onClick={onClick} />;
  }
  return (
    <button
      type="button"
      className={`build ${selected ? 'selected' : ''}`}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={`Build ${item.value}, ${item.owner === 0 ? 'yours' : playerName(item.owner)}`}
    >
      <div className="build-cards">
        {item.cards.map((card) => (
          <Card key={card.id} card={card} mini staticCard />
        ))}
      </div>
      <span className="build-tag">
        Build {item.value} · {item.owner === 0 ? 'Yours' : 'Theirs'}{selected ? ' · Selected' : ''}
      </span>
    </button>
  );
}

export default function App() {
  const [game, setGame] = useState(null);
  const [captureEvents, setCaptureEvents] = useState([]);
  const [playerCount, setPlayerCount] = useState(2);
  const [difficulty, setDifficulty] = useState('easy');
  const [careerProgress, setCareerProgress] = useState(readCareerProgress);
  const [handId, setHandId] = useState(null);
  const [tableIds, setTableIds] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showHints, setShowHints] = useState(true);
  const [showRules, setShowRules] = useState(false);

  useEffect(() => {
    if (!showRules) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setShowRules(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [showRules]);

  const updateCareerProgress = (nextGame, isUndo) => {
    if (!nextGame || (isUndo ? !game?.summary : !nextGame.summary)) return;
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

  const run = async (action, isUndo = false) => {
    setBusy(true);
    setError('');
    try {
      const nextGame = await action();
      const previousMoves = game?.recentMoves ?? (game?.lastMove ? [game.lastMove] : []);
      const previousMoveKeys = new Set(previousMoves.map((move) => moveKey(game, move)));
      const nextMoves = nextGame.recentMoves ?? (nextGame.lastMove ? [nextGame.lastMove] : []);
      setCaptureEvents(
        nextMoves
          .filter((move) => move.player > 0 && move.type === 'capture' && !previousMoveKeys.has(moveKey(nextGame, move)))
          .map((move) => ({ ...move, key: moveKey(nextGame, move) })),
      );
      updateCareerProgress(nextGame, isUndo);
      setGame(nextGame);
      setHandId(null);
      setTableIds([]);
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
    run(() => api.move(game.id, {
      type,
      cardId,
      tableIds: type === 'trail' ? [] : tableIds,
    }));
  };

  const dropToAction = (event, type) => {
    event.preventDefault();
    const cardId = event.dataTransfer.getData('text/plain');
    if (cardId) play(type, cardId);
  };

  const dragOverAction = (event) => event.preventDefault();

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
            <div><span className="section-kicker">01 · Choose your challenge</span><h2>Difficulty</h2></div>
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

          <div className="lobby-bottom-row">
            <div>
              <div className="lobby-section-heading player-heading">
                <div><span className="section-kicker">02 · Set your table</span><h2>Players</h2></div>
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
                    <span>You + {count - 1} {count === 2 ? 'bot' : 'bots'}</span>
                  </button>
                ))}
              </div>
            </div>
            <button
              className="primary start-game-button"
              onClick={() => run(() => api.newGame(playerCount, difficulty))}
              disabled={busy}
            >
              <span>Start a game</span><b aria-hidden="true">→</b>
            </button>
          </div>
        </section>
        {error && <p className="error" role="alert">{error}</p>}
        <footer className="lobby-footer"><span>♠</span> A South African table, wherever you play <span>♥</span></footer>
      </main>
    );
  }

  const myTurn = game.phase === 'playing' && game.turn === 0;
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
          <span className="difficulty-chip">{DIFFICULTIES.find((level) => level.id === game.difficulty)?.title ?? 'Middle'}</span>
          <span className="round-chip">Round {game.round}</span>
          <span>{game.dealPhase === 'firstTen'
            ? 'First ten'
            : game.dealPhase === 'secondTen'
              ? 'Second ten'
              : game.dealPhase === 'singleThirteen'
                ? '13 cards'
                : '10 cards'}</span>
          <span>First to {game.winScore}</span>
          <button type="button" className="help-button" onClick={() => setShowRules(true)}>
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
              const handCount = player === 0 ? game.hand.length : game.opponentCounts[player];
              return (
                <div
                  className={`rail-player ${isActive ? 'active' : ''} ${player === 0 ? 'human' : ''}`}
                  key={player}
                >
                  <PlayerAvatar player={player} active={isActive} />
                  <div className="rail-player-copy">
                    <strong>Player {player + 1}</strong>
                    <span>{playerName(player)}</span>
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
                      <span className="last-move-label">{playerName(move.player)}</span>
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
          {game.scores.slice(1).map((score, index) => {
            const player = index + 1;
            return (
              <div className="opponent-seat" key={player}>
                <div className="opponent-identity">
                  <PlayerAvatar player={player} active={game.phase === 'playing' && game.turn === player} compact />
                  <div>
                    <span className="seat-number">Player {player + 1}</span>
                    <span className="bot-name">{playerName(player)} · {score} pts</span>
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
                  <span>Player {player + 1}{player === 0 ? ' · You' : ''}</span>
                </div>
                <CapturePile
                  title="Captured"
                  cards={game.capturedPile[player]}
                  count={game.capturedCount[player]}
                  opponent={player !== 0}
                  selected={tableIds.includes(`pile-${player}`)}
                  onClick={myTurn && player !== 0 ? () => toggleTable(`pile-${player}`) : undefined}
                />
                {captureEvent && (
                  <div className="capture-feedback" key={captureKey} aria-hidden="true">
                    <strong>{playerName(player)} captured</strong>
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
                onClick={myTurn ? () => toggleTable(item.id) : undefined}
              />
            ))
          )}
        </div>
      </section>

      <section className="player-row" aria-label="Your hand">
        <div className="hand-area">
          <div className="turn-status">
            <PlayerAvatar player={0} active={myTurn} compact />
            <div className="human-status-copy">
              <span className="seat-number">Player 1 · You</span>
              <span className="turn-copy">
                <span className={myTurn ? 'turn-light active' : 'turn-light'} />
                {myTurn ? 'Your turn' : game.phase === 'playing' ? `${playerName(game.turn)} is playing` : 'Round complete'}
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
              {getCardHint(game.hand, handId, game.table, game.capturedPile.slice(1), tableIds)}
            </p>
          )}
          <div className="game-tools">
            <button
              type="button"
              className="tool-button"
              disabled={!game.canUndo || busy}
              onClick={() => run(() => api.undo(game.id), true)}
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
                <span className="section-kicker">Quick guide</span>
                <h2 id="rules-title">How to play Casino</h2>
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
            <p className="rules-intro">
              Be the first to reach {game.winScore} points. Choose a card from your hand, then choose a move.
              Number cards keep their value; an Ace is worth 1.
            </p>
            <ol className="rules-moves">
              <li><strong>Take cards — Capture</strong><span>Match the card you play to a table card, or take a valid group with the same total. Matching exposed pile cards are collected too.</span></li>
              <li><strong>Stack a card — TOP</strong><span>Place a matching card on a loose table card or your own build. Keep another card of that value in your hand.</span></li>
              <li><strong>Build a set — Build</strong><span>Combine your card with table cards to make a value you can capture later. You can own one build at a time and must keep a matching card.</span></li>
              <li><strong>Leave a card — Drift</strong><span>Put one card on the table without taking or building. During the first deal, a player with a build may drift only when no other legal move is available.</span></li>
            </ol>
            <div className="rules-footer">
              <span>Tip: select a hand card to see move hints.</span>
              <button type="button" className="primary" onClick={() => setShowRules(false)}>Back to game</button>
            </div>
          </section>
        </div>
      )}

      {game.phase !== 'playing' && (
        <section className="summary" role="dialog" aria-label="Round summary">
          <p className="eyebrow">{game.phase === 'gameOver' ? 'Match complete' : 'Round complete'}</p>
          <h2>
            {game.phase === 'gameOver'
              ? `${playerName(game.scores.indexOf(Math.max(...game.scores)))} wins`
              : 'Scoreboard'}
          </h2>
          <div className="round-score">
            {game.summary.points.map((points, player) => (
              <div className="round-score-player" key={player}>
                <strong>{points}</strong>
                <span>{playerName(player)}</span>
              </div>
            ))}
          </div>
          <div className="score-detail">
            {game.summary.detail.map((details, player) => (
              <ul key={player}>
                <li>{playerName(player)}</li>
                {details.map((detail) => <li key={detail}>{detail}</li>)}
              </ul>
            ))}
          </div>
          {game.phase === 'roundOver' ? (
            <>
              <p className="career-earned">You earned {game.summary.points[0]} career points this round.</p>
              <button className="primary" onClick={() => run(() => api.nextRound(game.id))}>Deal next round</button>
              <button className="tool-button lobby-return" onClick={() => setGame(null)}>Return to lobby</button>
            </>
          ) : (
            <>
              <p className="career-earned">You earned {game.summary.points[0]} career points this round.</p>
              <button className="primary" onClick={() => run(() => api.newGame(game.playerCount, game.difficulty))}>Play again</button>
              <button className="tool-button lobby-return" onClick={() => setGame(null)}>Choose another table</button>
            </>
          )}
        </section>
      )}
    </main>
  );
}
