import { describe, expect, it } from 'vitest';
import {
  BOT_LEVELS,
  decideBotAction,
  getNextPendingBotDiscarder,
  respondBotDiscard,
  stepBot,
} from './botPlayer.ts';
import {
  buildCity,
  buyManeuverCard,
  createEmptyHand,
  createGameState,
  endTurn,
  filterStateForPlayer,
  getGameSummary,
  getPlayableManeuverCards,
  getTotalResourceCards,
  placeSetupRoad,
  placeSetupSettlement,
  proposePlayerTrade,
  SEAT_PRESETS,
  tradeWithBank,
} from './gameEngine.ts';
import { getBoardSize, MAP_MODES, normalizeGameOptions, normalizeSeatCount } from './gameOptions.ts';
import {
  areHexesAdjacent,
  generateBoard,
  isRedNumber,
  LARGE_NUMBER_TOKENS,
  LARGE_TERRAIN_COUNTS,
} from './hexMath.ts';
import type { GameState, MapMode, ResourceHand, TerrainType } from './types.ts';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const numeric = (a: number, b: number) => a - b;

function newGame(playerCount: number, seed: number, mapMode: MapMode = 'balanced', bots = true): GameState {
  const rng = createSeededRng(seed);
  return createGameState(
    generateBoard(rng, mapMode, getBoardSize(playerCount)),
    SEAT_PRESETS.slice(0, playerCount).map((preset, i) => ({
      ...preset,
      isBot: bots,
      ...(bots ? { botLevel: BOT_LEVELS[i % BOT_LEVELS.length] } : {}),
      // None of these captains changes what a build costs
      captainId: 'merchant' as const,
    })),
    10,
    rng,
  );
}

/** Six people (p1 on turn, opening placements done) with the given hands. */
function inMainAction(hands: Readonly<Record<string, Partial<ResourceHand>>>): GameState {
  let state = newGame(6, 7, 'balanced', false);
  while (state.phase !== 'ROLL_DICE') {
    const action = decideBotAction(state, () => 0)!;
    if (action.type === 'place_setup_settlement') state = placeSetupSettlement(state, action.vertexId);
    else if (action.type === 'place_setup_road') state = placeSetupRoad(state, action.edgeId);
    else throw new Error(`Unexpected ${action.type}`);
  }
  return {
    ...state,
    phase: 'MAIN_ACTION',
    players: state.players.map((p) => ({
      ...p,
      resources: { ...createEmptyHand(), ...hands[p.id] },
    })),
  };
}

const CARD = { sheep: 1, wheat: 1, ore: 1 };
const activeId = (state: GameState) => state.players[state.activePlayerIndex].id;

