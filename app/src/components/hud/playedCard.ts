import type { GameState, ManeuverCardType } from '../../core/types.ts';

export type RevealedCardType = Extract<
  ManeuverCardType,
  'knight' | 'monopoly' | 'year_of_plenty' | 'living_tide' | 'obsidian_vein'
>;

export interface PlayedCard {
  readonly id: string;
  readonly type: RevealedCardType;
  readonly playerName: string;
  readonly playerColor: string;
  /** What the engine logged about it, such as the resource of a monopoly. */
  readonly detail: string;
}

const REVEALED: readonly ManeuverCardType[] = ['knight', 'monopoly', 'year_of_plenty', 'living_tide', 'obsidian_vein'];

/**
 * The card somebody has just played between two states of a match. Played cards are public,
 * so this also works for rivals online.
 */
export function findPlayedCard(prev: GameState, next: GameState): PlayedCard | null {
  if (next.nextLogId <= prev.nextLogId) return null;
  for (const player of next.players) {
    const before = prev.players.find((p) => p.id === player.id);
    if (!before) continue;
    const card = player.maneuverCards.find(
      (c) =>
        c.played &&
        REVEALED.includes(c.type) &&
        !before.maneuverCards.some((old) => old.id === c.id && old.played),
    );
    if (!card) continue;
    const log = next.logs.find(
      (entry) => entry.id >= prev.nextLogId && entry.playerId === player.id && entry.message.startsWith('Jugó'),
    );
    return {
      id: card.id,
      type: card.type as RevealedCardType,
      playerName: player.name.replace(' (IA)', ''),
      playerColor: player.color,
      detail: log?.message ?? '',
    };
  }
  return null;
}
