import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMPAIGN_CHAPTERS } from '../core/campaign.ts';
import { createGameState, SEAT_PRESETS } from '../core/gameEngine.ts';
import { generateBoard, getIslands } from '../core/hexMath.ts';
import type { Building, EnclaveType, GameState, PlayerState } from '../core/types.ts';
import { EMPTY_RECORD, readPlayerRecord, recordFinishedMatch } from './playerStats.ts';
import {
  connectsFourIsles,
  getMatchFeats,
  getNewTiers,
  getTierCount,
  getTrophy,
  NO_FEATS,
  RANKS,
  summarizeNavigator,
  TIERS,
  TROPHIES,
} from './trophies.ts';
import type { FeatCounts, NavigatorData } from './trophies.ts';

const DAY = { isNight: false };
const NOBODY: NavigatorData = { record: EMPTY_RECORD, medals: {}, campaign: {} };
const withFeats = (feats: Partial<FeatCounts>): NavigatorData => ({
  ...NOBODY,
  record: { ...EMPTY_RECORD, feats: { ...NO_FEATS, ...feats } },
});
const standing = (data: NavigatorData, id: string) =>
  summarizeNavigator(data).trophies.find(({ trophy }) => trophy.id === id)!;

function finished(crew: number, patch: Partial<PlayerState> = {}, teams = false): GameState {
  const state = createGameState(
    generateBoard(() => 0.4, 'balanced', crew > 4 ? 'large' : 'standard'),
    SEAT_PRESETS.slice(0, crew).map((preset, i) => ({
      ...preset,
      ...(teams ? { teamId: i % 2 === 0 ? ('amber' as const) : ('obsidian' as const) } : {}),
    })),
  );
  return {
    ...state,
    phase: 'GAME_OVER',
    winnerId: 'p1',
    ...(teams ? { winnerTeamId: 'amber' as const } : {}),
    players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...patch } : p)),
  };
}

function withEnclaves(state: GameState, enclaves: readonly EnclaveType[], ownerId = 'p1'): GameState {
  const buildings = Object.fromEntries(
    enclaves.map((enclave, i) => [state.board.vertices[i].id, { ownerId, type: 'city', enclave } as Building]),
  );
  return { ...state, buildings: { ...state.buildings, ...buildings } };
}

