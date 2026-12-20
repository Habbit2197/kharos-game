import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import type { CaptainId } from '../../app/src/core/captains.ts';
import type { GameOptions, SeatCount } from '../../app/src/core/gameOptions.ts';
import type { BotLevel } from '../../app/src/core/types.ts';
import type {
  ClientGameAction,
  JoinRoomPayload,
  RoomCallbackResult,
  SelectTeamPayload,
  SendReactionPayload,
  SessionJoinPayload,
} from './protocol.ts';
import { adaptStateForProtocol, readClientProtocol } from '../../app/src/core/onlineProtocol.ts';
import type { GameState } from '../../app/src/core/types.ts';
import { RoomError, RoomManager, ROOM_SWEEP_INTERVAL_MS } from './roomManager.ts';
import type { GameUpdate, JoinResult } from './roomManager.ts';

// Render (and most hosts) give the port in PORT and need the server reachable from outside
const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';

const PACKAGE_VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    readonly version: string;
  }
).version;
/** Render sets RENDER_GIT_COMMIT on every deploy. */
const COMMIT = process.env.RENDER_GIT_COMMIT ?? process.env.GIT_COMMIT ?? null;
const STARTED_AT = new Date().toISOString();

const app = express();
app.use(cors({ origin: true }));
app.use(express.json());

app.get('/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    service: 'catan-authoritative-server',
    version: PACKAGE_VERSION,
    commit: COMMIT,
    node: process.version,
    startedAt: STARTED_AT,
    uptimeSeconds: Math.round(process.uptime()),
    ...roomManager.getStats(),
  });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
  },
});

const roomManager = new RoomManager();

/** One pending timer per room: the next bot move or the end of the turn clock. */
const automationTimers = new Map<string, NodeJS.Timeout>();

/** What each socket declared it understands: older clients get a state they can draw. */
const protocolBySocketId = new Map<string, number>();

function stateFor(socketId: string, state: GameState): GameState {
  return adaptStateForProtocol(state, protocolBySocketId.get(socketId) ?? 1);
}

function broadcastGame({ snapshot, stateBySocketId }: GameUpdate): void {
  io.to(snapshot.code).emit('roomUpdated', snapshot);
  for (const [targetSocketId, filteredState] of stateBySocketId) {
    io.to(targetSocketId).emit('gameState', stateFor(targetSocketId, filteredState));
  }
}

/**
 * After a socket sits down: the room it left hears about it, and the other tab or device
 * that held this seat steps aside instead of staying in the room without a seat.
 */
function settleSeatChange(socket: Socket, code: string, { left, replacedSocketId }: JoinResult): void {
  if (left && left.code !== code) {
    socket.leave(left.code);
    if (left.room) {
      io.to(left.room.code).emit('roomUpdated', left.room);
      scheduleAutomation(left.room.code);
    }
  }
  if (replacedSocketId) {
    io.to(replacedSocketId).emit('sessionReplaced', { code });
    io.in(replacedSocketId).socketsLeave(code);
  }
}

/** Call after anything that can change what the room is waiting for. */
function scheduleAutomation(roomCode: string): void {
  clearTimeout(automationTimers.get(roomCode));
  automationTimers.delete(roomCode);
  const delay = roomManager.getAutomationDelay(roomCode);
  if (delay === null) {
    return;
  }
  const timer = setTimeout(() => {
    automationTimers.delete(roomCode);
    try {
      const update = roomManager.runAutomation(roomCode);
      if (update) {
        broadcastGame(update);
      }
    } catch (err) {
      // Not rescheduled, so that a broken room cannot spin
      console.error(`Automation failed in room ${roomCode}:`, err);
      return;
    }
    scheduleAutomation(roomCode);
  }, delay + 5);
  automationTimers.set(roomCode, timer);
}

