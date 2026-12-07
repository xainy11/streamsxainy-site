import React, { useEffect, useRef, useState, Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { Home, LayoutGrid, Library, Search, User, Users, Film } from 'lucide-react';
import { useSessionStore } from './store/useSessionStore';
import './styles/tokens.css';
import { useMusicPlayerStore } from './store/useMusicPlayerStore';
import { MusicAudioEngine, isPrematureTrackEnd, isSilentUnlockSrc } from './player/AudioEngine';
import { resolveStreamUrl, resolveVideoId, resolveAlternateVideoId, getRadioTracks, prefetchStreamUrl, getInnertube, invalidateStreamUrlCache } from './api/innertube';
import { tryHiresStream, prefetchHiresStream, invalidateHiresStreamCache } from './api/hiresStream';
import type { MusicTrack } from './types';
import { extensionBridge } from './extension/bridge';
import { Sidebar } from './components/Sidebar';
import { PlayerChrome } from './components/PlayerChrome';
import { QueueDrawer } from './components/QueueDrawer';
import { ExtensionBanner } from './components/ExtensionBanner';
import { ImmersivePlayerOverlay } from './components/ImmersivePlayerOverlay';
import { replayRecorder } from './api/replay';
import { fetchLyrics } from './api/lyrics';
import { getResilientAudioFallback } from './api/fallbackAudio';
import { getAudiusAudioStream, invalidateAudiusStreamCache } from './api/audiusStream';
import { resolveSoundCloudStream, prefetchSoundCloudStream, invalidateSoundCloudStream } from './api/soundcloud';
import { ARTWORK_PLACEHOLDER } from './api/ytmParse';
import {
  listenTogetherClient,
  compactTrackForParty,
  compactQueueForParty,
  decideGuestControlAction,
  decideGuestStateSyncAction,
} from './api/listenTogether';
import { useListenTogetherStore } from './store/useListenTogetherStore';
import { LivePartyHud } from './components/LivePartyHud';

// Keep home feed static for 0ms initial render
import { BrowseRoute } from './routes/BrowseRoute';

// Code-split secondary routes for lightweight initial bundle
const PlaylistsRoute = lazy(() => import('./routes/PlaylistsRoute').then(m => ({ default: m.PlaylistsRoute })));
const NewRoute = lazy(() => import('./routes/NewRoute').then(m => ({ default: m.NewRoute })));
const SearchRoute = lazy(() => import('./routes/SearchRoute').then(m => ({ default: m.SearchRoute })));
const AlbumRoute = lazy(() => import('./routes/AlbumRoute').then(m => ({ default: m.AlbumRoute })));
const ArtistRoute = lazy(() => import('./routes/ArtistRoute').then(m => ({ default: m.ArtistRoute })));
const SoundCloudArtistRoute = lazy(() => import('./routes/SoundCloudArtistRoute').then(m => ({ default: m.SoundCloudArtistRoute })));
const PlaylistRoute = lazy(() => import('./routes/PlaylistRoute').then(m => ({ default: m.PlaylistRoute })));
const RadioRoute = lazy(() => import('./routes/RadioRoute').then(m => ({ default: m.RadioRoute })));
const LibraryRoute = lazy(() => import('./routes/LibraryRoute').then(m => ({ default: m.LibraryRoute })));
const ReplayRoute = lazy(() => import('./routes/ReplayRoute').then(m => ({ default: m.ReplayRoute })));
const SettingsRoute = lazy(() => import('./routes/SettingsRoute').then(m => ({ default: m.SettingsRoute })));
const DebugInspectorRoute = lazy(() => import('./routes/DebugInspectorRoute').then(m => ({ default: m.DebugInspectorRoute })));
const SpotifyRoute = lazy(() => import('./routes/SpotifyRoute').then(m => ({ default: m.SpotifyRoute })));
const SpotifyPlaylistRoute = lazy(() => import('./routes/SpotifyPlaylistRoute').then(m => ({ default: m.SpotifyPlaylistRoute })));

// Lazy-load secondary overlay modals
const ListenTogetherModal = lazy(() => import('./components/ListenTogetherModal').then(m => ({ default: m.ListenTogetherModal })));

const YouTubeAccountModal = lazy(() => import('./components/YouTubeAccountModal').then(m => ({ default: m.YouTubeAccountModal })));

// --- Crossfade / gapless helpers -------------------------------------------

interface QuickStream { url: string; isDash: boolean }
const quickStreamCache = new Map<string, { p: Promise<QuickStream | null>; at: number }>();
const QUICK_STREAM_TTL = 10 * 60 * 1000;

/**
 * Fast stream resolution for the crossfade channel — mirrors the main
 * loadAndPlay chain (SoundCloud -> InnerTube -> Audius -> audioUrl) but skips
 * slow paths (hi-res lookup, YouTube iframe, resilient fallback).
 */
function resolveQuickStream(track: MusicTrack): Promise<QuickStream | null> {
  const hit = quickStreamCache.get(track.id);
  if (hit && Date.now() - hit.at < QUICK_STREAM_TTL) return hit.p;
  const p = (async (): Promise<QuickStream | null> => {
    try {
      if (track.source === 'soundcloud' || track.soundcloudUrl) {
        const sc = await resolveSoundCloudStream(track);
        return { url: sc.streamUrl, isDash: sc.isHls };
      }
      const r = await resolveStreamUrl(track);
      if (r?.url && (r.url.startsWith('http') || r.url.startsWith('blob:'))) {
        return { url: r.url, isDash: !!r.isDash };
      }
    } catch {}
    try {
      const u = await getAudiusAudioStream(track.title, track.artist);
      if (u) return { url: u, isDash: false };
    } catch {}
    if (track.audioUrl && (track.audioUrl.startsWith('http') || track.audioUrl.startsWith('blob:'))) {
      return { url: track.audioUrl, isDash: false };
    }
    return null;
  })();
  quickStreamCache.set(track.id, { p, at: Date.now() });
  if (quickStreamCache.size > 200) {
    quickStreamCache.delete(quickStreamCache.keys().next().value!);
  }
  return p;
}

/** Prefetches stream URLs for the next two queued tracks (existing behavior). */
function prefetchUpcomingStreams() {
  const st = useMusicPlayerStore.getState();
  for (let i = 1; i <= 2; i++) {
    const upcoming = st.queue[st.queueIndex + i];
    if (!upcoming) continue;
    if (upcoming.source === 'soundcloud' || upcoming.soundcloudUrl) {
      prefetchSoundCloudStream(upcoming);
    } else {
      prefetchStreamUrl(upcoming);
      if (st.audioQuality === 'lossless' && !upcoming.isLive) prefetchHiresStream(upcoming);
    }
  }
}

const RouteLoadingSkeleton = () => (
  <div className="space-y-6 animate-pulse max-w-7xl mx-auto py-4">
    <div className="h-8 w-44 bg-white/10 rounded-lg" />
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="aspect-square bg-white/5 rounded-xl" />
      ))}
    </div>
  </div>
);

