import './styles.css';
import type { Role } from '@lantern-heist/engine';
import { BOTS } from './botInfo';
import { createLocal } from './net/localSession';
import type { GameSession } from './net/session';
import { serverUrl, WsSession } from './net/wsSession';
import { mountGame } from './screens/game';
import { mountFriendRoomMenu, mountJoinRoom, mountWaitingRoom } from './screens/friendRooms';
import { mountHome } from './screens/home';
import { mountHowTo } from './screens/howto';
import { mountMatchResult } from './screens/matchResult';
import { mountRoundResult } from './screens/roundResult';

/** Screen router: home -> game -> round result -> (game | match result). Help is an overlay on top of any screen. */
const app = document.getElementById('app');
if (!app) throw new Error('Missing #app');

interface Setup {
  role: Role;
  botId: string;
  demo: boolean;
}

let session: GameSession | null = null;
let roomSession: WsSession | null = null;
let setup: Setup = { role: 'thief', botId: 'responder', demo: false };
let stopScreen: () => void = () => undefined;
let autoTimer = 0;
let helpOpen = false;
let stopHelp: () => void = () => undefined;

const overlay = document.createElement('div');
overlay.className = 'overlay hidden';
overlay.setAttribute('role', 'dialog');
overlay.setAttribute('aria-modal', 'true');
overlay.setAttribute('aria-label', 'How to play');
document.body.append(overlay);

function openHelp(): void {
  if (helpOpen) return;
  helpOpen = true;
  overlay.classList.remove('hidden');
  overlay.scrollTop = 0;
  const inner = document.createElement('div');
  overlay.replaceChildren(inner);
  stopHelp = mountHowTo(inner, closeHelp);
  document.body.classList.add('no-scroll');
  inner.querySelector<HTMLElement>('#back')?.focus();
}

function closeHelp(): void {
  if (!helpOpen) return;
  helpOpen = false;
  stopHelp();
  overlay.classList.add('hidden');
  overlay.replaceChildren();
  document.body.classList.remove('no-scroll');
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && helpOpen) {
    e.preventDefault();
    closeHelp();
  }
});

/** Tear down the current screen and hand back a fresh root for the next one. */
function swap(): HTMLElement {
  stopScreen();
  stopScreen = () => undefined;
  window.clearTimeout(autoTimer);
  const root = document.createElement('div');
  root.className = 'route';
  app!.replaceChildren(root);
  window.scrollTo(0, 0);
  return root;
}

function endSession(): void {
  session?.close();
  session = null;
  roomSession?.close();
  roomSession = null;
}

function showHome(): void {
  endSession();
  const root = swap();
  stopScreen = mountHome(root, {
    start: (role, botId) => startMatch({ role, botId, demo: false }),
    demo: () => {
      const bot = BOTS[Math.floor(Math.random() * BOTS.length)];
      startMatch({ role: Math.random() < 0.5 ? 'thief' : 'guard', botId: bot ? bot.id : 'responder', demo: true });
    },
    playWithFriend: showFriendRoomMenu,
    help: openHelp,
  });
}

function showFriendRoomMenu(): void {
  const root = swap();
  stopScreen = mountFriendRoomMenu(root, {
    onBack: showHome,
    onCreate: showCreateRoom,
    onJoin: showJoinRoom,
  });
}

function showCreateRoom(): void {
  roomSession?.close();
  const url = serverUrl();
  roomSession = url ? new WsSession(url, { type: 'create_room' }) : null;
  showWaitingRoom(url ? undefined : 'Room server is not configured.');
}

function showJoinRoom(): void {
  const root = swap();
  stopScreen = mountJoinRoom(root, {
    onBack: showFriendRoomMenu,
    onJoined: (joined) => {
      roomSession = joined;
      showWaitingRoom();
    },
  });
}

function showWaitingRoom(initialError?: string): void {
  const root = swap();
  stopScreen = mountWaitingRoom(root, {
    session: roomSession,
    initialError,
    onRetry: showCreateRoom,
    onLeave: leaveRoom,
    onMatchStarted: () => {
      const online = roomSession;
      if (!online || !online.getView()) return;
      session = online;
      setup = { role: 'thief', botId: 'responder', demo: false };
      showGame();
    },
  });
}

function leaveRoom(): void {
  roomSession?.close();
  roomSession = null;
  showFriendRoomMenu();
}

function startMatch(next: Setup): void {
  endSession();
  setup = next;
  session = createLocal(
    { humanRole: next.role, botId: next.botId, seed: `lantern-${Date.now()}-${Math.floor(Math.random() * 1e6)}` },
    next.demo ? 'demo' : 'local',
  );
  showGame();
}

function showGame(): void {
  const s = session;
  if (!s) return showHome();
  const root = swap();
  stopScreen = mountGame(root, {
    session: s,
    demo: setup.demo,
    isPaused: () => helpOpen,
    onHelp: openHelp,
    onRoundEnd: showRound,
    onQuit: showHome,
  });
}

function nextOrMatch(): void {
  const s = session;
  if (!s) return showHome();
  if (s.getMatch()?.status === 'finished') return showMatch();
  s.nextRound();
  showGame();
}

function showRound(): void {
  const s = session;
  if (!s) return showHome();
  const root = swap();
  stopScreen = mountRoundResult(root, {
    session: s,
    // Local/demo advance synchronously inside the screen; online waits for the server's next-round view.
    onNextRound: showGame,
    onMatchResult: showMatch,
    onHome: showHome,
  });
  // Demo mode moves on by itself after the replay has had time to play.
  if (setup.demo) autoTimer = window.setTimeout(nextOrMatch, 7000);
}

function showMatch(): void {
  const s = session;
  if (!s) return showHome();
  const root = swap();
  stopScreen = mountMatchResult(root, {
    session: s,
    botId: setup.botId,
    onAgain: () => {
      if (setup.demo) {
        const bot = BOTS[Math.floor(Math.random() * BOTS.length)];
        startMatch({ role: Math.random() < 0.5 ? 'thief' : 'guard', botId: bot ? bot.id : setup.botId, demo: true });
      } else startMatch(setup);
    },
    // Online rematch: the same WsSession now holds the fresh match's first view.
    onNewMatch: showGame,
    onHome: showHome,
  });
}

showHome();
