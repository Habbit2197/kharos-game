import { describe, expect, it } from 'vitest';
import { adaptStateForProtocol, ONLINE_PROTOCOL, readClientProtocol } from './onlineProtocol.ts';
import { ENCLAVE_TYPES } from './obsidianRules.ts';
import type { GameState, ManeuverCardType } from './types.ts';

/** Only the buildings and the cards matter here. */
const withBuildings = (buildings: GameState['buildings']) =>
  ({ buildings, turnSequence: 9, maneuverDeck: [], players: [] }) as unknown as GameState;

describe('online protocol', () => {
  it('reads what the handshake declares, and 1 from clients that declare nothing', () => {
    expect(readClientProtocol({ protocol: ONLINE_PROTOCOL })).toBe(ONLINE_PROTOCOL);
    expect(readClientProtocol({})).toBe(1);
    expect(readClientProtocol(undefined)).toBe(1);
    expect(readClientProtocol({ protocol: '2' })).toBe(1);
    expect(readClientProtocol({ protocol: 0 })).toBe(1);
  });

  it('draws a Guarida as a plain citadel for clients from before it', () => {
    const state = withBuildings({
      a: { ownerId: 'p1', type: 'city', enclave: 'smugglers' },
      b: { ownerId: 'p2', type: 'city', enclave: 'shipyard' },
      c: { ownerId: 'p2', type: 'settlement' },
    });
    const old = adaptStateForProtocol(state, 1);
    expect(old.buildings.a).toEqual({ ownerId: 'p1', type: 'city' });
    expect(old.buildings.b).toBe(state.buildings.b);
    expect(old.buildings.c).toBe(state.buildings.c);
    expect(old.turnSequence).toBe(9);
    // The server's own state is left alone
    expect(state.buildings.a.enclave).toBe('smugglers');
  });

  it('sends the state untouched when the client knows every citadel', () => {
    const state = withBuildings(
      Object.fromEntries(ENCLAVE_TYPES.map((enclave, i) => [`v${i}`, { ownerId: 'p1', type: 'city', enclave }])),
    );
    expect(adaptStateForProtocol(state, ONLINE_PROTOCOL)).toBe(state);
    // Nothing to change: the same object, so no extra work per broadcast
    expect(adaptStateForProtocol(withBuildings({}), 1).buildings).toEqual({});
  });

  it('shows the new maneuvers as a Vigía to clients from before them, in every hand and in the deck', () => {
    const cards = (types: readonly ManeuverCardType[]) =>
      types.map((type, i) => ({ id: `c${i}`, type, boughtOnTurn: 1, played: i > 0 }));
    const state = {
      ...withBuildings({ a: { ownerId: 'p1', type: 'city', enclave: 'smugglers' } }),
      maneuverDeck: ['obsidian_vein', 'monopoly'],
      players: [
        { id: 'p1', maneuverCards: cards(['living_tide', 'obsidian_vein', 'monopoly']) },
        { id: 'p2', maneuverCards: cards(['knight']) },
      ],
    } as unknown as GameState;

    const v2 = adaptStateForProtocol(state, 2);
    expect(v2.players[0].maneuverCards.map((c) => c.type)).toEqual(['knight', 'knight', 'monopoly']);
    // Only the face changes: the id (what the client sends back) and the rest stay
    expect(v2.players[0].maneuverCards[1]).toEqual({ id: 'c1', type: 'knight', boughtOnTurn: 1, played: true });
    expect(v2.players[1]).toBe(state.players[1]);
    expect(v2.maneuverDeck).toEqual(['knight', 'monopoly']);
    // Protocol 2 knows the Guarida
    expect(v2.buildings.a.enclave).toBe('smugglers');

    const v1 = adaptStateForProtocol(state, 1);
    expect(v1.players[0].maneuverCards[0].type).toBe('knight');
    expect(v1.buildings.a.enclave).toBeUndefined();

    expect(adaptStateForProtocol(state, ONLINE_PROTOCOL)).toBe(state);
    expect(state.players[0].maneuverCards[0].type).toBe('living_tide');
  });
});

