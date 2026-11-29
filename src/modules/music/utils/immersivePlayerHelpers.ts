export interface SyncedLyricLine {
  time: number;
  text: string;
}

/**
 * Resolve the effective playback position (seconds) for lyric synchronization.
 * Prevents stale timestamps held by SteeredClock (e.g. after switching from an
 * HTML5 stream to YouTube or immediately following a track change/seek) from
 * overriding the authoritative player currentTime.
 */
export function computeEffectiveLyricTime(steeredTime: number, currentTime: number): number {
  const safeCurrent = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  if (
    Number.isFinite(steeredTime) &&
    steeredTime > 0 &&
    Math.abs(steeredTime - safeCurrent) < 1.25
  ) {
    return steeredTime;
  }
  return safeCurrent;
}

/**
 * Find the currently active synced lyric line index for a given playback time.
 */
export function findActiveLyricIndex(
  synced: SyncedLyricLine[] | undefined | null,
  effectiveTime: number
): number {
  if (!synced || synced.length === 0) return -1;
  const safeTime = Number.isFinite(effectiveTime) ? effectiveTime : 0;
  return synced.findIndex((line, i) => {
    const nextTime = synced[i + 1]?.time ?? Infinity;
    return safeTime >= line.time && safeTime < nextTime;
  });
}

/**
 * YouTube hqdefault.jpg (480x360) and sddefault.jpg (640x480) thumbnails are 4:3
 * and embed top/bottom black letterbox bars into square cover slots.
 */
export function isLetterboxedYtArtwork(url: string | undefined | null): boolean {
  if (!url) return false;
  return /\/(?:hqdefault|sddefault)\.jpg(?:\?|$)/i.test(url);
}

/**
 * Convert a horizontal pointer X coordinate against an element bounding box
 * into a clamped [0, 1] ratio, guarding against zero-width layouts.
 */
export function clampSliderRatio(clientX: number, rectLeft: number, rectWidth: number): number {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) return 0;
  if (!Number.isFinite(clientX) || !Number.isFinite(rectLeft)) return 0;
  return Math.max(0, Math.min(1, (clientX - rectLeft) / rectWidth));
}

export function formatTrackTime(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatRemainingTrackTime(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '-0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `-${m}:${s < 10 ? '0' : ''}${s}`;
}
