import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Music, Play } from 'lucide-react';
import { useMusicPlayerStore } from '../src/modules/music/store/useMusicPlayerStore';

/**
 * Compact "Pick up listening" card rendered inside the Unified Continue Hub on Home.
 * Subscribes only to currentTrack / recentlyPlayed[0] so Home never re-renders on audio ticks.
 */
export const ContinueHubMusicCard: React.FC = () => {
  const navigate = useNavigate();
  const currentTrack = useMusicPlayerStore((s) => s.currentTrack);
  const recentFirst = useMusicPlayerStore((s) => s.recentlyPlayed[0]);
  const track = currentTrack || recentFirst;

  if (!track) return null;

  const handlePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    useMusicPlayerStore.getState().playTrack(track, [track]);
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
      className="snap-start relative w-64 sm:w-72 shrink-0 bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[#FA2D48]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FA2D48] rounded-lg overflow-hidden group cursor-pointer transition-colors duration-200 flex flex-col"
    >
      <div className="relative aspect-video w-full bg-[#1a1a1f] overflow-hidden flex items-center justify-center">
        {track.artwork ? (
          <img
            src={track.artwork}
            alt={track.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            loading="lazy"
          />
        ) : (
          <Music className="w-10 h-10 text-[#FA2D48]/70" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />

        <button
          type="button"
          onClick={handlePlay}
          aria-label={`Play ${track.title}`}
          title={`Play ${track.title}`}
          className="absolute inset-0 m-auto w-10 h-10 rounded-full bg-[#FA2D48] hover:bg-[#ff425b] text-white flex items-center justify-center shadow-lg transition-transform group-hover:scale-105 cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </button>

        <span className="absolute bottom-2 left-2.5 text-[11px] font-mono font-semibold text-white/95 bg-black/75 px-2 py-0.5 rounded-md border border-white/10 inline-flex items-center gap-1">
          <Music className="w-3 h-3 text-[#FA2D48]" />
          Music
        </span>
      </div>

      <div className="p-3.5 flex flex-col justify-between flex-1">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-main)] truncate group-hover:text-[#FA2D48] transition-colors">
            {track.title}
          </h3>
          <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
            {track.artist || 'Xainy Music'}
          </p>
        </div>
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono">
          <span>{currentTrack?.id === track.id ? 'Last playing' : 'Recently played'}</span>
          <span className="text-[#FA2D48] font-semibold">Resume</span>
        </div>
      </div>
    </div>
  );
};
