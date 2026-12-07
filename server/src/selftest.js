import assert from 'node:assert/strict';
import { newGame, startRound, applyMove, legalMoves, validate, publicState } from './engine.js';
import { botTurn } from './bot.js';

function verifyTopCapture() {
  const state = newGame();
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.deck = [];
  state.hands = [
    [
      { id: '5H', rank: '5', suit: 'H' },
      { id: '5D', rank: '5', suit: 'D' },
    ],
    [{ id: '5S', rank: '5', suit: 'S' }],
  ];
  state.table = [{ id: '5C', type: 'card', card: { id: '5C', rank: '5', suit: 'C' } }];

  assert.ok(legalMoves(state, 0).some((move) => move.type === 'top' && move.tableIds[0] === '5C'));
  applyMove(state, 0, { type: 'top', cardId: '5H', tableIds: ['5C'] });
  assert.equal(state.table[0].type, 'build');
  assert.equal(state.table[0].value, 5);
  assert.equal(state.table[0].owner, 0);

  applyMove(state, 1, { type: 'capture', cardId: '5S', tableIds: [state.table[0].id] });
  const capturedIds = state.captured[1].map((card) => card.id);
  for (const id of ['5S', '5H', '5C']) assert.ok(capturedIds.includes(id));
}

function verifyTopOwnBuildKeepsItsValue() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '8C', rank: '8', suit: 'C' },
      { id: '8D', rank: '8', suit: 'D' },
      { id: '5S', rank: '5', suit: 'S' },
      { id: '5C', rank: '5', suit: 'C' },
    ],
    [{ id: '6S', rank: '6', suit: 'S' }],
  ];
  state.table = [
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '5H', rank: '5', suit: 'H' },
        { id: '3D', rank: '3', suit: 'D' },
      ],
      value: 8,
      owner: 0,
    },
    { id: '5D', type: 'card', card: { id: '5D', rank: '5', suit: 'D' } },
  ];

  const topOwnBuild = { type: 'top', cardId: '8C', tableIds: ['b1'] };
  assert.equal(validate(state, 0, topOwnBuild), null);
  const fullHand = state.hands[0];
  state.hands[0] = [fullHand[0]];
  assert.match(validate(state, 0, topOwnBuild), /another 8 in your hand/);
  state.hands[0] = fullHand;
  applyMove(state, 0, topOwnBuild);

  const build = state.table.find((item) => item.id === 'b1');
  assert.equal(build.value, 8);
  assert.equal(build.owner, 0);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['5H', '3D', '8C']);
  assert.match(state.lastMove.text, /topped their build of 8 with 8♣/);

  state.turn = 0;
  assert.match(
    validate(state, 0, { type: 'top', cardId: '5S', tableIds: ['5D'] }),
    /already have a build of 8/,
  );
}

function verifyTopNeedsReserveCaptureCard() {
  const state = newGame();
  state.turn = 0;
  state.hands = [[{ id: '10H', rank: '10', suit: 'H' }], []];
  state.table = [{ id: '10C', type: 'card', card: { id: '10C', rank: '10', suit: 'C' } }];

  assert.match(validate(state, 0, { type: 'top', cardId: '10H', tableIds: ['10C'] }), /another 10/);
  assert.equal(validate(state, 0, { type: 'capture', cardId: '10H', tableIds: ['10C'] }), null);
}

function verifyCapturingMultipleSetsFromRoundLayout() {
  const state = newGame();
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '9H', rank: '9', suit: 'H' },
      { id: '10D', rank: '10', suit: 'D' },
      { id: '8C', rank: '8', suit: 'C' },
    ],
    [{ id: '6S', rank: '6', suit: 'S' }],
  ];
  state.table = [
    { id: '9C', type: 'card', card: { id: '9C', rank: '9', suit: 'C' } },
    { id: '7D', type: 'card', card: { id: '7D', rank: '7', suit: 'D' } },
    { id: '8S', type: 'card', card: { id: '8S', rank: '8', suit: 'S' } },
    { id: 'AH', type: 'card', card: { id: 'AH', rank: 'A', suit: 'H' } },
  ];

  const examples = [
    { cardId: '9H', tableIds: ['9C', '8S', 'AH'] },
    { cardId: '10D', tableIds: ['9C', 'AH'] },
    { cardId: '8C', tableIds: ['7D', 'AH'] },
  ];
  for (const move of examples) {
    const capture = { type: 'capture', ...move };
    assert.equal(validate(state, 0, capture), null);
    assert.ok(legalMoves(state, 0).some((candidate) =>
      candidate.type === 'capture' &&
      candidate.cardId === move.cardId &&
      candidate.tableIds.length === move.tableIds.length &&
      move.tableIds.every((id) => candidate.tableIds.includes(id)),
    ));
  }

  applyMove(state, 0, { type: 'capture', ...examples[0] });
  for (const id of ['9H', '9C', '8S', 'AH']) {
    assert.ok(state.captured[0].some((card) => card.id === id));
  }
  assert.deepEqual(state.table.map((item) => item.id), ['7D']);
}

