import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS,
  decideBotDiscard,
  decideBotTradeResponse,
  getNextPendingBotDiscarder,
  getNextPendingBotTradeResponder,
  respondBotDiscard,
  respondBotToTradeOffer,
  runBotTurn,
  stepBot,
} from './botPlayer.ts';
import {
  applyPlayerTradeAction,
  buildCity,
  buildRoad,
  buildSettlement,
  buyManeuverCard,
  CITY_COST,
  computePlayerLongestRoad,
  createEmptyHand,
  createGameState,
  DEFAULT_PLAYER_PRESETS,
  discardResources,
  endTurn,
  filterStateForPlayer,
  getActivePlayer,
  getGameSummary,
  getLegalCityVertices,
  getLegalRoadEdges,
  getLegalRobberHexIds,
  getLegalSettlementVertices,
  getLegalSetupRoadEdges,
  getLegalSetupSettlementVertices,
  getPlayableManeuverCards,
  getPlayerPieceCounts,
  getPlayerTradeRatio,
  getTotalResourceCards,
  getVictoryPointBreakdown,
  MAX_CITIES_PER_PLAYER,
  MAX_ROADS_PER_PLAYER,
  MAX_SETTLEMENTS_PER_PLAYER,
  MANEUVER_COST,
  MANEUVER_DECK_COUNTS,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  playManeuverCard,
  redeemTideTokens,
  rollDice,
  stealFromVictim,
  TRADE_ACTION_TYPES,
  tradeWithBank,
} from './gameEngine.ts';
import { DEFAULT_GAME_OPTIONS, normalizeGameOptions, VICTORY_TARGETS } from './gameOptions.ts';
import { generateBoard } from './hexMath.ts';
import type { BotLevel, GameState, ManeuverCardType } from './types.ts';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function completeSetup(initial: GameState): GameState {
  let state = initial;
  while (state.phase === 'SETUP_ROUND_1' || state.phase === 'SETUP_ROUND_2') {
    const legalVertices = getLegalSetupSettlementVertices(state);
    state = placeSetupSettlement(state, legalVertices[0]);
    const legalEdges = getLegalSetupRoadEdges(state);
    state = placeSetupRoad(state, legalEdges[0]);
  }
  return state;
}

describe('match options & end-of-game summary', () => {
  it('normalizes untrusted options and falls back to the given base', () => {
    expect(normalizeGameOptions(undefined)).toEqual(DEFAULT_GAME_OPTIONS);
    expect(normalizeGameOptions({ victoryTarget: 1, mapMode: 'x' })).toEqual(DEFAULT_GAME_OPTIONS);
    expect(normalizeGameOptions({ victoryTarget: 12, mapMode: 'random' })).toEqual({
      victoryTarget: 12,
      mapMode: 'random',
    });
    expect(
      normalizeGameOptions({ mapMode: 'random' }, { victoryTarget: 8, mapMode: 'balanced' }),
    ).toEqual({ victoryTarget: 8, mapMode: 'random' });
  });

  it('plays full bot games to each victory target with a consistent summary', () => {
    for (const target of VICTORY_TARGETS) {
      const rng = createSeededRng(900 + target);
      let state = createGameState(
        generateBoard(rng, 'random'),
        DEFAULT_PLAYER_PRESETS.map((p) => ({ ...p, isBot: true })),
        target,
        rng,
      );
      for (let guard = 0; guard < 20000 && state.phase !== 'GAME_OVER'; guard++) {
        const discarder = getNextPendingBotDiscarder(state);
        const responder = getNextPendingBotTradeResponder(state);
        state = discarder
          ? respondBotDiscard(state, discarder.id)
          : responder
            ? respondBotToTradeOffer(state, responder.id)
            : stepBot(state, rng);
      }
      expect(state.phase).toBe('GAME_OVER');

      const summary = getGameSummary(state);
      expect(summary.ranking[0].playerId).toBe(state.winnerId);
      expect(summary.ranking[0].place).toBe(1);
      expect(summary.ranking[0].points.total).toBeGreaterThanOrEqual(target);
      for (const entry of summary.ranking) {
        const player = state.players.find((p) => p.id === entry.playerId)!;
        expect(entry.points.total).toBe(player.victoryPoints);
      }
      expect(summary.turnsPlayed).toBe(state.turnSequence);
      expect(summary.ranking.reduce((sum, e) => sum + e.turnsPlayed, 0)).toBe(state.turnSequence);
    }
  });

  it('counts a trade between navigators once in the table total and ranks ties together', () => {
    let state = createGameState(
      generateBoard(createSeededRng(3)),
      DEFAULT_PLAYER_PRESETS,
      10,
      createSeededRng(3),
    );
    state = { ...completeSetup(state), phase: 'MAIN_ACTION' };
    state = {
      ...state,
      players: state.players.map((p) => ({
        ...p,
        resources: { wood: 5, brick: 5, sheep: 0, wheat: 0, ore: 0 },
      })),
    };
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.PROPOSE,
      playerId: 'p1',
      toPlayerId: 'p2',
      offering: { ...createEmptyHand(), wood: 1 },
      requesting: { ...createEmptyHand(), brick: 1 },
    });
    state = applyPlayerTradeAction(state, { type: TRADE_ACTION_TYPES.ACCEPT, playerId: 'p2' });
    state = tradeWithBank(state, 'wood', 'ore');

    const summary = getGameSummary(state);
    expect(summary.tradesClosed).toBe(2);
    const tradesOf = (id: string) => summary.ranking.find((e) => e.playerId === id)?.tradesClosed;
    expect(tradesOf('p1')).toBe(2);
    expect(tradesOf('p2')).toBe(1);
    // Everyone has 2 settlements: shared first place until somebody wins.
    expect(summary.ranking.map((e) => e.place)).toEqual([1, 1, 1, 1]);
    const won = getGameSummary({ ...state, winnerId: 'p3' });
    expect(won.ranking.map((e) => e.place)).toEqual([1, 2, 2, 2]);
  });
});

