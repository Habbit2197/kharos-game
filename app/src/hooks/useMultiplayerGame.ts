import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { CaptainId } from '../core/captains.ts';
import { DEFAULT_GAME_OPTIONS } from '../core/gameOptions.ts';
import { ONLINE_PROTOCOL } from '../core/onlineProtocol.ts';
import type { GameOptions, SeatCount } from '../core/gameOptions.ts';
import { getReactionText, REACTION_VISIBLE_MS } from '../core/reactions.ts';
import type { ReactionEvent, ReactionId } from '../core/reactions.ts';
import type {
  BotLevel,
  EnclaveType,
  GameState,
  ResourceHand,
  ResourceType,
  TeamId,
} from '../core/types.ts';
import { getT } from '../i18n/index.ts';
import {
  findSessionForRoom,
  forgetSession,
  getBrowserStore,
  migrateLegacySession,
  pickSessionToResume,
  readLatestSession,
  saveSession,
} from '../utils/onlineSession.ts';
import { readInviteCode } from '../utils/invite.ts';
import type { StoredSession } from '../utils/onlineSession.ts';
import { getServerUrlConfig } from '../utils/serverUrl.ts';
import type { ServerUrlConfig, ServerUrlProblem } from '../utils/serverUrl.ts';

export type MultiplayerGameAction =
  | { readonly type: 'place_setup_settlement'; readonly vertexId: string }
  | { readonly type: 'place_setup_road'; readonly edgeId: string }
  | { readonly type: 'roll_dice' }
  | {
      readonly type: 'move_robber';
      readonly hexId: string;
      readonly victimId?: string;
      readonly chosenResource?: ResourceType;
    }
  | {
      readonly type: 'steal_from_victim';
      readonly victimId: string;
      readonly chosenResource?: ResourceType;
    }
  | {
      readonly type: 'build_road';
      readonly edgeId: string;
      readonly waivedResource?: 'wood' | 'brick';
    }
  /** «Rutas y Corsarios» only, as the other two below. */
  | { readonly type: 'build_ship'; readonly edgeId: string }
  /** Instead of 'move_robber', after a 7 or a Vigía. */
  | {
      readonly type: 'move_pirate';
      readonly hexId: string;
      readonly victimId?: string;
      readonly chosenResource?: ResourceType;
    }
  /** Anyone owed by an Islote de Obsidiana answers, also out of turn. */
  | { readonly type: 'choose_islet_resource'; readonly resource: ResourceType }
  | { readonly type: 'build_settlement'; readonly vertexId: string }
  | {
      readonly type: 'build_city';
      readonly vertexId: string;
      /** Required in «Islas de Obsidiana», absent in «Travesía Clásica». */
      readonly enclave?: EnclaveType;
    }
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
  | {
      readonly type: 'PROPOSE_PLAYER_TRADE';
      readonly toPlayerId: string | null;
      readonly offering: ResourceHand;
      readonly requesting: ResourceHand;
    }
  /** `offerId` guards against answering an offer that was replaced meanwhile. */
  | { readonly type: 'ACCEPT_PLAYER_TRADE'; readonly offerId?: string }
  | { readonly type: 'REJECT_PLAYER_TRADE'; readonly offerId?: string }
  | {
      readonly type: 'CONFIRM_PLAYER_TRADE';
      readonly withPlayerId: string;
      readonly offerId?: string;
    }
  | {
      readonly type: 'COUNTER_PLAYER_TRADE';
      readonly offerId?: string;
      readonly offering: ResourceHand;
      readonly requesting: ResourceHand;
    }
  | { readonly type: 'discard_resources'; readonly discard: ResourceHand }
  /** Also passes in the special build of 5-6 player matches. */
  | { readonly type: 'end_turn' };

export interface OnlineRoomPlayer {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly captainId: CaptainId;
  readonly connected: boolean;
  readonly isHost: boolean;
  /** Absent on servers deployed before the ready check existed. */
  readonly ready?: boolean;
  readonly isBot?: boolean;
  readonly botLevel?: BotLevel;
  /** Only while the room is set to «Alianzas». */
  readonly teamId?: TeamId;
}

