import {
  acceptPlayerTrade,
  agreeToPlayerTrade,
  buildCity,
  buildRoad,
  buildSettlement,
  buildShip,
  buyManeuverCard,
  canAfford,
  checkDistanceRule,
  chooseIsletResource,
  counterPlayerTrade,
  createEmptyHand,
  discardResources,
  endTurn,
  getPendingDiscards,
  getActivePlayer,
  getEffectiveCityCost,
  getLegalCityVertices,
  getLegalPirateHexIds,
  getLegalRoadEdges,
  getLegalRobberHexIds,
  getLegalSettlementVertices,
  getLegalSetupRoadEdges,
  getLegalSetupSettlementVertices,
  getLegalShipEdges,
  getLivingTideTokens,
  getLongestRoadLengths,
  getObsidianVeinHexIds,
  getObsidianVeinYield,
  getPendingIsletChoices,
  getPirateStealVictims,
  getPlayableManeuverCards,
  getPlayerTradeRatio,
  getPlayerTradeRatios,
  getPublicSidePoints,
  getRoadCost,
  getRobberStealVictims,
  getShipCost,
  getShips,
  getTotalResourceCards,
  hasPendingDiscards,
  isEdgeBlockedByPirate,
  LARGEST_ARMY_MIN_KNIGHTS,
  LONGEST_ROAD_MIN_LENGTH,
  MANEUVER_COST,
  movePirate,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  playManeuverCard,
  redeemTideTokens,
  rejectPlayerTrade,
  rollDice,
  SETTLEMENT_COST,
  stealFromVictim,
  TIDE_TRADE_COST,
  tradeWithBank,
  getPlayerPieceCounts,
  isVertexOnPlayerRoutes,
} from './gameEngine.ts';
import type { ResourceCost } from './gameEngine.ts';
import { getProbabilityPips, getVisiblePips, isLandVertex, isSeaEdge } from './hexMath.ts';
import {
  ENCLAVE_TYPES,
  getProductionYield,
  hasEnclave,
  hasObsidianRules,
  isCoastalHex,
  isHexBlockedByRobber,
  isHexFortified,
  SHIPYARD_COAST_BONUS,
  SMUGGLED_VILLAGES,
} from './obsidianRules.ts';
import { areAllies } from './teams.ts';
import type {
  BotLevel,
  EnclaveType,
  GameState,
  HexTile,
  PlayerState,
  ResourceHand,
  ResourceType,
} from './types.ts';

export type BotAction =
  | { readonly type: 'place_setup_settlement'; readonly vertexId: string }
  | { readonly type: 'place_setup_road'; readonly edgeId: string }
  | { readonly type: 'roll_dice' }
  | { readonly type: 'move_robber'; readonly hexId: string }
  | { readonly type: 'move_pirate'; readonly hexId: string }
  | { readonly type: 'choose_islet_resource'; readonly resource: ResourceType }
  | {
      readonly type: 'steal_from_victim';
      readonly victimId: string;
      readonly chosenResource?: ResourceType;
    }
  | { readonly type: 'build_city'; readonly vertexId: string; readonly enclave?: EnclaveType }
  | { readonly type: 'build_settlement'; readonly vertexId: string }
  | { readonly type: 'build_road'; readonly edgeId: string }
  | { readonly type: 'build_ship'; readonly edgeId: string }
  | { readonly type: 'buy_maneuver' }
  | {
      readonly type: 'play_maneuver';
      readonly cardId: string;
      readonly resources?: readonly [ResourceType, ResourceType];
      readonly resource?: ResourceType;
      /** The volcano of a Filón de Obsidiana. */
      readonly hexId?: string;
    }
  | {
      readonly type: 'trade_bank';
      readonly giveResource: ResourceType;
      readonly receiveResource: ResourceType;
    }
  | { readonly type: 'redeem_tide'; readonly receiveResource: ResourceType }
  | { readonly type: 'discard_resources'; readonly discard: ResourceHand }
  | { readonly type: 'end_turn' };

const RESOURCE_ORDER: readonly ResourceType[] = [
  'wood',
  'brick',
  'sheep',
  'wheat',
  'ore',
];

export const BOT_LEVELS: readonly BotLevel[] = ['apprentice', 'navigator', 'strategist'];

function getBotLevel(player: PlayerState): BotLevel {
  return player.botLevel ?? 'navigator';
}

/**
 * Best-scored option. Apprentices misjudge the board: they settle for any option
 * in the better half of the ranking.
 */
function pickByScore(
  options: readonly string[],
  score: (id: string) => number,
  level: BotLevel,
  rng: () => number,
): string {
  const ranked = options
    .map((id) => ({ id, value: score(id) }))
    .sort((a, b) => b.value - a.value);
  const pool = level === 'apprentice' ? Math.max(1, Math.ceil(ranked.length / 2)) : 1;
  return ranked[Math.min(pool - 1, Math.floor(rng() * pool))].id;
}

/** Relative worth of each resource across a whole game (roads/ports early, cities late). */
const RESOURCE_BASE_VALUE: Readonly<Record<ResourceType, number>> = {
  wood: 1.1,
  brick: 1.1,
  sheep: 0.9,
  wheat: 1.08,
  ore: 1.02,
};

/** What a tile under the fog is worth: average pips plus the resource for finding it. */
const UNEXPLORED_HEX_VALUE = 4.2;

/** A resource of choice always fits, so each pip of an islet is worth more than any other. */
const ISLET_PIP_VALUE = 1.5;

/** Ships that a bot is willing to plan ahead, and what each one takes off the destination. */
const MAX_VOYAGE_SHIPS = 5;
const VOYAGE_SHIP_COST = 1.2;

