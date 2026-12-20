import { describe, expect, it } from 'vitest';
import {
  createEmptyHand,
  getLegalPirateHexIds,
  getLegalRoadEdges,
  getLegalSettlementVertices,
  getLegalSetupRoadEdges,
  getLegalSetupSettlementVertices,
  getLegalShipEdges,
  getLivingTideTokens,
  getObsidianVeinHexIds,
  getObsidianVeinYield,
  getTotalResourceCards,
  TRADE_ACTION_TYPES,
} from '../../app/src/core/gameEngine.ts';
import type { GameOptions } from '../../app/src/core/gameOptions.ts';
import { ENCLAVE_TYPES, getTideStatus, TIDE_TURNS } from '../../app/src/core/obsidianRules.ts';
import type { GameState, ResourceHand } from '../../app/src/core/types.ts';
import { REACTION_COOLDOWN_MS, REACTIONS } from '../../app/src/core/reactions.ts';
import {
  ABSENT_WAIT_MS,
  FINISHED_IDLE_MS,
  LOBBY_IDLE_MS,
  MATCH_IDLE_MS,
  RoomError,
  RoomManager,
} from './roomManager.ts';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('authoritative RoomManager', () => {
  it('creates 4-letter rooms, supports captain selection, validates turns & player trade responses, filters private state, and supports token reconnection', () => {
    const manager = new RoomManager(createSeededRng(88));

    const hostSession = manager.createRoom('sock-1', 'Elena', 3, 'merchant');
    expect(hostSession.room.code).toMatch(/^[A-Z]{4}$/);
    expect(hostSession.playerId).toBe('p1');

    const p2Session = manager.joinRoom('sock-2', hostSession.room.code, 'Mateo');
    const p3Session = manager.joinRoom('sock-3', hostSession.room.code, 'Sofía');
    const updatedSnap = manager.selectCaptain(hostSession.room.code, 'p2', 'lookout');
    expect(updatedSnap.players.find((p) => p.id === 'p2')?.captainId).toBe('lookout');

    expect(() =>
      manager.joinRoom('sock-4', hostSession.room.code, 'Lucas'),
    ).toThrow();
    expect(() =>
      manager.startGame(hostSession.room.code, p2Session.playerId),
    ).toThrow();

    manager.setReady(hostSession.room.code, 'p2', true);
    manager.setReady(hostSession.room.code, 'p3', true);
    const started = manager.startGame(hostSession.room.code, hostSession.playerId);
    let p1State = started.stateBySocketId.get('sock-1');
    expect(p1State?.players[0].captainId).toBe('merchant');
    expect(p1State?.players[1].captainId).toBe('lookout');
    if (!p1State) return;

    // Out-of-turn action rejected strictly
    const legalV = getLegalSetupSettlementVertices(p1State);
    expect(() =>
      manager.handlePlayerAction(hostSession.room.code, 'p2', {
        type: 'place_setup_settlement',
        vertexId: legalV[0],
      }),
    ).toThrow();

    // Complete setup via socket actions
    for (let step = 0; step < 6; step++) {
      const snap = manager.getRoomSnapshot(hostSession.room.code);
      expect(snap).not.toBeNull();
      const activeIdx = p1State.activePlayerIndex;
      const activeId = p1State.players[activeIdx].id;
      const vId = getLegalSetupSettlementVertices(p1State)[0];
      const s1 = manager.handlePlayerAction(hostSession.room.code, activeId, {
        type: 'place_setup_settlement',
        vertexId: vId,
      });
      const activeAfterS = s1.stateBySocketId.get(`sock-${activeIdx + 1}`)!;
      const eId = getLegalSetupRoadEdges(activeAfterS)[0];
      const s2 = manager.handlePlayerAction(hostSession.room.code, activeId, {
        type: 'place_setup_road',
        edgeId: eId,
      });
      p1State = s2.stateBySocketId.get('sock-1')!;
    }
    expect(p1State.phase).toBe('ROLL_DICE');

    // Roll non-7 (rng(88) rolls until MAIN_ACTION)
    while (p1State.phase === 'ROLL_DICE' || p1State.phase === 'MOVE_ROBBER') {
      if (p1State.phase === 'ROLL_DICE') {
        p1State = manager
          .handlePlayerAction(hostSession.room.code, 'p1', { type: 'roll_dice' })
          .stateBySocketId.get('sock-1')!;
      } else {
        const currentRobber = p1State.board.robberHexId;
        const targetHex = p1State.board.hexes.find((h) => h.id !== currentRobber);
        if (!targetHex) break;
        const targetHexId: string = targetHex.id;
        p1State = manager
          .handlePlayerAction(hostSession.room.code, 'p1', {
            type: 'move_robber',
            hexId: targetHexId,
          })
          .stateBySocketId.get('sock-1')!;
      }
    }

    // Reconnection test + trade response by non-active rival
    const disconnectedSnap = manager.disconnectSocket('sock-2');
    expect(disconnectedSnap?.players.find((p) => p.id === 'p2')?.connected).toBe(false);

    const reconnected = manager.joinRoom(
      'sock-2-new',
      hostSession.room.code,
      'Mateo',
      p2Session.sessionToken,
    );
    expect(reconnected.reconnected).toBe(true);
    expect(reconnected.gameState).not.toBeNull();
    if (reconnected.gameState) {
      expect(getTotalResourceCards(reconnected.gameState.players[0].resources)).toBe(0);
    }

    // Find a resource p1 holds to test PROPOSE + REJECT by p3
    const p1Res = (['wood', 'brick', 'sheep', 'wheat', 'ore'] as const).find(
      (r) => p1State.players[0].resources[r] > 0,
    );
    if (p1Res) {
      const reqRes = p1Res === 'wood' ? 'ore' : 'wood';
      const proposed = manager.handlePlayerAction(hostSession.room.code, 'p1', {
        type: TRADE_ACTION_TYPES.PROPOSE,
        toPlayerId: 'p3',
        offering: { ...createEmptyHand(), [p1Res]: 1 },
        requesting: { ...createEmptyHand(), [reqRes]: 1 },
      });
      expect(proposed.stateBySocketId.get('sock-3')?.activeTradeOffer?.toPlayerId).toBe('p3');

      const rejected = manager.handlePlayerAction(hostSession.room.code, p3Session.playerId, {
        type: TRADE_ACTION_TYPES.REJECT,
      });
      expect(rejected.stateBySocketId.get('sock-1')?.activeTradeOffer).toBeNull();
    }
  });

  it('lets only the host set match options before the start and applies them to the game', () => {
    const manager = new RoomManager(createSeededRng(5));
    const { room } = manager.createRoom('sock-1', 'Elena', 3, undefined, {
      victoryTarget: 8,
      mapMode: 'random',
    });
    expect(room.options).toEqual({ victoryTarget: 8, mapMode: 'random' });
    manager.joinRoom('sock-2', room.code, 'Mateo');
    manager.joinRoom('sock-3', room.code, 'Sofía');

    expect(() => manager.updateRoomOptions(room.code, 'p2', { victoryTarget: 12 })).toThrow();
    const updated = manager.updateRoomOptions(room.code, 'p1', { victoryTarget: 12 });
    expect(updated.options).toEqual({ victoryTarget: 12, mapMode: 'random' });

    // Unknown values from the wire never reach the game
    const invalid = { victoryTarget: 1, mapMode: 'cheat' } as never;
    expect(manager.updateRoomOptions(room.code, 'p1', invalid).options).toEqual(updated.options);

    manager.setReady(room.code, 'p2', true);
    manager.setReady(room.code, 'p3', true);
    const state = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-2');
    expect(state?.victoryTarget).toBe(12);
    expect(state?.board.mapMode).toBe('random');
    expect(() => manager.updateRoomOptions(room.code, 'p1', { victoryTarget: 8 })).toThrow();
  });

  it('plays the fog scenario without telling anyone what it hides', () => {
    const manager = new RoomManager(createSeededRng(8));
    const { room } = manager.createRoom('sock-1', 'Elena', 3, 'shipowner', { mapMode: 'fog' });
    expect(room.options.mapMode).toBe('fog');
    expect(room.players[0].captainId).toBe('shipowner');
    manager.joinRoom('sock-2', room.code, 'Mateo');
    expect(manager.selectCaptain(room.code, 'p2', 'astronomer').players[1].captainId).toBe('astronomer');
    manager.setReady(room.code, 'p2', true);

    const started = manager.startGame(room.code, 'p1').stateBySocketId;
    const board = started.get('sock-1')!.board;
    const isMasked = (hex: (typeof board.hexes)[number]) =>
      hex.terrain === 'desert' && hex.numberToken === null;
    for (const state of started.values()) {
      const hidden = state.board.hexes.filter((h) => h.isHidden);
      expect(hidden).toHaveLength(12);
      expect(hidden.every(isMasked)).toBe(true);
      expect(hidden.every((h) => isMasked(state.board.hexesById[h.id]))).toBe(true);
    }

    const corner = board.vertices.find((v) => v.adjacentHexIds.length === 1)!;
    const update = manager.handlePlayerAction(room.code, 'p1', {
      type: 'place_setup_settlement',
      vertexId: corner.id,
    });
    for (const state of update.stateBySocketId.values()) {
      const found = state.board.hexesById[corner.adjacentHexIds[0]];
      expect(found.isHidden).toBeUndefined();
      expect(isMasked(found)).toBe(false);
      expect(state.board.hexes.filter((h) => h.isHidden)).toHaveLength(11);
      expect(state.lastDiscovery?.playerId).toBe('p1');
      expect(state.players[0].publicResourceCount).toBe(1);
    }
  });

  it('starts the obsidian isle and keeps the default captains for bots', () => {
    const manager = new RoomManager(createSeededRng(9));
    const { room } = manager.createRoom('sock-1', 'Elena', 4, 'astronomer', { mapMode: 'obsidian_isle' });
    for (let i = 0; i < 3; i++) manager.addBot(room.code, 'p1', 'navigator');
    expect(manager.getRoomSnapshot(room.code)?.players.map((p) => p.captainId)).toEqual([
      'astronomer',
      'cartographer',
      'merchant',
      'forger',
    ]);
    const state = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-1');
    expect(state?.board.hexes.filter((h) => h.isRich)).toHaveLength(1);
  });

  it('relays quick reactions from any seat without touching the game', () => {
    let now = 1_000;
    const manager = new RoomManager(createSeededRng(11), () => now);
    const { room } = manager.createRoom('sock-1', 'Elena', 3);
    manager.joinRoom('sock-2', room.code, 'Mateo');
    expect(() => manager.sendReaction(room.code, 'p1', 'good_deal')).toThrow(/no ha comenzado/);
    manager.setReady(room.code, 'p2', true);
    manager.startGame(room.code, 'p1');
    // It is p1's turn, but p2 may talk
    const before = JSON.stringify(manager.getRoomSnapshot(room.code));
    for (const { id } of REACTIONS) {
      expect(manager.sendReaction(room.code, 'p2', id)).toEqual({ playerId: 'p2', reactionId: id });
      now += REACTION_COOLDOWN_MS;
    }
    expect(JSON.stringify(manager.getRoomSnapshot(room.code))).toBe(before);
  });

  it('rejects unknown reactions, strangers and floods', () => {
    let now = 1_000;
    const manager = new RoomManager(createSeededRng(12), () => now);
    const { room } = manager.createRoom('sock-1', 'Elena', 3);
    manager.addBot(room.code, 'p1', 'navigator');
    manager.startGame(room.code, 'p1');

    for (const invalid of ['<b>hola</b>', '', undefined, null, 'toString']) {
      expect(() => manager.sendReaction(room.code, 'p1', invalid as never)).toThrow(/no válida/);
    }
    expect(() => manager.sendReaction(room.code, 'p4', 'good_deal')).toThrow();
    expect(() => manager.sendReaction('ZZZZ', 'p1', 'good_deal')).toThrow();

    manager.sendReaction(room.code, 'p1', 'good_deal');
    now += REACTION_COOLDOWN_MS - 1;
    expect(() => manager.sendReaction(room.code, 'p1', 'well_played')).toThrow(/Espera/);
    now += 1;
    expect(manager.sendReaction(room.code, 'p1', 'well_played').reactionId).toBe('well_played');
  });

  it('keeps defaults for clients that do not send options', () => {
    const manager = new RoomManager(createSeededRng(6));
    const { room } = manager.createRoom('sock-1', 'Elena', 3);
    expect(room.options).toEqual({ victoryTarget: 10, mapMode: 'balanced' });
  });

  it('tracks ready state, reuses freed seats and hands the host role over', () => {
    const manager = new RoomManager(createSeededRng(7));
    const { room } = manager.createRoom('sock-1', 'Elena', 4);
    manager.joinRoom('sock-2', room.code, 'Mateo');
    manager.joinRoom('sock-3', room.code, 'Sofía');
    const readyOf = (snap: { players: readonly { id: string; ready: boolean }[] }) =>
      snap.players.map((p) => `${p.id}:${p.ready}`);

    expect(readyOf(manager.setReady(room.code, 'p2', true))).toEqual(['p1:true', 'p2:true', 'p3:false']);
    // Changing the rules asks everybody to confirm again
    expect(readyOf(manager.updateRoomOptions(room.code, 'p1', { victoryTarget: 8 }))).toEqual([
      'p1:true',
      'p2:false',
      'p3:false',
    ]);

    manager.leaveRoom('sock-2');
    const rejoined = manager.joinRoom('sock-4', room.code, 'Lucas');
    expect(rejoined.playerId).toBe('p2');
    expect(new Set(rejoined.room.players.map((p) => p.color)).size).toBe(3);

    const afterHostLeft = manager.leaveRoom('sock-1');
    expect(afterHostLeft?.hostPlayerId).toBe('p3');
    expect(() => manager.startGame(room.code, 'p3')).toThrow();
  });
});

