import { BOUGHT_MANEUVER_LOG } from '../../core/gameEngine.ts';
import type { GameState, ManeuverCardType, ResourceType } from '../../core/types.ts';

export interface BoughtManeuver {
  /** Unique per purchase, for React keys. */
  readonly key: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly playerColor: string;
  /** Only for the viewer's own card: everyone else sees the back. */
  readonly cardType: ManeuverCardType | null;
}

const cleanName = (name: string) => name.replace(' (IA)', '');

/**
 * The maneuver card bought between two states, if any. The face is only given to the
 * buyer; for the rest of the table it is a card back.
 */
export function findBoughtManeuver(
  prev: GameState,
  next: GameState,
  viewerId: string | null,
): BoughtManeuver | null {
  if (next.nextLogId <= prev.nextLogId) return null;
  const entry = next.logs.find((e) => e.id >= prev.nextLogId && e.message === BOUGHT_MANEUVER_LOG);
  if (!entry?.playerId) return null;
  const buyer = next.players.find((p) => p.id === entry.playerId);
  if (!buyer) return null;
  let cardType: ManeuverCardType | null = null;
  if (buyer.id === viewerId) {
    const before = prev.players.find((p) => p.id === buyer.id);
    const fresh = buyer.maneuverCards.filter((c) => !before?.maneuverCards.some((o) => o.id === c.id));
    cardType = fresh.at(-1)?.type ?? null;
  }
  return {
    key: `buy:${entry.id}`,
    playerId: buyer.id,
    playerName: cleanName(buyer.name),
    playerColor: buyer.color,
    cardType,
  };
}

export interface StealReveal {
  readonly key: string;
  readonly role: 'thief' | 'victim';
  readonly resource: ResourceType;
  /** The other side of the robbery. */
  readonly otherName: string;
  readonly otherColor: string;
}

/** A robbery the viewer took part in, with the card that changed hands. */
export function findStealReveal(
  prev: GameState,
  next: GameState,
  viewerId: string | null,
): StealReveal | null {
  const steal = next.lastSteal;
  if (!steal || !viewerId || steal.id === prev.lastSteal?.id || steal.resource === null) return null;
  const role = steal.thiefId === viewerId ? 'thief' : steal.victimId === viewerId ? 'victim' : null;
  if (!role) return null;
  const other = next.players.find((p) => p.id === (role === 'thief' ? steal.victimId : steal.thiefId));
  if (!other) return null;
  return {
    key: `steal:${steal.id}`,
    role,
    resource: steal.resource,
    otherName: cleanName(other.name),
    otherColor: other.color,
  };
}