/** Expected production (sum of pips) per resource for a player, ignoring the corsair hex. */
function getProductionProfile(
  state: GameState,
  playerId: string,
): Record<ResourceType, number> {
  const profile: Record<ResourceType, number> = {
    wood: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0,
  };
  for (const [vertexId, building] of Object.entries(state.buildings)) {
    if (building.ownerId !== playerId) continue;
    const vertex = state.board.verticesById[vertexId];
    if (!vertex) continue;
    for (const hexId of vertex.adjacentHexIds) {
      const hex = state.board.hexesById[hexId];
      if (!hex || hex.terrain === 'desert' || isHexBlockedByRobber(state, hex.id)) continue;
      profile[hex.terrain] +=
        getVisiblePips(hex) * (building.type === 'city' ? 2 : 1);
    }
  }
  return profile;
}

function getOwnedNumberTokens(state: GameState, playerId: string): Map<number, number> {
  const counts = new Map<number, number>();
  for (const [vertexId, building] of Object.entries(state.buildings)) {
    if (building.ownerId !== playerId) continue;
    const vertex = state.board.verticesById[vertexId];
    if (!vertex) continue;
    for (const hexId of vertex.adjacentHexIds) {
      const token = state.board.hexesById[hexId]?.numberToken;
      if (token != null) counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Scores a vertex for a specific player: raw pips weighted by resource value, plus
 * bonuses for new resource types, new dice numbers and ports matching its production.
 */
function scoreVertex(state: GameState, vertexId: string, playerId?: string): number {
  const vertex = state.board.verticesById[vertexId];
  if (!vertex) {
    return -Infinity;
  }

  const profile = playerId ? getProductionProfile(state, playerId) : null;
  const ownedNumbers = playerId ? getOwnedNumberTokens(state, playerId) : new Map<number, number>();

  let score = 0;
  const distinctTerrains = new Set<ResourceType>();
  const localNumbers = new Set<number>();

  for (const hexId of vertex.adjacentHexIds) {
    const hex = state.board.hexesById[hexId];
    if (!hex) {
      continue;
    }
    if (hex.isHidden) {
      score += UNEXPLORED_HEX_VALUE;
      continue;
    }
    if (hex.isObsidianIslet) {
      score += getVisiblePips(hex) * ISLET_PIP_VALUE + 2.2;
      continue;
    }
    if (hex.terrain === 'desert') {
      score -= 0.8;
      continue;
    }
    const pips = getVisiblePips(hex);
    const blocked = isHexBlockedByRobber(state, hex.id) ? 0.35 : 1;
    score += pips * RESOURCE_BASE_VALUE[hex.terrain] * blocked;
    distinctTerrains.add(hex.terrain);

    if (hex.numberToken !== null) {
      // Spread risk across dice numbers instead of stacking the same one.
      if (localNumbers.has(hex.numberToken)) score -= 1.1;
      score -= (ownedNumbers.get(hex.numberToken) ?? 0) * 0.7;
      localNumbers.add(hex.numberToken);
    }
    // New resource types are worth more than doubling up existing ones.
    if (profile && profile[hex.terrain] === 0) {
      score += 2.2;
    }
  }

  score += distinctTerrains.size * 1.4;

  // Early game needs wood + brick to expand; reward completing that pair.
  if (profile && profile.wood + profile.brick === 0 && (distinctTerrains.has('wood') || distinctTerrains.has('brick'))) {
    score += 1.5;
  }

  // La Armadora needs a first dock, of any kind, for her ability.
  const wantsDock =
    state.players.some((p) => p.id === playerId && p.captainId === 'shipowner') &&
    !state.board.ports.some((port) =>
      port.vertexIds.some((vId) => state.buildings[vId]?.ownerId === playerId),
    );

  for (const port of state.board.ports) {
    if (!port.vertexIds.includes(vertexId)) continue;
    if (port.ratio === 2 && port.resource) {
      const localPips = vertex.adjacentHexIds.reduce((sum, hId) => {
        const hex = state.board.hexesById[hId];
        return hex?.terrain === port.resource
          ? sum + getVisiblePips(hex)
          : sum;
      }, 0);
      const ownPips = (profile ? profile[port.resource] : 0) + localPips;
      // A 2:1 port only pays off when we actually produce that resource.
      score += ownPips >= 4 ? 2.6 + ownPips * 0.25 : 0.6;
    } else {
      score += 1.4;
    }
    if (wantsDock) score += 2;
  }

  return score;
}

function scoreRoadEdge(state: GameState, edgeId: string, botId: string): number {
  const edge = state.board.edgesById[edgeId];
  if (!edge) {
    return -Infinity;
  }
  let best = 0;
  for (const vId of edge.vertexIds) {
    const building = state.buildings[vId];
    if (building && building.ownerId === botId) {
      continue;
    }
    const v = state.board.verticesById[vId];
    if (!v) {
      continue;
    }
    const canEverSettleHere =
      !building && v.adjacentVertexIds.every((adj) => !state.buildings[adj]);
    best = Math.max(
      best,
      scoreVertex(state, vId, botId) + (canEverSettleHere ? 4 : 0),
    );
  }
  const discoveries = edge.adjacentHexIds.filter((id) => state.board.hexesById[id]?.isHidden);
  return best + discoveries.length * 1.5;
}

/**
 * Best port site that a line of ships starting with this edge can reach, discounting the
 * ships still needed. Zero when it leads nowhere.
 */
function scoreShipEdge(state: GameState, edgeId: string, botId: string): number {
  const { board, buildings, roads } = state;
  const ships = getShips(state);
  const isStart = (vertexId: string) =>
    buildings[vertexId] !== undefined ||
    board.verticesById[vertexId].adjacentEdgeIds.some((id) => ships[id] === botId);

  let best = 0;
  const firstEdge = board.edgesById[edgeId];
  const seen = new Set<string>(firstEdge.vertexIds);
  let frontier = firstEdge.vertexIds.filter((id) => !isStart(id));
  for (let extraShips = 0; extraShips < MAX_VOYAGE_SHIPS && frontier.length > 0; extraShips++) {
    const next: string[] = [];
    for (const vertexId of frontier) {
      const vertex = board.verticesById[vertexId];
      if (
        isLandVertex(board, vertex) &&
        vertex.adjacentVertexIds.every((adj) => !buildings[adj])
      ) {
        best = Math.max(best, scoreVertex(state, vertexId, botId) + 4 - extraShips * VOYAGE_SHIP_COST);
      }
      for (const id of vertex.adjacentEdgeIds) {
        const edge = board.edgesById[id];
        const ahead = edge.vertexIds.find((vId) => vId !== vertexId)!;
        if (
          seen.has(ahead) ||
          buildings[ahead] ||
          roads[id] ||
          ships[id] ||
          !isSeaEdge(board, edge) ||
          isEdgeBlockedByPirate(state, id)
        ) {
          continue;
        }
        seen.add(ahead);
        next.push(ahead);
      }
    }
    frontier = next;
  }
  return best;
}

/** The better of the best road and the best ship among the legal ones. */
function pickRoute(
  state: GameState,
  roadEdges: readonly string[],
  shipEdges: readonly string[],
  level: BotLevel,
  rng: () => number,
): BotAction | null {
  const botId = getActivePlayer(state).id;
  const scoreRoad = (id: string) => scoreRoadEdge(state, id, botId);
  const scoreShip = (id: string) => scoreShipEdge(state, id, botId);
  const road = roadEdges.length > 0 ? pickByScore(roadEdges, scoreRoad, level, rng) : null;
  const ship = shipEdges.length > 0 ? pickByScore(shipEdges, scoreShip, level, rng) : null;
  if (ship && (!road || scoreShip(ship) > scoreRoad(road))) {
    return { type: 'build_ship', edgeId: ship };
  }
  return road ? { type: 'build_road', edgeId: road } : null;
}

function findMissingResourcesForCost(
  hand: ResourceHand,
  cost: ResourceCost,
): ResourceType[] {
  const missing: ResourceType[] = [];
  for (const res of RESOURCE_ORDER) {
    const needed = (cost[res] ?? 0) - hand[res];
    for (let i = 0; i < needed; i++) {
      missing.push(res);
    }
  }
  return missing;
}

function getRouteCosts(state: GameState, playerId: string): readonly ResourceCost[] {
  const roadCost = getRoadCost(state, playerId);
  return state.board.isArchipelago ? [roadCost, getShipCost(state, playerId)] : [roadCost];
}

/** Rolls out of 36 in which a tile pays, as far as anyone can see. */
function getRollOdds(hex: HexTile): number {
  return hex.isHidden ? 0 : getProbabilityPips(hex.numberToken);
}

/** How much a bot values paying the bank with fewer cards. */
const BANK_TRADE_WEIGHT = 3;
/** Share of the odds of the best site out of reach that a Guarida de Contrabandistas is worth. */
const SMUGGLING_WEIGHT = 1;
/** Share of its production that a tile could lose to the corsair, and a fortress keeps. */
const SHELTER_WEIGHT = 0.32;

/** What each enclave would bring to a bot on that port, in pips. */
function scoreEnclave(
  state: GameState,
  vertexId: string,
  playerId: string,
  enclave: EnclaveType,
): number {
  const hexes = state.board.verticesById[vertexId].adjacentHexIds.map((id) => state.board.hexesById[id]);
  switch (enclave) {
    case 'shipyard':
      return hexes
        .filter((hex) => isCoastalHex(state.board, hex.id))
        .reduce((sum, hex) => sum + getRollOdds(hex) * SHIPYARD_COAST_BONUS, 0);
    case 'smugglers': {
      // Only the first one, and only while there are Aldeas to found
      const player = state.players.find((p) => p.id === playerId);
      if (!player || hasEnclave(state, playerId, 'smugglers') || (player.villagesSmuggled ?? 0) >= SMUGGLED_VILLAGES) {
        return 0;
      }
      if (getPlayerPieceCounts(state, playerId).settlementsLeft === 0) return 0;
      // The best free site that no route of the bot reaches yet
      const best = state.board.vertices.reduce((top, vertex) => {
        if (!checkDistanceRule(state.board, state.buildings, vertex.id)) return top;
        if (isVertexOnPlayerRoutes(state, vertex.id, playerId)) return top;
        const odds = vertex.adjacentHexIds.reduce(
          (sum, id) => sum + getRollOdds(state.board.hexesById[id]),
          0,
        );
        return Math.max(top, odds);
      }, 0);
      return best * SMUGGLING_WEIGHT;
    }
    case 'market': {
      // A second one changes nothing
      if (hasEnclave(state, playerId, 'market')) return 0;
      const now = getPlayerTradeRatios(state, playerId);
      const then = getPlayerTradeRatios(
        {
          ...state,
          buildings: { ...state.buildings, [vertexId]: { ownerId: playerId, type: 'city', enclave } },
        },
        playerId,
      );
      const profile = getProductionProfile(state, playerId);
      return RESOURCE_ORDER.reduce(
        (sum, res) => sum + profile[res] * (1 / then[res] - 1 / now[res]) * BANK_TRADE_WEIGHT,
        0,
      );
    }
    case 'fortress':
      return hexes
        .filter((hex) => !isHexFortified(state, hex.id))
        .reduce((sum, hex) => {
          const ownYield = hex.vertexIds.reduce((cards, id) => {
            const building = id === vertexId ? { ownerId: playerId, type: 'city' as const } : state.buildings[id];
            return building && isOwnSide(state, building.ownerId, playerId)
              ? cards + getProductionYield(state, hex, building)
              : cards;
          }, 0);
          const isUnderSiege = hex.id === state.board.robberHexId ? 2 : 1;
          return sum + getRollOdds(hex) * ownYield * SHELTER_WEIGHT * isUnderSiege;
        }, 0);
  }
}

/** Lonja, Fortaleza or Astillero, whichever suits that spot of the map best. */
export function chooseBotEnclave(
  state: GameState,
  vertexId: string,
  playerId: string,
  level: BotLevel = 'navigator',
  rng: () => number = Math.random,
): EnclaveType {
  return pickByScore(
    ENCLAVE_TYPES,
    (id) => scoreEnclave(state, vertexId, playerId, id as EnclaveType),
    level,
    rng,
  ) as EnclaveType;
}

function chooseNeededResource(state: GameState): ResourceType {
  const active = getActivePlayer(state);
  const cityCost = getEffectiveCityCost(active);
  const hasSettlementToUpgrade =
    getLegalCityVertices(state, false).length > 0;
  const routeCosts = getRouteCosts(state, active.id);
  const targetCosts: readonly ResourceCost[] = hasSettlementToUpgrade
    ? [cityCost, SETTLEMENT_COST, ...routeCosts, MANEUVER_COST]
    : [SETTLEMENT_COST, ...routeCosts, cityCost, MANEUVER_COST];

  for (const cost of targetCosts) {
    const missing = findMissingResourcesForCost(active.resources, cost);
    if (missing.length > 0) {
      return missing[0];
    }
  }
  return 'wheat';
}

function chooseBestTradeForGoal(
  state: GameState,
): { readonly give: ResourceType; readonly receive: ResourceType } | null {
  const active = getActivePlayer(state);
  const cityCost = getEffectiveCityCost(active);
  const candidateGoals: readonly ResourceCost[] =
    getLegalCityVertices(state, false).length > 0
      ? [cityCost, SETTLEMENT_COST, ...getRouteCosts(state, active.id)]
      : [SETTLEMENT_COST, ...getRouteCosts(state, active.id), MANEUVER_COST];

  for (const goal of candidateGoals) {
    if (canAfford(active.resources, goal)) {
      continue;
    }
    const missing = findMissingResourcesForCost(active.resources, goal);
    if (missing.length !== 1) {
      continue;
    }
    const receive = missing[0];

    for (const give of RESOURCE_ORDER) {
      if (give === receive) {
        continue;
      }
      const ratio = getPlayerTradeRatio(state, active.id, give);
      const keepRequired = goal[give] ?? 0;
      if (active.resources[give] - ratio >= keepRequired) {
        return { give, receive };
      }
    }
  }

  return null;
}

/** Also true for the allies of a player. */
function isOwnSide(state: GameState, ownerId: string, playerId: string): boolean {
  return ownerId === playerId || areAllies(state, playerId, ownerId);
}

/** Whether the corsair holds a tile with a port of the player, or of an ally. */
function isRobberBlockingSide(state: GameState, playerId: string): boolean {
  const robberHex = state.board.hexesById[state.board.robberHexId];
  if (!robberHex || isHexFortified(state, robberHex.id)) {
    return false;
  }
  return robberHex.vertexIds.some((vId) => {
    const building = state.buildings[vId];
    return building !== undefined && isOwnSide(state, building.ownerId, playerId);
  });
}

/** Tiles or waters that harm no ally; all of them when there is no such place. */
function sparingAllies(
  hexIds: readonly string[],
  getOwnerIds: (hexId: string) => readonly string[],
  state: GameState,
  selfId: string,
): readonly string[] {
  const harmless = hexIds.filter(
    (hexId) => !getOwnerIds(hexId).some((ownerId) => areAllies(state, selfId, ownerId)),
  );
  return harmless.length > 0 ? harmless : hexIds;
}

function getPortOwnerIds(state: GameState, hexId: string): string[] {
  return state.board.hexesById[hexId].vertexIds.flatMap((id) => state.buildings[id]?.ownerId ?? []);
}

function getShipOwnerIds(state: GameState, hexId: string): string[] {
  const ships = getShips(state);
  return state.board.hexesById[hexId].edgeIds.flatMap((id) => ships[id] ?? []);
}

/** Public victory points (what a human at the table could see). */
function getPublicVp(player: PlayerState): number {
  return player.victoryPoints;
}

/** Threat weight of a rival: the leader is the main target of the corsair. */
function getThreatWeight(state: GameState, playerId: string, selfId: string): number {
  const rivals = state.players.filter((p) => !isOwnSide(state, p.id, selfId));
  const maxVp = Math.max(0, ...rivals.map(getPublicVp));
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return 0;
  const vp = getPublicVp(player);
  let weight = 1 + vp * 0.45;
  if (vp === maxVp && vp > 0) weight *= 1.7;
  if (getPublicSidePoints(state, player) >= state.victoryTarget - 2) weight *= 1.5;
  return weight;
}

function scoreRobberHex(state: GameState, hexId: string, selfId: string): number {
  const hex = state.board.hexesById[hexId];
  if (!hex) return -Infinity;
  const pips = getVisiblePips(hex);
  let touchesSelf = false;
  let damage = 0;
  for (const vId of hex.vertexIds) {
    const building = state.buildings[vId];
    if (!building) continue;
    if (isOwnSide(state, building.ownerId, selfId)) {
      touchesSelf = true;
      continue;
    }
    damage +=
      (building.type === 'city' ? 2 : 1) * getThreatWeight(state, building.ownerId, selfId);
  }
  const victims = getRobberStealVictims(state, hexId);
  const stealValue = victims.reduce(
    (best, vId) => Math.max(best, getThreatWeight(state, vId, selfId)),
    0,
  );
  return damage * (pips + 0.5) + stealValue * 2.5 - (touchesSelf ? 250 : 0);
}

/** On the same scale as `scoreRobberHex`: a robbery, and rival ships left without a way on. */
function scorePirateHex(state: GameState, hexId: string, selfId: string): number {
  const blocked = getShipOwnerIds(state, hexId).reduce(
    (sum, ownerId) =>
      sum + (isOwnSide(state, ownerId, selfId) ? -6 : 2.5 * getThreatWeight(state, ownerId, selfId)),
    0,
  );
  const stealValue = Math.max(
    0,
    ...getPirateStealVictims(state, hexId).map((id) => getThreatWeight(state, id, selfId)),
  );
  return blocked + stealValue * 2.5;
}

function pickStealVictim(state: GameState, victimIds: readonly string[], selfId: string): string {
  return [...victimIds].sort((aId, bId) => {
    const threat = getThreatWeight(state, bId, selfId) - getThreatWeight(state, aId, selfId);
    if (Math.abs(threat) > 0.01) return threat;
    const pA = state.players.find((p) => p.id === aId);
    const pB = state.players.find((p) => p.id === bId);
    const cardsA = pA ? (pA.publicResourceCount ?? getTotalResourceCards(pA.resources)) : 0;
    const cardsB = pB ? (pB.publicResourceCount ?? getTotalResourceCards(pB.resources)) : 0;
    return cardsB - cardsA;
  })[0];
}

/**
 * Chooses which cards a bot discards after a 7: protects the resources of its
 * current build goal and sheds its largest surplus piles first.
 */
export function decideBotDiscard(state: GameState, botId: string): ResourceHand {
  const bot = state.players.find((p) => p.id === botId);
  const owed = getPendingDiscards(state)[botId] ?? 0;
  const discard: Record<ResourceType, number> = { ...createEmptyHand() };
  if (!bot || owed <= 0) {
    return discard;
  }
  const goal = getPrimaryGoalForPlayer(state, bot);
  const remaining: Record<ResourceType, number> = { ...bot.resources };
  for (let i = 0; i < owed; i++) {
    const pick = [...RESOURCE_ORDER]
      .filter((res) => remaining[res] > 0)
      .sort((a, b) => {
        const surplusA = remaining[a] - (goal[a] ?? 0);
        const surplusB = remaining[b] - (goal[b] ?? 0);
        if (surplusA !== surplusB) return surplusB - surplusA;
        return RESOURCE_BASE_VALUE[a] - RESOURCE_BASE_VALUE[b];
      })[0];
    if (!pick) break;
    remaining[pick] -= 1;
    discard[pick] += 1;
  }
  return discard;
}

export function getNextPendingBotDiscarder(state: GameState): PlayerState | null {
  if (state.phase !== 'MOVE_ROBBER') return null;
  const pending = getPendingDiscards(state);
  return state.players.find((p) => p.isBot && pending[p.id] !== undefined) ?? null;
}

/** What a bot takes from an Islote de Obsidiana: the first card missing for its next build. */
export function decideBotIsletResource(state: GameState, botId: string): ResourceType {
  const bot = state.players.find((p) => p.id === botId);
  if (!bot) return 'wheat';
  const goals: readonly ResourceCost[] = [
    getPrimaryGoalForPlayer(state, bot),
    SETTLEMENT_COST,
    ...getRouteCosts(state, bot.id),
    MANEUVER_COST,
  ];
  for (const goal of goals) {
    const missing = findMissingResourcesForCost(bot.resources, goal);
    if (missing.length > 0) return missing[0];
  }
  return 'wheat';
}

export function getNextPendingBotIsletChooser(state: GameState): PlayerState | null {
  const pending = getPendingIsletChoices(state);
  return state.players.find((p) => p.isBot && pending[p.id] !== undefined) ?? null;
}

export function respondBotIsletChoice(state: GameState, botId: string): GameState {
  return chooseIsletResource(state, botId, decideBotIsletResource(state, botId));
}

export function respondBotDiscard(state: GameState, botId: string): GameState {
  return discardResources(state, botId, decideBotDiscard(state, botId));
}

/** Turns surplus cards into a needed one when the hand is exposed to a 7. */
function chooseHandSafetyTrade(
  state: GameState,
): { readonly give: ResourceType; readonly receive: ResourceType } | null {
  const active = getActivePlayer(state);
  if (getTotalResourceCards(active.resources) <= 7) return null;
  const receive = chooseNeededResource(state);
  const goal = getPrimaryGoalForPlayer(state, active);
  for (const give of [...RESOURCE_ORDER].sort(
    (a, b) => active.resources[b] - active.resources[a],
  )) {
    if (give === receive) continue;
    const ratio = getPlayerTradeRatio(state, active.id, give);
    if (active.resources[give] - ratio >= (goal[give] ?? 0)) {
      return { give, receive };
    }
  }
  return null;
}

function withExtraResource(
  state: GameState,
  playerId: string,
  resource: ResourceType,
  amount: number = 1,
): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId
        ? { ...p, resources: { ...p.resources, [resource]: p.resources[resource] + amount } }
        : p,
    ),
  };
}