io.on('connection', (socket) => {
  protocolBySocketId.set(socket.id, readClientProtocol(socket.handshake.auth));

  socket.on(
    'createRoom',
    (
      payload: {
        readonly playerName: string;
        readonly maxPlayers?: SeatCount;
        readonly captainId?: CaptainId;
        readonly options?: Partial<GameOptions>;
      },
      ack?: (res: RoomCallbackResult<SessionJoinPayload>) => void,
    ) => {
      try {
        const joined = roomManager.createRoom(
          socket.id,
          payload.playerName,
          payload.maxPlayers ?? 4,
          payload.captainId,
          payload.options,
        );
        const { left: _left, replacedSocketId: _replaced, returned: _returned, ...result } = joined;
        socket.join(result.room.code);
        settleSeatChange(socket, result.room.code, joined);
        io.to(result.room.code).emit('roomUpdated', result.room);
        ack?.({ ok: true, data: result });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al crear la sala.',
        });
      }
    },
  );

  socket.on(
    'selectCaptain',
    (
      payload: { readonly captainId: CaptainId },
      ack?: (res: RoomCallbackResult) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const snapshot = roomManager.selectCaptain(
          binding.roomCode,
          binding.playerId,
          payload.captainId,
        );
        io.to(snapshot.code).emit('roomUpdated', snapshot);
        ack?.({ ok: true, data: snapshot });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al elegir Capitán.',
        });
      }
    },
  );

  socket.on(
    'selectTeam',
    (
      payload: SelectTeamPayload,
      ack?: (res: RoomCallbackResult) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const snapshot = roomManager.selectTeam(
          binding.roomCode,
          binding.playerId,
          payload.teamId,
          payload.playerId,
        );
        io.to(snapshot.code).emit('roomUpdated', snapshot);
        ack?.({ ok: true, data: snapshot });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al elegir equipo.',
        });
      }
    },
  );

  socket.on(
    'updateRoomOptions',
    (
      payload: { readonly options: Partial<GameOptions> },
      ack?: (res: RoomCallbackResult) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const snapshot = roomManager.updateRoomOptions(
          binding.roomCode,
          binding.playerId,
          payload.options,
        );
        io.to(snapshot.code).emit('roomUpdated', snapshot);
        ack?.({ ok: true, data: snapshot });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al cambiar las opciones.',
        });
      }
    },
  );

  socket.on(
    'setReady',
    (
      payload: { readonly ready: boolean },
      ack?: (res: RoomCallbackResult) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const snapshot = roomManager.setReady(
          binding.roomCode,
          binding.playerId,
          payload.ready,
        );
        io.to(snapshot.code).emit('roomUpdated', snapshot);
        ack?.({ ok: true, data: snapshot });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al confirmar.',
        });
      }
    },
  );

  socket.on(
    'addBot',
    (
      payload: { readonly botLevel: BotLevel },
      ack?: (res: RoomCallbackResult) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const snapshot = roomManager.addBot(
          binding.roomCode,
          binding.playerId,
          payload.botLevel,
        );
        io.to(snapshot.code).emit('roomUpdated', snapshot);
        ack?.({ ok: true, data: snapshot });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al añadir la IA.',
        });
      }
    },
  );

  socket.on(
    'removeSeat',
    (
      payload: { readonly playerId: string },
      ack?: (res: RoomCallbackResult) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const snapshot = roomManager.removeSeat(
          binding.roomCode,
          binding.playerId,
          payload.playerId,
        );
        io.to(snapshot.code).emit('roomUpdated', snapshot);
        ack?.({ ok: true, data: snapshot });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al liberar el puesto.',
        });
      }
    },
  );

  socket.on(
    'joinRoom',
    (payload: JoinRoomPayload, ack?: (res: RoomCallbackResult<SessionJoinPayload>) => void) => {
      try {
        const joined = roomManager.joinRoom(
          socket.id,
          payload.code,
          payload.playerName,
          payload.sessionToken,
          typeof payload.claimPlayerId === 'string' ? payload.claimPlayerId : undefined,
        );
        const { returned, left: _left, replacedSocketId: _replaced, claimed, ...joinedData } = joined;
        const result = {
          ...joinedData,
          gameState: joinedData.gameState && stateFor(socket.id, joinedData.gameState),
        };
        socket.join(result.room.code);
        settleSeatChange(socket, result.room.code, joined);
        io.to(result.room.code).emit('roomUpdated', result.room);
        if (returned) {
          // «Pablo ha vuelto»: the others hear it, not the one who came back
          socket.to(result.room.code).emit('playerReturned', returned);
        }
        if (claimed) {
          // The log line «X ha reclamado la plaza de Y» is for the whole table
          const update = roomManager.getGameUpdate(result.room.code);
          if (update) broadcastGame(update);
          scheduleAutomation(result.room.code);
        } else if (result.gameState) {
          socket.emit('gameState', result.gameState);
          scheduleAutomation(result.room.code);
        }
        ack?.({ ok: true, data: result });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al unirse a la sala.',
          ...(err instanceof RoomError
            ? { errorCode: err.code, ...(err.seats ? { seats: err.seats } : {}) }
            : {}),
        });
      }
    },
  );

  socket.on(
    'startGame',
    (ack?: (res: RoomCallbackResult<{ readonly started: true }>) => void) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        broadcastGame(roomManager.startGame(binding.roomCode, binding.playerId));
        scheduleAutomation(binding.roomCode);
        ack?.({ ok: true, data: { started: true } });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al iniciar partida.',
        });
      }
    },
  );

  socket.on(
    'gameAction',
    (
      action: ClientGameAction,
      ack?: (res: RoomCallbackResult<{ readonly accepted: true }>) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('Sesión no vinculada a ninguna sala.');
        }
        broadcastGame(
          roomManager.handlePlayerAction(binding.roomCode, binding.playerId, action),
        );
        scheduleAutomation(binding.roomCode);
        ack?.({ ok: true, data: { accepted: true } });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Acción rechazada por el servidor.';
        socket.emit('actionError', message);
        ack?.({ ok: false, error: message });
      }
    },
  );

  socket.on(
    'sendReaction',
    (
      payload: SendReactionPayload,
      ack?: (res: RoomCallbackResult<{ readonly accepted: true }>) => void,
    ) => {
      try {
        const binding = roomManager.getSocketBinding(socket.id);
        if (!binding) {
          throw new Error('No perteneces a ninguna sala.');
        }
        const reaction = roomManager.sendReaction(
          binding.roomCode,
          binding.playerId,
          payload.reactionId,
        );
        io.to(binding.roomCode).emit('reaction', reaction);
        ack?.({ ok: true, data: { accepted: true } });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : 'Error al enviar la reacción.',
        });
      }
    },
  );

  socket.on('leaveRoom', () => {
    const binding = roomManager.getSocketBinding(socket.id);
    if (!binding) {
      return;
    }
    socket.leave(binding.roomCode);
    const snapshot = roomManager.leaveRoom(socket.id);
    if (snapshot) {
      io.to(snapshot.code).emit('roomUpdated', snapshot);
      scheduleAutomation(snapshot.code);
    }
  });

  socket.on('disconnect', () => {
    protocolBySocketId.delete(socket.id);
    const snapshot = roomManager.disconnectSocket(socket.id);
    if (snapshot) {
      io.to(snapshot.code).emit('roomUpdated', snapshot);
      scheduleAutomation(snapshot.code);
    }
  });
});

// Rooms that nobody comes back to are closed, with their timers
setInterval(() => {
  for (const code of roomManager.sweepIdleRooms()) {
    clearTimeout(automationTimers.get(code));
    automationTimers.delete(code);
  }
}, ROOM_SWEEP_INTERVAL_MS).unref();

httpServer.listen(PORT, HOST, () => {
  const address = httpServer.address();
  const port = typeof address === 'object' && address ? address.port : PORT;
  // Tests read this line to learn the port when PORT=0
  console.log(
    `Catan authoritative server listening on http://${HOST}:${port} (Node ${process.version})`,
  );
});

// Render sends SIGTERM before a deploy or a restart: close cleanly instead of being killed
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    console.log(`${signal} received: closing (rooms in memory are lost).`);
    void io.close();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