describe('bot levels, 2-player games & turn-start victory', () => {
  function playOut(levels: readonly BotLevel[], seed: number): GameState {
    const rng = createSeededRng(seed);
    let state = createGameState(
      generateBoard(rng),
      levels.map((botLevel, i) => ({ ...DEFAULT_PLAYER_PRESETS[i], isBot: true, botLevel })),
      10,
      rng,
    );
    for (let guard = 0; guard < 20000 && state.phase !== 'GAME_OVER'; guard++) {
      const discarder = getNextPendingBotDiscarder(state);
      state = discarder ? respondBotDiscard(state, discarder.id) : stepBot(state, rng);
    }
    return state;
  }

  it('finishes 2-player games at every level', () => {
    for (const level of BOT_LEVELS) {
      const state = playOut([level, level], 41);
      expect(state.phase).toBe('GAME_OVER');
      expect(state.players.map((p) => p.botLevel)).toEqual([level, level]);
    }
  });

  it('makes higher levels win clearly more often', () => {
    const winRate = (strong: BotLevel, weak: BotLevel) => {
      let wins = 0;
      const games = 120;
      for (let g = 0; g < games; g++) {
        // Alternate seats so turn order does not bias the result
        const strongSeat = g % 2;
        const state = playOut(strongSeat === 0 ? [strong, weak] : [weak, strong], 5000 + g * 97);
        if (state.winnerId === `p${strongSeat + 1}`) wins++;
      }
      return wins / games;
    };
    const nav = winRate('navigator', 'apprentice');
    const strat = winRate('strategist', 'navigator');
    console.log('winrates', nav, strat);
    expect(nav).toBeGreaterThan(0.6);
    // Over 1200 games the strategist wins about 56%: with 120 the margin is a few points either way
    expect(strat).toBeGreaterThan(0.5);
  });

  it('awards the game at the start of a turn when the points arrived during a rival turn', () => {
    let state = completeSetup(
      createGameState(generateBoard(createSeededRng(9)), DEFAULT_PLAYER_PRESETS, 10),
    );
    state = {
      ...state,
      phase: 'MAIN_ACTION',
      players: state.players.map((p) => (p.id === 'p2' ? { ...p, victoryPoints: 10 } : p)),
    };
    const next = endTurn(state);
    expect(next.phase).toBe('GAME_OVER');
    expect(next.winnerId).toBe('p2');
  });
});

