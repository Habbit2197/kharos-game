/**
 * Starts the real server (`node src/index.ts`, as Render does) on a free port and plays the
 * opening of an online match with 3 to 6 socket.io clients.
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getLegalSetupSettlementVertices } from '../../app/src/core/gameEngine.ts';
import type { SeatCount } from '../../app/src/core/gameOptions.ts';
import type { GameState } from '../../app/src/core/types.ts';
import type {
  PlayerReturnedEvent,
  RoomCallbackResult,
  RoomSnapshot,
  SessionJoinPayload,
} from './protocol.ts';

const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));

let server: ChildProcess;
let baseUrl: string;
const sockets: Socket[] = [];

/** `node src/index.ts` with PORT=0; the port comes from its "listening" line. */
function startServer(): Promise<string> {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, ['src/index.ts'], {
      cwd: SERVER_DIR,
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', NODE_ENV: 'test' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      const match = /listening on http:\/\/[^:]+:(\d+)/.exec(output);
      if (match) resolve(`http://127.0.0.1:${match[1]}`);
    };
    server.stdout?.on('data', onData);
    server.stderr?.on('data', onData);
    server.once('exit', (code) => reject(new Error(`Server exited (${code}):\n${output}`)));
    setTimeout(() => reject(new Error(`Server did not start:\n${output}`)), 15_000);
  });
}

function connect(): Promise<Socket> {
  const socket = io(baseUrl, { transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function emit<T>(socket: Socket, event: string, payload?: object): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAck = (err: Error | null, res: RoomCallbackResult<T>) => {
      if (err) reject(err);
      else if (!res.ok) reject(new Error(`${event}: ${res.error}`));
      else resolve(res.data as T);
    };
    const timed = socket.timeout(5000);
    if (payload) timed.emit(event, payload, onAck);
    else timed.emit(event, onAck);
  });
}

/** Resolves with the first event that passes `accept`; registered before the cause is sent. */
function nextEvent<T>(socket: Socket, event: string, accept: (data: T) => boolean = () => true): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`No '${event}' on ${socket.id}`));
    }, 5000);
    const listener = (data: T) => {
      if (!accept(data)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(data);
    };
    socket.on(event, listener);
  });
}

/** The whole acknowledgement, also when it is a refusal. */
function emitRaw<T>(socket: Socket, event: string, payload: object): Promise<RoomCallbackResult<T>> {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit(event, payload, (err: Error | null, res: RoomCallbackResult<T>) =>
      err ? reject(err) : resolve(res),
    );
  });
}

beforeAll(async () => {
  baseUrl = await startServer();
}, 20_000);

afterAll(() => {
  for (const socket of sockets) socket.disconnect();
  server?.kill('SIGTERM');
});