export interface OnlineRoomSnapshot {
  readonly code: string;
  readonly hostPlayerId: string;
  readonly maxPlayers: SeatCount;
  readonly started: boolean;
  /** Absent when talking to a server deployed before lobby options existed. */
  readonly options?: GameOptions;
  readonly players: readonly OnlineRoomPlayer[];
  /** Time left when the snapshot was sent; null or absent while no clock is running. */
  readonly turnRemainingMs?: number | null;
}

interface SessionJoinResponse {
  readonly room: OnlineRoomSnapshot;
  readonly playerId: string;
  readonly sessionToken: string;
  readonly reconnected: boolean;
  readonly gameState: GameState | null;
}

/** A seat of a started match left without connection, as the server lists it. */
export interface ReclaimableSeat {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly captainId: CaptainId;
}

interface ServerAck<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly error?: string;
  /** Absent on servers deployed before the seats could be claimed back. */
  readonly errorCode?: string;
  readonly seats?: readonly ReclaimableSeat[];
}

/** A refusal of the server, with what it says the client can do about it. */
class RequestError extends Error {
  readonly errorCode?: string;
  readonly seats?: readonly ReclaimableSeat[];

  constructor(message: string, ack?: ServerAck<unknown>) {
    super(message);
    this.errorCode = ack?.errorCode;
    this.seats = ack?.seats;
  }
}

/** A started match asks which disconnected seat is the player's own. */
export interface SeatChoice {
  readonly code: string;
  readonly playerName: string;
  readonly seats: readonly ReclaimableSeat[];
}

/** A navigator who came back to the match, for the toast «Pablo ha vuelto». */
export interface ReturnedNotice {
  readonly key: number;
  readonly playerId: string;
  readonly name: string;
}

export type { StoredSession };

const local = () => getBrowserStore('local');

function readStoredSession(): StoredSession | null {
  migrateLegacySession(getBrowserStore('session'), local(), Date.now());
  return readLatestSession(local(), Date.now());
}

function writeStoredSession(session: StoredSession): void {
  saveSession(local(), session);
}

/** The seat that the app takes back by itself on opening, if any. */
function readSessionToResume(): StoredSession | null {
  migrateLegacySession(getBrowserStore('session'), local(), Date.now());
  return pickSessionToResume(local(), Date.now(), readInviteCode(window.location.search));
}

/**
 * - idle: no socket (or it gave up)
 * - connecting: first connection; a sleeping Render instance takes up to a minute
 * - reconnecting: the link dropped and socket.io keeps retrying
 */
export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting';

/**
 * Why the last attempt did not get through, for the connection panel.
 * - config: VITE_SERVER_URL missing, malformed or http behind https ('mixed' is still tried)
 * - timeout: nothing answered before CONNECT_DEADLINE_MS
 * - load_failed: the socket.io library itself could not be downloaded
 */
export type ConnectionIssue =
  | { readonly kind: 'config'; readonly problem: ServerUrlProblem }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'load_failed' };

/**
 * What the warm-up request to /health learnt while the socket connects.
 * - unknown: not asked yet; waking: asked, no answer yet; awake: answered; unreachable: failed
 */
export type ServerWake = 'unknown' | 'waking' | 'awake' | 'unreachable';

/** Long enough for a cold start of the server on Render. */
const CONNECT_DEADLINE_MS = 75_000;
const ACK_TIMEOUT_MS = 12_000;
const SESSION_REPLACED_MESSAGE =
  'Has abierto esta partida en otra pestaña o dispositivo. Para seguir aquí, pulsa «Volver a la partida».';
/** Render's free plan sleeps after 15 idle minutes: a newer answer means it is still up. */
const AWAKE_FOR_MS = 5 * 60_000;

interface PendingConnection {
  readonly promise: Promise<Socket>;
  readonly resolve: (socket: Socket) => void;
  readonly reject: (error: Error) => void;
  readonly timer: number;
}

/** A reaction on screen; `key` tells repeated ones apart. */
export interface ActiveReaction extends ReactionEvent {
  readonly key: number;
}

/** A readable reason out of what socket.io reports in 'connect_error'. */
function describeConnectError(err: Error & { readonly description?: unknown }): string {
  const description =
    err.description instanceof Error
      ? err.description.message
      : typeof err.description === 'number' && err.description > 0
        ? `HTTP ${err.description}`
        : null;
  return description ? `${err.message} (${description})` : err.message;
}

