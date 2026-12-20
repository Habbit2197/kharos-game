import { CAPTAIN_ORDER, CAPTAINS, MERCHANT_BANK_RATIO, MERCHANT_DEALS_PER_TURN } from './captains.ts';
import type { CaptainId } from './captains.ts';
import { GRAND_FLEET_MIN_PLAYERS, MAX_PLAYERS } from './gameOptions.ts';
import {
  getOuterIsleHexIds,
  isLandEdge,
  isLandVertex,
  isSeaEdge,
} from './hexMath.ts';
import {
  ENCLAVE_TYPES,
  ENCLAVES,
  canSmuggle,
  getProductionYield,
  getShipyardBonus,
  getTideStatus,
  getTideTurns,
  hasEnclave,
  hasObsidianRules,
  isHexBlockedByRobber,
  isHexFortified,
  isTide,
  isTimberSpared,
  SHIPYARD_MAX_BONUS_PER_ROLL,
  TIDES,
} from './obsidianRules.ts';
import {
  areAllies,
  areTeamsEven,
  getAllianceTarget,
  getTeamMates,
  seatTeamsAlternately,
  TEAM_IDS,
  TEAMS,
} from './teams.ts';
import { PLAYER_COLORS } from './types.ts';
import type {
  Building,
  DiceRoll,
  Edge,
  EnclaveType,
  GameBoard,
  GamePhase,
  GameState,
  HexTile,
  ManeuverCard,
  ManeuverCardType,
  PlayerConfig,
  PlayerState,
  ResourceHand,
  ResourceType,
  Ruleset,
  TeamId,
  TerrainType,
  TradeOffer,
  TurnLogEntry,
} from './types.ts';

export type ResourceCost = Readonly<Partial<Record<ResourceType, number>>>;

export const VICTORY_POINTS_TARGET = 10;
export const BANK_TRADE_RATIO = 4;
export { MERCHANT_BANK_RATIO, MERCHANT_DEALS_PER_TURN } from './captains.ts';
export const TIDE_TRADE_COST = 3;
export const LONGEST_ROAD_MIN_LENGTH = 5;
export const LONGEST_ROAD_BONUS_VP = 2;
export const LARGEST_ARMY_MIN_KNIGHTS = 3;
export const LARGEST_ARMY_BONUS_VP = 2;
export const MAX_ROADS_PER_PLAYER = 15;
export const MAX_SHIPS_PER_PLAYER = 15;
export const MAX_SETTLEMENTS_PER_PLAYER = 5;
export const MAX_CITIES_PER_PLAYER = 4;
export const DISCARD_HAND_LIMIT = 7;

export const ROAD_COST: ResourceCost = { wood: 1, brick: 1 };
/** «Rutas y Corsarios»: 1 Teca and 1 Cáñamo. */
export const SHIP_COST: ResourceCost = { wood: 1, sheep: 1 };
export const SETTLEMENT_COST: ResourceCost = {
  wood: 1,
  brick: 1,
  sheep: 1,
  wheat: 1,
};
export const CITY_COST: ResourceCost = { wheat: 2, ore: 3 };
/** Log line of a maneuver purchase; clients look for it to show the card. */
export const BOUGHT_MANEUVER_LOG = 'Adquirió una Carta de Maniobra.';
export const MANEUVER_COST: ResourceCost = {
  sheep: 1,
  wheat: 1,
  ore: 1,
};

/** The classic crew of four. */
export const DEFAULT_PLAYER_PRESETS: readonly PlayerConfig[] = [
  { id: 'p1', name: 'Elena', color: PLAYER_COLORS.red },
  { id: 'p2', name: 'Mateo', color: PLAYER_COLORS.blue },
  { id: 'p3', name: 'Sofía', color: PLAYER_COLORS.amber },
  { id: 'p4', name: 'Lucas', color: PLAYER_COLORS.green },
];

/** Every seat that a match can have, in joining order. */
export const SEAT_PRESETS: readonly PlayerConfig[] = [
  ...DEFAULT_PLAYER_PRESETS,
  { id: 'p5', name: 'Valeria', color: PLAYER_COLORS.purple },
  { id: 'p6', name: 'Bruno', color: PLAYER_COLORS.copper },
];

/** 29 cards. */
export const MANEUVER_DECK_COUNTS: Readonly<Record<ManeuverCardType, number>> = {
  knight: 14,
  victory_point: 5,
  road_building: 2,
  year_of_plenty: 2,
  monopoly: 2,
  living_tide: 2,
  obsidian_vein: 2,
};

/** 40 cards, so that five or six navigators do not run out of them: 3 of each progress card. */
export const LARGE_MANEUVER_DECK_COUNTS: Readonly<Record<ManeuverCardType, number>> = {
  knight: 20,
  victory_point: 5,
  road_building: 3,
  year_of_plenty: 3,
  monopoly: 3,
  living_tide: 3,
  obsidian_vein: 3,
};

/** Most Tide Tokens that one Marea Viva gives. */
export const LIVING_TIDE_MAX_TOKENS = 3;

const RESOURCE_TYPES: readonly ResourceType[] = [
  'wood',
  'brick',
  'sheep',
  'wheat',
  'ore',
];

const RESOURCE_LABELS: Readonly<Record<ResourceType, string>> = {
  wood: 'Teca',
  brick: 'Piedra Volcánica',
  sheep: 'Cáñamo',
  wheat: 'Especias',
  ore: 'Obsidiana',
};

export const TERRAIN_LABELS: Readonly<Record<TerrainType, string>> = {
  wood: 'Selva',
  brick: 'Cantera',
  sheep: 'Pradera',
  wheat: 'Plantación',
  ore: 'Volcán',
  desert: 'Arrecife',
};

const MANEUVER_LABELS: Readonly<Record<ManeuverCardType, string>> = {
  knight: 'Vigía',
  victory_point: 'Gran Expedición (+1 PV)',
  road_building: 'Construcción de Rutas',
  year_of_plenty: 'Abundancia',
  monopoly: 'Monopolio',
  living_tide: 'Marea Viva',
  obsidian_vein: 'Filón de Obsidiana',
};

export interface PlayManeuverOptions {
  readonly resources?: readonly [ResourceType, ResourceType];
  readonly resource?: ResourceType;
  /** The volcano of a Filón de Obsidiana. */
  readonly hexId?: string;
}

export type PlayerTradeAction =
  | {
      readonly type: 'PROPOSE_PLAYER_TRADE';
      readonly playerId: string;
      readonly toPlayerId: string | null;
      readonly offering: ResourceHand;
      readonly requesting: ResourceHand;
    }
  | {
      readonly type: 'ACCEPT_PLAYER_TRADE';
      readonly playerId: string;
    }
  | {
      readonly type: 'REJECT_PLAYER_TRADE';
      readonly playerId: string;
    }
  | {
      readonly type: 'CONFIRM_PLAYER_TRADE';
      readonly playerId: string;
      readonly withPlayerId: string;
    }
  | {
      readonly type: 'COUNTER_PLAYER_TRADE';
      readonly playerId: string;
      readonly offering: ResourceHand;
      readonly requesting: ResourceHand;
    };

export const TRADE_ACTION_TYPES = {
  PROPOSE: 'PROPOSE_PLAYER_TRADE',
  ACCEPT: 'ACCEPT_PLAYER_TRADE',
  REJECT: 'REJECT_PLAYER_TRADE',
  COUNTER: 'COUNTER_PLAYER_TRADE',
  CONFIRM: 'CONFIRM_PLAYER_TRADE',
} as const;