describe('feats of a match', () => {
  it('counts enclaves, and the trio with any three different kinds of the four', () => {
    const twoKinds = withEnclaves(finished(4), ['market', 'market', 'fortress']);
    expect(getMatchFeats(twoKinds, 'p1', DAY)).toMatchObject({ enclaves: 3, trio: 0 });
    const allKinds = withEnclaves(finished(4), ['market', 'shipyard', 'fortress']);
    expect(getMatchFeats(allKinds, 'p1', DAY)).toMatchObject({ enclaves: 3, trio: 1 });
    expect(getMatchFeats(allKinds, 'p2', DAY)).toMatchObject({ enclaves: 0, trio: 0 });
    // The Guarida counts as one of the three
    const withDen = withEnclaves(finished(4), ['smugglers', 'shipyard', 'market']);
    expect(getMatchFeats(withDen, 'p1', DAY)).toMatchObject({ enclaves: 3, trio: 1 });
    const denTwice = withEnclaves(finished(4), ['smugglers', 'smugglers', 'fortress']);
    expect(getMatchFeats(denTwice, 'p1', DAY)).toMatchObject({ trio: 0 });
  });

  it('counts building also in a defeat, but the summit and the night only in a win', () => {
    const strong = withEnclaves(finished(4, { victoryPoints: 14 }), ['market']);
    expect(getMatchFeats(strong, 'p1', { isNight: true })).toMatchObject({ summit: 1, night: 1 });
    expect(getMatchFeats(strong, 'p1', DAY).night).toBe(0);
    const lost = { ...strong, winnerId: 'p2' };
    expect(getMatchFeats(lost, 'p1', { isNight: true })).toMatchObject({ enclaves: 1, summit: 0, night: 0 });
    expect(getMatchFeats(finished(4, { victoryPoints: 13 }), 'p1', DAY).summit).toBe(0);
  });

  it('adds the hidden points to the summit', () => {
    const card = { id: 'v', type: 'victory_point', boughtOnTurn: 0, played: false } as const;
    expect(getMatchFeats(finished(4, { victoryPoints: 13, maneuverCards: [card] }), 'p1', DAY).summit).toBe(1);
  });

  it('tells a 3 v 3 alliance from a fleet of six on their own', () => {
    expect(getMatchFeats(finished(6), 'p1', DAY)).toMatchObject({ fleet: 1, alliance: 0 });
    const allied = finished(6, {}, true);
    expect(getMatchFeats(allied, 'p1', DAY)).toMatchObject({ fleet: 0, alliance: 1 });
    expect(getMatchFeats(allied, 'p3', DAY).alliance).toBe(1);
    expect(getMatchFeats(allied, 'p2', DAY).alliance).toBe(0);
    expect(getMatchFeats(finished(4, {}, true), 'p1', DAY).alliance).toBe(0);
    expect(getMatchFeats(finished(5), 'p1', DAY).fleet).toBe(0);
  });

  it('reads ships and islets from the match, and nothing from servers that do not count them', () => {
    const stats = { ...finished(4).players[0].stats, shipsBuilt: 7, isletGoods: 4 };
    expect(getMatchFeats(finished(4, { stats }), 'p1', DAY)).toMatchObject({ ships: 7, islets: 4 });
    expect(getMatchFeats(finished(4), 'p1', DAY)).toMatchObject({ ships: 0, islets: 0 });
  });

  it('gives nothing before the end or to a stranger', () => {
    const playing: GameState = { ...withEnclaves(finished(4), ['market']), phase: 'MAIN_ACTION' };
    expect(getMatchFeats(playing, 'p1', DAY)).toEqual(NO_FEATS);
    expect(getMatchFeats(finished(4), 'p9', DAY)).toEqual(NO_FEATS);
  });
});

describe('connecting the four isles', () => {
  const board = generateBoard(() => 0.4, 'balanced', 'standard', true);
  const base: GameState = { ...createGameState(board, SEAT_PRESETS.slice(0, 3)), phase: 'GAME_OVER', winnerId: 'p2' };
  const allEdges = Object.fromEntries(board.edges.map((edge) => [edge.id, 'p1']));

  it('needs one network that reaches them all, by land or sea', () => {
    expect(getIslands(board)).toHaveLength(4);
    expect(connectsFourIsles(base, 'p1')).toBe(false);
    expect(connectsFourIsles({ ...base, roads: allEdges }, 'p1')).toBe(true);
    expect(connectsFourIsles({ ...base, roads: {}, ships: allEdges }, 'p1')).toBe(true);
    expect(connectsFourIsles({ ...base, roads: allEdges }, 'p2')).toBe(false);
    expect(getMatchFeats({ ...base, roads: allEdges }, 'p1', DAY).four_isles).toBe(1);
  });

  it('does not add up networks apart from each other', () => {
    const isles = getIslands(board);
    const inland = Object.fromEntries(
      board.edges
        .filter((edge) => edge.adjacentHexIds.some((id) => isles.some((isle) => isle.includes(id))))
        .map((edge) => [edge.id, 'p1']),
    );
    expect(connectsFourIsles({ ...base, roads: inland }, 'p1')).toBe(false);
  });

  it('does not exist on a single island', () => {
    const single = finished(4);
    const roads = Object.fromEntries(single.board.edges.map((edge) => [edge.id, 'p1']));
    expect(connectsFourIsles({ ...single, roads }, 'p1')).toBe(false);
  });
});

