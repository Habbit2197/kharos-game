import { describe, expect, it } from 'vitest';
import { decideBotAction } from './botPlayer.ts';
import {
  createEmptyHand,
  createGameState,
  DEFAULT_PLAYER_PRESETS,
  getLivingTideTokens,
  getObsidianVeinHexIds,
  getObsidianVeinYield,
  getPlayableManeuverCards,
  LIVING_TIDE_MAX_TOKENS,
  playManeuverCard,
} from './gameEngine.ts';
import { generateBoard, isLandVertex, isSeaEdge } from './hexMath.ts';
import { TIDE_TURNS } from './obsidianRules.ts';
import type { Building, GameState, HexTile, ManeuverCard, ManeuverCardType } from './types.ts';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (1664525 * s + 1013904223) >>> 0) / 0x100000000);
}

const card = (type: ManeuverCardType, boughtOnTurn = 1): ManeuverCard => ({
  id: `c-${type}-${boughtOnTurn}`,
  type,
  boughtOnTurn,
  played: false,
});

const BASE = createGameState(generateBoard(rng(7)), DEFAULT_PLAYER_PRESETS.slice(0, 3), 10, rng(7), 'obsidian');
const board = BASE.board;
/** Turn 5 is still Aguas Calmas; the Fiebre Volcánica blows from turn 1 + 2 × TIDE_TURNS. */
const CALM_TURN = 5;
const FEVER_TURN = 1 + 2 * TIDE_TURNS;

const isCoastal = (vertexId: string) => {
  const vertex = board.verticesById[vertexId];
  return isLandVertex(board, vertex) && vertex.adjacentEdgeIds.some((id) => isSeaEdge(board, board.edgesById[id]));
};
const coastalVertices = board.vertices.map((v) => v.id).filter(isCoastal);
const inlandVertices = board.vertices.map((v) => v.id).filter((id) => !isCoastal(id));
const volcanoes = board.hexes.filter((hex) => hex.terrain === 'ore');
const someLand = board.hexes.find((hex) => hex.terrain !== 'ore' && hex.terrain !== 'desert')!;

/** p1 (Elena) on the turn, in MAIN_ACTION, with these buildings and cards. */
function table(
  buildings: Record<string, Building>,
  cards: readonly ManeuverCard[],
  patch: Partial<GameState> = {},
): GameState {
  return {
    ...BASE,
    phase: 'MAIN_ACTION',
    activePlayerIndex: 0,
    turnSequence: CALM_TURN,
    buildings,
    board: { ...board, robberHexId: someLand.id },
    players: BASE.players.map((p, i) =>
      i === 0 ? { ...p, resources: createEmptyHand(), tideTokens: 0, maneuverCards: [...cards] } : p,
    ),
    ...patch,
  };
}

const mine = (type: Building['type'] = 'settlement', enclave?: Building['enclave']): Building => ({
  ownerId: 'p1',
  type,
  ...(enclave ? { enclave } : {}),
});
const theirs: Building = { ownerId: 'p2', type: 'settlement' };

describe('Marea Viva', () => {
  it('gives 1 Tide Token for each coastal Aldea or Ciudadela of the player', () => {
    const [a, b] = coastalVertices;
    const s = table({ [a]: mine(), [b]: mine('city'), [inlandVertices[0]]: mine(), [coastalVertices[2]]: theirs }, [card('living_tide')]);
    expect(getLivingTideTokens(s, 'p1')).toBe(2);
    const next = playManeuverCard(s, 'c-living_tide-1');
    expect(next.players[0].tideTokens).toBe(2);
    expect(next.players[1].tideTokens).toBe(s.players[1].tideTokens);
    expect(next.maneuverPlayedThisTurn).toBe(true);
    expect(next.players[0].maneuverCards[0].played).toBe(true);
    expect(next.logs[0].message).toBe('Jugó Marea Viva: 2 Ficha(s) de Marea por sus aldeas y ciudadelas en la costa.');
  });

  it(`never gives more than ${LIVING_TIDE_MAX_TOKENS}`, () => {
    // Far apart enough to be real buildings does not matter for the count
    const five = Object.fromEntries(coastalVertices.slice(0, 5).map((id) => [id, mine()]));
    const s = table(five, [card('living_tide')]);
    expect(getLivingTideTokens(s, 'p1')).toBe(LIVING_TIDE_MAX_TOKENS);
    expect(playManeuverCard(s, 'c-living_tide-1').players[0].tideTokens).toBe(LIVING_TIDE_MAX_TOKENS);
  });

  it('cannot be played without anything on the coast, and the card stays in the hand', () => {
    const s = table({ [inlandVertices[0]]: mine('city') }, [card('living_tide')]);
    expect(getLivingTideTokens(s, 'p1')).toBe(0);
    expect(getPlayableManeuverCards(s)).toEqual([]);
    expect(() => playManeuverCard(s, 'c-living_tide-1')).toThrow('No tienes aldeas ni ciudadelas en la costa');
  });

  it('follows the rules of every maneuver: not on the turn it was bought, one per turn, not before the dice', () => {
    const coast = { [coastalVertices[0]]: mine() };
    const bought = table(coast, [card('living_tide', CALM_TURN)]);
    expect(getPlayableManeuverCards(bought)).toEqual([]);
    expect(() => playManeuverCard(bought, `c-living_tide-${CALM_TURN}`)).toThrow('mismo turno');
    const played = table(coast, [card('living_tide')], { maneuverPlayedThisTurn: true });
    expect(() => playManeuverCard(played, 'c-living_tide-1')).toThrow('una Carta de Maniobra por turno');
    const early = table(coast, [card('living_tide')], { phase: 'ROLL_DICE' });
    expect(() => playManeuverCard(early, 'c-living_tide-1')).toThrow('Vigía');
  });
});

