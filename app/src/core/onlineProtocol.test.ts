import { describe, expect, it } from 'vitest';
import { adaptStateForProtocol, ONLINE_PROTOCOL, readClientProtocol } from './onlineProtocol.ts';
import { ENCLAVE_TYPES } from './obsidianRules.ts';
import type { GameState } from './types.ts';

/** Only the buildings matter here. */
const withBuildings = (buildings: GameState['buildings']) => ({ buildings, turnSequence: 9 }) as unknown as GameState;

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
});