function verifyFirstDealBuildDriftFallback() {
  const state = newGame();
  state.turn = 0;
  state.dealPhase = 'firstTen';
  state.hands = [
    [
      { id: '8S', rank: '8', suit: 'S' },
      { id: '5D', rank: '5', suit: 'D' },
    ],
    [],
  ];
  state.table = [
    {
      id: 'b1',
      type: 'build',
      cards: [
        { id: '7C', rank: '7', suit: 'C' },
        { id: '2D', rank: '2', suit: 'D' },
      ],
      value: 9,
      owner: 0,
    },
    { id: '2C', type: 'card', card: { id: '2C', rank: '2', suit: 'C' } },
  ];

  const drift = { type: 'trail', cardId: '8S', tableIds: [] };
  assert.equal(validate(state, 0, drift), null);

  state.hands[0] = [{ id: '5D', rank: '5', suit: 'D' }];
  state.table.push({ id: '4D', type: 'card', card: { id: '4D', rank: '4', suit: 'D' } });
  assert.equal(validate(state, 0, { type: 'build', cardId: '5D', tableIds: ['b1', '4D'] }), null);
  assert.match(
    validate(state, 0, { type: 'trail', cardId: '5D', tableIds: [] }),
    /cannot drift while you own a build of 9/,
  );

  state.dealPhase = 'secondTen';
  assert.equal(validate(state, 0, { type: 'trail', cardId: '5D', tableIds: [] }), null);
}

function verifyBuildCaptureKeepsConstituentCards() {
  const state = newGame();
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.deck = [];
  state.hands = [[{ id: '9H', rank: '9', suit: 'H' }], []];
  state.table = [{
    id: 'b1',
    type: 'build',
    cards: [
      { id: '7C', rank: '7', suit: 'C' },
      { id: '2D', rank: '2', suit: 'D' },
    ],
    value: 9,
    owner: 1,
  }];

  applyMove(state, 0, { type: 'capture', cardId: '9H', tableIds: ['b1'] });
  const capturedIds = state.captured[0].map((card) => card.id);
  for (const id of ['9H', '7C', '2D']) assert.ok(capturedIds.includes(id));
}

function verifyCaptureAutomaticallyTakesMatchingLooseCards() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [{ id: '6S', rank: '6', suit: 'S' }],
    [{ id: '5H', rank: '5', suit: 'H' }],
  ];
  state.table = [
    { id: '5C', type: 'card', card: { id: '5C', rank: '5', suit: 'C' } },
    { id: 'AH', type: 'card', card: { id: 'AH', rank: 'A', suit: 'H' } },
    { id: '6D', type: 'card', card: { id: '6D', rank: '6', suit: 'D' } },
    { id: '6C', type: 'card', card: { id: '6C', rank: '6', suit: 'C' } },
  ];
  state.captured[1] = [
    { id: '6H', rank: '6', suit: 'H' },
    { id: '3D', rank: '3', suit: 'D' },
  ];

  const move = { type: 'capture', cardId: '6S', tableIds: ['5C', 'AH'] };
  assert.equal(validate(state, 0, move), null);
  applyMove(state, 0, move);

  for (const id of ['6S', '5C', 'AH', '6D', '6C', '6H']) {
    assert.ok(state.captured[0].some((card) => card.id === id));
  }
  assert.deepEqual(state.captured[1].map((card) => card.id), ['3D']);
  assert.deepEqual(state.table, []);
  assert.deepEqual(state.lastMove.cards.map((card) => card.id), ['5C', 'AH', '6D', '6C', '6H']);
  assert.match(state.lastMove.text, /automatically took 6♦, 6♣ from the table and automatically took 6♥ from Bot 1's capture pile/);
}

