import React, { useEffect, useRef, useState } from 'react';
import {
  useMusicPlayerStore,
  registerMusicEngineControls,
} from '../store/useMusicPlayerStore';
import {
  MusicAudioEngine,
  isPrematureTrackEnd,
  isSilentUnlockSrc,
} from '../player/AudioEngine';
import {
  resolveStreamUrl,
  resolveVideoId,
  resolveAlternateVideoId,
  getRadioTracks,
  prefetchStreamUrl,
  invalidateStreamUrlCache,
} from '../api/innertube';
import {
  tryHiresStream,
  prefetchHiresStream,
  invalidateHiresStreamCache,
} from '../api/hiresStream';
import { initOfflineCache, getCachedAudioUrl } from '../api/offlineCache';
import type { MusicTrack } from '../types';
import { extensionBridge } from '../extension/bridge';
import { replayRecorder } from '../api/replay';
import { fetchLyrics } from '../api/lyrics';
import { getResilientAudioFallback } from '../api/fallbackAudio';
import {
  getAudiusAudioStream,
  invalidateAudiusStreamCache,
} from '../api/audiusStream';
import {
  resolveSoundCloudStream,
  prefetchSoundCloudStream,
  invalidateSoundCloudStream,
} from '../api/soundcloud';
import { ARTWORK_PLACEHOLDER } from '../api/ytmParse';
import {
  listenTogetherClient,
  compactTrackForParty,
  compactQueueForParty,
  decideGuestControlAction,
  decideGuestStateSyncAction,
} from '../api/listenTogether';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { emitPlaybackNotice } from '../../../../services/playbackNotice';

interface QuickStream {
  url: string;
  isDash: boolean;
}

const quickStreamCache = new Map<string, { p: Promise<QuickStream | null>; at: number }>();
const QUICK_STREAM_TTL = 10 * 60 * 1000;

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
    const oldest = quickStreamCache.keys().next().value;
    if (oldest) quickStreamCache.delete(oldest);
  }
  return p;
}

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

type StreamSourceTier = 'offline' | 'hires' | 'innertube' | 'youtube' | 'audius' | 'soundcloud' | 'fallback';

/**
 * Headless global music runtime mounted at app root so music & Listen Together
 * sessions keep playing cleanly when browsing Cinema, Discover, Anime, or Library.
 */
