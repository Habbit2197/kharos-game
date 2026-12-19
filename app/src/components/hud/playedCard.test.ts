import { describe, expect, it } from 'vitest';
import { createGameState, DEFAULT_PLAYER_PRESETS, filterStateForPlayer, playManeuverCard, rollDice } from '../../core/gameEngine.ts';
import { generateBoard } from '../../core/hexMath.ts';
import type { GameState, ManeuverCardType } from '../../core/types.ts';
import { getDocks } from './tradeSuggestions.ts';
import { findPlayedCard } from './playedCard.ts';

const base = createGameState(generateBoard(() => 0.4), DEFAULT_PLAYER_PRESETS.slice(0, 3));
const holding = (type: ManeuverCardType): GameState => ({
  ...base,
  phase: 'MAIN_ACTION',
  turnSequence: 5,
  players: base.players.map((p, i) =>
    i === 0 ? { ...p, maneuverCards: [{ id: 'c1', type, boughtOnTurn: 1, played: false }] } : p,
  ),
});

describe('played card reveal', () => {
  it('shows knights, monopolies and abundance to rivals too, with what they did', () => {
    const options = { resource: 'wood', resources: ['ore', 'wheat'] } as const;
    for (const type of ['knight', 'monopoly', 'year_of_plenty'] as const) {
      const before = holding(type);
      const after = playManeuverCard(before, 'c1', options);
      for (const viewer of ['p1', 'p2']) {
        const card = findPlayedCard(filterStateForPlayer(before, viewer), filterStateForPlayer(after, viewer));
        expect(card).toMatchObject({ type, playerName: 'Elena' });
        expect(card?.detail).toMatch(/^Jugó/);
      }
      expect(findPlayedCard(after, after)).toBeNull();
    }
  });

  it('stays quiet about other cards and moves', () => {
    // With a route of hers on the board, so that the card has somewhere to lay the free ones
    const before = { ...holding('road_building'), roads: { [base.board.edges[0].id]: 'p1' } };
    expect(findPlayedCard(before, playManeuverCard(before, 'c1'))).toBeNull();
    const rolling: GameState = { ...base, phase: 'ROLL_DICE' };
    expect(findPlayedCard(rolling, rollDice(rolling))).toBeNull();
  });
});

describe('docks in the trade panel', () => {
  const withDock = (ratio: 2 | 3, hand: Partial<Record<'wood' | 'brick' | 'sheep' | 'wheat' | 'ore', number>>) => {
    const port = base.board.ports.find((p) => p.ratio === ratio)!;
    const state: GameState = {
      ...base,
      phase: 'MAIN_ACTION',
      buildings: { [port.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' } },
      players: base.players.map((p, i) => (i === 0 ? { ...p, resources: { ...p.resources, ...hand } } : p)),
    };
    return { port, docks: getDocks(state, state.players[0]) };
  };

  it('marks a dock as usable only with enough cards', () => {
    expect(getDocks(base, base.players[0])).toEqual([]);
    expect(withDock(3, { wood: 2 }).docks).toMatchObject([{ ratio: 3, resource: null, gives: [] }]);
    expect(withDock(3, { wood: 3, ore: 2 }).docks[0].gives).toEqual(['wood']);

    const { port } = withDock(2, {});
    expect(withDock(2, { [port.resource!]: 1 }).docks[0].gives).toEqual([]);
    expect(withDock(2, { [port.resource!]: 2 }).docks).toMatchObject([
      { ratio: 2, resource: port.resource, gives: [port.resource] },
    ]);
  });
});
