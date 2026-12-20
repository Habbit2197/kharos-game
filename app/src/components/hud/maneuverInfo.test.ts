import { describe, expect, it } from 'vitest';
import {
  buyManeuverCard,
  createGameState,
  DEFAULT_PLAYER_PRESETS,
  endTurn,
  getLegalSetupRoadEdges,
  getLegalSetupSettlementVertices,
  getPlayableManeuverCards,
  placeSetupRoad,
  placeSetupSettlement,
  playManeuverCard,
} from '../../core/gameEngine.ts';
import { generateBoard } from '../../core/hexMath.ts';
import type { GameState, ManeuverCard, ManeuverCardType } from '../../core/types.ts';
import {
  getManeuverBuyBlocker,
  getManeuverPlayBlocker,
  getMissingForManeuver,
  groupUnplayedManeuvers,
} from './maneuverInfo.ts';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (1664525 * s + 1013904223) >>> 0) / 0x100000000);
}

const card = (type: ManeuverCardType, boughtOnTurn: number, id = `c-${type}-${boughtOnTurn}`): ManeuverCard => ({
  id,
  type,
  boughtOnTurn,
  played: false,
});

function mainAction(cards: readonly ManeuverCard[] = []): GameState {
  let s = createGameState(generateBoard(rng(3)), DEFAULT_PLAYER_PRESETS.slice(0, 3), 10, rng(3));
  while (s.phase === 'SETUP_ROUND_1' || s.phase === 'SETUP_ROUND_2') {
    s = placeSetupSettlement(s, getLegalSetupSettlementVertices(s)[0]);
    s = placeSetupRoad(s, getLegalSetupRoadEdges(s)[0]);
  }
  return {
    ...s,
    phase: 'MAIN_ACTION',
    activePlayerIndex: 0,
    turnSequence: 5,
    players: s.players.map((p, i) =>
      i === 0 ? { ...p, resources: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 }, maneuverCards: [...cards] } : p,
    ),
  };
}

describe('maneuver cards: buying', () => {
  it('needs the turn, the dice rolled, cards in the deck and 1 sheep, 1 wheat and 1 ore', () => {
    const s = mainAction();
    const me = s.players[0];
    expect(getManeuverBuyBlocker(s, me)).toBeNull();
    expect(getManeuverBuyBlocker(s, s.players[1])).toBe('not_your_turn');
    expect(getManeuverBuyBlocker({ ...s, phase: 'ROLL_DICE' }, me)).toBe('roll_first');
    expect(getManeuverBuyBlocker({ ...s, phase: 'MOVE_ROBBER' }, me)).toBe('wrong_phase');
    expect(getManeuverBuyBlocker({ ...s, maneuverDeck: [] }, me)).toBe('deck_empty');
    expect(() => buyManeuverCard({ ...s, maneuverDeck: [] })).toThrow(/No quedan/);

    const poor = { ...me, resources: { ...me.resources, ore: 0, wheat: 0 } };
    expect(getManeuverBuyBlocker(s, poor)).toBe('cannot_afford');
    expect(getMissingForManeuver(poor)).toEqual(['wheat', 'ore']);
    const bought = buyManeuverCard(s);
    expect(bought.players[0].resources).toMatchObject({ sheep: 0, wheat: 0, ore: 0 });
    expect(bought.maneuverDeck).toHaveLength(s.maneuverDeck.length - 1);
  });
});

describe('maneuver cards: playing', () => {
  it('waits for the next turn, allows one per turn and resets on the next turn', () => {
    let s = mainAction([card('year_of_plenty', 5, 'fresh'), card('monopoly', 2, 'old')]);
    const me = () => s.players[0];
    expect(getManeuverPlayBlocker(s, me(), me().maneuverCards[0])).toBe('bought_this_turn');
    expect(getManeuverPlayBlocker(s, me(), me().maneuverCards[1])).toBeNull();
    // El Astrónomo plays it at once
    const astronomer = { ...me(), captainId: 'astronomer' as const };
    expect(getManeuverPlayBlocker(s, astronomer, me().maneuverCards[0])).toBeNull();

    s = playManeuverCard(s, 'old', { resource: 'wood' });
    expect(s.maneuverPlayedThisTurn).toBe(true);
    expect(getManeuverPlayBlocker(s, me(), me().maneuverCards[0])).toBe('already_played');
    expect(getPlayableManeuverCards(s)).toHaveLength(0);

    // Round the table: the flag is reset and the fresh card can be played
    for (let i = 0; i < 3; i++) s = { ...endTurn(s), phase: 'MAIN_ACTION' };
    expect(s.activePlayerIndex).toBe(0);
    expect(s.maneuverPlayedThisTurn).toBe(false);
    expect(getManeuverPlayBlocker(s, me(), me().maneuverCards[0])).toBeNull();
  });

  it('only lets the Vigía be played before the dice, and never the hidden points', () => {
    const s = { ...mainAction([card('knight', 1), card('monopoly', 1), card('victory_point', 1)]), phase: 'ROLL_DICE' as const };
    const [knight, monopoly, vp] = s.players[0].maneuverCards;
    expect(getManeuverPlayBlocker(s, s.players[0], knight)).toBeNull();
    expect(getManeuverPlayBlocker(s, s.players[0], monopoly)).toBe('roll_first');
    expect(getManeuverPlayBlocker(s, s.players[0], vp)).toBe('victory_point');
    expect(getManeuverPlayBlocker(s, s.players[1], knight)).toBe('not_your_turn');
    expect(playManeuverCard(s, knight.id).phase).toBe('MOVE_ROBBER');
  });

  it('keeps Construcción de Rutas in the hand when there is nowhere to lay a route', () => {
    const s = mainAction([card('road_building', 1, 'rb')]);
    expect(getManeuverPlayBlocker(s, s.players[0], s.players[0].maneuverCards[0])).toBeNull();
    // No pieces left: every road edge is taken by this player
    const allRoads = Object.fromEntries(s.board.edges.map((e) => [e.id, 'p1']));
    const full: GameState = { ...s, roads: allRoads };
    expect(getManeuverPlayBlocker(full, full.players[0], full.players[0].maneuverCards[0])).toBe('no_route_space');
    expect(getPlayableManeuverCards(full)).toHaveLength(0);
    expect(() => playManeuverCard(full, 'rb')).toThrow(/dónde trazar/);
    expect(playManeuverCard(s, 'rb').freeRoadsRemaining).toBe(2);
  });

  it('groups copies by kind, the Vigía first', () => {
    const groups = groupUnplayedManeuvers([
      card('victory_point', 1, 'a'),
      card('knight', 1, 'b'),
      card('knight', 2, 'c'),
      { ...card('monopoly', 1, 'd'), played: true },
    ]);
    expect(groups.map((g) => [g.type, g.cards.length])).toEqual([
      ['knight', 2],
      ['victory_point', 1],
    ]);
  });
});

describe('maneuver cards: the new ones say why they wait', () => {
  it('Marea Viva waits for something on the coast, Filón de Obsidiana for a volcano that can produce', () => {
    const s = { ...mainAction([card('living_tide', 1), card('obsidian_vein', 1, 'vein')]), buildings: {} };
    const me = s.players[0];
    expect(getManeuverPlayBlocker(s, me, me.maneuverCards[0])).toBe('no_coast');
    expect(getManeuverPlayBlocker(s, me, me.maneuverCards[1])).toBe('no_volcano');
    expect(groupUnplayedManeuvers(me.maneuverCards).map((g) => g.type)).toEqual(['living_tide', 'obsidian_vein']);
  });
});

