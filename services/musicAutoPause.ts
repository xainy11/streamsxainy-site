import { useMusicPlayerStore } from '../src/modules/music/store/useMusicPlayerStore';
import { emitPlaybackNotice } from './playbackNotice';

let autoPausedTrackId: string | null = null;
let autoPausedAt = 0;
const AUTO_RESUME_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours

/**
 * Automatically pauses active Xainy Music playback whenever a user launches
 * a Cinema movie/episode, Live TV broadcast, Sports stream, or trailer video
 * so two audio streams never clash across the site. Remembers the track so
 * closing the video can smoothly resume listening.
 */
export const pauseMusicForVideo = (): void => {
  try {
    const st = useMusicPlayerStore.getState();
    if (st.playbackStatus === 'playing' || st.playbackStatus === 'loading') {
      autoPausedTrackId = st.currentTrack?.id || null;
      autoPausedAt = Date.now();
      st.pause();
    }
  } catch {
    // Store unavailable
  }
};

/**
 * Resumes music if it was automatically paused by a video/trailer closing
 * and the user hasn't switched tracks in the meantime.
 */
export const resumeMusicAfterVideo = (): void => {
  try {
    if (!autoPausedTrackId) return;
    const isFresh = Date.now() - autoPausedAt < AUTO_RESUME_MAX_AGE_MS;
    const targetId = autoPausedTrackId;
    autoPausedTrackId = null;
    autoPausedAt = 0;
    if (!isFresh) return;

    const st = useMusicPlayerStore.getState();
    if (st.currentTrack?.id === targetId && st.playbackStatus === 'paused') {
      st.play();
      emitPlaybackNotice(`Resumed "${st.currentTrack.title}"`, 'info', 2500);
    }
  } catch {
    // Store unavailable
  }
};

export const clearMusicAutoResume = (): void => {
  autoPausedTrackId = null;
  autoPausedAt = 0;
};