describe('Filón de Obsidiana', () => {
  /** A volcano with two vertices for the player (an Aldea and a Ciudadela) and one for a rival. */
  const volcano: HexTile = volcanoes[0];
  // Vertices of this volcano that no other volcano touches
  const [v1, v2, v3] = exclusiveVertices(volcano);
  const onVolcano = (city: Building = mine('city')) => ({ [v1]: mine(), [v2]: city, [v3]: theirs });

  it('makes one volcano of the player produce for them alone, as on a roll', () => {
    const s = table(onVolcano(), [card('obsidian_vein')]);
    expect(getObsidianVeinHexIds(s, 'p1')).toEqual([volcano.id]);
    expect(getObsidianVeinYield(s, 'p1', volcano.id)).toBe(3);
    const next = playManeuverCard(s, 'c-obsidian_vein-1', { hexId: volcano.id });
    expect(next.players[0].resources).toEqual({ ...createEmptyHand(), ore: 3 });
    // The rival on the same volcano gets nothing
    expect(next.players[1].resources).toEqual(s.players[1].resources);
    expect(next.maneuverPlayedThisTurn).toBe(true);
    expect(next.logs[0].message).toBe(`Jugó Filón de Obsidiana en el volcán del ${volcano.numberToken}: obtuvo 3 Obsidiana.`);
  });

  it('adds the Fiebre Volcánica, one more card per building', () => {
    const s = table(onVolcano(), [card('obsidian_vein')], { turnSequence: FEVER_TURN });
    expect(getObsidianVeinYield(s, 'p1', volcano.id)).toBe(5);
    expect(playManeuverCard(s, 'c-obsidian_vein-1', { hexId: volcano.id }).players[0].resources.ore).toBe(5);
  });

  it('is blocked by the corsair on the volcano, unless a Fortaleza Costera shelters it', () => {
    const blocked = table(onVolcano(), [card('obsidian_vein')], { board: { ...board, robberHexId: volcano.id } });
    expect(getObsidianVeinHexIds(blocked, 'p1')).toEqual([]);
    expect(getPlayableManeuverCards(blocked)).toEqual([]);
    expect(() => playManeuverCard(blocked, 'c-obsidian_vein-1', { hexId: volcano.id })).toThrow(
      'No tienes ningún volcán que pueda producir',
    );

    const sheltered = table(onVolcano(mine('city', 'fortress')), [card('obsidian_vein')], {
      board: { ...board, robberHexId: volcano.id },
    });
    expect(getObsidianVeinHexIds(sheltered, 'p1')).toEqual([volcano.id]);
    expect(playManeuverCard(sheltered, 'c-obsidian_vein-1', { hexId: volcano.id }).players[0].resources.ore).toBe(3);
  });

  it('cannot be played without a volcano of the player, and refuses any other tile', () => {
    const landVertex = someLand.vertexIds.find((id) => !volcanoes.some((v) => v.vertexIds.includes(id)))!;
    const noVolcano = table({ [landVertex]: mine('city'), [v3]: theirs }, [card('obsidian_vein')]);
    expect(getObsidianVeinHexIds(noVolcano, 'p1')).toEqual([]);
    expect(getPlayableManeuverCards(noVolcano)).toEqual([]);

    const s = table(onVolcano(), [card('obsidian_vein')]);
    for (const hexId of [undefined, someLand.id, volcanoes[1]?.id ?? 'nowhere']) {
      expect(() => playManeuverCard(s, 'c-obsidian_vein-1', { hexId })).toThrow('Elige un volcán');
    }
  });
});

describe('the bots and the new maneuvers', () => {
  const asBot = (s: GameState): GameState => ({
    ...s,
    players: s.players.map((p, i) => (i === 0 ? { ...p, isBot: true, botLevel: 'navigator' } : p)),
  });

  it('play the Marea Viva for two tokens or more, and keep it for one', () => {
    const two = asBot(table({ [coastalVertices[0]]: mine(), [coastalVertices[1]]: mine() }, [card('living_tide')]));
    expect(decideBotAction(two, rng(1))).toEqual({ type: 'play_maneuver', cardId: 'c-living_tide-1' });
    const one = asBot(table({ [coastalVertices[0]]: mine() }, [card('living_tide')]));
    expect(decideBotAction(one, rng(1))).not.toMatchObject({ type: 'play_maneuver' });
  });

  it('play the Filón on the volcano that pays most', () => {
    const second = volcanoes[1];
    const s = asBot(
      table({ [exclusiveVertices(volcanoes[0])[0]]: mine(), [exclusiveVertices(second)[0]]: mine('city') }, [card('obsidian_vein')]),
    );
    expect(decideBotAction(s, rng(1))).toEqual({ type: 'play_maneuver', cardId: 'c-obsidian_vein-1', hexId: second.id });
  });
});

/** The vertices of a volcano that no other volcano shares. */
function exclusiveVertices(volcano: HexTile): string[] {
  return volcano.vertexIds.filter((id) => !volcanoes.some((v) => v !== volcano && v.vertexIds.includes(id)));
}
