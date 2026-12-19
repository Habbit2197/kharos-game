import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS,
  decideBotAction,
  getNextPendingBotDiscarder,
  getNextPendingBotIsletChooser,
  respondBotDiscard,
  respondBotIsletChoice,
  stepBot,
} from './botPlayer.ts';
import {
  buildRoad,
  buildSettlement,
  buildShip,
  chooseIsletResource,
  computePlayerLongestRoad,
  createEmptyHand,
  createGameState,
  endTurn,
  filterStateForPlayer,
  getLegalPirateHexIds,
  getLegalRoadEdges,
  getLegalRobberHexIds,
  getLegalSettlementVertices,
  getLegalSetupSettlementVertices,
  getLegalShipEdges,
  getPlayerPieceCounts,
  getTotalResourceCards,
  LONGEST_ROAD_BONUS_VP,
  MAX_SHIPS_PER_PLAYER,
  movePirate,
  moveRobber,
  placeSetupSettlement,
  playManeuverCard,
  rollDice,
  SEAT_PRESETS,
  stealFromVictim,
} from './gameEngine.ts';
import { normalizeGameOptions } from './gameOptions.ts';
import {
  areHexesAdjacent,
  generateBoard,
  getBoardSizeOf,
  getIslands,
  getOuterIsleHexIds,
  isLandEdge,
  isLandVertex,
  isRedNumber,
  isSeaEdge,
} from './hexMath.ts';
import type { BoardSize, GameBoard, GameState, ResourceHand } from './types.ts';

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZES: readonly BoardSize[] = ['standard', 'large'];
const archipelago = (seed: number, size: BoardSize = 'standard') =>
  generateBoard(seeded(seed), 'balanced', size, true);

const RICH: ResourceHand = { wood: 5, brick: 5, sheep: 5, wheat: 5, ore: 5 };

/** Three people, p1 on turn with a full hand and nothing on the board. */
function inMainAction(seed = 3): GameState {
  const state = createGameState(
    archipelago(seed),
    SEAT_PRESETS.slice(0, 3).map((p) => ({ ...p, captainId: 'merchant' as const })),
    10,
    seeded(seed),
  );
  return {
    ...state,
    phase: 'MAIN_ACTION',
    setupStep: null,
    players: state.players.map((p) => ({ ...p, resources: p.id === 'p1' ? RICH : createEmptyHand() })),
  };
}

const settle = (state: GameState, vertexId: string, ownerId = 'p1', type: 'settlement' | 'city' = 'settlement'): GameState => ({
  ...state,
  buildings: { ...state.buildings, [vertexId]: { ownerId, type } },
});

const withHands = (state: GameState, hands: Readonly<Record<string, Partial<ResourceHand>>>): GameState => ({
  ...state,
  players: state.players.map((p) =>
    hands[p.id] ? { ...p, resources: { ...createEmptyHand(), ...hands[p.id] } } : p,
  ),
});

/** The pirate out of the way of everything that a test builds. */
const withPirateAwayFrom = (state: GameState, edgeIds: readonly string[]): GameState => ({
  ...state,
  board: {
    ...state.board,
    pirateHexId: state.board.hexes.find(
      (h) => h.isSea && !h.edgeIds.some((id) => edgeIds.includes(id)),
    )!.id,
  },
});

/** A chain of water edges from a coast vertex into the open sea: the first vertex is on land. */
function findSeaLane(board: GameBoard, length: number): { vertexIds: string[]; edgeIds: string[] } {
  const walk = (vertexIds: string[], edgeIds: string[]): { vertexIds: string[]; edgeIds: string[] } | null => {
    if (edgeIds.length === length) return { vertexIds, edgeIds };
    for (const id of board.verticesById[vertexIds.at(-1)!].adjacentEdgeIds) {
      const edge = board.edgesById[id];
      const next = edge.vertexIds.find((v) => v !== vertexIds.at(-1))!;
      if (vertexIds.includes(next) || isLandEdge(board, edge)) continue;
      const found = walk([...vertexIds, next], [...edgeIds, id]);
      if (found) return found;
    }
    return null;
  };
  for (const vertex of board.vertices) {
    const lane = isLandVertex(board, vertex) ? walk([vertex.id], []) : null;
    if (lane) return lane;
  }
  throw new Error('No sea lane');
}

const diceFor = (total: number) => {
  const first = Math.max(1, total - 6);
  const values = [first, total - first].map((die) => (die - 0.5) / 6);
  return () => values.shift() ?? 0;
};