describe('Gran Flota: 30-hex board', () => {
  it('has 30 hexes in rows of 3-4-5-6-5-4-3 and a closed graph', () => {
    const board = generateBoard(createSeededRng(1), 'balanced', 'large');
    const rows = new Map<number, number>();
    for (const { coord } of board.hexes) {
      expect(Math.abs(coord.q + coord.r + coord.s)).toBe(0);
      rows.set(coord.r, (rows.get(coord.r) ?? 0) + 1);
    }
    expect([-3, -2, -1, 0, 1, 2, 3].map((r) => rows.get(r))).toEqual([3, 4, 5, 6, 5, 4, 3]);
    expect(Object.keys(board.hexesById)).toHaveLength(30);
    expect(board.vertices).toHaveLength(80);
    expect(board.edges).toHaveLength(109);
    // Euler: V - E + F = 1 for a single island without holes
    expect(board.vertices.length - board.edges.length + board.hexes.length).toBe(1);
  });

  it('keeps terrains, tokens and separated 6/8 across 200 seeds', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const board = generateBoard(createSeededRng(seed), 'balanced', 'large');
      const counts: Partial<Record<TerrainType, number>> = {};
      for (const hex of board.hexes) counts[hex.terrain] = (counts[hex.terrain] ?? 0) + 1;
      expect(counts).toEqual(LARGE_TERRAIN_COUNTS);

      const tokens = board.hexes.flatMap((h) => (h.numberToken === null ? [] : [h.numberToken]));
      expect(tokens.sort(numeric)).toEqual([...LARGE_NUMBER_TOKENS]);
      expect(board.hexes.every((h) => (h.terrain === 'desert') === (h.numberToken === null))).toBe(true);

      const reds = board.hexes.filter((h) => isRedNumber(h.numberToken));
      expect(reds).toHaveLength(6);
      expect(reds.some((a) => reds.some((b) => a !== b && areHexesAdjacent(a.coord, b.coord)))).toBe(false);

      expect(board.hexes.filter((h) => h.hasRobber).map((h) => h.id)).toEqual([board.robberHexId]);
      expect(board.hexesById[board.robberHexId].terrain).toBe('desert');
    }
  });

  it('places 11 coastal ports that never share a vertex', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const board = generateBoard(createSeededRng(seed), 'balanced', 'large');
      expect(board.ports).toHaveLength(11);
      expect(new Set(board.ports.flatMap((p) => p.vertexIds)).size).toBe(22);
      for (const port of board.ports) {
        expect(board.edgesById[port.edgeId].adjacentHexIds).toHaveLength(1);
      }
      expect(new Set(board.ports.flatMap((p) => p.resource ?? [])).size).toBe(5);
      expect(board.ports.filter((p) => p.ratio === 3)).toHaveLength(5);
    }
  });

  it('adapts both scenarios to the bigger map', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const fog = generateBoard(createSeededRng(seed), 'fog', 'large');
      const hidden = fog.hexes.filter((h) => h.isHidden);
      expect(hidden).toHaveLength(16);
      expect(hidden.some((h) => h.terrain === 'desert')).toBe(false);

      const isle = generateBoard(createSeededRng(seed), 'obsidian_isle', 'large');
      const craters = isle.hexes.filter((h) => h.isRich);
      expect(craters).toHaveLength(2);
      expect(craters.filter((h) => isRedNumber(h.numberToken))).toHaveLength(1);
      expect(isle.hexes.filter((h) => h.isSea)).toHaveLength(5);
      expect(isle.hexes.filter((h) => h.terrain === 'desert')).toHaveLength(8);
      const reds = isle.hexes.filter((h) => isRedNumber(h.numberToken));
      expect(reds.some((a) => reds.some((b) => a !== b && areHexesAdjacent(a.coord, b.coord)))).toBe(false);
      expect(isle.hexesById[isle.robberHexId].isSea).toBeUndefined();
    }
  });

  it('is used from 5 players on, or when the expansion is chosen', () => {
    expect([2, 3, 4, 5, 6].map((n) => getBoardSize(n))).toEqual([
      'standard', 'standard', 'standard', 'large', 'large',
    ]);
    expect(getBoardSize(3, { grandFleet: true })).toBe('large');
    expect(normalizeGameOptions({ grandFleet: true }).grandFleet).toBe(true);
    expect(normalizeGameOptions({ grandFleet: 'yes' })).not.toHaveProperty('grandFleet');
    const chosen = normalizeGameOptions({ grandFleet: true });
    expect(normalizeGameOptions({ victoryTarget: 8 }, chosen).grandFleet).toBe(true);
    expect(normalizeGameOptions({ grandFleet: false }, chosen)).not.toHaveProperty('grandFleet');
    expect([5, 6, 7, '6', undefined].map(normalizeSeatCount)).toEqual([5, 6, 4, 4, 4]);
  });
});

