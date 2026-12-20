import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import { makeConfig, type ClientMessage, type ServerMessage } from '@lantern-heist/engine';
import { createLanternServer, type LanternServerHandle } from '../src/index.js';

interface TestClient {
  readonly ws: WebSocket;
  readonly messages: ServerMessage[];
  send(msg: ClientMessage): void;
  waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
    timeoutMs?: number,
  ): Promise<Extract<ServerMessage, { type: T }>>;
  close(): Promise<void>;
}

async function connectClient(port: number): Promise<TestClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const messages: ServerMessage[] = [];
  const waiters: Array<{
    type: ServerMessage['type'];
    predicate?: (msg: ServerMessage) => boolean;
    resolve: (msg: ServerMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString('utf8')) as ServerMessage;
    messages.push(msg);
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i]!;
      if (w.type === msg.type && (!w.predicate || w.predicate(msg))) {
        clearTimeout(w.timer);
        waiters.splice(i, 1);
        w.resolve(msg);
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    messages,
    send(msg) {
      ws.send(JSON.stringify(msg));
    },
    waitFor(type, predicate, timeoutMs = 2500) {
      const existing = messages.find(
        (m) => m.type === type && (!predicate || predicate(m as Extract<ServerMessage, { type: typeof type }>)),
      );
      if (existing) {
        return Promise.resolve(existing as Extract<ServerMessage, { type: typeof type }>);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for '${type}'. Received: ${JSON.stringify(messages.map((m) => m.type))}`));
        }, timeoutMs);
        waiters.push({
          type,
          ...(predicate ? { predicate: (m) => predicate(m as Extract<ServerMessage, { type: typeof type }>) } : {}),
          resolve: (m) => resolve(m as Extract<ServerMessage, { type: typeof type }>),
          reject,
          timer,
        });
      });
    },
    close() {
      if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
      return new Promise((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

async function createRoom(client: TestClient) {
  client.send({ type: 'create_room' });
  return client.waitFor('room_created');
}

async function joinRoom(client: TestClient, room: string, sessionToken?: string) {
  client.send({ type: 'join', room, ...(sessionToken ? { sessionToken } : {}) });
  return client.waitFor('room_joined');
}

function getHealth(port: number): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${port}/health`, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on('error', reject);
  });
}

async function startTestServer(overrides?: {
  turnSeconds?: number;
  revealMs?: number;
  maxTurns?: number;
  graceSeconds?: number;
  graceTotalSeconds?: number;
  afkLimit?: number;
  roomCodeFactory?: () => string;
}): Promise<LanternServerHandle> {
  const config = makeConfig({
    turnSeconds: overrides?.turnSeconds ?? 2,
    revealMs: overrides?.revealMs ?? 20,
    maxTurns: overrides?.maxTurns ?? 30,
    ...(overrides?.graceSeconds !== undefined ? { graceSeconds: overrides.graceSeconds } : {}),
    ...(overrides?.graceTotalSeconds !== undefined ? { graceTotalSeconds: overrides.graceTotalSeconds } : {}),
    ...(overrides?.afkLimit !== undefined ? { afkLimit: overrides.afkLimit } : {}),
  });
  return createLanternServer({
    port: 0,
    config,
    seedFactory: () => 'test-seed-1',
    ...(overrides?.roomCodeFactory ? { roomCodeFactory: overrides.roomCodeFactory } : {}),
  });
}

test('health endpoint responds 200 OK', async () => {
  const srv = await startTestServer();
  try {
    const res = await getHealth(srv.port);
    assert.equal(res.status, 200);
    const json = JSON.parse(res.body) as { ok: boolean; rooms: number };
    assert.equal(json.ok, true);
    assert.equal(json.rooms, 0);
  } finally {
    await srv.close();
  }
});

test('create returns a six-character code and assigns the creator as host p1', async () => {
  const srv = await startTestServer({ roomCodeFactory: () => 'ABC234' });
  const c1 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    assert.equal(created.room, 'ABC234');
    assert.match(created.room, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(created.playerId, 'p1');
    assert.equal(created.isHost, true);
    assert.equal(typeof created.sessionToken, 'string');
    assert.equal(srv.rooms.get(created.room)?.hostPlayerId, 'p1');
    assert.equal(srv.rooms.get(created.room)?.seats.p1?.sessionToken, created.sessionToken);
    assert.equal(srv.rooms.get(created.room)?.seats.p2, undefined);
  } finally {
    await c1.close();
    await srv.close();
  }
});

