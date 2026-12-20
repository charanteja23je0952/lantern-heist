import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import { makeConfig, type ClientMessage, type GuardView, type ServerMessage } from '@lantern-heist/engine';
import { startMatchInRoom } from '../src/engineLoop.js';
import { createLanternServer, type LanternServerHandle } from '../src/index.js';

interface TestClient {
  readonly ws: WebSocket;
  readonly messages: ServerMessage[];
  send(msg: ClientMessage): void;
  waitFor<T extends ServerMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
    timeoutMs?: number,
    afterIndex?: number,
  ): Promise<Extract<ServerMessage, { type: T }>>;
  close(): Promise<void>;
}

async function connectClient(port: number): Promise<TestClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const messages: ServerMessage[] = [];
  const waiters: Array<{
    type: ServerMessage['type'];
    afterIndex: number;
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
      const messageIndex = messages.length - 1;
      if (w.type === msg.type && messageIndex >= w.afterIndex && (!w.predicate || w.predicate(msg))) {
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
    waitFor(type, predicate, timeoutMs = 2500, afterIndex = 0) {
      const existing = messages.slice(afterIndex).find(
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
          afterIndex,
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

async function setReady(client: TestClient, playerId: 'p1' | 'p2', ready: boolean) {
  const afterIndex = client.messages.length;
  client.send({ type: 'set_ready', ready });
  return client.waitFor(
    'room_status',
    (message) => message.players.some((player) => player.playerId === playerId && player.ready === ready),
    2500,
    afterIndex,
  );
}

async function readyBoth(c1: TestClient, c2: TestClient): Promise<void> {
  await setReady(c1, 'p1', true);
  c2.send({ type: 'set_ready', ready: true });
  const bothReady = (message: Extract<ServerMessage, { type: 'room_status' }>) =>
    message.players.length === 2 && message.players.every((player) => player.ready);
  await Promise.all([c1.waitFor('room_status', bothReady), c2.waitFor('room_status', bothReady)]);
}

async function startMatch(c1: TestClient, c2: TestClient): Promise<void> {
  await readyBoth(c1, c2);
  c1.send({ type: 'start_match' });
  await Promise.all([c1.waitFor('match'), c2.waitFor('match')]);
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

test('two clients join an existing room without starting it; third client is rejected', async () => {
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

    const waiting1 = await c1.waitFor('room_status', (m) => m.status === 'waiting_for_players');
    const waiting2 = await c2.waitFor('room_status', (m) => m.status === 'waiting_for_players');
    assert.equal(waiting1.hostPlayerId, 'p1');
    assert.equal(waiting2.hostPlayerId, 'p1');
    assert.deepEqual(waiting1.players, waiting2.players);
    assert.deepEqual(waiting1.players.map((player) => [player.playerId, player.connected, player.ready]), [
      ['p1', true, false],
      ['p2', true, false],
    ]);
    assert.equal(c1.messages.some((m) => m.type === 'view' || m.type === 'match'), false);
    assert.equal(c2.messages.some((m) => m.type === 'view' || m.type === 'match'), false);
    assert.equal('sessionToken' in waiting1, false);
    assert.equal('sessionToken' in waiting2, false);
    assert.equal('opponentLocked' in st1, false);

    c3.send({ type: 'join', room: created.room });
    const err = await c3.waitFor('error', (m) => m.code === 'room_full');
    assert.match(err.message, /two players/i);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close()]);
    await srv.close();
  }
});

test('readiness toggles independently and every authoritative update reaches both players', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    const c2BeforeReady = c2.messages.length;

    const p1Ready = await setReady(c1, 'p1', true);
    const p1ReadyOnC2 = await c2.waitFor(
      'room_status',
      (message) => message.players.find((player) => player.playerId === 'p1')?.ready === true &&
        message.players.find((player) => player.playerId === 'p2')?.ready === false,
      2500,
      c2BeforeReady,
    );
    assert.equal(p1Ready.status, 'waiting_for_players');
    assert.deepEqual(p1Ready.players, p1ReadyOnC2.players);
    assert.equal(c1.messages.some((message) => message.type === 'match'), false);

    const c2BeforeReset = c2.messages.length;
    const p1NotReady = await setReady(c1, 'p1', false);
    const p1NotReadyOnC2 = await c2.waitFor(
      'room_status',
      (message) => message.players.find((player) => player.playerId === 'p1')?.ready === false,
      2500,
      c2BeforeReset,
    );
    assert.deepEqual(p1NotReady.players, p1NotReadyOnC2.players);
    assert.equal(p1NotReady.players.find((player) => player.playerId === 'p1')?.ready, false);
    assert.equal(p1NotReady.players.find((player) => player.playerId === 'p2')?.ready, false);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('only the host can start, both players must be ready, and duplicate start is rejected', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await setReady(c1, 'p1', true);

    c1.send({ type: 'start_match' });
    const oneReady = await c1.waitFor('error', (message) => message.code === 'room_not_ready');
    assert.match(oneReady.message, /both players/i);
    assert.equal(srv.rooms.get(created.room)?.match, null);

    const c1BeforeP2Ready = c1.messages.length;
    await setReady(c2, 'p2', true);
    const readyToStart = await c1.waitFor('room_status', (message) => message.status === 'ready_to_start', 2500, c1BeforeP2Ready);
    assert.equal(readyToStart.players.every((player) => player.connected && player.ready), true);

    c2.send({ type: 'start_match' });
    const nonHost = await c2.waitFor('error', (message) => message.code === 'not_host');
    assert.match(nonHost.message, /only the room host/i);
    assert.equal(srv.rooms.get(created.room)?.match, null);

    c1.send({ type: 'start_match' });
    await Promise.all([c1.waitFor('match'), c2.waitFor('match')]);
    assert.ok(srv.rooms.get(created.room)?.match);
    assert.equal(c1.messages.filter((message) => message.type === 'match').length, 1);
    assert.equal(c2.messages.filter((message) => message.type === 'match').length, 1);

    c1.send({ type: 'start_match' });
    const duplicate = await c1.waitFor('error', (message) => message.code === 'match_already_started');
    assert.match(duplicate.message, /already started/i);
    assert.equal(c1.messages.filter((message) => message.type === 'match').length, 1);
    assert.equal(c2.messages.filter((message) => message.type === 'match').length, 1);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('one online lock is privately acknowledged and waits for the other player', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    const initial1 = await c1.waitFor('view', (message) => message.view.turn === 1);
    await c2.waitFor('view', (message) => message.view.turn === 1);
    const c2ViewCount = c2.messages.filter((message) => message.type === 'view').length;

    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    const acknowledgement = await c1.waitFor(
      'view',
      (message) => message.view.turn === 1 && message.view.self.lockedIn === true,
    );
    assert.equal(acknowledgement.view.role, initial1.view.role);
    assert.equal(c1.messages.some((message) => message.type === 'view' && message.view.turn === 2), false);
    assert.equal(c2.messages.filter((message) => message.type === 'view').length, c2ViewCount);
    assert.ok(!JSON.stringify(acknowledgement.view).includes('opponentLocked'));

    c1.send({ type: 'lock', turn: 1, action: { type: 'lantern' } });
    const duplicate = await c1.waitFor('error', (message) => message.code === 'action_rejected');
    assert.match(duplicate.message, /already been locked/i);

    c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    await Promise.all([
      c1.waitFor('view', (message) => message.view.turn === 2),
      c2.waitFor('view', (message) => message.view.turn === 2),
    ]);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('a Guard Leap resolves online and its cooldown appears in the Guard view', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    const v1 = await c1.waitFor('view', (message) => message.view.turn === 1);
    const v2 = await c2.waitFor('view', (message) => message.view.turn === 1);
    const guardClient = v1.view.role === 'guard' ? c1 : c2;
    const thiefClient = guardClient === c1 ? c2 : c1;
    const guardInitial = (guardClient === c1 ? v1.view : v2.view) as GuardView;
    const destination = guardInitial.guard.leapReachable[0];
    assert.ok(destination, 'Guard should have at least one valid Leap landing');
    const dx = Math.sign(destination.x - guardInitial.self.pos.x);
    const dy = Math.sign(destination.y - guardInitial.self.pos.y);
    const path = [
      { x: guardInitial.self.pos.x + dx, y: guardInitial.self.pos.y + dy },
      destination,
    ];

    guardClient.send({ type: 'lock', turn: 1, action: { type: 'move', path } });
    thiefClient.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    const guardNext = await guardClient.waitFor('view', (message) => message.view.turn === 2);
    assert.equal(guardNext.view.role, 'guard');
    assert.equal((guardNext.view as GuardView).guard.leapReady, false);
    assert.deepEqual(guardNext.view.self.pos, destination);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('disconnected readiness is preserved but cannot start until the same seat reconnects', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  let c2b: TestClient | null = null;
  try {
    const created = await createRoom(c1);
    const joined = await joinRoom(c2, created.room);
    await readyBoth(c1, c2);

    await c2.close();
    const disconnected = await c1.waitFor(
      'room_status',
      (message) => message.status === 'waiting_for_players' &&
        message.players.find((player) => player.playerId === 'p2')?.connected === false,
    );
    const disconnectedP2 = disconnected.players.find((player) => player.playerId === 'p2');
    assert.equal(disconnectedP2?.ready, true);
    assert.equal(disconnectedP2?.connected, false);

    c1.send({ type: 'start_match' });
    await c1.waitFor('error', (message) => message.code === 'room_not_ready');
    assert.equal(srv.rooms.get(created.room)?.match, null);

    c2b = await connectClient(srv.port);
    c2b.send({ type: 'join', room: created.room, sessionToken: joined.sessionToken });
    const reconnected = await c2b.waitFor('room_reconnected');
    assert.equal(reconnected.playerId, 'p2');
    assert.equal(reconnected.isHost, false);
    const resumed = await c2b.waitFor('room_status', (message) => message.status === 'ready_to_start');
    assert.deepEqual(resumed.players.find((player) => player.playerId === 'p2'), {
      playerId: 'p2',
      isHost: false,
      connected: true,
      ready: true,
    });

    c1.send({ type: 'start_match' });
    await Promise.all([c1.waitFor('match'), c2b.waitFor('match')]);
    assert.ok(srv.rooms.get(created.room)?.match);
  } finally {
    await Promise.all([c1.close(), c2.close(), ...(c2b ? [c2b.close()] : [])]);
    await srv.close();
  }
});

test('a disconnected host cannot start even when both seats were Ready', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await readyBoth(c1, c2);
    await c1.close();
    const disconnected = await c2.waitFor(
      'room_status',
      (message) => message.status === 'waiting_for_players' &&
        message.players.find((player) => player.playerId === 'p1')?.connected === false,
    );
    assert.equal(disconnected.players.find((player) => player.playerId === 'p1')?.ready, true);
    c2.send({ type: 'start_match' });
    await c2.waitFor('error', (message) => message.code === 'not_host');

    const hostStart = startMatchInRoom(srv.rooms.get(created.room)!, 'p1');
    assert.equal(hostStart?.code, 'room_not_ready');
    assert.equal(srv.rooms.get(created.room)?.match, null);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('a released lobby seat does not transfer readiness or reconnect credentials', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  const c2b = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    const previousSeat = await joinRoom(c2, created.room);
    await setReady(c2, 'p2', true);

    c2.send({ type: 'leave' });
    const vacant = await c1.waitFor(
      'room_status',
      (message) => message.status === 'waiting_for_opponent' && !message.players.some((player) => player.playerId === 'p2'),
    );
    assert.equal(vacant.players.find((player) => player.playerId === 'p1')?.ready, false);

    const replacement = await joinRoom(c3, created.room);
    assert.equal(replacement.playerId, 'p2');
    const replacementStatus = await c1.waitFor(
      'room_status',
      (message) => message.players.some((player) => player.playerId === 'p2'),
    );
    assert.equal(replacementStatus.players.find((player) => player.playerId === 'p2')?.ready, false);

    c2b.send({ type: 'join', room: created.room, sessionToken: previousSeat.sessionToken });
    const oldToken = await c2b.waitFor('error', (message) => message.code === 'invalid_reconnect_token');
    assert.match(oldToken.message, /invalid/i);
    assert.equal(srv.rooms.get(created.room)?.seats.p2?.sessionToken, replacement.sessionToken);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close(), c2b.close()]);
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
    await startMatch(c1, c2);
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
    await startMatch(c1, c2);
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
    await startMatch(c1, c2);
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
    await startMatch(c1, c2);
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
    await startMatch(c1, c2);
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
    await startMatch(c1, c2);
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
    await startMatch(c1, c2);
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

test('next_round is rejected while a round is still active', async () => {
  const srv = await startTestServer({ turnSeconds: 30, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    c1.send({ type: 'next_round' });
    const rejected = await c1.waitFor('error', (m) => m.code === 'action_rejected');
    assert.match(rejected.message, /next round/i);
    assert.equal(srv.rooms.get(created.room)?.round?.roundNumber, 1);
    assert.equal(srv.rooms.get(created.room)?.round?.phase, 'active');
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('a single next_round vote waits for the opponent and is broadcast via room_status', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    await Promise.all([c1.waitFor('view', (m) => m.view.roundNumber === 1), c2.waitFor('view', (m) => m.view.roundNumber === 1)]);

    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    await c1.waitFor('replay');
    await c1.waitFor('match', (m) => m.match.rounds.length === 1);

    const c1StatusIndex = c1.messages.length;
    const c2StatusIndex = c2.messages.length;
    c1.send({ type: 'next_round' });

    const voted1 = await c1.waitFor('room_status', (m) => m.nextRoundVotes.includes('p1'), 2500, c1StatusIndex);
    const voted2 = await c2.waitFor('room_status', (m) => m.nextRoundVotes.includes('p1'), 2500, c2StatusIndex);
    assert.deepEqual(voted1.nextRoundVotes, ['p1']);
    assert.deepEqual(voted2.nextRoundVotes, ['p1']);

    // The first vote alone must not start round 2.
    assert.equal(c1.messages.some((m) => m.type === 'view' && m.view.roundNumber === 2), false);
    assert.equal(c2.messages.some((m) => m.type === 'view' && m.view.roundNumber === 2), false);
    assert.equal(srv.rooms.get(created.room)?.round?.roundNumber, 1);
    assert.equal(srv.rooms.get(created.room)?.round?.phase, 'finished');

    // A duplicate vote from the same seat is idempotent: no error, still waiting.
    const errorsBefore = c1.messages.filter((m) => m.type === 'error').length;
    c1.send({ type: 'next_round' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(c1.messages.filter((m) => m.type === 'error').length, errorsBefore);
    assert.equal(srv.rooms.get(created.room)?.round?.roundNumber, 1);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('both next_round votes start exactly one new round with fresh views for both clients', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    const r1v1 = await c1.waitFor('view', (m) => m.view.roundNumber === 1);
    const r1v2 = await c2.waitFor('view', (m) => m.view.roundNumber === 1);

    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    await c1.waitFor('replay');
    await c1.waitFor('match', (m) => m.match.rounds.length === 1);

    const c1ViewIndex = c1.messages.length;
    const c2ViewIndex = c2.messages.length;
    c1.send({ type: 'next_round' });
    await c1.waitFor('room_status', (m) => m.nextRoundVotes.includes('p1'));
    c2.send({ type: 'next_round' });

    const [v1r2, v2r2] = await Promise.all([
      c1.waitFor('view', (m) => m.view.roundNumber === 2, 2500, c1ViewIndex),
      c2.waitFor('view', (m) => m.view.roundNumber === 2, 2500, c2ViewIndex),
    ]);
    assert.equal(v1r2.view.phase, 'active');
    assert.equal(v1r2.view.turn, 1);
    assert.equal(v2r2.view.phase, 'active');
    assert.equal(v2r2.view.turn, 1);
    assert.notEqual(v1r2.view.role, r1v1.view.role);
    assert.notEqual(v2r2.view.role, r1v2.view.role);

    // Exactly one round-2 view per client, and votes are cleared afterwards.
    assert.equal(c1.messages.filter((m) => m.type === 'view' && m.view.roundNumber === 2).length, 1);
    assert.equal(c2.messages.filter((m) => m.type === 'view' && m.view.roundNumber === 2).length, 1);
    const cleared = await c1.waitFor('room_status', (m) => m.status === 'ready' && m.nextRoundVotes.length === 0, 2500);
    assert.deepEqual(cleared.nextRoundVotes, []);
    assert.equal(srv.rooms.get(created.room)?.round?.roundNumber, 2);
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

/** Both players lock 'wait' on turn 1 of a maxTurns:1 round and wait for the replay. */
async function finishRoundByTimeout(c1: TestClient, c2: TestClient): Promise<void> {
  const i1 = c1.messages.length;
  const i2 = c2.messages.length;
  c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
  c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
  await Promise.all([
    c1.waitFor('replay', undefined, 2500, i1),
    c2.waitFor('replay', undefined, 2500, i2),
  ]);
}

/** Both players vote next_round and wait for the next round's first views. */
async function voteNextRound(c1: TestClient, c2: TestClient, roundNumber: number): Promise<void> {
  const i1 = c1.messages.length;
  const i2 = c2.messages.length;
  c1.send({ type: 'next_round' });
  c2.send({ type: 'next_round' });
  await Promise.all([
    c1.waitFor('view', (m) => m.view.roundNumber === roundNumber, 2500, i1),
    c2.waitFor('view', (m) => m.view.roundNumber === roundNumber, 2500, i2),
  ]);
}

/**
 * Plays a match to completion with maxTurns:1 (every round ends on a turn-1 timeout).
 * Two identical timeout rounds force a tiebreak, so a third sudden-death round is usual.
 */
async function finishMatch(c1: TestClient, c2: TestClient): Promise<Extract<ServerMessage, { type: 'match' }>> {
  for (const roundNumber of [1, 2, 3] as const) {
    await finishRoundByTimeout(c1, c2);
    const match = await c1.waitFor('match', (m) => m.match.rounds.length === roundNumber);
    if (match.match.status === 'finished') return match;
    await voteNextRound(c1, c2, roundNumber + 1);
  }
  throw new Error('finishMatch: match did not finish within three rounds');
}

test('rematch is rejected while the match is still in progress', async () => {
  const srv = await startTestServer({ turnSeconds: 30, revealMs: 10 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    c1.send({ type: 'rematch' });
    const rejected = await c1.waitFor('error', (m) => m.code === 'action_rejected');
    assert.match(rejected.message, /rematch/i);
    assert.equal(srv.rooms.get(created.room)?.match?.status, 'in_progress');
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('both rematch votes start exactly one fresh match in the same room with alternating roles', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  const c3 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    const finished = await finishMatch(c1, c2);
    const finishedMatch = finished.match;
    assert.equal(finishedMatch.status, 'finished');
    await Promise.all([
      c1.waitFor('room_status', (m) => m.status === 'closed'),
      c2.waitFor('room_status', (m) => m.status === 'closed'),
    ]);

    // Third parties still cannot enter the completed room.
    c3.send({ type: 'join', room: created.room });
    const closedJoin = await c3.waitFor('error', (m) => m.code === 'room_closed');
    assert.match(closedJoin.message, /closed/i);

    // First vote only waits; it is broadcast to both clients via room_status.
    const matchCountBefore = c1.messages.filter((m) => m.type === 'match').length;
    const s1 = c1.messages.length;
    const s2 = c2.messages.length;
    c1.send({ type: 'rematch' });
    const voted1 = await c1.waitFor('room_status', (m) => m.rematchVotes.includes('p1'), 2500, s1);
    const voted2 = await c2.waitFor('room_status', (m) => m.rematchVotes.includes('p1'), 2500, s2);
    assert.deepEqual(voted1.rematchVotes, ['p1']);
    assert.deepEqual(voted2.rematchVotes, ['p1']);
    assert.equal(c1.messages.filter((m) => m.type === 'match').length, matchCountBefore);
    assert.equal(srv.rooms.get(created.room)?.match?.status, 'finished');

    // Duplicate vote from the same seat is idempotent: no error, still waiting.
    const errorsBefore = c1.messages.filter((m) => m.type === 'error').length;
    c1.send({ type: 'rematch' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(c1.messages.filter((m) => m.type === 'error').length, errorsBefore);
    assert.equal(srv.rooms.get(created.room)?.match?.status, 'finished');

    // Second vote starts the rematch exactly once.
    const v1 = c1.messages.length;
    const v2 = c2.messages.length;
    c2.send({ type: 'rematch' });
    const [nm1, nm2] = await Promise.all([
      c1.waitFor('match', (m) => m.match.status === 'in_progress' && m.match.matchId !== finishedMatch.matchId, 2500, s1),
      c2.waitFor('match', (m) => m.match.status === 'in_progress' && m.match.matchId !== finishedMatch.matchId, 2500, s2),
    ]);
    assert.equal(nm1.match.rounds.length, 0);
    assert.equal(nm1.match.currentRound, 1);
    // Starting roles alternate: the previous first thief becomes the guard.
    assert.equal(nm1.match.firstThiefId, finishedMatch.firstThiefId === 'p1' ? 'p2' : 'p1');
    assert.equal(nm2.match.matchId, nm1.match.matchId);

    const [rv1, rv2] = await Promise.all([
      c1.waitFor('view', (m) => m.view.roundNumber === 1 && m.view.phase === 'active' && m.view.turn === 1, 2500, v1),
      c2.waitFor('view', (m) => m.view.roundNumber === 1 && m.view.phase === 'active' && m.view.turn === 1, 2500, v2),
    ]);
    assert.equal(rv1.view.self.id, 'p1');
    assert.equal(rv2.view.self.id, 'p2');

    // Exactly one new-match broadcast per client; room, seats and host are unchanged.
    assert.equal(c1.messages.filter((m) => m.type === 'match' && m.match.matchId === nm1.match.matchId).length, 1);
    assert.equal(c2.messages.filter((m) => m.type === 'match' && m.match.matchId === nm1.match.matchId).length, 1);
    const room = srv.rooms.get(created.room)!;
    assert.equal(room.room, created.room);
    assert.equal(room.hostPlayerId, 'p1');
    assert.equal(room.round?.roundNumber, 1);
    assert.equal(room.round?.turn, 1);
    assert.equal(room.round?.phase, 'active');
    assert.equal(room.match?.matchId, nm1.match.matchId);

    // Votes cleared; a late duplicate rematch request is rejected.
    const cleared = await c1.waitFor('room_status', (m) => m.status === 'ready' && m.rematchVotes.length === 0, 2500);
    assert.deepEqual(cleared.rematchVotes, []);
    c1.send({ type: 'rematch' });
    const stale = await c1.waitFor('error', (m) => m.code === 'action_rejected');
    assert.match(stale.message, /rematch/i);
  } finally {
    await Promise.all([c1.close(), c2.close(), c3.close()]);
    await srv.close();
  }
});

test('a rematch vote survives reconnect and a departed player cannot vote', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  let c2b: TestClient | null = null;
  try {
    const created = await createRoom(c1);
    const j2 = await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    await finishMatch(c1, c2);

    // p2 leaves the result screen; p1 votes and waits.
    c2.send({ type: 'leave' });
    const left = await c1.waitFor(
      'room_status',
      (m) => m.status === 'closed' && m.players.find((p) => p.playerId === 'p2')?.connected === false,
    );
    assert.equal(left.players.find((p) => p.playerId === 'p2')?.connected, false);

    const s1 = c1.messages.length;
    c1.send({ type: 'rematch' });
    await c1.waitFor('room_status', (m) => m.rematchVotes.includes('p1'), 2500, s1);
    // p2's departure alone must not start a rematch.
    assert.equal(srv.rooms.get(created.room)?.match?.status, 'finished');

    // p2 reconnects with its token, sees the pending vote, and casts the second one.
    c2b = await connectClient(srv.port);
    c2b.send({ type: 'join', room: created.room, sessionToken: j2.sessionToken });
    const reconnected = await c2b.waitFor('room_reconnected');
    assert.equal(reconnected.playerId, 'p2');
    const resumed = await c2b.waitFor('room_status', (m) => m.rematchVotes.includes('p1'), 2500);
    assert.deepEqual(resumed.rematchVotes, ['p1']);
    await c2b.waitFor('match', (m) => m.match.status === 'finished');

    const v1 = c1.messages.length;
    const v2 = c2b.messages.length;
    c2b.send({ type: 'rematch' });
    await Promise.all([
      c1.waitFor('match', (m) => m.match.status === 'in_progress' && m.match.rounds.length === 0, 2500, s1),
      c2b.waitFor('view', (m) => m.view.roundNumber === 1 && m.view.phase === 'active', 2500, v2),
    ]);
    await c1.waitFor('view', (m) => m.view.roundNumber === 1 && m.view.phase === 'active', 2500, v1);
    assert.equal(srv.rooms.get(created.room)?.status, 'ready');
  } finally {
    await Promise.all([c1.close(), c2.close(), ...(c2b ? [c2b.close()] : [])]);
    await srv.close();
  }
});

test('a next_round vote survives a disconnect and the reconnecting player can finish it', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  let c2b: TestClient | null = null;
  try {
    const created = await createRoom(c1);
    const j2 = await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    const i1 = c1.messages.length;
    const i2 = c2.messages.length;
    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    c2.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    await Promise.all([
      c1.waitFor('replay', undefined, 2500, i1),
      c2.waitFor('replay', undefined, 2500, i2),
    ]);

    // p1 votes, then p2 drops. The vote must persist and no round may start.
    c1.send({ type: 'next_round' });
    await c1.waitFor('room_status', (m) => m.nextRoundVotes.includes('p1'));
    await c2.close();
    const left = await c1.waitFor(
      'room_status',
      (m) => m.players.find((p) => p.playerId === 'p2')?.connected === false && m.nextRoundVotes.includes('p1'),
    );
    assert.equal(left.players.find((p) => p.playerId === 'p2')?.connected, false);
    assert.equal(c1.messages.some((m) => m.type === 'view' && m.view.roundNumber === 2), false);
    assert.equal(srv.rooms.get(created.room)?.round?.phase, 'finished');

    // p2 reconnects with its token, sees the pending vote, and casts the second one.
    c2b = await connectClient(srv.port);
    c2b.send({ type: 'join', room: created.room, sessionToken: j2.sessionToken });
    await c2b.waitFor('room_reconnected');
    const resumed = await c2b.waitFor('room_status', (m) => m.nextRoundVotes.includes('p1'), 2500);
    assert.deepEqual(resumed.nextRoundVotes, ['p1']);
    await c2b.waitFor('match', (m) => m.match.rounds.length === 1);

    const v1 = c1.messages.length;
    const v2 = c2b.messages.length;
    c2b.send({ type: 'next_round' });
    await Promise.all([
      c1.waitFor('view', (m) => m.view.roundNumber === 2 && m.view.phase === 'active', 2500, v1),
      c2b.waitFor('view', (m) => m.view.roundNumber === 2 && m.view.phase === 'active', 2500, v2),
    ]);
    assert.equal(srv.rooms.get(created.room)?.round?.roundNumber, 2);
  } finally {
    await Promise.all([c1.close(), c2.close(), ...(c2b ? [c2b.close()] : [])]);
    await srv.close();
  }
});

test('a turn resolved while paused does not leak its remaining time into the next turn', async () => {
  const srv = await startTestServer({ turnSeconds: 30, revealMs: 0, graceSeconds: 30 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  let c2b: TestClient | null = null;
  try {
    const created = await createRoom(c1);
    const j2 = await joinRoom(c2, created.room);
    await startMatch(c1, c2);
    await Promise.all([c1.waitFor('view'), c2.waitFor('view')]);

    // p2 drops mid-turn; the clock pauses with some time left.
    await c2.close();
    await c1.waitFor('room_status', (m) => m.status === 'paused');
    assert.ok((srv.rooms.get(created.room)?.pausedTurnRemainingMs ?? 0) > 0);

    // Locks still count while paused: p1 locks now, p2 locks after reconnecting,
    // so turn 1 resolves while the room is (briefly) paused.
    c1.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    c2b = await connectClient(srv.port);
    c2b.send({ type: 'join', room: created.room, sessionToken: j2.sessionToken });
    await c2b.waitFor('room_reconnected');
    await c2b.waitFor('view');
    c2b.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    await Promise.all([
      c1.waitFor('view', (m) => m.view.turn === 2, 2500),
      c2b.waitFor('view', (m) => m.view.turn === 2, 2500),
    ]);

    // The turn-1 remainder must be discarded, not carried into turn 2's clock.
    assert.equal(srv.rooms.get(created.room)?.pausedTurnRemainingMs, null);
    const resumed = await c1.waitFor('room_status', (m) => m.status === 'ready' && m.turnDeadlineMs !== undefined, 2500);
    const deadlineIn = (resumed.turnDeadlineMs ?? 0) - Date.now();
    assert.ok(deadlineIn > 20_000, `turn 2 deadline should be ~30s out, got ${deadlineIn}ms`);
  } finally {
    await Promise.all([c1.close(), c2.close(), ...(c2b ? [c2b.close()] : [])]);
    await srv.close();
  }
});

test('match messages never expose the match seed and views stay role-sanitised', async () => {
  const srv = await startTestServer({ turnSeconds: 5, revealMs: 0, maxTurns: 1 });
  const c1 = await connectClient(srv.port);
  const c2 = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    await joinRoom(c2, created.room);
    await startMatch(c1, c2);

    const roomSeed = srv.rooms.get(created.room)!.seed;
    const matchMsgs = [...c1.messages, ...c2.messages].filter((m) => m.type === 'match');
    assert.ok(matchMsgs.length >= 1);
    for (const m of matchMsgs) {
      assert.equal(m.match.seed, '');
      assert.notEqual(m.match.seed, roomSeed);
    }
    // No wire message may contain the room seed either.
    for (const client of [c1, c2]) {
      for (const m of client.messages) {
        assert.equal(JSON.stringify(m).includes(roomSeed), false);
      }
    }
  } finally {
    await Promise.all([c1.close(), c2.close()]);
    await srv.close();
  }
});

test('room create/join attempts are rate limited per IP across connections', async () => {
  const srv = await startTestServer();
  const clients = await Promise.all(Array.from({ length: 5 }, () => connectClient(srv.port)));
  try {
    // 5 connections x 9 attempts = 45 > 30 per IP per minute.
    for (const c of clients) {
      for (let i = 0; i < 9; i++) {
        try {
          c.send({ type: 'join', room: 'ZZZZZZ' });
        } catch {
          // The server closes sockets that exceed the limit; later sends may fail.
        }
      }
    }
    const limited = await Promise.any(
      clients.map((c) => c.waitFor('error', (m) => m.code === 'rate_limited', 3000)),
    );
    assert.equal(limited.code, 'rate_limited');
  } finally {
    await Promise.all(clients.map((c) => c.close()));
    await srv.close();
  }
});

test('origin allowlist rejects foreign origins when configured', async () => {
  const config = makeConfig({ turnSeconds: 5, revealMs: 0 });
  const handle = await createLanternServer({
    port: 0,
    config,
    allowedOrigins: ['http://allowed.example'],
  });
  try {
    const good = new WebSocket(`ws://127.0.0.1:${handle.port}`, { headers: { Origin: 'http://allowed.example' } });
    await new Promise<void>((resolve, reject) => {
      good.once('open', () => resolve());
      good.once('error', reject);
    });
    good.close();

    const bad = new WebSocket(`ws://127.0.0.1:${handle.port}`, { headers: { Origin: 'http://evil.example' } });
    await assert.rejects(
      new Promise<void>((resolve, reject) => {
        bad.once('open', () => resolve());
        bad.once('error', reject);
        bad.once('unexpected-response', (_req, res) => reject(new Error(`rejected with ${res.statusCode}`)));
      }),
    );
  } finally {
    await handle.close();
  }
});

test('an unbound socket cannot submit room actions and expired tokens fail gracefully', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.port);
  const outsider = await connectClient(srv.port);
  try {
    const created = await createRoom(c1);
    // A socket that never joined gets nothing but an error for room actions.
    outsider.send({ type: 'lock', turn: 1, action: { type: 'wait' } });
    const denied = await outsider.waitFor('error', (m) => m.code === 'invalid_request');
    assert.match(denied.message, /create or join/i);
    outsider.send({ type: 'next_round' });
    await outsider.waitFor('error', (m) => m.code === 'invalid_request');
    outsider.send({ type: 'rematch' });
    await outsider.waitFor('error', (m) => m.code === 'invalid_request');

    // A syntactically valid but unknown reconnect token is rejected.
    outsider.send({ type: 'join', room: created.room, sessionToken: 'f'.repeat(32) });
    const badToken = await outsider.waitFor('error', (m) => m.code === 'invalid_reconnect_token');
    assert.match(badToken.message, /invalid/i);
    assert.equal(srv.rooms.get(created.room)?.seats.p2, undefined);
  } finally {
    await Promise.all([c1.close(), outsider.close()]);
    await srv.close();
  }
});
