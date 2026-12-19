import { getHexYield, isSeaEdge } from './hexMath.ts';
import type { Building, EnclaveType, GameBoard, GameState, HexTile, TideId } from './types.ts';

/**
 * The two signature mechanics of the «Islas de Obsidiana» ruleset: citadels that specialise
 * and tides that change every few turns. Both are inert in «Travesía Clásica».
 */

export interface EnclaveDef {
  readonly name: string;
  readonly shortName: string;
  /** With its article, for prose such as «Erige una Lonja Mercante». */
  readonly withArticle: string;
  readonly effect: string;
}

export const ENCLAVE_TYPES: readonly EnclaveType[] = ['market', 'fortress', 'shipyard'];

export const ENCLAVES: Readonly<Record<EnclaveType, EnclaveDef>> = {
  market: {
    name: 'Lonja Mercante',
    shortName: 'Lonja',
    withArticle: 'una Lonja Mercante',
    effect: 'Cambias con la banca y los puertos por 1 carta menos, hasta 2:1, y los bloqueos no te afectan.',
  },
  fortress: {
    name: 'Fortaleza Costera',
    shortName: 'Fortaleza',
    withArticle: 'una Fortaleza Costera',
    effect: 'Ni el corsario ni el Buque Corsario bloquean o roban en las losetas que toca.',
  },
  shipyard: {
    name: 'Astillero',
    shortName: 'Astillero',
    withArticle: 'un Astillero',
    effect: 'Cobra 1 recurso más de cada loseta de costa que toca. Tus rutas y navíos cuestan 1 Teca menos.',
  },
};

/** They follow one another in this order, over and over. */
export const TIDE_CYCLE: readonly TideId[] = ['calm', 'trade_winds', 'volcanic_fever', 'blockade'];

/** Turns that each tide lasts, counting those of every player, unless the match sets its own. */
export const TIDE_TURNS = 6;

export const TIDES: Readonly<Record<TideId, { readonly name: string; readonly effect: string }>> = {
  calm: { name: 'Aguas Calmas', effect: 'Sin efectos: rigen las reglas habituales.' },
  trade_winds: {
    name: 'Vientos Alisios',
    effect: 'Cada ruta o navío cuesta 1 Teca menos.',
  },
  volcanic_fever: {
    name: 'Fiebre Volcánica',
    effect: 'Cada aldea o ciudadela cobra 1 Obsidiana más de los volcanes que producen.',
  },
  blockade: {
    name: 'Bloqueo de Corsarios',
    effect: 'Cambiar con la banca y los puertos cuesta 1 carta más, salvo a quien tenga una Lonja.',
  },
};

export function hasObsidianRules(state: Pick<GameState, 'ruleset'>): boolean {
  return state.ruleset === 'obsidian';
}

/** What the tide is worked out from. */
type TideClock = Pick<GameState, 'ruleset' | 'turnSequence' | 'tideTurns'>;

/** Turns that each tide lasts in this match. */
export function getTideTurns(state: Pick<GameState, 'tideTurns'>): number {
  return state.tideTurns ?? TIDE_TURNS;
}

export interface TideStatus {
  readonly current: TideId;
  readonly next: TideId;
  /** Turns until the next tide, the current one included: from getTideTurns down to 1. */
  readonly turnsLeft: number;
}

/** Worked out from the turn counter, so every client agrees. null in a match without tides. */
export function getTideStatus(state: TideClock): TideStatus | null {
  const tideTurns = getTideTurns(state);
  if (!hasObsidianRules(state) || tideTurns <= 0) return null;
  const elapsed = state.turnSequence - 1;
  const at = Math.floor(elapsed / tideTurns);
  return {
    current: TIDE_CYCLE[at % TIDE_CYCLE.length],
    next: TIDE_CYCLE[(at + 1) % TIDE_CYCLE.length],
    turnsLeft: tideTurns - (elapsed % tideTurns),
  };
}

export function isTide(state: TideClock, tide: TideId): boolean {
  return getTideStatus(state)?.current === tide;
}

export function hasEnclave(
  state: Pick<GameState, 'buildings'>,
  playerId: string,
  enclave: EnclaveType,
): boolean {
  return Object.values(state.buildings).some(
    (building) => building.ownerId === playerId && building.enclave === enclave,
  );
}

type Table = Pick<GameState, 'board' | 'buildings'>;

/** A Fortaleza Costera shelters the whole tile or water, whoever has built on it. */
export function isHexFortified({ board, buildings }: Table, hexId: string): boolean {
  return (board.hexesById[hexId]?.vertexIds ?? []).some(
    (vertexId) => buildings[vertexId]?.enclave === 'fortress',
  );
}

/** Whether the corsair keeps a tile from producing. */
export function isHexBlockedByRobber(state: Table, hexId: string): boolean {
  return state.board.robberHexId === hexId && !isHexFortified(state, hexId);
}

/** Tiles on the shore, which are also the only ones with docks. */
export function isCoastalHex(board: GameBoard, hexId: string): boolean {
  return (board.hexesById[hexId]?.edgeIds ?? []).some((edgeId) =>
    isSeaEdge(board, board.edgesById[edgeId]),
  );
}

/** Cards that a building collects when `hex` comes up, with its enclave and the tide. */
export function getProductionYield(
  state: Pick<GameState, 'board'> & TideClock,
  hex: HexTile,
  building: Building,
): number {
  return (
    getHexYield(hex, building.type) +
    (building.enclave === 'shipyard' && isCoastalHex(state.board, hex.id) ? 1 : 0) +
    (hex.terrain === 'ore' && isTide(state, 'volcanic_fever') ? 1 : 0)
  );
}

/** Roads and ships cost 1 Teca less with trade winds or a shipyard. Both together, no more. */
export function isTimberSpared(
  state: Pick<GameState, 'buildings'> & TideClock,
  playerId: string,
): boolean {
  return isTide(state, 'trade_winds') || hasEnclave(state, playerId, 'shipyard');
}
