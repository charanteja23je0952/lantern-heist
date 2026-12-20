import { icon } from '../icons';
import { serverUrl, WsSession } from '../net/wsSession';
import type { RoomSessionState } from '../net/wsSession';
import { $ } from '../ui';

export interface FriendRoomMenuDeps {
  onBack(): void;
  onCreate(): void;
  onJoin(): void;
}

export function mountFriendRoomMenu(root: HTMLElement, deps: FriendRoomMenuDeps): () => void {
  root.innerHTML = `
  <div class="page screen friend-room">
    <button class="link" id="back">${icon.back(18)} Back</button>
    <div class="kicker">Private rooms</div>
    <h1 class="serif">Play With a Friend</h1>
    <p class="lede">Create a room and share its invitation code, or join a room with a code.</p>
    <div class="room-options">
      <button class="opt" id="create">${icon.lantern(20)} Create Room</button>
      <button class="opt" id="join">${icon.arrowRight(18)} Join Room</button>
    </div>
  </div>`;

  $(root, '#back').addEventListener('click', deps.onBack);
  $(root, '#create').addEventListener('click', deps.onCreate);
  $(root, '#join').addEventListener('click', deps.onJoin);
  return () => undefined;
}

export interface JoinRoomDeps {
  onBack(): void;
  onJoined(session: WsSession): void;
}

export function mountJoinRoom(root: HTMLElement, deps: JoinRoomDeps): () => void {
  root.innerHTML = `
  <div class="page screen friend-room">
    <button class="link" id="back">${icon.back(18)} Back</button>
    <div class="kicker">Join a private room</div>
    <h1 class="serif">Enter invitation code</h1>
    <p class="lede">Use the six-character code shared by the room host.</p>
    <form class="room-form" id="joinForm">
      <label for="roomCodeInput">Room code</label>
      <input id="roomCodeInput" class="room-code-input" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" aria-describedby="joinError" />
      <p class="room-error" id="joinError" role="alert" aria-live="polite"></p>
      <button class="cta" id="joinButton" type="submit">${icon.arrowRight(18)} Join Room</button>
    </form>
  </div>`;

  const form = $<HTMLFormElement>(root, '#joinForm');
  const input = $<HTMLInputElement>(root, '#roomCodeInput');
  const button = $<HTMLButtonElement>(root, '#joinButton');
  const error = $(root, '#joinError');
  let attempt: WsSession | null = null;
  let unsubscribe: (() => void) | null = null;
  let pending = false;
  let transferred = false;

  const render = (): void => {
    input.disabled = pending;
    button.disabled = pending;
    button.innerHTML = pending ? `${icon.hourglass(18)} Connecting…` : `${icon.arrowRight(18)} Join Room`;
    form.setAttribute('aria-busy', String(pending));
  };

  const stopAttempt = (): void => {
    unsubscribe?.();
    unsubscribe = null;
    if (attempt && !transferred) attempt.close();
    attempt = null;
  };

  const onInput = (): void => {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.value = input.value.toUpperCase();
    if (start !== null && end !== null) input.setSelectionRange(start, end);
  };

  const onSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (pending) return;
    const code = input.value.trim().toUpperCase();
    if (!code) {
      error.textContent = 'Enter an invitation code.';
      return;
    }
    const url = serverUrl();
    if (!url) {
      error.textContent = 'Room server is not configured.';
      return;
    }

    stopAttempt();
    error.textContent = '';
    pending = true;
    render();
    const nextAttempt = new WsSession(url, { type: 'join', room: code });
    attempt = nextAttempt;
    unsubscribe = nextAttempt.onUpdate(() => {
      const state = nextAttempt.getRoomState();
      if (state.roomCode && state.playerId) {
        pending = false;
        transferred = true;
        unsubscribe?.();
        unsubscribe = null;
        attempt = null;
        deps.onJoined(nextAttempt);
        return;
      }
      if (state.error) {
        pending = false;
        error.textContent = state.error.message;
        unsubscribe?.();
        unsubscribe = null;
        attempt = null;
        nextAttempt.close();
      }
      render();
    });
  };

  input.addEventListener('input', onInput);
  form.addEventListener('submit', onSubmit);
  $(root, '#back').addEventListener('click', () => {
    stopAttempt();
    deps.onBack();
  });
  input.focus();

  return () => {
    input.removeEventListener('input', onInput);
    form.removeEventListener('submit', onSubmit);
    stopAttempt();
  };
}

export interface WaitingRoomDeps {
  session: WsSession | null;
  initialError?: string;
  onRetry(): void;
  onLeave(): void;
  onMatchStarted(): void;
}