/**
 * Roads open new port sites or chase the Gran Ruta Comercial. Strategists save wood
 * and brick for a port when a site is already connected.
 */
function shouldBuildRoad(state: GameState, player: PlayerState, level: BotLevel): boolean {
  const hasOpenSite = getLegalSettlementVertices(state, false).length > 0;
  if (!hasOpenSite) return true;
  if (level !== 'strategist') return player.stats.roadsBuilt + (player.stats.shipsBuilt ?? 0) < 6;
  // Taking the title from an ally would not give the team a single point
  if (state.longestRoadOwnerId && isOwnSide(state, state.longestRoadOwnerId, player.id)) return false;
  const length = getLongestRoadLengths(state)[player.id] ?? 0;
  const target = Math.max(LONGEST_ROAD_MIN_LENGTH, state.longestRoadLength + 1);
  return target - length <= 2;
}

/**
 * Pure decision function for an AI bot player based on the current GameState.
 */
export function decideBotAction(
  state: GameState,
  rng: () => number = Math.random,
): BotAction | null {
  if (state.phase === 'GAME_OVER') {
    return null;
  }

  const active = getActivePlayer(state);
  const level = getBotLevel(active);

  if (state.phase === 'SETUP_ROUND_1' || state.phase === 'SETUP_ROUND_2') {
    if (state.setupStep === 'SETTLEMENT') {
      const legal = getLegalSetupSettlementVertices(state);
      if (legal.length === 0) {
        return null;
      }
      const bestVertex = pickByScore(legal, (id) => scoreVertex(state, id, active.id), level, rng);
      return { type: 'place_setup_settlement', vertexId: bestVertex };
    }

    const legalEdges = getLegalSetupRoadEdges(state);
    if (legalEdges.length === 0) {
      return null;
    }
    const bestEdge = pickByScore(legalEdges, (id) => scoreRoadEdge(state, id, active.id), level, rng);
    return { type: 'place_setup_road', edgeId: bestEdge };
  }

  if (state.phase === 'ROLL_DICE') {
    const playable = getPlayableManeuverCards(state);
    const knight = playable.find((c) => c.type === 'knight');
    if (knight && isRobberBlockingSide(state, active.id)) {
      return { type: 'play_maneuver', cardId: knight.id };
    }
    return { type: 'roll_dice' };
  }

  if (state.phase === 'MOVE_ROBBER') {
    if (hasPendingDiscards(state)) {
      // The active bot discards its own share; otherwise wait for the others.
      if (getPendingDiscards(state)[active.id] !== undefined) {
        return { type: 'discard_resources', discard: decideBotDiscard(state, active.id) };
      }
      return null;
    }

    if (state.pendingStealVictimIds.length > 0) {
      const victimId = pickStealVictim(state, state.pendingStealVictimIds, active.id);
      if (active.captainId === 'lookout') {
        const victim = state.players.find((p) => p.id === victimId);
        const inspectable = state.robberInspectableResources?.[victimId];
        const available = inspectable
          ? [...inspectable]
          : victim
            ? RESOURCE_ORDER.filter((r) => victim.resources[r] > 0)
            : [];
        const preferred = chooseNeededResource(state);
        const chosenResource = available.includes(preferred)
          ? preferred
          : available[0];
        return { type: 'steal_from_victim', victimId, chosenResource };
      }
      return { type: 'steal_from_victim', victimId };
    }

    // Sending the ship instead would leave the corsair on one of its own islands.
    const waters = isRobberBlockingSide(state, active.id)
      ? []
      : sparingAllies(
          getLegalPirateHexIds(state),
          (id) => getShipOwnerIds(state, id),
          state,
          active.id,
        );
    const landHexes = sparingAllies(
      getLegalRobberHexIds(state),
      (id) => getPortOwnerIds(state, id),
      state,
      active.id,
    );
    if (waters.length > 0) {
      const bestWater = pickByScore(waters, (id) => scorePirateHex(state, id, active.id), level, rng);
      const bestOnLand = Math.max(
        ...landHexes.map((id) => scoreRobberHex(state, id, active.id)),
      );
      if (scorePirateHex(state, bestWater, active.id) > bestOnLand) {
        return { type: 'move_pirate', hexId: bestWater };
      }
    }

    if (landHexes.length === 0) {
      return null;
    }
    const bestHex = pickByScore(
      landHexes,
      (id) => scoreRobberHex(state, id, active.id),
      level,
      rng,
    );
    return { type: 'move_robber', hexId: bestHex };
  }

  if (state.phase === 'CHOOSE_RESOURCE') {
    // The active bot takes its own share; otherwise it waits for the others.
    return getPendingIsletChoices(state)[active.id] === undefined
      ? null
      : { type: 'choose_islet_resource', resource: decideBotIsletResource(state, active.id) };
  }

  // MAIN_ACTION and SPECIAL_BUILD
  if (state.freeRoadsRemaining > 0) {
    const freeRoute = pickRoute(
      state,
      getLegalRoadEdges(state, false),
      getLegalShipEdges(state, false),
      level,
      rng,
    );
    if (freeRoute) {
      return freeRoute;
    }
  }

  const legalCities = getLegalCityVertices(state);
  if (legalCities.length > 0) {
    const bestCity = pickByScore(legalCities, (id) => scoreVertex(state, id), level, rng);
    return {
      type: 'build_city',
      vertexId: bestCity,
      ...(hasObsidianRules(state)
        ? { enclave: chooseBotEnclave(state, bestCity, active.id, level, rng) }
        : {}),
    };
  }

  const legalSettlements = getLegalSettlementVertices(state);
  if (legalSettlements.length > 0) {
    const bestSettlement = pickByScore(legalSettlements, (id) => scoreVertex(state, id, active.id), level, rng);
    return { type: 'build_settlement', vertexId: bestSettlement };
  }

  // Between turns there are no cards to play nor trades: only builds and purchases
  const isSpecialBuild = state.phase === 'SPECIAL_BUILD';

  // Play an advantageous maneuver card if allowed this turn
  const playableCards = getPlayableManeuverCards(state);
  if (playableCards.length > 0) {
    const abundance = playableCards.find((c) => c.type === 'year_of_plenty');
    if (abundance) {
      const r1 = chooseNeededResource(state);
      const r2 = chooseNeededResource(withExtraResource(state, active.id, r1));
      return {
        type: 'play_maneuver',
        cardId: abundance.id,
        resources: [r1, r2],
      };
    }

    const roadCard = playableCards.find((c) => c.type === 'road_building');
    if (
      roadCard &&
      (getLegalRoadEdges(state, false).length > 0 || getLegalShipEdges(state, false).length > 0)
    ) {
      return { type: 'play_maneuver', cardId: roadCard.id };
    }

    // Marea Viva: worth it with two tokens or more, or when it brings a redemption within reach
    const tideCard = playableCards.find((c) => c.type === 'living_tide');
    if (tideCard) {
      const gain = getLivingTideTokens(state, active.id);
      const redemptions = (tokens: number) => Math.floor(tokens / TIDE_TRADE_COST);
      const reachesRedemption = redemptions(active.tideTokens + gain) > redemptions(active.tideTokens);
      if (gain >= 2 || reachesRedemption || level === 'apprentice') {
        return { type: 'play_maneuver', cardId: tideCard.id };
      }
    }

    // Filón de Obsidiana: on the volcano that pays most, when it pays two or completes a citadel or a maneuver
    const veinCard = playableCards.find((c) => c.type === 'obsidian_vein');
    if (veinCard) {
      const [bestVolcano] = getObsidianVeinHexIds(state, active.id)
        .map((hexId) => ({ hexId, amount: getObsidianVeinYield(state, active.id, hexId) }))
        .sort((a, b) => b.amount - a.amount);
      if (bestVolcano) {
        const after = withExtraResource(state, active.id, 'ore', bestVolcano.amount);
        const completes = [getEffectiveCityCost(active), MANEUVER_COST].some(
          (cost) => !canAfford(active.resources, cost) && canAfford(getActivePlayer(after).resources, cost),
        );
        if (bestVolcano.amount >= 2 || completes || level === 'apprentice') {
          return { type: 'play_maneuver', cardId: veinCard.id, hexId: bestVolcano.hexId };
        }
      }
    }

    const monopoly = playableCards.find((c) => c.type === 'monopoly');
    if (monopoly) {
      const rivalsHold = (res: ResourceType) =>
        state.players.reduce(
          (acc, p) => (isOwnSide(state, p.id, active.id) ? acc : acc + p.resources[res]),
          0,
        );
      const bestRes = [...RESOURCE_ORDER].sort((a, b) => {
        return rivalsHold(b) - rivalsHold(a);
      })[0];
      // Strategists keep the card until it is worth at least three cards.
      if (level !== 'strategist' || rivalsHold(bestRes) >= 3) {
        return { type: 'play_maneuver', cardId: monopoly.id, resource: bestRes };
      }
    }

    const knight = playableCards.find((c) => c.type === 'knight');
    const wouldTakeArmy =
      !(state.largestArmyOwnerId && isOwnSide(state, state.largestArmyOwnerId, active.id)) &&
      active.knightsPlayed + 1 >= LARGEST_ARMY_MIN_KNIGHTS &&
      active.knightsPlayed + 1 > state.largestArmySize;
    if (
      knight &&
      (isRobberBlockingSide(state, active.id) ||
        wouldTakeArmy ||
        active.knightsPlayed >= 2)
    ) {
      return { type: 'play_maneuver', cardId: knight.id };
    }
  }

  // Redeem Tide Tokens if >= 3 to progress toward next build
  if (!isSpecialBuild && active.tideTokens >= TIDE_TRADE_COST) {
    return {
      type: 'redeem_tide',
      receiveResource: chooseNeededResource(state),
    };
  }

  // Apprentices overlook bank trades about half of the time.
  const considersBank = !isSpecialBuild && (level !== 'apprentice' || rng() < 0.5);

  // Trade with bank/ports only when it immediately unlocks a build goal
  const smartTrade = chooseBestTradeForGoal(state);
  if (smartTrade && considersBank) {
    return {
      type: 'trade_bank',
      giveResource: smartTrade.give,
      receiveResource: smartTrade.receive,
    };
  }

  // Avoid sitting on a big hand that a 7 would cut in half
  const safetyTrade = chooseHandSafetyTrade(state);
  if (safetyTrade && considersBank) {
    return {
      type: 'trade_bank',
      giveResource: safetyTrade.give,
      receiveResource: safetyTrade.receive,
    };
  }

  // Build a road or a ship if expanding toward open settlements or the Longest Road
  const legalRoads = getLegalRoadEdges(state);
  const legalShips = getLegalShipEdges(state);
  if (
    legalRoads.length + legalShips.length > 0 &&
    shouldBuildRoad(state, active, level)
  ) {
    const route = pickRoute(state, legalRoads, legalShips, level, rng);
    if (route) {
      return route;
    }
  }

  // Buy maneuver card if affordable
  if (state.maneuverDeck.length > 0 && canAfford(active.resources, MANEUVER_COST)) {
    return { type: 'buy_maneuver' };
  }

  return { type: 'end_turn' };
}

