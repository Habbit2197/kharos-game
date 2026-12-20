import { CAMPAIGN_CHAPTERS, countCompletedChapters } from '../core/campaign.ts';
import type { CampaignProgress } from '../core/campaign.ts';
import { getEffectiveVictoryPoints, getShips, isMatchWinner } from '../core/gameEngine.ts';
import { getIslands } from '../core/hexMath.ts';
import type { GameState } from '../core/types.ts';
import type { UnlockedAchievements } from './achievements.ts';
import type { PlayerRecord } from './playerStats.ts';
import { getT } from '../i18n/index.ts';

/**
 * Trophies of «La Vitrina del Navegante». Everything here is worked out from what the device
 * already keeps (record, medals and campaign), so nothing can fall out of step with it.
 */

/* ------------------------------ Feats of a match ----------------------------- */

/** Counted over a player's finished matches. */
export const FEAT_IDS = [
  'enclaves',
  'trio',
  'summit',
  'ships',
  'four_isles',
  'islets',
  'night',
  'alliance',
  'fleet',
] as const;

export type FeatId = (typeof FEAT_IDS)[number];
export type FeatCounts = Readonly<Record<FeatId, number>>;

export const NO_FEATS = Object.fromEntries(FEAT_IDS.map((id) => [id, 0])) as FeatCounts;

/** Different kinds of citadel, out of the four, that «Las tres enseñas» asks for in one match. */
export const TRIO_KINDS = 3;
export const SUMMIT_POINTS = 14;
const FULL_CREW = 6;
const ISLES = 4;

/** Whether a single network of routes and ships touches the four isles of «Rutas y Corsarios». */
export function connectsFourIsles(state: GameState, playerId: string): boolean {
  const { board, roads } = state;
  if (!board.isArchipelago) return false;
  const ships = getShips(state);
  const isleOfHex = new Map(
    getIslands(board).flatMap((hexIds, isle) => hexIds.map((id) => [id, isle] as const)),
  );
  const isOwn = (edgeId: string) => roads[edgeId] === playerId || ships[edgeId] === playerId;
  const seen = new Set<string>();

  for (const start of board.vertices) {
    if (seen.has(start.id) || !start.adjacentEdgeIds.some(isOwn)) continue;
    seen.add(start.id);
    const isles = new Set<number>();
    // Grows while it is being walked
    const network = [start.id];
    for (const vertexId of network) {
      const vertex = board.verticesById[vertexId];
      for (const hexId of vertex.adjacentHexIds) {
        const isle = isleOfHex.get(hexId);
        if (isle !== undefined) isles.add(isle);
      }
      for (const edgeId of vertex.adjacentEdgeIds) {
        if (!isOwn(edgeId)) continue;
        for (const next of board.edgesById[edgeId].vertexIds) {
          if (seen.has(next)) continue;
          seen.add(next);
          network.push(next);
        }
      }
    }
    if (isles.size >= ISLES) return true;
  }
  return false;
}

/** What `playerId` adds to their feats with a finished match, won or lost. */
export function getMatchFeats(
  state: GameState,
  playerId: string,
  { isNight }: { readonly isNight: boolean },
): FeatCounts {
  const me = state.players.find((p) => p.id === playerId);
  if (!me || state.phase !== 'GAME_OVER') return NO_FEATS;
  const enclaves = Object.values(state.buildings).flatMap((building) =>
    building.ownerId === playerId && building.enclave ? [building.enclave] : [],
  );
  const hasWon = isMatchWinner(state, playerId);
  const isFullCrew = state.players.length === FULL_CREW;
  const isAlliance = me.teamId !== undefined;
  return {
    enclaves: enclaves.length,
    trio: Number(new Set(enclaves).size >= TRIO_KINDS),
    summit: Number(hasWon && getEffectiveVictoryPoints(me) >= SUMMIT_POINTS),
    ships: me.stats.shipsBuilt ?? 0,
    four_isles: Number(connectsFourIsles(state, playerId)),
    islets: me.stats.isletGoods ?? 0,
    night: Number(hasWon && isNight),
    alliance: Number(hasWon && isFullCrew && isAlliance),
    fleet: Number(hasWon && isFullCrew && !isAlliance),
  };
}

/* ---------------------------------- Trophies --------------------------------- */