export function createEmptyHand(): ResourceHand {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

export function getTotalResourceCards(hand: ResourceHand): number {
  return hand.wood + hand.brick + hand.sheep + hand.wheat + hand.ore;
}

export function canAfford(hand: ResourceHand, cost: ResourceCost): boolean {
  return RESOURCE_TYPES.every((res) => {
    const required = cost[res] ?? 0;
    return required === 0 || hand[res] >= required;
  });
}

export function getEffectiveCityCost(player: PlayerState): ResourceCost {
  if (player.captainId === 'forger' && !player.captainCityDiscountUsed) {
    return { wheat: 2, ore: 2 };
  }
  return CITY_COST;
}

/** What a road costs a player right now: the Vientos Alisios spare its Teca. Same for everyone, for now. */
export function getRoadCost(state: GameState, _playerId: string): ResourceCost {
  return isTimberSpared(state) ? { brick: 1 } : ROAD_COST;
}

export function getShipCost(state: GameState, _playerId: string): ResourceCost {
  return isTimberSpared(state) ? { sheep: 1 } : SHIP_COST;
}

export function canAffordRoad(
  player: PlayerState,
  freeRoadsRemaining: number = 0,
  roadCost: ResourceCost = ROAD_COST,
): boolean {
  if (freeRoadsRemaining > 0) {
    return true;
  }
  if (player.captainId === 'cartographer' && !player.captainRoadDiscountUsed) {
    return player.resources.wood >= 1 || player.resources.brick >= 1;
  }
  return canAfford(player.resources, roadCost);
}

/** A road that already costs a single card keeps the ability, unless the stone is missing. */
export function getCartographerWaivedOptions(
  player: PlayerState,
  roadCost: ResourceCost = ROAD_COST,
): readonly ('wood' | 'brick')[] {
  if (player.captainId !== 'cartographer' || player.captainRoadDiscountUsed) {
    return [];
  }
  if (!roadCost.wood) {
    return player.resources.brick === 0 && player.resources.wood >= 1 ? ['brick'] : [];
  }
  const options: ('wood' | 'brick')[] = [];
  if (player.resources.brick >= 1) options.push('wood');
  if (player.resources.wood >= 1) options.push('brick');
  return options;
}

function addResource(
  hand: ResourceHand,
  resource: ResourceType,
  amount: number,
): ResourceHand {
  return {
    ...hand,
    [resource]: hand[resource] + amount,
  };
}

function subtractCost(hand: ResourceHand, cost: ResourceCost): ResourceHand {
  return {
    wood: hand.wood - (cost.wood ?? 0),
    brick: hand.brick - (cost.brick ?? 0),
    sheep: hand.sheep - (cost.sheep ?? 0),
    wheat: hand.wheat - (cost.wheat ?? 0),
    ore: hand.ore - (cost.ore ?? 0),
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function createManeuverDeck(
  rng: () => number = Math.random,
  counts: Readonly<Record<ManeuverCardType, number>> = MANEUVER_DECK_COUNTS,
): ManeuverCardType[] {
  const deck = (Object.keys(MANEUVER_DECK_COUNTS) as ManeuverCardType[]).flatMap((type) =>
    Array<ManeuverCardType>(counts[type]).fill(type),
  );
  return shuffle(deck, rng);
}

/** Phases in which the active player may build and buy cards. */
export function isBuildPhase(phase: GamePhase): boolean {
  return phase === 'MAIN_ACTION' || phase === 'SPECIAL_BUILD';
}

export function getActivePlayer(state: GameState): PlayerState {
  return state.players[state.activePlayerIndex];
}

export function getHiddenVictoryPoints(player: PlayerState): number {
  return player.maneuverCards.filter((card) => card.type === 'victory_point').length;
}

export function getEffectiveVictoryPoints(player: PlayerState): number {
  return player.victoryPoints + getHiddenVictoryPoints(player);
}

/** Whoever adds up points with a player: the whole team in «Alianzas», or just the player. */
function getSide(state: GameState, player: PlayerState): readonly PlayerState[] {
  return player.teamId === undefined
    ? [player]
    : state.players.filter((p) => p.teamId === player.teamId);
}

/** Points that count towards the victory target, as everybody at the table can see them. */
export function getPublicSidePoints(state: GameState, player: PlayerState): number {
  return getSide(state, player).reduce((sum, p) => sum + p.victoryPoints, 0);
}

/** Whether a player won the match, alone or with their team. */
export function isMatchWinner(state: GameState, playerId: string): boolean {
  return (
    state.winnerId !== null &&
    (state.winnerId === playerId || areAllies(state, state.winnerId, playerId))
  );
}

export interface TeamStanding {
  readonly teamId: TeamId;
  /** Public points of all its members. */
  readonly points: number;
  /** In turn order. */
  readonly players: readonly PlayerState[];
}

/** Both teams of «Alianzas»; empty in any other match. */
export function getTeamStandings(state: GameState): TeamStanding[] {
  return TEAM_IDS.flatMap((teamId) => {
    const players = state.players.filter((p) => p.teamId === teamId);
    return players.length > 0
      ? [{ teamId, players, points: getPublicSidePoints(state, players[0]) }]
      : [];
  });
}

export interface PlayerPieceCounts {
  readonly roads: number;
  readonly ships: number;
  readonly settlements: number;
  readonly cities: number;
  readonly roadsLeft: number;
  readonly shipsLeft: number;
  readonly settlementsLeft: number;
  readonly citiesLeft: number;
}

/** Pieces on the board and remaining in the player's supply (15 roads, 15 ships, 5 ports, 4 citadels). */
export function getPlayerPieceCounts(
  state: GameState,
  playerId: string,
): PlayerPieceCounts {
  const countOwned = (pieces: Readonly<Record<string, string>>) =>
    Object.values(pieces).filter((ownerId) => ownerId === playerId).length;
  const roads = countOwned(state.roads);
  const ships = countOwned(getShips(state));
  let settlements = 0;
  let cities = 0;
  for (const building of Object.values(state.buildings)) {
    if (building.ownerId !== playerId) continue;
    if (building.type === 'city') cities++;
    else settlements++;
  }
  return {
    roads,
    ships,
    settlements,
    cities,
    shipsLeft: Math.max(0, MAX_SHIPS_PER_PLAYER - ships),
    roadsLeft: Math.max(0, MAX_ROADS_PER_PLAYER - roads),
    settlementsLeft: Math.max(0, MAX_SETTLEMENTS_PER_PLAYER - settlements),
    citiesLeft: Math.max(0, MAX_CITIES_PER_PLAYER - cities),
  };
}

export interface VictoryPointBreakdown {
  readonly settlements: number;
  readonly cities: number;
  readonly longestRoad: number;
  readonly largestArmy: number;
  /** Hidden VP maneuver cards; only known for the viewer (0 for masked rivals). */
  readonly hiddenCards: number;
  readonly total: number;
}

/** Transparent split of a player's victory points by source. */
export function getVictoryPointBreakdown(
  state: GameState,
  playerId: string,
): VictoryPointBreakdown {
  const player = state.players.find((p) => p.id === playerId);
  const pieces = getPlayerPieceCounts(state, playerId);
  const longestRoad = state.longestRoadOwnerId === playerId ? LONGEST_ROAD_BONUS_VP : 0;
  const largestArmy = state.largestArmyOwnerId === playerId ? LARGEST_ARMY_BONUS_VP : 0;
  // Rivals' unplayed cards are masked by filterStateForPlayer, so only known cards count here.
  const hiddenCards = player ? getHiddenVictoryPoints(player) : 0;
  const settlements = pieces.settlements;
  const cities = pieces.cities * 2;
  return {
    settlements,
    cities,
    longestRoad,
    largestArmy,
    hiddenCards,
    total: settlements + cities + longestRoad + largestArmy + hiddenCards,
  };
}

export interface PlayerGameSummary {
  readonly playerId: string;
  /** Competition ranking: tied navigators share the same place (1, 2, 2, 4). Allies share theirs. */
  readonly place: number;
  readonly points: VictoryPointBreakdown;
  readonly turnsPlayed: number;
  readonly resourcesCollected: number;
  readonly tradesClosed: number;
  /** Cards taken with the corsair. */
  readonly robberSteals: number;
}

export interface GameSummary {
  readonly turnsPlayed: number;
  readonly resourcesCollected: number;
  readonly robberSteals: number;
  /** Deals closed at the table; a trade between two navigators counts once. */
  readonly tradesClosed: number;
  /** Winner first, with their team if any, then by victory points. */
  readonly ranking: readonly PlayerGameSummary[];
}

/** End-of-game report: podium order, point sources and table statistics. */
export function getGameSummary(state: GameState): GameSummary {
  const playerCount = state.players.length;
  const entries = state.players.map((player, index) => ({
    playerId: player.id,
    points: getVictoryPointBreakdown(state, player.id),
    turnsPlayed: Math.floor((state.turnSequence + playerCount - 1 - index) / playerCount),
    resourcesCollected: player.stats.resourcesCollected,
    tradesClosed: player.stats.tradesMade + player.stats.tideTradesMade,
    robberSteals: player.stats.robberSteals,
  }));

  const isWinner = (id: string) => isMatchWinner(state, id);
  const sorted = [...entries].sort(
    (a, b) =>
      Number(isWinner(b.playerId)) - Number(isWinner(a.playerId)) ||
      b.points.total - a.points.total,
  );
  const ranking = sorted.map((entry) => ({
    ...entry,
    place: isWinner(entry.playerId)
      ? 1
      : 1 +
        sorted.filter(
          (other) =>
            isWinner(other.playerId) ||
            (other.points.total > entry.points.total &&
              !areAllies(state, other.playerId, entry.playerId)),
        ).length,
  }));

  const sharedTrades =
    state.players.reduce((sum, p) => sum + (p.stats.playerTradesMade ?? 0), 0) / 2;

  return {
    turnsPlayed: state.turnSequence,
    resourcesCollected: entries.reduce((sum, e) => sum + e.resourcesCollected, 0),
    robberSteals: entries.reduce((sum, e) => sum + e.robberSteals, 0),
    tradesClosed: entries.reduce((sum, e) => sum + e.tradesClosed, 0) - sharedTrades,
    ranking,
  };
}

/** Continuous route length per player (for the Gran Ruta Comercial indicator). */
export function getLongestRoadLengths(state: GameState): Record<string, number> {
  const lengths: Record<string, number> = {};
  for (const player of state.players) {
    lengths[player.id] = computePlayerLongestRoad(
      state.board,
      state.roads,
      state.buildings,
      player.id,
      getShips(state),
      getTeamMates(state, player.id),
    );
  }
  return lengths;
}

/** Ships by edge; empty outside «Rutas y Corsarios». */
export function getShips(state: GameState): Readonly<Record<string, string>> {
  return state.ships ?? {};
}

/** Resources that each player still has to choose from the Islotes de Obsidiana. */
export function getPendingIsletChoices(state: GameState): Readonly<Record<string, number>> {
  return state.pendingIsletChoices ?? {};
}

export function getPendingDiscards(state: GameState): Readonly<Record<string, number>> {
  return state.pendingDiscards ?? {};
}

export function hasPendingDiscards(state: GameState): boolean {
  return Object.keys(getPendingDiscards(state)).length > 0;
}

function captainEvent(
  state: GameState,
  playerId: string,
  captainId: CaptainId,
  message: string,
): GameState['lastCaptainAbility'] {
  return { id: state.nextLogId, playerId, captainId, message };
}

function appendLog(
  state: GameState,
  player: PlayerState,
  message: string,
  phase: GamePhase = state.phase,
  turn: number = state.turnNumber,
): { readonly logs: readonly TurnLogEntry[]; readonly nextLogId: number } {
  const entry: TurnLogEntry = {
    id: state.nextLogId,
    turn,
    phase,
    playerId: player.id,
    playerName: player.name,
    playerColor: player.color,
    message,
  };
  return {
    logs: [entry, ...state.logs].slice(0, 80),
    nextLogId: state.nextLogId + 1,
  };
}

/**
 * Tells the whole table, in the log, that someone took over a seat left without connection
 * (online, without the seat's link). The log line belongs to the seat's player.
 */
export function recordSeatClaim(state: GameState, playerId: string, claimantName: string): GameState {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return state;
  const claimant = claimantName.trim() || player.name;
  return { ...state, ...appendLog(state, player, `${claimant} ha reclamado la plaza de ${player.name}.`) };
}

function updatePlayer(
  players: readonly PlayerState[],
  playerId: string,
  updater: (player: PlayerState) => PlayerState,
): PlayerState[] {
  return players.map((player) =>
    player.id === playerId ? updater(player) : player,
  );
}

export function checkDistanceRule(
  board: GameBoard,
  buildings: Readonly<Record<string, Building>>,
  vertexId: string,
): boolean {
  if (buildings[vertexId]) {
    return false;
  }
  const vertex = board.verticesById[vertexId];
  if (!vertex || (board.isArchipelago && !isLandVertex(board, vertex))) {
    return false;
  }
  return vertex.adjacentVertexIds.every((adjId) => !buildings[adjId]);
}

function isVertexConnectedToPlayerRoad(
  board: GameBoard,
  roads: Readonly<Record<string, string>>,
  vertexId: string,
  playerId: string,
): boolean {
  const vertex = board.verticesById[vertexId];
  if (!vertex) {
    return false;
  }
  return vertex.adjacentEdgeIds.some((edgeId) => roads[edgeId] === playerId);
}

/** A port can be founded at the end of a road or where a ship lands. */
/** Whether a route or ship of the player reaches the vertex. */
export function isVertexOnPlayerRoutes(state: GameState, vertexId: string, playerId: string): boolean {
  return (
    isVertexConnectedToPlayerRoad(state.board, state.roads, vertexId, playerId) ||
    isVertexConnectedToPlayerRoad(state.board, getShips(state), vertexId, playerId)
  );
}

/**
 * Whether an edge continues a line of `pieces` (either roads or ships) or leaves a building.
 * Roads and ships only join at a building of their owner. The building of an ally neither
 * joins nor cuts anything.
 */
function isEdgeConnectedToPlayerNetwork(
  board: GameBoard,
  pieces: Readonly<Record<string, string>>,
  buildings: Readonly<Record<string, Building>>,
  edge: Edge,
  playerId: string,
  allyIds: readonly string[],
): boolean {
  return edge.vertexIds.some((vertexId) => {
    const building = buildings[vertexId];
    if (building && !allyIds.includes(building.ownerId)) {
      return building.ownerId === playerId;
    }
    return isVertexConnectedToPlayerRoad(board, pieces, vertexId, playerId);
  });
}

function canPlaceRoad(state: GameState, edgeId: string, playerId: string): boolean {
  const { board, roads, buildings } = state;
  const edge = board.edgesById[edgeId];
  return (
    edge !== undefined &&
    !roads[edgeId] &&
    !getShips(state)[edgeId] &&
    (!board.isArchipelago || isLandEdge(board, edge)) &&
    isEdgeConnectedToPlayerNetwork(
      board,
      roads,
      buildings,
      edge,
      playerId,
      getTeamMates(state, playerId),
    )
  );
}

/** The Buque Corsario closes every edge of the water it holds. */
export function isEdgeBlockedByPirate(
  state: Pick<GameState, 'board' | 'buildings'>,
  edgeId: string,
): boolean {
  const { pirateHexId, hexesById } = state.board;
  return (
    pirateHexId !== undefined &&
    hexesById[pirateHexId].edgeIds.includes(edgeId) &&
    !isHexFortified(state, pirateHexId)
  );
}

function canPlaceShip(state: GameState, edgeId: string, playerId: string): boolean {
  const { board, roads, buildings } = state;
  const edge = board.edgesById[edgeId];
  const ships = getShips(state);
  return (
    board.isArchipelago === true &&
    edge !== undefined &&
    !roads[edgeId] &&
    !ships[edgeId] &&
    isSeaEdge(board, edge) &&
    !isEdgeBlockedByPirate(state, edgeId) &&
    isEdgeConnectedToPlayerNetwork(
      board,
      ships,
      buildings,
      edge,
      playerId,
      getTeamMates(state, playerId),
    )
  );
}

/**
 * Computes the longest continuous road (edge-simple trail) for a player via DFS.
 * Supports branches, cycles, and breaks when an opponent has a building on an intermediate vertex.
 * Ships count as well, but a trail only passes from road to ship through a building of the player.
 * The buildings of `allyIds` let the trail through.
 */
export function computePlayerLongestRoad(
  board: GameBoard,
  roads: Readonly<Record<string, string>>,
  buildings: Readonly<Record<string, Building>>,
  playerId: string,
  ships: Readonly<Record<string, string>> = {},
  allyIds: readonly string[] = [],
): number {
  const vertexEdges = new Map<string, string[]>();

  for (const [edgeId, ownerId] of [...Object.entries(roads), ...Object.entries(ships)]) {
    if (ownerId !== playerId) {
      continue;
    }
    const edge = board.edgesById[edgeId];
    if (!edge) {
      continue;
    }
    for (const vId of edge.vertexIds) {
      const list = vertexEdges.get(vId);
      if (list) {
        list.push(edgeId);
      } else {
        vertexEdges.set(vId, [edgeId]);
      }
    }
  }

  if (vertexEdges.size === 0) {
    return 0;
  }

  const usedEdges = new Set<string>();

  function dfs(currentVertexId: string, arrivalEdgeId?: string): number {
    const incident = vertexEdges.get(currentVertexId);
    if (!incident) {
      return 0;
    }
    const arrivedByShip = arrivalEdgeId !== undefined && ships[arrivalEdgeId] !== undefined;
    const canSwitch =
      arrivalEdgeId === undefined || buildings[currentVertexId]?.ownerId === playerId;

    let best = 0;
    for (const edgeId of incident) {
      if (usedEdges.has(edgeId)) {
        continue;
      }
      if (!canSwitch && (ships[edgeId] !== undefined) !== arrivedByShip) {
        continue;
      }
      const edge = board.edgesById[edgeId];
      if (!edge) {
        continue;
      }
      const nextVertexId =
        edge.vertexIds[0] === currentVertexId ? edge.vertexIds[1] : edge.vertexIds[0];

      usedEdges.add(edgeId);
      const blocker = buildings[nextVertexId];
      if (blocker && blocker.ownerId !== playerId && !allyIds.includes(blocker.ownerId)) {
        // Reaches opponent building: this segment counts, but cannot pass through nextVertexId.
        best = Math.max(best, 1);
      } else {
        best = Math.max(best, 1 + dfs(nextVertexId, edgeId));
      }
      usedEdges.delete(edgeId);
    }
    return best;
  }

  let maxLength = 0;
  for (const startVertexId of vertexEdges.keys()) {
    maxLength = Math.max(maxLength, dfs(startVertexId));
  }
  return maxLength;
}

function updateLongestRoadAward(state: GameState): GameState {
  const lengthsByPlayer = new Map(Object.entries(getLongestRoadLengths(state)));

  const currentOwnerId = state.longestRoadOwnerId;
  const currentOwnerLength = currentOwnerId
    ? (lengthsByPlayer.get(currentOwnerId) ?? 0)
    : 0;

  let nextOwnerId: string | null = null;
  let nextLength = 0;

  if (currentOwnerId && currentOwnerLength >= LONGEST_ROAD_MIN_LENGTH) {
    nextOwnerId = currentOwnerId;
    nextLength = currentOwnerLength;

    let highestChallengerLength = currentOwnerLength;
    let challengersAtHighest: string[] = [];

    for (const player of state.players) {
      if (player.id === currentOwnerId) {
        continue;
      }
      const len = lengthsByPlayer.get(player.id) ?? 0;
      if (len > highestChallengerLength) {
        highestChallengerLength = len;
        challengersAtHighest = [player.id];
      } else if (len === highestChallengerLength && len > currentOwnerLength) {
        challengersAtHighest.push(player.id);
      }
    }

    if (challengersAtHighest.length === 1) {
      nextOwnerId = challengersAtHighest[0];
      nextLength = highestChallengerLength;
    } else if (challengersAtHighest.length > 1) {
      // Multiple challengers tied above current holder -> title becomes vacant until tie is broken
      nextOwnerId = null;
      nextLength = 0;
    }
  } else {
    let bestLength = LONGEST_ROAD_MIN_LENGTH - 1;
    let leaders: string[] = [];
    for (const player of state.players) {
      const len = lengthsByPlayer.get(player.id) ?? 0;
      if (len > bestLength) {
        bestLength = len;
        leaders = [player.id];
      } else if (len === bestLength && len >= LONGEST_ROAD_MIN_LENGTH) {
        leaders.push(player.id);
      }
    }
    if (leaders.length === 1) {
      nextOwnerId = leaders[0];
      nextLength = bestLength;
    }
  }

  if (nextOwnerId === currentOwnerId && nextLength === state.longestRoadLength) {
    return state;
  }

  let nextPlayers = [...state.players];
  if (currentOwnerId && currentOwnerId !== nextOwnerId) {
    nextPlayers = updatePlayer(nextPlayers, currentOwnerId, (p) => ({
      ...p,
      victoryPoints: Math.max(0, p.victoryPoints - LONGEST_ROAD_BONUS_VP),
    }));
  }
  if (nextOwnerId && nextOwnerId !== currentOwnerId) {
    nextPlayers = updatePlayer(nextPlayers, nextOwnerId, (p) => ({
      ...p,
      victoryPoints: p.victoryPoints + LONGEST_ROAD_BONUS_VP,
    }));
  }

  let nextState: GameState = {
    ...state,
    players: nextPlayers,
    longestRoadOwnerId: nextOwnerId,
    longestRoadLength: nextLength,
  };

  if (nextOwnerId && nextOwnerId !== currentOwnerId) {
    const newLeader = nextPlayers.find((p) => p.id === nextOwnerId);
    if (newLeader) {
      const logUpdate = appendLog(
        nextState,
        newLeader,
        `Reclama la Ruta Comercial Más Larga (${nextLength} tramos, +${LONGEST_ROAD_BONUS_VP} PV).`,
      );
      nextState = { ...nextState, ...logUpdate };
    }
  } else if (currentOwnerId && nextOwnerId === null) {
    const oldLeader = nextPlayers.find((p) => p.id === currentOwnerId);
    if (oldLeader) {
      const logUpdate = appendLog(
        nextState,
        oldLeader,
        `Pierde la Ruta Comercial Más Larga (-${LONGEST_ROAD_BONUS_VP} PV).`,
      );
      nextState = { ...nextState, ...logUpdate };
    }
  }

  return nextState;
}

function updateLargestArmyAward(state: GameState): GameState {
  const active = getActivePlayer(state);
  if (active.knightsPlayed < LARGEST_ARMY_MIN_KNIGHTS) {
    return state;
  }

  const currentOwnerId = state.largestArmyOwnerId;
  if (currentOwnerId === active.id) {
    return {
      ...state,
      largestArmySize: active.knightsPlayed,
    };
  }

  if (currentOwnerId && active.knightsPlayed <= state.largestArmySize) {
    return state;
  }

  let nextPlayers = [...state.players];
  if (currentOwnerId) {
    nextPlayers = updatePlayer(nextPlayers, currentOwnerId, (p) => ({
      ...p,
      victoryPoints: Math.max(0, p.victoryPoints - LARGEST_ARMY_BONUS_VP),
    }));
  }
  nextPlayers = updatePlayer(nextPlayers, active.id, (p) => ({
    ...p,
    victoryPoints: p.victoryPoints + LARGEST_ARMY_BONUS_VP,
  }));

  const updatedState: GameState = {
    ...state,
    players: nextPlayers,
    largestArmyOwnerId: active.id,
    largestArmySize: active.knightsPlayed,
  };
  const logUpdate = appendLog(
    updatedState,
    active,
    `Obtiene el título de Gran Vigía (${active.knightsPlayed} Vigías, +${LARGEST_ARMY_BONUS_VP} PV).`,
  );
  return { ...updatedState, ...logUpdate };
}

function describeHex(hex: HexTile): string {
  const label = hex.isSea
    ? 'aguas abiertas'
    : hex.isObsidianIslet
      ? 'Islote de Obsidiana'
      : TERRAIN_LABELS[hex.terrain];
  return hex.numberToken ? `${label} (${hex.numberToken})` : label;
}

/**
 * Clears the fog from the tiles next to a new route or port. Each one gives a resource to
 * its finder, unless `paid` says the opening hand already included it.
 */
function discoverHexes(
  state: GameState,
  playerId: string,
  hexIds: readonly string[],
  paid: boolean = false,
): GameState {
  const found = hexIds
    .map((id) => state.board.hexesById[id])
    .filter((hex) => hex?.isHidden);
  const player = state.players.find((p) => p.id === playerId);
  if (found.length === 0 || !player) {
    return state;
  }

  const foundIds = new Set(found.map((hex) => hex.id));
  const hexes = state.board.hexes.map((hex): HexTile => {
    if (!foundIds.has(hex.id)) return hex;
    const { isHidden: _, ...revealed } = hex;
    return revealed;
  });
  const gains = paid ? [] : found.flatMap(({ terrain }) => (terrain === 'desert' ? [] : [terrain]));
  const reward =
    gains.length > 0 ? ` Recibió ${gains.map((res) => RESOURCE_LABELS[res]).join(', ')}.` : '';

  return {
    ...state,
    board: {
      ...state.board,
      hexes,
      hexesById: Object.fromEntries(hexes.map((hex) => [hex.id, hex])),
    },
    players: updatePlayer(state.players, playerId, (p) => ({
      ...p,
      resources: gains.reduce((hand, res) => addResource(hand, res, 1), p.resources),
      stats: { ...p.stats, resourcesCollected: p.stats.resourcesCollected + gains.length },
    })),
    lastDiscovery: { id: state.nextLogId, playerId, hexIds: [...foundIds] },
    ...appendLog(
      state,
      player,
      `Descubrió ${found.map(describeHex).join(' y ')} entre la niebla.${reward}`,
    ),
  };
}

function moveRobberOnBoard(board: GameBoard, targetHexId: string): GameBoard {
  const hexes: HexTile[] = board.hexes.map((hex) => ({
    ...hex,
    hasRobber: hex.id === targetHexId,
  }));
  const hexesById: Record<string, HexTile> = {};
  for (const hex of hexes) {
    hexesById[hex.id] = hex;
  }
  return {
    ...board,
    hexes,
    hexesById,
    robberHexId: targetHexId,
  };
}

/** Closes the match for `winnerId`, turning every hidden VP card face up. */
export function endMatch(state: GameState, winnerId: string, message: string): GameState {
  const players = state.players.map((p) => {
    const hidden = getHiddenVictoryPoints(p);
    return hidden > 0
      ? {
          ...p,
          victoryPoints: p.victoryPoints + hidden,
          maneuverCards: p.maneuverCards.map((c) =>
            c.type === 'victory_point' ? { ...c, played: true } : c,
          ),
        }
      : p;
  });
  const winner = players.find((p) => p.id === winnerId)!;
  return {
    ...state,
    players,
    phase: 'GAME_OVER',
    winnerId,
    ...(winner.teamId ? { winnerTeamId: winner.teamId } : {}),
    freeRoadsRemaining: 0,
    activeTradeOffer: null,
    ...appendLog(state, winner, message, 'GAME_OVER'),
  };
}

function applyVictoryCheck(state: GameState): GameState {
  // Nobody wins between turns: points from the special build count once their turn begins.
  if (state.phase === 'SPECIAL_BUILD') {
    return state;
  }
  const active = getActivePlayer(state);
  const totalVp = getSide(state, active).reduce((sum, p) => sum + getEffectiveVictoryPoints(p), 0);
  if (totalVp < state.victoryTarget) {
    return state;
  }

  return endMatch(
    state,
    active.id,
    active.teamId
      ? `¡El ${TEAMS[active.teamId].name} suma ${totalVp} PV y gana la partida!`
      : `¡${active.name} alcanza ${totalVp} PV y gana la partida!`,
  );
}

/** Turn order and target of a match; teams alternate and bring a target of their own. */
function seatPlayers(
  configs: readonly PlayerConfig[],
  victoryTarget: number,
): { readonly seats: readonly PlayerConfig[]; readonly target: number } {
  if (configs.every((cfg) => cfg.teamId === undefined)) {
    return { seats: configs, target: victoryTarget };
  }
  const target = getAllianceTarget(configs.length);
  if (target === null) {
    throw new Error('«Alianzas» requiere 4 o 6 navegantes.');
  }
  if (!areTeamsEven(configs)) {
    throw new Error('En «Alianzas» los dos equipos deben tener el mismo número de navegantes.');
  }
  return { seats: seatTeamsAlternately(configs), target };
}

/**
 * Creates a fresh local or multiplayer game state for 2 to 6 players starting in SETUP_ROUND_1.
 * Players with a `teamId` play «Alianzas»: their number sets the target, not `victoryTarget`.
 * `tideTurns` gives the tides another pace (see GameState).
 */
export function createGameState(
  board: GameBoard,
  playerConfigs: readonly PlayerConfig[],
  victoryTarget: number = VICTORY_POINTS_TARGET,
  rng: () => number = Math.random,
  ruleset: Ruleset = 'classic',
  tideTurns?: number,
): GameState {
  if (playerConfigs.length < 2 || playerConfigs.length > MAX_PLAYERS) {
    throw new Error(`La partida requiere entre 2 y ${MAX_PLAYERS} jugadores.`);
  }

  const { seats, target } = seatPlayers(playerConfigs, victoryTarget);
  const players: PlayerState[] = seats.map((cfg, index) => ({
    id: cfg.id ?? `p${index + 1}`,
    name: cfg.name.trim() || `Jugador ${index + 1}`,
    color: cfg.color,
    isBot: cfg.isBot ?? false,
    ...(cfg.isBot ? { botLevel: cfg.botLevel ?? 'navigator' } : {}),
    ...(cfg.teamId ? { teamId: cfg.teamId } : {}),
    captainId: cfg.captainId ?? CAPTAIN_ORDER[index % CAPTAIN_ORDER.length],
    captainRoadDiscountUsed: false,
    captainCityDiscountUsed: false,
    resources: createEmptyHand(),
    tideTokens: 0,
    maneuverCards: [],
    knightsPlayed: 0,
    victoryPoints: 0,
    stats: {
      roadsBuilt: 0,
      settlementsBuilt: 0,
      citiesBuilt: 0,
      resourcesCollected: 0,
      tradesMade: 0,
      robberSteals: 0,
      maneuversBought: 0,
      maneuversPlayed: 0,
      tideTradesMade: 0,
      playerTradesMade: 0,
      portTradesMade: 0,
    },
  }));

  const firstPlayer = players[0];
  return {
    board,
    ...(ruleset === 'obsidian' ? { ruleset } : {}),
    ...(tideTurns !== undefined ? { tideTurns } : {}),
    players,
    activePlayerIndex: 0,
    phase: 'SETUP_ROUND_1',
    setupStep: 'SETTLEMENT',
    setupPendingVertexId: null,
    turnNumber: 1,
    turnSequence: 1,
    totalRolls: 0,
    lastRoll: null,
    roads: {},
    ships: {},
    buildings: {},
    pendingStealVictimIds: [],
    pendingDiscards: {},
    pendingIsletChoices: {},
    lastSteal: null,
    lastCaptainAbility: null,
    lastDiscovery: null,
    specialBuild: null,
    activeTradeOffer: null,
    nextTradeId: 1,
    maneuverDeck: createManeuverDeck(
      rng,
      players.length >= GRAND_FLEET_MIN_PLAYERS ? LARGE_MANEUVER_DECK_COUNTS : MANEUVER_DECK_COUNTS,
    ),
    maneuverPlayedThisTurn: false,
    freeRoadsRemaining: 0,
    returnPhaseAfterRobber: 'MAIN_ACTION',
    longestRoadOwnerId: null,
    longestRoadLength: 0,
    largestArmyOwnerId: null,
    largestArmySize: 0,
    winnerId: null,
    victoryTarget: target,
    logs: [
      {
        id: 1,
        turn: 1,
        phase: 'SETUP_ROUND_1',
        playerId: firstPlayer.id,
        playerName: firstPlayer.name,
        playerColor: firstPlayer.color,
        message: `Comienza la exploración (Ronda 1) · ${CAPTAINS[firstPlayer.captainId].name}. Elige un vértice para tu primera aldea.`,
      },
    ],
    nextLogId: 2,
  };
}

/** Cards of one kind that the bank takes for another. 5 only happens during a blockade. */
export type TradeRatio = 2 | 3 | 4 | 5;

/** The trade deals of the captains: the docks of La Armadora and the bank rate of El Mercader. */
type CaptainDeal = 'dock' | 'merchant';

function getCaptainDeal(player: PlayerState | undefined): CaptainDeal | null {
  if (player?.captainId === 'shipowner') return 'dock';
  if (player?.captainId === 'merchant') return 'merchant';
  return null;
}

/** Times that a once-per-turn ability has been used in the turn under way. */
function getCaptainUsesThisTurn(state: GameState, player: PlayerState): number {
  return player.captainUsedOnTurn === state.turnSequence ? (player.captainUsesOnTurn ?? 1) : 0;
}

/** Whether the trade deal of the captain is spent until the next turn. */
function isCaptainDealSpent(state: GameState, player: PlayerState): boolean {
  const deal = getCaptainDeal(player);
  const perTurn = deal === 'merchant' ? MERCHANT_DEALS_PER_TURN : 1;
  return deal !== null && getCaptainUsesThisTurn(state, player) >= perTurn;
}

/** How the ability of a captain stands, as the captain card shows it. */
export function getCaptainAbilityStatus(
  state: GameState,
  player: PlayerState,
): 'available' | 'used_turn' | 'used_match' {
  if (
    (player.captainId === 'cartographer' && player.captainRoadDiscountUsed) ||
    (player.captainId === 'forger' && player.captainCityDiscountUsed)
  ) {
    return 'used_match';
  }
  return isCaptainDealSpent(state, player) ? 'used_turn' : 'available';
}

/** What a trade costs before the enclaves and the tide, with or without a captain deal. */
function getBaseTradeRatio(
  state: GameState,
  playerId: string,
  resource: ResourceType,
  deal: CaptainDeal | null,
): 2 | 3 | 4 {
  const hasDockDeal = deal === 'dock';
  let bestRatio: 2 | 3 | 4 = deal === 'merchant' ? MERCHANT_BANK_RATIO : BANK_TRADE_RATIO;
  for (const port of state.board.ports) {
    if (!port.vertexIds.some((vId) => state.buildings[vId]?.ownerId === playerId)) {
      continue;
    }
    if (hasDockDeal || (port.ratio === 2 && port.resource === resource)) {
      return 2;
    }
    if (port.ratio === 3 && bestRatio > 3) {
      bestRatio = 3;
    }
  }
  return bestRatio;
}

/** A Lonja takes one card off, never below 2:1, and shrugs off the blockade that adds one. */
function adjustTradeRatio(state: GameState, playerId: string, base: 2 | 3 | 4): TradeRatio {
  if (hasEnclave(state, playerId, 'market')) {
    return base === 4 ? 3 : 2;
  }
  return isTide(state, 'blockade') ? ((base + 1) as TradeRatio) : base;
}

interface TradeTerms {
  readonly ratio: TradeRatio;
  readonly base: 2 | 3 | 4;
  /** The captain deal that the trade spends: only when it gets a better rate. */
  readonly usesDeal: CaptainDeal | null;
}

function getTradeTerms(state: GameState, playerId: string, resource: ResourceType): TradeTerms {
  const player = state.players.find((p) => p.id === playerId);
  const base = getBaseTradeRatio(state, playerId, resource, null);
  const ratio = adjustTradeRatio(state, playerId, base);
  const deal = getCaptainDeal(player);
  if (player && deal && !isCaptainDealSpent(state, player)) {
    const dealBase = getBaseTradeRatio(state, playerId, resource, deal);
    const dealRatio = adjustTradeRatio(state, playerId, dealBase);
    if (dealRatio < ratio) {
      return { ratio: dealRatio, base: dealBase, usesDeal: deal };
    }
  }
  return { ratio, base, usesDeal: null };
}

export function getPlayerTradeRatio(
  state: GameState,
  playerId: string,
  resource: ResourceType,
): TradeRatio {
  return getTradeTerms(state, playerId, resource).ratio;
}

export function getPlayerTradeRatios(
  state: GameState,
  playerId: string,
): Record<ResourceType, TradeRatio> {
  return {
    wood: getPlayerTradeRatio(state, playerId, 'wood'),
    brick: getPlayerTradeRatio(state, playerId, 'brick'),
    sheep: getPlayerTradeRatio(state, playerId, 'sheep'),
    wheat: getPlayerTradeRatio(state, playerId, 'wheat'),
    ore: getPlayerTradeRatio(state, playerId, 'ore'),
  };
}

export function getLegalSetupSettlementVertices(state: GameState): string[] {
  if (
    (state.phase !== 'SETUP_ROUND_1' && state.phase !== 'SETUP_ROUND_2') ||
    state.setupStep !== 'SETTLEMENT'
  ) {
    return [];
  }
  const outerHexIds = getOuterIsleHexIds(state.board);
  return state.board.vertices
    .filter(
      (vertex) =>
        checkDistanceRule(state.board, state.buildings, vertex.id) &&
        !vertex.adjacentHexIds.some((id) => outerHexIds.has(id)),
    )
    .map((vertex) => vertex.id);
}

export function getLegalSetupRoadEdges(state: GameState): string[] {
  if (
    (state.phase !== 'SETUP_ROUND_1' && state.phase !== 'SETUP_ROUND_2') ||
    state.setupStep !== 'ROAD' ||
    !state.setupPendingVertexId
  ) {
    return [];
  }
  const vertex = state.board.verticesById[state.setupPendingVertexId];
  if (!vertex) {
    return [];
  }
  const active = getActivePlayer(state);
  return vertex.adjacentEdgeIds.filter((edgeId) => canPlaceRoad(state, edgeId, active.id));
}

export function getLegalRoadEdges(
  state: GameState,
  checkAffordability: boolean = true,
): string[] {
  if (!isBuildPhase(state.phase)) {
    return [];
  }
  const active = getActivePlayer(state);
  if (
    checkAffordability &&
    !canAffordRoad(active, state.freeRoadsRemaining, getRoadCost(state, active.id))
  ) {
    return [];
  }
  if (getPlayerPieceCounts(state, active.id).roadsLeft === 0) {
    return [];
  }
  return state.board.edges
    .filter((edge) => canPlaceRoad(state, edge.id, active.id))
    .map((edge) => edge.id);
}

/** Water edges where the active player can launch a ship. Empty outside «Rutas y Corsarios». */
export function getLegalShipEdges(
  state: GameState,
  checkAffordability: boolean = true,
): string[] {
  if (!state.board.isArchipelago || !isBuildPhase(state.phase)) {
    return [];
  }
  const active = getActivePlayer(state);
  if (
    checkAffordability &&
    state.freeRoadsRemaining === 0 &&
    !canAfford(active.resources, getShipCost(state, active.id))
  ) {
    return [];
  }
  if (getPlayerPieceCounts(state, active.id).shipsLeft === 0) {
    return [];
  }
  return state.board.edges
    .filter((edge) => canPlaceShip(state, edge.id, active.id))
    .map((edge) => edge.id);
}

export function getLegalSettlementVertices(
  state: GameState,
  checkAffordability: boolean = true,
): string[] {
  if (!isBuildPhase(state.phase)) {
    return [];
  }
  const active = getActivePlayer(state);
  if (checkAffordability && !canAfford(active.resources, SETTLEMENT_COST)) {
    return [];
  }
  if (getPlayerPieceCounts(state, active.id).settlementsLeft === 0) {
    return [];
  }
  const smuggles = canSmuggle(state, active.id);
  return state.board.vertices
    .filter(
      (vertex) =>
        checkDistanceRule(state.board, state.buildings, vertex.id) &&
        (smuggles || isVertexOnPlayerRoutes(state, vertex.id, active.id)),
    )
    .map((vertex) => vertex.id);
}

/** Whether founding an Aldea there would spend the Guarida de Contrabandistas: no route of the player reaches it. */
export function isSmugglingSite(state: GameState, vertexId: string): boolean {
  return !isVertexOnPlayerRoutes(state, vertexId, getActivePlayer(state).id);
}

export function getLegalCityVertices(
  state: GameState,
  checkAffordability: boolean = true,
): string[] {
  if (!isBuildPhase(state.phase)) {
    return [];
  }
  const active = getActivePlayer(state);
  const cityCost = getEffectiveCityCost(active);
  if (checkAffordability && !canAfford(active.resources, cityCost)) {
    return [];
  }
  if (getPlayerPieceCounts(state, active.id).citiesLeft === 0) {
    return [];
  }
  return Object.entries(state.buildings)
    .filter(
      ([, building]) =>
        building.ownerId === active.id && building.type === 'settlement',
    )
    .map(([vertexId]) => vertexId);
}

function canMoveCorsair(state: GameState): boolean {
  return (
    state.phase === 'MOVE_ROBBER' &&
    state.pendingStealVictimIds.length === 0 &&
    !hasPendingDiscards(state)
  );
}

export function getLegalRobberHexIds(state: GameState): string[] {
  if (!canMoveCorsair(state)) {
    return [];
  }
  const { board } = state;
  const reachable = board.hexes
    .filter(
      (hex) =>
        hex.id !== board.robberHexId && !hex.isHidden && !(board.isArchipelago && hex.isSea),
    )
    .map((hex) => hex.id);
  const open = reachable.filter((hexId) => !isHexFortified(state, hexId));
  // Were every tile sheltered, it would still have to go somewhere, and do no harm there
  return open.length > 0 ? open : reachable;
}

/** Where the Buque Corsario can sail instead of moving the corsair on land. */
export function getLegalPirateHexIds(state: GameState): string[] {
  const { board } = state;
  if (!board.isArchipelago || !canMoveCorsair(state)) {
    return [];
  }
  return board.hexes
    .filter((hex) => hex.isSea && hex.id !== board.pirateHexId && !isHexFortified(state, hex.id))
    .map((hex) => hex.id);
}

/** Rivals with cards and a building on that tile. Nobody robs an ally. */
export function getRobberStealVictims(
  state: GameState,
  hexId: string,
): string[] {
  const hex = state.board.hexesById[hexId];
  if (!hex || isHexFortified(state, hexId)) {
    return [];
  }
  const active = getActivePlayer(state);
  const victimIds = new Set<string>();

  for (const vertexId of hex.vertexIds) {
    const building = state.buildings[vertexId];
    if (
      !building ||
      building.ownerId === active.id ||
      areAllies(state, active.id, building.ownerId)
    ) {
      continue;
    }
    const rival = state.players.find((p) => p.id === building.ownerId);
    if (rival && getTotalResourceCards(rival.resources) > 0) {
      victimIds.add(rival.id);
    }
  }

  return Array.from(victimIds);
}

/** Rivals with cards and a ship on the edges of that water. */
export function getPirateStealVictims(state: GameState, hexId: string): string[] {
  if (isHexFortified(state, hexId)) {
    return [];
  }
  const active = getActivePlayer(state);
  const ships = getShips(state);
  const ownerIds = new Set(
    (state.board.hexesById[hexId]?.edgeIds ?? []).flatMap((edgeId) => ships[edgeId] ?? []),
  );
  return state.players
    .filter(
      (p) =>
        p.id !== active.id &&
        !areAllies(state, active.id, p.id) &&
        ownerIds.has(p.id) &&
        getTotalResourceCards(p.resources) > 0,
    )
    .map((p) => p.id);
}

export function getTradeableBankResources(
  hand: ResourceHand,
  ratios?: Readonly<Record<ResourceType, number>>,
): ResourceType[] {
  return RESOURCE_TYPES.filter(
    (res) => hand[res] >= (ratios ? ratios[res] : BANK_TRADE_RATIO),
  );
}

/** Free routes a Construcción de Rutas would give right now; 0 when there is nowhere to lay them. */
export function getRoadBuildingSlots(state: GameState): number {
  if (state.phase !== 'MAIN_ACTION') return 0;
  const active = getActivePlayer(state);
  const legalCount = getLegalRoadEdges(state, false).length + getLegalShipEdges(state, false).length;
  const { roadsLeft, shipsLeft } = getPlayerPieceCounts(state, active.id);
  return Math.min(2, legalCount, state.board.isArchipelago ? roadsLeft + shipsLeft : roadsLeft);
}

/** Whether a vertex lies on the shore: one of its edges runs along the sea. */
function isCoastalVertex(board: GameBoard, vertexId: string): boolean {
  const vertex = board.verticesById[vertexId];
  return (
    vertex !== undefined &&
    isLandVertex(board, vertex) &&
    vertex.adjacentEdgeIds.some((edgeId) => isSeaEdge(board, board.edgesById[edgeId]))
  );
}

/** Tide Tokens that a Marea Viva would give the player now: one per coastal Aldea or Ciudadela, up to 3. */
export function getLivingTideTokens(state: GameState, playerId: string): number {
  const coastal = Object.entries(state.buildings).filter(
    ([vertexId, building]) => building.ownerId === playerId && isCoastalVertex(state.board, vertexId),
  ).length;
  return Math.min(LIVING_TIDE_MAX_TOKENS, coastal);
}

/** Obsidiana that a Filón de Obsidiana on `hexId` gives the player: their own buildings, as on a roll. */
export function getObsidianVeinYield(state: GameState, playerId: string, hexId: string): number {
  const hex = state.board.hexesById[hexId];
  if (!hex) return 0;
  let shipyardPaid = 0;
  let total = 0;
  for (const vertexId of hex.vertexIds) {
    const building = state.buildings[vertexId];
    if (!building || building.ownerId !== playerId) continue;
    const bonus = getShipyardBonus(state.board, hex, building);
    const granted = Math.max(0, Math.min(bonus, SHIPYARD_MAX_BONUS_PER_ROLL - shipyardPaid));
    shipyardPaid += granted;
    total += getProductionYield(state, hex, building) - bonus + granted;
  }
  return total;
}

/**
 * Volcanoes where a Filón de Obsidiana can be played: the player has an Aldea or Ciudadela
 * on them and the corsair does not block them (a Fortaleza Costera shelters them).
 */
export function getObsidianVeinHexIds(state: GameState, playerId: string): string[] {
  return state.board.hexes
    .filter(
      (hex) =>
        hex.terrain === 'ore' &&
        !hex.isHidden &&
        !isHexBlockedByRobber(state, hex.id) &&
        getObsidianVeinYield(state, playerId, hex.id) > 0,
    )
    .map((hex) => hex.id);
}

export function getPlayableManeuverCards(state: GameState): ManeuverCard[] {
  if (state.maneuverPlayedThisTurn) {
    return [];
  }
  if (state.phase !== 'MAIN_ACTION' && state.phase !== 'ROLL_DICE') {
    return [];
  }
  const active = getActivePlayer(state);
  return active.maneuverCards.filter((card) => {
    if (card.played || card.type === 'victory_point') {
      return false;
    }
    if (card.boughtOnTurn >= state.turnSequence && active.captainId !== 'astronomer') {
      return false;
    }
    if (state.phase === 'ROLL_DICE' && card.type !== 'knight') {
      return false;
    }
    if (card.type === 'road_building' && getRoadBuildingSlots(state) === 0) {
      return false;
    }
    if (card.type === 'living_tide' && getLivingTideTokens(state, active.id) === 0) {
      return false;
    }
    if (card.type === 'obsidian_vein' && getObsidianVeinHexIds(state, active.id).length === 0) {
      return false;
    }
    return true;
  });
}

export function placeSetupSettlement(
  state: GameState,
  vertexId: string,
): GameState {
  if (state.phase !== 'SETUP_ROUND_1' && state.phase !== 'SETUP_ROUND_2') {
    throw new Error('Solo se puede colocar una aldea inicial durante la fase de preparación.');
  }
  if (state.setupStep !== 'SETTLEMENT') {
    throw new Error('Ahora debes trazar una ruta adyacente a tu aldea.');
  }
  if (!checkDistanceRule(state.board, state.buildings, vertexId)) {
    throw new Error('Vértice inválido: debe estar libre y respetar la distancia mínima.');
  }
  if (!getLegalSetupSettlementVertices(state).includes(vertexId)) {
    throw new Error('A las islas exteriores solo se llega en navío: funda en una isla principal.');
  }

  const active = getActivePlayer(state);
  const nextBuildings: Record<string, Building> = {
    ...state.buildings,
    [vertexId]: { ownerId: active.id, type: 'settlement' },
  };

  let gainedResources: ResourceType[] = [];
  if (state.phase === 'SETUP_ROUND_2') {
    const vertex = state.board.verticesById[vertexId];
    if (vertex) {
      gainedResources = vertex.adjacentHexIds
        .map((hId) => state.board.hexesById[hId]?.terrain)
        .filter(
          (terrain): terrain is ResourceType =>
            terrain !== undefined && terrain !== 'desert',
        );
    }
  }

  const nextPlayers = updatePlayer(state.players, active.id, (player) => {
    let nextHand = player.resources;
    for (const res of gainedResources) {
      nextHand = addResource(nextHand, res, 1);
    }
    return {
      ...player,
      resources: nextHand,
      victoryPoints: player.victoryPoints + 1,
      stats: {
        ...player.stats,
        settlementsBuilt: player.stats.settlementsBuilt + 1,
        resourcesCollected: player.stats.resourcesCollected + gainedResources.length,
      },
    };
  });

  const gainedMsg =
    gainedResources.length > 0
      ? ` Recibió ${gainedResources.map((r) => RESOURCE_LABELS[r]).join(', ')}.`
      : '';
  const logUpdate = appendLog(
    state,
    active,
    `Fundó su aldea inicial (+1 PV).${gainedMsg}`,
  );

  const founded: GameState = {
    ...state,
    players: nextPlayers,
    buildings: nextBuildings,
    setupStep: 'ROAD',
    setupPendingVertexId: vertexId,
    ...logUpdate,
  };
  return discoverHexes(
    founded,
    active.id,
    state.board.verticesById[vertexId].adjacentHexIds,
    state.phase === 'SETUP_ROUND_2',
  );
}

export function placeSetupRoad(state: GameState, edgeId: string): GameState {
  if (state.phase !== 'SETUP_ROUND_1' && state.phase !== 'SETUP_ROUND_2') {
    throw new Error('Solo se puede colocar una ruta inicial durante la fase de preparación.');
  }
  if (state.setupStep !== 'ROAD' || !state.setupPendingVertexId) {
    throw new Error('Primero debes fundar una aldea.');
  }

  const legalEdges = getLegalSetupRoadEdges(state);
  if (!legalEdges.includes(edgeId)) {
    throw new Error('La arista debe estar libre y ser adyacente a la aldea recién fundada.');
  }

  const active = getActivePlayer(state);
  const nextRoads: Record<string, string> = {
    ...state.roads,
    [edgeId]: active.id,
  };

  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    stats: {
      ...player.stats,
      roadsBuilt: player.stats.roadsBuilt + 1,
    },
  }));

  const playerCount = state.players.length;
  let nextPhase: GamePhase = state.phase;
  let nextPlayerIndex = state.activePlayerIndex;
  let nextSetupStep: 'SETTLEMENT' | null = 'SETTLEMENT';

  if (state.phase === 'SETUP_ROUND_1') {
    if (state.activePlayerIndex < playerCount - 1) {
      nextPlayerIndex = state.activePlayerIndex + 1;
    } else {
      nextPhase = 'SETUP_ROUND_2';
      nextPlayerIndex = playerCount - 1;
    }
  } else {
    if (state.activePlayerIndex > 0) {
      nextPlayerIndex = state.activePlayerIndex - 1;
    } else {
      nextPhase = 'ROLL_DICE';
      nextPlayerIndex = 0;
      nextSetupStep = null;
    }
  }

  const nextPlayer = nextPlayers[nextPlayerIndex];
  const transitionNote =
    nextPhase === 'ROLL_DICE'
      ? `Trazó su ruta inicial. ¡Comienza la partida! Turno de ${nextPlayer.name}.`
      : nextPhase === 'SETUP_ROUND_2' && state.phase === 'SETUP_ROUND_1'
        ? `Trazó ruta inicial. Inicia Ronda 2 de colocación con ${nextPlayer.name}.`
        : `Trazó ruta inicial. Sigue ${nextPlayer.name}.`;

  const logUpdate = appendLog(state, active, transitionNote, nextPhase);

  const charted: GameState = {
    ...state,
    players: nextPlayers,
    roads: nextRoads,
    activePlayerIndex: nextPlayerIndex,
    phase: nextPhase,
    setupStep: nextSetupStep,
    setupPendingVertexId: null,
    ...logUpdate,
  };
  return discoverHexes(charted, active.id, state.board.edgesById[edgeId].adjacentHexIds);
}