/** A manager with a clock the test moves by hand. */
function createTimedManager(seed: number) {
  let time = 1_000;
  const manager = new RoomManager(createSeededRng(seed), () => time);
  return {
    manager,
    advance: (ms: number) => {
      time += ms;
    },
    /** Jumps to the next bot move or timeout and plays it. */
    runNext: (code: string) => {
      const delay = manager.getAutomationDelay(code);
      if (delay === null) return null;
      time += delay;
      return manager.runAutomation(code);
    },
  };
}

/** Lets the clock and the bots play until the host can act in MAIN_ACTION. */
function runUntilHostMainAction(
  runNext: (code: string) => { readonly stateBySocketId: ReadonlyMap<string, GameState> } | null,
  code: string,
): GameState {
  for (let i = 0; i < 400; i++) {
    const state = runNext(code)?.stateBySocketId.get('sock-1');
    if (state?.phase === 'MAIN_ACTION' && state.activePlayerIndex === 0) return state;
  }
  throw new Error('The host never reached MAIN_ACTION');
}

const hand = (patch: Partial<ResourceHand>): ResourceHand => ({ ...createEmptyHand(), ...patch });

describe('lobby crew', () => {
  it('lets only the host add and remove bots, up to the room size', () => {
    const { manager } = createTimedManager(11);
    const { room } = manager.createRoom('sock-1', 'Elena', 4);
    manager.joinRoom('sock-2', room.code, 'Mateo');

    expect(() => manager.addBot(room.code, 'p2', 'navigator')).toThrow();
    expect(() => manager.addBot(room.code, 'p1', 'genius' as never)).toThrow();

    manager.addBot(room.code, 'p1', 'apprentice');
    const full = manager.addBot(room.code, 'p1', 'strategist');
    expect(full.players.map((p) => p.botLevel ?? null)).toEqual([
      null,
      null,
      'apprentice',
      'strategist',
    ]);
    expect(full.players.filter((p) => p.isBot).every((p) => p.ready && p.connected)).toBe(true);
    expect(new Set(full.players.map((p) => p.color)).size).toBe(4);
    expect(() => manager.addBot(room.code, 'p1', 'navigator')).toThrow();
    expect(() => manager.joinRoom('sock-3', room.code, 'Lucas')).toThrow();

    // Guests cannot remove anybody, and the host cannot remove a connected person
    expect(() => manager.removeSeat(room.code, 'p2', 'p3')).toThrow();
    expect(() => manager.removeSeat(room.code, 'p1', 'p2')).toThrow();
    expect(() => manager.removeSeat(room.code, 'p1', 'p1')).toThrow();
    manager.removeSeat(room.code, 'p1', 'p3');
    expect(manager.joinRoom('sock-3', room.code, 'Lucas').playerId).toBe('p3');
  });

  it('never leaves a bot as host nor keeps a room with only bots', () => {
    const { manager } = createTimedManager(12);
    const { room } = manager.createRoom('sock-1', 'Elena', 4);
    manager.addBot(room.code, 'p1', 'navigator');
    manager.joinRoom('sock-2', room.code, 'Mateo');
    expect(manager.leaveRoom('sock-1')?.hostPlayerId).toBe('p3');
    expect(manager.leaveRoom('sock-2')).toBeNull();
    expect(manager.getRoomSnapshot(room.code)).toBeNull();
  });

  it('starts with 2 participants once every guest is ready', () => {
    const { manager } = createTimedManager(13);
    const { room } = manager.createRoom('sock-1', 'Elena', 4);
    expect(() => manager.startGame(room.code, 'p1')).toThrow('2 participantes');

    manager.joinRoom('sock-2', room.code, 'Mateo');
    expect(() => manager.startGame(room.code, 'p1')).toThrow('listos');
    manager.setReady(room.code, 'p2', true);
    manager.setReady(room.code, 'p2', false);
    expect(() => manager.startGame(room.code, 'p1')).toThrow('listos');
    manager.setReady(room.code, 'p2', true);

    // A guest who lost the connection is not ready, but the host can free the seat
    manager.disconnectSocket('sock-2');
    expect(() => manager.startGame(room.code, 'p1')).toThrow('listos');
    manager.removeSeat(room.code, 'p1', 'p2');

    manager.addBot(room.code, 'p1', 'strategist');
    const state = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-1');
    expect(state?.players.map((p) => p.isBot)).toEqual([false, true]);
    expect(state?.players[1].botLevel).toBe('strategist');
    expect(() => manager.addBot(room.code, 'p1', 'navigator')).toThrow();
  });
});

describe('server-driven turns', () => {
  it('plays bot turns one paced step at a time and hands the turn back', () => {
    const { manager, advance } = createTimedManager(21);
    const { room } = manager.createRoom('sock-1', 'Elena', 3);
    manager.addBot(room.code, 'p1', 'navigator');
    manager.addBot(room.code, 'p1', 'apprentice');
    let state = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-1')!;
    // It is the host's turn and there is no limit: nothing to automate
    expect(manager.getAutomationDelay(room.code)).toBeNull();

    state = manager.handlePlayerAction(room.code, 'p1', {
      type: 'place_setup_settlement',
      vertexId: getLegalSetupSettlementVertices(state)[0],
    }).stateBySocketId.get('sock-1')!;
    state = manager.handlePlayerAction(room.code, 'p1', {
      type: 'place_setup_road',
      edgeId: getLegalSetupRoadEdges(state)[0],
    }).stateBySocketId.get('sock-1')!;

    const delay = manager.getAutomationDelay(room.code)!;
    expect(delay).toBeGreaterThanOrEqual(500);
    expect(manager.runAutomation(room.code)).toBeNull();

    // Two bots place twice each (settlement + road) before the host's second placement
    let steps = 0;
    while (manager.getAutomationDelay(room.code) !== null) {
      advance(manager.getAutomationDelay(room.code)!);
      state = manager.runAutomation(room.code)!.stateBySocketId.get('sock-1')!;
      steps += 1;
    }
    expect(steps).toBe(8);
    expect(state.phase).toBe('SETUP_ROUND_2');
    expect(state.activePlayerIndex).toBe(0);
  });

  it('pauses while nobody is connected and resumes on reconnection', () => {
    const { manager, advance } = createTimedManager(22);
    const host = manager.createRoom('sock-1', 'Elena', 3, undefined, { turnLimitSeconds: 60 });
    const { code } = host.room;
    manager.addBot(code, 'p1', 'navigator');
    manager.startGame(code, 'p1');
    expect(manager.getAutomationDelay(code)).toBe(60_000);

    manager.disconnectSocket('sock-1');
    advance(300_000);
    expect(manager.getAutomationDelay(code)).toBeNull();
    expect(manager.runAutomation(code)).toBeNull();

    manager.joinRoom('sock-9', code, 'Elena', host.sessionToken);
    expect(manager.getAutomationDelay(code)).toBe(60_000);
  });

  it('rolls for whoever lets the time run out and then passes the turn', () => {
    const { manager, advance, runNext } = createTimedManager(23);
    const { room } = manager.createRoom('sock-1', 'Elena', 3, undefined, { turnLimitSeconds: 90 });
    const { code } = room;
    expect(room.options.turnLimitSeconds).toBe(90);
    expect(manager.updateRoomOptions(code, 'p1', { turnLimitSeconds: 60 }).options.turnLimitSeconds).toBe(60);
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    expect(manager.startGame(code, 'p1').snapshot.turnRemainingMs).toBe(60_000);

    // Nobody touches the board: the clock alone completes the opening
    let state: GameState | undefined;
    for (let i = 0; i < 8; i++) state = runNext(code)?.stateBySocketId.get('sock-1');
    expect(state?.phase).toBe('ROLL_DICE');
    expect(manager.getAutomationDelay(code)).toBe(60_000);

    advance(59_999);
    expect(manager.runAutomation(code)).toBeNull();
    const rolled = runNext(code)!;
    expect(rolled.stateBySocketId.get('sock-1')?.lastRoll).not.toBeNull();
    expect(rolled.stateBySocketId.get('sock-1')?.phase).not.toBe('ROLL_DICE');
    expect(rolled.snapshot.turnRemainingMs).toBe(15_000);

    for (let i = 0; i < 5; i++) {
      state = runNext(code)?.stateBySocketId.get('sock-1');
      if (state?.activePlayerIndex === 1) break;
    }
    expect(state?.activePlayerIndex).toBe(1);
    expect(state?.phase).toBe('ROLL_DICE');
    expect(manager.getRoomSnapshot(code)?.turnRemainingMs).toBe(60_000);
  });

  it('does not refill the clock when the player acts, and can be switched off', () => {
    const { manager, advance } = createTimedManager(24);
    const { room } = manager.createRoom('sock-1', 'Elena', 3, undefined, { turnLimitSeconds: 60 });
    manager.addBot(room.code, 'p1', 'navigator');
    const state = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-1')!;
    advance(20_000);
    const update = manager.handlePlayerAction(room.code, 'p1', {
      type: 'place_setup_settlement',
      vertexId: getLegalSetupSettlementVertices(state)[0],
    });
    expect(update.snapshot.turnRemainingMs).toBe(40_000);

    const other = manager.createRoom('sock-2', 'Mateo', 3, undefined, { turnLimitSeconds: 60 });
    const off = manager.updateRoomOptions(other.room.code, 'p1', { turnLimitSeconds: 0 });
    expect(off.options.turnLimitSeconds).toBeUndefined();
  });

  it('plays whole matches with bots and an absent person without getting stuck', () => {
    for (const seed of [31, 32, 33, 34, 35]) {
      const { manager, runNext } = createTimedManager(seed);
      const { room } = manager.createRoom('sock-1', 'Elena', 4, undefined, {
        turnLimitSeconds: 60,
        victoryTarget: 8,
      });
      manager.addBot(room.code, 'p1', 'apprentice');
      manager.addBot(room.code, 'p1', 'navigator');
      manager.addBot(room.code, 'p1', 'strategist');
      manager.startGame(room.code, 'p1');
      let phase = '';
      for (let i = 0; i < 6000 && phase !== 'GAME_OVER'; i++) {
        const update = runNext(room.code);
        expect(update).not.toBeNull();
        phase = update!.stateBySocketId.get('sock-1')!.phase;
      }
      expect(phase).toBe('GAME_OVER');
      expect(manager.getAutomationDelay(room.code)).toBeNull();
    }
  });
});

