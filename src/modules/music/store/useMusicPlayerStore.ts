import { create } from 'zustand';
import { MusicTrack, LyricsData } from '../types';
import { artworkOr } from '../api/ytmParse';
import type { SteeredClock } from '../player/SteeredClock';

/** Repair tracks persisted before artwork fallbacks existed (empty artwork strings). */
const fixTrackArt = (t: MusicTrack): MusicTrack =>
  t?.artwork ? t : { ...t, artwork: artworkOr(undefined, t?.youtubeId) };

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

const STORAGE_LIKES = 'bitchord_music_likes';
const STORAGE_RECENT = 'bitchord_music_recent';
const STORAGE_VOLUME = 'bitchord_music_volume';
const STORAGE_MUTED = 'bitchord_music_muted';
const STORAGE_SESSION = 'bitchord_music_session_v1';
const STORAGE_AUTOPLAY = 'bitchord_music_autoplay_radio';
const STORAGE_QUALITY = 'bitchord_music_quality';
const STORAGE_RATE = 'bitchord_music_playback_rate';
const STORAGE_CROSSFADE = 'bitchord_music_crossfade';
const STORAGE_DISCORD_RPC = 'xainy_music_discord_rpc';

const emitMusicSyncDirty = (reason: string) => {
  try {
    window.dispatchEvent(new CustomEvent('bitchord:sync-dirty', { detail: { reason } }));
  } catch {}
};

export interface MusicEngineControls {
  seek: (seconds: number) => void;
  unlockAudio: () => void;
  unlockForAutoplay: () => void;
  getSteeredClock: () => SteeredClock | null;
}

let registeredEngineControls: MusicEngineControls | null = null;

export const registerMusicEngineControls = (controls: MusicEngineControls | null) => {
  registeredEngineControls = controls;
};

export const getMusicEngineControls = (): MusicEngineControls | null => registeredEngineControls;

interface StoredSession { currentTrack: MusicTrack | null; queue: MusicTrack[]; queueIndex: number; }

/** Last track + queue, so a reload resumes where you were (paused, not auto-playing). */
const loadStoredSession = (): StoredSession => {
  try {
    const raw = localStorage.getItem(STORAGE_SESSION);
    if (raw) {
      const v = JSON.parse(raw) as StoredSession;
      if (v?.currentTrack && Array.isArray(v.queue)) {
        return {
          ...v,
          currentTrack: fixTrackArt(v.currentTrack),
          queue: v.queue.map(fixTrackArt),
        };
      }
    }
  } catch {}
  return { currentTrack: null, queue: [], queueIndex: 0 };
};

const saveSession = (currentTrack: MusicTrack | null, queue: MusicTrack[], queueIndex: number) => {
  try {
    // keep the window around the current song; the full queue can be huge
    const start = Math.max(0, queueIndex - 5);
    const slice = queue.slice(start, start + 100);
    localStorage.setItem(
      STORAGE_SESSION,
      JSON.stringify({ currentTrack, queue: slice, queueIndex: queueIndex - start })
    );
  } catch {}
};

const loadStoredAutoplay = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_AUTOPLAY) !== '0';
  } catch {
    return true;
  }
};


const loadStoredLikes = (): string[] => {
  try {
    const raw = localStorage.getItem(STORAGE_LIKES);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

const loadStoredRecent = (): MusicTrack[] => {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT);
    const list = raw ? (JSON.parse(raw) as MusicTrack[]) : [];
    return list.map(fixTrackArt);
  } catch {
    return [];
  }
};

const loadStoredRate = (): number => {
  try {
    const raw = localStorage.getItem(STORAGE_RATE);
    const v = raw ? parseFloat(raw) : 1;
    return Number.isFinite(v) && v > 0 ? Math.min(2, Math.max(0.25, v)) : 1;
  } catch {
    return 1;
  }
};

const loadStoredCrossfade = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_CROSSFADE) !== '0';
  } catch {
    return true;
  }
};

const loadStoredVolume = (): number => {
  try {
    const raw = localStorage.getItem(STORAGE_VOLUME);
    return raw !== null ? Number(raw) : 0.85;
  } catch {
    return 0.85;
  }
};

const loadStoredMuted = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_MUTED) === '1';
  } catch {
    return false;
  }
};

