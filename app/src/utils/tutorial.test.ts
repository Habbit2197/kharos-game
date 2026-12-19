import { describe, expect, it } from 'vitest';
import { getNextPendingBotDiscarder, respondBotDiscard, stepBot } from '../core/botPlayer.ts';
import {
  buildRoad,
  endTurn,
  getActivePlayer,
  getPendingDiscards,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  rollDice,
  stealFromVictim,
} from '../core/gameEngine.ts';
import type { GameState } from '../core/types.ts';
import {
  createTutorialGame,
  getTutorialDice,
  getTutorialHint,
  NEW_TUTORIAL,
  TUTORIAL_PLAYER_ID,
} from './tutorial.ts';
import type { TutorialProgress } from './tutorial.ts';

/** Plays the practice match doing only what the hints say. */
function followHints() {
  let state: GameState = createTutorialGame();
  let progress: TutorialProgress = NEW_TUTORIAL;
  let isRouteArmed = false;
  const titles: string[] = [];
  const rolls: { mine: boolean; total: number }[] = [];
  const milestones: number[] = [];

  for (let i = 0; i < 400; i++) {
    const hint = getTutorialHint(state, progress, isRouteArmed);
    if (titles.at(-1) !== hint.title) titles.push(hint.title);
    if (milestones.at(-1) !== hint.milestone) milestones.push(hint.milestone);
    if (hint.milestone === 4) return { state, titles, rolls, milestones };

    const bot = getNextPendingBotDiscarder(state);
    const wasRoll = state.phase === 'ROLL_DICE';
    const mine = getActivePlayer(state).id === TUTORIAL_PLAYER_ID;
    const dice = getTutorialDice(state, progress);
    const { target, focus } = hint;
    if (bot) {
      state = respondBotDiscard(state, bot.id);
    } else if (getPendingDiscards(state)[TUTORIAL_PLAYER_ID] !== undefined) {
      state = respondBotDiscard(state, TUTORIAL_PLAYER_ID);
    } else if (!mine) {
      state = stepBot(state, dice);
    } else if (focus === 'roll') {
      state = rollDice(state, dice);
    } else if (focus === 'road') {
      isRouteArmed = true;
    } else if (focus === 'end-turn') {
      state = endTurn(state);
    } else if (state.pendingStealVictimIds.length > 0) {
      state = stealFromVictim(state, state.pendingStealVictimIds[0]);
    } else if (target?.kind === 'vertex') {
      state = placeSetupSettlement(state, target.id);
    } else if (target?.kind === 'hex') {
      state = moveRobber(state, target.id);
      progress = { ...progress, hasMovedRobber: true };
    } else if (target?.kind === 'edge') {
      state = state.setupStep === 'ROAD' ? placeSetupRoad(state, target.id) : buildRoad(state, target.id);
      isRouteArmed = false;
    } else {
      throw new Error(`Hint without a way forward: ${hint.title}`);
    }
    if (wasRoll && state.lastRoll && state.totalRolls > rolls.length) {
      rolls.push({ mine, total: state.lastRoll.total });
    }
  }
  throw new Error(`Never finished: ${titles.join(' > ')}`);
}

describe('guided match', () => {
  it('reaches the three milestones in order by following its own hints', () => {
    for (let match = 0; match < 60; match++) {
      const { state, titles, rolls, milestones } = followHints();
      expect(milestones).toEqual([1, 2, 3, 4]);
      expect(titles).toEqual(
        expect.arrayContaining(['Funda tu primera aldea', 'Traza un camino', 'Tira los dados', 'Construye una ruta', 'Mueve el corsario']),
      );
      // The only 7 is the player's second roll, and the corsair ends up off their islands
      expect(rolls.filter((r) => r.mine).map((r) => r.total === 7)).toEqual([false, true]);
      expect(rolls.filter((r) => !r.mine && r.total === 7)).toEqual([]);
      const robbed = state.board.hexesById[state.board.robberHexId];
      expect(robbed.vertexIds.some((id) => state.buildings[id]?.ownerId === TUTORIAL_PLAYER_ID)).toBe(false);
    }
  });

  it('pays the player on the first roll and then leaves the dice to chance', () => {
    const { state } = followHints();
    expect(getTutorialDice({ ...state, phase: 'ROLL_DICE' }, { ...NEW_TUTORIAL, hasMovedRobber: true })).toBeUndefined();
    expect(getTutorialDice({ ...state, phase: 'MAIN_ACTION' }, NEW_TUTORIAL)).toBeUndefined();
  });
});
