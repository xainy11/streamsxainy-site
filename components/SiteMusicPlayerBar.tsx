import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play,
  Pause,
  SkipForward,
  Music,
  Loader2,
  X,
  HardDriveDownload,
  Users,
  Radio,
} from 'lucide-react';
import {
  useMusicPlayerStore,
  getMusicEngineControls,
} from '../src/modules/music/store/useMusicPlayerStore';
import { useOfflineCacheStore } from '../src/modules/music/api/offlineCache';
import { useListenTogetherStore } from '../src/modules/music/store/useListenTogetherStore';
import { listenTogetherClient } from '../src/modules/music/api/listenTogether';

const formatShortTime = (secs: number) => {
  if (!secs || !Number.isFinite(secs) || secs <= 0) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

export const SiteMusicPlayerBar: React.FC = () => {
  const navigate = useNavigate();

  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const playbackStatus = useMusicPlayerStore((s) => s.playbackStatus);
  const currentTime = useMusicPlayerStore((s) => s.currentTime);
  const duration = useMusicPlayerStore((s) => s.duration);
  const trackPlayNonce = useMusicPlayerStore((s) => s.trackPlayNonce);
  const togglePlayPause = useMusicPlayerStore((s) => s.togglePlayPause);
  const pause = useMusicPlayerStore((s) => s.pause);
  const nextTrack = useMusicPlayerStore((s) => s.nextTrack);
  const seek = useMusicPlayerStore((s) => s.seek);

  const partyCode = useListenTogetherStore((s) => s.activeCode);
  const partyIsHost = useListenTogetherStore((s) => s.isHost);
  const roomControlMode = useListenTogetherStore((s) => s.roomSettings.controlMode);
  const isCachedOffline = useOfflineCacheStore((s) =>
    currentTrack ? Boolean(s.cachedIds[currentTrack.id]) : false
  );

  // Allow dismissing the bar without erasing stored session; re-appears automatically when track plays/changes
  const [dismissedAtNonce, setDismissedAtNonce] = useState<number | null>(null);
  const [dismissedWhileIdle, setDismissedWhileIdle] = useState(false);

  useEffect(() => {
    if (playbackStatus === 'playing' || playbackStatus === 'loading') {
      setDismissedAtNonce(null);
      setDismissedWhileIdle(false);
    }
  }, [playbackStatus, trackPlayNonce]);

  if (!currentTrack) return null;
  if (dismissedWhileIdle || (dismissedAtNonce !== null && dismissedAtNonce === trackPlayNonce && playbackStatus !== 'playing')) {
    return null;
  }

  const totalDur = duration || currentTrack.duration || 0;
  const pct =
    currentTrack.isLive || totalDur <= 0
      ? playbackStatus === 'playing'
        ? 100
        : 0
      : Math.min(100, Math.max(0, (currentTime / totalDur) * 100));

  const isGuestRestricted =
    Boolean(partyCode) && !partyIsHost && roomControlMode === 'host';
  const isOpenDjGuest =
    Boolean(partyCode) && !partyIsHost && roomControlMode === 'everyone';

  const handleTogglePlay = () => {
    if (isGuestRestricted) return;
    if (isOpenDjGuest) {
      listenTogetherClient.requestRemoteControl(
        playbackStatus === 'playing' ? 'pause' : 'play'
      );
      return;
    }
    togglePlayPause();
  };

  const handleNext = () => {
    if (isGuestRestricted) return;
    if (isOpenDjGuest) {
      listenTogetherClient.requestRemoteControl('next');
      return;
    }
    nextTrack();
  };

  const handleSeekBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (currentTrack.isLive || totalDur <= 0 || isGuestRestricted) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetSec = ratio * totalDur;
    if (isOpenDjGuest) {
      listenTogetherClient.requestRemoteControl('seek', {
        positionMs: Math.round(targetSec * 1000),
      });
      return;
    }
    const ctrl = getMusicEngineControls();
    if (ctrl) ctrl.seek(targetSec);
    else seek(targetSec);
  };

  const handleDismiss = () => {
    if (playbackStatus === 'playing' || playbackStatus === 'loading') {
      pause();
    }
    setDismissedAtNonce(trackPlayNonce);
    setDismissedWhileIdle(true);
  };

  return (
    <aside
      aria-label="Site-wide mini music player"
      className="fixed bottom-[calc(0.85rem+env(safe-area-inset-bottom))] lg:bottom-5 right-3 left-3 sm:left-auto sm:w-[376px] z-40 rounded-2xl bg-[var(--bg-card)]/92 backdrop-blur-2xl border border-[var(--border-color)] shadow-[0_18px_50px_rgba(0,0,0,0.45)] overflow-hidden transition-all duration-200"
    >
      {/* Interactive Slim Seek Bar along top border */}
      <div
        role="slider"
        aria-label="Seek audio position"
        aria-valuemin={0}
        aria-valuemax={Math.round(totalDur)}
        aria-valuenow={Math.round(currentTime)}
        tabIndex={currentTrack.isLive ? -1 : 0}
        onClick={handleSeekBarClick}
        className={`h-1.5 w-full bg-[var(--glass-bg)] ${
          currentTrack.isLive || isGuestRestricted ? 'cursor-default' : 'cursor-pointer group'
        }`}
      >
        <div
          className="h-full bg-[rgb(var(--primary-color))] transition-[width] duration-200 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="px-3 py-2.5 flex items-center gap-3">
        {/* Artwork + Open Music Studio */}
        <button
          type="button"
          onClick={() => navigate('/music')}
          className="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 bg-black/40 border border-[var(--border-subtle)] cursor-pointer group"
          title="Open StreamHub Music"
        >
          {currentTrack.artwork ? (
            <img
              src={currentTrack.artwork}
              alt={currentTrack.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
              <Music className="w-5 h-5" />
            </div>
          )}
        </button>

        {/* Metadata */}
        <button
          type="button"
          onClick={() => navigate('/music')}
          className="flex-1 min-w-0 text-left cursor-pointer"
          title="Return to StreamHub Music"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs sm:text-sm font-bold text-[var(--text-main)] truncate">
              {currentTrack.title}
            </span>
            {isCachedOffline && (
              <span
                title="Playing from offline cache"
                className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[9px] font-bold uppercase tracking-wider"
              >
                <HardDriveDownload className="w-2.5 h-2.5" />
                Offline
              </span>
            )}
            {currentTrack.isLive && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[9px] font-bold uppercase tracking-wider">
                <Radio className="w-2.5 h-2.5" />
                Live
              </span>
            )}
            {partyCode && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[rgba(var(--primary-color),0.15)] border border-[rgba(var(--primary-color),0.35)] text-[rgb(var(--primary-color))] text-[9px] font-bold uppercase tracking-wider">
                <Users className="w-2.5 h-2.5" />
                {partyCode}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] truncate mt-0.5">
            <span className="truncate">{currentTrack.artist || 'StreamHub Music'}</span>
            {!currentTrack.isLive && totalDur > 0 && (
              <span className="shrink-0 font-mono text-[10px] opacity-80">
                · {formatShortTime(currentTime)}/{formatShortTime(totalDur)}
              </span>
            )}
          </div>
        </button>

        {/* Transport Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isGuestRestricted}
            aria-label={playbackStatus === 'playing' ? 'Pause music' : 'Play music'}
            className="w-9 h-9 rounded-full bg-[rgb(var(--primary-color))] text-white hover:brightness-110 disabled:opacity-40 flex items-center justify-center shadow-sm transition-all cursor-pointer"
          >
            {playbackStatus === 'loading' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : playbackStatus === 'playing' ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={isGuestRestricted}
            aria-label="Next track"
            className="w-8 h-8 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg)] disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Pause and hide mini player"
            title="Pause & hide"
            className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--glass-bg)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};

export default SiteMusicPlayerBar;
