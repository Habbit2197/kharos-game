import { describe, expect, it } from 'vitest';
import {
  chooseBotEnclave,
  decideBotAction,
  getNextPendingBotDiscarder,
  getNextPendingBotIsletChooser,
  respondBotDiscard,
  respondBotIsletChoice,
  stepBot,
} from './botPlayer.ts';
import {
  buildCity,
  buildRoad,
  buildShip,
  createEmptyHand,
  createGameState,
  endTurn,
  getCartographerWaivedOptions,
  getLegalPirateHexIds,
  getLegalRoadEdges,
  getLegalRobberHexIds,
  getLegalShipEdges,
  getPirateStealVictims,
  getPlayerTradeRatio,
  getRoadCost,
  getRobberStealVictims,
  getTotalResourceCards,
  movePirate,
  moveRobber,
  rollDice,
  SEAT_PRESETS,
  tradeWithBank,
  buildSettlement,
  getCaptainAbilityStatus,
  getLegalSettlementVertices,
  MERCHANT_BANK_RATIO,
} from './gameEngine.ts';
import { DEFAULT_GAME_OPTIONS, getBoardSize, NEW_MATCH_OPTIONS, normalizeGameOptions } from './gameOptions.ts';
import { generateBoard, isSeaEdge } from './hexMath.ts';
import {
  ENCLAVE_TYPES,
  getProductionYield,
  getTideStatus,
  isCoastalHex,
  canSmuggle,
  isHexBlockedByRobber,
  TIDE_TURNS,
} from './obsidianRules.ts';
import type { CaptainId } from './captains.ts';
import type {
  Building,
  EnclaveType,
  GameState,
  HexTile,
  MapMode,
  ResourceHand,
  Ruleset,
  TideId,
} from './types.ts';

