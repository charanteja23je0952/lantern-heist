import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { DEFAULT_CONFIG, type GameConfig, type RoomErrorCode } from '@lantern-heist/engine';
import {
  buildReplay,
  broadcastRoomStatus,
  onSeatDisconnected,
  onSeatReconnected,
  requestNextRound,
  sendViewToPlayer,
  startMatchInRoom,
  submitLock,
} from './engineLoop.js';
import { RoomManager, parseClientMessage, sendMessage, setRoomReady } from './rooms.js';

export interface LanternServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly allowedOrigins?: readonly string[];
  readonly config?: GameConfig;
  readonly seedFactory?: () => string;
  readonly roomCodeFactory?: () => string;
  readonly maxIdleMs?: number;
  readonly reapIntervalMs?: number;
}

export interface LanternServerHandle {
  readonly server: http.Server;
  readonly wss: WebSocketServer;
  readonly port: number;
  readonly rooms: RoomManager;
  close(): Promise<void>;
}

const DEFAULT_MAX_IDLE_MS = 15 * 60 * 1000;
const DEFAULT_REAP_INTERVAL_MS = 60 * 1000;
const MAX_ROOM_ATTEMPTS_PER_CONNECTION = 10;
const MAX_INVALID_MESSAGES_PER_CONNECTION = 5;

function sendRoomError(ws: WebSocket, code: RoomErrorCode, message: string): void {
  sendMessage(ws, { type: 'error', code, message });
}

function parseAllowedOrigins(raw: string | undefined): readonly string[] | undefined {
  if (!raw || raw.trim() === '') return undefined;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function createLanternServer(options: LanternServerOptions = {}): Promise<LanternServerHandle> {
  const config = options.config ?? DEFAULT_CONFIG;
  const allowedOrigins = options.allowedOrigins;
  const maxIdleMs = options.maxIdleMs ?? DEFAULT_MAX_IDLE_MS;
  const reapIntervalMs = options.reapIntervalMs ?? DEFAULT_REAP_INTERVAL_MS;
  const rooms = new RoomManager(config, options.seedFactory, options.roomCodeFactory);

  const server = http.createServer((req, res) => {
    const url = req.url?.split('?')[0];
    if (req.method === 'GET' && url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, configVersion: config.version }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  const wss = new WebSocketServer({
    server,
    maxPayload: 16 * 1024,
    verifyClient: (info, done) => {
      if (!allowedOrigins || allowedOrigins.length === 0) {
        done(true);
        return;
      }
      const origin = info.origin;
      if (origin && allowedOrigins.includes(origin)) {
        done(true);
      } else {
        done(false, 403, 'Origin not allowed');
      }
    },
  });

  const reaper = setInterval(() => {
    rooms.reapIdle(Date.now(), maxIdleMs);
  }, reapIntervalMs);
  reaper.unref();

  wss.on('connection', (ws: WebSocket) => {
    let roomAttempts = 0;
    let invalidMessages = 0;
    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      const msg = parseClientMessage(text);
      if (!msg) {
        invalidMessages++;
        sendRoomError(ws, 'invalid_request', 'Invalid message payload.');
        if (invalidMessages >= MAX_INVALID_MESSAGES_PER_CONNECTION) ws.close(1008, 'Too many invalid messages');
        return;
      }

      if (msg.type === 'create_room' || msg.type === 'join') {
        roomAttempts++;
        if (roomAttempts > MAX_ROOM_ATTEMPTS_PER_CONNECTION) {
          sendRoomError(ws, 'rate_limited', 'Too many room attempts on this connection.');
          ws.close(1008, 'Too many room attempts');
          return;
        }

        const res = msg.type === 'create_room' ? rooms.create(ws) : rooms.join(msg.room, ws, msg.sessionToken);
        if (res.kind === 'error') {
          sendRoomError(ws, res.code, res.message);
          return;
        }

        const { room, seat } = res;
        if (res.kind === 'created') {
          sendMessage(ws, {
            type: 'room_created',
            room: room.room,
            playerId: seat.playerId,
            isHost: true,
            sessionToken: seat.sessionToken,
          });
          broadcastRoomStatus(room);
          return;
        }

        if (res.kind === 'reconnected') {
          sendMessage(ws, {
            type: 'room_reconnected',
            room: room.room,
            playerId: seat.playerId,
            isHost: room.hostPlayerId === seat.playerId,
            sessionToken: seat.sessionToken,
          });
          if (room.match) {
            sendMessage(ws, { type: 'match', match: room.match });
          }
          if (room.round) {
            sendViewToPlayer(room, seat.playerId);
            if (room.round.phase === 'finished') {
              const replay = buildReplay(room.round);
              if (replay) sendMessage(ws, { type: 'replay', replay });
            }
          }
          onSeatReconnected(room, seat);
          return;
        }

        sendMessage(ws, {
          type: 'room_joined',
          room: room.room,
          playerId: seat.playerId,
          isHost: false,
          sessionToken: seat.sessionToken,
        });
        broadcastRoomStatus(room);
        return;
      }

      const bound = rooms.getSeatBySocket(ws);
      if (!bound) {
        sendRoomError(ws, 'invalid_request', 'Create or join a room first.');
        return;
      }
      const { room, seat } = bound;

      if (msg.type === 'set_ready') {
        const error = setRoomReady(room, seat.playerId, msg.ready);
        if (error) sendRoomError(ws, error.code, error.message);
        else broadcastRoomStatus(room);
        return;
      }

      if (msg.type === 'start_match') {
        const error = startMatchInRoom(room, seat.playerId);
        if (error) sendRoomError(ws, error.code, error.message);
        return;
      }

      if (msg.type === 'lock') {
        if (!submitLock(room, seat.playerId, msg.turn, msg.action)) {
          sendRoomError(ws, 'action_rejected', 'Action was not accepted. The turn may have expired or already been locked.');
        } else if (room.pendingActions[seat.playerId] !== undefined) {
          sendViewToPlayer(room, seat.playerId);
        }
        return;
      }

      if (msg.type === 'next_round') {
        const error = requestNextRound(room, seat.playerId);
        if (error) sendRoomError(ws, error.code, error.message);
        return;
      }

      if (msg.type === 'leave') {
        const released = rooms.releaseLobbySeat(ws);
        if (released) {
          broadcastRoomStatus(released);
        } else {
          const detached = rooms.detach(ws);
          if (detached) onSeatDisconnected(detached.room, detached.seat);
        }
        ws.close(1000, 'Left room');
      }
    });

    ws.on('close', () => {
      const detached = rooms.detach(ws);
      if (detached) {
        onSeatDisconnected(detached.room, detached.seat);
      }
    });
  });

  const port = options.port ?? 8080;
  const host = options.host ?? '0.0.0.0';

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;

  return {
    server,
    wss,
    port: boundPort,
    rooms,
    async close() {
      clearInterval(reaper);
      rooms.closeAll();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env['PORT'] ?? '8080');
  const allowedOrigins = parseAllowedOrigins(process.env['ALLOWED_ORIGINS']);
  createLanternServer({ port, ...(allowedOrigins ? { allowedOrigins } : {}) }).then((handle) => {
    console.log(`Lantern Heist WS server listening on :${handle.port} (config v${DEFAULT_CONFIG.version})`);
  });
}
