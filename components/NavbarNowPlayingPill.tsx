import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Play, Pause, Music, X } from 'lucide-react';
import { useMusicPlayerStore } from '../src/modules/music/store/useMusicPlayerStore';
import { clearMusicAutoResume } from '../services/musicAutoPause';

/**
 * Compact Now Playing pill rendered inside the site Navbar outside /music.
 * Replaces the bulky bottom player bar over Cinema/Sports pages.
 */
export const NavbarNowPlayingPill: React.FC = () => {
  const navigate = useNavigate();
  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const playbackStatus = useMusicPlayerStore((s) => s.playbackStatus);

  const isActive =
    currentTrack &&
    (playbackStatus === 'playing' || playbackStatus === 'loading' || playbackStatus === 'paused');

  if (!isActive || !currentTrack) return null;

  const isPlaying = playbackStatus === 'playing' || playbackStatus === 'loading';

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearMusicAutoResume();
    useMusicPlayerStore.getState().togglePlayPause();
  };

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearMusicAutoResume();
    useMusicPlayerStore.getState().pause();
    useMusicPlayerStore.setState({ currentTrack: null, playbackStatus: 'idle' });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => navigate('/music')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate('/music');
        }
      }}
      title={`${currentTrack.title} — ${currentTrack.artist || 'Xainy Music'} (click to open Music)`}
      className="hidden sm:flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[#FA2D48]/50 transition-colors max-w-[185px] lg:max-w-[210px] shrink-0 cursor-pointer group"
    >
      {currentTrack.artwork ? (
        <img
          src={currentTrack.artwork}
          alt=""
          referrerPolicy="no-referrer"
          className="w-6 h-6 rounded-full object-cover shrink-0"
        />
      ) : (
        <span className="w-6 h-6 rounded-full bg-[#FA2D48]/15 text-[#FA2D48] flex items-center justify-center shrink-0">
          <Music className="w-3 h-3" />
        </span>
      )}

      <span className="min-w-0 flex-1 text-[11px] font-semibold text-[var(--text-main)] truncate">
        {currentTrack.title}
      </span>

      <button
        type="button"
        onClick={handleToggle}
        aria-label={isPlaying ? 'Pause music' : 'Resume music'}
        className="w-6 h-6 rounded-full bg-[#FA2D48] hover:bg-[#ff425b] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
      >
        {isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-0.5" />}
      </button>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Stop and hide music pill"
        className="w-5 h-5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};
