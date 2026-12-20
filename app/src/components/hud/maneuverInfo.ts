import {
  canAfford,
  getActivePlayer,
  getLivingTideTokens,
  getObsidianVeinHexIds,
  getRoadBuildingSlots,
  isBuildPhase,
  MANEUVER_COST,
} from '../../core/gameEngine.ts';
import type { GameState, ManeuverCard, ManeuverCardType, PlayerState, ResourceType } from '../../core/types.ts';
import type { ManeuverKind } from '../GameCard.tsx';

/** The art of each kind of maneuver. */
export function mapCardTypeToVisual(type: ManeuverCardType): ManeuverKind {
  switch (type) {
    case 'knight':
      return 'corsair';
    case 'road_building':
      return 'tradewind';
    case 'year_of_plenty':
      return 'chart';
    case 'monopoly':
      return 'monopoly';
    case 'victory_point':
      return 'expedition';
    case 'living_tide':
      return 'springtide';
    case 'obsidian_vein':
      return 'vein';
  }
}

/** Display order: the Vigía first, the hidden points last. */
export const MANEUVER_TYPE_ORDER: readonly ManeuverCardType[] = [
  'knight',
  'road_building',
  'year_of_plenty',
  'monopoly',
  'living_tide',
  'obsidian_vein',
  'victory_point',
];

/**
 * Why a maneuver card cannot be played now; null when it can.
 * - not_your_turn: someone else has the turn
 * - victory_point: never played, it counts by itself
 * - already_played: one maneuver per turn, and one was played
 * - bought_this_turn: cards wait for the turn after they were bought (but El Astrónomo)
 * - roll_first: before the dice only the Vigía can be played
 * - wrong_phase: the table is busy (corsair, discards, special build…)
 * - no_route_space: Construcción de Rutas with nowhere to lay a route (kept, not wasted)
 * - no_coast: Marea Viva without any Aldea or Ciudadela on the coast (it would give nothing)
 * - no_volcano: Filón de Obsidiana without a volcano of the player that can produce
 */
export type ManeuverPlayBlocker =
  | 'not_your_turn'
  | 'victory_point'
  | 'already_played'
  | 'bought_this_turn'
  | 'roll_first'
  | 'wrong_phase'
  | 'no_route_space'
  | 'no_coast'
  | 'no_volcano';

export function getManeuverPlayBlocker(
  state: GameState,
  viewer: PlayerState,
  card: ManeuverCard,
): ManeuverPlayBlocker | null {
  if (card.type === 'victory_point') return 'victory_point';
  if (getActivePlayer(state).id !== viewer.id) return 'not_your_turn';
  if (state.phase !== 'MAIN_ACTION' && state.phase !== 'ROLL_DICE') return 'wrong_phase';
  if (state.maneuverPlayedThisTurn) return 'already_played';
  if (card.boughtOnTurn >= state.turnSequence && viewer.captainId !== 'astronomer') {
    return 'bought_this_turn';
  }
  if (state.phase === 'ROLL_DICE' && card.type !== 'knight') return 'roll_first';
  if (card.type === 'road_building' && getRoadBuildingSlots(state) === 0) return 'no_route_space';
  if (card.type === 'living_tide' && getLivingTideTokens(state, viewer.id) === 0) return 'no_coast';
  if (card.type === 'obsidian_vein' && getObsidianVeinHexIds(state, viewer.id).length === 0) return 'no_volcano';
  return null;
}

/**
 * Why a maneuver card cannot be bought now; null when it can.
 * - not_your_turn / roll_first / wrong_phase: as above
 * - deck_empty: no cards left
 * - cannot_afford: see `getMissingForManeuver`
 */
export type ManeuverBuyBlocker = 'not_your_turn' | 'roll_first' | 'wrong_phase' | 'deck_empty' | 'cannot_afford';

export function getManeuverBuyBlocker(state: GameState, viewer: PlayerState): ManeuverBuyBlocker | null {
  if (getActivePlayer(state).id !== viewer.id) return 'not_your_turn';
  if (state.phase === 'ROLL_DICE') return 'roll_first';
  if (!isBuildPhase(state.phase)) return 'wrong_phase';
  if (state.maneuverDeck.length === 0) return 'deck_empty';
  if (!canAfford(viewer.resources, MANEUVER_COST)) return 'cannot_afford';
  return null;
}

/** The resources still missing to buy a maneuver card. */
export function getMissingForManeuver(viewer: PlayerState): readonly ResourceType[] {
  return (Object.entries(MANEUVER_COST) as [ResourceType, number][]).flatMap(([res, amount]) =>
    viewer.resources[res] >= amount ? [] : [res],
  );
}

/** Unplayed cards, grouped by kind in display order. */
export function groupUnplayedManeuvers(
  cards: readonly ManeuverCard[],
): readonly { readonly type: ManeuverCardType; readonly cards: readonly ManeuverCard[] }[] {
  return MANEUVER_TYPE_ORDER.flatMap((type) => {
    const ofType = cards.filter((c) => !c.played && c.type === type);
    return ofType.length > 0 ? [{ type, cards: ofType }] : [];
  });
}