function verifyCaptureTransfersOpponentPileTop() {
  const state = newGame(3);
  state.turn = 0;
  state.dealPhase = 'singleThirteen';
  state.deck = [];
  state.hands = [[{ id: '5H', rank: '5', suit: 'H' }], [], []];
  state.table = [];
  state.captured = [
    [],
    [
      { id: '5C', rank: '5', suit: 'C' },
      { id: '3D', rank: '3', suit: 'D' },
    ],
    [{ id: '7S', rank: '7', suit: 'S' }],
  ];

  const directPileCapture = { type: 'capture', cardId: '5H', tableIds: ['pile-1'] };
  assert.match(validate(state, 0, directPileCapture), /transfers automatically/);
  assert.ok(!legalMoves(state, 0).some((move) =>
    move.type === 'capture' && move.tableIds.includes('pile-1'),
  ));

  state.table = [{ id: '5D', type: 'card', card: { id: '5D', rank: '5', suit: 'D' } }];
  applyMove(state, 0, { type: 'capture', cardId: '5H', tableIds: ['5D'] });
  assert.deepEqual(state.captured[0].map((card) => card.id), ['5H', '5D', '5C']);
  assert.deepEqual(state.captured[1].map((card) => card.id), ['3D']);
  assert.deepEqual(state.captured[2].map((card) => card.id), ['7S']);
  assert.match(state.lastMove.text, /automatically took 5♣ from Bot 1's capture pile/);
  const allCapturedIds = state.captured.flat().map((card) => card.id);
  assert.equal(new Set(allCapturedIds).size, allCapturedIds.length);

  const view = publicState(state);
  assert.equal(view.capturedCount[0], 3);
  assert.equal(view.capturedCount[1], 1);
  assert.equal(view.capturedPile[0][2].id, '5C');
  assert.equal(view.capturedPile[1][0].id, '3D');
}

function verifyPlayerCanCapturePreviouslyCapturedNine() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.deck = [];
  state.hands = [
    [{ id: '9H', rank: '9', suit: 'H' }],
    [{ id: '9S', rank: '9', suit: 'S' }],
  ];
  state.table = [
    { id: '4C', type: 'card', card: { id: '4C', rank: '4', suit: 'C' } },
    { id: '5D', type: 'card', card: { id: '5D', rank: '5', suit: 'D' } },
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [{ id: '9C', rank: '9', suit: 'C' }],
      value: 9,
      owner: 0,
    },
  ];

  applyMove(state, 0, { type: 'capture', cardId: '9H', tableIds: ['4C', '5D'] });
  assert.equal(state.captured[0][0].id, '9H');

  const directPileCapture = { type: 'capture', cardId: '9S', tableIds: ['pile-0'] };
  assert.match(validate(state, 1, directPileCapture), /transfers automatically/);
  const captureTableNine = { type: 'capture', cardId: '9S', tableIds: ['b1'] };
  assert.equal(validate(state, 1, captureTableNine), null);
  assert.ok(legalMoves(state, 1).some((move) =>
    move.type === 'capture' && move.cardId === '9S' && move.tableIds.includes('b1'),
  ));
  applyMove(state, 1, captureTableNine);

  assert.ok(state.captured[1].some((card) => card.id === '9H'));
  assert.ok(state.captured[1].some((card) => card.id === '9C'));
  assert.ok(!state.captured[0].some((card) => card.id === '9H'));
  assert.deepEqual(state.captured[0].map((card) => card.id), ['4C', '5D']);
  assert.match(state.lastMove.text, /automatically took 9♥ from You's capture pile/);
}