export function executeBotAction(
  state: GameState,
  action: BotAction,
  rng: () => number = Math.random,
): GameState {
  switch (action.type) {
    case 'place_setup_settlement':
      return placeSetupSettlement(state, action.vertexId);
    case 'place_setup_road':
      return placeSetupRoad(state, action.edgeId);
    case 'roll_dice':
      return rollDice(state, rng);
    case 'move_robber':
      return moveRobber(state, action.hexId, undefined, rng);
    case 'move_pirate':
      return movePirate(state, action.hexId, undefined, rng);
    case 'choose_islet_resource':
      return chooseIsletResource(state, getActivePlayer(state).id, action.resource);
    case 'steal_from_victim':
      return stealFromVictim(
        state,
        action.victimId,
        rng,
        action.chosenResource,
      );
    case 'build_city':
      return buildCity(state, action.vertexId, action.enclave);
    case 'build_settlement':
      return buildSettlement(state, action.vertexId);
    case 'build_road':
      return buildRoad(state, action.edgeId);
    case 'build_ship':
      return buildShip(state, action.edgeId);
    case 'buy_maneuver':
      return buyManeuverCard(state);
    case 'play_maneuver':
      return playManeuverCard(state, action.cardId, {
        resources: action.resources,
        resource: action.resource,
        hexId: action.hexId,
      });
    case 'trade_bank':
      return tradeWithBank(state, action.giveResource, action.receiveResource);
    case 'redeem_tide':
      return redeemTideTokens(state, action.receiveResource);
    case 'discard_resources':
      return discardResources(state, getActivePlayer(state).id, action.discard);
    case 'end_turn':
      return endTurn(state);
  }
}