export function rollDice(
  state: GameState,
  rng: () => number = Math.random,
): GameState {
  if (state.phase !== 'ROLL_DICE') {
    throw new Error('Solo puedes tirar los dados en la fase ROLL_DICE.');
  }

  const die1 = Math.min(6, Math.floor(rng() * 6) + 1);
  const die2 = Math.min(6, Math.floor(rng() * 6) + 1);
  const total = die1 + die2;
  const rollId = state.totalRolls + 1;
  const active = getActivePlayer(state);

  if (total === 7) {
    const roll: DiceRoll = {
      die1,
      die2,
      total,
      rollId,
      producingHexIds: [],
    };
    const pendingDiscards: Record<string, number> = {};
    for (const player of state.players) {
      const cards = getTotalResourceCards(player.resources);
      if (cards > DISCARD_HAND_LIMIT) {
        pendingDiscards[player.id] = Math.floor(cards / 2);
      }
    }
    const discardNames = state.players
      .filter((p) => pendingDiscards[p.id] !== undefined)
      .map((p) => `${p.name} (${pendingDiscards[p.id]})`);
    const logUpdate = appendLog(
      state,
      active,
      discardNames.length > 0
        ? `Tiró 7 (${die1} + ${die2}). Deben descartar: ${discardNames.join(', ')}. Luego se mueve ${getCorsairLabel(state)}.`
        : `Tiró 7 (${die1} + ${die2}). Debe mover ${getCorsairLabel(state)}.`,
      'MOVE_ROBBER',
    );
    return {
      ...state,
      phase: 'MOVE_ROBBER',
      returnPhaseAfterRobber: 'MAIN_ACTION',
      totalRolls: rollId,
      lastRoll: roll,
      pendingStealVictimIds: [],
      pendingDiscards,
      ...logUpdate,
    };
  }

  const producingHexes = state.board.hexes.filter(
    (hex) =>
      hex.numberToken === total &&
      !isHexBlockedByRobber(state, hex.id) &&
      !hex.isHidden &&
      (hex.terrain !== 'desert' || hex.isObsidianIslet),
  );
  const producingHexIds = producingHexes.map((hex) => hex.id);

  let nextPlayers = [...state.players];
  const gainsSummary = new Map<string, number>();
  const pendingIsletChoices: Record<string, number> = {};
  // Astillero cards already paid to each player on this roll, up to SHIPYARD_MAX_BONUS_PER_ROLL
  const shipyardPaid = new Map<string, number>();
  const getYield = (hex: HexTile, building: Building): number => {
    const amount = getProductionYield(state, hex, building);
    const bonus = getShipyardBonus(state.board, hex, building);
    if (bonus === 0) return amount;
    const paid = shipyardPaid.get(building.ownerId) ?? 0;
    const granted = Math.max(0, Math.min(bonus, SHIPYARD_MAX_BONUS_PER_ROLL - paid));
    shipyardPaid.set(building.ownerId, paid + granted);
    return amount - bonus + granted;
  };

  for (const hex of producingHexes) {
    if (hex.terrain === 'desert') {
      for (const vertexId of hex.vertexIds) {
        const building = state.buildings[vertexId];
        if (building) {
          pendingIsletChoices[building.ownerId] =
            (pendingIsletChoices[building.ownerId] ?? 0) + getYield(hex, building);
        }
      }
      continue;
    }
    const resource = hex.terrain;
    for (const vertexId of hex.vertexIds) {
      const building = state.buildings[vertexId];
      if (!building) {
        continue;
      }
      const amount = getYield(hex, building);
      nextPlayers = updatePlayer(nextPlayers, building.ownerId, (player) => ({
        ...player,
        resources: addResource(player.resources, resource, amount),
        stats: {
          ...player.stats,
          resourcesCollected: player.stats.resourcesCollected + amount,
        },
      }));
      gainsSummary.set(
        building.ownerId,
        (gainsSummary.get(building.ownerId) ?? 0) + amount,
      );
    }
  }

  // Tide tokens: +1 tide token to every player who collected 0 resources on this non-7 roll
  nextPlayers = nextPlayers.map((player) => {
    const gained = (gainsSummary.get(player.id) ?? 0) + (pendingIsletChoices[player.id] ?? 0);
    return gained === 0
      ? { ...player, tideTokens: player.tideTokens + 1 }
      : player;
  });

  const roll: DiceRoll = {
    die1,
    die2,
    total,
    rollId,
    producingHexIds,
  };

  const terrainSummary =
    producingHexes.length > 0
      ? producingHexes
          .map((h) => (h.isObsidianIslet ? 'Islote de Obsidiana' : TERRAIN_LABELS[h.terrain]))
          .join(', ')
      : 'sin producción';
  const totalCardsDelivered = Array.from(gainsSummary.values()).reduce(
    (sum, val) => sum + val,
    0,
  );
  const chooserNames = state.players
    .filter((p) => pendingIsletChoices[p.id] !== undefined)
    .map((p) => `${p.name} (${pendingIsletChoices[p.id]})`);
  const nextPhase: GamePhase = chooserNames.length > 0 ? 'CHOOSE_RESOURCE' : 'MAIN_ACTION';
  const summary =
    totalCardsDelivered > 0
      ? `Tiró ${total} (${die1} + ${die2}) en ${terrainSummary}. Se repartieron ${totalCardsDelivered} carta(s).`
      : `Tiró ${total} (${die1} + ${die2}) (${terrainSummary}).`;

  const message =
    chooserNames.length > 0 ? `${summary} Eligen recurso: ${chooserNames.join(', ')}.` : summary;

  const logUpdate = appendLog(state, active, message, nextPhase);

  return {
    ...state,
    players: nextPlayers,
    phase: nextPhase,
    pendingIsletChoices,
    totalRolls: rollId,
    lastRoll: roll,
    ...logUpdate,
  };
}