describe('gameEngine core & advanced rules', () => {
  it('runs 4-player snake draft setup, enforces distance rule, and grants round-2 resources', () => {
    const board = generateBoard(createSeededRng(101));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS, 10, createSeededRng(101));

    const round1Order: number[] = [];
    for (let i = 0; i < 4; i++) {
      expect(state.phase).toBe('SETUP_ROUND_1');
      round1Order.push(state.activePlayerIndex);
      const chosenV = getLegalSetupSettlementVertices(state)[0];
      state = placeSetupSettlement(state, chosenV);

      const adjV = state.board.verticesById[chosenV].adjacentVertexIds[0];
      expect(() => placeSetupSettlement(state, adjV)).toThrow();

      const legalE = getLegalSetupRoadEdges(state);
      const nonAdjacentEdge = state.board.edges.find((e) => !legalE.includes(e.id));
      expect(nonAdjacentEdge).toBeDefined();
      if (nonAdjacentEdge) {
        expect(() => placeSetupRoad(state, nonAdjacentEdge.id)).toThrow();
      }
      state = placeSetupRoad(state, legalE[0]);
    }
    expect(round1Order).toEqual([0, 1, 2, 3]);

    const round2Order: number[] = [];
    for (let i = 0; i < 4; i++) {
      expect(state.phase).toBe('SETUP_ROUND_2');
      round2Order.push(state.activePlayerIndex);
      const before = getTotalResourceCards(getActivePlayer(state).resources);
      const chosenV = getLegalSetupSettlementVertices(state)[0];
      const expectedGain = state.board.verticesById[chosenV].adjacentHexIds.filter(
        (hId) => state.board.hexesById[hId].terrain !== 'desert',
      ).length;

      state = placeSetupSettlement(state, chosenV);
      const afterPlayer = state.players[round2Order[round2Order.length - 1]];
      expect(getTotalResourceCards(afterPlayer.resources) - before).toBe(expectedGain);
      expect(afterPlayer.victoryPoints).toBe(2);

      state = placeSetupRoad(state, getLegalSetupRoadEdges(state)[0]);
    }

    expect(round2Order).toEqual([3, 2, 1, 0]);
    expect(state.phase).toBe('ROLL_DICE');
    expect(state.activePlayerIndex).toBe(0);
    expect(state.turnNumber).toBe(1);
  });

  it('distributes resources, grants +1 Tide Token on dry non-7 rolls, and redeems Tide Tokens 3:1', () => {
    const board = generateBoard(createSeededRng(7));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3));
    state = completeSetup(state);

    const targetHex = state.board.hexes.find(
      (h) => h.numberToken !== null && !h.hasRobber && h.terrain !== 'desert',
    );
    expect(targetHex).toBeDefined();
    if (!targetHex || targetHex.numberToken === null || targetHex.terrain === 'desert') return;

    // Only p1 and p2 touch targetHex; p3 gets 0 cards -> p3 gets +1 tide token!
    state = {
      ...state,
      buildings: {
        [targetHex.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' },
        [targetHex.vertexIds[2]]: { ownerId: 'p2', type: 'city' },
      },
      players: state.players.map((p) => ({ ...p, tideTokens: 0 })),
    };

    const token = targetHex.numberToken;
    const die1 = Math.min(6, Math.max(1, Math.floor(token / 2)));
    const die2 = token - die1;
    const rolls = [(die1 - 0.5) / 6, (die2 - 0.5) / 6];
    let idx = 0;

    const beforeP1 = state.players[0].resources[targetHex.terrain];
    const beforeP2 = state.players[1].resources[targetHex.terrain];

    state = rollDice(state, () => rolls[idx++]);
    expect(state.players[0].resources[targetHex.terrain]).toBe(beforeP1 + 1);
    expect(state.players[1].resources[targetHex.terrain]).toBe(beforeP2 + 2);
    expect(state.players[0].tideTokens).toBe(0);
    expect(state.players[1].tideTokens).toBe(0);
    expect(state.players[2].tideTokens).toBe(1);

    // Redeem 3 tide tokens on p1's turn
    state = {
      ...state,
      players: state.players.map((p, i) => (i === 0 ? { ...p, tideTokens: 4 } : p)),
    };
    const oreBefore = getActivePlayer(state).resources.ore;
    state = redeemTideTokens(state, 'ore');
    expect(getActivePlayer(state).tideTokens).toBe(1);
    expect(getActivePlayer(state).resources.ore).toBe(oreBefore + 1);
    expect(() => redeemTideTokens(state, 'ore')).toThrow();
  });

  it('detects 2:1 and 3:1 maritime ports automatically when trading with the bank', () => {
    const board = generateBoard(createSeededRng(12));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3));
    state = completeSetup(state);
    state = rollDice(state, () => (2 - 0.5) / 6);
    if (state.phase === 'MOVE_ROBBER') {
      state = moveRobber(state, getLegalRobberHexIds(state)[0]);
    }

    const woodPort = state.board.ports.find((p) => p.ratio === 2 && p.resource === 'wood');
    const genericPort = state.board.ports.find((p) => p.ratio === 3 && p.resource === null);
    expect(woodPort).toBeDefined();
    expect(genericPort).toBeDefined();
    if (!woodPort || !genericPort) return;

    // Clear buildings so ratio starts at 4:1
    state = {
      ...state,
      buildings: {},
      players: state.players.map((p, i) =>
        i === 0
          ? { ...p, resources: { wood: 3, brick: 3, sheep: 0, wheat: 0, ore: 0 } }
          : p,
      ),
    };
    expect(getPlayerTradeRatio(state, 'p1', 'wood')).toBe(4);
    expect(() => tradeWithBank(state, 'wood', 'ore')).toThrow();

    // Place p1 settlement on generic 3:1 port -> ratio becomes 3:1
    state = {
      ...state,
      buildings: {
        [genericPort.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' },
      },
    };
    expect(getPlayerTradeRatio(state, 'p1', 'brick')).toBe(3);
    state = tradeWithBank(state, 'brick', 'ore');
    expect(getActivePlayer(state).resources.brick).toBe(0);
    expect(getActivePlayer(state).resources.ore).toBe(1);

    // Place p1 settlement on 2:1 wood port -> wood ratio becomes 2:1
    state = {
      ...state,
      buildings: {
        ...state.buildings,
        [woodPort.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' },
      },
    };
    expect(getPlayerTradeRatio(state, 'p1', 'wood')).toBe(2);
    state = tradeWithBank(state, 'wood', 'sheep');
    expect(getActivePlayer(state).resources.wood).toBe(1);
    expect(getActivePlayer(state).resources.sheep).toBe(1);
  });

  it('calculates Longest Commercial Route across cycles, branches, and opponent settlements splitting a path', () => {
    const board = generateBoard(createSeededRng(33));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3));
    state = completeSetup(state);

    const centerHex = state.board.hexes.find(
      (h) => h.coord.q === 0 && h.coord.r === 0 && h.coord.s === 0,
    );
    expect(centerHex).toBeDefined();
    if (!centerHex) return;

    // 6-edge cycle around center hex + 1 tail edge + 1 branch edge from same stem
    const cycleEdges = [...centerHex.edgeIds];
    const tailVertex = centerHex.vertexIds[0];
    const outerEdge = state.board.verticesById[tailVertex].adjacentEdgeIds.find(
      (eId) => !cycleEdges.includes(eId),
    );
    expect(outerEdge).toBeDefined();
    if (!outerEdge) return;

    // Test cycle of 6 + 1 tail = 7 continuous edges
    const roadsWithCycle: Record<string, string> = {};
    for (const eId of cycleEdges) {
      roadsWithCycle[eId] = 'p1';
    }
    roadsWithCycle[outerEdge] = 'p1';

    expect(
      computePlayerLongestRoad(state.board, roadsWithCycle, {}, 'p1'),
    ).toBe(7);

    // Now test opponent settlement at vertex 3 splitting the 6-edge cycle (and tail)
    // Breaking vertex 3 leaves a path of length 6 around the cycle through vertex 0?
    // Wait: vertex 3 touches 2 cycle edges; you can traverse 6 edges starting & ending at vertex 3,
    // OR if opponent blocks vertex 0 (where tail joins cycle), tail can no longer chain into cycle!
    const blockedCycleLength = computePlayerLongestRoad(
      state.board,
      roadsWithCycle,
      { [tailVertex]: { ownerId: 'p2', type: 'settlement' } },
      'p1',
    );
    // Tail (1) cannot pass through tailVertex into cycle (6), so max is 6!
    expect(blockedCycleLength).toBe(6);

    // Now test straight line of 5 edges split by opponent settlement in the middle -> drops below 5 & loses +2 PV!
    const linearEdges = cycleEdges.slice(0, 5); // v0-v1-v2-v3-v4-v5 (5 edges)
    const splitVertex = centerHex.vertexIds[2]; // splits into 2 edges + 3 edges!
    const straightRoads: Record<string, string> = {};
    for (const eId of linearEdges) {
      straightRoads[eId] = 'p1';
    }
    expect(computePlayerLongestRoad(state.board, straightRoads, {}, 'p1')).toBe(5);
    expect(
      computePlayerLongestRoad(
        state.board,
        straightRoads,
        { [splitVertex]: { ownerId: 'p2', type: 'settlement' } },
        'p1',
      ),
    ).toBe(3);

    // Verify Longest Road award transfer & loss via actual buildRoad / buildSettlement
    state = {
      ...state,
      phase: 'MAIN_ACTION',
      roads: Object.fromEntries(linearEdges.slice(0, 4).map((e) => [e, 'p1'])),
      buildings: {
        [centerHex.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' },
      },
      players: state.players.map((p, idx) =>
        idx === 0
          ? {
              ...p,
              victoryPoints: 2,
              resources: { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0 },
            }
          : idx === 1
            ? {
                ...p,
                victoryPoints: 2,
                resources: { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0 },
              }
            : p,
      ),
    };

    // p1 builds 5th road -> claims Longest Road (+2 PV -> 4 PV)
    state = buildRoad(state, linearEdges[4]);
    expect(state.longestRoadOwnerId).toBe('p1');
    expect(state.longestRoadLength).toBe(5);
    expect(state.players[0].victoryPoints).toBe(4);

    // p2 builds settlement on splitVertex (connected to p2's road) -> p1 loses Longest Road!
    const p2RoadToSplit = state.board.verticesById[splitVertex].adjacentEdgeIds.find(
      (eId) => !state.roads[eId],
    );
    expect(p2RoadToSplit).toBeDefined();
    if (!p2RoadToSplit) return;

    state = endTurn(state);
    state = rollDice(state, () => (2 - 0.5) / 6);
    state = {
      ...state,
      roads: { ...state.roads, [p2RoadToSplit]: 'p2' },
    };
    state = buildSettlement(state, splitVertex);
    expect(state.longestRoadOwnerId).toBeNull();
    expect(state.players[0].victoryPoints).toBe(2);
  });

  it('enforces Maneuver Deck composition, same-turn restriction, Gran Vigía, Road Building, Abundance, Monopoly, and hidden VP win', () => {
    const board = generateBoard(createSeededRng(55));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3), 10, createSeededRng(55));

    // The 25 classic cards plus 2 Marea Viva and 2 Filón de Obsidiana
    expect(state.maneuverDeck).toHaveLength(29);
    const counts: Record<ManeuverCardType, number> = {
      knight: 0,
      victory_point: 0,
      road_building: 0,
      year_of_plenty: 0,
      monopoly: 0,
      living_tide: 0,
      obsidian_vein: 0,
    };
    for (const c of state.maneuverDeck) counts[c]++;
    expect(counts).toEqual(MANEUVER_DECK_COUNTS);

    state = completeSetup(state);
    state = rollDice(state, () => (2 - 0.5) / 6);

    // Put deterministic deck order for test
    state = {
      ...state,
      maneuverDeck: ['year_of_plenty', 'monopoly', 'road_building', 'knight', 'knight', 'knight', 'victory_point'],
      players: state.players.map((p, i) =>
        i === 0
          ? {
              ...p,
              resources: {
                wood: 0,
                brick: 0,
                sheep: (MANEUVER_COST.sheep ?? 1) * 4,
                wheat: (MANEUVER_COST.wheat ?? 1) * 4,
                ore: (MANEUVER_COST.ore ?? 1) * 4,
              },
            }
          : i === 1
            ? { ...p, resources: { wood: 3, brick: 0, sheep: 0, wheat: 0, ore: 2 } }
            : p,
      ),
    };

    // Buy Year of Plenty -> CANNOT be played on same turn!
    state = buyManeuverCard(state);
    const boughtCard = getActivePlayer(state).maneuverCards[0];
    expect(boughtCard.type).toBe('year_of_plenty');
    expect(getPlayableManeuverCards(state)).toHaveLength(0);
    expect(() =>
      playManeuverCard(state, boughtCard.id, { resources: ['wood', 'ore'] }),
    ).toThrow();

    // Advance full round back to p1 (turnSequence increases)
    for (let i = 0; i < 3; i++) {
      state = endTurn(state);
      if (i < 2) {
        state = rollDice(state, () => (2 - 0.5) / 6);
        if (state.phase === 'MOVE_ROBBER') {
          state = moveRobber(state, getLegalRobberHexIds(state)[0]);
        }
      }
    }
    state = rollDice(state, () => (2 - 0.5) / 6);
    if (state.phase === 'MOVE_ROBBER') {
      state = moveRobber(state, getLegalRobberHexIds(state)[0]);
    }

    // Now p1 CAN play Year of Plenty
    expect(getPlayableManeuverCards(state).map((c) => c.id)).toContain(boughtCard.id);
    const woodBefore = getActivePlayer(state).resources.wood;
    const oreBefore = getActivePlayer(state).resources.ore;
    state = playManeuverCard(state, boughtCard.id, { resources: ['wood', 'ore'] });
    expect(getActivePlayer(state).resources.wood).toBe(woodBefore + 1);
    expect(getActivePlayer(state).resources.ore).toBe(oreBefore + 1);

    // Cannot play 2 maneuver cards in the same turn
    state = {
      ...state,
      players: state.players.map((p, i) =>
        i === 0
          ? {
              ...p,
              maneuverCards: [
                ...p.maneuverCards,
                { id: 'old-mono', type: 'monopoly', boughtOnTurn: 0, played: false },
                { id: 'old-rb', type: 'road_building', boughtOnTurn: 0, played: false },
                { id: 'k1', type: 'knight', boughtOnTurn: 0, played: false },
                { id: 'k2', type: 'knight', boughtOnTurn: 0, played: false },
                { id: 'k3', type: 'knight', boughtOnTurn: 0, played: false },
                { id: 'vp1', type: 'victory_point', boughtOnTurn: 0, played: false },
              ],
            }
          : p,
      ),
    };
    expect(() =>
      playManeuverCard(state, 'old-mono', { resource: 'wood' }),
    ).toThrow();

    // Next turn: play Monopoly on 'wood' (drains p2's 3 wood)
    state = { ...state, maneuverPlayedThisTurn: false };
    const p1WoodBefore = getActivePlayer(state).resources.wood;
    state = playManeuverCard(state, 'old-mono', { resource: 'wood' });
    expect(getActivePlayer(state).resources.wood).toBe(p1WoodBefore + 3);
    expect(state.players[1].resources.wood).toBe(0);

    // Road Building gives 2 free roads
    state = { ...state, maneuverPlayedThisTurn: false };
    state = playManeuverCard(state, 'old-rb');
    expect(state.freeRoadsRemaining).toBe(2);
    const freeEdge1 = getLegalRoadEdges(state)[0];
    state = buildRoad(state, freeEdge1);
    expect(state.freeRoadsRemaining).toBe(1);
    const freeEdge2 = getLegalRoadEdges(state)[0];
    state = buildRoad(state, freeEdge2);
    expect(state.freeRoadsRemaining).toBe(0);

    // 3 Knights -> Gran Vigía (+2 PV) + hidden VP card
    for (const kId of ['k1', 'k2', 'k3']) {
      state = { ...state, maneuverPlayedThisTurn: false };
      state = playManeuverCard(state, kId);
      expect(state.phase).toBe('MOVE_ROBBER');
      state = moveRobber(state, getLegalRobberHexIds(state)[0]);
      if (state.pendingStealVictimIds.length > 0) {
        state = stealFromVictim(state, state.pendingStealVictimIds[0], () => 0);
      }
      expect(state.phase).toBe('MAIN_ACTION');
    }
    expect(state.largestArmyOwnerId).toBe('p1');
    expect(state.largestArmySize).toBe(3);

    // Filter state hides rival hand & unplayed maneuver cards
    const filteredForP2 = filterStateForPlayer(state, 'p2');
    expect(getTotalResourceCards(filteredForP2.players[0].resources)).toBe(0);
    expect(filteredForP2.players[0].publicResourceCount).toBe(
      getTotalResourceCards(state.players[0].resources),
    );
    expect(
      filteredForP2.players[0].maneuverCards.some((c) => c.type === 'victory_point'),
    ).toBe(false);

    // Buying a Victory Point card when publicVP + hiddenVP reaches victoryTarget ends game immediately
    state = {
      ...state,
      maneuverDeck: ['victory_point'],
      players: state.players.map((p, i) =>
        i === 0
          ? {
              ...p,
              victoryPoints: 8, // + 1 existing hidden vp1 = 9; buying 2nd VP hits 10!
              resources: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 },
            }
          : p,
      ),
    };
    state = buyManeuverCard(state);
    expect(state.phase).toBe('GAME_OVER');
    expect(state.winnerId).toBe('p1');
    expect(state.players[0].victoryPoints).toBe(10);
  });

  it('handles 7 roll MOVE_ROBBER and multi-victim selection cleanly', () => {
    const board = generateBoard(createSeededRng(15));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3));
    state = completeSetup(state);

    const targetHex = state.board.hexes.find(
      (h) => h.numberToken === 8 && !h.hasRobber && h.terrain !== 'desert',
    );
    expect(targetHex).toBeDefined();
    if (!targetHex) return;

    state = {
      ...state,
      buildings: {
        [targetHex.vertexIds[0]]: { ownerId: 'p2', type: 'settlement' },
        [targetHex.vertexIds[2]]: { ownerId: 'p3', type: 'settlement' },
      },
      players: state.players.map((p) =>
        p.id === 'p2' || p.id === 'p3'
          ? { ...p, resources: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 } }
          : p,
      ),
    };

    const sevenRolls = [(3 - 0.5) / 6, (4 - 0.5) / 6];
    let idx = 0;
    state = rollDice(state, () => sevenRolls[idx++]);
    expect(state.phase).toBe('MOVE_ROBBER');
    expect(() => moveRobber(state, state.board.robberHexId)).toThrow();

    state = moveRobber(state, targetHex.id);
    expect(state.phase).toBe('MOVE_ROBBER');
    expect([...state.pendingStealVictimIds].sort()).toEqual(['p2', 'p3']);

    state = stealFromVictim(state, 'p3', () => 0);
    expect(state.phase).toBe('MAIN_ACTION');
    expect(state.pendingStealVictimIds).toHaveLength(0);
    expect(state.players[2].resources.wood).toBe(0);
  });

  it('botPlayer plays setup and full turns cleanly without deadlocking', () => {
    const rng = createSeededRng(77);
    const board = generateBoard(rng);
    let state = createGameState(
      board,
      DEFAULT_PLAYER_PRESETS.map((p) => ({ ...p, isBot: true })),
      10,
      rng,
    );

    // Complete setup using bot decisions
    let guard = 0;
    while (
      (state.phase === 'SETUP_ROUND_1' || state.phase === 'SETUP_ROUND_2') &&
      guard < 20
    ) {
      state = stepBot(state, rng);
      guard++;
    }
    expect(state.phase).toBe('ROLL_DICE');

    // Run 12 full bot turns
    for (let t = 0; t < 12 && state.phase !== 'GAME_OVER'; t++) {
      const beforeSeq = state.turnSequence;
      state = runBotTurn(state, rng);
      if (state.phase !== 'GAME_OVER') {
        expect(state.turnSequence).toBe(beforeSeq + 1);
      }
    }
  });

  it('enforces city upgrade and endTurn state transitions', () => {
    const board = generateBoard(createSeededRng(23));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3), 4);
    state = completeSetup(state);

    state = rollDice(state, () => (2 - 0.5) / 6);
    expect(state.phase).toBe('MAIN_ACTION');

    state = {
      ...state,
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, resources: { ...CITY_COST, wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 } } : p,
      ),
    };
    const legalCities = getLegalCityVertices(state);
    expect(legalCities.length).toBeGreaterThan(0);
    state = buildCity(state, legalCities[0]);
    expect(state.players[0].victoryPoints).toBe(3);

    // Also verify endTurn increments turnNumber on wrap
    for (let i = 0; i < 3; i++) {
      state = endTurn(state);
      if (i < 2) {
        state = rollDice(state, () => (2 - 0.5) / 6);
      }
    }
    expect(state.turnNumber).toBe(2);
    expect(state.activePlayerIndex).toBe(0);
    expect(state.phase).toBe('ROLL_DICE');
    expect(getLegalSettlementVertices(state)).toEqual([]);
  });

  it('enforces all 4 Asymmetric Captain abilities (Cartógrafa, Mercader, Forjador, Vigía)', () => {
    const board = generateBoard(createSeededRng(404));
    let state = createGameState(
      board,
      [
        { id: 'p1', name: 'Cartógrafa', color: '#ef4444', captainId: 'cartographer' },
        { id: 'p2', name: 'Mercader', color: '#3b82f6', captainId: 'merchant' },
        { id: 'p3', name: 'Forjador', color: '#f59e0b', captainId: 'forger' },
        { id: 'p4', name: 'Vigía', color: '#10b981', captainId: 'lookout' },
      ],
      10,
      createSeededRng(404),
    );
    state = completeSetup(state);

    // 1. La Cartógrafa: 1st road in MAIN_ACTION costs 1 less (only 1 wood or 1 brick)
    state = rollDice(state, () => (2 - 0.5) / 6);
    state = {
      ...state,
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, resources: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 } } : p,
      ),
    };
    const cartoEdges = getLegalRoadEdges(state);
    expect(cartoEdges.length).toBeGreaterThan(0);
    state = buildRoad(state, cartoEdges[0], 'brick');
    expect(getActivePlayer(state).captainRoadDiscountUsed).toBe(true);
    expect(getActivePlayer(state).resources.wood).toBe(0);
    // 2nd road requires full 1 wood + 1 brick
    state = {
      ...state,
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, resources: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 } } : p,
      ),
    };
    expect(getLegalRoadEdges(state)).toEqual([]);

    // 2. El Mercader: 3:1 generic bank trade from start (even with no ports)
    state = endTurn(state);
    state = rollDice(state, () => (2 - 0.5) / 6);
    state = {
      ...state,
      buildings: {},
      players: state.players.map((p, i) =>
        i === 1 ? { ...p, resources: { wood: 3, brick: 0, sheep: 0, wheat: 0, ore: 0 } } : p,
      ),
    };
    expect(getPlayerTradeRatio(state, 'p2', 'wood')).toBe(3);
    state = tradeWithBank(state, 'wood', 'ore');
    expect(getActivePlayer(state).resources.wood).toBe(0);
    expect(getActivePlayer(state).resources.ore).toBe(1);

    // 3. El Forjador: 1st city costs 2 wheat + 2 ore (1 less ore), 2nd costs 2 wheat + 3 ore
    state = endTurn(state);
    state = rollDice(state, () => (2 - 0.5) / 6);
    const forgerCities = state.board.vertices.slice(0, 2);
    state = {
      ...state,
      buildings: {
        [forgerCities[0].id]: { ownerId: 'p3', type: 'settlement' },
        [forgerCities[1].id]: { ownerId: 'p3', type: 'settlement' },
      },
      players: state.players.map((p, i) =>
        i === 2 ? { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 4, ore: 4 } } : p,
      ),
    };
    expect(getLegalCityVertices(state)).toHaveLength(2);
    state = buildCity(state, forgerCities[0].id);
    expect(getActivePlayer(state).captainCityDiscountUsed).toBe(true);
    expect(getActivePlayer(state).resources.ore).toBe(2); // 4 - 2 = 2
    // 2nd city needs 3 ore -> 2 is not enough!
    expect(getLegalCityVertices(state)).toEqual([]);

    // 4. El Vigía: targeted steal of chosen resource + filtered inspection
    state = endTurn(state);
    const robberTargetHex = state.board.hexes.find(
      (h) => h.id !== state.board.robberHexId && h.terrain !== 'desert',
    );
    expect(robberTargetHex).toBeDefined();
    if (!robberTargetHex) return;

    state = {
      ...state,
      buildings: {
        ...state.buildings,
        [robberTargetHex.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' },
      },
      players: state.players.map((p, i) =>
        i === 0 ? { ...p, resources: { wood: 0, brick: 1, sheep: 0, wheat: 0, ore: 2 } } : p,
      ),
    };

    const sevenRolls = [(3 - 0.5) / 6, (4 - 0.5) / 6];
    let idx = 0;
    state = rollDice(state, () => sevenRolls[idx++]);
    expect(state.phase).toBe('MOVE_ROBBER');

    // Even with 1 victim, El Vigía pauses to pick the exact resource
    state = moveRobber(state, robberTargetHex.id);
    expect(state.phase).toBe('MOVE_ROBBER');
    expect(state.pendingStealVictimIds).toEqual(['p1']);

    const filteredForLookout = filterStateForPlayer(state, 'p4');
    expect(filteredForLookout.robberInspectableResources?.p1).toEqual(['brick', 'ore']);
    const filteredForRival = filterStateForPlayer(state, 'p1');
    expect(filteredForRival.robberInspectableResources).toBeUndefined();

    // Cannot steal a resource p1 doesn't have
    expect(() => stealFromVictim(state, 'p1', () => 0, 'wheat')).toThrow();
    // Steal specific 'ore'
    state = stealFromVictim(state, 'p1', () => 0, 'ore');
    expect(state.phase).toBe('MAIN_ACTION');
    expect(state.players[3].resources.ore).toBe(1);
    expect(state.players[0].resources.ore).toBe(1);
  });

  it('handles PROPOSE, REJECT, COUNTER, ACCEPT player trades and bot evaluation', () => {
    const board = generateBoard(createSeededRng(505));
    let state = createGameState(
      board,
      [
        { id: 'p1', name: 'Elena', color: '#ef4444' },
        { id: 'p2', name: 'Mateo', color: '#3b82f6' },
        { id: 'p3', name: 'Bot', color: '#f59e0b', isBot: true },
      ],
      10,
      createSeededRng(505),
    );
    state = completeSetup(state);
    state = rollDice(state, () => (2 - 0.5) / 6);

    state = {
      ...state,
      buildings: {},
      players: state.players.map((p, idx) =>
        idx === 0
          ? { ...p, resources: { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 } }
          : idx === 1
            ? { ...p, resources: { wood: 0, brick: 2, sheep: 1, wheat: 0, ore: 0 } }
            : { ...p, resources: { wood: 0, brick: 1, sheep: 2, wheat: 1, ore: 1 } }, // Bot needs 1 wood, has surplus sheep & ore!
      ),
    };

    // p1 proposes 1 wood for 1 sheep to everyone
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.PROPOSE,
      playerId: 'p1',
      toPlayerId: null,
      offering: { ...createEmptyHand(), wood: 1 },
      requesting: { ...createEmptyHand(), sheep: 1 },
    });
    expect(state.activeTradeOffer).not.toBeNull();

    // p2 rejects -> offer stays open for p3!
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.REJECT,
      playerId: 'p2',
    });
    expect(state.activeTradeOffer?.rejectedByPlayerIds).toEqual(['p2']);

    // p2 cannot accept after rejecting; p2 counters instead? Wait: let's test counter from p2 or bot accept!
    // First verify bot p3 wants 1 wood (completes SETTLEMENT_COST!) and accepts!
    expect(decideBotTradeResponse(state, 'p3').type).toBe('accept');
    state = respondBotToTradeOffer(state, 'p3');
    expect(state.activeTradeOffer).toBeNull();
    expect(state.players[0].resources).toEqual({
      wood: 1,
      brick: 0,
      sheep: 1,
      wheat: 0,
      ore: 0,
    });
    expect(state.players[2].resources).toEqual({
      wood: 1,
      brick: 1,
      sheep: 1,
      wheat: 1,
      ore: 1,
    });

    // Test bot rejection when offer doesn't help its goal
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.PROPOSE,
      playerId: 'p1',
      toPlayerId: 'p3',
      offering: { ...createEmptyHand(), wood: 1 },
      requesting: { ...createEmptyHand(), brick: 1 },
    });
    const botDecision = decideBotTradeResponse(state, 'p3');
    expect(botDecision.type).toBe('reject'); // p3 already has wood: 1!

    // Clear offer for next test
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.REJECT,
      playerId: 'p1',
    });

    // Test counter-offer flow: p1 offers 1 wood for 2 brick -> p2 counters 1 brick for 1 wood -> p1 accepts!
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.PROPOSE,
      playerId: 'p1',
      toPlayerId: 'p2',
      offering: { ...createEmptyHand(), wood: 1 },
      requesting: { ...createEmptyHand(), brick: 2 },
    });
    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.COUNTER,
      playerId: 'p2',
      offering: { ...createEmptyHand(), brick: 1 },
      requesting: { ...createEmptyHand(), wood: 1 },
    });
    expect(state.activeTradeOffer?.isCounter).toBe(true);
    expect(state.activeTradeOffer?.fromPlayerId).toBe('p2');
    expect(state.activeTradeOffer?.toPlayerId).toBe('p1');

    state = applyPlayerTradeAction(state, {
      type: TRADE_ACTION_TYPES.ACCEPT,
      playerId: 'p1',
    });
    expect(state.activeTradeOffer).toBeNull();
    expect(state.players[0].resources.brick).toBe(1);
    expect(state.players[0].resources.wood).toBe(0);
    expect(state.players[1].resources.wood).toBe(1);
    expect(state.players[1].resources.brick).toBe(1);
  });

  it('forces half-hand discards after a 7 before the corsair can move', () => {
    const board = generateBoard(createSeededRng(15));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3));
    state = completeSetup(state);
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p2'
          ? { ...p, resources: { wood: 3, brick: 2, sheep: 2, wheat: 1, ore: 1 } }
          : p.id === 'p3'
            ? { ...p, resources: { wood: 2, brick: 2, sheep: 2, wheat: 1, ore: 0 } }
            : p,
      ),
    };

    const sevenRolls = [(3 - 0.5) / 6, (4 - 0.5) / 6];
    let idx = 0;
    state = rollDice(state, () => sevenRolls[idx++]);
    expect(state.phase).toBe('MOVE_ROBBER');
    // 9 cards -> discard 4; exactly 7 cards -> safe
    expect(state.pendingDiscards).toEqual({ p2: 4 });
    expect(getLegalRobberHexIds(state)).toEqual([]);
    const target = state.board.hexes.find((h) => h.id !== state.board.robberHexId)!;
    expect(() => moveRobber(state, target.id)).toThrow();

    expect(() =>
      discardResources(state, 'p2', { ...createEmptyHand(), wood: 3 }),
    ).toThrow();
    expect(() =>
      discardResources(state, 'p3', { ...createEmptyHand(), wood: 4 }),
    ).toThrow();
    expect(() =>
      discardResources(state, 'p2', { ...createEmptyHand(), ore: 4 }),
    ).toThrow();

    state = discardResources(state, 'p2', { ...createEmptyHand(), wood: 3, ore: 1 });
    expect(getTotalResourceCards(state.players[1].resources)).toBe(5);
    expect(state.pendingDiscards).toEqual({});
    expect(getLegalRobberHexIds(state).length).toBeGreaterThan(0);
    state = moveRobber(state, target.id);
    expect(state.board.robberHexId).toBe(target.id);
  });

  it('lets bots discard sensibly and hides stolen resources from bystanders', () => {
    const board = generateBoard(createSeededRng(15));
    let state = createGameState(
      board,
      DEFAULT_PLAYER_PRESETS.slice(0, 3).map((p, i) => ({ ...p, isBot: i > 0 })),
    );
    state = completeSetup(state);
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p2'
          ? { ...p, resources: { wood: 6, brick: 1, sheep: 1, wheat: 1, ore: 1 } }
          : p,
      ),
    };
    const sevenRolls = [(3 - 0.5) / 6, (4 - 0.5) / 6];
    let idx = 0;
    state = rollDice(state, () => sevenRolls[idx++]);
    expect(getNextPendingBotDiscarder(state)?.id).toBe('p2');
    const discard = decideBotDiscard(state, 'p2');
    expect(getTotalResourceCards(discard)).toBe(5);
    // Sheds its wood surplus before goal resources
    expect(discard.wood).toBeGreaterThanOrEqual(4);
    state = respondBotDiscard(state, 'p2');
    expect(getNextPendingBotDiscarder(state)).toBeNull();

    // Place the corsair on a p2 building and steal
    const p2Vertex = Object.entries(state.buildings).find(([, b]) => b.ownerId === 'p2')![0];
    const hex = state.board.verticesById[p2Vertex].adjacentHexIds
      .map((id) => state.board.hexesById[id])
      .find((h) => h.id !== state.board.robberHexId)!;
    state = moveRobber(state, hex.id, 'p2', () => 0);
    expect(state.lastSteal?.thiefId).toBe('p1');
    expect(state.lastSteal?.victimId).toBe('p2');
    expect(filterStateForPlayer(state, 'p3').lastSteal?.resource).toBeNull();
    expect(filterStateForPlayer(state, 'p2').lastSteal?.resource).not.toBeNull();
  });

  it('enforces the physical piece supply (15 routes, 5 ports, 4 citadels) and VP breakdown', () => {
    const board = generateBoard(createSeededRng(23));
    let state = createGameState(board, DEFAULT_PLAYER_PRESETS.slice(0, 3), 30);
    state = completeSetup(state);
    state = rollDice(state, () => (2 - 0.5) / 6);
    expect(state.phase).toBe('MAIN_ACTION');

    const rich = { wood: 20, brick: 20, sheep: 20, wheat: 20, ore: 20 };
    const withHand = (s: GameState): GameState => ({
      ...s,
      players: s.players.map((p, i) => (i === 0 ? { ...p, resources: rich } : p)),
    });

    // Fill the road supply
    let guard = 0;
    while (getPlayerPieceCounts(state, 'p1').roadsLeft > 0 && guard++ < 40) {
      state = withHand(state);
      const edges = getLegalRoadEdges(state);
      if (edges.length === 0) break;
      state = buildRoad(state, edges[0]);
    }
    expect(getPlayerPieceCounts(state, 'p1').roads).toBe(MAX_ROADS_PER_PLAYER);
    state = withHand(state);
    expect(getLegalRoadEdges(state)).toEqual([]);

    // Fill the port supply
    guard = 0;
    while (getPlayerPieceCounts(state, 'p1').settlementsLeft > 0 && guard++ < 10) {
      state = withHand(state);
      const verts = getLegalSettlementVertices(state);
      if (verts.length === 0) break;
      state = buildSettlement(state, verts[0]);
    }
    expect(getPlayerPieceCounts(state, 'p1').settlements).toBe(MAX_SETTLEMENTS_PER_PLAYER);
    state = withHand(state);
    expect(getLegalSettlementVertices(state)).toEqual([]);
    expect(() => buildSettlement(state, state.board.vertices[0].id)).toThrow();

    // Upgrade up to 4 citadels, then the 5th upgrade is refused
    guard = 0;
    while (getPlayerPieceCounts(state, 'p1').citiesLeft > 0 && guard++ < 10) {
      state = withHand(state);
      const cities = getLegalCityVertices(state);
      if (cities.length === 0) break;
      state = buildCity(state, cities[0]);
    }
    expect(getPlayerPieceCounts(state, 'p1').cities).toBe(MAX_CITIES_PER_PLAYER);
    state = withHand(state);
    expect(getLegalCityVertices(state)).toEqual([]);

    const breakdown = getVictoryPointBreakdown(state, 'p1');
    expect(breakdown.total).toBe(state.players[0].victoryPoints);
    expect(breakdown.cities).toBe(getPlayerPieceCounts(state, 'p1').cities * 2);
  });
});