test('room code collision retries until a unique code is available', async () => {
  const codes = ['ABC234', 'ABC234', 'DEF567'];
  let nextCode = 0;
  const srv = await startTestServer({ roomCodeFactory: () => codes[nextCode++] ?? 'DEF567' });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const first = await createRoom(c1);
    const second = await createRoom(c2);
    assert.equal(first.room, 'ABC234');
    assert.equal(second.room, 'DEF567');
    assert.equal(srv.rooms.size, 2);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('invalid and nonexistent invitation codes are rejected without creating rooms', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  try {
    c1.send({ type: 'join', room: 'bad!' });
    const invalid = await c1.waitFor('error', (m) => m.code === 'invalid_room_code');
    assert.match(invalid.message, /invalid room code/i);

    c1.send({ type: 'join', room: 'ZZZZZZ' });
    const missing = await c1.waitFor('error', (m) => m.code === 'room_not_found');
    assert.match(missing.message, /no room exists/i);
    assert.equal(srv.rooms.size, 0);
  } finally {
    await c1.close();
    await srv.close();
  }
});

test('two clients join an existing room, receive sanitised role views, and third client is rejected', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    assert.match(created.room, /^[A-HJ-NP-Z2-9]{6}$/);
    const st1 = await c1.waitFor('room_status', (m) => m.status === 'waiting_for_opponent');
    assert.equal(st1.status, 'waiting_for_opponent');

    const j2 = await joinRoom(c2, `  ${created.room.toLowerCase()}  `);
    assert.equal(j2.playerId, 'p2');
    assert.equal(j2.isHost, false);
    assert.ok(!JSON.stringify(c2.messages).includes(created.sessionToken));
    assert.ok(!JSON.stringify(c1.messages).includes(j2.sessionToken));

    const v1 = await c1.waitFor('view');
    const v2 = await c2.waitFor('view');
    assert.notEqual(v1.view.role, v2.view.role);

    const guardView = v1.view.role === 'guard' ? v1.view : v2.view;
    assert.equal('thief' in guardView, false);
    assert.equal('alarmLabels' in guardView, false);
    assert.equal('opponentLocked' in st1, false);

    assert.equal(c1.messages.some((m) => m.type === 'replay'), false);
    assert.equal(c2.messages.some((m) => m.type === 'replay'), false);

    c3.send({ type: 'join', room: created.room });
    const err = await c3.waitFor('error', (m) => m.code === 'room_full');
    assert.match(err.message, /two players/i);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close()]);
    await srv.close();
  }
});

test('duplicate connections do not allocate another seat and tokens cannot cross rooms', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  const c4 = await connectClient(srv.port);
  try {
    const first = await createRoom(c1);
    const second = await createRoom(c2);

    c1.send({ type: 'join', room: first.room });
    const duplicate = await c1.waitFor('error', (m) => m.code === 'already_joined');
    assert.match(duplicate.message, /already belongs/i);
    assert.equal(srv.rooms.get(first.room)?.seats.p2, undefined);

    c3.send({ type: 'join', room: second.room, sessionToken: first.sessionToken });
    const wrongRoomToken = await c3.waitFor('error', (m) => m.code === 'invalid_reconnect_token');
    assert.match(wrongRoomToken.message, /invalid for this room/i);
    assert.equal(srv.rooms.get(second.room)?.seats.p2, undefined);

    const joined = await joinRoom(c4, first.room);
    assert.equal(joined.playerId, 'p2');
    assert.equal(srv.rooms.get(first.room)?.hostPlayerId, 'p1');
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close(), c4.close()]);
    await srv.close();
  }
});

test('expired room codes are rejected and released for future room creation', async () => {
  const srv = await startTestServer({ roomCodeFactory: () => 'ABC234' });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await c1.close();
    srv.rooms.get(created.room)!.seats.p1!.connected = false;
    assert.equal(srv.rooms.reapIdle(Date.now() + 1_000, 0), 1);
    assert.equal(srv.rooms.get(created.room), undefined);

    c2.send({ type: 'join', room: created.room });
    const expired = await c2.waitFor('error', (m) => m.code === 'room_expired');
    assert.match(expired.message, /expired/i);

    const replacement = await createRoom(c3);
    assert.equal(replacement.room, created.room);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close()]);
    await srv.close();
  }
});

test('repeated invalid room attempts are rate limited per connection', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  try {
    for (let i = 0; i < 11; i++) c1.send({ type: 'join', room: 'ZZZZZZ' });
    const limited = await c1.waitFor('error', (m) => m.code === 'rate_limited');
    assert.match(limited.message, /too many room attempts/i);
  } finally {
    await c1.close();
    await srv.close();
  }
});

