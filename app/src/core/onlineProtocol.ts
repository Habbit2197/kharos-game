import type { EnclaveType, GameState } from './types.ts';

/**
 * Version of what an online client understands, sent in the socket handshake as
 * `auth.protocol`. Clients from before the Guarida de Contrabandistas send nothing.
 *
 * - 1: three citadels (Lonja, Fortaleza, Astillero).
 * - 2: four citadels, with the Guarida.
 */
export const ONLINE_PROTOCOL = 2;

/** Citadels that each protocol can draw. A client that meets an unknown one cannot render the board. */
const ENCLAVES_BY_PROTOCOL: Readonly<Record<number, ReadonlySet<EnclaveType>>> = {
  1: new Set(['market', 'fortress', 'shipyard']),
};

/** The protocol a socket declared in its handshake; 1 when it declared none. */
export function readClientProtocol(auth: unknown): number {
  const value = (auth as { readonly protocol?: unknown } | null | undefined)?.protocol;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : 1;
}

/**
 * The state as an older client can show it: a citadel it does not know becomes a plain
 * citadel (same points, no trade), instead of a board that cannot be drawn. The rules
 * stay on the server, so nothing changes in the match.
 */
export function adaptStateForProtocol(state: GameState, protocol: number): GameState {
  const known = ENCLAVES_BY_PROTOCOL[protocol];
  if (!known) return state;
  let buildings: Record<string, GameState['buildings'][string]> | null = null;
  for (const [vertexId, building] of Object.entries(state.buildings)) {
    if (building.enclave === undefined || known.has(building.enclave)) continue;
    buildings ??= { ...state.buildings };
    const { enclave: _unknown, ...plain } = building;
    buildings[vertexId] = plain;
  }
  return buildings ? { ...state, buildings } : state;
}
