/**
 * Seats of online rooms remembered on this device, so that closing the tab, a reload or
 * the phone killing the browser do not cost the seat. They live in localStorage, one per
 * room, and expire a day after they were last used.
 */

export interface StoredSession {
  readonly roomCode: string;
  readonly playerId: string;
  readonly playerName: string;
  readonly sessionToken: string;
  /** Last time it was used, in ms. */
  readonly savedAt: number;
  /** The match had begun, so the menu offers to go back to it instead of to the lobby. */
  readonly started?: boolean;
  /** Left on purpose: the seat is kept, but the app does not go back by itself. */
  readonly left?: boolean;
}

/** Minimal Storage, so that the tests can pass a Map-backed one. */
export interface SessionStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const SESSIONS_KEY = 'kharos-online-sessions-v2';
/** Where older versions kept the one session, in sessionStorage. */
export const LEGACY_SESSION_KEY = 'catan-archipelago-session-v1';

function isSession(value: unknown): value is StoredSession {
  const v = value as Partial<StoredSession> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.roomCode === 'string' &&
    typeof v.playerId === 'string' &&
    typeof v.playerName === 'string' &&
    typeof v.sessionToken === 'string' &&
    typeof v.savedAt === 'number'
  );
}

/** The sessions still valid at `now`, by room code. Never throws. */
export function readSessions(store: SessionStore | null, now: number): Record<string, StoredSession> {
  if (!store) return {};
  try {
    const parsed = JSON.parse(store.getItem(SESSIONS_KEY) ?? '{}') as Record<string, unknown>;
    const valid: Record<string, StoredSession> = {};
    for (const [code, session] of Object.entries(parsed ?? {})) {
      if (isSession(session) && now - session.savedAt < SESSION_TTL_MS && session.roomCode === code) {
        valid[code] = session;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

function writeSessions(store: SessionStore | null, sessions: Record<string, StoredSession>): void {
  if (!store) return;
  try {
    if (Object.keys(sessions).length === 0) store.removeItem(SESSIONS_KEY);
    else store.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // Storage full or blocked: the seat can still be claimed back from the room's list
  }
}

/** The most recently used session, the one the app goes back to. */
export function readLatestSession(store: SessionStore | null, now: number): StoredSession | null {
  const all = Object.values(readSessions(store, now));
  return all.reduce<StoredSession | null>((best, s) => (!best || s.savedAt > best.savedAt ? s : best), null);
}

export function findSessionForRoom(
  store: SessionStore | null,
  roomCode: string,
  now: number,
): StoredSession | null {
  return readSessions(store, now)[roomCode.trim().toUpperCase()] ?? null;
}

/**
 * The seat to go back to when the app opens. With an invitation, only a seat in that room:
 * the link says where the player wants to be. Without one, the latest seat not left on purpose.
 */
export function pickSessionToResume(
  store: SessionStore | null,
  now: number,
  inviteCode: string | null,
): StoredSession | null {
  if (inviteCode !== null) return findSessionForRoom(store, inviteCode, now);
  const latest = readLatestSession(store, now);
  return latest && !latest.left ? latest : null;
}

/** Saves (or refreshes) the seat of a room; expired ones are dropped on the way. */
export function saveSession(store: SessionStore | null, session: StoredSession): void {
  const sessions = readSessions(store, session.savedAt);
  sessions[session.roomCode] = session;
  writeSessions(store, sessions);
}

export function forgetSession(store: SessionStore | null, roomCode: string, now: number): void {
  const sessions = readSessions(store, now);
  delete sessions[roomCode];
  writeSessions(store, sessions);
}

/** Brings the session of an older version over from sessionStorage, once. */
export function migrateLegacySession(
  legacy: SessionStore | null,
  store: SessionStore | null,
  now: number,
): void {
  if (!legacy) return;
  try {
    const raw = legacy.getItem(LEGACY_SESSION_KEY);
    if (!raw) return;
    legacy.removeItem(LEGACY_SESSION_KEY);
    const old = JSON.parse(raw) as Partial<StoredSession>;
    const session = { ...old, savedAt: now };
    if (isSession(session) && !findSessionForRoom(store, session.roomCode, now)) {
      saveSession(store, session);
    }
  } catch {
    // Nothing worth keeping
  }
}

/** window.localStorage, or null where it is blocked. */
export function getBrowserStore(kind: 'local' | 'session' = 'local'): SessionStore | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}
