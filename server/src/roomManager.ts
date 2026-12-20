import { randomUUID } from 'node:crypto';
import {
  BOT_LEVELS,
  chooseBotEnclave,
  decideBotAction,
  executeBotAction,
  getNextPendingBotDiscarder,
  getNextPendingBotIsletChooser,
  getNextPendingBotTradeResponder,
  respondBotDiscard,
  respondBotIsletChoice,
  respondBotToRoomTradeOffer,
  stepBot,
} from '../../app/src/core/botPlayer.ts';
import { CAPTAIN_ORDER, CAPTAINS, STARTER_CAPTAINS } from '../../app/src/core/captains.ts';
import type { CaptainId } from '../../app/src/core/captains.ts';
import {
  agreeToPlayerTrade,
  buildCity,
  buildRoad,
  buildSettlement,
  buildShip,
  buyManeuverCard,
  chooseIsletResource,
  confirmPlayerTrade,
  counterPlayerTrade,
  createGameState,
  discardResources,
  endTurn,
  filterStateForPlayer,
  getActivePlayer,
  getPendingDiscards,
  getPendingIsletChoices,
  isBuildPhase,
  movePirate,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  recordSeatClaim,
  playManeuverCard,
  proposePlayerTrade,
  redeemTideTokens,
  rejectPlayerTrade,
  rollDice,
  SEAT_PRESETS,
  stealFromVictim,
  TRADE_ACTION_TYPES,
  tradeWithBank,
} from '../../app/src/core/gameEngine.ts';
import {
  DEFAULT_GAME_OPTIONS,
  getBoardSize,
  GRAND_FLEET_MIN_PLAYERS,
  normalizeGameOptions,
  normalizeSeatCount,
  SPECIAL_BUILD_SECONDS,
} from '../../app/src/core/gameOptions.ts';
import { hasObsidianRules } from '../../app/src/core/obsidianRules.ts';
import type { GameOptions, SeatCount } from '../../app/src/core/gameOptions.ts';
import { generateBoard } from '../../app/src/core/hexMath.ts';
import { getReactionText, REACTION_COOLDOWN_MS } from '../../app/src/core/reactions.ts';
import type { ReactionEvent, ReactionId } from '../../app/src/core/reactions.ts';
import {
  areTeamsEven,
  getOtherTeam,
  getSmallerTeam,
  isAllianceCrew,
  TEAM_IDS,
} from '../../app/src/core/teams.ts';
import type { BotLevel, GameState, PlayerConfig, TeamId } from '../../app/src/core/types.ts';
import type {
  ClientGameAction,
  PlayerReturnedEvent,
  ReclaimableSeat,
  RoomErrorCode,
  RoomPlayerInfo,
  RoomSnapshot,
  SessionJoinPayload,
} from './protocol.ts';

/** A refusal the client can act upon, such as choosing which seat to take back. */
export class RoomError extends Error {
  public readonly code: RoomErrorCode;
  public readonly seats?: readonly ReclaimableSeat[];

  constructor(code: RoomErrorCode, message: string, seats?: readonly ReclaimableSeat[]) {
    super(message);
    this.code = code;
    this.seats = seats;
  }
}

/** What `joinRoom` answers; `returned` is set when a person came back to a started match. */
/** The seat a socket gave up to sit somewhere else, for index.ts to tell that room. */
export interface LeftSeat {
  readonly code: string;
  /** Null when the room closed with it (a lobby left without people). */
  readonly room: RoomSnapshot | null;
}

export interface JoinResult extends SessionJoinPayload {
  readonly returned?: PlayerReturnedEvent;
  /** The other connection that held this seat until now (another tab or device). */
  readonly replacedSocketId?: string;
  readonly left?: LeftSeat;
  /** Set when a seat was claimed without its token: the log changed for the whole table. */
  readonly claimed?: true;
}

interface InternalRoomPlayer {
  readonly id: string;
  name: string;
  readonly color: string;
  captainId: CaptainId;
  /** Replaced when the seat is claimed back without it, so that the old one stops working. */
  sessionToken: string;
  socketId: string | null;
  connected: boolean;
  ready: boolean;
  /** Set for seats played by the server. */
  readonly botLevel: BotLevel | null;
  /** Always assigned, but only shown and used while the room is set to «Alianzas». */
  teamId: TeamId;
  /** Time of the last reaction, to keep one player from flooding the table. */
  lastReactionAt?: number;
}

interface InternalRoom {
  readonly code: string;
  hostPlayerId: string;
  readonly maxPlayers: SeatCount;
  readonly players: InternalRoomPlayer[];
  options: GameOptions;
  gameState: GameState | null;
  /** When the server plays the next bot move; null when no bot has anything to do. */
  botDueAt: number | null;
  /** When the current wait for a person expires; null without a running clock. */
  deadlineAt: number | null;
  /** What `deadlineAt` is timing, so that acting does not refill the clock. */
  clockKey: string | null;
  /**
   * End of the current wait as if everybody were connected. The short wait for someone
   * absent never goes past it, and coming back (or a reload) returns to it, not to a full clock.
   */
  turnDeadlineAt: number | null;
  /** Since when no person is connected (the room is paused); null while someone is. */
  emptySince: number | null;
}

/** A new public state to broadcast. */
export interface GameUpdate {
  readonly snapshot: RoomSnapshot;
  readonly stateBySocketId: ReadonlyMap<string, GameState>;
}

