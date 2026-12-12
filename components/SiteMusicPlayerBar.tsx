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
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import {
  useMusicPlayerStore,
  getMusicEngineControls,
} from '../src/modules/music/store/useMusicPlayerStore';
import { useOfflineCacheStore } from '../src/modules/music/api/offlineCache';
import { useListenTogetherStore } from '../src/modules/music/store/useListenTogetherStore';
import { listenTogetherClient } from '../src/modules/music/api/listenTogether';

const COMPACT_STORAGE_KEY = 'xainy_mini_player_compact';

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

  // Default to compact corner pill in cinema tabs so it stays unobtrusive over content
  const [compact, setCompact] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(COMPACT_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Allow dismissing the bar without erasing stored session; re-appears automatically when a track plays
  const [dismissedAtNonce, setDismissedAtNonce] = useState<number | null>(null);
  const [dismissedWhileIdle, setDismissedWhileIdle] = useState(false);

  useEffect(() => {
    if (playbackStatus === 'playing' || playbackStatus === 'loading') {
      setDismissedAtNonce(null);
      setDismissedWhileIdle(false);
    }
  }, [playbackStatus, trackPlayNonce]);

  const toggleCompact = () => {
    setCompact((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COMPACT_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  if (!currentTrack) return null;
  // Never pop up uninvited on cinema tabs from an idle localStorage track
  if (playbackStatus === 'idle' && trackPlayNonce === 0 && !partyCode) return null;
  if (
    dismissedWhileIdle ||
    (dismissedAtNonce !== null &&
      dismissedAtNonce === trackPlayNonce &&
      playbackStatus !== 'playing')
  ) {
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

  if (compact) {
    return (
      <aside
        aria-label="Compact mini music player"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5 right-3 sm:right-5 z-40 max-w-[calc(100vw-1.5rem)] rounded-full bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--border-subtle)] shadow-[0_10px_28px_rgba(11,11,13,0.14)] dark:shadow-[0_14px_36px_rgba(0,0,0,0.55)] pl-1.5 pr-2 py-1.5 flex items-center gap-2 transition-all duration-200"
      >
        <button
          type="button"
          onClick={() => navigate('/music')}
          className="relative w-8 h-8 rounded-full overflow-hidden shrink-0 bg-[var(--bg-hover)] border border-[var(--border-subtle)] cursor-pointer group"
          title="Open Xainy Music"
        >
          {currentTrack.artwork ? (
            <img
              src={currentTrack.artwork}
              alt={currentTrack.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
              <Music className="w-3.5 h-3.5" />
            </div>
          )}
          {playbackStatus === 'playing' && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-[rgb(var(--primary-color))] ring-2 ring-[var(--bg-card)]"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => navigate('/music')}
          className="min-w-0 max-w-[120px] sm:max-w-[148px] text-left cursor-pointer"
          title={`${currentTrack.title} — Open Xainy Music`}
        >
          <span className="block text-xs font-semibold text-[var(--text-main)] truncate leading-tight">
            {currentTrack.title}
          </span>
          <span className="block text-[10px] text-[var(--text-muted)] truncate leading-tight">
            {partyCode ? `Party ${partyCode}` : currentTrack.artist || 'Xainy Music'}
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isGuestRestricted}
            aria-label={playbackStatus === 'playing' ? 'Pause music' : 'Play music'}
            className="w-7 h-7 rounded-full bg-[var(--text-main)] text-[var(--bg-main)] hover:opacity-90 disabled:opacity-40 flex items-center justify-center transition-opacity cursor-pointer"
          >
            {playbackStatus === 'loading' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : playbackStatus === 'playing' ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={isGuestRestricted}
            aria-label="Next track"
            className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleCompact}
            aria-label="Expand mini player"
            title="Expand player"
            className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Pause and hide mini player"
            title="Pause & hide"
            className="w-6 h-6 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="Site-wide mini music player"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-5 right-3 left-3 sm:left-auto sm:w-[356px] z-40 rounded-xl bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--border-subtle)] shadow-[0_14px_40px_rgba(11,11,13,0.16)] dark:shadow-[0_18px_50px_rgba(0,0,0,0.55)] overflow-hidden transition-all duration-200"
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
        className={`h-1.5 w-full bg-[var(--bg-hover)] ${
          currentTrack.isLive || isGuestRestricted ? 'cursor-default' : 'cursor-pointer'
        }`}
      >
        <div
          className="h-full bg-[rgb(var(--primary-color))] transition-[width] duration-200 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="px-3 py-2.5 flex items-center gap-2.5">
        {/* Artwork + Open Music Studio */}
        <button
          type="button"
          onClick={() => navigate('/music')}
          className="relative w-10 h-10 rounded-md overflow-hidden shrink-0 bg-[var(--bg-hover)] border border-[var(--border-subtle)] cursor-pointer group"
          title="Open Xainy Music"
        >
          {currentTrack.artwork ? (
            <img
              src={currentTrack.artwork}
              alt={currentTrack.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[var(--text-muted)]">
              <Music className="w-4 h-4" />
            </div>
          )}
        </button>

        {/* Metadata */}
        <button
          type="button"
          onClick={() => navigate('/music')}
          className="flex-1 min-w-0 text-left cursor-pointer"
          title="Return to Xainy Music"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-xs sm:text-[13px] font-bold text-[var(--text-main)] truncate">
              {currentTrack.title}
            </span>
            {isCachedOffline && (
              <span
                title="Playing from offline cache"
                className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-[9px] font-bold uppercase tracking-wider"
              >
                <HardDriveDownload className="w-2.5 h-2.5" />
                Offline
              </span>
            )}
            {currentTrack.isLive && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-400 text-[9px] font-bold uppercase tracking-wider">
                <Radio className="w-2.5 h-2.5" />
                Live
              </span>
            )}
            {partyCode && (
              <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[rgba(var(--primary-color),0.14)] border border-[rgba(var(--primary-color),0.3)] text-[rgb(var(--primary-color))] text-[9px] font-bold uppercase tracking-wider">
                <Users className="w-2.5 h-2.5" />
                {partyCode}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] truncate mt-0.5">
            <span className="truncate">{currentTrack.artist || 'Xainy Music'}</span>
            {!currentTrack.isLive && totalDur > 0 && (
              <span className="shrink-0 font-mono text-[10px] opacity-85 tabular-nums">
                · {formatShortTime(currentTime)}/{formatShortTime(totalDur)}
              </span>
            )}
          </div>
        </button>

        {/* Transport Controls */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isGuestRestricted}
            aria-label={playbackStatus === 'playing' ? 'Pause music' : 'Play music'}
            className="w-8 h-8 rounded-full bg-[var(--text-main)] text-[var(--bg-main)] hover:opacity-90 disabled:opacity-40 flex items-center justify-center transition-opacity cursor-pointer"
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
            className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-40 flex items-center justify-center transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleCompact}
            aria-label="Minimize mini player"
            title="Minimize to pill"
            className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Pause and hide mini player"
            title="Pause & hide"
            className="w-7 h-7 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};

export default SiteMusicPlayerBar;
