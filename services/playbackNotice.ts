export interface PlaybackNotice {
  id: number;
  message: string;
  tone?: 'info' | 'warning' | 'success';
  durationMs?: number;
}

type Listener = (notice: PlaybackNotice) => void;

const listeners = new Set<Listener>();
let nextId = 1;
const lastShownByMsg = new Map<string, number>();

/**
 * Emit a lightweight, non-intrusive playback toast (e.g., silent failover to
 * a backup audio source or video server). Identical messages are deduped
 * within 4 seconds so retries never spam the user.
 */
export function emitPlaybackNotice(
  message: string,
  tone: 'info' | 'warning' | 'success' = 'info',
  durationMs = 3000
): void {
  const clean = message.trim();
  if (!clean) return;
  const now = Date.now();
  const prev = lastShownByMsg.get(clean) || 0;
  if (now - prev < 4000) return;
  lastShownByMsg.set(clean, now);
  if (lastShownByMsg.size > 40) {
    lastShownByMsg.delete(lastShownByMsg.keys().next().value!);
  }
  const notice: PlaybackNotice = { id: nextId++, message: clean, tone, durationMs };
  for (const fn of listeners) {
    try {
      fn(notice);
    } catch {}
  }
}

export function subscribePlaybackNotice(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