export function stepBot(
  state: GameState,
  rng: () => number = Math.random,
): GameState {
  const action = decideBotAction(state, rng);
  if (!action) {
    return state;
  }
  return executeBotAction(state, action, rng);
}

export function runBotTurn(
  state: GameState,
  rng: () => number = Math.random,
  maxSteps: number = 20,
): GameState {
  let current = state;
  const initialPlayerIndex = current.activePlayerIndex;
  let steps = 0;

  while (
    current.phase !== 'GAME_OVER' &&
    current.activePlayerIndex === initialPlayerIndex &&
    steps < maxSteps
  ) {
    const next = stepBot(current, rng);
    if (next === current) {
      break;
    }
    current = next;
    steps += 1;
  }

  return current;
}

export type BotTradeDecision =
  | { readonly type: 'accept' }
  | { readonly type: 'reject' }
  | {
      readonly type: 'counter';
      readonly offering: ResourceHand;
      readonly requesting: ResourceHand;
    };

function getPrimaryGoalForPlayer(
  state: GameState,
  player: PlayerState,
): ResourceCost {
  const hasSettlement = Object.values(state.buildings).some(
    (b) => b.ownerId === player.id && b.type === 'settlement',
  );
  return hasSettlement ? getEffectiveCityCost(player) : SETTLEMENT_COST;
}