function verifyCaptureAutomaticallyTakesMatchingPileTops() {
  const state = newGame(3);
  state.turn = 0;
  state.dealPhase = 'singleThirteen';
  state.hands = [
    [
      { id: '9H', rank: '9', suit: 'H' },
      { id: '8D', rank: '8', suit: 'D' },
    ],
    [{ id: '5S', rank: '5', suit: 'S' }],
    [{ id: '6S', rank: '6', suit: 'S' }],
  ];
  state.table = [{ id: '9C', type: 'card', card: { id: '9C', rank: '9', suit: 'C' } }];
  state.captured = [
    [],
    [
      { id: '9S', rank: '9', suit: 'S' },
      { id: '4C', rank: '4', suit: 'C' },
    ],
    [
      { id: '9D', rank: '9', suit: 'D' },
      { id: '5C', rank: '5', suit: 'C' },
    ],
  ];

  applyMove(state, 0, { type: 'capture', cardId: '9H', tableIds: ['9C'] });

  for (const id of ['9H', '9C', '9S', '9D']) {
    assert.ok(state.captured[0].some((capturedCard) => capturedCard.id === id));
  }
  assert.deepEqual(state.captured[1].map((capturedCard) => capturedCard.id), ['4C']);
  assert.deepEqual(state.captured[2].map((capturedCard) => capturedCard.id), ['5C']);
  assert.deepEqual(state.lastMove.cards.map((capturedCard) => capturedCard.id), ['9C', '9S', '9D']);
  assert.match(state.lastMove.text, /automatically took 9♠, 9♦ from Bot 1 and Bot 2's capture piles/);
}

function verifyCaptureBuildAutomaticallyTakesMatchingPileTop() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '7H', rank: '7', suit: 'H' },
      { id: '8D', rank: '8', suit: 'D' },
    ],
    [{ id: '6S', rank: '6', suit: 'S' }],
  ];
  state.table = [{
    id: 'b1',
    type: 'build',
    kind: 'single',
    cards: [
      { id: '4C', rank: '4', suit: 'C' },
      { id: '3D', rank: '3', suit: 'D' },
    ],
    value: 7,
    owner: 1,
  }];
  state.captured = [
    [],
    [
      { id: '7S', rank: '7', suit: 'S' },
      { id: '5C', rank: '5', suit: 'C' },
    ],
  ];

  applyMove(state, 0, { type: 'capture', cardId: '7H', tableIds: ['b1'] });

  for (const id of ['7H', '4C', '3D', '7S']) {
    assert.ok(state.captured[0].some((capturedCard) => capturedCard.id === id));
  }
  assert.deepEqual(state.captured[1].map((capturedCard) => capturedCard.id), ['5C']);
  assert.deepEqual(state.lastMove.cards.map((capturedCard) => capturedCard.id), ['4C', '3D', '7S']);
  assert.match(state.lastMove.text, /automatically took 7♠ from Bot 1's capture pile/);
}

function verifyBuildingReturnsMatchingPileTopToBuild() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '5H', rank: '5', suit: 'H' },
      { id: '9H', rank: '9', suit: 'H' },
      { id: '8D', rank: '8', suit: 'D' },
    ],
    [{ id: '6S', rank: '6', suit: 'S' }],
  ];
  state.table = [{ id: '4D', type: 'card', card: { id: '4D', rank: '4', suit: 'D' } }];
  state.captured = [
    [],
    [
      { id: '9C', rank: '9', suit: 'C' },
      { id: '3H', rank: '3', suit: 'H' },
    ],
  ];

  applyMove(state, 0, { type: 'build', cardId: '5H', tableIds: ['4D'] });

  const build = state.table.find((item) => item.type === 'build');
  assert.equal(build.value, 9);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['5H', '4D', '9C']);
  assert.deepEqual(state.captured[1].map((card) => card.id), ['3H']);
  assert.deepEqual(state.lastMove.cards.map((card) => card.id), ['5H', '4D', '9C']);
  assert.match(state.lastMove.text, /Added 9♣ returned from Bot 1's capture pile to the build/);
}

function verifyBuildingAddsMatchingTableCardAndPileTop() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '6H', rank: '6', suit: 'H' },
      { id: '10S', rank: '10', suit: 'S' },
      { id: '7C', rank: '7', suit: 'C' },
    ],
    [{ id: '5D', rank: '5', suit: 'D' }],
  ];
  state.table = [
    { id: '10H', type: 'card', card: { id: '10H', rank: '10', suit: 'H' } },
    { id: '4D', type: 'card', card: { id: '4D', rank: '4', suit: 'D' } },
  ];
  state.captured = [
    [],
    [
      { id: '10C', rank: '10', suit: 'C' },
      { id: '3S', rank: '3', suit: 'S' },
    ],
  ];

  applyMove(state, 0, { type: 'build', cardId: '6H', tableIds: ['4D'] });

  const build = state.table.find((item) => item.type === 'build');
  assert.equal(build.value, 10);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['10H', '6H', '4D', '10C']);
  assert.deepEqual(state.table.map((item) => item.id), [build.id]);
  assert.deepEqual(state.captured[1].map((card) => card.id), ['3S']);
  assert.deepEqual(state.lastMove.cards.map((card) => card.id), ['10H', '6H', '4D', '10C']);
  assert.match(state.lastMove.text, /matching 10♥ from the table and 10♣ returned from Bot 1's capture pile/);
}