describe('trophies', () => {
  it('have unique ids and titles, and tiers that climb', () => {
    expect(new Set(TROPHIES.map(({ id }) => id)).size).toBe(TROPHIES.length);
    expect(new Set(TROPHIES.map(({ title }) => title)).size).toBe(TROPHIES.length);
    for (const { goals, describe: text } of TROPHIES) {
      expect([...goals].sort((a, b) => a - b)).toEqual(goals);
      expect(new Set(goals).size).toBe(TIERS.length);
      for (const goal of goals) expect(text(goal)).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('reach each tier exactly at its goal', () => {
    const ships = getTrophy('ships');
    expect([0, 9, 10, 39, 40, 100, 249, 250, 9999].map((n) => getTierCount(ships, n))).toEqual([
      0, 0, 1, 1, 2, 3, 3, 4, 4,
    ]);
    expect(standing(withFeats({ ships: 9 }), 'ships')).toMatchObject({
      tier: null,
      next: { tier: 'bronze', goal: 10 },
      hasTitle: false,
    });
    expect(standing(withFeats({ ships: 10 }), 'ships')).toMatchObject({ tier: 'bronze', hasTitle: false });
    expect(standing(withFeats({ ships: 40 }), 'ships')).toMatchObject({ tier: 'silver', hasTitle: true });
    expect(standing(withFeats({ ships: 250 }), 'ships')).toMatchObject({ tier: 'obsidian', next: null });
  });

  it('give Obsidiana of the campaign with its six chapters', () => {
    const campaign = Object.fromEntries(CAMPAIGN_CHAPTERS.map(({ id }) => [id, 1]));
    expect(standing({ ...NOBODY, campaign }, 'campaign').tier).toBe('obsidian');
    const { throne: _, ...five } = campaign;
    expect(standing({ ...NOBODY, campaign: five }, 'campaign').tier).toBe('gold');
  });

  it('list only the ones that have climbed', () => {
    const before = summarizeNavigator(withFeats({ ships: 9, night: 1 }));
    const after = summarizeNavigator(withFeats({ ships: 41, night: 2 }));
    expect(getNewTiers(before, after).map(({ trophy, tier }) => [trophy.id, tier])).toEqual([['ships', 'silver']]);
    expect(getNewTiers(after, after)).toEqual([]);
  });
});

describe('XP and ranks', () => {
  it('start at zero as Grumete', () => {
    expect(summarizeNavigator(NOBODY)).toMatchObject({ xp: 0, rank: RANKS[0], nextRank: RANKS[1], tierTotal: 0 });
  });

  it('add matches, wins, medals and every tier reached', () => {
    const data: NavigatorData = {
      record: { ...EMPTY_RECORD, played: 4, wins: 2, feats: { ...NO_FEATS, ships: 40 } },
      medals: { swift: 1 },
      campaign: {},
    };
    // 4 × 20 + 2 × 40 + 60 + (50 + 120)
    expect(summarizeNavigator(data)).toMatchObject({ xp: 390, rank: { name: 'Marinero' }, tierTotal: 2 });
    expect(summarizeNavigator({ ...data, medals: { swift: 1, dominion: 1 } }).rank.name).toBe('Timonel');
  });

  it('leave nothing above the last rank', () => {
    const { rank, nextRank } = summarizeNavigator({ ...NOBODY, record: { ...EMPTY_RECORD, played: 9999 } });
    expect([rank.name, nextRank]).toEqual(['Leyenda de Kharos', null]);
  });
});

describe('record on the device', () => {
  const store = new Map<string, string>();
  afterEach(() => {
    vi.unstubAllGlobals();
    store.clear();
  });
  const stub = () =>
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });

  it('keeps what older versions stored, and adds the feats of each match once', () => {
    stub();
    store.set('catan-player-stats-v1', '{"played":5,"wins":2,"captainUses":{"forger":5},"lastMatchId":null}');
    expect(readPlayerRecord()).toMatchObject({ played: 5, wins: 2, feats: NO_FEATS });
    const match = { captainId: 'forger', won: true, feats: { ...NO_FEATS, ships: 6 }, matchId: 'ABCD:9' } as const;
    recordFinishedMatch(match);
    recordFinishedMatch(match);
    expect(readPlayerRecord()).toMatchObject({ played: 6, wins: 3, feats: { ships: 6 } });
    recordFinishedMatch({ ...match, matchId: null });
    expect(readPlayerRecord().feats.ships).toBe(12);
  });
});