describe('online trading', () => {
  /** Host with two people aboard, in MAIN_ACTION, plus a hand that the table can trade. */
  function setUpTrade(seed: number) {
    const timed = createTimedManager(seed);
    const { manager, runNext } = timed;
    const { code } = manager.createRoom('sock-1', 'Elena', 3, undefined, { turnLimitSeconds: 60 }).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.joinRoom('sock-3', code, 'Sofía');
    manager.setReady(code, 'p2', true);
    manager.setReady(code, 'p3', true);
    manager.startGame(code, 'p1');
    const resources = ['wood', 'brick', 'sheep', 'wheat', 'ore'] as const;
    for (let i = 0; i < 400; i++) {
      const update = runNext(code)!;
      const [host, p2, p3] = ['sock-1', 'sock-2', 'sock-3'].map(
        (id, idx) => update.stateBySocketId.get(id)!.players[idx].resources,
      );
      const state = update.stateBySocketId.get('sock-1')!;
      if (state.phase !== 'MAIN_ACTION' || state.activePlayerIndex !== 0) continue;
      const ask = resources.find((r) => p2[r] > 0 && p3[r] > 0);
      const give = resources.find((r) => r !== ask && host[r] > 0);
      if (ask && give) return { manager, code, ask, give, host, p3 };
    }
    throw new Error('No tradeable hand found');
  }

  it('lets the active player close an open offer with whoever accepted', () => {
    const { manager, code, ask, give, host, p3 } = setUpTrade(41);
    const offered = manager.handlePlayerAction(code, 'p1', {
      type: TRADE_ACTION_TYPES.PROPOSE,
      toPlayerId: null,
      offering: hand({ [give]: 1 }),
      requesting: hand({ [ask]: 1 }),
    });
    const offerId = offered.stateBySocketId.get('sock-2')!.activeTradeOffer!.id;

    expect(() =>
      manager.handlePlayerAction(code, 'p1', { type: TRADE_ACTION_TYPES.CONFIRM, withPlayerId: 'p3' }),
    ).toThrow();
    expect(() =>
      manager.handlePlayerAction(code, 'p2', { type: TRADE_ACTION_TYPES.ACCEPT, offerId: 'tr:old' }),
    ).toThrow('ya no está disponible');

    manager.handlePlayerAction(code, 'p2', { type: TRADE_ACTION_TYPES.ACCEPT, offerId });
    const both = manager.handlePlayerAction(code, 'p3', { type: TRADE_ACTION_TYPES.ACCEPT, offerId });
    const seen = both.stateBySocketId.get('sock-1')!;
    expect(seen.activeTradeOffer?.acceptedByPlayerIds).toEqual(['p2', 'p3']);
    expect(seen.players[0].resources).toEqual(host);

    // Somebody can still change their mind, and only the proposer closes the deal
    const changed = manager.handlePlayerAction(code, 'p2', { type: TRADE_ACTION_TYPES.REJECT, offerId });
    expect(changed.stateBySocketId.get('sock-1')?.activeTradeOffer?.acceptedByPlayerIds).toEqual(['p3']);
    expect(() =>
      manager.handlePlayerAction(code, 'p3', { type: TRADE_ACTION_TYPES.CONFIRM, withPlayerId: 'p3' }),
    ).toThrow();

    const closed = manager.handlePlayerAction(code, 'p1', {
      type: TRADE_ACTION_TYPES.CONFIRM,
      withPlayerId: 'p3',
      offerId,
    });
    expect(closed.stateBySocketId.get('sock-1')?.activeTradeOffer).toBeNull();
    expect(closed.stateBySocketId.get('sock-1')?.players[0].resources[ask]).toBe(host[ask] + 1);
    expect(closed.stateBySocketId.get('sock-3')?.players[2].resources[give]).toBe(p3[give] + 1);
  });

  it('closes a targeted offer as soon as its only recipient accepts', () => {
    const { manager, code, ask, give, host } = setUpTrade(42);
    manager.handlePlayerAction(code, 'p1', {
      type: TRADE_ACTION_TYPES.PROPOSE,
      toPlayerId: 'p2',
      offering: hand({ [give]: 1 }),
      requesting: hand({ [ask]: 1 }),
    });
    const closed = manager.handlePlayerAction(code, 'p2', { type: TRADE_ACTION_TYPES.ACCEPT });
    expect(closed.stateBySocketId.get('sock-1')?.activeTradeOffer).toBeNull();
    expect(closed.stateBySocketId.get('sock-1')?.players[0].resources[give]).toBe(host[give] - 1);
  });

  it('rejects hands with negative amounts', () => {
    const { manager, code, ask, give } = setUpTrade(43);
    expect(() =>
      manager.handlePlayerAction(code, 'p1', {
        type: TRADE_ACTION_TYPES.PROPOSE,
        toPlayerId: null,
        offering: { ...hand({ [give]: 2 }), [ask]: -1 },
        requesting: hand({ [ask]: 1 }),
      }),
    ).toThrow('inválida');
  });

  it('gets an answer from every bot without taking the turn away', () => {
    const { manager, runNext } = createTimedManager(44);
    const { code } = manager.createRoom('sock-1', 'Elena', 4, undefined, { turnLimitSeconds: 60 }).room;
    manager.addBot(code, 'p1', 'navigator');
    manager.addBot(code, 'p1', 'strategist');
    manager.startGame(code, 'p1');
    let state = runUntilHostMainAction(runNext, code);
    while (Object.values(state.players[0].resources).every((n) => n === 0)) {
      state = runUntilHostMainAction(runNext, code);
    }
    const give = (['wood', 'brick', 'sheep', 'wheat', 'ore'] as const).find(
      (r) => state.players[0].resources[r] > 0,
    )!;
    manager.handlePlayerAction(code, 'p1', {
      type: TRADE_ACTION_TYPES.PROPOSE,
      toPlayerId: null,
      offering: hand({ [give]: 1 }),
      requesting: hand({ [give === 'ore' ? 'wood' : 'ore']: 1 }),
    });
    const first = runNext(code)!.stateBySocketId.get('sock-1')!;
    const second = runNext(code)!.stateBySocketId.get('sock-1')!;
    for (const next of [first, second]) {
      expect(next.activePlayerIndex).toBe(0);
      expect(next.phase).toBe('MAIN_ACTION');
    }
    const offer = second.activeTradeOffer;
    if (offer && !offer.isCounter) {
      expect((offer.acceptedByPlayerIds?.length ?? 0) + offer.rejectedByPlayerIds.length).toBe(2);
    }
  });
});