function verifyBuildingReturnsAllMatchingCardsFromOpponentPile() {
  const state = newGame(4);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '3H', rank: '3', suit: 'H' },
      { id: '10S', rank: '10', suit: 'S' },
    ],
    [{ id: '5C', rank: '5', suit: 'C' }],
    [{ id: '6C', rank: '6', suit: 'C' }],
    [{ id: '9C', rank: '9', suit: 'C' }],
  ];
  state.table = [{ id: '7D', type: 'card', card: { id: '7D', rank: '7', suit: 'D' } }];
  state.captured = [
    [],
    [
      { id: '10C', rank: '10', suit: 'C' },
      { id: '3S', rank: '3', suit: 'S' },
      { id: '10D', rank: '10', suit: 'D' },
      { id: '4C', rank: '4', suit: 'C' },
    ],
    [
      { id: '10H', rank: '10', suit: 'H' },
      { id: '2C', rank: '2', suit: 'C' },
    ],
    [],
  ];

  applyMove(state, 0, { type: 'build', cardId: '3H', tableIds: ['7D'] });

  const build = state.table.find((item) => item.type === 'build');
  assert.equal(build.value, 10);
  assert.deepEqual(build.cards.map((card) => card.id), ['3H', '7D', '10C', '10D', '10H']);
  assert.deepEqual(state.captured[1].map((card) => card.id), ['3S', '4C']);
  assert.deepEqual(state.captured[2].map((card) => card.id), ['2C']);
  assert.deepEqual(state.lastMove.cards.map((card) => card.id), ['3H', '7D', '10C', '10D', '10H']);
  assert.match(state.lastMove.text, /10♣, 10♦, 10♥ returned from Bot 1 and Bot 2's capture piles/);
}

function verifyAugmentingOwnBuildWithLooseCard() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '7H', rank: '7', suit: 'H' },
      { id: '8D', rank: '8', suit: 'D' },
    ],
    [{ id: '9S', rank: '9', suit: 'S' }],
  ];
  state.table = [
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '6C', rank: '6', suit: 'C' },
        { id: '3D', rank: '3', suit: 'D' },
      ],
      value: 9,
      owner: 0,
    },
    { id: '2S', type: 'card', card: { id: '2S', rank: '2', suit: 'S' } },
  ];

  const move = { type: 'build', cardId: '7H', tableIds: ['b1', '2S'] };
  assert.equal(validate(state, 0, move), null);
  assert.ok(legalMoves(state, 0).some((candidate) =>
    candidate.type === 'build' && candidate.cardId === '7H' &&
    candidate.tableIds.includes('b1') && candidate.tableIds.includes('2S'),
  ));
  applyMove(state, 0, move);

  const build = state.table.find((item) => item.id === 'b1');
  assert.equal(build.value, 9);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['6C', '3D', '7H', '2S']);
}

function verifyContinuingToAugmentOwnBuild() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '5H', rank: '5', suit: 'H' },
      { id: '9S', rank: '9', suit: 'S' },
      { id: '2C', rank: '2', suit: 'C' },
    ],
    [{ id: '3C', rank: '3', suit: 'C' }],
  ];
  state.table = [
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '2D', rank: '2', suit: 'D' },
        { id: '7C', rank: '7', suit: 'C' },
      ],
      value: 9,
      owner: 0,
    },
    { id: '4D', type: 'card', card: { id: '4D', rank: '4', suit: 'D' } },
    { id: '7D', type: 'card', card: { id: '7D', rank: '7', suit: 'D' } },
  ];

  const firstAugment = { type: 'build', cardId: '5H', tableIds: ['b1', '4D'] };
  assert.equal(validate(state, 0, firstAugment), null);
  applyMove(state, 0, firstAugment);
  assert.deepEqual(state.table.find((item) => item.id === 'b1').cards.map((card) => card.id), [
    '2D', '7C', '5H', '4D',
  ]);

  state.turn = 0;
  const secondAugment = { type: 'build', cardId: '2C', tableIds: ['b1', '7D'] };
  assert.equal(validate(state, 0, secondAugment), null);
  applyMove(state, 0, secondAugment);
  const build = state.table.find((item) => item.id === 'b1');
  assert.equal(build.value, 9);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['2D', '7C', '5H', '4D', '2C', '7D']);
  assert.deepEqual(state.hands[0].map((card) => card.id), ['9S']);
}

