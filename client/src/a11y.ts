/** Player settings, stored in this browser only. */
export interface Settings {
  reduceMotion: boolean;
  sound: boolean;
  /** Follow-camera that shows about 9x9 tiles (phone friendly). */
  zoom: boolean;
  /** 8 second turn timer (T1). Turn it off for relaxed play. */
  timer: boolean;
  role: 'thief' | 'guard';
  bot: string;
}

const KEY = 'lh.settings';
let current: Settings | null = null;

function defaults(): Settings {
  return {
    reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    sound: true,
    zoom: false,
    timer: true,
    role: 'thief',
    bot: 'responder',
  };
}

export function getSettings(): Settings {
  if (current) return current;
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
  } catch {
    saved = {};
  }
  current = { ...defaults(), ...saved };
  applyBodyClass();
  return current;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  const s = getSettings();
  s[key] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage can be blocked, the setting still works for this visit */
  }
  applyBodyClass();
}

function applyBodyClass(): void {
  document.body.classList.toggle('reduce-motion', getSettings().reduceMotion);
}

/** Keep the screen awake during a game. Silent if the browser does not support it. */
let wake: WakeLockSentinel | null = null;
export async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen');
    else if (!on && wake) {
      await wake.release();
      wake = null;
    }
  } catch {
    /* not available */
  }
}