export function mountWaitingRoom(root: HTMLElement, deps: WaitingRoomDeps): () => void {
  let matchRouted = false;
  root.innerHTML = `
  <div class="page screen friend-room waiting-room">
    <button class="link" id="leaveTop">${icon.back(18)} Leave room</button>
    <div class="kicker">Private room</div>
    <h1 class="serif" id="roomTitle">Your room</h1>
    <div class="room-invite">
      <div class="room-invite-label">Invitation code</div>
      <div class="room-code-row">
        <div class="room-code" id="roomCode" aria-label="Invitation code">------</div>
        <button class="opt room-copy" id="copyCode" type="button" disabled>${icon.copy(18)} Copy code</button>
      </div>
      <div class="room-copy-status" id="copyStatus" aria-live="polite"></div>
    </div>
    <div class="room-players" aria-label="Room players">
      <div class="room-player"><div><b id="playerOneTitle">Player 1</b><small id="playerOneDetail">Waiting for room details</small></div><span id="playerOneStatus"></span></div>
      <div class="room-player"><div><b id="playerTwoTitle">Player 2</b><small id="playerTwoDetail">Waiting for a player</small></div><span id="playerTwoStatus"></span></div>
    </div>
    <button class="cta hidden" id="readyButton" type="button" aria-pressed="false">Ready</button>
    <p class="room-help hidden" id="readyHelp" aria-live="polite"></p>
    <button class="cta hidden" id="startButton" type="button">Start Match</button>
    <p class="room-help hidden" id="startHelp" aria-live="polite"></p>
    <p class="room-help hidden" id="hostWait" role="status" aria-live="polite"></p>
    <div class="room-status" id="roomStatus" role="status" aria-live="polite"></div>
    <button class="ghost hidden" id="retry" type="button">Try again</button>
  </div>`;

  const codeEl = $(root, '#roomCode');
  const copyButton = $<HTMLButtonElement>(root, '#copyCode');
  const copyStatus = $(root, '#copyStatus');
  const statusEl = $(root, '#roomStatus');
  const retryButton = $<HTMLButtonElement>(root, '#retry');
  const readyButton = $<HTMLButtonElement>(root, '#readyButton');
  const readyHelp = $(root, '#readyHelp');
  const startButton = $<HTMLButtonElement>(root, '#startButton');
  const startHelp = $(root, '#startHelp');
  const hostWait = $(root, '#hostWait');
  const defaultState: RoomSessionState = {
    roomCode: null,
    playerId: null,
    isHost: null,
    status: null,
    hostPlayerId: null,
    players: [],
    turnDeadlineMs: null,
    graceRemainingMs: null,
    connected: false,
    matchStarted: false,
    readyPending: null,
    startPending: false,
    error: deps.initialError ? { code: 'connection_failed', message: deps.initialError } : null,
  };
  const session = deps.session;
  const ownReadyPlayer = () => {
    const state = session?.getRoomState();
    return state?.players.find((player) => player.playerId === state.playerId);
  };

  const render = (): void => {
    const state = session?.getRoomState() ?? defaultState;
    if (!matchRouted && session && state.matchStarted && session.getView()) {
      matchRouted = true;
      deps.onMatchStarted();
      return;
    }
    codeEl.textContent = state.roomCode ?? '------';
    copyButton.disabled = !state.roomCode;

    const playerOneSelf = state.playerId === 'p1';
    const playerTwoSelf = state.playerId === 'p2';
    const playerOne = state.players.find((player) => player.playerId === 'p1');
    const playerTwo = state.players.find((player) => player.playerId === 'p2');
    const ownPlayer = state.players.find((player) => player.playerId === state.playerId);
    $(root, '#playerOneTitle').textContent = playerOneSelf
      ? 'You · Host · Player 1'
      : playerTwoSelf
        ? 'Host · Player 1'
        : 'Player 1';
    $(root, '#playerOneDetail').textContent = playerOne
      ? playerOne.ready ? 'Ready' : 'Not Ready'
        : state.status === 'waiting_for_opponent'
          ? 'Room creator'
          : 'Waiting for server details';
    $(root, '#playerOneStatus').textContent = playerOne ? (playerOne.connected ? 'Connected' : 'Disconnected') : '';
    $(root, '#playerTwoTitle').textContent = playerTwoSelf ? 'You · Player 2' : 'Player 2';
    $(root, '#playerTwoDetail').textContent = playerTwo
      ? playerTwo.ready ? 'Ready' : 'Not Ready'
        : state.status === 'waiting_for_opponent'
        ? 'Waiting for a player'
        : 'Waiting for room status';
    $(root, '#playerTwoStatus').textContent = playerTwo ? (playerTwo.connected ? 'Connected' : 'Disconnected') : '';

    const inLobby =
      state.status === 'waiting_for_opponent' ||
      state.status === 'waiting_for_players' ||
      state.status === 'ready_to_start';
    readyButton.classList.toggle('hidden', !inLobby || !ownPlayer);
    readyButton.disabled = !state.connected || state.readyPending !== null;
    readyButton.setAttribute('aria-pressed', String(ownPlayer?.ready === true));
    readyButton.textContent = state.readyPending !== null ? 'Updating…' : ownPlayer?.ready ? 'Set Not Ready' : 'Set Ready';
    readyHelp.classList.toggle('hidden', !inLobby || !ownPlayer);
    readyHelp.textContent = state.readyPending !== null
      ? 'Waiting for server confirmation…'
      : !state.connected
        ? 'Reconnect before changing your Ready status.'
        : ownPlayer?.ready
          ? 'Your Ready status is confirmed by the server.'
          : 'Mark yourself Ready when you are set.';

    const canStart =
      state.status === 'ready_to_start' &&
      state.players.length === 2 &&
      state.players.every((player) => player.connected && player.ready);
    const showStart = state.isHost === true && inLobby;
    startButton.classList.toggle('hidden', !showStart);
    startButton.disabled = !canStart || state.startPending || !state.connected;
    startButton.textContent = state.startPending ? 'Starting…' : 'Start Match';
    startHelp.classList.toggle('hidden', !showStart);
    startHelp.textContent = state.startPending
      ? 'Waiting for server confirmation…'
      : !playerTwo
        ? 'Waiting for a second player.'
        : state.players.some((player) => !player.connected)
          ? 'Both players must be connected.'
          : state.players.some((player) => !player.ready)
            ? 'Both players must be Ready.'
            : 'Both players are Ready. You can start the match.';
    const showHostWait = state.isHost === false && inLobby && ownPlayer !== undefined;
    hostWait.classList.toggle('hidden', !showHostWait);
    hostWait.textContent = state.status === 'ready_to_start' ? 'Waiting for host to start…' : 'Waiting for both players to be Ready…';

    statusEl.classList.toggle('is-error', Boolean(state.error));
    if (state.error) statusEl.textContent = state.error.message;
    else if (!state.connected) statusEl.textContent = state.playerId ? 'Connection interrupted. Reconnecting…' : 'Connecting to the room server…';
    else if (state.status === 'waiting_for_opponent') statusEl.textContent = 'Waiting for a friend to join.';
    else if (state.status === 'waiting_for_players') {
      statusEl.textContent = state.players.some((player) => !player.connected)
        ? 'A player needs to reconnect.'
        : 'Waiting for players to get Ready.';
    }
    else if (state.status === 'ready_to_start') statusEl.textContent = state.isHost ? 'Both players are Ready.' : 'Both players are Ready. Waiting for the host.';
    else if (state.status === 'starting') statusEl.textContent = 'Starting match…';
    else if (state.status === 'paused') statusEl.textContent = 'Room paused while a connection recovers.';
    else if (state.status === 'closed') statusEl.textContent = 'This room is closed.';
    else if (state.matchStarted || state.status === 'ready') statusEl.textContent = 'Match started.';
    else statusEl.textContent = state.playerId ? 'Connected. Waiting for room status…' : 'Creating your invitation room…';

    retryButton.classList.toggle('hidden', !(state.error && !state.playerId));
  };

  const unsubscribe = session?.onUpdate(render);
  const copyCode = async (): Promise<void> => {
    const code = session?.getRoomState().roomCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      copyStatus.textContent = 'Code copied.';
    } catch {
      const fallback = document.createElement('textarea');
      fallback.value = code;
      fallback.setAttribute('readonly', '');
      fallback.style.position = 'fixed';
      fallback.style.opacity = '0';
      document.body.append(fallback);
      fallback.select();
      const copied = document.execCommand('copy');
      fallback.remove();
      copyStatus.textContent = copied ? 'Code copied.' : 'Could not copy the code.';
    }
  };

  render();
  copyButton.addEventListener('click', copyCode);
  readyButton.addEventListener('click', () => {
    const player = ownReadyPlayer();
    if (player) session?.setReady(!player.ready);
  });
  startButton.addEventListener('click', () => session?.startMatch());
  retryButton.addEventListener('click', deps.onRetry);
  $(root, '#leaveTop').addEventListener('click', deps.onLeave);

  return () => {
    unsubscribe?.();
    copyButton.removeEventListener('click', copyCode);
  };
}