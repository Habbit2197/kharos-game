import { describe, expect, it } from 'vitest';
import {
  findSessionForRoom,
  forgetSession,
  LEGACY_SESSION_KEY,
  migrateLegacySession,
  pickSessionToResume,
  readLatestSession,
  readSessions,
  saveSession,
  SESSION_TTL_MS,
  SESSIONS_KEY,
} from './onlineSession.ts';
import type { SessionStore, StoredSession } from './onlineSession.ts';

function memoryStore(): SessionStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const seat = (roomCode: string, savedAt: number, extra: Partial<StoredSession> = {}): StoredSession => ({
  roomCode,
  playerId: 'p2',
  playerName: 'Pablo',
  sessionToken: `token-${roomCode}`,
  savedAt,
  ...extra,
});

describe('online sessions on this device', () => {
  it('keeps one seat per room and goes back to the latest', () => {
    const store = memoryStore();
    saveSession(store, seat('ABCD', 1_000));
    saveSession(store, seat('WXYZ', 2_000, { started: true }));
    expect(Object.keys(readSessions(store, 3_000)).sort()).toEqual(['ABCD', 'WXYZ']);
    expect(readLatestSession(store, 3_000)?.roomCode).toBe('WXYZ');
    expect(findSessionForRoom(store, ' abcd ', 3_000)?.sessionToken).toBe('token-ABCD');
    forgetSession(store, 'WXYZ', 3_000);
    expect(readLatestSession(store, 3_000)?.roomCode).toBe('ABCD');
  });

  it('survives a reload because it lives in localStorage, and expires after a day', () => {
    const store = memoryStore();
    saveSession(store, seat('ABCD', 0));
    // A reload reads the same storage again
    expect(readLatestSession(store, SESSION_TTL_MS - 1)?.roomCode).toBe('ABCD');
    expect(readLatestSession(store, SESSION_TTL_MS)).toBeNull();
    // Saving another drops the stale one
    saveSession(store, seat('WXYZ', SESSION_TTL_MS + 5));
    expect(Object.keys(JSON.parse(store.data.get(SESSIONS_KEY)!))).toEqual(['WXYZ']);
  });

  it('ignores broken data and moves the session of older versions over', () => {
    const store = memoryStore();
    store.setItem(SESSIONS_KEY, '{not json');
    expect(readSessions(store, 0)).toEqual({});
    store.setItem(SESSIONS_KEY, JSON.stringify({ ABCD: { roomCode: 'ABCD' } }));
    expect(readSessions(store, 0)).toEqual({});

    const legacy = memoryStore();
    legacy.setItem(
      LEGACY_SESSION_KEY,
      JSON.stringify({ roomCode: 'QRST', playerId: 'p3', playerName: 'Lucía', sessionToken: 't' }),
    );
    migrateLegacySession(legacy, store, 50);
    expect(legacy.getItem(LEGACY_SESSION_KEY)).toBeNull();
    expect(findSessionForRoom(store, 'QRST', 60)).toMatchObject({ playerId: 'p3', savedAt: 50 });
  });

  it('works without storage at all', () => {
    expect(readLatestSession(null, 0)).toBeNull();
    expect(() => saveSession(null, seat('ABCD', 0))).not.toThrow();
  });

  it('opens the room of an invitation, never the latest seat of another room', () => {
    const store = memoryStore();
    saveSession(store, seat('ABCD', 1_000, { started: true }));
    saveSession(store, seat('WXYZ', 2_000, { started: true }));
    // Without an invitation: the latest seat
    expect(pickSessionToResume(store, 3_000, null)?.roomCode).toBe('WXYZ');
    // An invitation to a room with a saved seat: that seat
    expect(pickSessionToResume(store, 3_000, 'ABCD')?.roomCode).toBe('ABCD');
    // An invitation to a new room: nothing to resume, the invitation goes first
    expect(pickSessionToResume(store, 3_000, 'QRST')).toBeNull();
  });

  it('does not come back by itself to a seat left on purpose, unless the invitation asks for it', () => {
    const store = memoryStore();
    saveSession(store, seat('ABCD', 1_000, { started: true, left: true }));
    expect(pickSessionToResume(store, 2_000, null)).toBeNull();
    expect(pickSessionToResume(store, 2_000, 'ABCD')?.roomCode).toBe('ABCD');
    expect(pickSessionToResume(store, 1_000 + SESSION_TTL_MS, 'ABCD')).toBeNull();
  });
});
