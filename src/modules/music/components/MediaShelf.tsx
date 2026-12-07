import React, { useRef } from 'react';
import { Play, Pause, ChevronLeft, ChevronRight, ListPlus } from 'lucide-react';
import { MusicTrack } from '../types';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import { getPlaylistArtwork, makePlaylistCoverSvg } from '../api/ytmParse';

export interface ShelfItem {
  id: string;
  title: string;
  subtitle: string;
  artwork: string;
  badge?: string;
  tracks?: MusicTrack[];
  onClick?: () => void;
}

interface MediaShelfProps {
  title: string;
  subtitle?: string;
  items: ShelfItem[];
  aspectRatio?: 'square' | 'video' | 'portrait';
  onPlayAll?: () => void;
}

export const MediaShelf: React.FC<MediaShelfProps> = ({
  title,
  subtitle,
  items,
  aspectRatio = 'square',
  onPlayAll,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const setTrack = useMusicPlayerStore(state => state.setTrack);
  const appendToQueue = useMusicPlayerStore(state => state.appendToQueue);
  const currentTrack = useMusicPlayerStore(state => state.currentTrack);
  const playbackStatus = useMusicPlayerStore(state => state.playbackStatus);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const offset = direction === 'left' ? -480 : 480;
      scrollRef.current.scrollBy({ left: offset, behavior: 'smooth' });
    }
  };

  const handlePlayItem = (e: React.MouseEvent, item: ShelfItem) => {
    e.stopPropagation();
    if (item.tracks && item.tracks.length > 0) {
      setTrack(item.tracks[0], item.tracks);
    } else if (item.onClick) {
      item.onClick();
    }
  };

  const hasHeader = Boolean(title || subtitle || onPlayAll);

  return (
    <div 
      className={`${hasHeader ? 'space-y-3.5' : ''} group/shelf`}
    >
      {/* Shelf Header */}
      {hasHeader && (
      <div className="flex items-end justify-between px-1">
        <div>
          {subtitle && (
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#8e8e93] font-mono mb-0.5">
              {subtitle}
            </p>
          )}
          <h3 className="text-xl sm:text-2xl font-black text-white tracking-tight">
            {title}
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Play-all */}
          {onPlayAll && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onPlayAll(); }}
              aria-label={`Play all in ${title || 'shelf'}`}
              className="w-9 h-9 rounded-full bg-[#ff5500] hover:bg-[#ff6600] text-white flex items-center justify-center shadow-lg opacity-0 group-hover/shelf:opacity-100 translate-y-1 group-hover/shelf:translate-y-0 transition-all duration-200 cursor-pointer"
              title="Play all"
            >
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </button>
          )}
          {/* Scroll Arrows */}
          <div className="flex items-center gap-1 opacity-0 group-hover/shelf:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={() => scroll('left')}
            aria-label="Scroll shelf left"
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="Scroll left"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scroll('right')}
            aria-label="Scroll shelf right"
            className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="Scroll right"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          </div>
        </div>
      </div>
      )}

      {/* Scroller Container */}
      <div 
        ref={scrollRef}
        className="flex items-start gap-4 overflow-x-auto pb-4 pt-1 am-scrollbar scroll-smooth"
        style={{ fontFamily: 'var(--bitchord-font)' }}
      >
        {items.map((item) => {
          const isThisPlaying =
            playbackStatus === 'playing' &&
            !!item.tracks?.some(t => t.id === currentTrack?.id);
          return (
          <div
            key={item.id}
            role="group"
            aria-label={item.title}
            className="w-40 sm:w-48 shrink-0 group relative text-left"
          >
            {/* Artwork Container: Apple Music perfectly square with 6-8px border radius */}
            <div className={`relative w-full ${
              aspectRatio === 'video' ? 'aspect-video' : 'aspect-square'
            } rounded-[8px] overflow-hidden bg-[#18181b] border border-white/10 shadow-md mb-2 transition-all duration-200 group-hover:scale-[1.02] group-hover:shadow-xl`}>
              <button
                type="button"
                onClick={item.onClick}
                aria-label={item.title}
                className="block w-full h-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <img 
                  src={getPlaylistArtwork(item.artwork, item.tracks, item.title)} 
                  alt={item.title} 
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.dataset.fallbackApplied) return;
                    img.dataset.fallbackApplied = '1';
                    img.src = makePlaylistCoverSvg(item.title);
                  }}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" 
                />
                <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity" />
              </button>

              {/* Badge */}
              {item.badge && (
                <div className="absolute top-2 left-2 px-2 py-0.5 rounded-[4px] bg-black/70 backdrop-blur-md border border-white/15 text-[10px] font-semibold text-white font-mono pointer-events-none">
                  {item.badge}
                </div>
              )}

              {/* Playing equalizer badge */}
              {isThisPlaying && (
                <div className="absolute bottom-2.5 left-2.5 flex items-end gap-[3px] h-4 px-1.5 py-1 rounded-md bg-black/60 backdrop-blur-sm pointer-events-none">
                  <span className="w-[3px] bg-white rounded-full animate-pulse" style={{ height: '40%' }} />
                  <span className="w-[3px] bg-white rounded-full animate-bounce" style={{ height: '90%', animationDelay: '150ms' }} />
                  <span className="w-[3px] bg-white rounded-full animate-pulse" style={{ height: '60%', animationDelay: '300ms' }} />
                </div>
              )}

              {/* Add to Queue (cards that carry tracks) */}
              {item.tracks && item.tracks.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    appendToQueue(item.tracks!);
                  }}
                  aria-label={`Add ${item.title} to queue`}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 hover:bg-black/80 hover:scale-105 active:scale-95 cursor-pointer z-10"
                  title={`Add ${item.tracks.length > 1 ? `${item.tracks.length} songs` : 'song'} to queue`}
                >
                  <ListPlus className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Play Button Overlay */}
              <button
                type="button"
                onClick={(e) => handlePlayItem(e, item)}
                aria-label={isThisPlaying ? `Pause ${item.title}` : `Play ${item.title}`}
                className={`absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-2xl transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer z-10 ${
                  isThisPlaying
                    ? 'opacity-100 translate-y-0'
                    : 'opacity-0 group-hover:opacity-100 transform translate-y-1 group-hover:translate-y-0'
                }`}
                title={isThisPlaying ? 'Playing' : 'Play'}
              >
                {isThisPlaying ? (
                  <Pause className="w-4 h-4 fill-current ml-0.5 text-black" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5 text-black" />
                )}
              </button>
            </div>

            {/* Title & Subtitle: Left-aligned in solid white, with smaller muted grey artist names below */}
            <button
              type="button"
              onClick={item.onClick}
              className="w-full text-left cursor-pointer"
            >
              <h4 className="text-sm font-semibold text-white truncate text-left group-hover:underline">
                {item.title}
              </h4>
              <p className="text-xs text-[#98989d] truncate mt-0.5 text-left font-normal">
                {item.subtitle}
              </p>
            </button>
          </div>
          );
        })}
      </div>
    </div>
  );
};