function verifyLooseCardsAutomaticallyAugmentMatchingOwnBuild() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '4D', rank: '4', suit: 'D' },
      { id: '7S', rank: '7', suit: 'S' },
    ],
    [{ id: '8C', rank: '8', suit: 'C' }],
  ];
  state.table = [
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '3D', rank: '3', suit: 'D' },
        { id: '4C', rank: '4', suit: 'C' },
      ],
      value: 7,
      owner: 0,
    },
    { id: '3C', type: 'card', card: { id: '3C', rank: '3', suit: 'C' } },
  ];

  const move = { type: 'build', cardId: '4D', tableIds: ['3C'] };
  assert.equal(validate(state, 0, move), null);
  applyMove(state, 0, move);

  const build = state.table.find((item) => item.id === 'b1');
  assert.equal(build.value, 7);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['3D', '4C', '4D', '3C']);
  assert.equal(state.table.some((item) => item.type === 'build' && item.id !== 'b1'), false);
}

function verifyPlayerCanOnlyOwnOneBuildButCanCaptureOpponentBuild() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '3H', rank: '3', suit: 'H' },
      { id: '10D', rank: '10', suit: 'D' },
      { id: '5C', rank: '5', suit: 'C' },
      { id: '5H', rank: '5', suit: 'H' },
    ],
    [{ id: '8S', rank: '8', suit: 'S' }],
  ];
  state.table = [
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '2D', rank: '2', suit: 'D' },
        { id: '5D', rank: '5', suit: 'D' },
      ],
      value: 7,
      owner: 0,
    },
    {
      id: 'b2',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '6S', rank: '6', suit: 'S' },
        { id: '4C', rank: '4', suit: 'C' },
      ],
      value: 10,
      owner: 1,
    },
    { id: '4D', type: 'card', card: { id: '4D', rank: '4', suit: 'D' } },
    { id: '5S', type: 'card', card: { id: '5S', rank: '5', suit: 'S' } },
  ];

  assert.match(
    validate(state, 0, { type: 'build', cardId: '3H', tableIds: ['5S'] }),
    /already have a build of 7/,
  );
  assert.match(
    validate(state, 0, { type: 'top', cardId: '5C', tableIds: ['5S'] }),
    /already have a build of 7/,
  );
  assert.equal(validate(state, 0, { type: 'build', cardId: '3H', tableIds: ['b1', '4D'] }), null);
  assert.equal(validate(state, 0, { type: 'capture', cardId: '10D', tableIds: ['b2'] }), null);

  applyMove(state, 0, { type: 'capture', cardId: '10D', tableIds: ['b2'] });
  assert.ok(state.table.some((item) => item.id === 'b1' && item.owner === 0));
  assert.ok(!state.table.some((item) => item.id === 'b2'));
  assert.deepEqual(state.captured[0].map((card) => card.id), ['10D', '4C', '6S']);
}

function verifyAugmentingOwnBuildWithOpponentPileTop() {
  const state = newGame(2);
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: 'AC', rank: 'A', suit: 'C' },
      { id: '8D', rank: '8', suit: 'D' },
    ],
    [{ id: '10S', rank: '10', suit: 'S' }],
  ];
  state.table = [{
    id: 'b1',
    type: 'build',
    kind: 'single',
    cards: [
      { id: '4D', rank: '4', suit: 'D' },
      { id: '5H', rank: '5', suit: 'H' },
      { id: 'AS', rank: 'A', suit: 'S' },
    ],
    value: 10,
    owner: 0,
  }];
  state.captured = [
    [],
    [
      { id: '9H', rank: '9', suit: 'H' },
      { id: '4C', rank: '4', suit: 'C' },
    ],
  ];

  const move = { type: 'build', cardId: 'AC', tableIds: ['pile-1'] };
  assert.equal(validate(state, 0, move), null);
  assert.ok(legalMoves(state, 0).some((candidate) =>
    candidate.type === 'build' && candidate.cardId === 'AC' &&
    candidate.tableIds.length === 1 && candidate.tableIds.includes('pile-1'),
  ));
  applyMove(state, 0, move);

  const build = state.table.find((item) => item.id === 'b1');
  assert.equal(build.value, 10);
  assert.equal(build.kind, 'augmented');
  assert.deepEqual(build.cards.map((card) => card.id), ['4D', '5H', 'AS', 'AC', '9H']);
  assert.deepEqual(state.captured[1].map((card) => card.id), ['4C']);
  assert.deepEqual(state.lastMove.cards.map((card) => card.id), ['AC', '9H']);
  assert.match(state.lastMove.text, /augmented the build of 10 with 9♥/);
}