export const TIERS = ['bronze', 'silver', 'gold', 'obsidian'] as const;
export type TrophyTier = (typeof TIERS)[number];

export const TIER_LABELS: Readonly<Record<TrophyTier, string>> = {
  get bronze() { return getT().trophies.bronze; },
  get silver() { return getT().trophies.silver; },
  get gold() { return getT().trophies.gold; },
  get obsidian() { return getT().trophies.obsidian; },
};

/** Reaching this tier of a trophy opens its title. */
export const TITLE_TIER: TrophyTier = 'silver';

export type TrophyId = FeatId | 'campaign';
export type TrophyGroup = 'conquest' | 'sea' | 'mastery';

export const TROPHY_GROUPS: readonly { readonly id: TrophyGroup; readonly name: string }[] = [
  { id: 'conquest', get name() { return getT().trophies.conquest; } },
  { id: 'sea', get name() { return getT().trophies.sea; } },
  { id: 'mastery', get name() { return getT().trophies.mastery; } },
];

export interface TrophyDef {
  readonly id: TrophyId;
  readonly group: TrophyGroup;
  readonly name: string;
  /** Worn under the player's name. */
  readonly title: string;
  /** What each tier asks for, from Bronce to Obsidiana. */
  readonly goals: readonly [number, number, number, number];
  readonly describe: (goal: number) => string;
}

const times = (n: number, text: string) => (n === 1 ? `${text}.` : getT().trophies.timesMany(text, n));
const wins = (n: number, how: string) => getT().trophies.winsGoal(n === 1 ? getT().trophies.oneMatch : getT().trophies.manyMatches(n), how);

export const TROPHIES: readonly TrophyDef[] = [
  {
    id: 'enclaves',
    group: 'conquest',
    get name() { return getT().trophies.enclaves; },
    get title() { return getT().trophies.enclavesTitle; },
    goals: [3, 10, 25, 60],
    describe: (n) => getT().trophies.enclavesGoal(n),
  },
  {
    id: 'trio',
    group: 'conquest',
    get name() { return getT().trophies.trio; },
    get title() { return getT().trophies.trioTitle; },
    goals: [1, 3, 8, 20],
    describe: (n) =>
      n === 1
        ? getT().trophies.trioOnce(TRIO_KINDS)
        : getT().trophies.trioMany(n, TRIO_KINDS),
  },
  {
    id: 'summit',
    group: 'conquest',
    get name() { return getT().trophies.summit; },
    get title() { return getT().trophies.summitTitle; },
    goals: [1, 3, 6, 12],
    describe: (n) => wins(n, getT().trophies.summitGoal(SUMMIT_POINTS)),
  },
  {
    id: 'ships',
    group: 'sea',
    get name() { return getT().trophies.ships; },
    get title() { return getT().trophies.shipsTitle; },
    goals: [10, 40, 100, 250],
    describe: (n) => getT().trophies.shipsGoal(n),
  },
  {
    id: 'four_isles',
    group: 'sea',
    get name() { return getT().trophies.fourIsles; },
    get title() { return getT().trophies.fourIslesTitle; },
    goals: [1, 3, 7, 15],
    describe: (n) => times(n, getT().trophies.fourIslesGoal),
  },
  {
    id: 'islets',
    group: 'sea',
    get name() { return getT().trophies.islets; },
    get title() { return getT().trophies.isletsTitle; },
    goals: [5, 25, 75, 200],
    describe: (n) => getT().trophies.isletsGoal(n),
  },
  {
    id: 'campaign',
    group: 'mastery',
    get name() { return getT().trophies.campaign; },
    get title() { return getT().trophies.campaignTitle; },
    goals: [1, 3, 5, 6],
    describe: (n) =>
      n === CAMPAIGN_CHAPTERS.length
        ? getT().trophies.campaignAll(n)
        : getT().trophies.campaignGoal(n === 1 ? getT().trophies.oneChapter : getT().trophies.manyChapters(n)),
  },
  {
    id: 'night',
    group: 'mastery',
    get name() { return getT().trophies.night; },
    get title() { return getT().trophies.nightTitle; },
    goals: [1, 5, 15, 30],
    describe: (n) => wins(n, getT().trophies.nightGoal),
  },
  {
    id: 'alliance',
    group: 'mastery',
    get name() { return getT().trophies.alliance; },
    get title() { return getT().trophies.allianceTitle; },
    goals: [1, 3, 8, 20],
    describe: (n) => wins(n, getT().trophies.allianceGoal),
  },
  {
    id: 'fleet',
    group: 'mastery',
    get name() { return getT().trophies.fleet; },
    get title() { return getT().trophies.fleetTitle; },
    goals: [1, 3, 8, 20],
    describe: (n) => wins(n, getT().trophies.fleetGoal),
  },
];