export const GlobalMusicRuntime: React.FC = () => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const engineRef = useRef<MusicAudioEngine | null>(null);
  const offlineBlobUrlRef = useRef<string | null>(null);

  const currentTrack = useMusicPlayerStore((state) => state.currentTrack);
  const playbackStatus = useMusicPlayerStore((state) => state.playbackStatus);
  const volume = useMusicPlayerStore((state) => state.volume);
  const isMuted = useMusicPlayerStore((state) => state.isMuted);
  const playbackRate = useMusicPlayerStore((state) => state.playbackRate);
  const trackPlayNonce = useMusicPlayerStore((state) => state.trackPlayNonce);
  const currentTime = useMusicPlayerStore((state) => state.currentTime);
  const duration = useMusicPlayerStore((state) => state.duration);
  const sleepTimerMode = useMusicPlayerStore((state) => state.sleepTimerMode);
  const sleepTimerEndsAt = useMusicPlayerStore((state) => state.sleepTimerEndsAt);

  const setTime = useMusicPlayerStore((state) => state.setTime);
  const setPlaybackStatus = useMusicPlayerStore((state) => state.setPlaybackStatus);
  const nextTrack = useMusicPlayerStore((state) => state.nextTrack);
  const prevTrack = useMusicPlayerStore((state) => state.prevTrack);
  const togglePlayPause = useMusicPlayerStore((state) => state.togglePlayPause);
  const setExtensionConnected = useMusicPlayerStore((state) => state.setExtensionConnected);

  const errorStreakRef = useRef(0);
  const lastErrorAdvanceAtRef = useRef(0);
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

  // Listen Together state refs
  const pendingRemoteRef = useRef<{ trackId: string; positionMs: number; anchorMs: number; isPlaying: boolean } | null>(null);
  const intendedPlayingRef = useRef(false);
  const lastSeekBroadcastRef = useRef(0);
  const trailingSeekTimerRef = useRef<number | null>(null);
  const lastGuestSyncSeekAtRef = useRef(0);
  const lastGuestRetryAtRef = useRef(0);
  const lastRemoteRef = useRef<{ trackId: string; positionMs: number; anchorMs: number; isPlaying: boolean } | null>(null);
  const voteSkipRef = useRef<{ trackId: string; voters: Set<string> }>({ trackId: '', voters: new Set() });

  const radioSeeds = useRef<Set<string>>(new Set());

  const revokePreviousOfflineBlobUrl = (keepUrl?: string) => {
    if (offlineBlobUrlRef.current && offlineBlobUrlRef.current !== keepUrl) {
      try {
        URL.revokeObjectURL(offlineBlobUrlRef.current);
      } catch {}
      offlineBlobUrlRef.current = null;
    }
  };

  // Ensure offline audio index is hydrated on startup
  useEffect(() => {
    void initOfflineCache();
    return () => {
      revokePreviousOfflineBlobUrl();
    };
  }, []);

  const recoverCurrentTrackPlayback = (reason: string, overridePositionSec?: number): boolean => {
    const st = useMusicPlayerStore.getState();
    const track = st.currentTrack;
    if (!track || track.isLive) return false;
    const health = playbackHealthRef.current;
    if (health.recoveryCount >= 2 || isRecoveringRef.current) return false;

    let curPos =
      typeof overridePositionSec === 'number'
        ? overridePositionSec
        : engineRef.current?.getCurrentTime() ?? st.currentTime;

    if (
      listenTogetherClient.currentPartyCode &&
      !listenTogetherClient.isCurrentHost &&
      lastRemoteRef.current?.trackId === track.id
    ) {
      curPos =
        listenTogetherClient.computePlayheadMs(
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
    setRecoveryNonce((n) => n + 1);
    return true;
  };

  const extendQueueWithRadio = async (track: MusicTrack | null): Promise<number> => {
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return 0;
    const seed = track?.youtubeId;
    if (!seed || track?.isLive || !useMusicPlayerStore.getState().autoplayRadio) return 0;
    if (radioSeeds.current.has(seed)) return 0;
    radioSeeds.current.add(seed);
    try {
      const more = await getRadioTracks(seed);
      return useMusicPlayerStore.getState().appendToQueue(more);
    } catch (e) {
      console.debug('[radio] could not load similar songs:', e);
      return 0;
    }
  };

  const advance = async () => {
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const st = useMusicPlayerStore.getState();
    if (st.queueIndex >= st.queue.length - 1 && st.repeatMode !== 'all' && !st.shuffle) {
      await extendQueueWithRadio(st.currentTrack);
    }
    useMusicPlayerStore.getState().nextTrack();
  };

  const handleTrackEnded = () => {
    const st = useMusicPlayerStore.getState();
    const cur = st.currentTrack;
    if (!cur) return;

    const endedKey = `${cur.id}:${st.trackPlayNonce}`;
    const now = Date.now();
    if (lastEndedStampRef.current.key === endedKey && now - lastEndedStampRef.current.at < 1500) {
      return;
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

  // Broken artwork safety net across the whole app for music cover hosts
  useEffect(() => {
    const ART_HOST_RE = /googleusercontent\.com|ggpht\.com|ytimg\.com|mzstatic\.com|sndcdn\.com|images\.unsplash\.com|i\.scdn\.co|audius\.co/i;
    const fallbackCache = new Map<string, Promise<string | null>>();
    let artworkBlackoutUntil = 0;
    let consecutiveFailures = 0;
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
      return p.then((url) => {
        if (url) consecutiveFailures = 0;
        else if (++consecutiveFailures >= 10) {
          consecutiveFailures = 0;
          artworkBlackoutUntil = Date.now() + 90_000;
          console.warn('[artwork] CDN rate-limited — pausing cover retries for 90s');
        }
        return url;
      });
    };

    const tryBlobFallback = async (img: HTMLImageElement, src: string) => {
      const stillWanted = () => (img.currentSrc || img.src) === src;
      const url = await resolveFallbackUrl(src);
      if (url && stillWanted()) {
        img.src = url;
        return;
      }
      img.dataset.artDone = '1';
      img.src = ARTWORK_PLACEHOLDER;
    };

    const onImgError = (e: Event) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (img.dataset.artDone === '1') return;

      const rawSrc = img.getAttribute('src') || '';
      if (!rawSrc || rawSrc.startsWith('data:')) {
        if (rawSrc.startsWith('data:')) return;
        img.dataset.artDone = '1';
        img.src = ARTWORK_PLACEHOLDER;
        return;
      }

      const src = img.currentSrc || img.src || '';
      if (!ART_HOST_RE.test(src)) return;

      if (img.dataset.artRetried !== '1') {
        img.dataset.artRetried = '1';
        const probe = new Image();
        probe.onload = () => {
          img.src = src;
        };
        probe.onerror = () => {
          if (img.dataset.artRetried2 !== '1') {
            img.dataset.artRetried2 = '1';
            setTimeout(() => {
              img.src = src;
            }, 800);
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

  // 1. Initialize Audio Engine once and keep it alive site-wide
  useEffect(() => {
    if (!audioRef.current) return;

    const engine = new MusicAudioEngine(audioRef.current, {
      onTimeUpdate: (curTime, dur) => {
        setTime(curTime, dur);
        replayRecorder.onPlayTick();
        if (Math.abs(curTime - playbackHealthRef.current.lastTime) >= 0.15) {
          playbackHealthRef.current.lastTime = curTime;
          playbackHealthRef.current.lastProgressAt = Date.now();
          playbackHealthRef.current.nudgedForCurrentStall = false;
        }
        if (dur && dur >= 15 && curTime >= 5) {
          const remaining = dur - curTime;
          const xfActive = engine.hasPendingNext() || engine.isCrossfadeLive();
          if (!xfActive && remaining > 0.05 && remaining <= 1.4) {
            engine.startFadeOut(Math.min(1400, remaining * 1000));
          } else if (remaining > 1.4 && engine.isFaded()) {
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

    engine.setVolume(volume);
    engine.setMuted(isMuted);
    engine.setPlaybackRate(playbackRate);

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

    const unsubExt = extensionBridge.subscribe((status) => {
      setExtensionConnected(status.available);
    });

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const armCrossfadeChannel = () => {
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const engine = engineRef.current;
    const st = useMusicPlayerStore.getState();
    if (!engine || !st.crossfade || st.shuffle) return;
    if (engine.activeMode !== 'html5' || engine.isCrossfadeLive() || engine.hasPendingNext()) return;
    const cur = st.currentTrack;
    if (!cur || cur.isLive) return;
    if (st.repeatMode === 'one' || st.sleepTimerMode === 'trackEnd') return;
    if (st.queueIndex >= st.queue.length - 1 && st.repeatMode !== 'all') return;
    let idx = st.queueIndex + 1;
    if (idx >= st.queue.length) idx = 0;
    const nxt = st.queue[idx];
    if (!nxt || nxt.id === cur.id || nxt.isLive) return;
    void resolveQuickStream(nxt)
      .then((res) => {
        const e = engineRef.current;
        const now = useMusicPlayerStore.getState();
        if (!res || !e || e.isCrossfadeLive() || e.hasPendingNext()) return;
        if (now.currentTrack?.id !== cur.id || now.playbackStatus === 'paused') return;
        e.armNextTrack(nxt.id, res.url, res.isDash);
      })
      .catch(() => {});
  };

  // 2. Respond to track changes & resolve offline cache / live / progressive / fallback streams
  useEffect(() => {
    if (!currentTrack || !engineRef.current) return;
    if (playbackStatus === 'idle' && trackPlayNonce === 0) return;

    const currentKey = `${currentTrack.id}:${trackPlayNonce}`;
    if (playbackHealthRef.current.trackKey !== currentKey) {
      if (Date.now() - lastErrorAdvanceAtRef.current > 2500) {
        errorStreakRef.current = 0;
      }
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
        const promotedId = engineRef.current?.consumePromotedTrackId();
        const wasPromoted = !!promotedId && promotedId === currentTrack.id;
        if (wasPromoted) {
          revokePreviousOfflineBlobUrl();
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

        if (!currentTrack.isLive && currentTrack.artist && currentTrack.title) {
          fetchLyrics(currentTrack.artist, currentTrack.title, currentTrack.duration, currentTrack.youtubeId)
            .then((lyrics) => {
              if (!isCancelled && lyrics) {
                useMusicPlayerStore.getState().setLyrics(lyrics);
                useMusicPlayerStore.getState().setIsLoadingLyrics(false);
              }
            })
            .catch(() => {});
        }

        const finishLoadedPlayback = (tier: StreamSourceTier, skipSetPlaying = false) => {
          playbackHealthRef.current.activeTier = tier;
          playbackHealthRef.current.lastProgressAt = Date.now();
          applyRecoverySeekIfNeeded();

          const isGuest = !!listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost;
          const pending = pendingRemoteRef.current;
          if (isGuest && pending && pending.trackId === currentTrack.id) {
            pendingRemoteRef.current = null;
            const posSec =
              listenTogetherClient.computePlayheadMs(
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

          prefetchUpcomingStreams();
          armCrossfadeChannel();
        };

        // 0. OFFLINE CACHE FIRST: instant playback without network calls
        if (!currentTrack.isLive && !failedTiers.has('offline')) {
          try {
            const offline = await getCachedAudioUrl(currentTrack.id);
            if (offline?.url && engineRef.current) {
              if (isCancelled) {
                try { URL.revokeObjectURL(offline.url); } catch {}
                return;
              }
              revokePreviousOfflineBlobUrl(offline.url);
              offlineBlobUrlRef.current = offline.url;
              await engineRef.current.loadStream(offline.url, false, currentTrack.id);
              if (!isCancelled) {
                const qLabel = offline.entry.qualityLabel || 'Offline Cached';
                useMusicPlayerStore.getState().setActiveStreamInfo({
                  label: qLabel.includes('Offline') ? qLabel : `${qLabel} · Offline`,
                  isLossless: /flac|lossless/i.test(qLabel),
                });
                finishLoadedPlayback('offline');
                return;
              }
            }
          } catch (offErr) {
            console.warn('Offline cached playback failed, falling back online:', offErr);
          }
        }
        if (isCancelled) return;
        revokePreviousOfflineBlobUrl();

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

        // 1b. SoundCloud imports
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

        // 2. HI-RES lossless resolver (only leads when user explicitly chooses Lossless)
        const qualityPref = useMusicPlayerStore.getState().audioQuality;
        if (
          !failedTiers.has('hires') &&
          qualityPref === 'lossless' &&
          currentTrack.title &&
          currentTrack.artist &&
          !currentTrack.isLive
        ) {
          try {
            const hires = await tryHiresStream(currentTrack.title, currentTrack.artist, currentTrack.duration, 'lossless');
            if (hires?.url && engineRef.current && !isCancelled) {
              await engineRef.current.loadStream(hires.url, false, currentTrack.id);
              if (!isCancelled) {
                const m = hires.meta;
                const isFlac = m.codec === 'flac' || m.container === 'flac';
                const flacLabel = isFlac
                  ? m.sampleRate
                    ? `FLAC ${m.bitDepth ? `${m.bitDepth}-bit/` : ''}${Math.round(m.sampleRate / 100) / 10}kHz`
                    : 'FLAC'
                  : m.quality || 'Hi-res audio';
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

        // 3. Direct InnerTube / /api/stream (fast native audio)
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

        // 4. YouTube iframe player fallback (fast embedded fallback)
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
          return false;
        };

        if (!failedTiers.has('youtube')) {
          let videoId = currentTrack.youtubeId;
          if (!videoId && (currentTrack.title || currentTrack.artist)) {
            try {
              videoId = (await resolveVideoId(currentTrack)) || undefined;
              if (videoId) resolvedYtIdRef.current = { trackId: currentTrack.id, youtubeId: videoId };
            } catch {}
          }
          if (isCancelled) return;
          if (videoId && (await tryYouTube(videoId))) return;
          if (isCancelled) return;
          if (videoId) {
            const altId = await resolveAlternateVideoId(currentTrack, videoId);
            if (isCancelled) return;
            if (altId && (await tryYouTube(altId))) return;
          }
        }
        if (isCancelled) return;

        // 4b. Multi-source catalog fallback when direct YouTube & iframe both fail
        if (
          !failedTiers.has('hires') &&
          qualityPref !== 'lossless' &&
          currentTrack.title &&
          currentTrack.artist &&
          !currentTrack.isLive
        ) {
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
                emitPlaybackNotice(`Switched to backup source${m.provider ? ` (${m.provider})` : ''}`, 'warning');
                finishLoadedPlayback('hires');
                return;
              }
            }
          } catch {}
        }
        if (isCancelled) return;

        // 5. Audius Open Network
        if (!failedTiers.has('audius') && currentTrack.title && currentTrack.artist) {
          try {
            const audiusStream = await getAudiusAudioStream(currentTrack.title, currentTrack.artist);
            if (audiusStream && engineRef.current) {
              await engineRef.current.loadStream(audiusStream, false, currentTrack.id);
              if (!isCancelled) {
                useMusicPlayerStore.getState().setActiveStreamInfo({ label: 'Audius', isLossless: false });
                emitPlaybackNotice('Switched to Audius backup stream', 'warning');
                finishLoadedPlayback('audius');
                return;
              }
            }
          } catch {}
        }
        if (isCancelled) return;

        // 6. Apple iTunes AAC preview fallback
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
            emitPlaybackNotice('Playing 30s preview (full stream unavailable)', 'warning');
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

    void loadAndPlay();

    return () => {
      isCancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id, trackPlayNonce, recoveryNonce]);

  // 2a. Mid-song playback stall watchdog
  useEffect(() => {
    const watchdog = window.setInterval(() => {
      const engine = engineRef.current;
      const st = useMusicPlayerStore.getState();
      if (!engine || !st.currentTrack || st.currentTrack.isLive) return;
      if (isRecoveringRef.current) return;

      const health = engine.getPlaybackHealth();
      if (health.intentionalPause) return;

      const isMidSongBuffering = st.playbackStatus === 'loading' && playbackHealthRef.current.lastTime > 3;
      if (st.playbackStatus !== 'playing' && !isMidSongBuffering) return;

      if (Math.abs(health.currentTime - playbackHealthRef.current.lastTime) >= 0.2) {
        playbackHealthRef.current.lastTime = health.currentTime;
        playbackHealthRef.current.lastProgressAt = Date.now();
        playbackHealthRef.current.nudgedForCurrentStall = false;
        return;
      }

      const stalledForMs = Date.now() - playbackHealthRef.current.lastProgressAt;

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

      if (stalledForMs >= 10_000) {
        recoverCurrentTrackPlayback('stall-timeout', health.currentTime);
      }
    }, 2000);

    return () => window.clearInterval(watchdog);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2b. Crossfade trigger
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackStatus]);

  // Re-publish Discord presence whenever playback (re)starts
  useEffect(() => {
    if (playbackStatus !== 'playing' || !currentTrack) return;
    extensionBridge.updateDiscordRpc({
      title: currentTrack.title,
      artist: currentTrack.artist,
      duration: currentTrack.duration,
      artwork: currentTrack.artwork,
    });
  }, [playbackStatus, currentTrack]);

  // 3b. Auto-advance past tracks that fail on every source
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
      lastErrorAdvanceAtRef.current = Date.now();
      void advance();
    }, 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playbackStatus]);

  // 3c. Sleep timer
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

  const handleSeek = (seconds: number) => {
    const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    if (engineRef.current) {
      engineRef.current.seek(safeSec);
      // Update store clock directly (without looping back into engine controls)
      useMusicPlayerStore.setState({ currentTime: safeSec });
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

  const handleUnlockPartyAudio = async () => {
    useListenTogetherStore.getState().setAutoplayBlocked(false);
    const engine = engineRef.current;
    engine?.unlockForAutoplay();
    const st = useMusicPlayerStore.getState();
    const cur = st.currentTrack;
    const htmlAudioReady =
      engine?.activeMode === 'html5' && (audioRef.current?.readyState ?? 0) >= 2 && !!audioRef.current?.currentSrc;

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

  // Register shared engine controls for UI components everywhere on the site
  useEffect(() => {
    registerMusicEngineControls({
      seek: handleSeek,
      unlockAudio: () => {
        void handleUnlockPartyAudio();
      },
      unlockForAutoplay: () => {
        engineRef.current?.unlockForAutoplay();
      },
      getSteeredClock: () => engineRef.current?.steeredClock ?? null,
    });
    return () => registerMusicEngineControls(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 6. Listen Together sync — stays active across routes
  useEffect(() => {
    const client = listenTogetherClient;

    const publishCurrentState = (to?: string) => {
      const st = useMusicPlayerStore.getState();
      const lt = useListenTogetherStore.getState();
      if (!st.currentTrack) return;
      const extraYtId =
        resolvedYtIdRef.current?.trackId === st.currentTrack.id
          ? resolvedYtIdRef.current.youtubeId
          : undefined;
      const sharedTrack = compactTrackForParty(
        !st.currentTrack.youtubeId && extraYtId
          ? { ...st.currentTrack, youtubeId: extraYtId }
          : st.currentTrack
      );
      const compactQ = compactQueueForParty(st.queue, st.queueIndex, 35);
      const voters =
        voteSkipRef.current.trackId === st.currentTrack.id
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
        const clamped =
          dur && Number.isFinite(dur) && dur > 1
            ? Math.max(0, Math.min(dur - 0.5, posSec))
            : Math.max(0, posSec);
        engine.seek(clamped);
        useMusicPlayerStore.setState({ currentTime: clamped });
      }
    };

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
          if (st.playbackStatus === 'loading') pendingRemoteRef.current = nextRemote;
        } else if (payload.action === 'seek' && typeof payload.positionMs === 'number') {
          const nextRemote = {
            trackId: st.currentTrack?.id || '',
            positionMs: payload.positionMs,
            anchorMs: payload.anchorMs ?? Date.now(),
            isPlaying: lastRemoteRef.current?.isPlaying ?? st.playbackStatus === 'playing',
          };
          lastRemoteRef.current = nextRemote;
          if (st.playbackStatus === 'loading') pendingRemoteRef.current = nextRemote;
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
          const posSec =
            typeof payload.positionMs === 'number' && payload.anchorMs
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
        lt.addSystemMessage(`${payload.name || 'Listener'} voted to skip (${votersArr.length}/${required})`);
        if (votersArr.length >= required) {
          voteSkipRef.current = { trackId: '', voters: new Set() };
          lt.setVoteSkipState(null, []);
          void advance();
        } else {
          publishCurrentState();
        }
      }
    });

    const unsubStore = useMusicPlayerStore.subscribe((state, prev) => {
      if (state.trackPlayNonce !== prev.trackPlayNonce && state.currentTrack) {
        intendedPlayingRef.current = true;
      } else if (state.playbackStatus === 'playing') {
        intendedPlayingRef.current = true;
      } else if (state.playbackStatus === 'paused' || state.playbackStatus === 'idle') {
        intendedPlayingRef.current = false;
      }

      if (!client.isCurrentHost || !client.currentPartyCode) return;

      if (state.currentTrack?.id !== prev.currentTrack?.id) {
        voteSkipRef.current = { trackId: state.currentTrack?.id || '', voters: new Set() };
        useListenTogetherStore.getState().setVoteSkipState(state.currentTrack?.id || null, []);
      }

      if (state.trackPlayNonce !== prev.trackPlayNonce && state.currentTrack) {
        publishCurrentState();
        return;
      }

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

      if ((state.queue !== prev.queue || state.queueIndex !== prev.queueIndex) && state.currentTrack) {
        publishCurrentState();
        return;
      }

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

    const heartbeat = window.setInterval(() => {
      if (client.isCurrentHost && client.currentPartyCode) publishCurrentState();
    }, 15_000);

    const handleBeforeUnload = () => {
      client.leaveParty();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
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

  // Re-check pending remote position whenever playback flips to playing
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
      useMusicPlayerStore.setState({ currentTime: posSec });
    }
    if (!p.isPlaying) st.pause();
  }, [playbackStatus]);

  // Auto-extend queue with similar songs
  useEffect(() => {
    if (!currentTrack || currentTrack.isLive) return;
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const { queue, queueIndex } = useMusicPlayerStore.getState();
    if (queue.length - queueIndex <= 3) void extendQueueWithRadio(currentTrack);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  return <audio ref={audioRef} preload="auto" className="hidden" />;
};

export default GlobalMusicRuntime;