const loadStoredQuality = (): 'auto' | 'high' | 'lossless' => {
  try {
    const v = localStorage.getItem(STORAGE_QUALITY);
    return v === 'auto' || v === 'high' ? v : 'lossless';
  } catch {
    return 'lossless';
  }
};

export const isDiscordRpcEnabled = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_DISCORD_RPC) !== '0';
  } catch {
    return true;
  }
};

export const setDiscordRpcEnabled = (on: boolean) => {
  try {
    localStorage.setItem(STORAGE_DISCORD_RPC, on ? '1' : '0');
  } catch {}
};

const saveMuted = (muted: boolean) => {
  try {
    localStorage.setItem(STORAGE_MUTED, muted ? '1' : '0');
  } catch {}
};

export interface MusicPlayerState {
  currentTrack: MusicTrack | null;
  playbackStatus: PlaybackStatus;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  queue: MusicTrack[];
  queueIndex: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  showLyrics: boolean;
  showQueue: boolean;
  immersiveTab: 'lyrics' | 'queue' | 'none';
  audioQuality: 'auto' | 'high' | 'lossless';
  extensionConnected: boolean;
  likedTrackIds: string[];
  recentlyPlayed: MusicTrack[];
  activeLyrics: LyricsData | null;
  isLoadingLyrics: boolean;
  /** Real source of the currently playing audio — set by MusicModule per stream path */
  activeStreamInfo: { label: string; isLossless: boolean } | null;
  trackPlayNonce: number;
  activeAccount: any | null;
  /** When the queue runs out, keep playing similar songs (YouTube Music radio) */
  autoplayRadio: boolean;
  /** Sleep timer: pause after N minutes, or at the end of the current track */
  sleepTimerMode: 'off' | 'time' | 'trackEnd';
  sleepTimerEndsAt: number | null;
  sleepTimerMinutes: number | null;
  /** Crossfade between queued tracks (~2.4s overlap) */
  crossfade: boolean;

  // Actions
  setActiveAccount: (account: any) => void;
  setTrack: (track: MusicTrack, queue?: MusicTrack[]) => void;
  playTrack: (track: MusicTrack, queue?: MusicTrack[]) => void;
  play: () => void;
  pause: () => void;
  togglePlayPause: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setShowLyrics: (show: boolean) => void;
  toggleLyrics: () => void;
  setShowQueue: (show: boolean) => void;
  toggleQueue: () => void;
  setImmersiveTab: (tab: 'lyrics' | 'queue' | 'none') => void;
  toggleLike: (trackId: string) => void;
  isLiked: (trackId: string) => boolean;
  addToQueue: (track: MusicTrack, playNext?: boolean) => void;
  /** Appends tracks not already queued; returns how many were added */
  appendToQueue: (tracks: MusicTrack[]) => number;
  /** Updates queue & queueIndex cleanly for Listen Together guests without restarting playback */
  syncPartyQueue: (queue: MusicTrack[], queueIndex: number) => void;
  setAutoplayRadio: (on: boolean) => void;
  setSleepTimer: (mode: 'off' | 'time' | 'trackEnd', minutes?: number) => void;
  setCrossfade: (on: boolean) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  setPlaybackStatus: (status: PlaybackStatus) => void;
  setTime: (currentTime: number, duration?: number) => void;
  setLyrics: (lyrics: LyricsData | null) => void;
  setIsLoadingLyrics: (loading: boolean) => void;
  setExtensionConnected: (connected: boolean) => void;
  setAudioQuality: (quality: 'auto' | 'high' | 'lossless') => void;
  setActiveStreamInfo: (info: { label: string; isLossless: boolean } | null) => void;
}

const initialSession = loadStoredSession();