/**
 * Takes one resource of choice from an Islote de Obsidiana. Any player listed in
 * pendingIsletChoices may act, not only the active one; the turn goes on after the last one.
 */
export function chooseIsletResource(
  state: GameState,
  playerId: string,
  resource: ResourceType,
): GameState {
  if (state.phase !== 'CHOOSE_RESOURCE') {
    throw new Error('Ahora no hay ningún Islote de Obsidiana que cobrar.');
  }
  const pending = getPendingIsletChoices(state);
  const owed = pending[playerId];
  const player = state.players.find((p) => p.id === playerId);
  if (!player || owed === undefined) {
    throw new Error('No tienes ningún recurso por elegir.');
  }
  if (!RESOURCE_TYPES.includes(resource)) {
    throw new Error('Recurso no válido.');
  }
  const { [playerId]: _, ...others } = pending;
  const nextPending = owed > 1 ? { ...others, [playerId]: owed - 1 } : others;
  return {
    ...state,
    players: updatePlayer(state.players, playerId, (p) => ({
      ...p,
      resources: addResource(p.resources, resource, 1),
      stats: {
        ...p.stats,
        resourcesCollected: p.stats.resourcesCollected + 1,
        isletGoods: (p.stats.isletGoods ?? 0) + 1,
      },
    })),
    phase: Object.keys(nextPending).length > 0 ? 'CHOOSE_RESOURCE' : 'MAIN_ACTION',
    pendingIsletChoices: nextPending,
    ...appendLog(state, player, `Eligió 1 ${RESOURCE_LABELS[resource]} en su Islote de Obsidiana.`),
  };
}