function createRng(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

const hand = (cards: Partial<ResourceHand>): ResourceHand => ({ ...createEmptyHand(), ...cards });
const citadel = (ownerId: string, enclave?: EnclaveType): Building => ({
  ownerId,
  type: 'city',
  ...(enclave ? { enclave } : {}),
});

/** First turn of each tide. */
const TURN_OF: Readonly<Record<TideId, number>> = {
  calm: 1,
  trade_winds: 1 + TIDE_TURNS,
  volcanic_fever: 1 + 2 * TIDE_TURNS,
  blockade: 1 + 3 * TIDE_TURNS,
};

/** p1 (El Vigía unless told otherwise) in MAIN_ACTION on an empty board, in calm waters. */
function setUp({
  ruleset = 'obsidian',
  captainId = 'lookout',
  archipelago = false,
  ...patch
}: {
  readonly ruleset?: Ruleset;
  readonly captainId?: CaptainId;
  readonly archipelago?: boolean;
} & Partial<GameState> = {}): GameState {
  const rng = createRng(7);
  const state = createGameState(
    generateBoard(rng, 'balanced', 'standard', archipelago),
    SEAT_PRESETS.slice(0, 3).map((p, i) => ({ ...p, captainId: i === 0 ? captainId : 'forger' })),
    10,
    rng,
    ruleset,
  );
  return { ...state, phase: 'MAIN_ACTION', setupStep: null, ...patch };
}

const withHand = (state: GameState, playerId: string, cards: Partial<ResourceHand>): GameState => ({
  ...state,
  players: state.players.map((p) => (p.id === playerId ? { ...p, resources: hand(cards) } : p)),
});

const diceFor = (total: number) => {
  const first = Math.max(1, total - 6);
  const rolls = [first, total - first].map((die) => (die - 0.5) / 6);
  return () => rolls.shift()!;
};

const isProducing = (hex: HexTile) => hex.terrain !== 'desert' && hex.numberToken !== null;
const findCoast = (state: GameState) =>
  state.board.hexes.find((hex) => isProducing(hex) && isCoastalHex(state.board, hex.id))!;
const findInland = (state: GameState) =>
  state.board.hexes.find((hex) => isProducing(hex) && !isCoastalHex(state.board, hex.id))!;

describe('ruleset', () => {
  it('is what the menus propose, while anything silent about it plays the classic rules', () => {
    expect(NEW_MATCH_OPTIONS.ruleset).toBe('obsidian');
    expect(normalizeGameOptions({ ruleset: 'obsidian' }).ruleset).toBe('obsidian');
    expect(normalizeGameOptions({})).toEqual(DEFAULT_GAME_OPTIONS);
    expect(normalizeGameOptions({ ruleset: 'pirate' }).ruleset).toBeUndefined();
    expect(normalizeGameOptions({ victoryTarget: 8 }, NEW_MATCH_OPTIONS).ruleset).toBe('obsidian');
    expect(normalizeGameOptions({ ruleset: 'classic' }, NEW_MATCH_OPTIONS).ruleset).toBeUndefined();
  });

  it('keeps «Travesía Clásica» free of enclaves and tides', () => {
    const base = setUp({ ruleset: 'classic' });
    expect(base.ruleset).toBeUndefined();
    const vertexId = findCoast(base).vertexIds[0];
    const ready = withHand(
      { ...base, buildings: { [vertexId]: { ownerId: 'p1', type: 'settlement' } } },
      'p1',
      { wheat: 2, ore: 3 },
    );
    expect(() => buildCity(ready, vertexId, 'market')).toThrow('Travesía Clásica');
    expect(buildCity(ready, vertexId).buildings[vertexId]).toEqual({ ownerId: 'p1', type: 'city' });
    for (const turnSequence of Object.values(TURN_OF)) {
      const later = { ...ready, turnSequence };
      expect(getTideStatus(later)).toBeNull();
      expect(getPlayerTradeRatio(later, 'p1', 'wood')).toBe(4);
      expect(getRoadCost(later, 'p1')).toEqual({ wood: 1, brick: 1 });
      const volcano = later.board.hexes.find((hex) => hex.terrain === 'ore')!;
      expect(getProductionYield(later, volcano, citadel('p1'))).toBe(2);
    }
  });
});

describe('enclaves', () => {
  it('upgrades a port into the chosen one for 2 Especias and 3 Obsidiana, worth 2 PV in all', () => {
    const base = setUp();
    const vertexId = findCoast(base).vertexIds[0];
    const ready = withHand(
      {
        ...base,
        buildings: { [vertexId]: { ownerId: 'p1', type: 'settlement' } },
        players: base.players.map((p) => ({ ...p, victoryPoints: 1 })),
      },
      'p1',
      { wheat: 2, ore: 3, wood: 1 },
    );
    expect(() => buildCity(ready, vertexId)).toThrow('Elige entre Lonja Mercante');
    expect(() => buildCity(ready, vertexId, 'casino' as EnclaveType)).toThrow('Elige entre');
    for (const enclave of ENCLAVE_TYPES) {
      const built = buildCity(ready, vertexId, enclave);
      expect(built.buildings[vertexId]).toEqual({ ownerId: 'p1', type: 'city', enclave });
      expect(built.players[0].resources).toEqual(hand({ wood: 1 }));
      expect(built.players[0].victoryPoints).toBe(2);
    }
    expect(buildCity(ready, vertexId, 'shipyard').logs[0].message).toBe(
      'Amplió una Aldea a Astillero (+1 PV).',
    );
    // Nor can it change trade afterwards
    expect(() =>
      buildCity(withHand(buildCity(ready, vertexId, 'market'), 'p1', { wheat: 2, ore: 3 }), vertexId, 'fortress'),
    ).toThrow('propias aldeas');
  });

  describe('Lonja Mercante', () => {
    const base = setUp();
    const generic = base.board.ports.find((port) => port.ratio === 3)!;
    const special = base.board.ports.find((port) => port.ratio === 2)!;
    const inland = findInland(base).vertexIds.find(
      (id) => !base.board.ports.some((port) => port.vertexIds.includes(id)),
    )!;
    const ratio = (state: GameState, buildings: GameState['buildings'], res = special.resource!) =>
      getPlayerTradeRatio({ ...state, buildings }, 'p1', res);

    it('takes one card off the bank and the docks, down to 2:1', () => {
      expect(ratio(base, { [inland]: citadel('p1', 'fortress') })).toBe(4);
      expect(ratio(base, { [inland]: citadel('p1', 'market') })).toBe(3);
      expect(ratio(base, { [generic.vertexIds[0]]: citadel('p1', 'market') })).toBe(2);
      expect(ratio(base, { [special.vertexIds[0]]: citadel('p1', 'market') })).toBe(2);
      // It only serves its owner
      expect(ratio(base, { [inland]: citadel('p2', 'market') })).toBe(4);

      const traded = tradeWithBank(
        withHand({ ...base, buildings: { [inland]: citadel('p1', 'market') } }, 'p1', { wood: 3 }),
        'wood',
        'ore',
      );
      expect(traded.players[0].resources).toEqual(hand({ ore: 1 }));
      // Not a harbour rate: the medal for winning without docks is still within reach
      expect(traded.players[0].stats.portTradesMade).toBe(0);
    });

    it('adds up with El Mercader and spares the ability of La Armadora when it is not needed', () => {
      const merchant = setUp({ captainId: 'merchant' });
      expect(ratio(merchant, { [inland]: citadel('p1', 'market') })).toBe(2);

      const owner = setUp({ captainId: 'shipowner' });
      const res = special.resource === 'wood' ? 'ore' : 'wood';
      const trade = (enclave: EnclaveType) =>
        tradeWithBank(
          withHand(
            { ...owner, buildings: { [generic.vertexIds[0]]: citadel('p1', enclave) } },
            'p1',
            { [res]: 2 },
          ),
          res,
          'sheep',
        ).players[0];
      expect(trade('fortress').captainUsedOnTurn).toBe(1);
      expect(trade('market').captainUsedOnTurn).toBeUndefined();
    });
  });

  describe('Fortaleza Costera', () => {
    const base = setUp();
    const hex = base.board.hexes.find((h) => isProducing(h) && !h.hasRobber)!;
    const [near, , , far] = hex.vertexIds;
    const guarded: GameState = {
      ...withHand(withHand(base, 'p2', { wood: 1 }), 'p3', { wood: 1 }),
      buildings: { [near]: citadel('p2', 'fortress'), [far]: { ownerId: 'p3', type: 'settlement' } },
    };

    it('closes the tiles it touches to the corsair, and only those', () => {
      const raid: GameState = { ...guarded, phase: 'MOVE_ROBBER' };
      const sheltered = base.board.verticesById[near].adjacentHexIds;
      const legal = getLegalRobberHexIds(raid);
      expect(sheltered.some((id) => legal.includes(id))).toBe(false);
      expect(legal).toHaveLength(
        base.board.hexes.filter((h) => !h.hasRobber && !sheltered.includes(h.id)).length,
      );
      expect(() => moveRobber(raid, hex.id)).toThrow('Una Fortaleza Costera protege');
      // Neighbours of that tile are covered too
      expect(getRobberStealVictims(raid, hex.id)).toEqual([]);
      expect(
        getRobberStealVictims({ ...raid, buildings: { ...raid.buildings, [near]: citadel('p2') } }, hex.id),
      ).toEqual(['p2', 'p3']);
    });

    it('lifts the siege of a corsair that was already there', () => {
      const besieged = (enclave: EnclaveType): GameState => ({
        ...guarded,
        phase: 'ROLL_DICE',
        board: { ...base.board, robberHexId: hex.id },
        buildings: { [near]: citadel('p2', enclave) },
      });
      const gain = (state: GameState) =>
        getTotalResourceCards(rollDice(state, diceFor(hex.numberToken!)).players[1].resources) - 1;
      expect(isHexBlockedByRobber(besieged('market'), hex.id)).toBe(true);
      expect(isHexBlockedByRobber(besieged('fortress'), hex.id)).toBe(false);
      expect(gain(besieged('fortress')) - gain(besieged('market'))).toBe(2);
    });

    it('leaves the corsair somewhere to go even if every tile is sheltered', () => {
      const walls = Object.fromEntries(
        base.board.hexes.map((h) => [h.vertexIds[0], citadel('p2', 'fortress')]),
      );
      const raid: GameState = { ...guarded, phase: 'MOVE_ROBBER', buildings: walls };
      const legal = getLegalRobberHexIds(raid);
      expect(legal).toHaveLength(base.board.hexes.length - 1);
      const moved = moveRobber(raid, legal[0]);
      expect(moved.phase).toBe('MAIN_ACTION');
      expect(moved.lastSteal).toBeNull();
    });

    it('keeps the Buque Corsario away from its waters', () => {
      const sea = setUp({ archipelago: true, phase: 'MOVE_ROBBER' });
      const edge = sea.board.edges.find(
        (e) =>
          isSeaEdge(sea.board, e) &&
          e.adjacentHexIds.filter((id) => sea.board.hexesById[id].isSea && id !== sea.board.pirateHexId).length === 1 &&
          e.adjacentHexIds.some((id) => !sea.board.hexesById[id].isSea),
      )!;
      const water = edge.adjacentHexIds.find((id) => sea.board.hexesById[id].isSea)!;
      const build = (enclave: EnclaveType): GameState =>
        withHand(
          withHand(
            {
              ...sea,
              buildings: { [edge.vertexIds[0]]: citadel('p2', enclave) },
              ships: { [edge.id]: 'p2' },
            },
            'p2',
            { ore: 1 },
          ),
          'p1',
          { wood: 1, sheep: 1 },
        );
      expect(getLegalPirateHexIds(build('market'))).toContain(water);
      expect(getPirateStealVictims(build('market'), water)).toEqual(['p2']);
      expect(getLegalPirateHexIds(build('fortress'))).not.toContain(water);
      expect(getPirateStealVictims(build('fortress'), water)).toEqual([]);
      expect(() => movePirate(build('fortress'), water)).toThrow('Una Fortaleza Costera protege');

      // A pirate already anchored there no longer closes the water
      const launch = (enclave: EnclaveType): GameState => ({
        ...build(enclave),
        phase: 'MAIN_ACTION',
        board: { ...sea.board, pirateHexId: water },
        buildings: { [edge.vertexIds[0]]: citadel('p1', enclave) },
        ships: {},
      });
      expect(() => buildShip(launch('market'), edge.id)).toThrow('bloquea esas aguas');
      expect(getLegalShipEdges(launch('fortress'))).toContain(edge.id);
      expect(buildShip(launch('fortress'), edge.id).ships?.[edge.id]).toBe('p1');
    });
  });

  describe('Astillero', () => {
    it('collects one more card from coastal tiles, and nothing more inland', () => {
      const base = setUp({ phase: 'ROLL_DICE' });
      const gain = (hex: HexTile, enclave: EnclaveType) => {
        const state: GameState = {
          ...base,
          board: { ...base.board, robberHexId: 'nowhere' },
          buildings: { [hex.vertexIds[0]]: citadel('p1', enclave) },
        };
        const { resources } = rollDice(state, diceFor(hex.numberToken!)).players[0];
        return resources[hex.terrain as keyof ResourceHand];
      };
      const coast = findCoast(base);
      const inland = findInland(base);
      expect(gain(coast, 'shipyard') - gain(coast, 'market')).toBeGreaterThanOrEqual(1);
      expect(getProductionYield(base, coast, citadel('p1', 'shipyard'))).toBe(3);
      expect(getProductionYield(base, inland, citadel('p1', 'shipyard'))).toBe(2);
      expect(getProductionYield(base, coast, { ownerId: 'p1', type: 'settlement' })).toBe(1);
      // Every dock is on one of those tiles
      for (const port of base.board.ports) {
        for (const id of base.board.edgesById[port.edgeId].adjacentHexIds) {
          expect(isCoastalHex(base.board, id)).toBe(true);
        }
      }
    });

    it('no longer spares the Teca of roads and ships: only the Vientos Alisios do', () => {
      const base = setUp({ archipelago: true });
      const edge = base.board.edges.find(
        (e) =>
          isSeaEdge(base.board, e) &&
          e.adjacentHexIds.some((id) => !base.board.hexesById[id].isSea) &&
          !e.adjacentHexIds.includes(base.board.pirateHexId!),
      )!;
      const at = (enclave: EnclaveType, cards: Partial<ResourceHand>) =>
        withHand({ ...base, buildings: { [edge.vertexIds[0]]: citadel('p1', enclave) } }, 'p1', cards);

      expect(getLegalRoadEdges(at('shipyard', { brick: 1 }))).toEqual([]);
      expect(() => buildShip(at('shipyard', { sheep: 1 }), edge.id)).toThrow('Recursos insuficientes');
      // Turn 7: the Vientos Alisios blow for everyone
      const windy = (cards: Partial<ResourceHand>) => ({ ...at('market', cards), turnSequence: 7 });
      const road = getLegalRoadEdges(windy({ brick: 1 }))[0];
      expect(buildRoad(windy({ brick: 1 }), road).players[0].resources).toEqual(hand({}));
      expect(buildShip(windy({ sheep: 1, wood: 1 }), edge.id).players[0].resources).toEqual(hand({ wood: 1 }));
    });
  });
});

describe('tides', () => {
  it('follow one another every six turns of the table', () => {
    const base = setUp();
    const at = (turnSequence: number) => getTideStatus({ ...base, turnSequence });
    expect(at(1)).toEqual({ current: 'calm', next: 'trade_winds', turnsLeft: 6 });
    expect(at(6)).toEqual({ current: 'calm', next: 'trade_winds', turnsLeft: 1 });
    expect(at(7)).toEqual({ current: 'trade_winds', next: 'volcanic_fever', turnsLeft: 6 });
    expect(at(13)?.current).toBe('volcanic_fever');
    expect(at(19)).toEqual({ current: 'blockade', next: 'calm', turnsLeft: 6 });
    expect(at(25)?.current).toBe('calm');

    const changed = endTurn({ ...base, turnSequence: 6 });
    expect(changed.logs[0].message).toMatch(/^Cambia la marea: Vientos Alisios\./);
    expect(changed.logs[1].message).toBe('Terminó su turno. Turno de Mateo.');
    expect(endTurn({ ...base, turnSequence: 5 }).logs[0].message).toBe('Terminó su turno. Turno de Mateo.');
  });

  it('Vientos Alisios: routes cost 1 Teca less, but never nothing', () => {
    const windy = setUp({ turnSequence: TURN_OF.trade_winds });
    const vertexId = findInland(windy).vertexIds[0];
    const at = (state: GameState, enclave: EnclaveType, cards: Partial<ResourceHand>) =>
      withHand({ ...state, buildings: { [vertexId]: citadel('p1', enclave) } }, 'p1', cards);
    const edgeId = windy.board.verticesById[vertexId].adjacentEdgeIds[0];

    expect(buildRoad(at(windy, 'market', { wood: 1, brick: 1 }), edgeId).players[0].resources).toEqual(
      hand({ wood: 1 }),
    );
    // On top of an Astillero it still costs the stone
    expect(getRoadCost(at(windy, 'shipyard', {}), 'p1')).toEqual({ brick: 1 });
    expect(getLegalRoadEdges(at(windy, 'shipyard', { wood: 3 }))).toEqual([]);

    // La Cartógrafa keeps her discount for a dearer road, unless she has no stone
    const chart = setUp({ turnSequence: TURN_OF.trade_winds, captainId: 'cartographer' });
    const saved = buildRoad(at(chart, 'market', { wood: 1, brick: 1 }), edgeId).players[0];
    expect(saved).toMatchObject({ resources: hand({ wood: 1 }), captainRoadDiscountUsed: false });
    const noStone = at(chart, 'market', { wood: 1 });
    expect(getCartographerWaivedOptions(noStone.players[0], getRoadCost(noStone, 'p1'))).toEqual(['brick']);
    expect(buildRoad(noStone, edgeId).players[0]).toMatchObject({
      resources: hand({}),
      captainRoadDiscountUsed: true,
    });
  });

  it('Fiebre Volcánica: every building collects one more Obsidiana', () => {
    const base = setUp({ phase: 'ROLL_DICE' });
    const volcano = base.board.hexes.find((hex) => hex.terrain === 'ore' && hex.numberToken !== null)!;
    const other = base.board.hexes.find((hex) => hex.terrain === 'wood')!;
    const ore = (turnSequence: number) =>
      rollDice(
        {
          ...base,
          turnSequence,
          board: { ...base.board, robberHexId: 'nowhere' },
          buildings: {
            [volcano.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' },
            [volcano.vertexIds[2]]: citadel('p2', 'market'),
          },
        },
        diceFor(volcano.numberToken!),
      ).players.map((p) => p.resources.ore);
    const calm = ore(TURN_OF.calm);
    const fever = ore(TURN_OF.volcanic_fever);
    expect(fever[0]).toBeGreaterThan(calm[0]);
    expect(fever[1]).toBeGreaterThan(calm[1]);
    const hot = { ...base, turnSequence: TURN_OF.volcanic_fever };
    expect(getProductionYield(hot, volcano, { ownerId: 'p1', type: 'settlement' })).toBe(2);
    expect(getProductionYield(hot, volcano, citadel('p1', 'market'))).toBe(3);
    expect(getProductionYield(hot, other, citadel('p1', 'market'))).toBe(2);
  });

  it('Bloqueo de Corsarios: the bank asks for one card more, except from a Lonja', () => {
    const base = setUp({ turnSequence: TURN_OF.blockade });
    const special = base.board.ports.find((port) => port.ratio === 2)!;
    const other = special.resource === 'wood' ? 'ore' : 'wood';
    const at = (enclave: EnclaveType) => ({
      ...base,
      buildings: { [special.vertexIds[0]]: citadel('p1', enclave) },
    });
    expect(getPlayerTradeRatio(at('fortress'), 'p1', other)).toBe(5);
    expect(getPlayerTradeRatio(at('fortress'), 'p1', special.resource!)).toBe(3);
    expect(getPlayerTradeRatio(at('market'), 'p1', other)).toBe(3);
    expect(getPlayerTradeRatio(at('market'), 'p1', special.resource!)).toBe(2);
    expect(() => tradeWithBank(withHand(at('fortress'), 'p1', { [other]: 4 }), other, 'sheep')).toThrow(
      'Necesitas 5',
    );
    const paid = tradeWithBank(withHand(at('fortress'), 'p1', { [other]: 5 }), other, 'sheep');
    expect(paid.players[0].resources).toEqual(hand({ sheep: 1 }));
  });
});

describe('bots', () => {
  it('choose the enclave that suits the spot', () => {
    const base = setUp();
    const { board } = base;
    const pick = (vertexId: string, patch: Partial<GameState> = {}) =>
      chooseBotEnclave(
        { ...base, buildings: { [vertexId]: { ownerId: 'p1', type: 'settlement' } }, ...patch },
        vertexId,
        'p1',
      );
    const pips = (hexId: string) => {
      const token = board.hexesById[hexId].numberToken;
      return token === null ? 0 : 6 - Math.abs(7 - token);
    };
    const byCoast = [...board.vertices].sort((a, b) => {
      const worth = (ids: readonly string[]) =>
        ids.filter((id) => isCoastalHex(board, id)).reduce((sum, id) => sum + pips(id), 0);
      return worth(b.adjacentHexIds) - worth(a.adjacentHexIds);
    });
    // On an empty board every site is out of reach of its routes: the Guarida tempts it first
    expect(pick(byCoast[0].id)).toBe('smugglers');
    // Once its contraband is spent, the best coast calls for an Astillero
    const smuggled = { players: base.players.map((p) => (p.id === 'p1' ? { ...p, villagesSmuggled: 1 } : p)) };
    expect(pick(byCoast[0].id, smuggled)).toBe('shipyard');

    // Inland, an Astillero has nothing to collect
    const inland = board.vertices.find((v) => v.adjacentHexIds.every((id) => !isCoastalHex(board, id)))!;
    const buildings = {
      [byCoast[0].id]: citadel('p1', 'shipyard'),
      [inland.id]: { ownerId: 'p1', type: 'settlement' } as const,
    };
    expect(pick(inland.id, { buildings, ...smuggled })).not.toBe('shipyard');
    // And a second Lonja or a second Guarida would be useless
    const both = {
      ...buildings,
      [byCoast.at(-1)!.id]: citadel('p1', 'market'),
      [byCoast.at(-3)!.id]: citadel('p1', 'smugglers'),
    };
    expect(pick(inland.id, { buildings: both })).toBe('fortress');
  });

  it('say which enclave they build, and only where there are enclaves', () => {
    for (const ruleset of ['obsidian', 'classic'] as const) {
      const base = setUp({ ruleset });
      const vertexId = findCoast(base).vertexIds[0];
      const action = decideBotAction(
        withHand(
          { ...base, buildings: { [vertexId]: { ownerId: 'p1', type: 'settlement' } } },
          'p1',
          { wheat: 2, ore: 3 },
        ),
      );
      expect(action).toMatchObject({ type: 'build_city', vertexId });
      expect('enclave' in action!).toBe(ruleset === 'obsidian');
    }
  });

  it('finish whole matches on every map, with the three enclaves in play', { timeout: 60_000 }, () => {
    const built = new Set<EnclaveType>();
    const tides = new Set<TideId>();
    const maps: readonly (readonly [MapMode, boolean])[] = [
      ['balanced', false],
      ['fog', false],
      ['obsidian_isle', false],
      ['random', true],
    ];
    for (let match = 0; match < 16; match++) {
      const [map, routes] = maps[match % maps.length];
      const seats = match % 2 === 0 ? 4 : 6;
      const rng = createRng(900 + match);
      let state = createGameState(
        generateBoard(rng, map, getBoardSize(seats), routes),
        SEAT_PRESETS.slice(0, seats).map((p, i) => ({
          ...p,
          isBot: true,
          ...(match >= 12 ? { teamId: i % 2 === 0 ? ('amber' as const) : ('obsidian' as const) } : {}),
        })),
        10,
        rng,
        'obsidian',
      );
      for (let i = 0; i < 6000 && state.phase !== 'GAME_OVER'; i++) {
        const discarder = getNextPendingBotDiscarder(state);
        const chooser = getNextPendingBotIsletChooser(state);
        state = discarder
          ? respondBotDiscard(state, discarder.id)
          : chooser
            ? respondBotIsletChoice(state, chooser.id)
            : stepBot(state, rng);
        tides.add(getTideStatus(state)!.current);
        for (const p of state.players) {
          expect(Object.values(p.resources).every((count) => count >= 0)).toBe(true);
        }
      }
      expect(state.phase).toBe('GAME_OVER');
      for (const b of Object.values(state.buildings)) {
        if (b.type === 'city') built.add(b.enclave!);
      }
    }
    expect([...built].sort()).toEqual([...ENCLAVE_TYPES].sort());
    expect(tides.size).toBe(4);
  });
});

describe('El Mercader', () => {
  it('trades once a turn at 3:1 with the bank, the rest at 4:1, and again next turn', () => {
    let state = withHand(setUp({ captainId: 'merchant' }), 'p1', { wood: 20 });
    expect(MERCHANT_BANK_RATIO).toBe(3);
    expect(getPlayerTradeRatio(state, 'p1', 'wood')).toBe(3);
    state = tradeWithBank(state, 'wood', 'ore');
    expect(state.players[0].resources.wood).toBe(17);
    expect(state.lastCaptainAbility?.captainId).toBe('merchant');
    expect(getCaptainAbilityStatus(state, state.players[0])).toBe('used_turn');
    expect(getPlayerTradeRatio(state, 'p1', 'wood')).toBe(4);
    state = tradeWithBank(state, 'wood', 'ore');
    expect(state.players[0].resources.wood).toBe(13);

    // Next turn of his: 3:1 again
    for (let i = 0; i < 3; i++) state = { ...endTurn(state), phase: 'MAIN_ACTION' };
    expect(state.activePlayerIndex).toBe(0);
    expect(getPlayerTradeRatio(state, 'p1', 'wood')).toBe(3);
    expect(getCaptainAbilityStatus(state, state.players[0])).toBe('available');
  });

  it('keeps his deal when a dock already gives him as much', () => {
    const base = setUp({ captainId: 'merchant' });
    const generic = base.board.ports.find((p) => p.ratio === 3)!;
    const docked = withHand(
      { ...base, buildings: { [generic.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' } } },
      'p1',
      { wood: 6 },
    );
    const after = tradeWithBank(docked, 'wood', 'ore');
    expect(after.players[0].captainUsedOnTurn).toBeUndefined();
    expect(getPlayerTradeRatio(after, 'p1', 'wood')).toBe(3);
  });
});

describe('Guarida de Contrabandistas', () => {
  /** p1 with a route on the board, a Guarida far from it and enough for an Aldea. */
  function smuggler(withDen = true) {
    const base = setUp();
    const [route] = base.board.edges;
    const home = route.vertexIds[0];
    const far = base.board.vertices.find(
      (v) =>
        !v.adjacentVertexIds.includes(home) &&
        v.id !== home &&
        v.adjacentEdgeIds.every((id) => id !== route.id) &&
        !route.vertexIds.includes(v.id),
    )!;
    const denAt = base.board.vertices.find(
      (v) =>
        v.id !== far.id &&
        v.id !== home &&
        !v.adjacentVertexIds.includes(far.id) &&
        !v.adjacentVertexIds.includes(home) &&
        !route.vertexIds.includes(v.id) &&
        v.adjacentVertexIds.every((id) => !route.vertexIds.includes(id)),
    )!;
    const state: GameState = withHand(
      {
        ...base,
        roads: { [route.id]: 'p1' },
        buildings: { [denAt.id]: citadel('p1', withDen ? 'smugglers' : 'market') },
      },
      'p1',
      { wood: 2, brick: 2, sheep: 2, wheat: 2 },
    );
    return { state, home, far: far.id, route };
  }

  it('lets its owner found one Aldea that no route reaches, keeping the distance', () => {
    const { state, far, home } = smuggler();
    expect(canSmuggle(state, 'p1')).toBe(true);
    const legal = getLegalSettlementVertices(state);
    expect(legal).toContain(far);
    expect(legal).toContain(home);
    // The distance rule still holds
    const crowded = { ...state, buildings: { ...state.buildings, [state.board.verticesById[far].adjacentVertexIds[0]]: { ownerId: 'p2', type: 'settlement' as const } } };
    expect(getLegalSettlementVertices(crowded)).not.toContain(far);

    const after = buildSettlement(state, far);
    expect(after.buildings[far]).toEqual({ ownerId: 'p1', type: 'settlement' });
    expect(after.players[0].villagesSmuggled).toBe(1);
    expect(after.logs.some((log) => /Aldea de contrabando/.test(log.message))).toBe(true);
    // Once per match: the next ones need a route again
    expect(canSmuggle(after, 'p1')).toBe(false);
    const legalAfter = getLegalSettlementVertices(after);
    expect(legalAfter).toContain(home);
    expect(legalAfter.every((id) => id === home || state.board.verticesById[id].adjacentEdgeIds.some((e) => after.roads[e] === 'p1'))).toBe(true);
  });

  it('does not spend the contraband on an Aldea that a route reaches', () => {
    const { state, home } = smuggler();
    const after = buildSettlement(state, home);
    expect(after.players[0].villagesSmuggled).toBeUndefined();
    expect(canSmuggle(after, 'p1')).toBe(true);
  });

  it('needs the Guarida: without it the Aldea must be on a route', () => {
    const { state, far } = smuggler(false);
    expect(canSmuggle(state, 'p1')).toBe(false);
    expect(getLegalSettlementVertices(state)).not.toContain(far);
    expect(() => buildSettlement(state, far)).toThrow(/conectarse a una de tus rutas/);
  });

  it('can be chosen when a village becomes a citadel', () => {
    const base = setUp();
    const vertexId = base.board.vertices[10].id;
    const state = withHand(
      { ...base, buildings: { [vertexId]: { ownerId: 'p1', type: 'settlement' } } },
      'p1',
      { wheat: 2, ore: 3 },
    );
    expect(buildCity(state, vertexId, 'smugglers').buildings[vertexId]).toEqual(citadel('p1', 'smugglers'));
  });
});