describe('real server over socket.io', () => {
  it('answers /health with the runtime details', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ ok: true, node: process.version });
    expect(typeof body.uptimeSeconds).toBe('number');
    expect(typeof body.rooms).toBe('number');
    expect(body).toHaveProperty('version');
    expect(body).toHaveProperty('commit');
  });

  it.each([3, 4, 5, 6] as const)(
    'plays the opening of a %i-seat room and lets a guest come back with its token',
    async (seats: SeatCount) => {
      const host = await connect();
      const created = await emit<SessionJoinPayload>(host, 'createRoom', {
        playerName: 'Anfitrión',
        maxPlayers: seats,
      });
      const { code } = created.room;
      expect(code).toMatch(/^[A-Z]{4}$/);
      expect(created.room.maxPlayers).toBe(seats);

      const guests: { socket: Socket; session: SessionJoinPayload }[] = [];
      for (let idx = 1; idx < seats; idx++) {
        const socket = await connect();
        const session = await emit<SessionJoinPayload>(socket, 'joinRoom', {
          code: code.toLowerCase(),
          playerName: `Invitado ${idx}`,
        });
        guests.push({ socket, session });
      }

      // A room is full at its seat count
      const extra = await connect();
      await expect(
        emit(extra, 'joinRoom', { code, playerName: 'Sobra' }),
      ).rejects.toThrow();
      extra.disconnect();

      // The host cannot start before everyone is ready
      await expect(emit(host, 'startGame')).rejects.toThrow(/confirmar/);
      for (const { socket } of guests) await emit<RoomSnapshot>(socket, 'setReady', { ready: true });

      const everyone = [host, ...guests.map((guest) => guest.socket)];
      const states = everyone.map((socket) => nextEvent<GameState>(socket, 'gameState'));
      await emit(host, 'startGame');
      const firstStates = await Promise.all(states);
      for (const state of firstStates) {
        expect(state.players).toHaveLength(seats);
        expect(state.phase).toBe('SETUP_ROUND_1');
      }

      // Whoever has the turn places their first port, and everyone sees it
      const state = firstStates[0];
      const activeId = state.players[state.activePlayerIndex].id;
      const playerIds = [created.playerId, ...guests.map((guest) => guest.session.playerId)];
      const active = everyone[playerIds.indexOf(activeId)];
      const vertexId = getLegalSetupSettlementVertices(state)[0];
      const placed = everyone.map((socket) =>
        nextEvent<GameState>(socket, 'gameState', (next) => next.buildings[vertexId] !== undefined),
      );
      await emit(active, 'gameAction', { type: 'place_setup_settlement', vertexId });
      for (const next of await Promise.all(placed)) {
        expect(next.buildings[vertexId]?.ownerId).toBe(activeId);
      }

      // Someone out of turn is refused
      const idle = everyone.find((socket) => socket !== active)!;
      await expect(
        emit(idle, 'gameAction', { type: 'place_setup_settlement', vertexId }),
      ).rejects.toThrow();

      // A guest drops and comes back with its session token, to the same seat
      const leaving = guests[guests.length - 1];
      const dropped = nextEvent<RoomSnapshot>(host, 'roomUpdated', (room) =>
        room.players.some((p) => p.id === leaving.session.playerId && !p.connected),
      );
      leaving.socket.disconnect();
      await dropped;

      const back = await connect();
      const rejoined = await emit<SessionJoinPayload>(back, 'joinRoom', {
        code,
        playerName: leaving.session.room.players.at(-1)?.name ?? 'Invitado',
        sessionToken: leaving.session.sessionToken,
      });
      expect(rejoined.reconnected).toBe(true);
      expect(rejoined.playerId).toBe(leaving.session.playerId);
      expect(rejoined.gameState?.buildings[vertexId]?.ownerId).toBe(activeId);
      expect(rejoined.room.players.find((p) => p.id === rejoined.playerId)?.connected).toBe(true);

      // Without the token, the started match keeps strangers out
      const stranger = await connect();
      await expect(
        emit(stranger, 'joinRoom', { code, playerName: 'Intruso' }),
      ).rejects.toThrow();

      for (const socket of [...everyone, back, stranger]) socket.disconnect();
    },
    20_000,
  );

  it('lets people come back to a started match: token, reload, claimed seat, never a connected one', async () => {
    const host = await connect();
    const created = await emit<SessionJoinPayload>(host, 'createRoom', {
      playerName: 'Elena',
      maxPlayers: 3,
    });
    const { code } = created.room;
    const pablo = await connect();
    const pabloSession = await emit<SessionJoinPayload>(pablo, 'joinRoom', { code, playerName: 'Pablo' });
    const lucia = await connect();
    const luciaSession = await emit<SessionJoinPayload>(lucia, 'joinRoom', { code, playerName: 'Lucía' });
    await emit(pablo, 'setReady', { ready: true });
    await emit(lucia, 'setReady', { ready: true });
    const started = nextEvent<GameState>(host, 'gameState');
    await emit(host, 'startGame');
    await started;

    // 1. Pablo closes the tab and comes back with his token: the host hears «Pablo ha vuelto»
    const pabloAway = nextEvent<RoomSnapshot>(host, 'roomUpdated', (room) =>
      room.players.some((p) => p.id === pabloSession.playerId && !p.connected),
    );
    pablo.disconnect();
    await pabloAway;
    const announced = nextEvent<PlayerReturnedEvent>(host, 'playerReturned');
    const pabloBack = await connect();
    const withToken = await emit<SessionJoinPayload>(pabloBack, 'joinRoom', {
      code,
      playerName: 'Pablo',
      sessionToken: pabloSession.sessionToken,
    });
    expect(withToken.playerId).toBe(pabloSession.playerId);
    expect(withToken.gameState?.phase).toBe('SETUP_ROUND_1');
    expect(await announced).toEqual({ playerId: pabloSession.playerId, name: 'Pablo' });

    // 2. A reload: a new socket with the token while the old one is still up takes over the seat
    const reloaded = await connect();
    const afterReload = await emit<SessionJoinPayload>(reloaded, 'joinRoom', {
      code,
      playerName: 'Pablo',
      sessionToken: pabloSession.sessionToken,
    });
    expect(afterReload.playerId).toBe(pabloSession.playerId);
    pabloBack.disconnect();
    // The old socket going away does not mark the seat as disconnected
    const stillHere = await emit<SessionJoinPayload>(reloaded, 'joinRoom', {
      code,
      playerName: 'Pablo',
      sessionToken: pabloSession.sessionToken,
    });
    expect(stillHere.room.players.find((p) => p.id === pabloSession.playerId)?.connected).toBe(true);

    // 3. Lucía loses her phone's tab and its token: she chooses her seat from the list
    const luciaAway = nextEvent<RoomSnapshot>(host, 'roomUpdated', (room) =>
      room.players.some((p) => p.id === luciaSession.playerId && !p.connected),
    );
    lucia.disconnect();
    await luciaAway;
    const luciaNew = await connect();
    const choice = await emitRaw<SessionJoinPayload>(luciaNew, 'joinRoom', { code, playerName: 'Lucía' });
    expect(choice.ok).toBe(false);
    expect(choice.errorCode).toBe('SEAT_CHOICE_REQUIRED');
    expect(choice.seats?.map((seat) => seat.id)).toEqual([luciaSession.playerId]);

    // 4. Nobody may take a connected seat, the host's or Pablo's
    for (const target of [created.playerId, pabloSession.playerId]) {
      const refused = await emitRaw<SessionJoinPayload>(luciaNew, 'joinRoom', {
        code,
        playerName: 'Intrusa',
        claimPlayerId: target,
      });
      expect(refused.ok).toBe(false);
      expect(refused.errorCode).toBe('SEAT_NOT_CLAIMABLE');
    }

    const luciaAnnounced = nextEvent<PlayerReturnedEvent>(host, 'playerReturned');
    const claimed = await emit<SessionJoinPayload>(luciaNew, 'joinRoom', {
      code,
      playerName: 'Lucía',
      claimPlayerId: luciaSession.playerId,
    });
    expect(claimed.playerId).toBe(luciaSession.playerId);
    expect(claimed.sessionToken).not.toBe(luciaSession.sessionToken);
    expect(claimed.gameState?.players).toHaveLength(3);
    expect((await luciaAnnounced).name).toBe('Lucía');
    expect(claimed.room.players.every((p) => p.connected)).toBe(true);

    // With everyone back, a stranger has nothing to claim
    const stranger = await connect();
    const none = await emitRaw(stranger, 'joinRoom', { code, playerName: 'Nadie' });
    expect(none.errorCode).toBe('NO_SEAT_TO_CLAIM');

    // /health counts the started room
    const health = (await (await fetch(`${baseUrl}/health`)).json()) as {
      startedRooms: number;
      cleanedRooms: number;
    };
    expect(health.startedRooms).toBeGreaterThanOrEqual(1);
    // Nothing has been idle long enough to be closed yet
    expect(health.cleanedRooms).toBe(0);

    for (const socket of [host, reloaded, luciaNew, stranger]) socket.disconnect();
  }, 20_000);
});