function verifyTakingOverOpponentBuild() {
  const state = newGame();
  state.turn = 0;
  state.dealPhase = 'secondTen';
  state.hands = [
    [
      { id: '2H', rank: '2', suit: 'H' },
      { id: '9S', rank: '9', suit: 'S' },
    ],
    [{ id: '9D', rank: '9', suit: 'D' }],
  ];
  state.table = [{
    id: 'b1',
    type: 'build',
    kind: 'single',
    cards: [
      { id: '5C', rank: '5', suit: 'C' },
      { id: '2C', rank: '2', suit: 'C' },
    ],
    value: 7,
    owner: 1,
  }];

  assert.equal(validate(state, 0, { type: 'build', cardId: '2H', tableIds: ['b1'] }), null);
  state.hands[0] = [state.hands[0][0]];
  assert.match(validate(state, 0, { type: 'build', cardId: '2H', tableIds: ['b1'] }), /need another 9/);
  state.hands[0].push({ id: '9S', rank: '9', suit: 'S' });

  applyMove(state, 0, { type: 'build', cardId: '2H', tableIds: ['b1'] });
  assert.equal(state.table[0].value, 9);
  assert.equal(state.table[0].owner, 0);
  assert.deepEqual(state.table[0].cards.map((card) => card.id), ['5C', '2C', '2H']);
  assert.match(state.lastMove.text, /took over/);

  applyMove(state, 1, { type: 'capture', cardId: '9D', tableIds: ['b1'] });
  const capturedIds = state.captured[1].map((card) => card.id);
  for (const id of ['9D', '5C', '2C', '2H']) assert.ok(capturedIds.includes(id));
  assert.equal(state.lastMove.player, 1);
  assert.equal(state.lastMove.type, 'capture');
  assert.equal(state.lastMove.cards.length, 3);
  assert.equal(state.lastMove.playedCard.id, '9D');
}

function verifyTakingOverFourBuildInMultiplayer() {
  const state = newGame(3);
  state.turn = 2;
  state.hands = [
    [{ id: '6C', rank: '6', suit: 'C' }],
    [{ id: '6H', rank: '6', suit: 'H' }],
    [
      { id: '2H', rank: '2', suit: 'H' },
      { id: '6S', rank: '6', suit: 'S' },
    ],
  ];
  state.table = [{
    id: 'b1',
    type: 'build',
    kind: 'single',
    cards: [
      { id: 'AC', rank: 'A', suit: 'C' },
      { id: '3D', rank: '3', suit: 'D' },
    ],
    value: 4,
    owner: 1,
  }];

  assert.equal(validate(state, 2, { type: 'build', cardId: '2H', tableIds: ['b1'] }), null);
  applyMove(state, 2, { type: 'build', cardId: '2H', tableIds: ['b1'] });
  assert.equal(state.table[0].value, 6);
  assert.equal(state.table[0].owner, 2);

  applyMove(state, 0, { type: 'capture', cardId: '6C', tableIds: ['b1'] });
  const capturedIds = state.captured[0].map((card) => card.id);
  for (const id of ['AC', '3D', '2H', '6C']) assert.ok(capturedIds.includes(id));
}

function verifyDifficultySettings() {
  for (const difficulty of ['easy', 'middle', 'hard', 'hardest']) {
    const state = newGame(2, difficulty);
    assert.equal(publicState(state).difficulty, difficulty);
    botTurn(state, 0, difficulty);
    assert.equal(state.moveHistory.length, 1);
    assert.equal(state.turn, 1);
  }
  assert.throws(() => newGame(2, 'impossible'), /Choose Easy, Middle, Hard, or Hardest/);
}

function verifyEasyBotCapturesInsteadOfDrifting() {
  const state = newGame(2, 'easy');
  state.turn = 1;
  state.dealPhase = 'secondTen';
  state.hands = [
    [{ id: '5C', rank: '5', suit: 'C' }],
    [{ id: '10S', rank: '10', suit: 'S' }],
  ];
  state.table = [
    { id: '10C', type: 'card', card: { id: '10C', rank: '10', suit: 'C' } },
    {
      id: 'b1',
      type: 'build',
      kind: 'single',
      cards: [
        { id: '6D', rank: '6', suit: 'D' },
        { id: '2H', rank: '2', suit: 'H' },
      ],
      value: 8,
      owner: 0,
    },
  ];
  state.captured[0] = [{ id: '10D', rank: '10', suit: 'D' }];

  botTurn(state, 1, 'easy');

  assert.equal(state.lastMove.type, 'capture');
  assert.ok(state.captured[1].some((card) => card.id === '10S'));
  assert.ok(state.captured[1].some((card) => card.id === '10C'));
  assert.ok(state.captured[1].some((card) => card.id === '10D'));
}