function countMissingForCost(hand: ResourceHand, cost: ResourceCost): number {
  let missing = 0;
  for (const res of RESOURCE_ORDER) {
    const diff = (cost[res] ?? 0) - hand[res];
    if (diff > 0) {
      missing += diff;
    }
  }
  return missing;
}

/**
 * Evaluates whether an AI bot accepts, rejects, or counters an active trade offer
 * based on its current construction goals.
 */
export function decideBotTradeResponse(
  state: GameState,
  botId: string,
): BotTradeDecision {
  const offer = state.activeTradeOffer;
  if (!offer) {
    return { type: 'reject' };
  }
  const bot = state.players.find((p) => p.id === botId);
  if (!bot || !canAfford(bot.resources, offer.requesting)) {
    return { type: 'reject' };
  }

  const totalOffered = getTotalResourceCards(offer.offering);
  const totalRequested = getTotalResourceCards(offer.requesting);

  const afterHand: ResourceHand = {
    wood: bot.resources.wood + offer.offering.wood - offer.requesting.wood,
    brick: bot.resources.brick + offer.offering.brick - offer.requesting.brick,
    sheep: bot.resources.sheep + offer.offering.sheep - offer.requesting.sheep,
    wheat: bot.resources.wheat + offer.offering.wheat - offer.requesting.wheat,
    ore: bot.resources.ore + offer.offering.ore - offer.requesting.ore,
  };

  const goal = getPrimaryGoalForPlayer(state, bot);
  const missingBefore = countMissingForCost(bot.resources, goal);
  const missingAfter = countMissingForCost(afterHand, goal);

  // An ally gets whatever they ask for, unless it takes away a build already in hand.
  if (areAllies(state, botId, offer.fromPlayerId)) {
    return { type: missingBefore === 0 && missingAfter > 0 ? 'reject' : 'accept' };
  }

  // Never feed a rival who is about to win.
  const proposer = state.players.find((p) => p.id === offer.fromPlayerId);
  const proposerVp = proposer ? getPublicSidePoints(state, proposer) : 0;
  if (proposerVp >= state.victoryTarget - 2 && missingAfter > 0) {
    return { type: 'reject' };
  }

  // Value each card by how much this bot needs it right now.
  const cardValue = (res: ResourceType, hand: ResourceHand): number => {
    const need = (goal[res] ?? 0) - hand[res];
    const surplus = hand[res] - Math.max(goal[res] ?? 0, 2);
    return RESOURCE_BASE_VALUE[res] + (need > 0 ? 1.4 : 0) - (surplus > 0 ? 0.45 : 0);
  };
  let gain = 0;
  let loss = 0;
  for (const res of RESOURCE_ORDER) {
    gain += offer.offering[res] * cardValue(res, bot.resources);
    loss += offer.requesting[res] * cardValue(res, afterHand);
  }
  // Less generous with the leader.
  const leaderPenalty = proposer ? (getThreatWeight(state, proposer.id, bot.id) - 1) * 0.15 : 0;

  // Accept immediately if it completes the build goal
  if (missingAfter === 0 && missingBefore > 0 && totalOffered >= totalRequested - 1) {
    return { type: 'accept' };
  }
  if (missingAfter <= missingBefore && gain >= loss + 0.2 + leaderPenalty) {
    return { type: 'accept' };
  }

  // Try a 1:1 counter-offer if not already countered and bot sees a useful offered card
  if (!offer.isCounter && getBotLevel(bot) !== 'apprentice') {
    const wantedFromOffer = RESOURCE_ORDER.find(
      (res) => offer.offering[res] > 0 && (goal[res] ?? 0) > bot.resources[res],
    );
    const surplusToGive = RESOURCE_ORDER.find(
      (res) =>
        res !== wantedFromOffer &&
        bot.resources[res] > (goal[res] ?? 0) &&
        offer.offering[res] === 0,
    );
    if (wantedFromOffer && surplusToGive) {
      return {
        type: 'counter',
        offering: { ...createEmptyHand(), [surplusToGive]: 1 },
        requesting: { ...createEmptyHand(), [wantedFromOffer]: 1 },
      };
    }
  }

  return { type: 'reject' };
}