describe('Rutas y Corsarios: archipelago', () => {
  it('splits the board into four islands with water all around', () => {
    for (const size of SIZES) {
      for (let seed = 1; seed <= 100; seed++) {
        const board = archipelago(seed, size);
        expect(board.hexes).toHaveLength(size === 'large' ? 61 : 37);
        expect(getBoardSizeOf(board)).toBe(size);
        expect(getIslands(board).map((island) => island.length).sort((a, b) => a - b)).toEqual(
          size === 'large' ? [3, 3, 15, 15] : [2, 2, 9, 9],
        );
        // All the water is one single sea, so ships can sail from any coast to any other
        const sea = board.hexes.filter((h) => h.isSea);
        const reached = [sea[0]];
        for (const hex of reached) {
          reached.push(...sea.filter((o) => !reached.includes(o) && areHexesAdjacent(o.coord, hex.coord)));
        }
        expect(reached).toHaveLength(sea.length);
      }
    }
  });

  it('puts one Islote de Obsidiana with a number on each outer isle', () => {
    for (const size of SIZES) {
      for (let seed = 1; seed <= 100; seed++) {
        const board = archipelago(seed, size);
        const islets = board.hexes.filter((h) => h.isObsidianIslet);
        expect(islets).toHaveLength(2);
        expect(islets.map((h) => h.numberToken).sort()).toEqual([5, 9]);
        const homes = islets.map((h) => getIslands(board).find((island) => island.includes(h.id))!);
        expect(homes[0]).not.toEqual(homes[1]);
        expect(homes.every((island) => island.length <= 3)).toBe(true);
        expect(getOuterIsleHexIds(board)).toEqual(new Set(homes.flat()));
      }
    }
  });

  it('gives a number to every productive tile, with 6 and 8 apart', () => {
    for (const size of SIZES) {
      for (let seed = 1; seed <= 100; seed++) {
        const { hexes, hexesById, robberHexId, pirateHexId } = archipelago(seed, size);
        for (const hex of hexes) {
          const pays = hex.terrain !== 'desert' || hex.isObsidianIslet === true;
          expect(hex.numberToken !== null).toBe(pays);
        }
        const reds = hexes.filter((h) => isRedNumber(h.numberToken));
        expect(reds.some((a) => reds.some((b) => areHexesAdjacent(a.coord, b.coord)))).toBe(false);
        const robbed = hexesById[robberHexId];
        expect([robbed.terrain, robbed.isSea, robbed.isObsidianIslet]).toEqual(['desert', undefined, undefined]);
        expect(hexesById[pirateHexId!].isSea).toBe(true);
      }
    }
  });

  it('spreads the docks along the main coasts without sharing a vertex', () => {
    for (const size of SIZES) {
      for (let seed = 1; seed <= 100; seed++) {
        const board = archipelago(seed, size);
        const outer = getOuterIsleHexIds(board);
        expect(board.ports).toHaveLength(size === 'large' ? 11 : 9);
        expect(new Set(board.ports.flatMap((p) => p.vertexIds)).size).toBe(board.ports.length * 2);
        for (const port of board.ports) {
          const edge = board.edgesById[port.edgeId];
          expect(isSeaEdge(board, edge) && isLandEdge(board, edge)).toBe(true);
          expect(edge.adjacentHexIds.some((id) => outer.has(id))).toBe(false);
        }
      }
    }
  });

  it('is an option of its own that the base game does not notice', () => {
    expect(normalizeGameOptions({ corsairRoutes: true }).corsairRoutes).toBe(true);
    expect(normalizeGameOptions({ corsairRoutes: 'yes' })).not.toHaveProperty('corsairRoutes');
    const chosen = normalizeGameOptions({ corsairRoutes: true, mapMode: 'random' });
    expect(chosen.mapMode).toBe('random');
    expect(normalizeGameOptions({ grandFleet: true }, chosen)).toMatchObject({ corsairRoutes: true, grandFleet: true });
    // The scenarios with a map of their own do not combine with it
    expect(normalizeGameOptions({ mapMode: 'fog' }, chosen).mapMode).toBe('balanced');
    expect(normalizeGameOptions({ corsairRoutes: false, mapMode: 'fog' }, chosen)).toEqual({ victoryTarget: 10, mapMode: 'fog' });

    const classic = generateBoard(seeded(1));
    expect(classic).not.toHaveProperty('isArchipelago');
    expect(classic).not.toHaveProperty('pirateHexId');
    const state: GameState = {
      ...settle(createGameState(classic, SEAT_PRESETS.slice(0, 2)), classic.vertices[0].id),
      phase: 'MAIN_ACTION',
    };
    expect(getLegalShipEdges(state, false)).toEqual([]);
    expect(() => buildShip(state, classic.vertices[0].adjacentEdgeIds[0])).toThrow(/Rutas y Corsarios/);
    expect(() => movePirate({ ...state, phase: 'MOVE_ROBBER' }, classic.hexes[0].id)).toThrow(/Rutas y Corsarios/);
  });

  it('starts everyone on the main islands, never in the water', () => {
    const state = createGameState(archipelago(4), SEAT_PRESETS.slice(0, 4));
    const { board } = state;
    const outer = getOuterIsleHexIds(board);
    const legal = getLegalSetupSettlementVertices(state);
    expect(legal.length).toBeGreaterThan(40);
    for (const id of legal) {
      const vertex = board.verticesById[id];
      expect(isLandVertex(board, vertex)).toBe(true);
      expect(vertex.adjacentHexIds.some((h) => outer.has(h))).toBe(false);
    }
    const islet = board.hexes.find((h) => h.isObsidianIslet)!;
    expect(() => placeSetupSettlement(state, islet.vertexIds[0])).toThrow(/exteriores/);
    const openSea = board.vertices.find((v) => !isLandVertex(board, v))!;
    expect(() => placeSetupSettlement(state, openSea.id)).toThrow();
  });
});