export const useMusicPlayerStore = create<MusicPlayerState>((set, get) => ({
  currentTrack: initialSession.currentTrack,
  playbackStatus: 'idle',
  currentTime: 0,
  duration: initialSession.currentTrack?.duration || 0,
  volume: loadStoredVolume(),
  isMuted: loadStoredMuted(),
  playbackRate: loadStoredRate(),
  queue: initialSession.queue,
  queueIndex: initialSession.queueIndex,
  shuffle: false,
  repeatMode: 'off',
  showLyrics: false,
  showQueue: false,
  immersiveTab: 'lyrics',
  audioQuality: loadStoredQuality(),
  extensionConnected: false,
  likedTrackIds: loadStoredLikes(),
  recentlyPlayed: loadStoredRecent(),
  activeLyrics: null,
  isLoadingLyrics: false,
  activeStreamInfo: null,
  trackPlayNonce: 0,
  activeAccount: null,
  autoplayRadio: loadStoredAutoplay(),
  sleepTimerMode: 'off',
  sleepTimerEndsAt: null,
  sleepTimerMinutes: null,
  crossfade: loadStoredCrossfade(),

  setActiveAccount: (account: any) => {
    try {
      if (account) {
        localStorage.setItem('bitchord_active_account', JSON.stringify(account));
        if (account.id) {
          localStorage.setItem('bitchord_selected_channel_id', account.id);
        }
      }
    } catch {}
    set({ activeAccount: account });
  },

  setTrack: (track, newQueue) => {
    const state = get();
    let updatedQueue = newQueue || state.queue;
    let newIndex = 0;

    if (newQueue && newQueue.length > 0) {
      updatedQueue = newQueue;
      const found = updatedQueue.findIndex(t => t.id === track.id);
      newIndex = found >= 0 ? found : 0;
    } else {
      const existing = updatedQueue.findIndex(t => t.id === track.id);
      if (existing >= 0) {
        newIndex = existing;
      } else {
        updatedQueue = [track, ...updatedQueue];
        newIndex = 0;
      }
    }

    // Update recently played
    const filteredRecent = state.recentlyPlayed.filter(t => t.id !== track.id);
    const updatedRecent = [track, ...filteredRecent].slice(0, 40);
    try {
      localStorage.setItem(STORAGE_RECENT, JSON.stringify(updatedRecent));
    } catch {}

    saveSession(track, updatedQueue, newIndex);

    set({
      currentTrack: track,
      queue: updatedQueue,
      queueIndex: newIndex,
      currentTime: 0,
      duration: track.duration || 0,
      playbackStatus: 'loading',
      activeLyrics: null,
      isLoadingLyrics: true,
      recentlyPlayed: updatedRecent,
      trackPlayNonce: Date.now(),
    });
    emitMusicSyncDirty('recent');
  },

  playTrack: (track, newQueue) => {
    get().setTrack(track, newQueue);
  },

  play: () => set({ playbackStatus: 'playing' }),
  pause: () => set({ playbackStatus: 'paused' }),
  togglePlayPause: () => {
    const { playbackStatus, currentTrack, queue } = get();
    if (!currentTrack && queue.length > 0) {
      get().playTrack(queue[0]);
      return;
    }
    if (playbackStatus === 'idle' && currentTrack) {
      get().playTrack(currentTrack);
      return;
    }
    if (playbackStatus === 'playing') {
      set({ playbackStatus: 'paused' });
    } else if (currentTrack) {
      set({ playbackStatus: 'playing' });
    }
  },

  nextTrack: () => {
    const { queue, queueIndex, shuffle, repeatMode } = get();
    if (queue.length === 0) return;

    let nextIdx = queueIndex + 1;
    if (shuffle) {
      // Smart shuffle: never repeat the current song, and prefer a different artist back-to-back
      const currentArtist = get().currentTrack?.artist;
      const candidates = queue.map((_, i) => i).filter(i => i !== queueIndex);
      const differentArtist = candidates.filter(i => queue[i].artist !== currentArtist);
      const pool = differentArtist.length ? differentArtist : candidates;
      nextIdx = pool.length ? pool[Math.floor(Math.random() * pool.length)] : queueIndex;
    } else if (nextIdx >= queue.length) {
      if (repeatMode === 'all') {
        nextIdx = 0;
      } else {
        set({ playbackStatus: 'paused' });
        return;
      }
    }

    const nextTrackItem = queue[nextIdx];
    if (nextTrackItem) {
      get().setTrack(nextTrackItem);
    }
  },

  prevTrack: () => {
    const { queue, queueIndex, currentTime } = get();
    if (queue.length === 0) return;

    if (currentTime > 3) {
      set({ currentTime: 0 });
      return;
    }

    let prevIdx = queueIndex - 1;
    if (prevIdx < 0) {
      prevIdx = queue.length - 1;
    }

    const prevTrackItem = queue[prevIdx];
    if (prevTrackItem) {
      get().setTrack(prevTrackItem);
    }
  },

  seek: (seconds) => {
    const clamped = Math.max(0, seconds);
    registeredEngineControls?.seek(clamped);
    set({ currentTime: clamped });
  },

  setVolume: (vol) => {
    const clamped = Math.max(0, Math.min(1, vol));
    try {
      localStorage.setItem(STORAGE_VOLUME, String(clamped));
    } catch {}
    set({ volume: clamped, isMuted: clamped === 0 });
    saveMuted(clamped === 0);
    emitMusicSyncDirty('volume');
  },

  toggleMute: () => {
    set(state => {
      const next = !state.isMuted;
      saveMuted(next);
      return { isMuted: next };
    });
  },

  setPlaybackRate: (rate) => {
    const clamped = Math.min(2, Math.max(0.25, rate));
    try {
      localStorage.setItem(STORAGE_RATE, String(clamped));
    } catch {}
    set({ playbackRate: clamped });
    emitMusicSyncDirty('playbackRate');
  },

  toggleShuffle: () => {
    set(state => ({ shuffle: !state.shuffle }));
  },

  cycleRepeat: () => {
    set(state => {
      if (state.repeatMode === 'off') return { repeatMode: 'all' };
      if (state.repeatMode === 'all') return { repeatMode: 'one' };
      return { repeatMode: 'off' };
    });
  },

  setImmersiveTab: (tab) => set({ immersiveTab: tab }),

  setShowLyrics: (show) => set({ showLyrics: show, showQueue: false, ...(show ? { immersiveTab: 'lyrics' } : {}) }),
  toggleLyrics: () => {
    const next = !get().showLyrics;
    set({ showLyrics: next, showQueue: false, ...(next ? { immersiveTab: 'lyrics' } : {}) });
  },

  setShowQueue: (show) => {
    const state = get();
    if (state.showLyrics) {
      set({ immersiveTab: show ? 'queue' : 'lyrics', showQueue: false });
    } else {
      set({ showQueue: show });
    }
  },
  toggleQueue: () => {
    const state = get();
    if (state.showLyrics) {
      set({ 
        immersiveTab: state.immersiveTab === 'queue' ? 'lyrics' : 'queue',
        showQueue: false 
      });
    } else {
      set({ showQueue: !state.showQueue });
    }
  },

  toggleLike: (trackId) => {
    set(state => {
      const exists = state.likedTrackIds.includes(trackId);
      const updated = exists
        ? state.likedTrackIds.filter(id => id !== trackId)
        : [...state.likedTrackIds, trackId];
      try {
        localStorage.setItem(STORAGE_LIKES, JSON.stringify(updated));
      } catch {}
      return { likedTrackIds: updated };
    });
    emitMusicSyncDirty('likes');
  },

  isLiked: (trackId) => {
    return get().likedTrackIds.includes(trackId);
  },

  addToQueue: (track, playNext = false) => {
    set(state => {
      if (playNext && state.currentTrack) {
        const nextQueue = [...state.queue];
        nextQueue.splice(state.queueIndex + 1, 0, track);
        return { queue: nextQueue };
      }
      return { queue: [...state.queue, track] };
    });
  },

  appendToQueue: (tracks) => {
    const { queue, currentTrack, queueIndex } = get();
    const have = new Set(queue.map(t => t.id));
    const fresh = tracks.filter(t => !have.has(t.id));
    if (!fresh.length) return 0;
    const next = [...queue, ...fresh];
    set({ queue: next });
    saveSession(currentTrack, next, queueIndex);
    return fresh.length;
  },

  syncPartyQueue: (incomingQueue, incomingIndex) => {
    if (!Array.isArray(incomingQueue) || incomingQueue.length === 0) return;
    const state = get();
    const clampedIdx = Math.max(0, Math.min(incomingQueue.length - 1, incomingIndex));
    const fixedQueue = incomingQueue.map(fixTrackArt);
    const sameIds =
      state.queue.length === fixedQueue.length &&
      state.queueIndex === clampedIdx &&
      state.queue.every((t, i) => t.id === fixedQueue[i].id);
    if (sameIds) return;
    set({ queue: fixedQueue, queueIndex: clampedIdx });
    saveSession(state.currentTrack, fixedQueue, clampedIdx);
  },

  setAutoplayRadio: (on) => {
    try { localStorage.setItem(STORAGE_AUTOPLAY, on ? '1' : '0'); } catch {}
    set({ autoplayRadio: on });
    emitMusicSyncDirty('autoplayRadio');
  },

  setCrossfade: (on) => {
    try { localStorage.setItem(STORAGE_CROSSFADE, on ? '1' : '0'); } catch {}
    set({ crossfade: on });
    emitMusicSyncDirty('crossfade');
  },

  setSleepTimer: (mode, minutes) => {
    if (mode === 'time' && minutes && minutes > 0) {
      set({ sleepTimerMode: 'time', sleepTimerEndsAt: Date.now() + minutes * 60_000, sleepTimerMinutes: minutes });
    } else if (mode === 'trackEnd') {
      set({ sleepTimerMode: 'trackEnd', sleepTimerEndsAt: null, sleepTimerMinutes: null });
    } else {
      set({ sleepTimerMode: 'off', sleepTimerEndsAt: null, sleepTimerMinutes: null });
    }
  },

  removeFromQueue: (index) => {
    set(state => {
      const nextQueue = state.queue.filter((_, idx) => idx !== index);
      const nextIdx = index < state.queueIndex ? state.queueIndex - 1 : state.queueIndex;
      return { queue: nextQueue, queueIndex: Math.max(0, nextIdx) };
    });
  },

  clearQueue: () => {
    const { currentTrack } = get();
    set({ queue: currentTrack ? [currentTrack] : [], queueIndex: 0 });
  },

  setPlaybackStatus: (status) => set({ playbackStatus: status }),
  setTime: (currentTime, duration) => {
    if (duration !== undefined && duration > 0) {
      set({ currentTime, duration });
    } else {
      set({ currentTime });
    }
  },

  setLyrics: (lyrics) => set({ activeLyrics: lyrics, isLoadingLyrics: false }),
  setIsLoadingLyrics: (loading) => set({ isLoadingLyrics: loading }),
  setExtensionConnected: (connected) => set({ extensionConnected: connected }),
  setAudioQuality: (quality) => {
    try { localStorage.setItem(STORAGE_QUALITY, quality); } catch {}
    set({ audioQuality: quality });
    emitMusicSyncDirty('audioQuality');
  },
  setActiveStreamInfo: (info) => set({ activeStreamInfo: info }),
}));