export const MusicModule: React.FC = () => {
  const location = useLocation();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const engineRef = useRef<MusicAudioEngine | null>(null);

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const isListenTogetherOpen = useListenTogetherStore(state => state.isModalOpen);
  const partyJoinCode = useListenTogetherStore(state => state.prefillJoinCode);
  const partyCode = useListenTogetherStore(state => state.activeCode);
  const partyMembersCount = useListenTogetherStore(state => state.members.length);
  const openListenTogetherModal = useListenTogetherStore(state => state.openModal);
  const closeListenTogetherModal = useListenTogetherStore(state => state.closeModal);
  const [searchParams, setSearchParams] = useSearchParams();
  const [isYtLinkOpen, setIsYtLinkOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  // Store bindings
  const currentTrack = useMusicPlayerStore(state => state.currentTrack);
  const playbackStatus = useMusicPlayerStore(state => state.playbackStatus);
  const volume = useMusicPlayerStore(state => state.volume);
  const isMuted = useMusicPlayerStore(state => state.isMuted);
  const playbackRate = useMusicPlayerStore(state => state.playbackRate);
  const trackPlayNonce = useMusicPlayerStore(state => state.trackPlayNonce);
  const currentTime = useMusicPlayerStore(state => state.currentTime);
  const duration = useMusicPlayerStore(state => state.duration);
  const showLyrics = useMusicPlayerStore(state => state.showLyrics);
  
  const setTime = useMusicPlayerStore(state => state.setTime);
  const setPlaybackStatus = useMusicPlayerStore(state => state.setPlaybackStatus);
  const nextTrack = useMusicPlayerStore(state => state.nextTrack);
  const prevTrack = useMusicPlayerStore(state => state.prevTrack);
  const togglePlayPause = useMusicPlayerStore(state => state.togglePlayPause);
  const setExtensionConnected = useMusicPlayerStore(state => state.setExtensionConnected);
  const sleepTimerMode = useMusicPlayerStore(state => state.sleepTimerMode);
  const sleepTimerEndsAt = useMusicPlayerStore(state => state.sleepTimerEndsAt);
  const errorStreakRef = useRef(0);
  const activeChannel = useSessionStore(state => state.activeChannel);

  // Mid-song playback resilience: tracks stream source health, stall timers, and resume position
  type StreamSourceTier = 'hires' | 'innertube' | 'youtube' | 'audius' | 'soundcloud' | 'fallback';
  const [recoveryNonce, setRecoveryNonce] = useState(0);
  const recoveryResumeRef = useRef<{ trackId: string; seekSec: number } | null>(null);
  const isRecoveringRef = useRef(false);
  const resolvedYtIdRef = useRef<{ trackId: string; youtubeId: string } | null>(null);
  const lastEndedStampRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const playbackHealthRef = useRef<{
    trackKey: string;
    activeTier: StreamSourceTier | null;
    failedTiers: Set<StreamSourceTier>;
    recoveryCount: number;
    lastTime: number;
    lastProgressAt: number;
    nudgedForCurrentStall: boolean;
  }>({
    trackKey: '',
    activeTier: null,
    failedTiers: new Set(),
    recoveryCount: 0,
    lastTime: 0,
    lastProgressAt: Date.now(),
    nudgedForCurrentStall: false,
  });

  const recoverCurrentTrackPlayback = (reason: string, overridePositionSec?: number): boolean => {
    const st = useMusicPlayerStore.getState();
    const track = st.currentTrack;
    if (!track || track.isLive) return false;
    // Guests in a Listen Together party follow host state rather than independently hopping sources mid-song unless stream failed
    const health = playbackHealthRef.current;
    if (health.recoveryCount >= 2 || isRecoveringRef.current) return false;

    let curPos = typeof overridePositionSec === 'number'
      ? overridePositionSec
      : (engineRef.current?.getCurrentTime() ?? st.currentTime);

    // Party guests resume straight to the live host playhead instead of stale pre-stall time
    if (
      listenTogetherClient.currentPartyCode &&
      !listenTogetherClient.isCurrentHost &&
      lastRemoteRef.current?.trackId === track.id
    ) {
      curPos = listenTogetherClient.computePlayheadMs(
        lastRemoteRef.current.positionMs,
        lastRemoteRef.current.anchorMs,
        lastRemoteRef.current.isPlaying
      ) / 1000;
    }

    health.recoveryCount += 1;
    health.nudgedForCurrentStall = false;
    health.lastProgressAt = Date.now();

    const failedTier = health.activeTier;
    if (failedTier && failedTier !== 'soundcloud') {
      health.failedTiers.add(failedTier);
    }

    // Evict stale cached URLs so failover grabs a fresh working stream
    if (failedTier === 'hires') invalidateHiresStreamCache(track.title, track.artist);
    else if (failedTier === 'innertube') invalidateStreamUrlCache(track);
    else if (failedTier === 'audius') invalidateAudiusStreamCache(track.title, track.artist);
    else if (failedTier === 'soundcloud') invalidateSoundCloudStream(track.id);
    else {
      invalidateHiresStreamCache(track.title, track.artist);
      invalidateStreamUrlCache(track);
    }

    recoveryResumeRef.current = {
      trackId: track.id,
      seekSec: Math.max(0, Number.isFinite(curPos) ? curPos : 0),
    };
    isRecoveringRef.current = true;
    console.warn(`[playback] Recovering "${track.title}" at ${Math.round(curPos)}s (${reason}; tier=${failedTier || 'unknown'})`);
    setRecoveryNonce(n => n + 1);
    return true;
  };

  // --- Endless playback: when the queue runs low, queue songs YouTube Music thinks fit next ---
  const radioSeeds = useRef<Set<string>>(new Set());

  const extendQueueWithRadio = async (track: MusicTrack | null): Promise<number> => {
    // Guests in a Listen Together party follow host's queue rather than branching locally
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return 0;
    const seed = track?.youtubeId;
    if (!seed || track?.isLive || !useMusicPlayerStore.getState().autoplayRadio) return 0;
    if (radioSeeds.current.has(seed)) return 0; // already asked for this song's radio
    radioSeeds.current.add(seed);
    try {
      const more = await getRadioTracks(seed);
      return useMusicPlayerStore.getState().appendToQueue(more);
    } catch (e) {
      console.debug('[radio] could not load similar songs:', e);
      return 0;
    }
  };

  /** Next song; if the queue is exhausted, first pull in similar songs so music keeps going. */
  const advance = async () => {
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const st = useMusicPlayerStore.getState();
    if (st.queueIndex >= st.queue.length - 1 && st.repeatMode !== 'all' && !st.shuffle) {
      await extendQueueWithRadio(st.currentTrack);
    }
    useMusicPlayerStore.getState().nextTrack();
  };

  /** Natural track end: guard against truncated HTTP streams ending early, then sleep timer / repeat-one / advance. */
  const handleTrackEnded = () => {
    const st = useMusicPlayerStore.getState();
    const cur = st.currentTrack;
    if (!cur) return;

    const endedKey = `${cur.id}:${st.trackPlayNonce}`;
    const now = Date.now();
    if (lastEndedStampRef.current.key === endedKey && now - lastEndedStampRef.current.at < 1500) {
      return; // Deduplicate dual slot / engine ended fires
    }
    lastEndedStampRef.current = { key: endedKey, at: now };

    const expectedDur = Math.max(st.duration || 0, cur.duration || 0);
    const stoppedAt = engineRef.current?.getCurrentTime() ?? st.currentTime;
    if (
      !cur.isLive &&
      isPrematureTrackEnd(
        stoppedAt,
        expectedDur,
        playbackHealthRef.current.recoveryCount,
        st.activeStreamInfo?.label
      )
    ) {
      if (recoverCurrentTrackPlayback('premature-end', stoppedAt)) {
        return;
      }
    }

    // Guests in a Listen Together party never advance ahead of the host or run local repeat/radio loops.
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) {
      st.pause();
      listenTogetherClient.requestStateSync();
      return;
    }

    if (st.sleepTimerMode === 'trackEnd') {
      st.setSleepTimer('off');
      st.pause();
      return;
    }
    if (st.repeatMode === 'one') {
      engineRef.current?.seek(0);
      engineRef.current?.play().catch(() => {});
    } else {
      void advance();
    }
  };

  // Broken artwork safety net: any cover/avatar image that fails to load is
  // swapped for the placeholder tile instead of showing a broken-image icon.
  useEffect(() => {
    const ART_HOST_RE = /googleusercontent\.com|ggpht\.com|ytimg\.com|mzstatic\.com|sndcdn\.com|images\.unsplash\.com|i\.scdn\.co|audius\.co/i;

    /** Dedup: the same cover/avatar URL repeats across rows — share one fetch result */
    const fallbackCache = new Map<string, Promise<string | null>>();
    /** Circuit breaker: when YouTube's CDN starts 429ing, stop hammering it —
     *  every fallback attempt is another request against an already-throttled host. */
    let artworkBlackoutUntil = 0;
    let consecutiveFailures = 0;
    /** Hosts that never send CORS headers — fetch() can never succeed, skip straight to proxy */
    const NO_CORS_HOST_RE = /(^|\.)(i\.ytimg\.com|i\.ggpht\.com)$/i;

    const resolveFallbackUrl = (src: string): Promise<string | null> => {
      if (Date.now() < artworkBlackoutUntil) return Promise.resolve(null);
      let p = fallbackCache.get(src);
      if (!p) {
        p = (async () => {
          const toObjectUrl = async (res: Response) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return URL.createObjectURL(await res.blob());
          };
          const canCorsFetch = !NO_CORS_HOST_RE.test(src);
          try {
            if (canCorsFetch) return await toObjectUrl(await fetch(src));
          } catch {}
          try {
            return await toObjectUrl(await extensionBridge.proxyFetch(src));
          } catch {}
          try {
            if (canCorsFetch) {
              const busted = src + (src.includes('?') ? '&' : '?') + 'cb=' + Date.now();
              const res = await fetch(busted);
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              return URL.createObjectURL(await res.blob());
            }
          } catch {}
          return null;
        })();
        fallbackCache.set(src, p);
      }
      return p.then(url => {
        if (url) consecutiveFailures = 0;
        else if (++consecutiveFailures >= 10) {
          consecutiveFailures = 0;
          artworkBlackoutUntil = Date.now() + 90_000;
          console.warn('[artwork] CDN rate-limited — pausing cover retries for 90s');
        }
        return url;
      });
    };

    /** Last resort before the placeholder: fetch the bytes ourselves (bypasses image-dest blockers), then via the extension (bypasses page-context blockers entirely) */
    const tryBlobFallback = async (img: HTMLImageElement, src: string) => {
      const stillWanted = () => (img.currentSrc || img.src) === src;
      const url = await resolveFallbackUrl(src);
      if (url && stillWanted()) {
        img.src = url;
        return;
      }
      if (!url) console.warn('[artwork] failed to load, using placeholder:', src);
      img.dataset.artDone = '1';
      img.src = ARTWORK_PLACEHOLDER;
    };

    const onImgError = (e: Event) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (img.dataset.artDone === '1') return;

      // Empty/missing src (old persisted data) — nothing to probe, go straight to placeholder
      const rawSrc = img.getAttribute('src') || '';
      if (!rawSrc || rawSrc.startsWith('data:')) {
        if (rawSrc.startsWith('data:')) return;
        img.dataset.artDone = '1';
        img.src = ARTWORK_PLACEHOLDER;
        return;
      }

      const src = img.currentSrc || img.src || '';
      if (!ART_HOST_RE.test(src)) return;

      // First failure might be a spurious abort (lazy load cancelled mid-flight).
      // Probe the URL once: if it loads, retry the <img>; if it truly fails, use the placeholder.
      if (img.dataset.artRetried !== '1') {
        img.dataset.artRetried = '1';
        const probe = new Image();
        probe.onload = () => { img.src = src; };
        probe.onerror = () => {
          // One more delayed retry — refresh bursts can cause transient failures
          if (img.dataset.artRetried2 !== '1') {
            img.dataset.artRetried2 = '1';
            setTimeout(() => { img.src = src; }, 800);
            return;
          }
          void tryBlobFallback(img, src);
        };
        probe.src = src;
        return;
      }

      void tryBlobFallback(img, src);
    };
    document.addEventListener('error', onImgError, true);
    return () => document.removeEventListener('error', onImgError, true);
  }, []);

  // 1. Initialize Audio Engine with HTMLAudioElement and callbacks
  useEffect(() => {
    if (!audioRef.current) return;

    const engine = new MusicAudioEngine(audioRef.current, {
      onTimeUpdate: (currentTime, duration) => {
        setTime(currentTime, duration);
        replayRecorder.onPlayTick();
        if (Math.abs(currentTime - playbackHealthRef.current.lastTime) >= 0.15) {
          playbackHealthRef.current.lastTime = currentTime;
          playbackHealthRef.current.lastProgressAt = Date.now();
          playbackHealthRef.current.nudgedForCurrentStall = false;
        }
        // Crossfade: ease into silence over the last ~1.4s so the transition isn't a hard cut
        // Guard against partial/transient metadata durations muting the middle of a song
        if (duration && duration >= 15 && currentTime >= 5) {
          const remaining = duration - currentTime;
          const xfActive = engine.hasPendingNext() || engine.isCrossfadeLive();
          if (!xfActive && remaining > 0.05 && remaining <= 1.4) {
            engine.startFadeOut(Math.min(1400, remaining * 1000));
          } else if (remaining > 1.4 && engine.isFaded()) {
            // Seeked back out of the fade zone (or repeat-one restarted) — restore gain
            engine.startFadeIn(300);
          }
        } else if (engine.isFaded()) {
          engine.startFadeIn(200);
        }
      },
      onStatusChange: (status) => {
        setPlaybackStatus(status);
        if (status === 'playing') {
          engine.startFadeIn(900);
          playbackHealthRef.current.lastProgressAt = Date.now();
          playbackHealthRef.current.nudgedForCurrentStall = false;
          useListenTogetherStore.getState().setAutoplayBlocked(false);
        } else if (status === 'error') {
          const curTime = engine.getCurrentTime();
          if (curTime > 3 && recoverCurrentTrackPlayback('engine-error', curTime)) {
            return;
          }
        }
        if (listenTogetherClient.currentPartyCode) {
          listenTogetherClient.updatePresenceStatus(
            status === 'playing' ? 'playing' : status === 'loading' ? 'buffering' : 'paused'
          );
        }
      },
      onYouTubeError: (code) => {
        console.warn('Mid-song YouTube playback error:', code);
        const curTime = engine.getCurrentTime();
        if (!recoverCurrentTrackPlayback(`yt-error-${code ?? 'unknown'}`, curTime)) {
          setPlaybackStatus('error');
        }
      },
      onAutoplayBlocked: () => {
        if (listenTogetherClient.currentPartyCode) {
          useListenTogetherStore.getState().setAutoplayBlocked(true);
        }
      },
      onEnded: () => {
        replayRecorder.onTrackEnd(true);
        handleTrackEnded();
      },
    });
    engineRef.current = engine;

    // Apply stored volume, mute & playback speed
    engine.setVolume(volume);
    engine.setMuted(isMuted);
    engine.setPlaybackRate(playbackRate);

    // Audio event listeners for HTML5 mode
    const audio = audioRef.current;

    const isUnlockPulse = () => isSilentUnlockSrc(audio.currentSrc || audio.src);

    const handleTimeUpdate = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio)) {
        const d = !isNaN(audio.duration) ? audio.duration : undefined;
        setTime(audio.currentTime, d);
        if (Math.abs(audio.currentTime - playbackHealthRef.current.lastTime) >= 0.15) {
          playbackHealthRef.current.lastTime = audio.currentTime;
          playbackHealthRef.current.lastProgressAt = Date.now();
          playbackHealthRef.current.nudgedForCurrentStall = false;
        }
      }
    };

    const handleLoadedMetadata = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio) && !isNaN(audio.duration) && audio.duration > 0) {
        setTime(audio.currentTime, audio.duration);
      }
    };

    const handlePlaying = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio)) {
        setPlaybackStatus('playing');
        engine.startFadeIn(900);
        playbackHealthRef.current.lastProgressAt = Date.now();
        playbackHealthRef.current.nudgedForCurrentStall = false;
      }
    };

    const handlePause = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio)) {
        // Ignore transient pauses caused by loading/switching src or natural track end
        if (audio.readyState === 0 || audio.ended || isRecoveringRef.current) return;
        const stStatus = useMusicPlayerStore.getState().playbackStatus;
        if (stStatus === 'loading') return;
        setPlaybackStatus('paused');
      }
    };

    const handleEnded = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio)) {
        replayRecorder.onTrackEnd(true);
        handleTrackEnded();
      }
    };

    const handleStalled = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio) && !audio.paused && !audio.ended) {
        void engine.resumeAudioContext();
      }
    };

    const handleError = () => {
      if (isUnlockPulse()) return;
      if (engine.activeMode === 'html5' && engine.isActiveElement(audio)) {
        console.warn('Audio playback error on HTML5 element', audio.error);
        const curTime = audio.currentTime || useMusicPlayerStore.getState().currentTime;
        if (!recoverCurrentTrackPlayback('html5-error', curTime)) {
          setPlaybackStatus('error');
        }
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('stalled', handleStalled);
    audio.addEventListener('waiting', handleStalled);
    audio.addEventListener('error', handleError);

    // Extension bridge detection listener
    const unsubExt = extensionBridge.subscribe(status => {
      setExtensionConnected(status.available);
    });

    // Cleanup: Ensure navigating away from /music destroys Web Audio graph & pauses audio!
    return () => {
      unsubExt();
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('stalled', handleStalled);
      audio.removeEventListener('waiting', handleStalled);
      audio.removeEventListener('error', handleError);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  /**
   * Resolves the next queue track's stream and primes the engine's secondary
   * channel so the crossfade can start with ~0ms gap. Only runs when shuffle
   * is off (shuffle picks randomly at advance time) and the queue actually
   * continues — repeat-one, track-end sleep timer, live tracks and queue-end
   * radio extension are all excluded.
   */
  const armCrossfadeChannel = () => {
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const engine = engineRef.current;
    const st = useMusicPlayerStore.getState();
    if (!engine || !st.crossfade || st.shuffle) return;
    if (engine.activeMode !== 'html5' || engine.isCrossfadeLive() || engine.hasPendingNext()) return;
    const cur = st.currentTrack;
    if (!cur || cur.isLive) return;
    if (st.repeatMode === 'one' || st.sleepTimerMode === 'trackEnd') return;
    // Queue ending -> advance() extends with radio picks we can't predict
    if (st.queueIndex >= st.queue.length - 1 && st.repeatMode !== 'all') return;
    let idx = st.queueIndex + 1;
    if (idx >= st.queue.length) idx = 0; // repeat-all wrap
    const nxt = st.queue[idx];
    if (!nxt || nxt.id === cur.id || nxt.isLive) return;
    void resolveQuickStream(nxt).then(res => {
      const e = engineRef.current;
      const now = useMusicPlayerStore.getState();
      if (!res || !e || e.isCrossfadeLive() || e.hasPendingNext()) return;
      if (now.currentTrack?.id !== cur.id || now.playbackStatus === 'paused') return;
      e.armNextTrack(nxt.id, res.url, res.isDash);
    }).catch(() => {});
  };

  // 2. Respond to track changes & stream resolution (plus seamless mid-song failover)
  useEffect(() => {
    if (!currentTrack || !engineRef.current) return;
    if (playbackStatus === 'idle' && trackPlayNonce === 0) return;

    const currentKey = `${currentTrack.id}:${trackPlayNonce}`;
    if (playbackHealthRef.current.trackKey !== currentKey) {
      playbackHealthRef.current = {
        trackKey: currentKey,
        activeTier: null,
        failedTiers: new Set(),
        recoveryCount: 0,
        lastTime: 0,
        lastProgressAt: Date.now(),
        nudgedForCurrentStall: false,
      };
      isRecoveringRef.current = false;
    }

    let isCancelled = false;

    const applyRecoverySeekIfNeeded = () => {
      const pending = recoveryResumeRef.current;
      if (pending && pending.trackId === currentTrack.id) {
        recoveryResumeRef.current = null;
        if (pending.seekSec > 1 && engineRef.current) {
          const trySeek = () => {
            if (!engineRef.current || isCancelled) return;
            const d = engineRef.current.getDuration();
            if (!d || pending.seekSec < d - 2) {
              engineRef.current.seek(pending.seekSec);
              useMusicPlayerStore.getState().seek(pending.seekSec);
            }
          };
          trySeek();
          window.setTimeout(trySeek, 450);
        }
      }
      isRecoveringRef.current = false;
    };

    const loadAndPlay = async () => {
      try {
        // If the crossfade channel already promoted this track, playback is
        // running — skip the whole resolve/load cycle and just do bookkeeping.
        const promotedId = engineRef.current?.consumePromotedTrackId();
        const wasPromoted = !!promotedId && promotedId === currentTrack.id;
        if (wasPromoted) {
          isRecoveringRef.current = false;
          replayRecorder.onTrackStart(currentTrack);
          useMusicPlayerStore.getState().setPlaybackStatus('playing');
          engineRef.current?.syncMediaSession(currentTrack, togglePlayPause, togglePlayPause, nextTrack, prevTrack);
          extensionBridge.updateDiscordRpc({
            title: currentTrack.title,
            artist: currentTrack.artist,
            duration: currentTrack.duration,
            artwork: currentTrack.artwork,
            album: currentTrack.album || undefined,
            source: useMusicPlayerStore.getState().activeStreamInfo?.label,
          });
          prefetchUpcomingStreams();
          return;
        }

        const failedTiers = playbackHealthRef.current.failedTiers;
        setPlaybackStatus('loading');
        useMusicPlayerStore.getState().setActiveStreamInfo(null);
        replayRecorder.onTrackStart(currentTrack);

        // Pre-fetch lyrics in background so full-screen lyrics are instant
        if (!currentTrack.isLive && currentTrack.artist && currentTrack.title) {
          fetchLyrics(currentTrack.artist, currentTrack.title, currentTrack.duration, currentTrack.youtubeId).then(lyrics => {
            if (!isCancelled && lyrics) {
              useMusicPlayerStore.getState().setLyrics(lyrics);
              useMusicPlayerStore.getState().setIsLoadingLyrics(false);
            }
          }).catch(() => {});
        }

        // Apply host play/pause/seek state cleanly on party guests without a spurious play->pause flash
        const finishLoadedPlayback = (tier: StreamSourceTier, skipSetPlaying = false) => {
          playbackHealthRef.current.activeTier = tier;
          playbackHealthRef.current.lastProgressAt = Date.now();
          applyRecoverySeekIfNeeded();

          const isGuest = !!listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost;
          const pending = pendingRemoteRef.current;
          if (isGuest && pending && pending.trackId === currentTrack.id) {
            pendingRemoteRef.current = null;
            const posSec = listenTogetherClient.computePlayheadMs(
              pending.positionMs,
              pending.anchorMs,
              pending.isPlaying
            ) / 1000;
            if (posSec > 0.5) {
              lastGuestSyncSeekAtRef.current = Date.now();
              engineRef.current?.seek(posSec);
              useMusicPlayerStore.getState().seek(posSec);
            }
            if (!pending.isPlaying) {
              engineRef.current?.pause();
              setPlaybackStatus('paused');
            } else if (!skipSetPlaying) {
              setPlaybackStatus('playing');
            }
          } else if (!skipSetPlaying) {
            setPlaybackStatus('playing');
          }

          if (currentTrack.youtubeId) {
            resolvedYtIdRef.current = { trackId: currentTrack.id, youtubeId: currentTrack.youtubeId };
          }

          engineRef.current?.syncMediaSession(currentTrack, togglePlayPause, togglePlayPause, nextTrack, prevTrack);
          extensionBridge.updateDiscordRpc({
            title: currentTrack.title,
            artist: currentTrack.artist,
            duration: currentTrack.duration,
            artwork: currentTrack.artwork,
            album: currentTrack.album || undefined,
            source: useMusicPlayerStore.getState().activeStreamInfo?.label,
          });

          // Proactively prefetch next two tracks for 0ms transitions
          prefetchUpcomingStreams();
          armCrossfadeChannel();
        };

        // 1. Live radio station with direct stream URL
        if (currentTrack.isLive && currentTrack.audioUrl) {
          if (engineRef.current) {
            await engineRef.current.loadStream(currentTrack.audioUrl, false, currentTrack.id);
            if (!isCancelled) {
              useMusicPlayerStore.getState().setActiveStreamInfo({ label: 'Live stream', isLossless: false });
              finishLoadedPlayback('fallback');
            }
          }
          return;
        }

        // 1b. SoundCloud imports: resolve the real SC stream first so exclusive
        //     tracks never get replaced by a same-named YouTube upload.
        if (currentTrack.source === 'soundcloud' || currentTrack.soundcloudUrl) {
          try {
            const sc = await resolveSoundCloudStream(currentTrack);
            if (engineRef.current) {
              await engineRef.current.loadStream(sc.streamUrl, sc.isHls, currentTrack.id);
              if (!isCancelled) {
                useMusicPlayerStore.getState().setActiveStreamInfo({
                  label: `SoundCloud${sc.isHls ? ' · HLS' : ''}`,
                  isLossless: false,
                });
                finishLoadedPlayback('soundcloud');
              }
              return;
            }
          } catch (scErr) {
            console.warn('SoundCloud stream failed:', scErr);
            const isPartyGuest = !!listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost;
            if (!isPartyGuest || !currentTrack.title || !currentTrack.artist) {
              if (!isCancelled) {
                isRecoveringRef.current = false;
                setPlaybackStatus('error');
              }
              return;
            }
          }
        }

        // 2. HI-RES: real FLAC / 320kbps from multi-source lossless resolver (Monochrome/Netease/Meting/Archive)
        //    Runs first on 'lossless', and also on 'high' when no desktop extension is installed
        //    so phones get scraper quality instead of dropping to 128kbps YouTube.
        const qualityPref = useMusicPlayerStore.getState().audioQuality;
        const hasExt = extensionBridge.getStatus().available;
        if (!failedTiers.has('hires')
            && (qualityPref === 'lossless' || (qualityPref === 'high' && !hasExt))
            && currentTrack.title && currentTrack.artist && !currentTrack.isLive) {
          const hiresTier = qualityPref === 'lossless' ? 'lossless' : 'high';
          try {
            const hires = await tryHiresStream(currentTrack.title, currentTrack.artist, currentTrack.duration, hiresTier);
            if (hires?.url && engineRef.current && !isCancelled) {
              await engineRef.current.loadStream(hires.url, false, currentTrack.id);
              if (!isCancelled) {
                const m = hires.meta;
                const isFlac = m.codec === 'flac' || m.container === 'flac';
                const flacLabel = isFlac
                  ? (m.sampleRate ? `FLAC ${m.bitDepth ? `${m.bitDepth}-bit/` : ''}${Math.round(m.sampleRate / 100) / 10}kHz` : 'FLAC')
                  : (m.quality || 'Hi-res audio');
                useMusicPlayerStore.getState().setActiveStreamInfo({
                  label: `${flacLabel}${m.provider ? ` · ${m.provider}` : ''}`,
                  isLossless: isFlac,
                });
                finishLoadedPlayback('hires');
                return;
              }
            }
          } catch (hiresErr) {
            console.warn('Hi-res stream unavailable, falling back:', hiresErr);
          }
        }
        if (isCancelled) return;

        // 3. Direct stream URL if available (companion extension OR /api/stream AAC proxy for mobile)
        if (!failedTiers.has('innertube')) {
          let streamUrl = '';
          let isDash = false;
          try {
            const resolved = await resolveStreamUrl(currentTrack);
            if (resolved?.url && typeof resolved.url === 'string' && (resolved.url.startsWith('http') || resolved.url.startsWith('blob:'))) {
              streamUrl = resolved.url;
              isDash = resolved.isDash || false;
            }
          } catch {}

          if (streamUrl && engineRef.current) {
            try {
              await engineRef.current.loadStream(streamUrl, isDash, currentTrack.id);
              if (!isCancelled) {
                useMusicPlayerStore.getState().setActiveStreamInfo({ label: 'YouTube', isLossless: false });
                finishLoadedPlayback('innertube');
                return;
              }
            } catch (directErr) {
              console.warn('Direct InnerTube stream failed, trying next source:', directErr);
              invalidateStreamUrlCache(currentTrack);
            }
          }
        }
        if (isCancelled) return;

        // 3b. Extensionless / mobile fallback via /api/hires-stream (HIGH quality CORS audio)
        //     when lossless wasn't selected and direct InnerTube failed
        if (!failedTiers.has('hires')
            && !extensionBridge.getStatus().available
            && qualityPref !== 'lossless'
            && currentTrack.title && currentTrack.artist && !currentTrack.isLive) {
          try {
            const hiresFallback = await tryHiresStream(currentTrack.title, currentTrack.artist, currentTrack.duration, 'high');
            if (hiresFallback?.url && engineRef.current && !isCancelled) {
              await engineRef.current.loadStream(hiresFallback.url, false, currentTrack.id);
              if (!isCancelled) {
                const m = hiresFallback.meta;
                useMusicPlayerStore.getState().setActiveStreamInfo({
                  label: `${m.quality || 'High'}${m.provider ? ` · ${m.provider}` : ''}`,
                  isLossless: false,
                });
                finishLoadedPlayback('hires');
                return;
              }
            }
          } catch {}
        }
        if (isCancelled) return;

        // 4. TERTIARY ENGINE: YouTube player fallback
        const tryYouTube = async (id: string): Promise<boolean> => {
          if (!engineRef.current) return false;
          resolvedYtIdRef.current = { trackId: currentTrack.id, youtubeId: id };
          const result = await engineRef.current.playYouTube(id);
          if (isCancelled || result === 'superseded') return true;
          if (result === 'playing') {
            useMusicPlayerStore.getState().setActiveStreamInfo({ label: 'YouTube', isLossless: false });
            finishLoadedPlayback('youtube');
            return true;
          }
          if (result === 'blocked') {
            setPlaybackStatus('paused');
            if (listenTogetherClient.currentPartyCode) {
              useListenTogetherStore.getState().setAutoplayBlocked(true);
            }
            finishLoadedPlayback('youtube', true);
            return true;
          }
          console.warn(`YouTube would not play ${id}; trying another source`);
          return false;
        };

        if (!failedTiers.has('youtube')) {
          let videoId = currentTrack.youtubeId;
          if (!videoId && (currentTrack.title || currentTrack.artist)) {
            try {
              videoId = (await resolveVideoId(currentTrack)) || undefined;
              if (videoId) resolvedYtIdRef.current = { trackId: currentTrack.id, youtubeId: videoId };
            } catch (e) {
              console.debug('Failed to resolve videoId:', e);
            }
          }
          if (isCancelled) return;

          if (videoId && (await tryYouTube(videoId))) return;
          if (isCancelled) return;

          // YouTube refused that upload (e.g. embedding disabled): try alternate upload
          if (videoId) {
            const altId = await resolveAlternateVideoId(currentTrack, videoId);
            if (isCancelled) return;
            if (altId && (await tryYouTube(altId))) return;
          }
        }
        if (isCancelled) return;

        // 5. QUATERNARY ENGINE: Audius Open Network 320kbps MP3 stream (unblocked)
        if (!failedTiers.has('audius') && currentTrack.title && currentTrack.artist) {
          try {
            const audiusStream = await getAudiusAudioStream(currentTrack.title, currentTrack.artist);
            if (audiusStream && engineRef.current) {
              await engineRef.current.loadStream(audiusStream, false, currentTrack.id);
              if (!isCancelled) {
                useMusicPlayerStore.getState().setActiveStreamInfo({ label: 'Audius', isLossless: false });
                finishLoadedPlayback('audius');
                return;
              }
            }
          } catch (audErr) {
            console.debug('Audius streaming fallback skipped:', audErr);
          }
        }
        if (isCancelled) return;

        // 6. FINAL RESILIENT FALLBACK: Apple iTunes AAC stream (30s preview)
        let fallbackStream = currentTrack.audioUrl;
        if (!fallbackStream && currentTrack.title && currentTrack.artist) {
          try {
            fallbackStream = (await getResilientAudioFallback(currentTrack.title, currentTrack.artist)) || undefined;
          } catch {}
        }

        if (fallbackStream && engineRef.current) {
          await engineRef.current.loadStream(fallbackStream, false, currentTrack.id);
          if (!isCancelled) {
            useMusicPlayerStore.getState().setActiveStreamInfo({ label: 'Apple Preview (30s)', isLossless: false });
            finishLoadedPlayback('fallback');
          }
          return;
        }

        throw new Error(`No audio stream available for "${currentTrack.title}"`);
      } catch (err) {
        if (!isCancelled) {
          isRecoveringRef.current = false;
          console.error('Failed to stream audio:', err);
          setPlaybackStatus('error');
        }
      }
    };

    loadAndPlay();

    return () => {
      isCancelled = true;
    };
  }, [currentTrack?.id, trackPlayNonce, recoveryNonce]);

  // 2a. Mid-song playback stall watchdog — detects silent buffer freezes & auto-recovers
  useEffect(() => {
    const watchdog = window.setInterval(() => {
      const engine = engineRef.current;
      const st = useMusicPlayerStore.getState();
      if (!engine || !st.currentTrack || st.currentTrack.isLive) return;
      if (isRecoveringRef.current) return;

      const health = engine.getPlaybackHealth();
      if (health.intentionalPause) return;

      // Monitor whenever playing OR mid-song buffering after track already made progress (>3s)
      const isMidSongBuffering = st.playbackStatus === 'loading' && playbackHealthRef.current.lastTime > 3;
      if (st.playbackStatus !== 'playing' && !isMidSongBuffering) return;

      if (Math.abs(health.currentTime - playbackHealthRef.current.lastTime) >= 0.2) {
        playbackHealthRef.current.lastTime = health.currentTime;
        playbackHealthRef.current.lastProgressAt = Date.now();
        playbackHealthRef.current.nudgedForCurrentStall = false;
        return;
      }

      const stalledForMs = Date.now() - playbackHealthRef.current.lastProgressAt;

      // Step 1 (~5s stalled): gentle nudge (resume AudioContext, re-trigger play, micro-seek HTML5 range)
      if (stalledForMs >= 5000 && !playbackHealthRef.current.nudgedForCurrentStall) {
        playbackHealthRef.current.nudgedForCurrentStall = true;
        void engine.resumeAudioContext();
        if (health.mode === 'html5' && health.readyState <= 2) {
          try {
            const t = Math.max(0, health.currentTime);
            engine.seek(t + 0.05);
          } catch {}
        }
        engine.play().catch(() => {});
        return;
      }

      // Step 2 (~10s stalled): swap cleanly to the next healthy stream tier at the exact timestamp
      if (stalledForMs >= 10_000) {
        recoverCurrentTrackPlayback('stall-timeout', health.currentTime);
      }
    }, 2000);

    return () => window.clearInterval(watchdog);
  }, []);

  // 2b. Crossfade trigger — start the overlap ~2.8s before the track ends
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || playbackStatus !== 'playing') return;
    if (!useMusicPlayerStore.getState().crossfade) return;
    if (engine.activeMode !== 'html5') return;
    if (!engine.hasPendingNext() || engine.isCrossfadeLive()) return;
    if (!duration || !isFinite(duration) || duration <= 0) return;
    const remaining = duration - currentTime;
    if (remaining <= 2.8 && remaining > 0.2) {
      engine.startCrossfade(2400);
    }
  }, [currentTime, duration, playbackStatus]);

  // 3. Play / Pause state sync
  useEffect(() => {
    if (!engineRef.current || !currentTrack) return;

    if (playbackStatus === 'playing') {
      engineRef.current.play().catch(() => {});
      engineRef.current.setMediaSessionState('playing');
    } else if (playbackStatus === 'paused') {
      engineRef.current.pause();
      engineRef.current.setMediaSessionState('paused');
    }
  }, [playbackStatus]);

  // Re-publish Discord presence whenever playback (re)starts — afterStart only
  // fires on new tracks, so resume-after-pause would otherwise leave a stale
  // or missing presence.
  useEffect(() => {
    if (playbackStatus !== 'playing' || !currentTrack) return;
    extensionBridge.updateDiscordRpc({
      title: currentTrack.title,
      artist: currentTrack.artist,
      duration: currentTrack.duration,
      artwork: currentTrack.artwork,
    });
  }, [playbackStatus, currentTrack]);

  // 3b. Auto-advance past tracks that fail on every source (max 3 skips in a row, host/solo only)
  useEffect(() => {
    if (playbackStatus === 'playing') {
      errorStreakRef.current = 0;
      useListenTogetherStore.getState().setAutoplayBlocked(false);
      return;
    }
    if (playbackStatus !== 'error' || errorStreakRef.current >= 3) return;
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    errorStreakRef.current += 1;
    const timer = window.setTimeout(() => {
      void advance();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [playbackStatus]);

  // 3c. Sleep timer: pause playback once the deadline passes
  useEffect(() => {
    if (sleepTimerMode !== 'time' || !sleepTimerEndsAt) return;
    const tick = () => {
      if (Date.now() >= sleepTimerEndsAt) {
        useMusicPlayerStore.getState().setSleepTimer('off');
        useMusicPlayerStore.getState().pause();
      }
    };
    tick();
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
  }, [sleepTimerMode, sleepTimerEndsAt]);

  // 6. Listen Together — authoritative host sync, smooth micro-rate drift steering, & collaborative DJ actions
  const pendingRemoteRef = useRef<{ trackId: string; positionMs: number; anchorMs: number; isPlaying: boolean } | null>(null);
  const intendedPlayingRef = useRef(false);
  const lastSeekBroadcastRef = useRef(0);
  const trailingSeekTimerRef = useRef<number | null>(null);
  const lastGuestSyncSeekAtRef = useRef(0);
  const lastGuestRetryAtRef = useRef(0);
  /** Last remote playhead the guest was told about — drives drift correction. */
  const lastRemoteRef = useRef<{ trackId: string; positionMs: number; anchorMs: number; isPlaying: boolean } | null>(null);
  const voteSkipRef = useRef<{ trackId: string; voters: Set<string> }>({ trackId: '', voters: new Set() });

  const handleUnlockPartyAudio = async () => {
    useListenTogetherStore.getState().setAutoplayBlocked(false);
    const engine = engineRef.current;
    engine?.unlockForAutoplay();
    const st = useMusicPlayerStore.getState();
    const cur = st.currentTrack;
    const htmlAudioReady = engine?.activeMode === 'html5' && (audioRef.current?.readyState ?? 0) >= 2 && !!audioRef.current?.currentSrc;

    try {
      if (cur && (!htmlAudioReady || st.playbackStatus === 'error')) {
        if (engine?.activeMode === 'youtube') {
          playbackHealthRef.current.failedTiers.add('youtube');
        }
        playbackHealthRef.current.recoveryCount = 0;
        isRecoveringRef.current = false;
        st.playTrack(cur, st.queue.length ? st.queue : [cur]);
      } else {
        await engine?.play();
        st.play();
      }
      listenTogetherClient.runClockSyncBurst(3);
      listenTogetherClient.requestStateSync();
    } catch {}
  };

  useEffect(() => {
    const client = listenTogetherClient;

    const publishCurrentState = (to?: string) => {
      const st = useMusicPlayerStore.getState();
      const lt = useListenTogetherStore.getState();
      if (!st.currentTrack) return;
      const extraYtId = resolvedYtIdRef.current?.trackId === st.currentTrack.id
        ? resolvedYtIdRef.current.youtubeId
        : undefined;
      const sharedTrack = compactTrackForParty(
        (!st.currentTrack.youtubeId && extraYtId)
          ? { ...st.currentTrack, youtubeId: extraYtId }
          : st.currentTrack
      );
      const compactQ = compactQueueForParty(st.queue, st.queueIndex, 35);
      const voters = voteSkipRef.current.trackId === st.currentTrack.id
        ? Array.from(voteSkipRef.current.voters)
        : [];
      const hostIsPlaying =
        st.playbackStatus === 'playing' ||
        (st.playbackStatus === 'loading' && intendedPlayingRef.current);
      client.publishState({
        to,
        track: sharedTrack,
        queue: compactQ.queue,
        queueIndex: compactQ.queueIndex,
        positionMs: Math.round((engineRef.current?.getCurrentTime() ?? st.currentTime) * 1000),
        isPlaying: hostIsPlaying,
        voteSkip: { trackId: st.currentTrack.id, voterIds: voters },
        queuedByMap: lt.queuedByMap,
      });
    };

    const seekGuestLocally = (posSec: number) => {
      lastGuestSyncSeekAtRef.current = Date.now();
      const engine = engineRef.current;
      if (engine) {
        const dur = engine.getDuration();
        const clamped = dur && Number.isFinite(dur) && dur > 1
          ? Math.max(0, Math.min(dur - 0.5, posSec))
          : Math.max(0, posSec);
        engine.seek(clamped);
        useMusicPlayerStore.getState().seek(clamped);
      }
    };

    // --- Guest & collaborative host handlers ---
    const unsubEvents = client.subscribe((type, payload) => {
      const st = useMusicPlayerStore.getState();
      const lt = useListenTogetherStore.getState();

      if (type === 'state' && payload?.track) {
        const sameTrack = st.currentTrack?.id === payload.track.id;
        const posSec = client.computePlayheadMs(payload.positionMs, payload.anchorMs, payload.isPlaying) / 1000;
        const syncDecision = decideGuestStateSyncAction(st.playbackStatus, sameTrack, !!payload.isPlaying);

        pendingRemoteRef.current = {
          trackId: payload.track.id,
          positionMs: payload.positionMs,
          anchorMs: payload.anchorMs,
          isPlaying: !!payload.isPlaying,
        };
        lastRemoteRef.current = pendingRemoteRef.current;

        if (syncDecision === 'load_track') {
          lastGuestSyncSeekAtRef.current = Date.now();
          st.playTrack(
            payload.track,
            Array.isArray(payload.queue) && payload.queue.length ? payload.queue : undefined
          );
        } else {
          if (Array.isArray(payload.queue) && payload.queue.length > 0) {
            st.syncPartyQueue(
              payload.queue,
              typeof payload.queueIndex === 'number' ? payload.queueIndex : 0
            );
          }

          if (syncDecision === 'reload') {
            if (Date.now() - lastGuestRetryAtRef.current > 6000) {
              lastGuestRetryAtRef.current = Date.now();
              lastGuestSyncSeekAtRef.current = Date.now();
              playbackHealthRef.current.recoveryCount = 0;
              isRecoveringRef.current = false;
              st.playTrack(
                payload.track,
                Array.isArray(payload.queue) && payload.queue.length ? payload.queue : st.queue
              );
            }
          } else if (syncDecision === 'pause') {
            st.pause();
          } else if (syncDecision === 'reconcile') {
            if (payload.isPlaying && st.playbackStatus !== 'playing') {
              seekGuestLocally(posSec);
              st.play();
            } else if (!payload.isPlaying && st.playbackStatus === 'playing') {
              seekGuestLocally(posSec);
              st.pause();
            } else if (Date.now() - lastGuestSyncSeekAtRef.current > 3000) {
              const actual = engineRef.current?.getCurrentTime?.() ?? st.currentTime;
              if (Math.abs(posSec - actual) > 1.8) {
                seekGuestLocally(posSec);
              }
            }
          }
        }
      } else if (type === 'control' && payload?.action) {
        const decision = decideGuestControlAction(st.playbackStatus, payload.action);

        if (payload.action === 'play' || payload.action === 'pause') {
          const nextRemote = {
            trackId: st.currentTrack?.id || '',
            positionMs: payload.positionMs ?? Math.round(st.currentTime * 1000),
            anchorMs: payload.anchorMs ?? Date.now(),
            isPlaying: payload.action === 'play',
          };
          lastRemoteRef.current = nextRemote;
          if (st.playbackStatus === 'loading') {
            pendingRemoteRef.current = nextRemote;
          }
        } else if (payload.action === 'seek' && typeof payload.positionMs === 'number') {
          const nextRemote = {
            trackId: st.currentTrack?.id || '',
            positionMs: payload.positionMs,
            anchorMs: payload.anchorMs ?? Date.now(),
            isPlaying: lastRemoteRef.current?.isPlaying ?? (st.playbackStatus === 'playing'),
          };
          lastRemoteRef.current = nextRemote;
          if (st.playbackStatus === 'loading') {
            pendingRemoteRef.current = nextRemote;
          }
        }

        if (decision === 'defer') return;

        if (decision === 'pause') {
          engineRef.current?.setPlaybackRate(st.playbackRate);
          if (typeof payload.positionMs === 'number' && payload.anchorMs) {
            const posSec = client.computePlayheadMs(payload.positionMs, payload.anchorMs, false) / 1000;
            seekGuestLocally(posSec);
          }
          st.pause();
        } else if (decision === 'reload') {
          if (st.currentTrack && Date.now() - lastGuestRetryAtRef.current > 6000) {
            lastGuestRetryAtRef.current = Date.now();
            lastGuestSyncSeekAtRef.current = Date.now();
            pendingRemoteRef.current = {
              trackId: st.currentTrack.id,
              positionMs: payload.positionMs ?? Math.round(st.currentTime * 1000),
              anchorMs: payload.anchorMs ?? Date.now(),
              isPlaying: true,
            };
            playbackHealthRef.current.recoveryCount = 0;
            isRecoveringRef.current = false;
            st.playTrack(st.currentTrack, st.queue.length ? st.queue : [st.currentTrack]);
          }
        } else if (decision === 'play' && st.currentTrack) {
          const posSec = typeof payload.positionMs === 'number' && payload.anchorMs
            ? client.computePlayheadMs(payload.positionMs, payload.anchorMs, true) / 1000
            : st.currentTime;
          if (Math.abs(posSec - (engineRef.current?.getCurrentTime?.() ?? st.currentTime)) > 0.6) {
            seekGuestLocally(posSec);
          }
          pendingRemoteRef.current = {
            trackId: st.currentTrack.id,
            positionMs: payload.positionMs ?? Math.round(st.currentTime * 1000),
            anchorMs: payload.anchorMs ?? Date.now(),
            isPlaying: true,
          };
          if (st.playbackStatus !== 'playing') st.play();
        } else if (decision === 'seek' && typeof payload.positionMs === 'number') {
          seekGuestLocally(payload.positionMs / 1000);
        }
      } else if (type === 'state_request' && client.isCurrentHost && payload?.memberId) {
        publishCurrentState(payload.memberId);
      } else if (type === 'member_joined' && client.isCurrentHost) {
        publishCurrentState(payload?.hello?.memberId);
      } else if (type === 'promoted' && client.isCurrentHost) {
        intendedPlayingRef.current = st.playbackStatus === 'playing';
        engineRef.current?.setPlaybackRate(st.playbackRate);
        publishCurrentState();
      } else if (type === 'bye' || type === 'kicked') {
        engineRef.current?.setPlaybackRate(st.playbackRate);
        lastRemoteRef.current = null;
        pendingRemoteRef.current = null;
      } else if (type === 'remote_control' && client.isCurrentHost) {
        // Host executes validated guest actions in Open DJ mode
        if (payload.action === 'play') {
          intendedPlayingRef.current = true;
          st.play();
        } else if (payload.action === 'pause') {
          intendedPlayingRef.current = false;
          st.pause();
        } else if (payload.action === 'next') {
          void advance();
        } else if (payload.action === 'prev') {
          st.prevTrack();
        } else if (payload.action === 'seek' && typeof payload.positionMs === 'number') {
          handleSeek(payload.positionMs / 1000);
        } else if (payload.action === 'jump' && payload.trackId) {
          const target = st.queue.find((t) => t.id === payload.trackId);
          if (target) st.playTrack(target, st.queue);
        }
        if (payload.name) {
          lt.addSystemMessage(`${payload.name} triggered ${payload.action}`);
        }
      } else if (type === 'queue_add' && client.isCurrentHost && payload?.track) {
        const track = payload.track as MusicTrack;
        st.addToQueue(track, !!payload.playNext);
        const byName = payload.name || 'Guest';
        lt.setTrackQueuedBy(track.id, byName);
        lt.addSystemMessage(`${byName} added "${track.title}" to queue`);
        window.setTimeout(() => publishCurrentState(), 30);
      } else if (type === 'queue_remove' && client.isCurrentHost && payload?.trackId) {
        const idx = useMusicPlayerStore
          .getState()
          .queue.findIndex((t, i) => i > st.queueIndex && t.id === payload.trackId);
        if (idx >= 0) {
          st.removeFromQueue(idx);
          window.setTimeout(() => publishCurrentState(), 30);
        }
      } else if (type === 'vote_skip' && client.isCurrentHost && payload?.trackId && payload?.memberId) {
        if (!st.currentTrack || st.currentTrack.id !== payload.trackId) return;
        if (voteSkipRef.current.trackId !== st.currentTrack.id) {
          voteSkipRef.current = { trackId: st.currentTrack.id, voters: new Set() };
        }
        voteSkipRef.current.voters.add(payload.memberId);
        const memberCount = Math.max(1, lt.members.length);
        const required = Math.max(1, Math.ceil(memberCount / 2));
        const votersArr = Array.from(voteSkipRef.current.voters);
        lt.setVoteSkipState(st.currentTrack.id, votersArr);
        lt.addSystemMessage(
          `${payload.name || 'Listener'} voted to skip (${votersArr.length}/${required})`
        );
        if (votersArr.length >= required) {
          voteSkipRef.current = { trackId: '', voters: new Set() };
          lt.setVoteSkipState(null, []);
          void advance();
        } else {
          publishCurrentState();
        }
      }
    });

    // --- Host side: mirror local playback into broadcasts ---
    const unsubStore = useMusicPlayerStore.subscribe((state, prev) => {
      if (state.trackPlayNonce !== prev.trackPlayNonce && state.currentTrack) {
        intendedPlayingRef.current = true;
      } else if (state.playbackStatus === 'playing') {
        intendedPlayingRef.current = true;
      } else if (state.playbackStatus === 'paused' || state.playbackStatus === 'idle') {
        intendedPlayingRef.current = false;
      }

      if (!client.isCurrentHost || !client.currentPartyCode) return;

      // Reset vote skip when track changes
      if (state.currentTrack?.id !== prev.currentTrack?.id) {
        voteSkipRef.current = { trackId: state.currentTrack?.id || '', voters: new Set() };
        useListenTogetherStore.getState().setVoteSkipState(state.currentTrack?.id || null, []);
      }

      // New track → full state snapshot (intendedPlayingRef is already true so guest loads straight to Play)
      if (state.trackPlayNonce !== prev.trackPlayNonce && state.currentTrack) {
        publishCurrentState();
        return;
      }

      // Play/pause transitions → transport control with live host anchor
      if (state.playbackStatus !== prev.playbackStatus) {
        if (state.playbackStatus === 'playing' && prev.playbackStatus !== 'playing') {
          client.publishControl({
            action: 'play',
            positionMs: Math.round((engineRef.current?.getCurrentTime() ?? state.currentTime) * 1000),
          });
        } else if (
          state.playbackStatus === 'paused' &&
          (prev.playbackStatus === 'playing' || prev.playbackStatus === 'loading')
        ) {
          client.publishControl({
            action: 'pause',
            positionMs: Math.round((engineRef.current?.getCurrentTime() ?? state.currentTime) * 1000),
          });
        }
        return;
      }

      // Queue edits → re-publish snapshot so guests' queue views stay fresh
      if ((state.queue !== prev.queue || state.queueIndex !== prev.queueIndex) && state.currentTrack) {
        publishCurrentState();
        return;
      }

      // prevTrack() restarting current track at 0s
      if (
        state.currentTrack &&
        state.trackPlayNonce === prev.trackPlayNonce &&
        state.currentTime === 0 &&
        prev.currentTime > 3 &&
        Date.now() - lastSeekBroadcastRef.current > 250
      ) {
        lastSeekBroadcastRef.current = Date.now();
        client.publishControl({ action: 'seek', positionMs: 0 });
      }
    });

    // Smooth Guest Drift Steering (every 2.5s):
    // - skip while loading/buffering or immediately after a sync seek to prevent mobile seek loops
    // - < 180ms: aligned, restore normal speed
    // - 180ms–1.8s (HTML5): micro-nudge playbackRate (±3.5%) so catch-up is click-free
    // - > 1.8s: hard seek cleanly within known duration
    const driftTimer = window.setInterval(() => {
      const remote = lastRemoteRef.current;
      const st = useMusicPlayerStore.getState();
      if (!remote || client.isCurrentHost || !client.currentPartyCode) return;
      if (!st.currentTrack || st.currentTrack.id !== remote.trackId) return;
      if (st.playbackStatus === 'loading' || st.playbackStatus === 'error') return;

      const engine = engineRef.current;
      const health = engine?.getPlaybackHealth();
      if (health && health.mode === 'html5' && health.readyState < 2) return;

      const expected = client.computePlayheadMs(remote.positionMs, remote.anchorMs, remote.isPlaying) / 1000;
      const actual = engine?.getCurrentTime?.() ?? st.currentTime;
      const driftSec = expected - actual;
      const absDrift = Math.abs(driftSec);

      useListenTogetherStore.getState().setDriftMs(Math.round(driftSec * 1000));

      if (!remote.isPlaying) {
        engine?.setPlaybackRate(st.playbackRate);
        if (absDrift > 0.8 && Date.now() - lastGuestSyncSeekAtRef.current > 3500) {
          seekGuestLocally(expected);
        }
        return;
      }

      if (absDrift < 0.18) {
        engine?.setPlaybackRate(st.playbackRate);
      } else if (absDrift <= 1.8 && engine?.activeMode === 'html5') {
        const nudge = driftSec > 0 ? 0.035 : -0.035;
        engine.setPlaybackRate(Math.max(0.94, Math.min(1.06, st.playbackRate + nudge)));
      } else if (Date.now() - lastGuestSyncSeekAtRef.current > 3500) {
        engine?.setPlaybackRate(st.playbackRate);
        seekGuestLocally(expected);
        lastRemoteRef.current = {
          ...remote,
          positionMs: Math.round(expected * 1000),
          anchorMs: client.getServerNowMs(),
        };
      }
    }, 2500);

    // Host heartbeat — republish snapshot every 15s for late joiners & stale tabs
    const heartbeat = window.setInterval(() => {
      if (client.isCurrentHost && client.currentPartyCode) publishCurrentState();
    }, 15_000);

    return () => {
      window.clearInterval(driftTimer);
      window.clearInterval(heartbeat);
      if (trailingSeekTimerRef.current) {
        window.clearTimeout(trailingSeekTimerRef.current);
        trailingSeekTimerRef.current = null;
      }
      unsubEvents();
      unsubStore();
      client.leaveParty();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep link: /music?party=ABC123 opens Listen Together with the code prefilled
  useEffect(() => {
    const code = searchParams.get('party');
    if (!code) return;
    openListenTogetherModal(code.trim().toUpperCase());
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('party');
      return next;
    }, { replace: true });
  }, [searchParams, setSearchParams, openListenTogetherModal]);

  // Deep link: /music?track=<youtubeId> plays a shared track
  useEffect(() => {
    const trackId = searchParams.get('track');
    if (!trackId) return;
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('track');
      return next;
    }, { replace: true });

    let cancelled = false;
    (async () => {
      try {
        const yt = await getInnertube();
        const info: any = await yt.getBasicInfo(trackId);
        const vd = info?.videoDetails || info?.basic_info?.video_details;
        if (cancelled || !vd) return;
        const track: MusicTrack = {
          id: trackId,
          title: vd.title || 'Shared track',
          artist: vd.author || '',
          album: '',
          artwork: vd.thumbnail?.thumbnails?.slice(-1)[0]?.url || '',
          duration: Math.round(Number(vd.lengthSeconds) || 0),
          youtubeId: trackId,
          source: 'innertube',
        };
        useMusicPlayerStore.getState().playTrack(track);
      } catch (e) {
        console.debug('Shared track load failed:', e);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-check pending remote position whenever playback state flips to playing
  useEffect(() => {
    if (playbackStatus !== 'playing') return;
    const p = pendingRemoteRef.current;
    if (!p) return;
    const st = useMusicPlayerStore.getState();
    if (st.currentTrack?.id !== p.trackId) return;
    pendingRemoteRef.current = null;
    const posSec = listenTogetherClient.computePlayheadMs(p.positionMs, p.anchorMs, p.isPlaying) / 1000;
    if (posSec > 0.5) {
      lastGuestSyncSeekAtRef.current = Date.now();
      engineRef.current?.seek(posSec);
      st.seek(posSec);
    }
    if (!p.isPlaying) st.pause();
  }, [playbackStatus]);

  // Keep similar songs queued ahead of time (skip for party guests so host queue stays authoritative)
  useEffect(() => {
    if (!currentTrack || currentTrack.isLive) return;
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const { queue, queueIndex } = useMusicPlayerStore.getState();
    if (queue.length - queueIndex <= 3) void extendQueueWithRadio(currentTrack);
  }, [currentTrack?.id]);

  // 4. Volume & Mute sync
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setVolume(volume);
      engineRef.current.setMuted(isMuted);
    }
  }, [volume, isMuted]);

  // 4b. Playback speed sync
  useEffect(() => {
    engineRef.current?.setPlaybackRate(playbackRate);
  }, [playbackRate]);

  const handleSeek = (seconds: number) => {
    const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    if (engineRef.current) {
      engineRef.current.seek(safeSec);
      useMusicPlayerStore.getState().seek(safeSec);
    }
    if (listenTogetherClient.isCurrentHost && listenTogetherClient.currentPartyCode) {
      const now = Date.now();
      const positionMs = Math.round(safeSec * 1000);
      if (trailingSeekTimerRef.current) {
        window.clearTimeout(trailingSeekTimerRef.current);
        trailingSeekTimerRef.current = null;
      }
      if (now - lastSeekBroadcastRef.current >= 160) {
        lastSeekBroadcastRef.current = now;
        listenTogetherClient.publishControl({ action: 'seek', positionMs });
      } else {
        trailingSeekTimerRef.current = window.setTimeout(() => {
          trailingSeekTimerRef.current = null;
          lastSeekBroadcastRef.current = Date.now();
          if (listenTogetherClient.isCurrentHost && listenTogetherClient.currentPartyCode) {
            listenTogetherClient.publishControl({ action: 'seek', positionMs });
          }
        }, 180);
      }
    }
  };

  // 5. Global Keyboard shortcuts listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isFormField = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      );
      if (isFormField) {
        return;
      }

      // Close the shortcuts overlay on Escape or ?
      if (showShortcuts && (e.key === 'Escape' || e.key === '?')) {
        e.preventDefault();
        setShowShortcuts(false);
        return;
      }

      // When the fullscreen player overlay is open, let it own keyboard shortcuts
      // (prevents double Space toggle & double +/-5s seek).
      if (useMusicPlayerStore.getState().showLyrics) {
        return;
      }

      const ltState = useListenTogetherStore.getState();
      const partyCode = listenTogetherClient.currentPartyCode;
      const isPartyHost = listenTogetherClient.isCurrentHost;
      const isGuestRestricted = !!partyCode && !isPartyHost && ltState.roomSettings.controlMode === 'host';
      const isOpenDjGuest = !!partyCode && !isPartyHost && ltState.roomSettings.controlMode === 'everyone';

      switch (e.code) {
        case 'Space':
          // Let focused buttons/links handle Space natively
          if ((target as HTMLElement | null)?.closest('button, a, [role="button"]')) return;
          e.preventDefault();
          if (partyCode && !isPartyHost && (ltState.autoplayBlocked || useMusicPlayerStore.getState().playbackStatus === 'error')) {
            void handleUnlockPartyAudio();
          } else if (isGuestRestricted) {
            return;
          } else if (isOpenDjGuest) {
            listenTogetherClient.requestRemoteControl(
              useMusicPlayerStore.getState().playbackStatus === 'playing' ? 'pause' : 'play'
            );
          } else {
            togglePlayPause();
          }
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (isGuestRestricted) break;
          if (e.shiftKey) {
            if (isOpenDjGuest) listenTogetherClient.requestRemoteControl('prev');
            else useMusicPlayerStore.getState().prevTrack();
          } else {
            const targetSec = Math.max(0, useMusicPlayerStore.getState().currentTime - 5);
            if (isOpenDjGuest) {
              listenTogetherClient.requestRemoteControl('seek', { positionMs: Math.round(targetSec * 1000) });
            } else {
              handleSeek(targetSec);
            }
          }
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (isGuestRestricted) break;
          if (e.shiftKey) {
            if (isOpenDjGuest) listenTogetherClient.requestRemoteControl('next');
            else void advance();
          } else {
            const targetSec = useMusicPlayerStore.getState().currentTime + 5;
            if (isOpenDjGuest) {
              listenTogetherClient.requestRemoteControl('seek', { positionMs: Math.round(targetSec * 1000) });
            } else {
              handleSeek(targetSec);
            }
          }
          break;
        case 'KeyM':
          e.preventDefault();
          useMusicPlayerStore.getState().toggleMute();
          break;
        case 'KeyL':
          e.preventDefault();
          useMusicPlayerStore.getState().toggleLyrics();
          break;
        case 'KeyQ':
          e.preventDefault();
          useMusicPlayerStore.getState().toggleQueue();
          break;
        case 'Slash':
          if (e.shiftKey) {
            e.preventDefault();
            setShowShortcuts(true);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlayPause, volume, showShortcuts]);

  return (
    <div 
      className="bitchord-shell h-full w-full flex bg-[#0f0f0f] text-[#ffffff] relative overflow-hidden"
      style={{ fontFamily: 'var(--bitchord-font)' }}
    >
      
      {/* Hidden HTML5 Media Element */}
      <audio 
        ref={audioRef} 
        preload="auto" 
        className="hidden" 
      />

      {/* Full-Height Left Sidebar */}
      <Sidebar
        isOpenOnMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onOpenListenTogether={() => openListenTogetherModal()}
        onOpenYouTubeLink={() => setIsYtLinkOpen(true)}
      />

      {/* Main Content Scroll View: Pure black on mobile, #0f0f0f on desktop */}
      <main 
        className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-8 pt-3 sm:pt-6 am-scrollbar bg-black lg:bg-[#0f0f0f] pb-[172px] lg:pb-[140px]"
      >
        {/* Mobile top navigation header: 3-wave icon on left + circular profile avatar on right */}
        <div className="lg:hidden flex items-center justify-between pt-1 pb-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Open navigation menu"
            title="Menu"
          >
            <svg viewBox="0 0 36 26" className="w-8 h-6" fill="none" aria-hidden="true">
              <path d="M3 7.5C11 11.5 23 11.5 33 6.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
              <path d="M4.5 14C12 17.8 23.5 17.8 32 13" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
              <path d="M7 20.5C14 23.8 23.5 23.8 30.5 19.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
            </svg>
          </button>

          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="min-h-[38px] px-3 rounded-full bg-white/[0.06] border border-white/12 text-white/85 hover:text-white hover:bg-white/[0.12] flex items-center gap-1.5 text-xs font-semibold transition-colors"
              aria-label="Back to StreamHub Cinema"
            >
              <Film className="w-3.5 h-3.5 text-[rgb(var(--primary-color))]" />
              <span>Cinema</span>
            </Link>

            <button
              type="button"
              onClick={() => openListenTogetherModal()}
              className={`min-h-[38px] px-3 rounded-full border flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                partyCode
                  ? 'bg-[rgba(var(--primary-color),0.2)] border-[rgba(var(--primary-color),0.45)] text-purple-200'
                  : 'bg-white/[0.06] border-white/12 text-white/80 hover:bg-white/[0.12]'
              }`}
              aria-label={partyCode ? `Listen Together room ${partyCode}` : 'Open Listen Together'}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{partyCode ? `${partyCode} · ${Math.max(1, partyMembersCount)}` : 'Party'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsYtLinkOpen(true)}
              className="w-10 h-10 min-w-[44px] min-h-[44px] rounded-full bg-white/[0.08] border border-white/15 flex items-center justify-center overflow-hidden hover:bg-white/15 transition-colors cursor-pointer"
              aria-label={activeChannel ? `Account: ${activeChannel.name}` : 'YouTube Music account'}
              title={activeChannel ? activeChannel.name : 'Sign in to YouTube Music'}
            >
              {activeChannel?.avatarUrl ? (
                <img src={activeChannel.avatarUrl} alt={activeChannel.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-7 h-7 rounded-full border border-white/25 flex items-center justify-center text-white/75">
                  <User className="w-4 h-4" />
                </div>
              )}
            </button>
          </div>
        </div>
        
        {/* Extension Detection Banner (desktop only — mobile uses inline compact card) */}
        <div className="hidden lg:block">
          <ExtensionBanner />
        </div>

        {/* Subroutes with Suspense + per-route fade transition */}
        <Suspense fallback={<RouteLoadingSkeleton />}>
          <div key={location.pathname} className="animate-route-fade">
          <Routes>
            <Route path="/" element={<BrowseRoute onOpenAccountModal={() => setIsYtLinkOpen(true)} />} />
            <Route path="/browse" element={<BrowseRoute onOpenAccountModal={() => setIsYtLinkOpen(true)} />} />
            <Route path="/new" element={<NewRoute />} />
            <Route path="/search" element={<SearchRoute />} />
            <Route path="/album/:id" element={<AlbumRoute />} />
            <Route path="/artist/:id" element={<ArtistRoute />} />
            <Route path="/soundcloud/artist/:id" element={<SoundCloudArtistRoute />} />
            <Route path="/playlist/:id" element={<PlaylistRoute />} />
            <Route path="/spotify" element={<SpotifyRoute />} />
            <Route path="/spotify/:id" element={<SpotifyPlaylistRoute />} />
            <Route path="/radio" element={<RadioRoute />} />
            <Route path="/replay" element={<ReplayRoute />} />
            <Route path="/settings" element={<SettingsRoute />} />
            <Route path="/debug" element={<DebugInspectorRoute />} />
            <Route path="/inspector" element={<DebugInspectorRoute />} />
            <Route path="/library/playlists" element={<PlaylistsRoute />} />
            <Route path="/library/recent" element={<LibraryRoute defaultTab="recent" />} />
            <Route path="/library/songs" element={<LibraryRoute defaultTab="songs" />} />
            <Route path="/library/artists" element={<LibraryRoute defaultTab="artists" />} />
            <Route path="/library/albums" element={<LibraryRoute defaultTab="albums" />} />
            <Route path="/library/for-you" element={<LibraryRoute defaultTab="for-you" />} />
            <Route path="/library/liked" element={<LibraryRoute defaultTab="liked" />} />
            <Route path="/library/replay" element={<ReplayRoute />} />
            <Route path="/library/*" element={<LibraryRoute />} />
            <Route path="*" element={<Navigate to="/music" replace />} />
          </Routes>
          </div>
        </Suspense>
      </main>

      {/* Mobile bottom tab bar — floating frosted pill matching reference */}
      <nav aria-label="Music navigation" className="lg:hidden fixed bottom-[calc(0.65rem+env(safe-area-inset-bottom))] inset-x-3 z-40">
        <div className="relative grid grid-cols-4 items-center h-[60px] rounded-full bg-[#1a1a1d]/88 backdrop-blur-2xl border border-white/[0.12] shadow-[0_16px_48px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.1)] px-1.5 overflow-hidden">
          {([
            { to: '/music', label: 'Home', icon: Home, exact: true },
            { to: '/music/new', label: 'Explore', icon: LayoutGrid, exact: false },
            { to: '/music/library', label: 'Library', icon: Library, exact: false },
            { to: '/music/search', label: 'Search', icon: Search, exact: false },
          ] as const).map(tab => {
            const Icon = tab.icon;
            const active = tab.exact
              ? location.pathname === '/music' || location.pathname === '/music/' || location.pathname === '/music/browse'
              : location.pathname.startsWith(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] h-12 rounded-full transition-colors cursor-pointer ${
                  active ? 'text-white bg-white/[0.11]' : 'text-white/50 hover:text-white/80'
                }`}
              >
                <Icon className={`w-5 h-5 ${active && tab.label === 'Home' ? 'fill-white' : ''}`} />
                <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Live Listen Together Floating HUD & Reaction Bar */}
      <LivePartyHud onUnlockAudio={handleUnlockPartyAudio} />

      {/* Floating Glassmorphic Player Capsule Dock */}
      <PlayerChrome
        onToggleMobileSidebar={() => setIsMobileSidebarOpen(prev => !prev)}
        onSeek={handleSeek}
        onUnlockAudio={handleUnlockPartyAudio}
      />

      {/* Full-Screen Lyrics & Queue Immersive View */}
      {showLyrics && currentTrack && (
        <ImmersivePlayerOverlay
          steeredClock={engineRef.current?.steeredClock}
          onSeek={handleSeek}
          onUnlockAudio={handleUnlockPartyAudio}
        />
      )}

      {/* Up Next Slide-over Queue Drawer */}
      <QueueDrawer />

      {/* Listen Together Live Room Modal (Lazy) */}
      {isListenTogetherOpen && (
        <Suspense fallback={null}>
          <ListenTogetherModal
            isOpen={isListenTogetherOpen}
            onClose={closeListenTogetherModal}
            joinCode={partyJoinCode}
            onUnlockAudio={handleUnlockPartyAudio}
            onPrepareAudio={() => engineRef.current?.unlockForAutoplay()}
          />
        </Suspense>
      )}

      {/* Keyboard Shortcuts Help Overlay */}
      {showShortcuts && (
        <div
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="w-full max-w-sm bg-[#1c1c1e] border border-white/10 rounded-3xl shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Keyboard Shortcuts</h3>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                className="text-white/40 hover:text-white text-sm cursor-pointer px-2"
              >
                Esc
              </button>
            </div>
            <div className="space-y-2 text-sm">
              {([
                ['Space', 'Play / Pause'],
                ['← / →', 'Seek ∓5s'],
                ['Shift + ← / →', 'Previous / Next track'],
                ['M', 'Mute'],
                ['L', 'Lyrics'],
                ['Q', 'Queue'],
                ['?', 'This help'],
              ] as const).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-white/70">{label}</span>
                  <kbd className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[11px] font-mono text-white/90">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* YouTube Music Sync & Account Switcher Modal (Lazy) */}
      {isYtLinkOpen && (
        <Suspense fallback={null}>
          <YouTubeAccountModal
            isOpen={isYtLinkOpen}
            onClose={() => setIsYtLinkOpen(false)}
          />
        </Suspense>
      )}

    </div>
  );
};

export const MusicTab = MusicModule;
export default MusicModule;