export function getTrophy(id: TrophyId): TrophyDef {
  return TROPHIES.find((trophy) => trophy.id === id)!;
}

/** How many tiers a value has reached: 0 for none, 4 for Obsidiana. */
export function getTierCount(trophy: TrophyDef, value: number): number {
  return trophy.goals.filter((goal) => value >= goal).length;
}

export interface TrophyStanding {
  readonly trophy: TrophyDef;
  readonly value: number;
  /** null before Bronce. */
  readonly tier: TrophyTier | null;
  readonly tierCount: number;
  /** null once Obsidiana is reached. */
  readonly next: { readonly tier: TrophyTier; readonly goal: number } | null;
  readonly hasTitle: boolean;
}

/* -------------------------------- XP and ranks ------------------------------- */

const XP_PER_MATCH = 20;
const XP_PER_WIN = 40;
const XP_PER_MEDAL = 60;
export const TIER_XP: Readonly<Record<TrophyTier, number>> = {
  bronze: 50,
  silver: 120,
  gold: 250,
  obsidian: 500,
};

export interface Rank {
  readonly name: string;
  readonly minXp: number;
}

export const RANKS: readonly Rank[] = [
  { get name() { return getT().trophies.rank1; }, minXp: 0 },
  { get name() { return getT().trophies.rank2; }, minXp: 150 },
  { get name() { return getT().trophies.rank3; }, minXp: 400 },
  { get name() { return getT().trophies.rank4; }, minXp: 900 },
  { get name() { return getT().trophies.rank5; }, minXp: 1700 },
  { get name() { return getT().trophies.rank6; }, minXp: 3000 },
  { get name() { return getT().trophies.rank7; }, minXp: 5000 },
  { get name() { return getT().trophies.rank8; }, minXp: 8000 },
  { get name() { return getT().trophies.rank9; }, minXp: 11000 },
];

export interface NavigatorSummary {
  readonly xp: number;
  readonly rank: Rank;
  readonly nextRank: Rank | null;
  readonly trophies: readonly TrophyStanding[];
  /** Tiers reached over all the trophies, of TIERS.length each. */
  readonly tierTotal: number;
}

export interface NavigatorData {
  readonly record: PlayerRecord;
  readonly medals: UnlockedAchievements;
  readonly campaign: CampaignProgress;
}

export function summarizeNavigator({ record, medals, campaign }: NavigatorData): NavigatorSummary {
  const trophies = TROPHIES.map((trophy): TrophyStanding => {
    const value = trophy.id === 'campaign' ? countCompletedChapters(campaign) : record.feats[trophy.id];
    const tierCount = getTierCount(trophy, value);
    return {
      trophy,
      value,
      tierCount,
      tier: TIERS[tierCount - 1] ?? null,
      next: tierCount < TIERS.length ? { tier: TIERS[tierCount], goal: trophy.goals[tierCount] } : null,
      hasTitle: tierCount > TIERS.indexOf(TITLE_TIER),
    };
  });
  const xp =
    record.played * XP_PER_MATCH +
    record.wins * XP_PER_WIN +
    Object.keys(medals).length * XP_PER_MEDAL +
    trophies.reduce(
      (sum, { tierCount }) => sum + TIERS.slice(0, tierCount).reduce((all, tier) => all + TIER_XP[tier], 0),
      0,
    );
  const rankIndex = RANKS.findLastIndex(({ minXp }) => xp >= minXp);
  return {
    xp,
    rank: RANKS[rankIndex],
    nextRank: RANKS[rankIndex + 1] ?? null,
    trophies,
    tierTotal: trophies.reduce((sum, { tierCount }) => sum + tierCount, 0),
  };
}

/** Trophies that have climbed at least one tier between two summaries. */
export function getNewTiers(before: NavigatorSummary, after: NavigatorSummary): readonly TrophyStanding[] {
  return after.trophies.filter((standing, i) => standing.tierCount > before.trophies[i].tierCount);
}