export const replaceMusicSyncData = (data: {
  likedTrackIds?: string[];
  recentlyPlayed?: MusicTrack[];
  audioQuality?: 'auto' | 'high' | 'lossless';
  autoplayRadio?: boolean;
  crossfade?: boolean;
  playbackRate?: number;
  volume?: number;
}) => {
  const patch: Partial<MusicPlayerState> = {};
  if (Array.isArray(data.likedTrackIds)) {
    const clean = data.likedTrackIds.slice(0, 500);
    try { localStorage.setItem(STORAGE_LIKES, JSON.stringify(clean)); } catch {}
    patch.likedTrackIds = clean;
  }
  if (Array.isArray(data.recentlyPlayed)) {
    const clean = data.recentlyPlayed.slice(0, 40).map(fixTrackArt);
    try { localStorage.setItem(STORAGE_RECENT, JSON.stringify(clean)); } catch {}
    patch.recentlyPlayed = clean;
  }
  if (data.audioQuality === 'auto' || data.audioQuality === 'high' || data.audioQuality === 'lossless') {
    try { localStorage.setItem(STORAGE_QUALITY, data.audioQuality); } catch {}
    patch.audioQuality = data.audioQuality;
  }
  if (typeof data.autoplayRadio === 'boolean') {
    try { localStorage.setItem(STORAGE_AUTOPLAY, data.autoplayRadio ? '1' : '0'); } catch {}
    patch.autoplayRadio = data.autoplayRadio;
  }
  if (typeof data.crossfade === 'boolean') {
    try { localStorage.setItem(STORAGE_CROSSFADE, data.crossfade ? '1' : '0'); } catch {}
    patch.crossfade = data.crossfade;
  }
  if (typeof data.playbackRate === 'number' && Number.isFinite(data.playbackRate)) {
    const clamped = Math.min(2, Math.max(0.25, data.playbackRate));
    try { localStorage.setItem(STORAGE_RATE, String(clamped)); } catch {}
    patch.playbackRate = clamped;
  }
  if (typeof data.volume === 'number' && Number.isFinite(data.volume)) {
    const clamped = Math.min(1, Math.max(0, data.volume));
    try { localStorage.setItem(STORAGE_VOLUME, String(clamped)); } catch {}
    patch.volume = clamped;
  }
  if (Object.keys(patch).length > 0) {
    useMusicPlayerStore.setState(patch);
  }
};