/** Pauses that let people follow what the bots do. */
const BOT_STEP_MS = 1100;
/** The clients animate the dice before showing what they produced. */
const BOT_AFTER_ROLL_MS = 2000;
/** Time left for the rest of the turn after the server played an overdue step. */
const GRACE_MS = 15_000;
/**
 * How long the table waits for a person who lost the connection before the server plays
 * their turn (or their discard, or their islet choice) for them. Enough for a reload.
 */
export const ABSENT_WAIT_MS = 30_000;
/** Steps the server may play at once for an absent person, as a safety net. */
const MAX_ABSENT_STEPS = 40;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** How often the server looks for rooms nobody comes back to. */
export const ROOM_SWEEP_INTERVAL_MS = 10 * 60_000;
/** A lobby without any person connected for this long is closed. */
export const LOBBY_IDLE_MS = 60 * 60_000;
/** A match under way without any person connected for this long is closed: as long as a device keeps its seat. */
export const MATCH_IDLE_MS = 24 * 60 * 60_000;
/** A finished match without any person connected for this long is closed. */
export const FINISHED_IDLE_MS = 15 * 60_000;

/** Whose turn it is: the absent players' clock plays one turn at a time, each with its own wait. */
function getTurnOwner(state: GameState): string {
  return `${state.phase === 'SPECIAL_BUILD' ? 'special' : 'turn'}:${state.turnSequence}:${state.activePlayerIndex}`;
}

function hasConnectedPerson(room: InternalRoom): boolean {
  return room.players.some((p) => p.botLevel === null && p.connected);
}

/**
 * A room for five or six always sails with «Gran Flota», whoever ends up aboard. Only the
 * rooms that split into two equal teams can play «Alianzas».
 */
function normalizeRoomOptions(
  raw: unknown,
  maxPlayers: SeatCount,
  base?: GameOptions,
): GameOptions {
  const { alliances, ...rest } = normalizeGameOptions(raw, base);
  const options = alliances && isAllianceCrew(maxPlayers) ? { ...rest, alliances } : rest;
  return maxPlayers >= GRAND_FLEET_MIN_PLAYERS ? { ...options, grandFleet: true } : options;
}

/** First free seat: someone may have left the lobby before this player arrived. */
function findFreeSeat(room: InternalRoom): number {
  return SEAT_PRESETS.findIndex(
    (_, index) => !room.players.some((p) => p.id === `p${index + 1}`),
  );
}

function isBotPending(state: GameState): boolean {
  if (state.phase === 'GAME_OVER') {
    return false;
  }
  if (
    getNextPendingBotDiscarder(state) ||
    getNextPendingBotIsletChooser(state) ||
    getNextPendingBotTradeResponder(state)
  ) {
    return true;
  }
  return (
    getActivePlayer(state).isBot &&
    state.activeTradeOffer === null &&
    Object.keys(getPendingDiscards(state)).length === 0 &&
    Object.keys(getPendingIsletChoices(state)).length === 0
  );
}

function playBotStep(state: GameState, rng: () => number): GameState {
  const discarder = getNextPendingBotDiscarder(state);
  if (discarder) {
    return respondBotDiscard(state, discarder.id);
  }
  const chooser = getNextPendingBotIsletChooser(state);
  if (chooser) {
    return respondBotIsletChoice(state, chooser.id);
  }
  const responder = getNextPendingBotTradeResponder(state);
  if (responder) {
    try {
      return respondBotToRoomTradeOffer(state, responder.id);
    } catch {
      // The proposer may have spent the offered cards in the meantime
      return rejectPlayerTrade(state, responder.id);
    }
  }
  return stepBot(state, rng);
}

/**
 * Identifies what the table is waiting for a person to do; null when it is not.
 * Discards after a 7 and choices from the islets are timed apart from the turn, which
 * starts afresh after them.
 */
function getClockKey(
  state: GameState,
  absentIds: ReadonlySet<string> = new Set(),
): string | null {
  if (state.phase === 'GAME_OVER') {
    return null;
  }
  // Waiting on someone who is not connected gets its own, short clock: see ABSENT_WAIT_MS
  const mark = (key: string, ids: readonly string[]) =>
    ids.some((id) => absentIds.has(id)) ? `${key}${ABSENT_SUFFIX}` : key;
  const pending = getPendingDiscards(state);
  const discarders = state.players.filter((p) => !p.isBot && pending[p.id] !== undefined);
  if (discarders.length > 0) {
    return mark(`discard:${state.turnSequence}`, discarders.map((p) => p.id));
  }
  const choices = getPendingIsletChoices(state);
  const choosers = state.players.filter((p) => !p.isBot && choices[p.id] !== undefined);
  if (choosers.length > 0) {
    return mark(`islet:${state.turnSequence}`, choosers.map((p) => p.id));
  }
  const active = getActivePlayer(state);
  if (active.isBot) {
    return null;
  }
  if (state.phase === 'SPECIAL_BUILD') {
    return mark(`special:${state.turnSequence}:${state.activePlayerIndex}`, [active.id]);
  }
  return mark(
    state.phase === 'SETUP_ROUND_1' || state.phase === 'SETUP_ROUND_2'
      ? `${state.phase}:${state.activePlayerIndex}`
      : `turn:${state.turnSequence}`,
    [active.id],
  );
}

const ABSENT_SUFFIX = ':absent';

function isAbsentKey(key: string | null): boolean {
  return key?.endsWith(ABSENT_SUFFIX) ?? false;
}

/**
 * The smallest step that unblocks the table when time runs out. With `onlyIds`, discards
 * and islet choices are made only for those players (the absent ones), and the others
 * keep their own decision.
 */