/**
 * Discards exactly half (rounded down) of a hand after a 7. Any player listed in
 * pendingDiscards may act, not only the active one.
 */
export function discardResources(
  state: GameState,
  playerId: string,
  discard: ResourceHand,
): GameState {
  if (state.phase !== 'MOVE_ROBBER') {
    throw new Error('Solo se descarta tras sacar un 7.');
  }
  const pending = getPendingDiscards(state);
  const owed = pending[playerId];
  if (owed === undefined) {
    throw new Error('No tienes ningún descarte pendiente.');
  }
  for (const res of RESOURCE_TYPES) {
    if (!Number.isInteger(discard[res]) || discard[res] < 0) {
      throw new Error('Cantidad de descarte inválida.');
    }
  }
  if (getTotalResourceCards(discard) !== owed) {
    throw new Error(`Debes descartar exactamente ${owed} carta(s).`);
  }
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    throw new Error('Jugador no encontrado.');
  }
  if (!canAfford(player.resources, discard)) {
    throw new Error('No tienes esas cartas para descartar.');
  }

  const nextPlayers = updatePlayer(state.players, playerId, (p) => ({
    ...p,
    resources: subtractCost(p.resources, discard),
  }));
  const nextPending: Record<string, number> = { ...pending };
  delete nextPending[playerId];

  const remaining = Object.keys(nextPending).length;
  const logUpdate = appendLog(
    state,
    player,
    remaining > 0
      ? `Descartó ${owed} carta(s) por el 7.`
      : `Descartó ${owed} carta(s). El corsario puede zarpar.`,
  );

  return {
    ...state,
    players: nextPlayers,
    pendingDiscards: nextPending,
    ...logUpdate,
  };
}

function executeSteal(
  state: GameState,
  victimId: string,
  rng: () => number,
  chosenResource?: ResourceType,
): GameState {
  const active = getActivePlayer(state);
  const victim = state.players.find((p) => p.id === victimId);
  if (!victim || victim.id === active.id || areAllies(state, active.id, victim.id)) {
    throw new Error('Víctima inválida para el robo.');
  }

  const cardPool: ResourceType[] = [];
  for (const res of RESOURCE_TYPES) {
    for (let i = 0; i < victim.resources[res]; i++) {
      cardPool.push(res);
    }
  }

  const nextPhase = state.returnPhaseAfterRobber;

  if (cardPool.length === 0) {
    const logUpdate = appendLog(
      state,
      active,
      `${victim.name} no tenía cartas que robar.`,
      nextPhase,
    );
    return {
      ...state,
      phase: nextPhase,
      returnPhaseAfterRobber: 'MAIN_ACTION',
      pendingStealVictimIds: [],
      ...logUpdate,
    };
  }

  let stolenResource: ResourceType;
  let stealMsg: string;

  if (chosenResource !== undefined) {
    if (active.captainId !== 'lookout') {
      throw new Error('Solo El Vigía puede elegir un recurso específico al robar.');
    }
    if (victim.resources[chosenResource] <= 0) {
      throw new Error(`${victim.name} no tiene ${RESOURCE_LABELS[chosenResource]}.`);
    }
    stolenResource = chosenResource;
    stealMsg = `El Vigía robó 1 ${RESOURCE_LABELS[stolenResource]} a ${victim.name}.`;
  } else {
    if (active.captainId === 'lookout') {
      throw new Error('El Vigía debe elegir qué recurso específico robar.');
    }
    const chosenIndex = Math.min(
      cardPool.length - 1,
      Math.floor(rng() * cardPool.length),
    );
    stolenResource = cardPool[chosenIndex];
    stealMsg = `Robó 1 carta aleatoria a ${victim.name}.`;
  }

  let nextPlayers = updatePlayer(state.players, victim.id, (player) => ({
    ...player,
    resources: addResource(player.resources, stolenResource, -1),
  }));
  nextPlayers = updatePlayer(nextPlayers, active.id, (player) => ({
    ...player,
    resources: addResource(player.resources, stolenResource, 1),
    stats: {
      ...player.stats,
      robberSteals: player.stats.robberSteals + 1,
    },
  }));

  const logUpdate = appendLog(state, active, stealMsg, nextPhase);

  return {
    ...state,
    players: nextPlayers,
    phase: nextPhase,
    returnPhaseAfterRobber: 'MAIN_ACTION',
    pendingStealVictimIds: [],
    lastSteal: {
      id: state.nextLogId,
      thiefId: active.id,
      victimId: victim.id,
      resource: stolenResource,
    },
    lastCaptainAbility:
      chosenResource !== undefined
        ? captainEvent(
            state,
            active.id,
            'lookout',
            `Robo dirigido: 1 ${RESOURCE_LABELS[stolenResource]}`,
          )
        : state.lastCaptainAbility,
    ...logUpdate,
  };
}

/** What a 7 or a Vigía moves. */
function getCorsairLabel(state: GameState): string {
  return state.board.isArchipelago ? 'el corsario o el Buque Corsario' : 'el corsario';
}

function assertCorsairCanMove(state: GameState): void {
  if (state.phase !== 'MOVE_ROBBER') {
    throw new Error('El corsario solo puede moverse en la fase MOVE_ROBBER.');
  }
  if (hasPendingDiscards(state)) {
    throw new Error('Esperando a que los jugadores con más de 7 cartas descarten.');
  }
  if (state.pendingStealVictimIds.length > 0) {
    throw new Error('Primero elige a qué rival robar.');
  }
}

export function moveRobber(
  state: GameState,
  targetHexId: string,
  victimId?: string,
  rng: () => number = Math.random,
  chosenResource?: ResourceType,
): GameState {
  assertCorsairCanMove(state);
  if (targetHexId === state.board.robberHexId) {
    throw new Error('Debes mover el corsario a un hexágono distinto al actual.');
  }
  const targetHex = state.board.hexesById[targetHexId];
  if (!targetHex) {
    throw new Error('Hexágono destino no encontrado.');
  }
  if (targetHex.isHidden) {
    throw new Error('El corsario no puede adentrarse en la niebla.');
  }
  if (state.board.isArchipelago && targetHex.isSea) {
    throw new Error('El corsario terrestre no navega: por el agua se mueve el Buque Corsario.');
  }
  if (!getLegalRobberHexIds(state).includes(targetHexId)) {
    throw new Error('Una Fortaleza Costera protege esa loseta del corsario.');
  }

  const movedState: GameState = {
    ...state,
    board: moveRobberOnBoard(state.board, targetHexId),
    ...appendLog(
      state,
      getActivePlayer(state),
      `Movió el corsario a ${describeHex(targetHex)}.`,
    ),
  };
  return resolveRaid(
    movedState,
    getRobberStealVictims(state, targetHexId),
    victimId,
    rng,
    chosenResource,
  );
}

/** The other answer to a 7 or a Vigía: closes a stretch of water and robs a ship beside it. */
export function movePirate(
  state: GameState,
  targetHexId: string,
  victimId?: string,
  rng: () => number = Math.random,
  chosenResource?: ResourceType,
): GameState {
  if (!state.board.isArchipelago) {
    throw new Error('El Buque Corsario solo navega en «Rutas y Corsarios».');
  }
  assertCorsairCanMove(state);
  if (targetHexId === state.board.pirateHexId) {
    throw new Error('Debes mover el Buque Corsario a otras aguas.');
  }
  if (!state.board.hexesById[targetHexId]?.isSea) {
    throw new Error('El Buque Corsario solo puede moverse por el agua.');
  }
  if (isHexFortified(state, targetHexId)) {
    throw new Error('Una Fortaleza Costera protege esas aguas del Buque Corsario.');
  }
  const movedState: GameState = {
    ...state,
    board: { ...state.board, pirateHexId: targetHexId },
    ...appendLog(state, getActivePlayer(state), 'Movió el Buque Corsario a otras aguas.'),
  };
  return resolveRaid(
    movedState,
    getPirateStealVictims(state, targetHexId),
    victimId,
    rng,
    chosenResource,
  );
}

