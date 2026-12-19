import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { DEFAULT_CONFIG, type GameConfig } from '@lantern-heist/engine';
import {
  buildReplay,
  broadcastRoomStatus,
  requestNextRound,
  sendViewToPlayer,
  startMatchInRoom,
  submitLock,
} from './engineLoop.js';
import { RoomManager, clearRoomTimers, parseClientMessage, sendMessage } from './rooms.js';

export interface LanternServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly allowedOrigins?: readonly string[];
  readonly config?: GameConfig;
  readonly seedFactory?: () => string;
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
  const rooms = new RoomManager(config, options.seedFactory);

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
    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      const msg = parseClientMessage(text);
      if (!msg) {
        sendMessage(ws, { type: 'error', message: 'Invalid message payload.' });
        return;
      }

      if (msg.type === 'join') {
        const res = rooms.join(msg.room, ws, msg.sessionToken);
        if (res.kind === 'error') {
          sendMessage(ws, { type: 'error', message: res.message });
          return;
        }

        const { room, seat } = res;
        sendMessage(ws, {
          type: 'joined',
          room: room.room,
          playerId: seat.playerId,
          sessionToken: seat.sessionToken,
        });

        if (res.kind === 'rejoined') {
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
          sendMessage(
            ws,
            room.turnDeadlineMs !== null
              ? { type: 'room_status', room: room.room, status: room.status, turnDeadlineMs: room.turnDeadlineMs }
              : { type: 'room_status', room: room.room, status: room.status },
          );
          return;
        }

        if (res.isFull && !room.match) {
          startMatchInRoom(room);
        } else {
          broadcastRoomStatus(room);
        }
        return;
      }

      const bound = rooms.getSeatBySocket(ws);
      if (!bound) {
        sendMessage(ws, { type: 'error', message: 'Join a room first.' });
        return;
      }
      const { room, seat } = bound;

      if (msg.type === 'lock') {
        submitLock(room, seat.playerId, msg.turn, msg.action);
        return;
      }

      if (msg.type === 'next_round') {
        requestNextRound(room, seat.playerId);
        return;
      }

      if (msg.type === 'leave') {
        rooms.detach(ws);
        clearRoomTimers(room);
        room.status = 'closed';
        broadcastRoomStatus(room);
        ws.close(1000, 'Left room');
      }
    });

    ws.on('close', () => {
      rooms.detach(ws);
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
