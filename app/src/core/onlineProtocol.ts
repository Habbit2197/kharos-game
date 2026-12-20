import type { EnclaveType, GameState, ManeuverCardType } from './types.ts';

/**
 * Version of what an online client understands, sent in the socket handshake as
 * `auth.protocol`. Clients from before the Guarida de Contrabandistas send nothing.
 *
 * - 1: three citadels (Lonja, Fortaleza, Astillero) and five maneuvers.
 * - 2: four citadels, with the Guarida.
 * - 3: seven maneuvers, with Marea Viva and Filón de Obsidiana.
 */
export const ONLINE_PROTOCOL = 3;

const FIRST_ENCLAVES: ReadonlySet<EnclaveType> = new Set(['market', 'fortress', 'shipyard']);
const FIRST_MANEUVERS: ReadonlySet<ManeuverCardType> = new Set([
  'knight',
  'victory_point',
  'road_building',
  'year_of_plenty',
  'monopoly',
]);

/** Citadels that each protocol can draw, when it cannot draw them all. */
const ENCLAVES_BY_PROTOCOL: Readonly<Record<number, ReadonlySet<EnclaveType>>> = {
  1: FIRST_ENCLAVES,
};

/** Maneuvers that each protocol can draw, when it cannot draw them all. */
const MANEUVERS_BY_PROTOCOL: Readonly<Record<number, ReadonlySet<ManeuverCardType>>> = {
  1: FIRST_MANEUVERS,
  2: FIRST_MANEUVERS,
};

/**
 * How an older client sees a maneuver it does not know: as a Vigía, the commonest card.
 * Playing it sends only the card id, and the server plays the real card: a Marea Viva
 * works; a Filón de Obsidiana is refused, as it needs a volcano that client cannot choose.
 */
const UNKNOWN_MANEUVER_FACE: ManeuverCardType = 'knight';

/** The protocol a socket declared in its handshake; 1 when it declared none. */
export function readClientProtocol(auth: unknown): number {
  const value = (auth as { readonly protocol?: unknown } | null | undefined)?.protocol;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : 1;
}

function adaptBuildings(state: GameState, known: ReadonlySet<EnclaveType> | undefined): GameState {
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

function adaptManeuvers(state: GameState, known: ReadonlySet<ManeuverCardType> | undefined): GameState {
  if (!known) return state;
  const isUnknown = (type: ManeuverCardType) => !known.has(type);
  const hasUnknown =
    state.maneuverDeck.some(isUnknown) || state.players.some((p) => p.maneuverCards.some((c) => isUnknown(c.type)));
  if (!hasUnknown) return state;
  const face = (type: ManeuverCardType) => (isUnknown(type) ? UNKNOWN_MANEUVER_FACE : type);
  return {
    ...state,
    maneuverDeck: state.maneuverDeck.map(face),
    players: state.players.map((player) =>
      player.maneuverCards.some((c) => isUnknown(c.type))
        ? { ...player, maneuverCards: player.maneuverCards.map((c) => ({ ...c, type: face(c.type) })) }
        : player,
    ),
  };
}

/**
 * The state as an older client can show it: a citadel it does not know becomes a plain
 * citadel (same points, no trade), and a maneuver it does not know shows as a Vigía,
 * instead of a screen that cannot be drawn. The rules stay on the server, so nothing
 * changes in the match.
 */
export function adaptStateForProtocol(state: GameState, protocol: number): GameState {
  return adaptManeuvers(adaptBuildings(state, ENCLAVES_BY_PROTOCOL[protocol]), MANEUVERS_BY_PROTOCOL[protocol]);
}