describe('one connection per seat', () => {
  it('tells the other tab that held the seat to step aside', async () => {
    const host = await connect();
    const created = await emit<SessionJoinPayload>(host, 'createRoom', { playerName: 'Elena', maxPlayers: 2 });
    const { code } = created.room;
    const firstTab = await connect();
    const session = await emit<SessionJoinPayload>(firstTab, 'joinRoom', { code, playerName: 'Pablo' });
    await emit(firstTab, 'setReady', { ready: true });
    const started = nextEvent<GameState>(firstTab, 'gameState');
    await emit(host, 'startGame');
    await started;

    // A second tab of the same device opens the match with the saved token
    const replaced = nextEvent<{ readonly code: string }>(firstTab, 'sessionReplaced');
    const secondTab = await connect();
    const taken = await emit<SessionJoinPayload>(secondTab, 'joinRoom', {
      code,
      playerName: 'Pablo',
      sessionToken: session.sessionToken,
    });
    expect(taken.playerId).toBe(session.playerId);
    expect(taken.gameState?.players.map((p) => p.id)).toContain(session.playerId);
    expect(await replaced).toEqual({ code });
    // The first tab no longer acts for the seat
    await expect(emit(firstTab, 'gameAction', { type: 'end_turn' })).rejects.toThrow();

    for (const socket of [host, firstTab, secondTab]) socket.disconnect();
  }, 20_000);
});