/** Robs a victim of the corsair that has just moved, or waits for the choice of one. */
function resolveRaid(
  movedState: GameState,
  victims: readonly string[],
  victimId: string | undefined,
  rng: () => number,
  chosenResource: ResourceType | undefined,
): GameState {
  const active = getActivePlayer(movedState);
  if (victims.length === 0) {
    return {
      ...movedState,
      phase: movedState.returnPhaseAfterRobber,
      returnPhaseAfterRobber: 'MAIN_ACTION',
      pendingStealVictimIds: [],
    };
  }

  // El Vigía always gets to choose the exact resource (unless already specified)
  if (active.captainId === 'lookout') {
    if (victimId && chosenResource) {
      if (!victims.includes(victimId)) {
        throw new Error('El rival elegido no tiene cartas ni piezas en esa loseta.');
      }
      return executeSteal(movedState, victimId, rng, chosenResource);
    }
    return {
      ...movedState,
      pendingStealVictimIds: victims,
    };
  }

  if (victims.length === 1) {
    return executeSteal(movedState, victims[0], rng);
  }

  if (victimId) {
    if (!victims.includes(victimId)) {
      throw new Error('El rival elegido no tiene cartas ni piezas en esa loseta.');
    }
    return executeSteal(movedState, victimId, rng);
  }

  return {
    ...movedState,
    pendingStealVictimIds: victims,
  };
}

export function stealFromVictim(
  state: GameState,
  victimId: string,
  rng: () => number = Math.random,
  chosenResource?: ResourceType,
): GameState {
  if (state.phase !== 'MOVE_ROBBER' || state.pendingStealVictimIds.length === 0) {
    throw new Error('No hay ningún robo pendiente en este momento.');
  }
  if (!state.pendingStealVictimIds.includes(victimId)) {
    throw new Error('El jugador seleccionado no es un objetivo válido para el robo.');
  }
  return executeSteal(state, victimId, rng, chosenResource);
}

/** Cost of the next road and whether it spends the ability of La Cartógrafa. */
function getRoadPayment(
  state: GameState,
  player: PlayerState,
  waivedResource?: 'wood' | 'brick',
): { readonly cost: ResourceCost; readonly usesCartographer: boolean } {
  const cost = getRoadCost(state, player.id);
  if (player.captainId !== 'cartographer' || player.captainRoadDiscountUsed) {
    return { cost, usesCartographer: false };
  }
  const { wood, brick } = player.resources;
  if (!cost.wood) {
    const paysWithWood = brick === 0 || (waivedResource === 'brick' && wood > 0);
    return paysWithWood
      ? { cost: { wood: 1 }, usesCartographer: true }
      : { cost, usesCartographer: false };
  }
  const waived =
    waivedResource ??
    (wood === 0 ? 'wood' : brick === 0 ? 'brick' : wood < brick ? 'wood' : 'brick');
  return { cost: waived === 'wood' ? { brick: 1 } : { wood: 1 }, usesCartographer: true };
}

export function buildRoad(
  state: GameState,
  edgeId: string,
  waivedResource?: 'wood' | 'brick',
): GameState {
  if (!isBuildPhase(state.phase)) {
    throw new Error('Ahora no puedes construir rutas.');
  }
  const active = getActivePlayer(state);
  if (getPlayerPieceCounts(state, active.id).roadsLeft === 0) {
    throw new Error(`Ya usaste tus ${MAX_ROADS_PER_PLAYER} rutas.`);
  }
  const isFree = state.freeRoadsRemaining > 0;
  const payment = getRoadPayment(state, active, waivedResource);
  const usesCartographerDiscount = !isFree && payment.usesCartographer;
  if (!isFree && !canAfford(active.resources, payment.cost)) {
    throw new Error(
      usesCartographerDiscount
        ? 'Recursos insuficientes para trazar tu ruta con descuento.'
        : 'Recursos insuficientes para trazar una ruta marítima.',
    );
  }

  if (!canPlaceRoad(state, edgeId, active.id)) {
    throw new Error('La ruta debe estar libre y conectada a tu red.');
  }

  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    resources: isFree ? player.resources : subtractCost(player.resources, payment.cost),
    captainRoadDiscountUsed: player.captainRoadDiscountUsed || usesCartographerDiscount,
    stats: {
      ...player.stats,
      roadsBuilt: player.stats.roadsBuilt + 1,
    },
  }));

  const logUpdate = appendLog(
    state,
    active,
    isFree
      ? 'Trazó una Ruta Marítima gratuita.'
      : usesCartographerDiscount
        ? 'Trazó su primera Ruta Marítima con habilidad de La Cartógrafa (-1).'
        : 'Trazó una Ruta Marítima.',
  );

  const rawNext: GameState = {
    ...state,
    players: nextPlayers,
    roads: { ...state.roads, [edgeId]: active.id },
    freeRoadsRemaining: isFree ? Math.max(0, state.freeRoadsRemaining - 1) : 0,
    lastCaptainAbility: usesCartographerDiscount
      ? captainEvent(state, active.id, 'cartographer', 'Ruta con descuento (-1 recurso)')
      : state.lastCaptainAbility,
    ...logUpdate,
  };

  const explored = discoverHexes(
    dropUnusableFreeRoutes(rawNext),
    active.id,
    state.board.edgesById[edgeId].adjacentHexIds,
  );
  return applyVictoryCheck(updateLongestRoadAward(explored));
}

/** Free routes may be roads or ships; without room for either, they are lost. */
function dropUnusableFreeRoutes(state: GameState): GameState {
  return state.freeRoadsRemaining > 0 &&
    getLegalRoadEdges(state, false).length === 0 &&
    getLegalShipEdges(state, false).length === 0
    ? { ...state, freeRoadsRemaining: 0 }
    : state;
}

/**
 * «Rutas y Corsarios»: launches a ship on a water edge next to a port, a citadel or another
 * ship of the player. A free route of Construcción de Rutas pays for it too.
 */
export function buildShip(state: GameState, edgeId: string): GameState {
  if (!state.board.isArchipelago) {
    throw new Error('Los navíos solo navegan en «Rutas y Corsarios».');
  }
  if (!isBuildPhase(state.phase)) {
    throw new Error('Ahora no puedes botar navíos.');
  }
  const active = getActivePlayer(state);
  if (getPlayerPieceCounts(state, active.id).shipsLeft === 0) {
    throw new Error(`Ya usaste tus ${MAX_SHIPS_PER_PLAYER} navíos.`);
  }
  const isFree = state.freeRoadsRemaining > 0;
  const cost = getShipCost(state, active.id);
  if (!isFree && !canAfford(active.resources, cost)) {
    throw new Error('Recursos insuficientes para botar un navío.');
  }
  if (isEdgeBlockedByPirate(state, edgeId)) {
    throw new Error('El Buque Corsario bloquea esas aguas.');
  }
  if (!canPlaceShip(state, edgeId, active.id)) {
    throw new Error('El navío debe ir en agua libre, junto a una aldea, una ciudadela u otro navío tuyos.');
  }

  const launched: GameState = {
    ...state,
    players: updatePlayer(state.players, active.id, (player) => ({
      ...player,
      resources: isFree ? player.resources : subtractCost(player.resources, cost),
      stats: { ...player.stats, shipsBuilt: (player.stats.shipsBuilt ?? 0) + 1 },
    })),
    ships: { ...getShips(state), [edgeId]: active.id },
    freeRoadsRemaining: isFree ? state.freeRoadsRemaining - 1 : 0,
    ...appendLog(state, active, isFree ? 'Botó un Navío gratuito.' : 'Botó un Navío.'),
  };
  return applyVictoryCheck(updateLongestRoadAward(dropUnusableFreeRoutes(launched)));
}

export function buildSettlement(state: GameState, vertexId: string): GameState {
  if (!isBuildPhase(state.phase)) {
    throw new Error('Ahora no puedes fundar aldeas.');
  }
  const active = getActivePlayer(state);
  if (!canAfford(active.resources, SETTLEMENT_COST)) {
    throw new Error('Recursos insuficientes para fundar una aldea.');
  }
  if (getPlayerPieceCounts(state, active.id).settlementsLeft === 0) {
    throw new Error(`Ya tienes ${MAX_SETTLEMENTS_PER_PLAYER} aldeas en el tablero; amplía una a Ciudadela.`);
  }
  if (!checkDistanceRule(state.board, state.buildings, vertexId)) {
    throw new Error('El vértice debe estar libre y respetar la distancia mínima.');
  }
  const isSmuggled = !isVertexOnPlayerRoutes(state, vertexId, active.id);
  if (isSmuggled && !canSmuggle(state, active.id)) {
    throw new Error('La aldea debe conectarse a una de tus rutas.');
  }

  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    ...(isSmuggled ? { villagesSmuggled: (player.villagesSmuggled ?? 0) + 1 } : {}),
    resources: subtractCost(player.resources, SETTLEMENT_COST),
    victoryPoints: player.victoryPoints + 1,
    stats: {
      ...player.stats,
      settlementsBuilt: player.stats.settlementsBuilt + 1,
    },
  }));

  const logUpdate = appendLog(
    state,
    active,
    isSmuggled
      ? `Fundó una Aldea de contrabando desde su ${ENCLAVES.smugglers.name}, sin ruta que llegue (+1 PV).`
      : 'Fundó una Aldea (+1 PV).',
  );

  const withBuilding: GameState = {
    ...state,
    players: nextPlayers,
    buildings: {
      ...state.buildings,
      [vertexId]: { ownerId: active.id, type: 'settlement' },
    },
    ...logUpdate,
  };

  // Building a settlement on an opponent's road can break Longest Road and shift the award!
  const explored = discoverHexes(
    withBuilding,
    active.id,
    state.board.verticesById[vertexId].adjacentHexIds,
  );
  return applyVictoryCheck(updateLongestRoadAward(explored));
}

/** Upgrades a port. «Islas de Obsidiana» requires choosing its enclave; the classic rules have none. */
export function buildCity(
  state: GameState,
  vertexId: string,
  enclave?: EnclaveType,
): GameState {
  if (!isBuildPhase(state.phase)) {
    throw new Error('Ahora no puedes ampliar a ciudadela.');
  }
  if (!hasObsidianRules(state)) {
    if (enclave !== undefined) {
      throw new Error('En «Travesía Clásica» las ciudadelas no se especializan.');
    }
  } else if (enclave === undefined || !ENCLAVE_TYPES.includes(enclave)) {
    throw new Error('Elige entre Lonja Mercante, Fortaleza Costera, Astillero y Guarida de Contrabandistas.');
  }
  const active = getActivePlayer(state);
  const usesForgerDiscount =
    active.captainId === 'forger' && !active.captainCityDiscountUsed;
  const effectiveCost = getEffectiveCityCost(active);

  if (!canAfford(active.resources, effectiveCost)) {
    throw new Error('Recursos insuficientes para erigir una ciudadela.');
  }
  if (getPlayerPieceCounts(state, active.id).citiesLeft === 0) {
    throw new Error(`Ya erigiste tus ${MAX_CITIES_PER_PLAYER} ciudadelas.`);
  }
  const existing = state.buildings[vertexId];
  if (!existing || existing.ownerId !== active.id || existing.type !== 'settlement') {
    throw new Error('Solo puedes ampliar una de tus propias aldeas.');
  }

  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    resources: subtractCost(player.resources, effectiveCost),
    captainCityDiscountUsed: player.captainCityDiscountUsed || usesForgerDiscount,
    victoryPoints: player.victoryPoints + 1,
    stats: {
      ...player.stats,
      citiesBuilt: player.stats.citiesBuilt + 1,
    },
  }));

  const logUpdate = appendLog(
    state,
    active,
    usesForgerDiscount
      ? `Erigió ${enclave ? ENCLAVES[enclave].withArticle : 'Ciudadela'} con habilidad de El Forjador (-1 Obsidiana, +1 PV).`
      : `Amplió una Aldea a ${enclave ? ENCLAVES[enclave].name : 'Ciudadela'} (+1 PV).`,
  );

  return applyVictoryCheck({
    ...state,
    players: nextPlayers,
    buildings: {
      ...state.buildings,
      [vertexId]: { ownerId: active.id, type: 'city', ...(enclave ? { enclave } : {}) },
    },
    lastCaptainAbility: usesForgerDiscount
      ? captainEvent(state, active.id, 'forger', 'Ciudadela con -1 Obsidiana')
      : state.lastCaptainAbility,
    ...logUpdate,
  });
}

export function buyManeuverCard(state: GameState): GameState {
  if (!isBuildPhase(state.phase)) {
    throw new Error('Ahora no puedes comprar cartas de maniobra.');
  }
  if (state.maneuverDeck.length === 0) {
    throw new Error('No quedan cartas en el mazo de maniobras.');
  }
  const active = getActivePlayer(state);
  if (!canAfford(active.resources, MANEUVER_COST)) {
    throw new Error('Recursos insuficientes para comprar una Carta de Maniobra.');
  }

  const [drawnType, ...restDeck] = state.maneuverDeck;
  const cardIndex = 25 - restDeck.length;
  const newCard: ManeuverCard = {
    id: `mc:${state.turnSequence}:${cardIndex}`,
    type: drawnType,
    boughtOnTurn: state.turnSequence,
    played: false,
  };

  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    resources: subtractCost(player.resources, MANEUVER_COST),
    maneuverCards: [...player.maneuverCards, newCard],
    stats: {
      ...player.stats,
      maneuversBought: player.stats.maneuversBought + 1,
    },
  }));

  const logUpdate = appendLog(state, active, BOUGHT_MANEUVER_LOG);

  return applyVictoryCheck({
    ...state,
    players: nextPlayers,
    maneuverDeck: restDeck,
    ...logUpdate,
  });
}

export function playManeuverCard(
  state: GameState,
  cardId: string,
  options: PlayManeuverOptions = {},
): GameState {
  const card = getActivePlayer(state).maneuverCards.find((c) => c.id === cardId);
  const next = resolveManeuverCard(state, cardId, options);
  if (!card || card.boughtOnTurn < state.turnSequence) {
    return next;
  }
  // Only El Astrónomo gets here: anyone else has to wait for the next turn.
  return {
    ...next,
    lastCaptainAbility: captainEvent(
      state,
      getActivePlayer(state).id,
      'astronomer',
      'Carta jugada al momento de comprarla',
    ),
  };
}