describe('Gran Flota: six navigators', () => {
  it('seats up to six with their own colours and a bigger deck', () => {
    const state = newGame(6, 3);
    expect(new Set(state.players.map((p) => p.color)).size).toBe(6);
    // 3 of each progress card for five or six, Marea Viva and Filón de Obsidiana included
    expect(state.maneuverDeck).toHaveLength(40);
    expect(state.maneuverDeck.filter((type) => type === 'living_tide')).toHaveLength(3);
    expect(state.maneuverDeck.filter((type) => type === 'obsidian_vein')).toHaveLength(3);
    expect(newGame(4, 3).maneuverDeck).toHaveLength(29);
    const board = generateBoard(createSeededRng(1), 'balanced', 'large');
    expect(() => createGameState(board, [...SEAT_PRESETS, { name: 'Siete', color: '#fff' }])).toThrow('6');
  });

  it('opens a special build for the rivals who can use it, in seat order', () => {
    let state = inMainAction({ p1: CARD, p3: CARD, p4: { wood: 1 }, p6: CARD });
    const owner = activeId(state);
    expect(owner).toBe('p1');
    const { turnSequence, turnNumber } = state;

    state = endTurn(state);
    expect([state.phase, activeId(state)]).toEqual(['SPECIAL_BUILD', 'p3']);
    expect(state.specialBuild).toEqual({ turnOwnerId: 'p1', waitingPlayerIds: expect.any(Array) });
    expect(filterStateForPlayer(state, 'p2').specialBuild?.waitingPlayerIds).toEqual([]);

    // Build or buy, but neither trade nor play cards
    state = buyManeuverCard(state);
    expect(getTotalResourceCards(state.players[2].resources)).toBe(0);
    expect(getPlayableManeuverCards(state)).toEqual([]);
    expect(() => tradeWithBank(state, 'wood', 'ore')).toThrow();
    expect(() =>
      proposePlayerTrade(state, 'p3', { ...createEmptyHand(), wood: 1 }, { ...createEmptyHand(), ore: 1 }),
    ).toThrow();

    // p4 and p5 cannot pay for anything; the owner of the turn is not asked again
    state = endTurn(state);
    expect([state.phase, activeId(state)]).toEqual(['SPECIAL_BUILD', 'p6']);
    expect(state.turnSequence).toBe(turnSequence);

    state = endTurn(state);
    expect([state.phase, activeId(state)]).toEqual(['ROLL_DICE', 'p2']);
    expect(state.specialBuild).toBeNull();
    expect([state.turnSequence, state.turnNumber]).toEqual([turnSequence + 1, turnNumber]);
  });

  it('goes straight to the next turn when nobody can build', () => {
    const state = endTurn(inMainAction({ p1: CARD }));
    expect([state.phase, activeId(state)]).toEqual(['ROLL_DICE', 'p2']);
  });

  it('waits for the own turn to claim a victory reached in the special build', () => {
    const base = inMainAction({ p2: { wheat: 2, ore: 3 } });
    const almost: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === 'p2' ? { ...p, victoryPoints: 9 } : p)),
    };
    const port = Object.entries(almost.buildings).find(([, b]) => b.ownerId === 'p2')![0];
    const built = buildCity(endTurn(almost), port);
    expect([built.phase, built.players[1].victoryPoints, built.winnerId]).toEqual(['SPECIAL_BUILD', 10, null]);
    const next = endTurn(built);
    expect([next.phase, next.winnerId]).toEqual(['GAME_OVER', 'p2']);
  });

  it('finishes bot matches of five and six on every map', () => {
    let specialBuilds = 0;
    for (const playerCount of [5, 6]) {
      for (const [m, mapMode] of MAP_MODES.entries()) {
        for (let seed = 1; seed <= 3; seed++) {
          let state = newGame(playerCount, 100 * m + seed, mapMode);
          const rng = createSeededRng(seed);
          for (let i = 0; i < 12_000 && state.phase !== 'GAME_OVER'; i++) {
            const bot = getNextPendingBotDiscarder(state);
            const before = state;
            state = bot ? respondBotDiscard(state, bot.id) : stepBot(state, rng);
            expect(state).not.toBe(before);
            if (state.phase === 'SPECIAL_BUILD') {
              specialBuilds++;
              expect(activeId(state)).not.toBe(state.specialBuild?.turnOwnerId);
            }
          }
          expect(state.phase).toBe('GAME_OVER');
          expect(getGameSummary(state).ranking).toHaveLength(playerCount);
        }
      }
    }
    expect(specialBuilds).toBeGreaterThan(100);
  });

  it('never opens a special build with four or fewer, not even on the big map', () => {
    const rng = createSeededRng(5);
    let state = createGameState(
      generateBoard(rng, 'balanced', getBoardSize(4, { grandFleet: true })),
      SEAT_PRESETS.slice(0, 4).map((p) => ({ ...p, isBot: true })),
      10,
      rng,
    );
    expect(state.board.hexes).toHaveLength(30);
    for (let i = 0; i < 12_000 && state.phase !== 'GAME_OVER'; i++) {
      const bot = getNextPendingBotDiscarder(state);
      state = bot ? respondBotDiscard(state, bot.id) : stepBot(state, rng);
      expect(state.phase).not.toBe('SPECIAL_BUILD');
    }
    expect(state.phase).toBe('GAME_OVER');
  });
});
