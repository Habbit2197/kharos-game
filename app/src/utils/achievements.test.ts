import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameState, DEFAULT_PLAYER_PRESETS, tradeWithBank } from '../core/gameEngine.ts';
import { CAPTAIN_ORDER, STARTER_CAPTAINS } from '../core/captains.ts';
import { generateBoard } from '../core/hexMath.ts';
import type { GameState, PlayerState, TeamId } from '../core/types.ts';
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  getCaptainUnlockedBy,
  getMissingMedal,
  readUnlockedAchievements,
  unlockAchievements,
} from './achievements.ts';

const base = createGameState(generateBoard(() => 0.4), [
  { ...DEFAULT_PLAYER_PRESETS[0], captainId: 'forger' },
  { ...DEFAULT_PLAYER_PRESETS[1], isBot: true, botLevel: 'navigator' },
  { ...DEFAULT_PLAYER_PRESETS[2], isBot: true, botLevel: 'strategist' },
]);
const won: GameState = { ...base, phase: 'GAME_OVER', winnerId: 'p1', turnSequence: 60 };
const patchMe = (state: GameState, patch: Partial<PlayerState>): GameState => ({
  ...state,
  players: state.players.map((p) => (p.id === 'p1' ? { ...p, ...patch } : p)),
});

describe('achievements', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has 8 medals with unique ids', () => {
    expect(ACHIEVEMENTS).toHaveLength(8);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(8);
  });

  it('gives win medals only to the winner of a finished match', () => {
    expect(evaluateAchievements(won, 'p1')).toEqual(['win_forger', 'no_ports', 'beat_strategist']);
    expect(evaluateAchievements(won, 'p2')).toEqual([]);
    expect(evaluateAchievements({ ...won, phase: 'MAIN_ACTION' }, 'p1')).toEqual([]);
  });

  it('gives win medals to the whole team, and only for beating a rival strategist', () => {
    const allied = (strategistTeam: TeamId): GameState => ({
      ...won,
      winnerTeamId: 'amber',
      players: won.players.map((p) => ({
        ...p,
        teamId: p.id === 'p3' ? strategistTeam : p.id === 'p1' ? 'amber' : 'obsidian',
      })),
    });
    expect(evaluateAchievements(allied('amber'), 'p1')).not.toContain('beat_strategist');
    expect(evaluateAchievements(allied('amber'), 'p3')).toContain('no_ports');
    expect(evaluateAchievements(allied('amber'), 'p2')).toEqual([]);
    expect(evaluateAchievements(allied('obsidian'), 'p1')).toContain('beat_strategist');
  });

  it('gives the swift medal below 45 turns, not at 45', () => {
    expect(evaluateAchievements({ ...won, turnSequence: 44 }, 'p1')).toContain('swift');
    expect(evaluateAchievements({ ...won, turnSequence: 45 }, 'p1')).not.toContain('swift');
  });

  it('gives dominion as soon as both titles are held, even without winning', () => {
    expect(evaluateAchievements({ ...base, longestRoadOwnerId: 'p1' }, 'p1')).toEqual([]);
    const both = { ...base, longestRoadOwnerId: 'p1', largestArmyOwnerId: 'p1' };
    expect(evaluateAchievements(both, 'p1')).toEqual(['dominion']);
  });

  it('counts only bank trades improved by a harbour', () => {
    const rich = { wood: 12, brick: 0, sheep: 0, wheat: 0, ore: 0 };
    let state: GameState = patchMe({ ...base, phase: 'MAIN_ACTION' }, { resources: rich });
    state = tradeWithBank(state, 'wood', 'ore');
    expect(state.players[0].stats.portTradesMade).toBe(0);

    const port = state.board.ports.find((p) => p.ratio === 3)!;
    state = { ...state, buildings: { [port.vertexIds[0]]: { ownerId: 'p1', type: 'settlement' } } };
    const viaPort = tradeWithBank(state, 'wood', 'ore');
    expect(viaPort.players[0].stats.portTradesMade).toBe(1);
    expect(
      evaluateAchievements({ ...viaPort, phase: 'GAME_OVER', winnerId: 'p1' }, 'p1'),
    ).not.toContain('no_ports');

    // The merchant has one trade at 3:1 a turn anyway: only the next ones owe it to the dock
    const merchant = tradeWithBank(patchMe(state, { captainId: 'merchant' }), 'wood', 'ore');
    expect(merchant.players[0].stats.portTradesMade).toBe(0);
    const noDock = { ...patchMe(state, { captainId: 'merchant' }), buildings: {} };
    const spent = tradeWithBank(noDock, 'wood', 'ore');
    expect(spent.players[0].stats.portTradesMade).toBe(0);
    const again = tradeWithBank({ ...spent, buildings: state.buildings }, 'wood', 'ore');
    expect(again.players[0].stats.portTradesMade).toBe(1);
  });

  it('does not assume "no ports" when the server does not report it', () => {
    const { portTradesMade: _, ...stats } = won.players[0].stats;
    expect(evaluateAchievements(patchMe(won, { stats }), 'p1')).not.toContain('no_ports');
  });

  it('opens the two extra captains with their medals and leaves the starters free', () => {
    expect(CAPTAIN_ORDER.filter((id) => getMissingMedal(id, {}) === null)).toEqual(STARTER_CAPTAINS);
    expect(getMissingMedal('shipowner', {})?.id).toBe('win_merchant');
    expect(getMissingMedal('astronomer', {})?.id).toBe('dominion');
    expect(getMissingMedal('shipowner', { win_merchant: 1 })).toBeNull();
    expect(getMissingMedal('shipowner', { dominion: 1 })).not.toBeNull();
    expect(getMissingMedal('astronomer', { dominion: 1 })).toBeNull();
    expect(getCaptainUnlockedBy('dominion')).toBe('astronomer');
    expect(getCaptainUnlockedBy('swift')).toBeNull();
  });

  it('gives an extra captain every medal but a captain one', () => {
    const earned = evaluateAchievements(patchMe(won, { captainId: 'astronomer' }), 'p1');
    expect(earned).toEqual(['no_ports', 'beat_strategist']);
  });

  it('unlocks each medal once and survives corrupt storage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    expect(unlockAchievements(['swift', 'dominion']).map((a) => a.id)).toEqual(['dominion', 'swift']);
    expect(unlockAchievements(['swift'])).toEqual([]);
    expect(Object.keys(readUnlockedAchievements()).sort()).toEqual(['dominion', 'swift']);
    store.set('catan-achievements-v1', '{oops');
    expect(readUnlockedAchievements()).toEqual({});
  });
});