describe('Rutas y Corsarios: ships', () => {
  it('sail from a port or another ship, for 1 Teca and 1 Cáñamo', () => {
    let state = inMainAction();
    const { vertexIds, edgeIds } = findSeaLane(state.board, 3);
    state = withPirateAwayFrom(settle(state, vertexIds[0]), edgeIds);
    expect(getLegalShipEdges(state)).toContain(edgeIds[0]);
    expect(getLegalRoadEdges(state)).not.toContain(edgeIds[0]);
    expect(() => buildRoad(state, edgeIds[0])).toThrow();
    expect(() => buildShip(state, edgeIds[1])).toThrow(/junto a una aldea/);

    state = buildShip(state, edgeIds[0]);
    expect(state.ships).toEqual({ [edgeIds[0]]: 'p1' });
    expect(state.players[0].resources).toEqual({ ...RICH, wood: 4, sheep: 4 });
    expect(state.players[0].stats.shipsBuilt).toBe(1);
    expect(getPlayerPieceCounts(state, 'p1')).toMatchObject({ ships: 1, shipsLeft: MAX_SHIPS_PER_PLAYER - 1, roads: 0 });
    expect(() => buildShip(state, edgeIds[0])).toThrow();
    state = buildShip(state, edgeIds[1]);
    expect(getLegalShipEdges(state)).toContain(edgeIds[2]);
    expect(() => buildShip(withHands(state, { p1: { wood: 1, brick: 4 } }), edgeIds[2])).toThrow(/insuficientes/);
  });

  it('never go inland, nor continue from a road', () => {
    const base = inMainAction();
    const { board } = base;
    const inland = board.edges.find((e) => !isSeaEdge(board, e))!;
    expect(() => buildShip(settle(base, inland.vertexIds[0]), inland.id)).toThrow();

    // A road along the coast: its far end has water beside it, but no port
    const coast = board.edges.find((e) => isLandEdge(board, e) && isSeaEdge(board, e))!;
    const [home, end] = coast.vertexIds;
    const state = { ...settle(base, home), roads: { [coast.id]: 'p1' } };
    const beyond = board.verticesById[end].adjacentEdgeIds.filter((id) => id !== coast.id);
    expect(getLegalShipEdges(state, false).some((id) => beyond.includes(id))).toBe(false);
    const free = withPirateAwayFrom(settle(state, end), beyond);
    expect(getLegalShipEdges(free, false).some((id) => beyond.includes(id))).toBe(true);
  });

  it('reach an outer isle and let their owner settle there', () => {
    const base = inMainAction(5);
    const { board } = base;
    const outer = getOuterIsleHexIds(board);
    const isOuter = (id: string) => board.verticesById[id].adjacentHexIds.some((h) => outer.has(h));
    // Two ships: a site next to the port of departure would break the distance rule
    const route = board.vertices
      .filter((v) => isLandVertex(board, v) && !isOuter(v.id))
      .flatMap((from) =>
        from.adjacentEdgeIds.flatMap((first) => {
          const middle = board.edgesById[first].vertexIds.find((v) => v !== from.id)!;
          return board.verticesById[middle].adjacentEdgeIds
            .filter((second) => second !== first)
            .map((second) => ({
              from: from.id,
              at: board.edgesById[second].vertexIds.find((v) => v !== middle)!,
              edges: [first, second],
            }));
        }),
      )
      .find(({ at, edges }) => isOuter(at) && edges.every((id) => isSeaEdge(board, board.edgesById[id])))!;
    let state = withPirateAwayFrom(settle(base, route.from), route.edges);
    expect(getLegalSettlementVertices(state)).not.toContain(route.at);
    for (const id of route.edges) state = buildShip(state, id);
    expect(getLegalSettlementVertices(state)).toContain(route.at);
    state = buildSettlement(state, route.at);
    expect(state.buildings[route.at]).toEqual({ ownerId: 'p1', type: 'settlement' });
  });

  it('count for the Gran Ruta Comercial, joined to roads only through a port', () => {
    let state = inMainAction();
    const { board } = state;
    const { vertexIds, edgeIds } = findSeaLane(board, 3);
    const home = vertexIds[0];
    // Two roads inland from the port where the ships start
    const first = board.verticesById[home].adjacentEdgeIds.find((id) => isLandEdge(board, board.edgesById[id]))!;
    const middle = board.edgesById[first].vertexIds.find((v) => v !== home)!;
    const second = board.verticesById[middle].adjacentEdgeIds.find(
      (id) => id !== first && isLandEdge(board, board.edgesById[id]),
    )!;
    const roads = { [first]: 'p1', [second]: 'p1' };
    const ships = Object.fromEntries(edgeIds.map((id) => [id, 'p1']));
    const port = { [home]: { ownerId: 'p1', type: 'settlement' as const } };
    expect(computePlayerLongestRoad(board, roads, port, 'p1', ships)).toBe(5);
    expect(computePlayerLongestRoad(board, roads, {}, 'p1', ships)).toBe(3);
    expect(computePlayerLongestRoad(board, roads, port, 'p1')).toBe(2);

    state = withPirateAwayFrom({ ...settle(state, home), roads }, edgeIds);
    for (const id of edgeIds) state = buildShip(state, id);
    expect([state.longestRoadOwnerId, state.longestRoadLength]).toEqual(['p1', 5]);
    expect(state.players[0].victoryPoints).toBe(LONGEST_ROAD_BONUS_VP);
  });

  it('can be the free routes of Construcción de Rutas', () => {
    let state = inMainAction();
    const { vertexIds, edgeIds } = findSeaLane(state.board, 2);
    state = withPirateAwayFrom(withHands(settle(state, vertexIds[0]), { p1: {} }), edgeIds);
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === 'p1' ? { ...p, maneuverCards: [{ id: 'mc', type: 'road_building', boughtOnTurn: 0, played: false }] } : p,
      ),
    };
    expect(getLegalShipEdges(state)).toEqual([]);
    state = playManeuverCard(state, 'mc');
    expect(state.freeRoadsRemaining).toBe(2);
    state = buildShip(state, edgeIds[0]);
    state = buildShip(state, edgeIds[1]);
    expect(state.freeRoadsRemaining).toBe(0);
    expect(() => buildShip(state, edgeIds[1])).toThrow();
  });
});