function resolveManeuverCard(
  state: GameState,
  cardId: string,
  options: PlayManeuverOptions,
): GameState {
  if (state.phase !== 'MAIN_ACTION' && state.phase !== 'ROLL_DICE') {
    throw new Error('No puedes jugar cartas de maniobra en esta fase.');
  }
  if (state.maneuverPlayedThisTurn) {
    throw new Error('Solo puedes jugar una Carta de Maniobra por turno.');
  }

  const active = getActivePlayer(state);
  const card = active.maneuverCards.find((c) => c.id === cardId);
  if (!card) {
    throw new Error('Carta de maniobra no encontrada en tu mano.');
  }
  if (card.played) {
    throw new Error('Esta carta de maniobra ya fue jugada.');
  }
  if (card.type === 'victory_point') {
    throw new Error('Las cartas de Punto de Victoria permanecen ocultas y suman automáticamente.');
  }
  if (card.boughtOnTurn >= state.turnSequence && active.captainId !== 'astronomer') {
    throw new Error('No puedes jugar una carta de maniobra en el mismo turno en que la compras.');
  }
  if (state.phase === 'ROLL_DICE' && card.type !== 'knight') {
    throw new Error('Antes de tirar los dados solo puedes jugar una carta de Vigía.');
  }

  const markPlayed = (player: PlayerState): PlayerState => ({
    ...player,
    maneuverCards: player.maneuverCards.map((c) =>
      c.id === cardId ? { ...c, played: true } : c,
    ),
    stats: {
      ...player.stats,
      maneuversPlayed: player.stats.maneuversPlayed + 1,
    },
  });

  if (card.type === 'knight') {
    const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
      ...markPlayed(player),
      knightsPlayed: player.knightsPlayed + 1,
    }));
    const returnPhase = state.phase === 'ROLL_DICE' ? 'ROLL_DICE' : 'MAIN_ACTION';
    const logUpdate = appendLog(
      state,
      active,
      `Jugó ${MANEUVER_LABELS.knight}. Debe mover ${getCorsairLabel(state)}.`,
      'MOVE_ROBBER',
    );
    const afterKnight = updateLargestArmyAward({
      ...state,
      players: nextPlayers,
      phase: 'MOVE_ROBBER',
      returnPhaseAfterRobber: returnPhase,
      maneuverPlayedThisTurn: true,
      pendingStealVictimIds: [],
      ...logUpdate,
    });
    return applyVictoryCheck(afterKnight);
  }

  if (card.type === 'road_building') {
    // Without anywhere to lay a route the card would be wasted: it stays in the hand
    const freeSlots = getRoadBuildingSlots(state);
    if (freeSlots === 0) {
      throw new Error('No tienes dónde trazar rutas gratis: guarda la carta para más adelante.');
    }
    const nextPlayers = updatePlayer(state.players, active.id, markPlayed);
    const tempState: GameState = {
      ...state,
      players: nextPlayers,
      maneuverPlayedThisTurn: true,
    };
    const logUpdate = appendLog(
      tempState,
      active,
      `Jugó ${MANEUVER_LABELS.road_building} (${freeSlots} ruta(s) gratis).`,
    );
    return {
      ...tempState,
      freeRoadsRemaining: freeSlots,
      ...logUpdate,
    };
  }

  if (card.type === 'year_of_plenty') {
    if (!options.resources || options.resources.length !== 2) {
      throw new Error('Debes elegir 2 recursos para Abundancia.');
    }
    const [resA, resB] = options.resources;
    const nextPlayers = updatePlayer(state.players, active.id, (player) => {
      const base = markPlayed(player);
      const nextHand = addResource(addResource(base.resources, resA, 1), resB, 1);
      return {
        ...base,
        resources: nextHand,
        stats: {
          ...base.stats,
          resourcesCollected: base.stats.resourcesCollected + 2,
        },
      };
    });
    const logUpdate = appendLog(
      state,
      active,
      `Jugó ${MANEUVER_LABELS.year_of_plenty}: obtuvo ${RESOURCE_LABELS[resA]} y ${RESOURCE_LABELS[resB]}.`,
    );
    return {
      ...state,
      players: nextPlayers,
      maneuverPlayedThisTurn: true,
      ...logUpdate,
    };
  }

  if (card.type === 'living_tide') {
    // Without a coastal Aldea or Ciudadela the card would give nothing: it stays in the hand
    const tokens = getLivingTideTokens(state, active.id);
    if (tokens === 0) {
      throw new Error('No tienes aldeas ni ciudadelas en la costa: guarda la carta para más adelante.');
    }
    const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
      ...markPlayed(player),
      tideTokens: player.tideTokens + tokens,
    }));
    const logUpdate = appendLog(
      state,
      active,
      `Jugó ${MANEUVER_LABELS.living_tide}: ${tokens} Ficha(s) de Marea por sus aldeas y ciudadelas en la costa.`,
    );
    return { ...state, players: nextPlayers, maneuverPlayedThisTurn: true, ...logUpdate };
  }

  if (card.type === 'obsidian_vein') {
    const volcanoes = getObsidianVeinHexIds(state, active.id);
    if (volcanoes.length === 0) {
      throw new Error('No tienes ningún volcán que pueda producir: guarda la carta para más adelante.');
    }
    if (!options.hexId || !volcanoes.includes(options.hexId)) {
      throw new Error('Elige un volcán con una aldea o ciudadela tuya que no bloquee el corsario.');
    }
    const hex = state.board.hexesById[options.hexId];
    const amount = getObsidianVeinYield(state, active.id, hex.id);
    const nextPlayers = updatePlayer(state.players, active.id, (player) => {
      const base = markPlayed(player);
      return {
        ...base,
        resources: addResource(base.resources, 'ore', amount),
        stats: { ...base.stats, resourcesCollected: base.stats.resourcesCollected + amount },
      };
    });
    const logUpdate = appendLog(
      state,
      active,
      `Jugó ${MANEUVER_LABELS.obsidian_vein} en el volcán del ${hex.numberToken ?? '–'}: obtuvo ${amount} ${RESOURCE_LABELS.ore}.`,
    );
    return { ...state, players: nextPlayers, maneuverPlayedThisTurn: true, ...logUpdate };
  }

  // Monopoly: allies keep their cards
  if (!options.resource) {
    throw new Error('Debes elegir 1 recurso para Monopolio.');
  }
  const targetRes = options.resource;
  let totalStolen = 0;

  let nextPlayers = state.players.map((player) => {
    if (player.id === active.id) {
      return markPlayed(player);
    }
    const amount = player.resources[targetRes];
    if (amount <= 0 || areAllies(state, active.id, player.id)) {
      return player;
    }
    totalStolen += amount;
    return {
      ...player,
      resources: addResource(player.resources, targetRes, -amount),
    };
  });

  if (totalStolen > 0) {
    nextPlayers = updatePlayer(nextPlayers, active.id, (player) => ({
      ...player,
      resources: addResource(player.resources, targetRes, totalStolen),
      stats: {
        ...player.stats,
        resourcesCollected: player.stats.resourcesCollected + totalStolen,
      },
    }));
  }

  const logUpdate = appendLog(
    state,
    active,
    `Jugó ${MANEUVER_LABELS.monopoly} sobre ${RESOURCE_LABELS[targetRes]} (recibió ${totalStolen}).`,
  );

  return {
    ...state,
    players: nextPlayers,
    maneuverPlayedThisTurn: true,
    ...logUpdate,
  };
}

export function tradeWithBank(
  state: GameState,
  giveResource: ResourceType,
  receiveResource: ResourceType,
): GameState {
  if (state.phase !== 'MAIN_ACTION') {
    throw new Error('Solo puedes comerciar con la banca en MAIN_ACTION.');
  }
  if (giveResource === receiveResource) {
    throw new Error('Debes elegir un recurso distinto para recibir.');
  }
  const active = getActivePlayer(state);
  const { ratio, base, usesDeal } = getTradeTerms(state, active.id, giveResource);
  if (active.resources[giveResource] < ratio) {
    throw new Error(
      `Necesitas ${ratio} de ${RESOURCE_LABELS[giveResource]} para el cambio ${ratio}:1.`,
    );
  }

  // A dock only counts when it beats what the player would get anyway: El Mercader has his deal
  const usualRate =
    active.captainId === 'merchant' && !isCaptainDealSpent(state, active) ? MERCHANT_BANK_RATIO : BANK_TRADE_RATIO;
  const usedPort = base < usualRate;
  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    ...(usesDeal
      ? {
          captainUsedOnTurn: state.turnSequence,
          captainUsesOnTurn: getCaptainUsesThisTurn(state, player) + 1,
        }
      : {}),
    resources: addResource(
      addResource(player.resources, giveResource, -ratio),
      receiveResource,
      1,
    ),
    stats: {
      ...player.stats,
      tradesMade: player.stats.tradesMade + 1,
      portTradesMade: (player.stats.portTradesMade ?? 0) + (usedPort ? 1 : 0),
    },
  }));

  const logUpdate = appendLog(
    state,
    active,
    `Intercambió ${ratio} ${RESOURCE_LABELS[giveResource]} por 1 ${RESOURCE_LABELS[receiveResource]} (${ratio}:1).`,
  );
  return {
    ...state,
    players: nextPlayers,
    lastCaptainAbility: usesDeal === 'merchant'
      ? captainEvent(state, active.id, 'merchant', `Cambio ${ratio}:1 del Mercader`)
      : usesDeal === 'dock'
        ? captainEvent(state, active.id, 'shipowner', `Cambio ${ratio}:1 en sus puertos`)
        : state.lastCaptainAbility,
    ...logUpdate,
  };
}

export function redeemTideTokens(
  state: GameState,
  receiveResource: ResourceType,
): GameState {
  if (state.phase !== 'MAIN_ACTION') {
    throw new Error('Solo puedes canjear Fichas de Marea en MAIN_ACTION.');
  }
  const active = getActivePlayer(state);
  if (active.tideTokens < TIDE_TRADE_COST) {
    throw new Error(`Necesitas ${TIDE_TRADE_COST} Fichas de Marea para canjear un recurso.`);
  }

  const nextPlayers = updatePlayer(state.players, active.id, (player) => ({
    ...player,
    tideTokens: player.tideTokens - TIDE_TRADE_COST,
    resources: addResource(player.resources, receiveResource, 1),
    stats: {
      ...player.stats,
      tideTradesMade: player.stats.tideTradesMade + 1,
      resourcesCollected: player.stats.resourcesCollected + 1,
    },
  }));

  const logUpdate = appendLog(
    state,
    active,
    `Canjeó ${TIDE_TRADE_COST} Fichas de Marea por 1 ${RESOURCE_LABELS[receiveResource]}.`,
  );

  return {
    ...state,
    players: nextPlayers,
    ...logUpdate,
  };
}

/** Rivals always exchange something for something; allies can also give or ask for free. */
function validateTradeHands(
  offering: ResourceHand,
  requesting: ResourceHand,
  isBetweenAllies: boolean,
): void {
  const given = getTotalResourceCards(offering);
  const asked = getTotalResourceCards(requesting);
  if (isBetweenAllies && given <= 0 && asked <= 0) {
    throw new Error('Elige al menos 1 carta que ceder o pedir.');
  }
  if (!isBetweenAllies && given <= 0) {
    throw new Error('Debes ofrecer al menos 1 recurso.');
  }
  if (!isBetweenAllies && asked <= 0) {
    throw new Error('Debes pedir al menos 1 recurso.');
  }
  for (const res of RESOURCE_TYPES) {
    // Hands arrive from the network: a negative amount would create cards.
    if (
      !Number.isInteger(offering[res]) ||
      !Number.isInteger(requesting[res]) ||
      offering[res] < 0 ||
      requesting[res] < 0
    ) {
      throw new Error('Cantidad de intercambio inválida.');
    }
    if (offering[res] > 0 && requesting[res] > 0) {
      throw new Error('No puedes ofrecer y pedir el mismo recurso simultáneamente.');
    }
  }
}

function formatHandSummary(hand: ResourceHand): string {
  return (
    RESOURCE_TYPES.filter((res) => hand[res] > 0)
      .map((res) => `${hand[res]} ${RESOURCE_LABELS[res]}`)
      .join(' + ') || 'nada'
  );
}

/** Closes a deal between two players: `given` goes from the first to the second, `taken` back. */
function exchangeCards(
  players: readonly PlayerState[],
  giverId: string,
  receiverId: string,
  given: ResourceHand,
  taken: ResourceHand,
): PlayerState[] {
  const move = (player: PlayerState, gains: ResourceHand, losses: ResourceHand): PlayerState => ({
    ...player,
    resources: RESOURCE_TYPES.reduce(
      (hand, res) => addResource(hand, res, gains[res] - losses[res]),
      player.resources,
    ),
    stats: {
      ...player.stats,
      tradesMade: player.stats.tradesMade + 1,
      playerTradesMade: (player.stats.playerTradesMade ?? 0) + 1,
    },
  });
  const paid = updatePlayer(players, giverId, (p) => move(p, taken, given));
  return updatePlayer(paid, receiverId, (p) => move(p, given, taken));
}

/** A gift between allies: the receiver has nothing to lose, so there is nothing to answer. */
function giveCards(
  state: GameState,
  giver: PlayerState,
  receiverId: string,
  cards: ResourceHand,
): GameState {
  const receiver = state.players.find((p) => p.id === receiverId)!;
  return {
    ...state,
    players: exchangeCards(state.players, giver.id, receiverId, cards, createEmptyHand()),
    activeTradeOffer: null,
    lastGift: { id: state.nextLogId, fromPlayerId: giver.id, toPlayerId: receiverId, cards },
    ...appendLog(state, giver, `Cedió ${formatHandSummary(cards)} a ${receiver.name}.`),
  };
}

/**
 * The player on turn offers a deal. To an ally it may also be a request for nothing in
 * return, or a gift, which is handed over at once instead of waiting for an answer.
 */
export function proposePlayerTrade(
  state: GameState,
  fromPlayerId: string,
  offering: ResourceHand,
  requesting: ResourceHand,
  toPlayerId: string | null = null,
): GameState {
  if (state.phase !== 'MAIN_ACTION') {
    throw new Error('Solo puedes proponer intercambios entre jugadores en MAIN_ACTION.');
  }
  if (state.activeTradeOffer !== null) {
    throw new Error('Ya hay una oferta de intercambio activa.');
  }
  const active = getActivePlayer(state);
  if (active.id !== fromPlayerId) {
    throw new Error('Solo el jugador en turno puede iniciar una oferta de intercambio.');
  }
  if (toPlayerId !== null) {
    const target = state.players.find((p) => p.id === toPlayerId);
    if (!target || target.id === fromPlayerId) {
      throw new Error('Jugador destinatario inválido.');
    }
  }
  const isToAlly = toPlayerId !== null && areAllies(state, fromPlayerId, toPlayerId);
  validateTradeHands(offering, requesting, isToAlly);
  if (!canAfford(active.resources, offering)) {
    throw new Error('No tienes suficientes cartas para ofrecer ese intercambio.');
  }
  if (isToAlly && getTotalResourceCards(requesting) === 0) {
    return giveCards(state, active, toPlayerId, offering);
  }

  const offer: TradeOffer = {
    id: `tr:${state.nextTradeId}`,
    fromPlayerId,
    toPlayerId,
    offering,
    requesting,
    rejectedByPlayerIds: [],
    isCounter: false,
    turnOwnerId: active.id,
  };

  const targetName = toPlayerId
    ? state.players.find((p) => p.id === toPlayerId)?.name ?? 'un rival'
    : 'todos los rivales';
  const logUpdate = appendLog(
    state,
    active,
    `Propuso intercambio a ${targetName}: ofrece ${formatHandSummary(offering)} por ${formatHandSummary(requesting)}.`,
  );

  return {
    ...state,
    activeTradeOffer: offer,
    nextTradeId: state.nextTradeId + 1,
    ...logUpdate,
  };
}