export function getNextPendingBotTradeResponder(
  state: GameState,
): PlayerState | null {
  const offer = state.activeTradeOffer;
  if (!offer || state.phase !== 'MAIN_ACTION') {
    return null;
  }
  for (const player of state.players) {
    if (!player.isBot || player.id === offer.fromPlayerId) {
      continue;
    }
    if (offer.toPlayerId !== null && offer.toPlayerId !== player.id) {
      continue;
    }
    if (
      offer.rejectedByPlayerIds.includes(player.id) ||
      offer.acceptedByPlayerIds?.includes(player.id)
    ) {
      continue;
    }
    return player;
  }
  return null;
}

export function respondBotToTradeOffer(
  state: GameState,
  botId: string,
): GameState {
  const decision = decideBotTradeResponse(state, botId);
  if (decision.type === 'accept') {
    return acceptPlayerTrade(state, botId);
  }
  if (decision.type === 'counter') {
    return counterPlayerTrade(
      state,
      botId,
      decision.offering,
      decision.requesting,
    );
  }
  return rejectPlayerTrade(state, botId);
}

/**
 * Online variant: the proposer closes open offers, and a bot never replaces an offer
 * that other navigators are still considering with its own counteroffer.
 */
export function respondBotToRoomTradeOffer(
  state: GameState,
  botId: string,
): GameState {
  const offer = state.activeTradeOffer;
  const decision = decideBotTradeResponse(state, botId);
  if (decision.type === 'accept') {
    return agreeToPlayerTrade(state, botId);
  }
  const isLastToAnswer =
    offer?.toPlayerId != null ||
    state.players.every(
      (p) =>
        p.id === botId ||
        p.id === offer?.fromPlayerId ||
        offer?.rejectedByPlayerIds.includes(p.id),
    );
  if (decision.type === 'counter' && isLastToAnswer) {
    return counterPlayerTrade(state, botId, decision.offering, decision.requesting);
  }
  return rejectPlayerTrade(state, botId);
}