describe('Rutas y Corsarios: Buque Corsario', () => {
  const pirateTurn = () => {
    const base = inMainAction();
    const water = base.board.hexes.find((h) => h.isSea && h.id !== base.board.pirateHexId)!;
    return { water, base: { ...base, phase: 'MOVE_ROBBER' as const } };
  };

  it('is an alternative to the corsair on land, each in its own element', () => {
    const { base, water } = pirateTurn();
    const { board } = base;
    expect(getLegalRobberHexIds(base).some((id) => board.hexesById[id].isSea)).toBe(false);
    expect(getLegalPirateHexIds(base)).toHaveLength(board.hexes.filter((h) => h.isSea).length - 1);
    expect(() => moveRobber(base, water.id)).toThrow(/Buque Corsario/);
    expect(() => movePirate(base, board.robberHexId)).toThrow(/agua/);
    expect(() => movePirate(base, board.pirateHexId!)).toThrow(/otras aguas/);
    expect(() => movePirate({ ...base, phase: 'MAIN_ACTION' }, water.id)).toThrow();
    expect(() => movePirate({ ...base, pendingDiscards: { p2: 4 } }, water.id)).toThrow(/descarten/);

    const moved = movePirate(base, water.id);
    expect([moved.phase, moved.board.pirateHexId, moved.board.robberHexId]).toEqual(['MAIN_ACTION', water.id, board.robberHexId]);
    const robbed = moveRobber(base, getLegalRobberHexIds(base)[0]);
    expect(robbed.board.pirateHexId).toBe(board.pirateHexId);
  });

  it('closes the edges of its water to new ships', () => {
    let state = inMainAction();
    const { vertexIds, edgeIds } = findSeaLane(state.board, 1);
    state = settle(state, vertexIds[0]);
    const water = state.board.hexes.find((h) => h.isSea && h.edgeIds.includes(edgeIds[0]))!;
    expect(getLegalShipEdges(withPirateAwayFrom(state, edgeIds))).toContain(edgeIds[0]);
    const closed: GameState = { ...state, board: { ...state.board, pirateHexId: water.id } };
    expect(getLegalShipEdges(closed).filter((id) => water.edgeIds.includes(id))).toEqual([]);
    expect(() => buildShip(closed, edgeIds[0])).toThrow(/bloquea/);
  });

  it('robs a rival with a ship beside it, chosen when there are several', () => {
    const { base, water } = pirateTurn();
    const hands = { p2: { ore: 2 }, p3: { wheat: 1 } };
    const one = movePirate(
      { ...withHands(base, hands), ships: { [water.edgeIds[0]]: 'p2', [water.edgeIds[1]]: 'p1' } },
      water.id,
    );
    expect(one.phase).toBe('MAIN_ACTION');
    expect(one.lastSteal).toMatchObject({ thiefId: 'p1', victimId: 'p2', resource: 'ore' });

    const several = movePirate(
      { ...withHands(base, hands), ships: { [water.edgeIds[0]]: 'p2', [water.edgeIds[1]]: 'p3' } },
      water.id,
    );
    expect([several.phase, several.pendingStealVictimIds]).toEqual(['MOVE_ROBBER', ['p2', 'p3']]);
    const done = stealFromVictim(several, 'p3');
    expect([done.phase, getTotalResourceCards(done.players[2].resources)]).toEqual(['MAIN_ACTION', 0]);
  });

  it('also answers a Vigía, and then gives the dice back', () => {
    const { base, water } = pirateTurn();
    let state: GameState = {
      ...base,
      phase: 'ROLL_DICE',
      players: base.players.map((p) =>
        p.id === 'p1' ? { ...p, maneuverCards: [{ id: 'mc', type: 'knight', boughtOnTurn: 0, played: false }] } : p,
      ),
    };
    state = playManeuverCard(state, 'mc');
    expect(getLegalPirateHexIds(state)).toContain(water.id);
    expect(movePirate(state, water.id).phase).toBe('ROLL_DICE');
  });
});