export function useMultiplayerGame(serverUrl?: string) {
  const serverConfig = useMemo<ServerUrlConfig>(
    () => (serverUrl ? { url: serverUrl.replace(/\/+$/, ''), problem: null } : getServerUrlConfig()),
    [serverUrl],
  );
  const resolvedUrl = serverConfig.url;
  const configIssue = useMemo<ConnectionIssue | null>(
    () => (serverConfig.problem ? { kind: 'config', problem: serverConfig.problem } : null),
    [serverConfig.problem],
  );

  const socketRef = useRef<Socket | null>(null);
  const pendingRef = useRef<PendingConnection | null>(null);
  /** Seat to claim on every (re)connection; null while not in a room. */
  const seatRef = useRef<StoredSession | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  /** When the current attempt began, for the seconds counter; null outside 'connecting'. */
  const [connectingSince, setConnectingSince] = useState<number | null>(null);
  const [connectionIssue, setConnectionIssue] = useState<ConnectionIssue | null>(configIssue);
  /** Last 'connect_error' of socket.io, as it reported it. */
  const [lastConnectError, setLastConnectError] = useState<string | null>(null);
  const [serverWake, setServerWake] = useState<ServerWake>('unknown');
  const wakeRef = useRef<{ readonly at: number; readonly ok: boolean } | null>(null);
  const warmingRef = useRef<Promise<void> | null>(null);
  // A seat left on purpose waits for the menu's button instead of coming back by itself
  const [isResuming, setIsResuming] = useState(() => readSessionToResume() !== null);
  const [room, setRoomSnapshot] = useState<OnlineRoomSnapshot | null>(null);
  /** End of the running turn clock in this device's time; null without a clock. */
  const [turnDeadlineAt, setTurnDeadlineAt] = useState<number | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [reactions, setReactions] = useState<readonly ActiveReaction[]>([]);
  const reactionKeyRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [savedSession, setSavedSession] = useState<StoredSession | null>(() =>
    readStoredSession(),
  );
  const [seatChoice, setSeatChoice] = useState<SeatChoice | null>(null);
  const [returned, setReturned] = useState<ReturnedNotice | null>(null);
  const returnedKeyRef = useRef(0);

  const setRoom = useCallback((snapshot: OnlineRoomSnapshot | null) => {
    setRoomSnapshot(snapshot);
    const remaining = snapshot?.turnRemainingMs ?? null;
    setTurnDeadlineAt(remaining === null ? null : Date.now() + remaining);
    // Once the match begins, the menu offers to go back to the match, not to the lobby
    const seat = seatRef.current;
    if (seat && snapshot?.code === seat.roomCode && snapshot.started && !seat.started) {
      const next: StoredSession = { ...seat, started: true, savedAt: Date.now() };
      seatRef.current = next;
      writeStoredSession(next);
      setSavedSession(next);
    }
  }, []);

  const enterRoom = useCallback((data: SessionJoinResponse, playerName: string) => {
    const seat: StoredSession = {
      roomCode: data.room.code,
      playerId: data.playerId,
      playerName: playerName.trim() || getT().menu.navigator,
      sessionToken: data.sessionToken,
      savedAt: Date.now(),
      started: data.room.started,
    };
    seatRef.current = seat;
    if (data.gameState?.phase === 'GAME_OVER') {
      forgetSession(local(), seat.roomCode, Date.now());
      setSavedSession(readStoredSession());
    } else {
      writeStoredSession(seat);
      setSavedSession(seat);
    }
    setRoom(data.room);
    setPlayerId(data.playerId);
    setSessionToken(data.sessionToken);
    setGameState(data.gameState);
    setSeatChoice(null);
    setIsResuming(false);
  }, [setRoom]);

  /** Out of the room, and the seat forgotten on this device. */
  const forgetRoom = useCallback(() => {
    const code = seatRef.current?.roomCode;
    seatRef.current = null;
    if (code) forgetSession(local(), code, Date.now());
    setSavedSession(readStoredSession());
    setRoom(null);
    setPlayerId(null);
    setSessionToken(null);
    setGameState(null);
    setReactions([]);
    setIsResuming(false);
  }, [setRoom]);

  /** Claims the current seat with its token, after a page reload or a dropped link. */
  const claimSeat = useCallback(
    (socket: Socket) => {
      const seat = seatRef.current;
      if (!seat) return;
      socket
        .timeout(ACK_TIMEOUT_MS)
        .emit(
          'joinRoom',
          { code: seat.roomCode, playerName: seat.playerName, sessionToken: seat.sessionToken },
          (timeoutError: Error | null, res?: ServerAck<SessionJoinResponse>) => {
            if (seatRef.current !== seat) return;
            if (!timeoutError && res?.ok && res.data) {
              enterRoom(res.data, seat.playerName);
            } else if (timeoutError) {
              // No answer: the seat is kept, and the next connection claims it again
              setIsResuming(false);
              setError('El servidor no responde. Inténtalo de nuevo.');
            } else if (res?.errorCode === 'SEAT_CHOICE_REQUIRED' && res.seats) {
              // The room goes on but this token no longer opens a seat: choose it from the list
              forgetRoom();
              setSeatChoice({ code: seat.roomCode, playerName: seat.playerName, seats: res.seats });
            } else {
              // Rooms live in the server's memory, so they vanish when it restarts
              forgetRoom();
              setError(
                res?.errorCode && res.error ? res.error : `La sala ${seat.roomCode} ya no está activa.`,
              );
            }
          },
        );
    },
    [enterRoom, forgetRoom],
  );

  /** Drops the socket and any attempt in progress. The saved session is kept. */
  const disconnect = useCallback(() => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error('Conexión cancelada.'));
    }
    const socket = socketRef.current;
    socketRef.current = null;
    seatRef.current = null;
    if (socket) {
      socket.off();
      socket.io.off();
      socket.disconnect();
    }
    setStatus('idle');
    setConnectingSince(null);
    setIsResuming(false);
  }, []);

  /**
   * Asks /health so that a sleeping Render instance starts waking up before the player
   * presses Create or Join. Never fails: what it learns goes to `serverWake`.
   */
  const warmUpServer = useCallback((): Promise<void> => {
    if (!resolvedUrl) return Promise.resolve();
    const last = wakeRef.current;
    if (last?.ok && Date.now() - last.at < AWAKE_FOR_MS) {
      setServerWake('awake');
      return Promise.resolve();
    }
    if (warmingRef.current) return warmingRef.current;
    setServerWake('waking');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CONNECT_DEADLINE_MS);
    const warming = fetch(`${resolvedUrl}/health`, { cache: 'no-store', signal: controller.signal })
      .then(
        (res) => res.ok,
        () => false,
      )
      .then((ok) => {
        wakeRef.current = { at: Date.now(), ok };
        setServerWake(ok ? 'awake' : 'unreachable');
        if (!ok) console.warn(`[online] ${resolvedUrl}/health did not answer.`);
      })
      .finally(() => {
        window.clearTimeout(timer);
        warmingRef.current = null;
      });
    warmingRef.current = warming;
    return warming;
  }, [resolvedUrl]);

  const ensureSocket = useCallback((): Promise<Socket> => {
    const existing = socketRef.current;
    if (existing?.connected) {
      return Promise.resolve(existing);
    }
    if (pendingRef.current) {
      return pendingRef.current.promise;
    }
    if (!resolvedUrl) {
      // Production build without VITE_SERVER_URL: localhost would only fail later and in silence
      setConnectionIssue(configIssue);
      setIsResuming(false);
      return Promise.reject(new Error('Servidor online no configurado.'));
    }

    setError(null);
    setConnectionIssue(configIssue);
    let resolve!: (socket: Socket) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<Socket>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const timer = window.setTimeout(() => {
      if (pendingRef.current !== attempt) return;
      pendingRef.current = null;
      reject(new Error('No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.'));
      console.warn(`[online] No connection to ${resolvedUrl} after ${CONNECT_DEADLINE_MS / 1000} s.`);
      setConnectionIssue({ kind: 'timeout' });
      // A link that worked before keeps retrying in the background
      if (!existing) disconnect();
    }, CONNECT_DEADLINE_MS);
    const attempt: PendingConnection = { promise, resolve, reject, timer };
    pendingRef.current = attempt;

    if (existing) {
      if (!existing.active) existing.connect();
      return promise;
    }

    setStatus('connecting');
    setConnectingSince(Date.now());
    setLastConnectError(null);
    void warmUpServer();
    const open = ({ io }: typeof import('socket.io-client')) => {
      // Cancelled while the library was being downloaded
      if (pendingRef.current !== attempt) return;
      const socket = io(resolvedUrl, {
        // Tells the server what this version can draw (see core/onlineProtocol.ts)
        auth: { protocol: ONLINE_PROTOCOL },
        transports: ['websocket', 'polling'],
        // A network that blocks WebSocket still gets through with long polling
        tryAllTransports: true,
        reconnection: true,
        reconnectionDelayMax: 5000,
        timeout: 20_000,
      });
      socketRef.current = socket;

      socket.on('connect', () => {
        if (socketRef.current !== socket) return;
        setStatus('connected');
        setConnectingSince(null);
        setConnectionIssue(null);
        setLastConnectError(null);
        wakeRef.current = { at: Date.now(), ok: true };
        setServerWake('awake');
        claimSeat(socket);
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending) {
          window.clearTimeout(pending.timer);
          pending.resolve(socket);
        }
      });
      socket.on('connect_error', (err: Error) => {
        if (socketRef.current !== socket) return;
        const reason = describeConnectError(err);
        setLastConnectError(reason);
        console.warn(`[online] connect_error with ${resolvedUrl}: ${reason}`);
      });
      socket.on('disconnect', (reason) => {
        if (socketRef.current !== socket) return;
        setStatus('reconnecting');
        // Only this one stops socket.io from retrying by itself
        if (reason === 'io server disconnect') socket.connect();
      });
      socket.on('roomUpdated', (snapshot: OnlineRoomSnapshot) => setRoom(snapshot));
      socket.on('gameState', (nextState: GameState) => {
        setGameState(nextState);
        // A finished match is not one to come back to: the next opening goes to the menu
        const seat = seatRef.current;
        if (nextState.phase === 'GAME_OVER' && seat) {
          forgetSession(local(), seat.roomCode, Date.now());
          setSavedSession(readStoredSession());
        }
      });
      socket.on('sessionReplaced', (event: { readonly code: string }) => {
        if (socketRef.current !== socket || seatRef.current?.roomCode !== event.code) return;
        // Another tab or device took the seat: this one steps aside and does not take it back
        // by itself on its next connection. The saved seat stays for «Volver a la partida».
        seatRef.current = null;
        setSavedSession(readStoredSession());
        setRoom(null);
        setPlayerId(null);
        setSessionToken(null);
        setGameState(null);
        setReactions([]);
        setIsResuming(false);
        setError(SESSION_REPLACED_MESSAGE);
      });
      socket.on('reaction', ({ playerId: senderId, reactionId }: ReactionEvent) => {
        // A newer server could send one this version does not know
        if (getReactionText(reactionId) === null) return;
        reactionKeyRef.current += 1;
        const key = reactionKeyRef.current;
        setReactions((prev) => [...prev.filter((r) => r.playerId !== senderId), { key, playerId: senderId, reactionId }]);
        window.setTimeout(() => setReactions((prev) => prev.filter((r) => r.key !== key)), REACTION_VISIBLE_MS);
      });
      socket.on('actionError', (message: string) => setError(message));
      socket.on('playerReturned', (event: { readonly playerId: string; readonly name: string }) => {
        returnedKeyRef.current += 1;
        setReturned({ key: returnedKeyRef.current, playerId: event.playerId, name: event.name });
      });
    };
    // Only online matches need it, so it stays out of the main bundle
    import('socket.io-client').then(open, () => {
      if (pendingRef.current !== attempt) return;
      disconnect();
      setConnectionIssue({ kind: 'load_failed' });
    });

    return promise;
  }, [claimSeat, configIssue, disconnect, resolvedUrl, setRoom, warmUpServer]);

  /** Gives up the attempt in progress; nothing retries until the player asks. */
  const cancelConnection = useCallback(() => {
    disconnect();
    setConnectionIssue(configIssue);
    setLastConnectError(null);
  }, [configIssue, disconnect]);

  /** Starts over from a fresh socket, keeping the seat to claim back if there was one. */
  const retryConnection = useCallback((): Promise<Socket> => {
    const seat = seatRef.current;
    const wasResuming = isResuming;
    disconnect();
    // A failed warm-up is asked again
    if (wakeRef.current && !wakeRef.current.ok) wakeRef.current = null;
    seatRef.current = seat;
    if (seat && wasResuming) setIsResuming(true);
    return ensureSocket();
  }, [disconnect, ensureSocket, isResuming]);

  /** Emits an acknowledged event; failures reach the player through `error`. */
  const request = useCallback(
    async <T>(event: string, payload: object | null, fallbackError: string): Promise<T> => {
      const socket = await ensureSocket();
      return new Promise<T>((resolve, reject) => {
        const onAck = (timeoutError: Error | null, res?: ServerAck<T>) => {
          if (!timeoutError && res?.ok) {
            resolve(res.data as T);
            return;
          }
          if (socketRef.current !== socket) {
            reject(new Error('Conexión cancelada.'));
            return;
          }
          const message = timeoutError
            ? 'El servidor no responde. Inténtalo de nuevo.'
            : (res?.error ?? fallbackError);
          setError(message);
          reject(new RequestError(message, res));
        };
        const timed = socket.timeout(ACK_TIMEOUT_MS);
        if (payload) {
          timed.emit(event, payload, onAck);
        } else {
          timed.emit(event, onAck);
        }
      });
    },
    [ensureSocket],
  );

  const resumeSession = useCallback(async (stored: StoredSession | null) => {
    if (!stored) return;
    seatRef.current = { ...stored, left: false };
    setIsResuming(true);
    const socket = socketRef.current;
    if (socket?.connected) {
      claimSeat(socket);
    } else {
      // The 'connect' handler claims the seat
      await ensureSocket();
    }
  }, [claimSeat, ensureSocket]);

  const resumeSavedSession = useCallback(() => resumeSession(readStoredSession()), [resumeSession]);

  // A reload drops the socket but not the seat: go straight back to the active room
  useEffect(() => {
    resumeSession(readSessionToResume()).catch(() => {});
    return disconnect;
  }, [disconnect, resumeSession]);

  const createRoom = useCallback(
    async (
      playerName: string,
      maxPlayers: SeatCount = 4,
      captainId: CaptainId = 'cartographer',
      options: GameOptions = DEFAULT_GAME_OPTIONS,
    ) => {
      const data = await request<SessionJoinResponse>(
        'createRoom',
        { playerName, maxPlayers, captainId, options },
        'Error al crear la sala.',
      );
      enterRoom(data, playerName);
      return data;
    },
    [enterRoom, request],
  );

  /**
   * Joins by code or invitation. A seat already held in that room on this device is claimed
   * with its token; `claimPlayerId` takes back a disconnected seat of a started match.
   */
  const joinRoom = useCallback(
    async (code: string, playerName: string, claimPlayerId?: string) => {
      const known = findSessionForRoom(local(), code, Date.now());
      try {
        const data = await request<SessionJoinResponse>(
          'joinRoom',
          {
            code,
            playerName,
            ...(known ? { sessionToken: known.sessionToken } : {}),
            ...(claimPlayerId ? { claimPlayerId } : {}),
          },
          'No se pudo entrar en la sala.',
        );
        enterRoom(data, known && !claimPlayerId ? known.playerName : playerName);
        return data;
      } catch (err) {
        if (err instanceof RequestError && err.errorCode === 'SEAT_CHOICE_REQUIRED' && err.seats) {
          // Not an error for the player: the panel asks which seat is theirs
          setError(null);
          setSeatChoice({ code: code.trim().toUpperCase(), playerName, seats: err.seats });
        }
        throw err;
      }
    },
    [enterRoom, request],
  );

  const clearSeatChoice = useCallback(() => setSeatChoice(null), []);

  const selectCaptain = useCallback(
    async (captainId: CaptainId) => {
      setRoom(
        await request<OnlineRoomSnapshot>(
          'selectCaptain',
          { captainId },
          'No se pudo cambiar de Capitán.',
        ),
      );
    },
    [request, setRoom],
  );

  /** «Alianzas»: one's own seat, or any other for the host. */
  const selectTeam = useCallback(
    async (teamId: TeamId, seatPlayerId: string) => {
      setRoom(
        await request<OnlineRoomSnapshot>(
          'selectTeam',
          { teamId, playerId: seatPlayerId },
          'No se pudo cambiar de equipo.',
        ),
      );
    },
    [request, setRoom],
  );

  const updateRoomOptions = useCallback(
    async (options: GameOptions) => {
      setRoom(
        await request<OnlineRoomSnapshot>(
          'updateRoomOptions',
          { options },
          'No se pudieron cambiar las opciones.',
        ),
      );
    },
    [request, setRoom],
  );

  const setReady = useCallback(
    async (ready: boolean) => {
      setRoom(
        await request<OnlineRoomSnapshot>('setReady', { ready }, 'No se pudo confirmar.'),
      );
    },
    [request, setRoom],
  );

  const addBot = useCallback(
    async (botLevel: BotLevel) => {
      setRoom(
        await request<OnlineRoomSnapshot>('addBot', { botLevel }, 'No se pudo añadir la IA.'),
      );
    },
    [request, setRoom],
  );

  /** Host only: frees the seat of a bot or of a guest who lost the connection. */
  const removeSeat = useCallback(
    async (seatPlayerId: string) => {
      setRoom(
        await request<OnlineRoomSnapshot>(
          'removeSeat',
          { playerId: seatPlayerId },
          'No se pudo liberar el puesto.',
        ),
      );
    },
    [request, setRoom],
  );

  const startGame = useCallback(async () => {
    await request<{ readonly started: true }>('startGame', null, 'No se pudo iniciar la partida.');
  }, [request]);

  const sendAction = useCallback(
    (action: MultiplayerGameAction) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        setError('Sin conexión con el servidor. Intentando reconectar...');
        return;
      }
      setError(null);
      socket.emit(
        'gameAction',
        action,
        (res: ServerAck<{ readonly accepted: true }>) => {
          if (!res.ok && res.error) {
            setError(res.error);
          }
        },
      );
    },
    [],
  );

  /** The bubble appears when the server relays it, for the sender as for everyone else. */
  const sendReaction = useCallback((reactionId: ReactionId) => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    socket.emit('sendReaction', { reactionId }, (res: ServerAck<{ readonly accepted: true }>) => {
      if (!res.ok && res.error) setError(res.error);
    });
  }, []);

  /** Leaves for good: the lobby seat is freed and this device forgets the room. */
  const leaveRoom = useCallback(() => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('leaveRoom');
    }
    forgetRoom();
    setError(null);
  }, [forgetRoom]);

  /**
   * Leaves a match in progress keeping the seat: the server holds it without connection
   * and the menu offers «Volver a la partida». Nothing comes back by itself.
   */
  const leaveMatch = useCallback(() => {
    const seat = seatRef.current;
    if (socketRef.current?.connected) {
      socketRef.current.emit('leaveRoom');
    }
    seatRef.current = null;
    if (seat) {
      const kept: StoredSession = { ...seat, left: true, started: true, savedAt: Date.now() };
      writeStoredSession(kept);
      setSavedSession(kept);
    }
    setRoom(null);
    setPlayerId(null);
    setSessionToken(null);
    setGameState(null);
    setReactions([]);
    setIsResuming(false);
    setError(null);
  }, [setRoom]);

  const clearError = useCallback(() => setError(null), []);

  return {
    status,
    connected: status === 'connected',
    connecting: status === 'connecting',
    isResuming,
    connect: ensureSocket,
    disconnect,
    cancelConnection,
    retryConnection,
    warmUpServer,
    serverUrl: resolvedUrl,
    connectingSince,
    connectionIssue,
    lastConnectError,
    serverWake,
    room,
    turnDeadlineAt,
    playerId,
    sessionToken,
    gameState,
    error,
    savedSession,
    createRoom,
    joinRoom,
    selectCaptain,
    selectTeam,
    updateRoomOptions,
    setReady,
    addBot,
    removeSeat,
    resumeSavedSession,
    startGame,
    sendAction,
    reactions,
    sendReaction,
    leaveRoom,
    leaveMatch,
    seatChoice,
    clearSeatChoice,
    returned,
    clearError,
  };
}