describe('Gran Flota rooms', () => {
  const CARD = { sheep: 1, wheat: 1, ore: 1 };

  /** Six people on board, with the opening placements done by the overdue clock. */
  function startSixPeople(seed: number) {
    const timed = createTimedManager(seed);
    const { manager, runNext } = timed;
    const { code } = manager.createRoom('sock-1', 'Elena', 6, undefined, { turnLimitSeconds: 60 }).room;
    for (let seat = 2; seat <= 6; seat++) {
      manager.joinRoom(`sock-${seat}`, code, `Navegante ${seat}`);
      manager.setReady(code, `p${seat}`, true);
    }
    let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
    return {
      ...timed,
      code,
      /** Lets the clock run until `isReached`, as seen by the host. */
      runUntil: (isReached: (state: GameState) => boolean) => {
        for (let i = 0; i < 600 && !isReached(state); i++) {
          state = runNext(code)!.stateBySocketId.get('sock-1')!;
        }
        expect(isReached(state)).toBe(true);
        return state;
      },
    };
  }

  it('seats six people or bots, each with a colour, and refuses the seventh', () => {
    const { manager } = createTimedManager(51);
    const { room } = manager.createRoom('sock-1', 'Elena', 6);
    expect(room.maxPlayers).toBe(6);
    expect(room.options.grandFleet).toBe(true);
    // The big map cannot be switched off in a room for six
    expect(manager.updateRoomOptions(room.code, 'p1', { grandFleet: false }).options.grandFleet).toBe(true);

    for (let seat = 2; seat <= 4; seat++) manager.joinRoom(`sock-${seat}`, room.code, '');
    manager.addBot(room.code, 'p1', 'navigator');
    const full = manager.addBot(room.code, 'p1', 'strategist');
    expect(full.players.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    expect(new Set(full.players.map((p) => p.color)).size).toBe(6);
    expect(() => manager.joinRoom('sock-7', room.code, 'Siete')).toThrow('completa');
    expect(() => manager.addBot(room.code, 'p1', 'navigator')).toThrow('completa');

    for (let seat = 2; seat <= 4; seat++) manager.setReady(room.code, `p${seat}`, true);
    const state = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-1')!;
    expect(state.players).toHaveLength(6);
    expect(state.board.hexes).toHaveLength(30);
  });

  it('keeps classic rooms on 19 hexes unless the host chooses the expansion', () => {
    const { manager } = createTimedManager(52);
    const hexCount = (maxPlayers: 4, options: { readonly grandFleet?: boolean }, socket: string) => {
      const { code } = manager.createRoom(socket, 'Elena', maxPlayers, undefined, options).room;
      for (let i = 0; i < 3; i++) manager.addBot(code, 'p1', 'navigator');
      expect(() => manager.addBot(code, 'p1', 'navigator')).toThrow('completa');
      return manager.startGame(code, 'p1').stateBySocketId.get(socket)!.board.hexes.length;
    };
    expect(hexCount(4, {}, 'sock-a')).toBe(19);
    expect(hexCount(4, { grandFleet: true }, 'sock-b')).toBe(30);
    expect(manager.createRoom('sock-c', 'Elena', 40 as never).room.maxPlayers).toBe(4);
  });

  it('gives each rival a short clock to build after every turn', () => {
    const { manager, code, runUntil, runNext, advance } = startSixPeople(53);
    const state = runUntil((s) => s.phase === 'SPECIAL_BUILD');
    const builder = state.players[state.activePlayerIndex];
    expect(builder.id).not.toBe(state.specialBuild?.turnOwnerId);
    expect(manager.getRoomSnapshot(code)!.turnRemainingMs).toBe(20_000);
    expect(state.specialBuild?.waitingPlayerIds).toEqual([]);

    // Only the builder may act, and never trade
    const other = state.players.find((p) => p.id !== builder.id)!;
    expect(() => manager.handlePlayerAction(code, other.id, { type: 'end_turn' })).toThrow('No es tu turno');
    expect(() =>
      manager.handlePlayerAction(code, builder.id, { type: 'redeem_tide', receiveResource: 'ore' }),
    ).toThrow();

    // Time runs out: the next rival builds, or the next turn begins
    advance(19_000);
    expect(manager.runAutomation(code)).toBeNull();
    const after = runNext(code)!.stateBySocketId.get('sock-1')!;
    expect(`${after.phase}:${after.activePlayerIndex}`).not.toBe(`SPECIAL_BUILD:${state.activePlayerIndex}`);
  });

  it('lets a rival buy a card and pass, without refilling the clock', () => {
    const { manager, code, runUntil, advance } = startSixPeople(54);
    const canBuy = (s: GameState) => {
      if (s.phase !== 'SPECIAL_BUILD') return false;
      const id = s.players[s.activePlayerIndex].id;
      const own = manager.joinRoom(`sock-${id.slice(1)}`, code, '', tokens.get(id)).gameState!;
      const hand = own.players[own.activePlayerIndex].resources;
      return Object.entries(CARD).every(([res, n]) => hand[res as keyof ResourceHand] >= n);
    };
    const tokens = new Map<string, string>();
    // Session tokens are private: read them from the room the manager keeps
    const rooms = (manager as unknown as {
      rooms: Map<string, { players: { id: string; sessionToken: string }[] }>;
    }).rooms;
    for (const p of rooms.get(code)!.players) tokens.set(p.id, p.sessionToken);

    const state = runUntil(canBuy);
    const { id } = state.players[state.activePlayerIndex];
    advance(5_000);
    const bought = manager.handlePlayerAction(code, id, { type: 'buy_maneuver' });
    expect(bought.snapshot.turnRemainingMs).toBe(15_000);
    const seen = bought.stateBySocketId.get(`sock-${id.slice(1)}`)!;
    expect(seen.phase).toBe('SPECIAL_BUILD');
    expect(seen.players[seen.activePlayerIndex].maneuverCards).toHaveLength(1);

    const passed = manager.handlePlayerAction(code, id, { type: 'end_turn' }).stateBySocketId.get('sock-1')!;
    expect(passed.players[passed.activePlayerIndex].id).not.toBe(id);
  });

  it('plays a whole match of one idle person and five bots', () => {
    const { manager, runNext } = createTimedManager(55);
    const { code } = manager.createRoom('sock-1', 'Elena', 6, undefined, {
      victoryTarget: 8,
      turnLimitSeconds: 60,
    }).room;
    for (let i = 0; i < 5; i++) manager.addBot(code, 'p1', 'strategist');
    let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
    const builders = new Set<string>();
    for (let i = 0; i < 12_000 && state.phase !== 'GAME_OVER'; i++) {
      state = runNext(code)!.stateBySocketId.get('sock-1')!;
      if (state.phase === 'SPECIAL_BUILD') builders.add(state.players[state.activePlayerIndex].id);
    }
    expect(state.phase).toBe('GAME_OVER');
    expect(builders.size).toBe(6);
    expect(manager.getAutomationDelay(code)).toBeNull();
  });
});

describe('Rutas y Corsarios rooms', () => {
  /** Two people and a bot past the opening, with the state that the server keeps at hand. */
  function startVoyage(seed: number, options: Parameters<RoomManager['updateRoomOptions']>[2] = {}) {
    const timed = createTimedManager(seed);
    const { manager, runNext } = timed;
    const { code } = manager.createRoom('sock-1', 'Elena', 3, 'merchant', {
      corsairRoutes: true,
      turnLimitSeconds: 60,
      ...options,
    }).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    manager.addBot(code, 'p1', 'navigator');
    let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
    while (state.phase !== 'ROLL_DICE') state = runNext(code)!.stateBySocketId.get('sock-1')!;
    const room = (manager as unknown as { rooms: Map<string, { gameState: GameState }> }).rooms.get(code)!;
    return {
      ...timed,
      code,
      room,
      patch: (patch: Partial<GameState>) => {
        room.gameState = { ...room.gameState, ...patch };
        return room.gameState;
      },
    };
  }

  const rich = (state: GameState, playerId: string, hand: Partial<ResourceHand>) =>
    state.players.map((p) => (p.id === playerId ? { ...p, resources: { ...createEmptyHand(), ...hand } } : p));

  it('lets the host choose the expansion, which deals its own archipelago', () => {
    const { manager } = createTimedManager(61);
    const { room } = manager.createRoom('sock-1', 'Elena', 4, undefined, { mapMode: 'fog' });
    expect(room.options.corsairRoutes).toBeUndefined();
    const chosen = manager.updateRoomOptions(room.code, 'p1', { corsairRoutes: true });
    expect(chosen.options).toMatchObject({ corsairRoutes: true, mapMode: 'balanced' });
    manager.joinRoom('sock-2', room.code, 'Mateo');
    expect(() => manager.updateRoomOptions(room.code, 'p2', { corsairRoutes: false })).toThrow('anfitrión');
    manager.setReady(room.code, 'p2', true);
    const { board } = manager.startGame(room.code, 'p1').stateBySocketId.get('sock-2')!;
    expect([board.isArchipelago, board.hexes.length]).toEqual([true, 37]);
    expect(board.hexes.filter((h) => h.isObsidianIslet)).toHaveLength(2);

    const six = manager.createRoom('sock-3', 'Sofía', 6, undefined, { corsairRoutes: true }).room;
    for (let i = 0; i < 5; i++) manager.addBot(six.code, 'p1', 'navigator');
    const large = manager.startGame(six.code, 'p1').stateBySocketId.get('sock-3')!;
    expect(large.board.hexes).toHaveLength(61);
  });

  it('launches ships for the active player only and shows them to everyone', () => {
    const { manager, code, room, patch } = startVoyage(62);
    let state = patch({ phase: 'MAIN_ACTION', players: rich(room.gameState, 'p1', { wood: 2, sheep: 1 }) });
    const coast = state.board.vertices.find(
      (v) =>
        v.adjacentHexIds.some((id) => state.board.hexesById[id].isSea && id !== state.board.pirateHexId) &&
        v.adjacentHexIds.some((id) => !state.board.hexesById[id].isSea),
    )!;
    state = patch({ buildings: { [coast.id]: { ownerId: 'p1', type: 'settlement' } }, roads: {} });
    const edgeId = getLegalShipEdges(state)[0];
    expect(() => manager.handlePlayerAction(code, 'p2', { type: 'build_ship', edgeId })).toThrow('No es tu turno');
    const built = manager.handlePlayerAction(code, 'p1', { type: 'build_ship', edgeId });
    expect(built.stateBySocketId.get('sock-2')!.ships).toEqual({ [edgeId]: 'p1' });
    expect(built.stateBySocketId.get('sock-1')!.players[0].resources).toEqual({ ...createEmptyHand(), wood: 1 });
    expect(() => manager.handlePlayerAction(code, 'p1', { type: 'build_ship', edgeId })).toThrow();
  });

  it('moves the Buque Corsario instead of the corsair and hides what it steals', () => {
    const { manager, code, room, patch } = startVoyage(63);
    patch({ phase: 'MOVE_ROBBER', pendingDiscards: {}, players: rich(room.gameState, 'p2', { ore: 1 }) });
    const hexId = getLegalPirateHexIds(room.gameState)[0];
    patch({ ships: { [room.gameState.board.hexesById[hexId].edgeIds[0]]: 'p2' } });
    expect(() => manager.handlePlayerAction(code, 'p1', { type: 'move_robber', hexId })).toThrow('Buque Corsario');
    const robberHexId = room.gameState.board.robberHexId;
    const moved = manager.handlePlayerAction(code, 'p1', { type: 'move_pirate', hexId });
    const seen = moved.stateBySocketId.get('sock-2')!;
    expect([seen.phase, seen.board.pirateHexId, seen.board.robberHexId]).toEqual(['MAIN_ACTION', hexId, robberHexId]);
    expect(seen.lastSteal).toMatchObject({ thiefId: 'p1', victimId: 'p2', resource: 'ore' });
  });

  it('collects the islet choices out of turn, and chooses for whoever runs out of time', () => {
    const { manager, code, runNext, patch } = startVoyage(64);
    const pending = () =>
      patch({ phase: 'CHOOSE_RESOURCE', activePlayerIndex: 0, pendingIsletChoices: { p1: 1, p2: 1, p3: 1 } });
    const before = pending().players[1].resources.ore;
    const chosen = manager.handlePlayerAction(code, 'p2', { type: 'choose_islet_resource', resource: 'ore' });
    expect(chosen.stateBySocketId.get('sock-2')!.players[1].resources.ore).toBe(before + 1);
    expect(chosen.snapshot.turnRemainingMs).toBe(60_000);
    expect(() =>
      manager.handlePlayerAction(code, 'p2', { type: 'choose_islet_resource', resource: 'ore' }),
    ).toThrow();
    expect(() => manager.handlePlayerAction(code, 'p1', { type: 'end_turn' })).toThrow();

    // The bot answers by itself; the person, when the clock does it for them
    expect(runNext(code)!.stateBySocketId.get('sock-1')!.pendingIsletChoices).toEqual({ p1: 1 });
    expect(manager.getAutomationDelay(code)).toBeGreaterThan(50_000);
    const after = runNext(code)!;
    expect(after.stateBySocketId.get('sock-1')!.phase).toBe('MAIN_ACTION');
    expect(after.snapshot.turnRemainingMs).toBe(60_000);
  });

  it('plays whole matches with bots and two idle people', () => {
    let ships = 0;
    for (let seed = 71; seed <= 80; seed++) {
      const { manager, code, runNext, room } = startVoyage(seed, { victoryTarget: 8 });
      for (let i = 0; i < 8000 && room.gameState.phase !== 'GAME_OVER'; i++) {
        expect(runNext(code)).not.toBeNull();
      }
      expect(room.gameState.phase).toBe('GAME_OVER');
      expect(manager.getAutomationDelay(code)).toBeNull();
      ships += Object.keys(room.gameState.ships ?? {}).length;
    }
    expect(ships).toBeGreaterThan(0);
  });
});

describe('Alianzas rooms', () => {
  const ALLIED = { alliances: true, turnLimitSeconds: 60 } as const;
  const teamsOf = (room: { readonly players: readonly { readonly id: string; readonly teamId?: string }[] }) =>
    Object.fromEntries(room.players.map((p) => [p.id, p.teamId]));

  /** A full room of people past the opening, on the turn of p1, with the state at hand. */
  function startAlliance(seed: number, size: 4 | 6) {
    const timed = createTimedManager(seed);
    const { manager, runNext } = timed;
    const { code } = manager.createRoom('sock-1', 'Elena', size, 'merchant', ALLIED).room;
    for (let seat = 2; seat <= size; seat++) {
      manager.joinRoom(`sock-${seat}`, code, `Navegante ${seat}`);
      manager.setReady(code, `p${seat}`, true);
    }
    let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
    while (state.phase !== 'ROLL_DICE') state = runNext(code)!.stateBySocketId.get('sock-1')!;
    const room = (manager as unknown as { rooms: Map<string, { gameState: GameState }> }).rooms.get(code)!;
    const patch = (next: Partial<GameState>) => {
      room.gameState = { ...room.gameState, ...next };
      return room.gameState;
    };
    return { ...timed, code, room, patch };
  }

  it('deals the teams in joining order and shows them only in this mode', () => {
    const { manager } = createTimedManager(81);
    const { code } = manager.createRoom('sock-1', 'Elena', 4).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    const off = manager.addBot(code, 'p1', 'navigator');
    expect(off.options.alliances).toBeUndefined();
    expect(off.players.some((p) => 'teamId' in p)).toBe(false);

    const on = manager.updateRoomOptions(code, 'p1', { alliances: true });
    expect(on.options.alliances).toBe(true);
    expect(teamsOf(on)).toEqual({ p1: 'amber', p2: 'obsidian', p3: 'amber' });
    expect(teamsOf(manager.addBot(code, 'p1', 'navigator')).p4).toBe('obsidian');
  });

  it('is only for rooms of four or six', () => {
    const { manager } = createTimedManager(82);
    expect(manager.createRoom('sock-3', 'A', 3, undefined, ALLIED).room.options.alliances).toBeUndefined();
    const five = manager.createRoom('sock-5', 'B', 5, undefined, ALLIED).room;
    expect(five.options.alliances).toBeUndefined();
    expect(manager.updateRoomOptions(five.code, 'p1', { alliances: true }).options.alliances).toBeUndefined();
    const six = manager.createRoom('sock-6', 'C', 6, undefined, ALLIED).room;
    expect(six.options).toMatchObject({ alliances: true, grandFleet: true });
  });

  it('lets everyone choose a team, the host arrange them all, and starts with even teams', () => {
    const { manager } = createTimedManager(83);
    const { code } = manager.createRoom('sock-1', 'Elena', 4, undefined, ALLIED).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    expect(() => manager.startGame(code, 'p1')).toThrow('hacen falta 4 navegantes');
    manager.addBot(code, 'p1', 'navigator');
    manager.joinRoom('sock-4', code, 'Lucas');
    manager.setReady(code, 'p4', true);

    // Joining the full Ámbar sends its bot the other way
    const swapped = manager.selectTeam(code, 'p2', 'amber');
    expect(teamsOf(swapped)).toEqual({ p1: 'amber', p2: 'amber', p3: 'obsidian', p4: 'obsidian' });
    expect(swapped.players.find((p) => p.id === 'p2')?.ready).toBe(true);

    // Without a bot to move, the teams wait for somebody else to change
    expect(teamsOf(manager.selectTeam(code, 'p4', 'amber'))).toMatchObject({ p1: 'amber', p2: 'amber', p4: 'amber' });
    expect(() => manager.startGame(code, 'p1')).toThrow('mismo número');
    expect(() => manager.selectTeam(code, 'p4', 'obsidian', 'p2')).toThrow('anfitrión');
    const moved = manager.selectTeam(code, 'p1', 'obsidian', 'p2');
    expect(moved.players.find((p) => p.id === 'p2')).toMatchObject({ teamId: 'obsidian', ready: false });
    expect(() => manager.selectTeam(code, 'p2', 'pirates' as 'amber')).toThrow('no válido');
    expect(() => manager.selectTeam(code, 'p1', 'amber', 'p9')).toThrow('no encontrado');

    manager.setReady(code, 'p2', true);
    const { players } = manager.startGame(code, 'p1').stateBySocketId.get('sock-2')!;
    expect(players.map((p) => [p.id, p.teamId])).toEqual([
      ['p1', 'amber'],
      ['p2', 'obsidian'],
      ['p4', 'amber'],
      ['p3', 'obsidian'],
    ]);
    expect(() => manager.selectTeam(code, 'p2', 'amber')).toThrow('iniciada');
    const classic = manager.createRoom('sock-9', 'Ana', 4).room;
    expect(() => manager.selectTeam(classic.code, 'p1', 'obsidian')).toThrow('Alianzas');
  });

  it.each([
    { size: 4, target: 16 },
    { size: 6, target: 22 },
  ] as const)('hands gifts to an ally and adds up the points with $size people', ({ size, target }) => {
    const { manager, code, room, patch } = startAlliance(84 + size, size);
    expect(room.gameState.victoryTarget).toBe(target);
    const give = (toPlayerId: string | null) =>
      manager.handlePlayerAction(code, 'p1', {
        type: TRADE_ACTION_TYPES.PROPOSE,
        toPlayerId,
        offering: { ...createEmptyHand(), wood: 1 },
        requesting: createEmptyHand(),
      });
    const before = patch({
      phase: 'MAIN_ACTION',
      players: room.gameState.players.map((p) => ({
        ...p,
        resources: { ...createEmptyHand(), ...(p.id === 'p1' ? { wood: 1, wheat: 2, ore: 3 } : {}) },
      })),
    });
    expect(() => give('p2')).toThrow();
    expect(() => give(null)).toThrow();
    const given = give('p3');
    const seen = given.stateBySocketId.get('sock-3')!;
    expect(seen.players.find((p) => p.id === 'p3')!.resources.wood).toBe(1);
    expect(seen.activeTradeOffer).toBeNull();
    expect(seen.lastGift).toMatchObject({ fromPlayerId: 'p1', toPlayerId: 'p3' });
    // Allies do not see each other's hands
    expect(getTotalResourceCards(seen.players.find((p) => p.id === 'p1')!.resources)).toBe(0);

    const missing = target - 1 - (size === 6 ? 14 : 8);
    patch({
      players: room.gameState.players.map((p) =>
        p.id === 'p1' ? { ...p, victoryPoints: missing } : p.teamId === 'amber' ? { ...p, victoryPoints: size === 6 ? 7 : 8 } : p,
      ),
    });
    const vertexId = Object.entries(before.buildings).find(([, b]) => b.ownerId === 'p1')![0];
    const won = manager.handlePlayerAction(code, 'p1', { type: 'build_city', vertexId });
    for (const state of won.stateBySocketId.values()) {
      expect([state.phase, state.winnerTeamId]).toEqual(['GAME_OVER', 'amber']);
    }
    expect(manager.getAutomationDelay(code)).toBeNull();
  });

  it('plays whole 2v2 and 3v3 matches of one idle person and bots, without robbing allies', () => {
    for (const size of [4, 6] as const) {
      for (let seed = 91; seed <= 95; seed++) {
        const { manager, runNext } = createTimedManager(seed);
        const { code } = manager.createRoom('sock-1', 'Elena', size, undefined, ALLIED).room;
        for (let i = 1; i < size; i++) manager.addBot(code, 'p1', 'navigator');
        let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
        const teams = teamsOf(state);
        for (let i = 0; i < 20_000 && state.phase !== 'GAME_OVER'; i++) {
          state = runNext(code)!.stateBySocketId.get('sock-1')!;
          const steal = state.lastSteal;
          if (steal) expect(teams[steal.thiefId]).not.toBe(teams[steal.victimId]);
        }
        expect(state.phase).toBe('GAME_OVER');
        const points = state.players
          .filter((p) => p.teamId === state.winnerTeamId)
          .reduce((sum, p) => sum + p.victoryPoints, 0);
        expect(points).toBeGreaterThanOrEqual(size === 4 ? 16 : 22);
      }
    }
  });
});

describe('Islas de Obsidiana rooms', () => {
  const OBSIDIAN = { ruleset: 'obsidian', turnLimitSeconds: 60 } as const;

  /** Two people past the opening, on the turn of p1, with the state at hand. */
  function startRoom(seed: number, options: Partial<GameOptions> = OBSIDIAN) {
    const timed = createTimedManager(seed);
    const { manager, runNext } = timed;
    const { code } = manager.createRoom('sock-1', 'Elena', 3, 'merchant', options).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
    while (state.phase !== 'ROLL_DICE') state = runNext(code)!.stateBySocketId.get('sock-1')!;
    const room = (manager as unknown as { rooms: Map<string, { gameState: GameState }> }).rooms.get(code)!;
    const give = (playerId: string, cards: Partial<ResourceHand>, patch: Partial<GameState> = {}) => {
      room.gameState = {
        ...room.gameState,
        phase: 'MAIN_ACTION',
        ...patch,
        players: room.gameState.players.map((p) =>
          p.id === playerId ? { ...p, resources: hand(cards) } : p,
        ),
      };
    };
    const portOf = (playerId: string) =>
      Object.entries(room.gameState.buildings).find(
        ([, b]) => b.ownerId === playerId && b.type === 'settlement',
      )![0];
    return { ...timed, code, room, give, portOf };
  }

  it('syncs the ruleset, and leaves rooms of older clients with the classic rules', () => {
    const { manager } = createTimedManager(91);
    const old = manager.createRoom('sock-0', 'Ana', 3).room;
    expect(old.options.ruleset).toBeUndefined();

    const { code, options } = manager.createRoom('sock-1', 'Elena', 3, undefined, OBSIDIAN).room;
    expect(options).toMatchObject(OBSIDIAN);
    expect(manager.joinRoom('sock-2', code, 'Mateo').room.options.ruleset).toBe('obsidian');
    expect(() => manager.updateRoomOptions(code, 'p2', { ruleset: 'classic' })).toThrow();
    // Changing something else keeps it
    expect(manager.updateRoomOptions(code, 'p1', { victoryTarget: 8 }).options.ruleset).toBe('obsidian');
    expect(manager.updateRoomOptions(code, 'p1', { ruleset: 'classic' }).options.ruleset).toBeUndefined();

    manager.setReady(code, 'p2', true);
    const state = manager.startGame(code, 'p1').stateBySocketId.get('sock-2')!;
    expect(getTideStatus(state)).toBeNull();
  });

  it('builds each enclave for everybody to see, with its effects enforced', () => {
    for (const enclave of ENCLAVE_TYPES) {
      const { manager, code, room, give, portOf } = startRoom(92);
      give('p1', { wheat: 2, ore: 3 });
      const vertexId = portOf('p1');
      expect(() =>
        manager.handlePlayerAction(code, 'p2', { type: 'build_city', vertexId: portOf('p2'), enclave }),
      ).toThrow('No es tu turno');
      expect(() =>
        manager.handlePlayerAction(code, 'p1', { type: 'build_city', vertexId, enclave: 'palace' as never }),
      ).toThrow('Elige entre');
      const { stateBySocketId } = manager.handlePlayerAction(code, 'p1', {
        type: 'build_city',
        vertexId,
        enclave,
      });
      for (const socket of ['sock-1', 'sock-2']) {
        expect(stateBySocketId.get(socket)!.buildings[vertexId]).toEqual({
          ownerId: 'p1',
          type: 'city',
          enclave,
        });
      }

      if (enclave === 'market') {
        // El Mercader trades at 3:1, so his Lonja makes it 2:1
        give('p1', { wood: 2 });
        const traded = manager.handlePlayerAction(code, 'p1', {
          type: 'trade_bank',
          giveResource: 'wood',
          receiveResource: 'ore',
        });
        expect(traded.stateBySocketId.get('sock-1')!.players[0].resources).toEqual(hand({ ore: 1 }));
      } else if (enclave === 'shipyard') {
        // No discount on routes any more: a route costs its Teca and its Piedra
        give('p1', { brick: 1 });
        expect(getLegalRoadEdges(room.gameState)).toEqual([]);
        give('p1', { wood: 1, brick: 1 });
        const [edgeId] = getLegalRoadEdges(room.gameState);
        const built = manager.handlePlayerAction(code, 'p1', { type: 'build_road', edgeId });
        expect(built.stateBySocketId.get('sock-1')!.roads[edgeId]).toBe('p1');
      } else if (enclave === 'smugglers') {
        // One Aldea where no route of p1 reaches, and everybody reads it in the log
        give('p1', { wood: 1, brick: 1, sheep: 1, wheat: 1 });
        const far = getLegalSettlementVertices(room.gameState).find(
          (id) => !room.gameState.board.verticesById[id].adjacentEdgeIds.some((e) => room.gameState.roads[e] === 'p1'),
        )!;
        const built = manager.handlePlayerAction(code, 'p1', { type: 'build_settlement', vertexId: far });
        const seen = built.stateBySocketId.get('sock-2')!;
        expect(seen.buildings[far]).toEqual({ ownerId: 'p1', type: 'settlement' });
        expect(seen.players[0].villagesSmuggled).toBe(1);
        expect(seen.logs.some((log) => /Aldea de contrabando/.test(log.message))).toBe(true);
      } else {
        give('p1', { wood: 1 }, { phase: 'MOVE_ROBBER' });
        const sheltered = room.gameState.board.verticesById[vertexId].adjacentHexIds.find(
          (id) => id !== room.gameState.board.robberHexId,
        )!;
        expect(() =>
          manager.handlePlayerAction(code, 'p1', { type: 'move_robber', hexId: sheltered }),
        ).toThrow('Una Fortaleza Costera protege');
      }
    }
  });

  it('chooses for clients that cannot, and takes no enclave in «Travesía Clásica»', () => {
    const modern = startRoom(93);
    modern.give('p1', { wheat: 2, ore: 3 });
    const vertexId = modern.portOf('p1');
    modern.manager.handlePlayerAction(modern.code, 'p1', { type: 'build_city', vertexId });
    expect(ENCLAVE_TYPES).toContain(modern.room.gameState.buildings[vertexId].enclave);
    expect(() =>
      modern.manager.handlePlayerAction(modern.code, 'p1', { type: 'build_city', vertexId: 'nowhere' }),
    ).toThrow();

    const classic = startRoom(93, { turnLimitSeconds: 60 });
    classic.give('p1', { wheat: 2, ore: 3 });
    const port = classic.portOf('p1');
    expect(() =>
      classic.manager.handlePlayerAction(classic.code, 'p1', {
        type: 'build_city',
        vertexId: port,
        enclave: 'market',
      }),
    ).toThrow('Travesía Clásica');
    classic.manager.handlePlayerAction(classic.code, 'p1', { type: 'build_city', vertexId: port });
    expect(classic.room.gameState.buildings[port]).toEqual({ ownerId: 'p1', type: 'city' });
  });

  it('turns the tide for the whole table at once and applies it', () => {
    const { manager, code, room, give } = startRoom(94);
    const seen: string[] = [];
    for (let turn = 1; turn <= 4 * TIDE_TURNS; turn++) {
      const playerId = turn % 2 === 1 ? 'p1' : 'p2';
      give(playerId, {});
      expect(room.gameState.turnSequence).toBe(turn);
      const { stateBySocketId } = manager.handlePlayerAction(code, playerId, { type: 'end_turn' });
      const [mine, theirs] = ['sock-1', 'sock-2'].map((id) => getTideStatus(stateBySocketId.get(id)!)!);
      expect(mine).toEqual(theirs);
      if (mine.turnsLeft === TIDE_TURNS) {
        seen.push(mine.current);
        expect(stateBySocketId.get('sock-2')!.logs[0].message).toMatch(/^Cambia la marea/);
      }
      if (turn === TIDE_TURNS) {
        // Trade winds have just risen on the turn of p1
        give('p1', { brick: 1 });
        const [edgeId] = getLegalRoadEdges(room.gameState);
        manager.handlePlayerAction(code, 'p1', { type: 'build_road', edgeId });
        expect(room.gameState.players[0].resources).toEqual(hand({}));
      }
      if (mine.current === 'blockade' && mine.turnsLeft === TIDE_TURNS) {
        // A blockade makes the 3:1 of El Mercader a 4:1
        give('p1', { wood: 3 }, {
          board: { ...room.gameState.board, ports: [] },
        });
        const trade = { type: 'trade_bank', giveResource: 'wood', receiveResource: 'ore' } as const;
        expect(() => manager.handlePlayerAction(code, 'p1', trade)).toThrow('Necesitas 4');
      }
    }
    expect(seen).toEqual(['trade_winds', 'volcanic_fever', 'blockade', 'calm']);
  });

  it('plays whole matches of one idle person and bots, also with teams and ships', { timeout: 60_000 }, () => {
    const variants: readonly Partial<GameOptions>[] = [
      {},
      { mapMode: 'fog' },
      { corsairRoutes: true },
      { alliances: true },
      { alliances: true, corsairRoutes: true },
    ];
    for (const [index, variant] of variants.entries()) {
      const { manager, runNext } = createTimedManager(950 + index);
      const { code } = manager.createRoom('sock-1', 'Elena', 4, undefined, { ...OBSIDIAN, ...variant }).room;
      for (let i = 0; i < 3; i++) manager.addBot(code, 'p1', 'navigator');
      let state = manager.startGame(code, 'p1').stateBySocketId.get('sock-1')!;
      for (let i = 0; i < 20_000 && state.phase !== 'GAME_OVER'; i++) {
        state = runNext(code)!.stateBySocketId.get('sock-1')!;
      }
      expect(state.phase).toBe('GAME_OVER');
      const citadels = Object.values(state.buildings).filter((b) => b.type === 'city');
      expect(citadels.length).toBeGreaterThan(0);
      expect(citadels.every((b) => b.enclave && ENCLAVE_TYPES.includes(b.enclave))).toBe(true);
    }
  });
});

describe('coming back to a started match', () => {
  /** Host Elena (p1), guest Mateo (p2) and a bot (p3), started without a turn limit. */
  function startedRoom(seed: number) {
    const timed = createTimedManager(seed);
    const { manager } = timed;
    const host = manager.createRoom('sock-1', 'Elena', 3);
    const { code } = host.room;
    const guest = manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    manager.addBot(code, 'p1', 'navigator');
    manager.startGame(code, 'p1');
    return { ...timed, code, host, guest };
  }

  it('offers only the disconnected seats of people and lets one be claimed with a new token', () => {
    const { manager, code, guest } = startedRoom(41);
    // Nobody is away yet: there is nothing to claim
    expect(() => manager.joinRoom('sock-7', code, 'Pablo')).toThrow(
      expect.objectContaining({ code: 'NO_SEAT_TO_CLAIM' }),
    );

    manager.disconnectSocket('sock-2');
    let choice: unknown;
    try {
      manager.joinRoom('sock-7', code, 'Mateo');
    } catch (err) {
      choice = err;
    }
    expect(choice).toBeInstanceOf(RoomError);
    expect((choice as RoomError).code).toBe('SEAT_CHOICE_REQUIRED');
    // Never the host (connected) nor the bot
    expect((choice as RoomError).seats?.map((s) => s.id)).toEqual(['p2']);

    const claimed = manager.joinRoom('sock-7', code, 'Mateo', undefined, 'p2');
    expect(claimed.playerId).toBe('p2');
    expect(claimed.reconnected).toBe(true);
    expect(claimed.returned).toEqual({ playerId: 'p2', name: 'Mateo' });
    expect(claimed.gameState?.players.map((p) => p.id)).toContain('p2');
    expect(claimed.sessionToken).not.toBe(guest.sessionToken);
    expect(claimed.room.players.find((p) => p.id === 'p2')?.connected).toBe(true);
    expect(manager.getSocketBinding('sock-7')).toEqual({ roomCode: code, playerId: 'p2' });

    // The old token no longer opens the seat
    manager.disconnectSocket('sock-7');
    expect(() => manager.joinRoom('sock-8', code, 'Mateo', guest.sessionToken)).toThrow(
      expect.objectContaining({ code: 'SEAT_CHOICE_REQUIRED' }),
    );
  });

  it('refuses to hand over a connected seat or a bot', () => {
    const { manager, code } = startedRoom(42);
    manager.disconnectSocket('sock-2');
    for (const target of ['p1', 'p3', 'p9']) {
      expect(() => manager.joinRoom('sock-7', code, 'Intruso', undefined, target)).toThrow(
        expect.objectContaining({ code: 'SEAT_NOT_CLAIMABLE' }),
      );
    }
    expect(manager.getSocketBinding('sock-7')).toBeNull();
    expect(manager.getSocketBinding('sock-1')).toEqual({ roomCode: code, playerId: 'p1' });
  });

  it('keeps the seat of whoever leaves on purpose, to come back with the token', () => {
    const { manager, code, guest } = startedRoom(43);
    const left = manager.leaveRoom('sock-2');
    expect(left?.players.find((p) => p.id === 'p2')).toMatchObject({ connected: false });
    expect(left?.players).toHaveLength(3);
    const back = manager.joinRoom('sock-5', code, 'Mateo', guest.sessionToken);
    expect(back.playerId).toBe('p2');
    expect(back.sessionToken).toBe(guest.sessionToken);
    expect(back.returned).toEqual({ playerId: 'p2', name: 'Mateo' });
    // A reload while still connected is not news
    expect(manager.joinRoom('sock-6', code, 'Mateo', guest.sessionToken).returned).toBeUndefined();
  });

  it('plays the turn of a disconnected person after a short wait, even without a turn limit', () => {
    const { manager, code, advance } = startedRoom(44);
    const state = manager.getRoomSnapshot(code);
    expect(state?.turnRemainingMs).toBeNull();
    // Elena, who has the first turn, drops: the table is not stuck waiting for her
    manager.disconnectSocket('sock-1');
    expect(manager.getAutomationDelay(code)).toBe(ABSENT_WAIT_MS);
    advance(ABSENT_WAIT_MS);
    const update = manager.runAutomation(code)!;
    const seen = update.stateBySocketId.get('sock-2')!;
    // Her opening placement is done for her and the turn moved on
    expect(Object.values(seen.buildings).some((b) => b.ownerId === 'p1')).toBe(true);
    expect(seen.players[seen.activePlayerIndex].id).not.toBe('p1');
  });

  it('gives the absent wait no more time than the turn had left, and keeps it on return', () => {
    const { manager, advance } = createTimedManager(45);
    const host = manager.createRoom('sock-1', 'Elena', 3, undefined, { turnLimitSeconds: 60 });
    const { code } = host.room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    manager.startGame(code, 'p1');
    advance(50_000);
    manager.disconnectSocket('sock-1');
    expect(manager.getRoomSnapshot(code)?.turnRemainingMs).toBe(10_000);
    manager.joinRoom('sock-9', code, 'Elena', host.sessionToken);
    // A reload is no way to win time: the turn keeps what it had left
    expect(manager.getRoomSnapshot(code)?.turnRemainingMs).toBe(10_000);
  });

  it('plays whole matches where a person stays away from the start', () => {
    for (const seed of [46, 47, 48]) {
      const { manager, runNext } = createTimedManager(seed);
      const { room } = manager.createRoom('sock-1', 'Elena', 4, undefined, {
        turnLimitSeconds: 60,
        victoryTarget: 8,
      });
      manager.joinRoom('sock-2', room.code, 'Mateo');
      manager.setReady(room.code, 'p2', true);
      manager.addBot(room.code, 'p1', 'navigator');
      manager.addBot(room.code, 'p1', 'strategist');
      manager.startGame(room.code, 'p1');
      manager.disconnectSocket('sock-2');
      let phase = '';
      for (let i = 0; i < 6000 && phase !== 'GAME_OVER'; i++) {
        const update = runNext(room.code);
        expect(update).not.toBeNull();
        phase = update!.stateBySocketId.get('sock-1')!.phase;
      }
      expect(phase).toBe('GAME_OVER');
    }
  });
});

describe('maneuver cards online', () => {
  type Internal = { rooms: Map<string, { gameState: GameState }> };

  /** Host + 2 bots with a turn limit, the host in MAIN_ACTION with the cards for every buy. */
  function hostWithCards(seed: number, ruleset?: GameOptions['ruleset']) {
    const timed = createTimedManager(seed);
    const { manager, runNext } = timed;
    const { room } = manager.createRoom('sock-1', 'Elena', 3, undefined, {
      turnLimitSeconds: 60,
      ...(ruleset ? { ruleset } : {}),
    });
    manager.addBot(room.code, 'p1', 'apprentice');
    manager.addBot(room.code, 'p1', 'apprentice');
    manager.startGame(room.code, 'p1');
    runUntilHostMainAction(runNext, room.code);
    const internal = (manager as unknown as Internal).rooms.get(room.code)!;
    const give = (deck: GameState['maneuverDeck']) => {
      const s = internal.gameState;
      internal.gameState = {
        ...s,
        maneuverDeck: deck,
        players: s.players.map((p, i) =>
          i === 0 ? { ...p, resources: hand({ sheep: 9, wheat: 9, ore: 9, wood: 4, brick: 4 }) } : p,
        ),
      };
    };
    return { ...timed, code: room.code, give, internal };
  }

  it.each(['classic', 'obsidian'] as const)(
    'buys every kind, refuses it the same turn, and plays it on the next one (%s)',
    (ruleset) => {
      const { manager, runNext, code, give } = hostWithCards(61, ruleset);
      give(['knight', 'road_building', 'year_of_plenty', 'monopoly', 'victory_point']);
      for (let i = 0; i < 5; i++) manager.handlePlayerAction(code, 'p1', { type: 'buy_maneuver' });
      let seen = (manager as unknown as Internal).rooms.get(code)!.gameState;
      const cards = seen.players[0].maneuverCards;
      expect(cards.map((c) => c.type)).toEqual([
        'knight',
        'road_building',
        'year_of_plenty',
        'monopoly',
        'victory_point',
      ]);
      // Bought this turn: not yet
      expect(() =>
        manager.handlePlayerAction(code, 'p1', { type: 'play_maneuver', cardId: cards[0].id }),
      ).toThrow(/mismo turno/);
      // The deck is out of cards: buying says so
      expect(() => manager.handlePlayerAction(code, 'p1', { type: 'buy_maneuver' })).toThrow(/No quedan/);

      manager.handlePlayerAction(code, 'p1', { type: 'end_turn' });
      // Bots play, then the host rolls and is back in MAIN_ACTION
      let state = runUntilHostMainAction(runNext, code);
      expect(state.maneuverPlayedThisTurn).toBe(false);
      const byType = (type: string) => state.players[0].maneuverCards.find((c) => c.type === type)!;

      const before = state.players[0].resources.wheat;
      state = manager
        .handlePlayerAction(code, 'p1', {
          type: 'play_maneuver',
          cardId: byType('year_of_plenty').id,
          resources: ['wheat', 'wheat'],
        })
        .stateBySocketId.get('sock-1')!;
      expect(state.players[0].resources.wheat).toBe(before + 2);
      expect(state.maneuverPlayedThisTurn).toBe(true);
      // One per turn
      expect(() =>
        manager.handlePlayerAction(code, 'p1', {
          type: 'play_maneuver',
          cardId: byType('monopoly').id,
          resource: 'wood',
        }),
      ).toThrow(/una Carta de Maniobra por turno/);

      // Next turn: the flag is reset and the Vigía moves the corsair
      manager.handlePlayerAction(code, 'p1', { type: 'end_turn' });
      state = runUntilHostMainAction(runNext, code);
      expect(state.maneuverPlayedThisTurn).toBe(false);
      state = manager
        .handlePlayerAction(code, 'p1', { type: 'play_maneuver', cardId: byType('knight').id })
        .stateBySocketId.get('sock-1')!;
      expect(state.phase).toBe('MOVE_ROBBER');
      expect(state.players[0].knightsPlayed).toBe(1);

      seen = (manager as unknown as Internal).rooms.get(code)!.gameState;
      expect(seen.players[0].maneuverCards.filter((c) => c.played)).toHaveLength(2);
    },
  );
  it('plays Filón de Obsidiana on a chosen volcano and Marea Viva, one per turn', () => {
    const { manager, runNext, code, internal } = hostWithCards(62, 'obsidian');
    const s = internal.gameState;
    // A free volcano vertex for a Ciudadela of the host, with the corsair elsewhere
    const volcano = s.board.hexes.find(
      (hex) => hex.terrain === 'ore' && hex.id !== s.board.robberHexId && hex.vertexIds.some((id) => !s.buildings[id]),
    )!;
    const vertexId = volcano.vertexIds.find((id) => !s.buildings[id])!;
    const old = (type: 'living_tide' | 'obsidian_vein') => ({ id: `old-${type}`, type, boughtOnTurn: 0, played: false });
    internal.gameState = {
      ...s,
      buildings: { ...s.buildings, [vertexId]: { ownerId: 'p1', type: 'city' } },
      players: s.players.map((p, i) => (i === 0 ? { ...p, maneuverCards: [old('obsidian_vein'), old('living_tide')] } : p)),
    };
    const play = (cardId: string, hexId?: unknown) =>
      manager.handlePlayerAction(code, 'p1', { type: 'play_maneuver', cardId, hexId } as never).stateBySocketId.get('sock-1')!;

    // Without a volcano, or with something that is not one, the server refuses it
    expect(() => play('old-obsidian_vein')).toThrow(/Elige un volcán/);
    expect(() => play('old-obsidian_vein', { id: volcano.id })).toThrow(/Elige un volcán/);
    const expected = getObsidianVeinYield(internal.gameState, 'p1', volcano.id);
    expect(getObsidianVeinHexIds(internal.gameState, 'p1')).toContain(volcano.id);
    const ore = internal.gameState.players[0].resources.ore;
    let state = play('old-obsidian_vein', volcano.id);
    expect(expected).toBeGreaterThanOrEqual(2);
    expect(state.players[0].resources.ore).toBe(ore + expected);
    expect(state.logs[0].message).toMatch(/^Jugó Filón de Obsidiana en el volcán/);
    expect(() => play('old-living_tide')).toThrow(/una Carta de Maniobra por turno/);

    manager.handlePlayerAction(code, 'p1', { type: 'end_turn' });
    state = runUntilHostMainAction(runNext, code);
    const tokens = state.players[0].tideTokens;
    const gain = getLivingTideTokens(internal.gameState, 'p1');
    // The host's opening Aldeas include one on the coast
    expect(gain).toBeGreaterThan(0);
    state = play('old-living_tide');
    expect(state.players[0].tideTokens).toBe(tokens + gain);
    expect(state.logs[0].message).toMatch(/^Jugó Marea Viva/);
  });
});

describe('one seat per connection', () => {
  /** Host Elena (p1, on the first turn), Mateo (p2) and Lucía (p3), started without a turn limit. */
  function startedRoom(seed: number) {
    const timed = createTimedManager(seed);
    const { manager } = timed;
    const host = manager.createRoom('sock-1', 'Elena', 3);
    const { code } = host.room;
    const mateo = manager.joinRoom('sock-2', code, 'Mateo');
    const lucia = manager.joinRoom('sock-3', code, 'Lucía');
    manager.setReady(code, 'p2', true);
    manager.setReady(code, 'p3', true);
    manager.startGame(code, 'p1');
    return { ...timed, code, host, mateo, lucia };
  }

  it('gives up the first seat when the same connection claims a second one', () => {
    const { manager, code, runNext } = startedRoom(61);
    manager.disconnectSocket('sock-1');
    manager.disconnectSocket('sock-3');
    manager.joinRoom('sock-9', code, 'Elena', undefined, 'p1');
    const second = manager.joinRoom('sock-9', code, 'Lucía', undefined, 'p3');

    expect(second.playerId).toBe('p3');
    expect(second.left?.code).toBe(code);
    const host = second.room.players.find((p) => p.id === 'p1');
    // Without this, p1 stayed «connected» to nobody and the table waited on it forever
    expect(host?.connected).toBe(false);
    expect(manager.getSocketBinding('sock-9')).toEqual({ roomCode: code, playerId: 'p3' });
    manager.disconnectSocket('sock-9');
    // Mateo is still here, so the clock plays for the absent host instead of freezing
    expect(manager.getAutomationDelay(code)).not.toBeNull();
    expect(runNext(code)).not.toBeNull();
    // And the host's seat can be claimed back
    expect(manager.joinRoom('sock-10', code, 'Elena', undefined, 'p1').playerId).toBe('p1');
  });

  it('leaves the seat of another room before sitting in a new one', () => {
    const { manager, code } = startedRoom(62);
    const other = manager.createRoom('sock-20', 'Nora', 3).room.code;
    const moved = manager.joinRoom('sock-2', other, 'Mateo');

    expect(moved.left?.code).toBe(code);
    expect(moved.left?.room?.players.find((p) => p.id === 'p2')?.connected).toBe(false);
    expect(manager.getSocketBinding('sock-2')).toEqual({ roomCode: other, playerId: moved.playerId });
    // Creating a room from a seated connection does the same
    const created = manager.createRoom('sock-3', 'Lucía', 3);
    expect(created.left?.code).toBe(code);
    expect(manager.getRoomSnapshot(code)?.players.filter((p) => p.connected).map((p) => p.id)).toEqual(['p1']);
  });

  it('does nothing new when a connection joins again the lobby where it sits', () => {
    const { manager } = createTimedManager(63);
    const { code } = manager.createRoom('sock-1', 'Elena', 3).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    const again = manager.joinRoom('sock-2', code, 'Mateo');
    expect(again.playerId).toBe('p2');
    expect(again.left).toBeUndefined();
    expect(again.room.players).toHaveLength(2);
  });

  it('names the other tab that held the seat when the token is used again', () => {
    const { manager, code, mateo } = startedRoom(64);
    const takeover = manager.joinRoom('sock-22', code, 'Mateo', mateo.sessionToken);
    expect(takeover.replacedSocketId).toBe('sock-2');
    expect(manager.getSocketBinding('sock-2')).toBeNull();
    // A plain reconnection after the link dropped has nobody to replace
    manager.disconnectSocket('sock-22');
    expect(manager.joinRoom('sock-23', code, 'Mateo', mateo.sessionToken).replacedSocketId).toBeUndefined();
  });
});

describe('clocks and absent players', () => {
  function timedRoom(seed: number, people: number, turnLimitSeconds: 0 | 60 | 90 = 60) {
    const timed = createTimedManager(seed);
    const { manager } = timed;
    const host = manager.createRoom('sock-1', 'Elena', 4, undefined, { turnLimitSeconds });
    const { code } = host.room;
    const tokens = [host.sessionToken];
    for (let i = 2; i <= people; i++) {
      tokens.push(manager.joinRoom(`sock-${i}`, code, `Jugador ${i}`).sessionToken);
      manager.setReady(code, `p${i}`, true);
    }
    if (people < 3) manager.addBot(code, 'p1', 'navigator');
    manager.startGame(code, 'p1');
    return { ...timed, code, tokens };
  }

  it('stops the clocks while nobody is connected and resumes them with the time left', () => {
    const { manager, code, advance, tokens } = timedRoom(71, 1);
    advance(20_000);
    manager.disconnectSocket('sock-1');
    // Nobody at the table: nothing moves, however long it takes
    expect(manager.getAutomationDelay(code)).toBeNull();
    advance(5 * 60_000);
    manager.joinRoom('sock-9', code, 'Elena', tokens[0]);
    expect(manager.getRoomSnapshot(code)?.turnRemainingMs).toBe(40_000);
  });

  it('gives each absent player a wait of their own instead of playing them all at once', () => {
    const { manager, code, advance } = timedRoom(72, 3, 0);
    // Elena (first to place) and the second player drop; the third stays
    manager.disconnectSocket('sock-1');
    manager.disconnectSocket('sock-2');
    expect(manager.getAutomationDelay(code)).toBe(ABSENT_WAIT_MS);
    advance(ABSENT_WAIT_MS);
    let seen = manager.runAutomation(code)!.stateBySocketId.get('sock-3')!;
    const placed = (id: string) => Object.values(seen.buildings).filter((b) => b.ownerId === id).length;
    expect(placed('p1')).toBe(1);
    expect(seen.players[seen.activePlayerIndex].id).toBe('p2');
    // The second one has not been played yet: their own 30 s start now
    expect(placed('p2')).toBe(0);
    expect(manager.getAutomationDelay(code)).toBe(ABSENT_WAIT_MS);
    advance(ABSENT_WAIT_MS);
    seen = manager.runAutomation(code)!.stateBySocketId.get('sock-3')!;
    expect(placed('p2')).toBe(1);
    expect(seen.players[seen.activePlayerIndex].id).toBe('p3');
  });

  it('tells the whole table in the log who claimed which seat', () => {
    const { manager, code } = timedRoom(73, 3);
    manager.disconnectSocket('sock-2');
    const claimed = manager.joinRoom('sock-9', code, 'Pablo', undefined, 'p2');
    expect(claimed.claimed).toBe(true);
    const seenByHost = manager.getGameUpdate(code)!.stateBySocketId.get('sock-1')!;
    expect(seenByHost.logs[0]).toMatchObject({
      playerId: 'p2',
      message: 'Pablo ha reclamado la plaza de Jugador 2.',
    });
    // Coming back with the token is not a claim
    manager.disconnectSocket('sock-9');
    expect(manager.joinRoom('sock-10', code, 'Pablo', claimed.sessionToken).claimed).toBeUndefined();
  });
});

describe('closing rooms nobody comes back to', () => {
  it('closes a lobby after an hour without people, not before', () => {
    const { manager, advance } = createTimedManager(81);
    const { code } = manager.createRoom('sock-1', 'Elena', 3).room;
    manager.disconnectSocket('sock-1');
    advance(LOBBY_IDLE_MS - 1);
    expect(manager.sweepIdleRooms()).toEqual([]);
    advance(1);
    expect(manager.sweepIdleRooms()).toEqual([code]);
    expect(manager.getRoomSnapshot(code)).toBeNull();
    expect(manager.getStats()).toMatchObject({ rooms: 0, cleanedRooms: 1 });
  });

  it('keeps a match under way for a day without people, counted from the last one to leave', () => {
    const { manager, advance } = createTimedManager(82);
    const host = manager.createRoom('sock-1', 'Elena', 3);
    const { code } = host.room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    manager.startGame(code, 'p1');
    manager.disconnectSocket('sock-1');
    advance(MATCH_IDLE_MS);
    // Mateo is still at the table: the room stays however long it takes
    expect(manager.sweepIdleRooms()).toEqual([]);
    manager.disconnectSocket('sock-2');
    advance(MATCH_IDLE_MS - 1);
    expect(manager.sweepIdleRooms()).toEqual([]);
    // Someone coming back resets the count
    manager.joinRoom('sock-3', code, 'Elena', host.sessionToken);
    manager.disconnectSocket('sock-3');
    advance(MATCH_IDLE_MS - 1);
    expect(manager.sweepIdleRooms()).toEqual([]);
    advance(1);
    expect(manager.sweepIdleRooms()).toEqual([code]);
  });

  it('closes a finished match a quarter of an hour after the last person leaves', () => {
    const { manager, advance } = createTimedManager(83);
    const { code } = manager.createRoom('sock-1', 'Elena', 3).room;
    manager.joinRoom('sock-2', code, 'Mateo');
    manager.setReady(code, 'p2', true);
    manager.startGame(code, 'p1');
    const room = (manager as unknown as { rooms: Map<string, { gameState: GameState }> }).rooms.get(code)!;
    room.gameState = { ...room.gameState, phase: 'GAME_OVER' };
    manager.leaveRoom('sock-1');
    manager.disconnectSocket('sock-2');
    advance(FINISHED_IDLE_MS - 1);
    expect(manager.sweepIdleRooms()).toEqual([]);
    advance(1);
    expect(manager.sweepIdleRooms()).toEqual([code]);
    expect(manager.getStats().cleanedRooms).toBe(1);
  });
});
