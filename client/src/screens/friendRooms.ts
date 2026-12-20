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
}

export function mountWaitingRoom(root: HTMLElement, deps: WaitingRoomDeps): () => void {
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
    <div class="room-status" id="roomStatus" role="status" aria-live="polite"></div>
    <button class="ghost hidden" id="retry" type="button">Try again</button>
  </div>`;

  const codeEl = $(root, '#roomCode');
  const copyButton = $<HTMLButtonElement>(root, '#copyCode');
  const copyStatus = $(root, '#copyStatus');
  const statusEl = $(root, '#roomStatus');
  const retryButton = $<HTMLButtonElement>(root, '#retry');
  const defaultState: RoomSessionState = {
    roomCode: null,
    playerId: null,
    isHost: null,
    status: null,
    connected: false,
    matchStarted: false,
    error: deps.initialError ? { code: 'connection_failed', message: deps.initialError } : null,
  };
  const session = deps.session;

  const render = (): void => {
    const state = session?.getRoomState() ?? defaultState;
    codeEl.textContent = state.roomCode ?? '------';
    copyButton.disabled = !state.roomCode;

    const playerOneSelf = state.playerId === 'p1';
    const playerTwoSelf = state.playerId === 'p2';
    $(root, '#playerOneTitle').textContent = playerOneSelf
      ? 'You · Host · Player 1'
      : playerTwoSelf
        ? 'Host · Player 1'
        : 'Player 1';
    $(root, '#playerOneDetail').textContent = playerOneSelf
      ? (state.connected ? 'Connected to room' : 'Reconnecting')
      : playerTwoSelf
        ? 'Room creator'
        : 'Waiting for server details';
    $(root, '#playerOneStatus').textContent = playerOneSelf ? (state.connected ? 'Connected' : 'Reconnecting') : '';
    $(root, '#playerTwoTitle').textContent = playerTwoSelf ? 'You · Player 2' : 'Player 2';
    $(root, '#playerTwoDetail').textContent = playerTwoSelf
      ? (state.connected ? 'Connected to room' : 'Reconnecting')
      : state.status === 'waiting_for_opponent'
        ? 'Waiting for a player'
        : state.matchStarted
          ? 'Joined'
          : 'Waiting for room status';
    $(root, '#playerTwoStatus').textContent = playerTwoSelf ? (state.connected ? 'Connected' : 'Reconnecting') : '';

    statusEl.classList.toggle('is-error', Boolean(state.error));
    if (state.error) statusEl.textContent = state.error.message;
    else if (!state.connected) statusEl.textContent = state.playerId ? 'Connection interrupted. Reconnecting…' : 'Connecting to the room server…';
    else if (state.status === 'waiting_for_opponent') statusEl.textContent = 'Waiting for a friend to join.';
    else if (state.status === 'paused') statusEl.textContent = 'Room paused while a connection recovers.';
    else if (state.status === 'closed') statusEl.textContent = 'This room is closed.';
    else if (state.matchStarted || state.status === 'ready') statusEl.textContent = 'Both players joined. Match is starting.';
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
  retryButton.addEventListener('click', deps.onRetry);
  $(root, '#leaveTop').addEventListener('click', deps.onLeave);

  return () => {
    unsubscribe?.();
    copyButton.removeEventListener('click', copyCode);
  };
}