describe('Rutas y Corsarios: Islotes de Obsidiana', () => {
  function onIslet() {
    const base = inMainAction();
    const islet = base.board.hexes.find((h) => h.isObsidianIslet && h.numberToken === 5)!;
    const state = withHands(
      {
        ...settle(settle(base, islet.vertexIds[0], 'p1', 'city'), islet.vertexIds[2], 'p2'),
        phase: 'ROLL_DICE',
      },
      { p1: {}, p2: {} },
    );
    return { islet, state: settle(state, islet.vertexIds[4], 'p2') };
  }

  it('give one resource of choice per port or citadel before the turn goes on', () => {
    const { islet, state } = onIslet();
    let next = rollDice(state, diceFor(5));
    expect(next.phase).toBe('CHOOSE_RESOURCE');
    expect(next.lastRoll?.producingHexIds).toContain(islet.id);
    expect(next.pendingIsletChoices).toEqual({ p1: 1, p2: 2 });
    expect(filterStateForPlayer(next, 'p3').pendingIsletChoices).toEqual({ p1: 1, p2: 2 });
    // The choice is still to come, but it is not an empty roll
    expect(next.players.map((p) => p.tideTokens)).toEqual([0, 0, 1]);
    expect(() => endTurn(next)).toThrow();
    expect(() => chooseIsletResource(next, 'p3', 'ore')).toThrow();
    expect(() => chooseIsletResource(next, 'p1', 'gold' as 'ore')).toThrow(/no válido/);

    const before = { p1: next.players[0].resources, p2: next.players[1].resources };
    next = chooseIsletResource(next, 'p2', 'ore');
    next = chooseIsletResource(next, 'p1', 'wheat');
    expect([next.phase, next.pendingIsletChoices]).toEqual(['CHOOSE_RESOURCE', { p2: 1 }]);
    expect(() => chooseIsletResource(next, 'p1', 'wheat')).toThrow();
    next = chooseIsletResource(next, 'p2', 'wood');
    expect([next.phase, next.pendingIsletChoices]).toEqual(['MAIN_ACTION', {}]);
    expect(next.players[0].resources).toEqual({ ...before.p1, wheat: before.p1.wheat + 1 });
    expect(next.players.map((p) => p.stats.isletGoods)).toEqual([1, 2, undefined]);
    expect(next.players[1].resources).toEqual({ ...before.p2, ore: before.p2.ore + 1, wood: before.p2.wood + 1 });
    expect(() => chooseIsletResource(next, 'p1', 'wheat')).toThrow();
  });

  it('give nothing under the corsair or without a port on them', () => {
    const { islet, state } = onIslet();
    const robbed = moveRobber({ ...state, phase: 'MOVE_ROBBER' }, islet.id);
    expect(rollDice({ ...robbed, phase: 'ROLL_DICE' }, diceFor(5)).phase).toBe('MAIN_ACTION');
    expect(rollDice({ ...state, buildings: {} }, diceFor(5)).phase).toBe('MAIN_ACTION');
    expect(rollDice(state, diceFor(9)).phase).toBe('MAIN_ACTION');
  });
});

