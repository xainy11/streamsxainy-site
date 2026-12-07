import { useMusicPlayerStore } from '../src/modules/music/store/useMusicPlayerStore';

/**
 * Automatically pauses active StreamHub Music playback whenever a user launches
 * a Cinema movie/episode, Live TV broadcast, Sports stream, or trailer video
 * so two audio streams never clash across the site.
 */
export const pauseMusicForVideo = (): void => {
  try {
    const st = useMusicPlayerStore.getState();
    if (st.playbackStatus === 'playing' || st.playbackStatus === 'loading') {
      st.pause();
    }
  } catch {
    // Store unavailable
  }
};