function playOverdueStep(
  state: GameState,
  rng: () => number,
  onlyIds?: ReadonlySet<string>,
): GameState {
  const owes = (id: string) => !onlyIds || onlyIds.has(id);
  const pendingIds = Object.keys(getPendingDiscards(state));
  if (state.phase === 'MOVE_ROBBER' && pendingIds.length > 0) {
    return pendingIds.filter(owes).reduce((current, id) => respondBotDiscard(current, id), state);
  }
  if (state.phase === 'CHOOSE_RESOURCE') {
    let current = state;
    for (;;) {
      if (current.phase !== 'CHOOSE_RESOURCE') break;
      const next = Object.keys(getPendingIsletChoices(current)).find(owes);
      if (!next) break;
      current = respondBotIsletChoice(current, next);
    }
    return current;
  }
  if (state.phase === 'ROLL_DICE') {
    return rollDice(state, rng);
  }
  if (isBuildPhase(state.phase)) {
    return endTurn(state);
  }
  // Opening placements and the corsair have no neutral choice: take the bot's one.
  const action = decideBotAction(state, rng);
  return action ? executeBotAction(state, action, rng) : state;
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  /** Rooms closed by `sweepIdleRooms` since the server started, for /health. */
  private cleanedRooms = 0;
  private readonly socketToPlayer = new Map<
    string,
    { readonly roomCode: string; readonly playerId: string }
  >();
  private readonly rng: () => number;
  private readonly now: () => number;

  constructor(rng: () => number = Math.random, now: () => number = Date.now) {
    this.rng = rng;
    this.now = now;
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 200; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        const idx = Math.floor(this.rng() * ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('No fue posible generar un código de sala disponible.');
  }

  private toSnapshot(room: InternalRoom): RoomSnapshot {
    const players: RoomPlayerInfo[] = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      captainId: p.captainId,
      connected: p.connected,
      isHost: p.id === room.hostPlayerId,
      ready:
        p.id === room.hostPlayerId || p.botLevel !== null || (p.ready && p.connected),
      isBot: p.botLevel !== null,
      ...(p.botLevel !== null ? { botLevel: p.botLevel } : {}),
      ...(room.options.alliances ? { teamId: p.teamId } : {}),
    }));
    return {
      code: room.code,
      hostPlayerId: room.hostPlayerId,
      maxPlayers: room.maxPlayers,
      started: room.gameState !== null,
      options: room.options,
      players,
      turnRemainingMs:
        room.deadlineAt === null ? null : Math.max(0, room.deadlineAt - this.now()),
    };
  }

  /** Counters for /health; rooms only live in memory, so a restart sets them to zero. */
  public getStats(): {
    readonly rooms: number;
    readonly startedRooms: number;
    readonly connectedPlayers: number;
    readonly cleanedRooms: number;
  } {
    let startedRooms = 0;
    let connectedPlayers = 0;
    for (const room of this.rooms.values()) {
      if (room.gameState !== null) startedRooms++;
      connectedPlayers += room.players.filter((p) => p.botLevel === null && p.connected).length;
    }
    return { rooms: this.rooms.size, startedRooms, connectedPlayers, cleanedRooms: this.cleanedRooms };
  }

  /** The room and what each connected person sees of the match, to broadcast. */
  public getGameUpdate(roomCode: string): GameUpdate | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    return room ? { snapshot: this.toSnapshot(room), stateBySocketId: this.buildFilteredStates(room) } : null;
  }

  public getRoomSnapshot(roomCode: string): RoomSnapshot | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    return room ? this.toSnapshot(room) : null;
  }

  public getSocketBinding(
    socketId: string,
  ): { readonly roomCode: string; readonly playerId: string } | null {
    return this.socketToPlayer.get(socketId) ?? null;
  }

  public createRoom(
    socketId: string,
    playerName: string,
    requestedSeats: SeatCount = 4,
    captainId: CaptainId = CAPTAIN_ORDER[0],
    options: Partial<GameOptions> = DEFAULT_GAME_OPTIONS,
  ): JoinResult {
    const left = this.releaseOtherSeat(socketId, '', null);
    const maxPlayers = normalizeSeatCount(requestedSeats);
    const code = this.generateUniqueRoomCode();
    const hostPreset = SEAT_PRESETS[0];
    const hostPlayer: InternalRoomPlayer = {
      id: 'p1',
      name: playerName.trim() || hostPreset.name,
      color: hostPreset.color,
      captainId: CAPTAINS[captainId] ? captainId : CAPTAIN_ORDER[0],
      sessionToken: randomUUID(),
      socketId,
      connected: true,
      ready: false,
      botLevel: null,
      teamId: getSmallerTeam([]),
    };

    const room: InternalRoom = {
      code,
      hostPlayerId: hostPlayer.id,
      maxPlayers,
      players: [hostPlayer],
      options: normalizeRoomOptions(options, maxPlayers),
      gameState: null,
      botDueAt: null,
      deadlineAt: null,
      clockKey: null,
      turnDeadlineAt: null,
      emptySince: null,
    };

    this.rooms.set(code, room);
    this.socketToPlayer.set(socketId, {
      roomCode: code,
      playerId: hostPlayer.id,
    });

    return {
      room: this.toSnapshot(room),
      playerId: hostPlayer.id,
      sessionToken: hostPlayer.sessionToken,
      reconnected: false,
      gameState: null,
      ...(left ? { left } : {}),
    };
  }

  /** Seats of a started match whose people are not connected; never a bot's. */
  private getReclaimableSeats(room: InternalRoom): ReclaimableSeat[] {
    if (room.gameState === null) return [];
    return room.players
      .filter((p) => p.botLevel === null && !p.connected)
      .map((p) => ({ id: p.id, name: p.name, color: p.color, captainId: p.captainId }));
  }

  /** Binds a socket to an existing seat: a reconnection with the token or a claimed seat. */
  private seatSocket(room: InternalRoom, seat: InternalRoomPlayer, socketId: string): JoinResult {
    const replacedSocketId = seat.socketId && seat.socketId !== socketId ? seat.socketId : null;
    if (replacedSocketId) {
      this.socketToPlayer.delete(replacedSocketId);
    }
    const wasPaused = !hasConnectedPerson(room);
    const wasAway = !seat.connected;
    seat.socketId = socketId;
    seat.connected = true;
    if (wasPaused) {
      this.resumeClock(room);
    } else {
      this.refreshClock(room);
    }
    this.notePresence(room);
    this.socketToPlayer.set(socketId, { roomCode: room.code, playerId: seat.id });

    return {
      room: this.toSnapshot(room),
      playerId: seat.id,
      sessionToken: seat.sessionToken,
      reconnected: true,
      gameState: room.gameState ? filterStateForPlayer(room.gameState, seat.id) : null,
      ...(wasAway && room.gameState !== null
        ? { returned: { playerId: seat.id, name: seat.name } }
        : {}),
      ...(replacedSocketId ? { replacedSocketId } : {}),
    };
  }

  /**
   * A socket sits in one seat only. Before it takes another one (in this room or in another),
   * it leaves the one it had, as with «Salir»: otherwise that seat would stay connected to
   * nobody, and a table waiting on it would never move again.
   */
  private releaseOtherSeat(socketId: string, roomCode: string, playerId: string | null): LeftSeat | undefined {
    const bound = this.socketToPlayer.get(socketId);
    if (!bound || (bound.roomCode === roomCode && bound.playerId === playerId)) {
      return undefined;
    }
    return { code: bound.roomCode, room: this.leaveRoom(socketId) };
  }

  private takeSeat(room: InternalRoom, seat: InternalRoomPlayer, socketId: string): JoinResult {
    const left = this.releaseOtherSeat(socketId, room.code, seat.id);
    return { ...this.seatSocket(room, seat, socketId), ...(left ? { left } : {}) };
  }

  public joinRoom(
    socketId: string,
    rawCode: string,
    playerName: string,
    sessionToken?: string,
    claimPlayerId?: string,
  ): JoinResult {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      throw new Error(`No existe ninguna sala con el código ${code}.`);
    }

    // Joining again the lobby where this socket already sits changes nothing
    const bound = this.socketToPlayer.get(socketId);
    const boundSeat = bound?.roomCode === code ? room.players.find((p) => p.id === bound.playerId) : undefined;
    if (boundSeat && room.gameState === null) {
      return this.seatSocket(room, boundSeat, socketId);
    }

    // Reconnection path via sessionToken (even if game already started)
    if (sessionToken) {
      const existing = room.players.find((p) => p.sessionToken === sessionToken);
      if (existing) {
        return this.takeSeat(room, existing, socketId);
      }
    }

    if (room.gameState !== null) {
      // Without a valid token, a person may only take back a seat left without connection
      const seats = this.getReclaimableSeats(room);
      if (seats.length === 0) {
        throw new RoomError(
          'NO_SEAT_TO_CLAIM',
          'La partida ya comenzó y no hay ninguna plaza libre para volver.',
        );
      }
      if (claimPlayerId === undefined) {
        throw new RoomError(
          'SEAT_CHOICE_REQUIRED',
          'La partida ya comenzó: elige tu plaza para volver a ella.',
          seats,
        );
      }
      const seat = room.players.find((p) => p.id === claimPlayerId);
      if (!seat || !seats.some((s) => s.id === seat.id)) {
        throw new RoomError(
          'SEAT_NOT_CLAIMABLE',
          'Esa plaza no se puede reclamar: solo las de navegantes desconectados.',
          seats,
        );
      }
      // Whoever held the old token can no longer take the seat behind this person's back
      seat.sessionToken = randomUUID();
      // Among friends this stays open, but the whole table reads who took which seat
      room.gameState = recordSeatClaim(room.gameState, seat.id, playerName);
      return { ...this.takeSeat(room, seat, socketId), claimed: true };
    }

    if (room.players.length >= room.maxPlayers) {
      throw new Error('La sala ya está completa.');
    }

    const left = this.releaseOtherSeat(socketId, room.code, null);
    const nextIndex = findFreeSeat(room);
    const preset = SEAT_PRESETS[nextIndex];
    const newPlayer: InternalRoomPlayer = {
      id: `p${nextIndex + 1}`,
      name: playerName.trim() || preset.name,
      color: preset.color,
      captainId: STARTER_CAPTAINS[nextIndex % STARTER_CAPTAINS.length],
      sessionToken: randomUUID(),
      socketId,
      connected: true,
      ready: false,
      botLevel: null,
      teamId: getSmallerTeam(room.players),
    };

    room.players.push(newPlayer);
    this.notePresence(room);
    this.socketToPlayer.set(socketId, {
      roomCode: room.code,
      playerId: newPlayer.id,
    });

    return {
      room: this.toSnapshot(room),
      playerId: newPlayer.id,
      sessionToken: newPlayer.sessionToken,
      reconnected: false,
      gameState: null,
      ...(left ? { left } : {}),
    };
  }

  public selectCaptain(
    roomCode: string,
    playerId: string,
    captainId: CaptainId,
  ): RoomSnapshot {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (room.gameState !== null) {
      throw new Error('No puedes cambiar de Capitán con la partida iniciada.');
    }
    if (!CAPTAINS[captainId]) {
      throw new Error('Capitán no válido.');
    }
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new Error('Jugador no encontrado en la sala.');
    }
    player.captainId = captainId;
    return this.toSnapshot(room);
  }

  /**
   * «Alianzas»: changes the team of one's own seat or, for the host, of anyone. Joining a
   * full team sends one of its bots the other way; without bots the teams are left uneven,
   * so that two people can swap, and the match cannot start until they match again.
   */
  public selectTeam(
    roomCode: string,
    requesterPlayerId: string,
    teamId: TeamId,
    seatPlayerId: string = requesterPlayerId,
  ): RoomSnapshot {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (room.gameState !== null) {
      throw new Error('No puedes cambiar de equipo con la partida iniciada.');
    }
    if (!room.options.alliances) {
      throw new Error('Esta sala no juega en «Alianzas».');
    }
    if (!TEAM_IDS.includes(teamId)) {
      throw new Error('Equipo no válido.');
    }
    const isOwnSeat = seatPlayerId === requesterPlayerId;
    if (!isOwnSeat && room.hostPlayerId !== requesterPlayerId) {
      throw new Error('Solo el anfitrión puede cambiar de equipo a los demás.');
    }
    const player = room.players.find((p) => p.id === seatPlayerId);
    if (!player) {
      throw new Error('Jugador no encontrado en la sala.');
    }
    if (player.teamId === teamId) {
      return this.toSnapshot(room);
    }
    const members = room.players.filter((p) => p.teamId === teamId);
    if (members.length >= room.maxPlayers / 2) {
      const bot = members.find((p) => p.botLevel !== null);
      if (bot) {
        bot.teamId = getOtherTeam(teamId);
      }
    }
    player.teamId = teamId;
    // Whoever is moved by someone else has to agree again
    if (!isOwnSeat && player.botLevel === null) {
      player.ready = false;
    }
    return this.toSnapshot(room);
  }

  /** Host-only lobby settings; omitted or unknown values keep the current choice. */
  public updateRoomOptions(
    roomCode: string,
    requesterPlayerId: string,
    options: Partial<GameOptions>,
  ): RoomSnapshot {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (room.hostPlayerId !== requesterPlayerId) {
      throw new Error('Solo el anfitrión puede cambiar las opciones de la partida.');
    }
    if (room.gameState !== null) {
      throw new Error('No puedes cambiar las opciones con la partida iniciada.');
    }
    room.options = normalizeRoomOptions(options, room.maxPlayers, room.options);
    // The rules changed, so everyone has to confirm again.
    for (const player of room.players) {
      player.ready = false;
    }
    return this.toSnapshot(room);
  }

  public setReady(roomCode: string, playerId: string, ready: boolean): RoomSnapshot {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (room.gameState !== null) {
      throw new Error('La partida ya ha comenzado.');
    }
    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      throw new Error('Jugador no encontrado en la sala.');
    }
    player.ready = ready === true;
    return this.toSnapshot(room);
  }

  /** The room of a host still in the lobby; any other requester is refused. */
  private requireHostLobby(roomCode: string, requesterPlayerId: string): InternalRoom {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (room.hostPlayerId !== requesterPlayerId) {
      throw new Error('Solo el anfitrión puede cambiar la tripulación.');
    }
    if (room.gameState !== null) {
      throw new Error('No puedes cambiar la tripulación con la partida iniciada.');
    }
    return room;
  }

  /** Host only: fills a free seat with a bot of the chosen level. */
  public addBot(
    roomCode: string,
    requesterPlayerId: string,
    botLevel: BotLevel,
  ): RoomSnapshot {
    const room = this.requireHostLobby(roomCode, requesterPlayerId);
    if (!BOT_LEVELS.includes(botLevel)) {
      throw new Error('Nivel de IA no válido.');
    }
    if (room.players.length >= room.maxPlayers) {
      throw new Error('La sala ya está completa.');
    }
    const index = findFreeSeat(room);
    const preset = SEAT_PRESETS[index];
    room.players.push({
      id: `p${index + 1}`,
      name: `${preset.name} (IA)`,
      color: preset.color,
      captainId:
        CAPTAIN_ORDER.find((id) => !room.players.some((p) => p.captainId === id)) ??
        CAPTAIN_ORDER[index % CAPTAIN_ORDER.length],
      sessionToken: randomUUID(),
      socketId: null,
      connected: true,
      ready: true,
      botLevel,
      teamId: getSmallerTeam(room.players),
    });
    return this.toSnapshot(room);
  }

  /**
   * Host only: frees the seat of a bot, or of a guest who lost the connection and would
   * otherwise keep the crew from being ready.
   */
  public removeSeat(
    roomCode: string,
    requesterPlayerId: string,
    seatPlayerId: string,
  ): RoomSnapshot {
    const room = this.requireHostLobby(roomCode, requesterPlayerId);
    const index = room.players.findIndex((p) => p.id === seatPlayerId);
    const seat = room.players[index];
    if (!seat || seat.id === room.hostPlayerId) {
      throw new Error('Ese puesto no se puede liberar.');
    }
    if (seat.botLevel === null && seat.connected) {
      throw new Error('Solo puedes retirar a la IA o a quien haya perdido la conexión.');
    }
    room.players.splice(index, 1);
    return this.toSnapshot(room);
  }

  public startGame(
    roomCode: string,
    requesterPlayerId: string,
  ): GameUpdate {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (room.hostPlayerId !== requesterPlayerId) {
      throw new Error('Solo el anfitrión puede iniciar la partida.');
    }
    if (room.gameState !== null) {
      throw new Error('La partida ya ha comenzado.');
    }
    if (room.players.length < 2) {
      throw new Error('Se necesitan al menos 2 participantes para empezar.');
    }
    if (this.toSnapshot(room).players.some((p) => !p.ready)) {
      throw new Error('Todavía hay navegantes sin confirmar que están listos.');
    }

    const { alliances } = room.options;
    if (alliances && room.players.length < room.maxPlayers) {
      throw new Error(
        `En «Alianzas» hacen falta ${room.maxPlayers} navegantes: cubre los puestos libres con la IA.`,
      );
    }
    if (alliances && !areTeamsEven(room.players)) {
      throw new Error('Los dos equipos deben tener el mismo número de navegantes.');
    }

    const configs: PlayerConfig[] = room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.botLevel !== null,
      ...(p.botLevel !== null ? { botLevel: p.botLevel } : {}),
      captainId: p.captainId,
      ...(alliances ? { teamId: p.teamId } : {}),
    }));

    const board = generateBoard(
      this.rng,
      room.options.mapMode,
      getBoardSize(configs.length, room.options),
      room.options.corsairRoutes,
    );
    room.gameState = createGameState(
      board,
      configs,
      room.options.victoryTarget,
      this.rng,
      room.options.ruleset,
    );
    this.restartClock(room);

    return {
      snapshot: this.toSnapshot(room),
      stateBySocketId: this.buildFilteredStates(room),
    };
  }

  public handlePlayerAction(
    roomCode: string,
    playerId: string,
    action: ClientGameAction,
  ): GameUpdate {
    const room = this.rooms.get(roomCode.toUpperCase());
    if (!room) {
      throw new Error('Sala no encontrada.');
    }
    if (!room.gameState) {
      throw new Error('La partida aún no ha comenzado.');
    }
    if (room.gameState.phase === 'GAME_OVER') {
      throw new Error('La partida ya ha terminado.');
    }

    const isTradeResponse =
      action.type === TRADE_ACTION_TYPES.ACCEPT ||
      action.type === TRADE_ACTION_TYPES.REJECT ||
      action.type === TRADE_ACTION_TYPES.COUNTER;

    // Any player owing cards after a 7 may discard out of turn.
    const isDiscard = action.type === 'discard_resources';
    // And so may any player collecting from an Islote de Obsidiana.
    const isIsletChoice = action.type === 'choose_islet_resource';

    const active = getActivePlayer(room.gameState);
    if (!isTradeResponse && !isDiscard && !isIsletChoice && active.id !== playerId) {
      throw new Error(`No es tu turno (turno de ${active.name}).`);
    }

    if (
      'offerId' in action &&
      action.offerId !== undefined &&
      action.offerId !== room.gameState.activeTradeOffer?.id
    ) {
      throw new Error('Esa oferta ya no está disponible.');
    }

    let nextState: GameState;
    switch (action.type) {
      case 'place_setup_settlement':
        nextState = placeSetupSettlement(room.gameState, action.vertexId);
        break;
      case 'place_setup_road':
        nextState = placeSetupRoad(room.gameState, action.edgeId);
        break;
      case 'roll_dice':
        nextState = rollDice(room.gameState, this.rng);
        break;
      case 'move_robber':
        nextState = moveRobber(
          room.gameState,
          action.hexId,
          action.victimId,
          this.rng,
          action.chosenResource,
        );
        break;
      case 'steal_from_victim':
        nextState = stealFromVictim(
          room.gameState,
          action.victimId,
          this.rng,
          action.chosenResource,
        );
        break;
      case 'build_road':
        nextState = buildRoad(
          room.gameState,
          action.edgeId,
          action.waivedResource,
        );
        break;
      case 'move_pirate':
        nextState = movePirate(
          room.gameState,
          action.hexId,
          action.victimId,
          this.rng,
          action.chosenResource,
        );
        break;
      case 'choose_islet_resource':
        nextState = chooseIsletResource(room.gameState, playerId, action.resource);
        break;
      case 'build_ship':
        nextState = buildShip(room.gameState, action.edgeId);
        break;
      case 'build_settlement':
        nextState = buildSettlement(room.gameState, action.vertexId);
        break;
      case 'build_city':
        nextState = buildCity(
          room.gameState,
          action.vertexId,
          // A guest with a client from before the enclaves has no way to choose one
          action.enclave ??
            (hasObsidianRules(room.gameState) &&
            room.gameState.buildings[action.vertexId]?.ownerId === playerId
              ? chooseBotEnclave(room.gameState, action.vertexId, playerId)
              : undefined),
        );
        break;
      case 'buy_maneuver':
        nextState = buyManeuverCard(room.gameState);
        break;
      case 'play_maneuver':
        nextState = playManeuverCard(room.gameState, action.cardId, {
          resources: action.resources,
          resource: action.resource,
          hexId: typeof action.hexId === 'string' ? action.hexId : undefined,
        });
        break;
      case 'trade_bank':
        nextState = tradeWithBank(
          room.gameState,
          action.giveResource,
          action.receiveResource,
        );
        break;
      case 'redeem_tide':
        nextState = redeemTideTokens(room.gameState, action.receiveResource);
        break;
      case TRADE_ACTION_TYPES.PROPOSE:
        nextState = proposePlayerTrade(
          room.gameState,
          playerId,
          action.offering,
          action.requesting,
          action.toPlayerId,
        );
        break;
      case TRADE_ACTION_TYPES.ACCEPT:
        nextState = agreeToPlayerTrade(room.gameState, playerId);
        break;
      case TRADE_ACTION_TYPES.CONFIRM:
        nextState = confirmPlayerTrade(room.gameState, playerId, action.withPlayerId);
        break;
      case TRADE_ACTION_TYPES.REJECT:
        nextState = rejectPlayerTrade(room.gameState, playerId);
        break;
      case TRADE_ACTION_TYPES.COUNTER:
        nextState = counterPlayerTrade(
          room.gameState,
          playerId,
          action.offering,
          action.requesting,
        );
        break;
      case 'discard_resources':
        nextState = discardResources(room.gameState, playerId, action.discard);
        break;
      case 'end_turn':
        nextState = endTurn(room.gameState);
        break;
      default:
        throw new Error('Acción de juego no reconocida.');
    }

    return this.commit(room, nextState);
  }

  /**
   * Validates a quick reaction and returns what to broadcast. Not part of the game state:
   * anyone can react at any time, and nothing is kept for those who join later.
   */
  public sendReaction(
    roomCode: string,
    playerId: string,
    reactionId: ReactionId,
  ): ReactionEvent {
    const room = this.rooms.get(roomCode.toUpperCase());
    const player = room?.players.find((p) => p.id === playerId);
    if (!room || !player) {
      throw new Error('Sala no encontrada.');
    }
    if (room.gameState === null) {
      throw new Error('La partida aún no ha comenzado.');
    }
    if (getReactionText(reactionId) === null) {
      throw new Error('Reacción no válida.');
    }
    const now = this.now();
    if (player.lastReactionAt !== undefined && now - player.lastReactionAt < REACTION_COOLDOWN_MS) {
      throw new Error('Espera un momento antes de enviar otra reacción.');
    }
    player.lastReactionAt = now;
    return { playerId, reactionId };
  }

  private commit(room: InternalRoom, nextState: GameState): GameUpdate {
    const rolled = nextState.lastRoll?.rollId !== room.gameState?.lastRoll?.rollId;
    room.gameState = nextState;
    this.updateClock(room, rolled ? BOT_AFTER_ROLL_MS : BOT_STEP_MS);
    return {
      snapshot: this.toSnapshot(room),
      stateBySocketId: this.buildFilteredStates(room),
    };
  }

  /** Schedules the next bot move and refills the clock when the wait is a new one. */
  private updateClock(room: InternalRoom, botDelayMs: number): void {
    const state = room.gameState;
    room.botDueAt = state && isBotPending(state) ? this.now() + botDelayMs : null;
    this.refreshClock(room);
  }

  /** People holding a seat without a connection right now. */
  private getAbsentIds(room: InternalRoom): Set<string> {
    return new Set(room.players.filter((p) => p.botLevel === null && !p.connected).map((p) => p.id));
  }

  /**
   * Refills the clock when the wait is a new one. Waiting on someone without connection is
   * always timed, also in rooms without a turn limit, so that the table never gets stuck.
   */
  private refreshClock(room: InternalRoom): void {
    const state = room.gameState;
    const key = state ? getClockKey(state, this.getAbsentIds(room)) : null;
    if (key === room.clockKey) {
      return;
    }
    const wasSameWait =
      room.clockKey !== null && key !== null && room.clockKey.replace(ABSENT_SUFFIX, '') === key.replace(ABSENT_SUFFIX, '');
    // The special build is always timed, so that one person cannot hold up the other five
    const limit =
      state?.phase === 'SPECIAL_BUILD' ? SPECIAL_BUILD_SECONDS : room.options.turnLimitSeconds;
    room.clockKey = key;
    if (!wasSameWait) {
      room.turnDeadlineAt = key !== null && limit ? this.now() + limit * 1000 : null;
    }
    if (key === null) {
      room.deadlineAt = null;
    } else if (isAbsentKey(key)) {
      // Dropping out does not give more time than the turn had left
      const absentAt = this.now() + ABSENT_WAIT_MS;
      room.deadlineAt = room.turnDeadlineAt === null ? absentAt : Math.min(room.turnDeadlineAt, absentAt);
    } else {
      // Coming back, or reloading, finds the time the turn had left: never a full clock
      room.deadlineAt = room.turnDeadlineAt;
    }
  }

  private restartClock(room: InternalRoom): void {
    room.clockKey = null;
    room.deadlineAt = null;
    room.turnDeadlineAt = null;
    this.updateClock(room, BOT_STEP_MS);
  }

  /** Keeps `emptySince` up to date; call after anyone connects, drops or leaves. */
  private notePresence(room: InternalRoom): void {
    if (hasConnectedPerson(room)) {
      room.emptySince = null;
    } else {
      room.emptySince ??= this.now();
    }
  }

  /**
   * Somebody connects to a paused room: the clocks stood still while nobody was there, so
   * they resume with the time they had left, and the bots move again.
   */
  private resumeClock(room: InternalRoom): void {
    const pausedFor = room.emptySince === null ? 0 : this.now() - room.emptySince;
    if (room.turnDeadlineAt !== null) room.turnDeadlineAt += pausedFor;
    if (room.deadlineAt !== null) room.deadlineAt += pausedFor;
    this.updateClock(room, BOT_STEP_MS);
  }

  /**
   * Closes the rooms that nobody has been connected to for too long (see the *_IDLE_MS
   * constants). Returns their codes, so that their timers can be cleared.
   */
  public sweepIdleRooms(): string[] {
    const now = this.now();
    const closed: string[] = [];
    for (const room of this.rooms.values()) {
      if (room.emptySince === null || hasConnectedPerson(room)) continue;
      const idleLimit =
        room.gameState === null
          ? LOBBY_IDLE_MS
          : room.gameState.phase === 'GAME_OVER'
            ? FINISHED_IDLE_MS
            : MATCH_IDLE_MS;
      if (now - room.emptySince < idleLimit) continue;
      this.rooms.delete(room.code);
      for (const [socketId, binding] of this.socketToPlayer) {
        if (binding.roomCode === room.code) this.socketToPlayer.delete(socketId);
      }
      this.cleanedRooms++;
      closed.push(room.code);
    }
    return closed;
  }

  /**
   * Milliseconds until `runAutomation` has something to do, or null if the room only
   * waits for people. Rooms pause while nobody is connected.
   */
  public getAutomationDelay(roomCode: string): number | null {
    const room = this.rooms.get(roomCode);
    if (!room?.gameState || !hasConnectedPerson(room)) {
      return null;
    }
    const dueTimes = [room.botDueAt, room.deadlineAt].filter((at) => at !== null);
    return dueTimes.length > 0 ? Math.max(0, Math.min(...dueTimes) - this.now()) : null;
  }

  /** Plays the bot move or the overdue step that is due now, if any. */
  public runAutomation(roomCode: string): GameUpdate | null {
    const room = this.rooms.get(roomCode);
    const state = room?.gameState;
    if (!room || !state || !hasConnectedPerson(room)) {
      return null;
    }
    const now = this.now();

    if (room.deadlineAt !== null && room.deadlineAt <= now) {
      const key = room.clockKey;
      const next = isAbsentKey(key)
        ? this.playForAbsent(state, this.getAbsentIds(room))
        : playOverdueStep(state, this.rng);
      const update = this.commit(room, next);
      if (room.clockKey !== key) {
        return update;
      }
      // Still the same wait, such as the turn of whoever did not roll in time.
      room.deadlineAt = now + GRACE_MS;
      if (!isAbsentKey(key)) room.turnDeadlineAt = room.deadlineAt;
      return { ...update, snapshot: this.toSnapshot(room) };
    }

    if (room.botDueAt !== null && room.botDueAt <= now) {
      let next = state;
      try {
        next = playBotStep(state, this.rng);
      } catch (err) {
        console.error(`Bot move failed in room ${room.code}:`, err);
      }
      // A bot that cannot move must not freeze the table.
      return this.commit(room, next === state ? playOverdueStep(state, this.rng) : next);
    }
    return null;
  }

  /**
   * Plays for people without connection whatever the table waits from them: their
   * discards, their islet choices and, on their turn, a roll and the pass. Stops as soon
   * as the wait is for somebody else, or the turn passes on: the next absent player gets
   * a wait of their own, in case they come back.
   */
  private playForAbsent(state: GameState, absentIds: ReadonlySet<string>): GameState {
    const owner = getTurnOwner(state);
    let current = state;
    for (let step = 0; step < MAX_ABSENT_STEPS; step++) {
      if (!isAbsentKey(getClockKey(current, absentIds))) break;
      if (step > 0 && getTurnOwner(current) !== owner) break;
      const next = playOverdueStep(current, this.rng, absentIds);
      if (next === current) break;
      current = next;
    }
    return current;
  }

  public disconnectSocket(socketId: string): RoomSnapshot | null {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return null;
    }
    this.socketToPlayer.delete(socketId);

    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return null;
    }
    const player = room.players.find((p) => p.id === binding.playerId);
    if (player && player.socketId === socketId) {
      player.socketId = null;
      player.connected = false;
      this.refreshClock(room);
      this.notePresence(room);
    }
    return this.toSnapshot(room);
  }

  public leaveRoom(socketId: string): RoomSnapshot | null {
    const binding = this.socketToPlayer.get(socketId);
    if (!binding) {
      return null;
    }
    this.socketToPlayer.delete(socketId);

    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return null;
    }

    if (room.gameState === null) {
      const idx = room.players.findIndex((p) => p.id === binding.playerId);
      if (idx !== -1) {
        room.players.splice(idx, 1);
      }
      // Bots can neither host nor keep a room alive.
      const people = room.players.filter((p) => p.botLevel === null);
      if (people.length === 0) {
        this.rooms.delete(room.code);
        return null;
      }
      if (!people.some((p) => p.id === room.hostPlayerId)) {
        room.hostPlayerId = (people.find((p) => p.connected) ?? people[0]).id;
      }
      this.notePresence(room);
      return this.toSnapshot(room);
    }

    // In a started match the seat stays reserved, without connection, to come back to it
    const player = room.players.find((p) => p.id === binding.playerId);
    if (player && player.socketId === socketId) {
      player.socketId = null;
      player.connected = false;
      this.refreshClock(room);
      this.notePresence(room);
    }
    return this.toSnapshot(room);
  }

  private buildFilteredStates(room: InternalRoom): Map<string, GameState> {
    const map = new Map<string, GameState>();
    if (!room.gameState) {
      return map;
    }
    for (const player of room.players) {
      if (player.socketId && player.connected) {
        map.set(player.socketId, filterStateForPlayer(room.gameState, player.id));
      }
    }
    return map;
  }
}