export function acceptPlayerTrade(
  state: GameState,
  responderId: string,
): GameState {
  if (state.phase !== 'MAIN_ACTION' || !state.activeTradeOffer) {
    throw new Error('No hay ninguna oferta de intercambio activa para aceptar.');
  }
  const offer = state.activeTradeOffer;
  if (responderId === offer.fromPlayerId) {
    throw new Error('No puedes aceptar tu propia oferta.');
  }
  if (offer.toPlayerId !== null && offer.toPlayerId !== responderId) {
    throw new Error('Esta oferta está dirigida a otro jugador.');
  }
  if (offer.rejectedByPlayerIds.includes(responderId)) {
    throw new Error('Ya habías rechazado esta oferta.');
  }

  const proposer = state.players.find((p) => p.id === offer.fromPlayerId);
  const responder = state.players.find((p) => p.id === responderId);
  if (!proposer || !responder) {
    throw new Error('Jugador de intercambio no encontrado.');
  }
  if (!canAfford(proposer.resources, offer.offering)) {
    throw new Error(`${proposer.name} ya no dispone de los recursos ofrecidos.`);
  }
  if (!canAfford(responder.resources, offer.requesting)) {
    throw new Error(`${responder.name} no dispone de los recursos solicitados.`);
  }

  const nextPlayers = exchangeCards(
    state.players,
    proposer.id,
    responder.id,
    offer.offering,
    offer.requesting,
  );

  const logUpdate = appendLog(
    state,
    responder,
    `Aceptó el intercambio con ${proposer.name} (${formatHandSummary(offer.offering)} ↔ ${formatHandSummary(offer.requesting)}).`,
  );

  return {
    ...state,
    players: nextPlayers,
    activeTradeOffer: null,
    ...logUpdate,
  };
}

/**
 * A rival agrees to the active offer. An offer open to the whole table only records the
 * rival as willing, so the proposer can choose a partner with `confirmPlayerTrade`.
 * Targeted offers and counteroffers already have a single partner and close at once.
 */
export function agreeToPlayerTrade(
  state: GameState,
  responderId: string,
): GameState {
  const offer = state.activeTradeOffer;
  if (!offer || offer.toPlayerId !== null) {
    return acceptPlayerTrade(state, responderId);
  }
  const accepted = offer.acceptedByPlayerIds ?? [];
  if (accepted.includes(responderId)) {
    return state;
  }
  // Same checks as closing the deal; the resulting exchange is discarded.
  acceptPlayerTrade(state, responderId);
  const responder = state.players.find((p) => p.id === responderId)!;
  return {
    ...state,
    activeTradeOffer: { ...offer, acceptedByPlayerIds: [...accepted, responderId] },
    ...appendLog(state, responder, 'Está dispuesto a cerrar el intercambio.'),
  };
}

/** The proposer closes an open offer with one of the rivals who agreed to it. */
export function confirmPlayerTrade(
  state: GameState,
  proposerId: string,
  partnerId: string,
): GameState {
  const offer = state.activeTradeOffer;
  if (!offer) {
    throw new Error('No hay ninguna oferta de intercambio activa.');
  }
  if (offer.fromPlayerId !== proposerId) {
    throw new Error('Solo quien propuso la oferta puede cerrar el trato.');
  }
  if (!offer.acceptedByPlayerIds?.includes(partnerId)) {
    throw new Error('Ese jugador no ha aceptado la oferta.');
  }
  return acceptPlayerTrade(state, partnerId);
}

export function rejectPlayerTrade(
  state: GameState,
  responderId: string,
): GameState {
  if (state.phase !== 'MAIN_ACTION' || !state.activeTradeOffer) {
    throw new Error('No hay ninguna oferta de intercambio activa.');
  }
  const offer = state.activeTradeOffer;

  // Proposer cancels / withdraws their own open offer
  if (responderId === offer.fromPlayerId) {
    const proposer = state.players.find((p) => p.id === responderId);
    const logUpdate = proposer
      ? appendLog(state, proposer, 'Retiró su oferta de intercambio.')
      : { logs: state.logs, nextLogId: state.nextLogId };
    return {
      ...state,
      activeTradeOffer: null,
      ...logUpdate,
    };
  }

  if (offer.toPlayerId !== null && offer.toPlayerId !== responderId) {
    throw new Error('Esta oferta no estaba dirigida a ti.');
  }
  const responder = state.players.find((p) => p.id === responderId);
  if (!responder) {
    throw new Error('Jugador no encontrado.');
  }
  if (offer.rejectedByPlayerIds.includes(responderId)) {
    return state;
  }

  const nextRejected = [...offer.rejectedByPlayerIds, responderId];
  const eligibleRivals =
    offer.toPlayerId !== null
      ? [offer.toPlayerId]
      : state.players
          .filter((p) => p.id !== offer.fromPlayerId)
          .map((p) => p.id);

  const allRejected = eligibleRivals.every((id) => nextRejected.includes(id));

  const logUpdate = appendLog(
    state,
    responder,
    allRejected
      ? 'Rechazó el intercambio (oferta cerrada).'
      : 'Rechazó la oferta de intercambio.',
  );

  return {
    ...state,
    activeTradeOffer: allRejected
      ? null
      : {
          ...offer,
          rejectedByPlayerIds: nextRejected,
          ...(offer.acceptedByPlayerIds
            ? { acceptedByPlayerIds: offer.acceptedByPlayerIds.filter((id) => id !== responderId) }
            : {}),
        },
    ...logUpdate,
  };
}

export function counterPlayerTrade(
  state: GameState,
  counterPlayerId: string,
  offering: ResourceHand,
  requesting: ResourceHand,
): GameState {
  if (state.phase !== 'MAIN_ACTION' || !state.activeTradeOffer) {
    throw new Error('No hay ninguna oferta activa para contraofertar.');
  }
  const prevOffer = state.activeTradeOffer;
  if (counterPlayerId === prevOffer.fromPlayerId) {
    throw new Error('No puedes contraofertar tu propia oferta.');
  }
  if (prevOffer.toPlayerId !== null && prevOffer.toPlayerId !== counterPlayerId) {
    throw new Error('Solo el destinatario puede contraofertar esta oferta.');
  }
  // A counteroffer replaces the offer, which would discard the deals already agreed.
  if (prevOffer.acceptedByPlayerIds?.length) {
    throw new Error('Ya hay quien acepta esta oferta: acéptala o recházala.');
  }

  const counterPlayer = state.players.find((p) => p.id === counterPlayerId);
  if (!counterPlayer) {
    throw new Error('Jugador no encontrado.');
  }
  const isToAlly = areAllies(state, counterPlayerId, prevOffer.fromPlayerId);
  validateTradeHands(offering, requesting, isToAlly);
  if (!canAfford(counterPlayer.resources, offering)) {
    throw new Error('No tienes suficientes cartas para esa contraoferta.');
  }
  if (isToAlly && getTotalResourceCards(requesting) === 0) {
    return giveCards(state, counterPlayer, prevOffer.fromPlayerId, offering);
  }

  const nextOffer: TradeOffer = {
    id: `tr:${state.nextTradeId}`,
    fromPlayerId: counterPlayerId,
    toPlayerId: prevOffer.fromPlayerId,
    offering,
    requesting,
    rejectedByPlayerIds: [],
    isCounter: true,
    turnOwnerId: prevOffer.turnOwnerId,
  };

  const target = state.players.find((p) => p.id === prevOffer.fromPlayerId);
  const logUpdate = appendLog(
    state,
    counterPlayer,
    `Contraofertó a ${target?.name ?? 'rival'}: ofrece ${formatHandSummary(offering)} por ${formatHandSummary(requesting)}.`,
  );

  return {
    ...state,
    activeTradeOffer: nextOffer,
    nextTradeId: state.nextTradeId + 1,
    ...logUpdate,
  };
}

export function applyPlayerTradeAction(
  state: GameState,
  action: PlayerTradeAction,
): GameState {
  switch (action.type) {
    case TRADE_ACTION_TYPES.PROPOSE:
      return proposePlayerTrade(
        state,
        action.playerId,
        action.offering,
        action.requesting,
        action.toPlayerId,
      );
    case TRADE_ACTION_TYPES.ACCEPT:
      return acceptPlayerTrade(state, action.playerId);
    case TRADE_ACTION_TYPES.REJECT:
      return rejectPlayerTrade(state, action.playerId);
    case TRADE_ACTION_TYPES.CONFIRM:
      return confirmPlayerTrade(state, action.playerId, action.withPlayerId);
    case TRADE_ACTION_TYPES.COUNTER:
      return counterPlayerTrade(
        state,
        action.playerId,
        action.offering,
        action.requesting,
      );
  }
}

/** Whether a navigator has anything to do in the special build: otherwise they are skipped. */
function canUseSpecialBuild(state: GameState, playerId: string): boolean {
  const asBuilder: GameState = {
    ...state,
    phase: 'SPECIAL_BUILD',
    activePlayerIndex: state.players.findIndex((p) => p.id === playerId),
    freeRoadsRemaining: 0,
  };
  return (
    (state.maneuverDeck.length > 0 &&
      canAfford(getActivePlayer(asBuilder).resources, MANEUVER_COST)) ||
    getLegalRoadEdges(asBuilder).length > 0 ||
    getLegalShipEdges(asBuilder).length > 0 ||
    getLegalSettlementVertices(asBuilder).length > 0 ||
    getLegalCityVertices(asBuilder).length > 0
  );
}

/** Hands the tools to the next rival who can use them, or starts the next turn. */
function advanceSpecialBuild(
  state: GameState,
  turnOwnerId: string,
  candidateIds: readonly string[],
  message: string,
): GameState {
  const nextAt = candidateIds.findIndex((id) => canUseSpecialBuild(state, id));
  const ownerIndex = state.players.findIndex((p) => p.id === turnOwnerId);
  if (nextAt === -1) {
    return startNextTurn(state, ownerIndex, message);
  }
  const builderIndex = state.players.findIndex((p) => p.id === candidateIds[nextAt]);
  return {
    ...state,
    phase: 'SPECIAL_BUILD',
    activePlayerIndex: builderIndex,
    specialBuild: { turnOwnerId, waitingPlayerIds: candidateIds.slice(nextAt + 1) },
    activeTradeOffer: null,
    freeRoadsRemaining: 0,
    ...appendLog(
      state,
      getActivePlayer(state),
      `${message} Construcción Especial de ${state.players[builderIndex].name}.`,
      'SPECIAL_BUILD',
    ),
  };
}

/**
 * Ends the turn or, during the special build, passes. With 5-6 players every turn is
 * followed by a special build, in which the others may build or buy cards in seat order.
 */
export function endTurn(state: GameState): GameState {
  const active = getActivePlayer(state);
  if (state.phase === 'SPECIAL_BUILD' && state.specialBuild) {
    const { turnOwnerId, waitingPlayerIds } = state.specialBuild;
    return advanceSpecialBuild(state, turnOwnerId, waitingPlayerIds, 'Dejó las herramientas.');
  }
  if (state.phase !== 'MAIN_ACTION') {
    throw new Error('Solo puedes terminar el turno durante MAIN_ACTION.');
  }
  if (state.players.length < GRAND_FLEET_MIN_PLAYERS) {
    return startNextTurn(state, state.activePlayerIndex, 'Terminó su turno.');
  }
  const rivalIds = [
    ...state.players.slice(state.activePlayerIndex + 1),
    ...state.players.slice(0, state.activePlayerIndex),
  ].map((p) => p.id);
  return advanceSpecialBuild(state, active.id, rivalIds, 'Terminó su turno.');
}

function startNextTurn(state: GameState, turnOwnerIndex: number, message: string): GameState {
  const active = getActivePlayer(state);
  const nextPlayerIndex = (turnOwnerIndex + 1) % state.players.length;
  const nextTurn = nextPlayerIndex === 0 ? state.turnNumber + 1 : state.turnNumber;
  const nextSequence = state.turnSequence + 1;
  const nextPlayer = state.players[nextPlayerIndex];

  const turnLog = appendLog(
    state,
    active,
    `${message} Turno de ${nextPlayer.name}.`,
    'ROLL_DICE',
    nextTurn,
  );
  const tide = getTideStatus({ ...state, turnSequence: nextSequence });
  const logUpdate =
    tide?.turnsLeft === getTideTurns(state)
      ? appendLog(
          { ...state, ...turnLog },
          nextPlayer,
          `Cambia la marea: ${TIDES[tide.current].name}. ${TIDES[tide.current].effect}`,
          'ROLL_DICE',
          nextTurn,
        )
      : turnLog;

  // A title can change hands on a rival's turn; whoever already has enough points
  // wins as soon as their own turn begins.
  return applyVictoryCheck({
    ...state,
    activePlayerIndex: nextPlayerIndex,
    turnNumber: nextTurn,
    turnSequence: nextSequence,
    phase: 'ROLL_DICE',
    specialBuild: null,
    activeTradeOffer: null,
    maneuverPlayedThisTurn: false,
    freeRoadsRemaining: 0,
    returnPhaseAfterRobber: 'MAIN_ACTION',
    pendingDiscards: {},
    pendingIsletChoices: {},
    ...logUpdate,
  });
}

/** Tiles under the fog travel without their terrain or token: nobody has seen them. */
function maskHiddenHexes(board: GameBoard): GameBoard {
  if (!board.hexes.some((hex) => hex.isHidden)) {
    return board;
  }
  const hexes = board.hexes.map(
    (hex): HexTile => (hex.isHidden ? { ...hex, terrain: 'desert', numberToken: null } : hex),
  );
  return { ...board, hexes, hexesById: Object.fromEntries(hexes.map((hex) => [hex.id, hex])) };
}

/**
 * Masks private state (rival hands, unplayed maneuver cards, deck order, fog)
 * before transmitting GameState over multiplayer sockets.
 */
export function filterStateForPlayer(
  state: GameState,
  viewerPlayerId: string,
): GameState {
  if (state.phase === 'GAME_OVER') {
    return {
      ...state,
      robberInspectableResources: undefined,
      players: state.players.map((p) => ({
        ...p,
        publicResourceCount: getTotalResourceCards(p.resources),
        publicManeuverCount: p.maneuverCards.filter((c) => !c.played).length,
      })),
    };
  }

  const maskedDeck: ManeuverCardType[] = state.maneuverDeck.map(() => 'knight');
  const active = getActivePlayer(state);
  let robberInspectableResources: Record<string, readonly ResourceType[]> | undefined;

  if (
    state.phase === 'MOVE_ROBBER' &&
    state.pendingStealVictimIds.length > 0 &&
    active.id === viewerPlayerId &&
    active.captainId === 'lookout'
  ) {
    robberInspectableResources = {};
    for (const vId of state.pendingStealVictimIds) {
      const victim = state.players.find((p) => p.id === vId);
      if (victim) {
        robberInspectableResources[vId] = RESOURCE_TYPES.filter(
          (res) => victim.resources[res] > 0,
        );
      }
    }
  }

  const filteredPlayers: PlayerState[] = state.players.map((player) => {
    const resourceCount = getTotalResourceCards(player.resources);
    const unplayedCount = player.maneuverCards.filter((c) => !c.played).length;

    if (player.id === viewerPlayerId) {
      return {
        ...player,
        publicResourceCount: resourceCount,
        publicManeuverCount: unplayedCount,
      };
    }

    return {
      ...player,
      resources: createEmptyHand(),
      maneuverCards: player.maneuverCards.filter((c) => c.played),
      publicResourceCount: resourceCount,
      publicManeuverCount: unplayedCount,
    };
  });

  const lastSteal =
    state.lastSteal &&
    state.lastSteal.thiefId !== viewerPlayerId &&
    state.lastSteal.victimId !== viewerPlayerId
      ? { ...state.lastSteal, resource: null }
      : (state.lastSteal ?? null);

  return {
    ...state,
    board: maskHiddenHexes(state.board),
    robberInspectableResources,
    lastSteal,
    specialBuild: state.specialBuild ? { ...state.specialBuild, waitingPlayerIds: [] } : null,
    maneuverDeck: maskedDeck,
    players: filteredPlayers,
  };
}