function verifyEasyBotChoosesLeastValuableCapture() {
  const state = newGame(2, 'easy');
  state.turn = 1;
  state.dealPhase = 'secondTen';
  state.hands = [
    [{ id: '5C', rank: '5', suit: 'C' }],
    [
      { id: '3S', rank: '3', suit: 'S' },
      { id: '10D', rank: '10', suit: 'D' },
    ],
  ];
  state.table = [
    { id: '3H', type: 'card', card: { id: '3H', rank: '3', suit: 'H' } },
    { id: '10H', type: 'card', card: { id: '10H', rank: '10', suit: 'H' } },
  ];

  botTurn(state, 1, 'easy');

  assert.equal(state.lastMove.type, 'capture');
  assert.equal(state.lastMove.playedCard.id, '3S');
  assert.ok(state.captured[1].some((card) => card.id === '3H'));
  assert.ok(!state.captured[1].some((card) => card.id === '10H'));
}

verifyTopCapture();
verifyTopOwnBuildKeepsItsValue();
verifyTopNeedsReserveCaptureCard();
verifyCapturingMultipleSetsFromRoundLayout();
verifyFirstDealBuildDriftFallback();
verifyBuildCaptureKeepsConstituentCards();
verifyCaptureAutomaticallyTakesMatchingLooseCards();
verifyCaptureTransfersOpponentPileTop();
verifyPlayerCanCapturePreviouslyCapturedNine();
verifyCaptureAutomaticallyTakesMatchingPileTops();
verifyCaptureBuildAutomaticallyTakesMatchingPileTop();
verifyBuildingReturnsMatchingPileTopToBuild();
verifyBuildingAddsMatchingTableCardAndPileTop();
verifyBuildingReturnsAllMatchingCardsFromOpponentPile();
verifyAugmentingOwnBuildWithLooseCard();
verifyContinuingToAugmentOwnBuild();
verifyLooseCardsAutomaticallyAugmentMatchingOwnBuild();
verifyPlayerCanOnlyOwnOneBuildButCanCaptureOpponentBuild();
verifyAugmentingOwnBuildWithOpponentPileTop();
verifyTakingOverOpponentBuild();
verifyTakingOverFourBuildInMultiplayer();
verifyDifficultySettings();
verifyEasyBotCapturesInsteadOfDrifting();
verifyEasyBotChoosesLeastValuableCapture();

let rounds = 0;
for (const [playerCount, gameCount] of [[2, 50], [3, 12], [4, 12]]) {
  for (let gameNumber = 0; gameNumber < gameCount; gameNumber++) {
    const state = newGame(playerCount);
    const dealtCards = state.hands.reduce((count, hand) => count + hand.length, 0) +
      state.table.reduce((count, item) => count + (item.type === 'build' ? item.cards.length : 1), 0) +
      state.deck.length;
    assert.equal(dealtCards, 40);
    assert.equal(state.hands.length, playerCount);

    while (state.phase !== 'gameOver') {
      if (state.phase === 'roundOver') {
        state.round += 1;
        startRound(state);
      }

      while (state.phase === 'playing') {
        if (state.turn !== 0) {
          botTurn(state, state.turn);
          continue;
        }
        const moves = legalMoves(state, state.turn);
        if (!moves.length) {
          const hand = state.hands[state.turn].map((card) => card.id).join(', ');
          const table = state.table.map((item) => `${item.id}:${item.type}:${item.value ?? item.card.id}:${item.owner ?? '-'}`).join(', ');
          throw new Error(`No legal moves for player ${state.turn} in ${state.dealPhase}; hand [${hand}], table [${table}]`);
        }
        const captures = moves.filter((move) => move.type === 'capture');
        const pool = captures.length ? captures : moves;
        applyMove(state, state.turn, pool[Math.floor(Math.random() * pool.length)]);
      }
      if (state.phase === 'roundOver') rounds++;
    }
  }
}
console.log(`OK: 74 games (2–4 players), ${rounds} rounds, no errors.`);
