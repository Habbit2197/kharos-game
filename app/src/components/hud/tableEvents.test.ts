import { describe, expect, it } from 'vitest';
import {
  buyManeuverCard,
  createGameState,
  DEFAULT_PLAYER_PRESETS,
  filterStateForPlayer,
  getLegalSetupRoadEdges,
  getLegalSetupSettlementVertices,
  placeSetupRoad,
  placeSetupSettlement,
} from '../../core/gameEngine.ts';
import { generateBoard } from '../../core/hexMath.ts';
import type { GameState } from '../../core/types.ts';
import { findBoughtManeuver, findStealReveal } from './tableEvents.ts';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (1664525 * s + 1013904223) >>> 0) / 0x100000000);
}

function inMainAction(): GameState {
  let s = createGameState(generateBoard(rng(7)), DEFAULT_PLAYER_PRESETS.slice(0, 3), 10, rng(7));
  while (s.phase === 'SETUP_ROUND_1' || s.phase === 'SETUP_ROUND_2') {
    s = placeSetupSettlement(s, getLegalSetupSettlementVertices(s)[0]);
    s = placeSetupRoad(s, getLegalSetupRoadEdges(s)[0]);
  }
  return {
    ...s,
    phase: 'MAIN_ACTION',
    activePlayerIndex: 0,
    maneuverDeck: ['monopoly', 'knight'],
    players: s.players.map((p, i) =>
      i === 0 ? { ...p, resources: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 } } : p,
    ),
  };
}

describe('table events', () => {
  it('shows the bought card to its buyer only, and its back to everyone else', () => {
    const before = inMainAction();
    const after = buyManeuverCard(before);
    const mine = findBoughtManeuver(before, after, 'p1');
    expect(mine).toMatchObject({ playerId: 'p1', cardType: 'monopoly' });
    expect(findBoughtManeuver(before, after, 'p2')).toMatchObject({ playerId: 'p1', cardType: null });
    // Online, a rival's filtered state has no card to show either
    const seen = findBoughtManeuver(filterStateForPlayer(before, 'p2'), filterStateForPlayer(after, 'p2'), 'p2');
    expect(seen?.cardType).toBeNull();
    expect(findBoughtManeuver(after, after, 'p1')).toBeNull();
  });

  it('reveals a robbery to the thief and the victim, not to the others', () => {
    const before = inMainAction();
    const after: GameState = { ...before, lastSteal: { id: 99, thiefId: 'p1', victimId: 'p2', resource: 'ore' } };
    expect(findStealReveal(before, after, 'p1')).toMatchObject({ role: 'thief', resource: 'ore' });
    expect(findStealReveal(before, after, 'p2')).toMatchObject({ role: 'victim', resource: 'ore' });
    expect(findStealReveal(before, after, 'p3')).toBeNull();
    expect(findStealReveal(after, after, 'p1')).toBeNull();
    const masked = filterStateForPlayer(after, 'p3');
    expect(findStealReveal(before, masked, 'p3')).toBeNull();
  });
});