test('simultaneous lock resolves once; stale and duplicate locks are ignored', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    // Stale turn lock ignored.
    c1.send({ type: 'lock', turn: 99, action: { type: 'wait' } });
    // Duplicate lock ignored; valid turn 1 locks resolve once.
    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    c1.send({ type: 'lock', turn: 1, action: { type: 'lantern' } });
    c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });

    const v1Turn2 = await c1.waitFor('view', (m) => m.view.turn === 2);
    const v2Turn2 = await c2.waitFor('view', (m) => m.view.turn === 2);
    assert.equal(v1Turn2.view.turn, 2);
    assert.equal(v2Turn2.view.turn, 2);

    // Verify turn-1 action was wait (not duplicate lantern).
    const th = v1Turn2.view.role === 'thief' ? v1Turn2.view : v2Turn2.view;
    assert.equal(th.self.lanternsLeft, 3);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('turn timeout auto-submits wait and advances the turn', async () => {
  const srv = await startTestServer({ turnSeconds: 0.12, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    const v1Next = await c1.waitFor('view', (m) => m.view.turn === 2, 2000);
    assert.equal(v1Next.view.turn, 2);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('reconnect with sessionToken restores seat and current view', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  let c1b: TestClient | null = null;
  try {
    const j1 = await createRoom(c1);
    await joinRoom(c2, j1.room);
    const v1Before = await c1.waitFor('view');

    await c1.close();
    c1b = await connectClient(srv.port);
    c1b.send({ type: 'join', room: j1.room, sessionToken: j1.sessionToken });
    const j1b = await c1b.waitFor('room_reconnected');
    const v1After = await c1b.waitFor('view');
    assert.equal(j1b.playerId, j1.playerId);
    assert.equal(j1b.isHost, true);
    assert.equal(srv.rooms.get(j1.room)?.hostPlayerId, 'p1');
    assert.equal(v1After.view.role, v1Before.view.role);
    assert.equal(v1After.view.turn, v1Before.view.turn);
  } finally {
    await Promise.all([c1.close(), c2.close(), ...(c1b ? [c1b.close()] : [])]);
    await srv.close();
  }
});

test('finishing a round emits match and replay, and next_round swaps roles', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    const v1R1 = await c1.waitFor('view', (m) => m.view.roundNumber === 1);
    await c2.waitFor('view', (m) => m.view.roundNumber === 1);

    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });

    const r1 = await c1.waitFor('replay');
    const r2 = await c2.waitFor('replay');
    assert.equal(r1.replay.result.outcome, 'timeout');
    assert.equal(r2.replay.turns.length, 1);

    const m1 = await c1.waitFor('match', (m) => m.match.rounds.length === 1);
    assert.equal(m1.match.currentRound, 2);

    c1.send({ type: 'next_round' });
    c2.send({ type: 'next_round' });
    const v1R2 = await c1.waitFor('view', (m) => m.view.roundNumber === 2);
    assert.notEqual(v1R2.view.role, v1R1.view.role);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('disconnect pauses the turn clock and reconnect resumes it', async () => {
  const srv = await startTestServer({ turnSeconds: 30, revealMs: 10, graceSeconds: 30 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  let c2b: TestClient | null = null;
  try {
    const j1 = await createRoom(c1);
    const j2 = await joinRoom(c2, j1.room);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    await c2.close();
    const paused = await c1.waitFor(
      'room_status',
      (m) => m.status === 'paused' && typeof m.graceRemainingMs === 'number',
    );
    assert.equal(paused.status, 'paused');
    assert.ok((paused.graceRemainingMs ?? 0) > 0);

    c2b = await connectClient(srv.port);
    c2b.send({ type: 'join', room: j1.room, sessionToken: j2.sessionToken });
    const j2b = await c2b.waitFor('room_reconnected');
    assert.equal(j2b.playerId, 'p2');
    assert.equal(j2b.isHost, false);
    await c2b.waitFor('view');

    // c2b is a fresh client: its room_status messages all post-date the reconnect.
    const resumed = await c2b.waitFor('room_status', (m) => m.status === 'ready' && m.turnDeadlineMs !== undefined);
    assert.equal(resumed.status, 'ready');
    void j1;
  } finally {
    await Promise.all([c1.close(), c2.close(), ...(c2b ? [c2b.close()] : [])]);
    await srv.close();
  }
});

test('grace expiry forfeits the disconnected player and closes the room', async () => {
  const srv = await startTestServer({ turnSeconds: 30, revealMs: 10, graceSeconds: 0.15 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    await c2.close();
    await c1.waitFor('room_status', (m) => m.status === 'paused');

    const replay = await c1.waitFor('replay', undefined, 3000);
    assert.equal(replay.replay.result.outcome, 'forfeit');
    const match = await c1.waitFor('match', (m) => m.match.status === 'finished');
    assert.equal(match.match.decidedBy, 'forfeit');
    assert.equal(match.match.winnerId, 'p1');
    const closed = await c1.waitFor('room_status', (m) => m.status === 'closed');
    assert.equal(closed.status, 'closed');
    c3.send({ type: 'join', room: created.room });
    const closedJoin = await c3.waitFor('error', (m) => m.code === 'room_closed');
    assert.match(closedJoin.message, /closed/i);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close()]);
    await srv.close();
  }
});

test('afkLimit consecutive timeouts forfeits the AFK player', async () => {
  const srv = await startTestServer({ turnSeconds: 0.1, revealMs: 5, afkLimit: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    const replay = await c1.waitFor('replay', undefined, 3000);
    assert.equal(replay.replay.result.outcome, 'forfeit');
    const match = await c1.waitFor('match', (m) => m.match.status === 'finished');
    assert.equal(match.match.decidedBy, 'forfeit');
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});
