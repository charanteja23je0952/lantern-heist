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

test('two clients join, receive sanitised role views, and third client is rejected', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  try {
    c1.send({ type: 'join', room: 'ab12' });
    const j1 = await c1.waitFor('joined');
    assert.equal(j1.room, 'AB12');
    assert.equal(j1.playerId, 'p1');
    const st1 = await c1.waitFor('room_status', (m) => m.status === 'waiting_for_opponent');
    assert.equal(st1.status, 'waiting_for_opponent');

    c2.send({ type: 'join', room: 'AB12' });
    const j2 = await c2.waitFor('joined');
    assert.equal(j2.playerId, 'p2');

    const v1 = await c1.waitFor('view');
    const v2 = await c2.waitFor('view');
    assert.notEqual(v1.view.role, v2.view.role);

    const guardView = v1.view.role === 'guard' ? v1.view : v2.view;
    assert.equal('thief' in guardView, false);
    assert.equal('alarmLabels' in guardView, false);
    assert.equal('opponentLocked' in st1, false);

    // No replay leaked before round ends.
    assert.equal(c1.messages.some((m) => m.type === 'replay'), false);
    assert.equal(c2.messages.some((m) => m.type === 'replay'), false);

    // Third distinct client is rejected.
    c3.send({ type: 'join', room: 'AB12' });
    const err = await c3.waitFor('error');
    assert.match(err.message, /full/i);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close()]);
    await srv.close();
  }
});

test('simultaneous lock resolves once; stale and duplicate locks are ignored', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    c1.send({ type: 'join', room: 'ROOM1' });
    c2.send({ type: 'join', room: 'ROOM1' });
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
    c1.send({ type: 'join', room: 'TIME1' });
    c2.send({ type: 'join', room: 'TIME1' });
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
    c1.send({ type: 'join', room: 'RECN1' });
    const j1 = await c1.waitFor('joined');
    c2.send({ type: 'join', room: 'RECN1' });
    const v1Before = await c1.waitFor('view');

    await c1.close();
    c1b = await connectClient(srv.port);
    c1b.send({ type: 'join', room: 'RECN1', sessionToken: j1.sessionToken });
    const j1b = await c1b.waitFor('joined');
    const v1After = await c1b.waitFor('view');
    assert.equal(j1b.playerId, j1.playerId);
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
    c1.send({ type: 'join', room: 'RND12' });
    c2.send({ type: 'join', room: 'RND12' });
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
    c1.send({ type: 'join', room: 'GRACE1' });
    const j1 = await c1.waitFor('joined');
    c2.send({ type: 'join', room: 'GRACE1' });
    const j2 = await c2.waitFor('joined');
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    await c2.close();
    const paused = await c1.waitFor(
      'room_status',
      (m) => m.status === 'paused' && typeof m.graceRemainingMs === 'number',
    );
    assert.equal(paused.status, 'paused');
    assert.ok((paused.graceRemainingMs ?? 0) > 0);

    c2b = await connectClient(srv.port);
    c2b.send({ type: 'join', room: 'GRACE1', sessionToken: j2.sessionToken });
    const j2b = await c2b.waitFor('joined');
    assert.equal(j2b.playerId, 'p2');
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
  try {
    c1.send({ type: 'join', room: 'FORF1' });
    c2.send({ type: 'join', room: 'FORF1' });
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
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('afkLimit consecutive timeouts forfeits the AFK player', async () => {
  const srv = await startTestServer({ turnSeconds: 0.1, revealMs: 5, afkLimit: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    c1.send({ type: 'join', room: 'AFK01' });
    c2.send({ type: 'join', room: 'AFK01' });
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