describe('Rutas y Corsarios: bots', () => {
  it('finish matches of any size, sailing and collecting on the way', () => {
    let ships = 0;
    let outerPorts = 0;
    let choices = 0;
    for (const seats of [2, 3, 4, 5, 6]) {
      for (let seed = 1; seed <= 12; seed++) {
        const rng = seeded(seats * 100 + seed);
        let state = createGameState(
          generateBoard(rng, seed % 2 ? 'balanced' : 'random', seats > 4 ? 'large' : 'standard', true),
          SEAT_PRESETS.slice(0, seats).map((p, i) => ({ ...p, isBot: true, botLevel: BOT_LEVELS[i % 3] })),
          10,
          rng,
        );
        for (let i = 0; i < 12_000 && state.phase !== 'GAME_OVER'; i++) {
          const before = state;
          const discarder = getNextPendingBotDiscarder(state);
          const chooser = getNextPendingBotIsletChooser(state);
          if (chooser) choices++;
          state = discarder
            ? respondBotDiscard(state, discarder.id)
            : chooser
              ? respondBotIsletChoice(state, chooser.id)
              : stepBot(state, rng);
          expect(state).not.toBe(before);
        }
        expect(state.phase).toBe('GAME_OVER');
        const { board } = state;
        const placed = Object.keys(state.ships ?? {});
        ships += placed.length;
        expect(placed.every((id) => isSeaEdge(board, board.edgesById[id]) && !state.roads[id])).toBe(true);
        expect(Object.keys(state.roads).every((id) => isLandEdge(board, board.edgesById[id]))).toBe(true);
        const outer = getOuterIsleHexIds(board);
        for (const id of Object.keys(state.buildings)) {
          expect(isLandVertex(board, board.verticesById[id])).toBe(true);
          if (board.verticesById[id].adjacentHexIds.some((h) => outer.has(h))) outerPorts++;
        }
      }
    }
    expect(ships).toBeGreaterThan(100);
    expect(outerPorts).toBeGreaterThan(10);
    expect(choices).toBeGreaterThan(10);
  });

  it('send the ship when it hurts more than the corsair on land', () => {
    const base = withHands(inMainAction(), { p2: { ore: 3 } });
    const water = base.board.hexes.find((h) => h.isSea && h.id !== base.board.pirateHexId)!;
    const state: GameState = { ...base, phase: 'MOVE_ROBBER', ships: { [water.edgeIds[0]]: 'p2', [water.edgeIds[1]]: 'p2' } };
    const action = decideBotAction(state, () => 0)!;
    expect(action.type).toBe('move_pirate');
    expect(action.type === 'move_pirate' && state.board.hexesById[action.hexId].edgeIds).toEqual(
      expect.arrayContaining([water.edgeIds[0]]),
    );
  });
});
