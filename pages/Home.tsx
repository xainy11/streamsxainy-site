import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  getTrending,
  getTrendingWeek,
  getPopularMovies,
  getPopularTV,
  getTopRatedMovies,
  getTopRatedTV,
  getNowPlayingMovies,
  getUpcomingMovies,
  getVideos,
} from '../services/tmdb';
import {
  getProgress,
  removeFromWatchlist,
  addToWatchlist,
  isInWatchlist,
  saveProgress,
  removeFromProgress,
} from '../services/storage';
import { pauseMusicForVideo } from '../services/musicAutoPause';
import {
  resolveMediaImageUrl,
  formatPlaybackClock,
  computeWatchProgressPercent,
  formatHeroMetadataParts,
  curateHeroSlides,
} from '../services/homeHelpers';
import { TMDBResult, MediaType, ContinueWatchingItem } from '../types';
import { MediaCard } from '../components/MediaCard';
import { StreamingProvidersShowcase } from '../components/StreamingProvidersShowcase';
import {
  TMDB_BACKDROP_W1280,
  TMDB_BACKDROP_W780,
  TMDB_BACKDROP_W300,
  BACKDROP_FALLBACK_SVG,
} from '../constants';
import {
  Play, Info, Star, ChevronLeft, ChevronRight,
  Plus, Check, Youtube, X, Film, Tv,
  CheckCircle2, ArrowRight, Pause, Flame, Rocket,
  Clapperboard, Smile, Ghost, ShieldAlert, Globe,
  LayoutGrid, Award, Ticket, Trophy, Radio,
  Sparkles, Music2,
} from 'lucide-react';
import { RowSkeleton, Skeleton } from '../components/Skeleton';
import { Reveal } from '../components/Reveal';

interface HomeProps {
  onSelect?: (item: TMDBResult) => void;
}

const TMDB_GENRE_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action & Adventure',
  10762: 'Kids',
  10763: 'News',
  10764: 'Reality',
  10765: 'Sci-Fi & Fantasy',
  10766: 'Soap',
  10767: 'Talk',
  10768: 'War & Politics',
};

const POPULAR_GENRE_HUBS = [
  { id: 28, name: 'Action', sub: 'High-octane Cinema', icon: Flame, iconClass: 'text-orange-400 bg-orange-500/12 border-orange-500/25' },
  { id: 878, name: 'Sci-Fi & Fantasy', sub: 'Worlds Beyond', icon: Rocket, iconClass: 'text-sky-400 bg-sky-500/12 border-sky-500/25' },
  { id: 18, name: 'Drama', sub: 'Character Studies', icon: Clapperboard, iconClass: 'text-amber-400 bg-amber-500/12 border-amber-500/25' },
  { id: 35, name: 'Comedy', sub: 'Feel-Good Picks', icon: Smile, iconClass: 'text-yellow-400 bg-yellow-500/12 border-yellow-500/25' },
  { id: 27, name: 'Horror', sub: 'Midnight Chills', icon: Ghost, iconClass: 'text-rose-400 bg-rose-500/12 border-rose-500/25' },
  { id: 53, name: 'Crime & Thriller', sub: 'Edge of Seat', icon: ShieldAlert, iconClass: 'text-emerald-400 bg-emerald-500/12 border-emerald-500/25' },
  { id: 16, name: 'Animation', sub: 'Worlds in Motion', icon: Film, iconClass: 'text-purple-400 bg-purple-500/15 border-purple-500/30' },
  { id: 99, name: 'Documentary', sub: 'True Stories', icon: Globe, iconClass: 'text-blue-400 bg-blue-500/12 border-blue-500/25' },
];

const PLATFORM_PILLARS = [
  {
    path: '/sports',
    title: 'Live Sports',
    subtitle: 'Match fixtures, real-time scores & multi-view',
    icon: Trophy,
  },
  {
    path: '/livetv',
    title: 'Live TV',
    subtitle: 'Broadcast channels & program guide',
    icon: Radio,
  },
  {
    path: '/anime',
    title: 'Anime',
    subtitle: 'Seasonal simulcasts & studio collections',
    icon: Sparkles,
  },
  {
    path: '/music',
    title: 'StreamHub Music',
    subtitle: 'Hi-res playback, lyrics & Listen Together',
    icon: Music2,
  },
];

// Interactive Horizontal Row with Desktop Left/Right Chevron Controls & Clean Header
const InteractiveRow = React.memo(({
  title,
  eyebrow,
  items,
  viewAllLink,
  onSelect,
}: {
  title: string;
  eyebrow?: string;
  items: TMDBResult[];
  viewAllLink?: string;
  onSelect: (item: TMDBResult) => void;
}) => {
  const navigate = useNavigate();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      setCanScrollLeft(scrollLeft > 20);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 20);
    }
  };

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const offset = scrollRef.current.clientWidth * 0.75;
      scrollRef.current.scrollBy({
        left: direction === 'left' ? -offset : offset,
        behavior: 'smooth',
      });
    }
  };

  if (!items || items.length === 0) return null;

  return (
    <Reveal className="mb-12 relative group/row cv-row">
      <div className="flex items-end justify-between mb-4 px-4 sm:px-6">
        <div className="min-w-0">
          {eyebrow && (
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--primary-color))] block mb-0.5">
              {eyebrow}
            </span>
          )}
          <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)] tracking-tight">
            {title}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {viewAllLink && (
            <button
              type="button"
              onClick={() => navigate(viewAllLink)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5 text-[rgb(var(--primary-color))]" />
            </button>
          )}

          <div className="hidden sm:flex items-center gap-1.5 opacity-0 group-hover/row:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => scroll('left')}
              disabled={!canScrollLeft}
              aria-label="Scroll left"
              className="p-1.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scroll('right')}
              disabled={!canScrollRight}
              aria-label="Scroll right"
              className="p-1.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-all cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={checkScroll}
        className="flex overflow-x-auto overflow-y-hidden overscroll-x-contain space-x-4 px-4 sm:px-6 pb-4 custom-scrollbar scroll-smooth snap-x snap-proximity"
      >
        {items.map((item) => (
          <div key={`${item.media_type || 'media'}-${item.id}`} className="snap-start shrink-0">
            <MediaCard item={item} onClick={onSelect} />
          </div>
        ))}
        <div className="w-4 shrink-0" />
      </div>
    </Reveal>
  );
});

// Clean single-contour geometric vector numerals (0–9 on 140px grid) — zero overlapping font seams
const RANK_DIGIT_PATHS: Record<string, string> = {
  '0': 'M 49 6 C 78 6 91 26 91 70 C 91 114 78 134 49 134 C 20 134 7 114 7 70 C 7 26 20 6 49 6 Z M 49 30 C 35 30 32 42 32 70 C 32 98 35 110 49 110 C 63 110 66 98 66 70 C 66 42 63 30 49 30 Z',
  '1': 'M 36 6 L 60 6 L 60 134 L 34 134 L 34 34 L 10 45 L 10 21 Z',
  '2': 'M 10 44 C 11 19 27 6 49 6 C 72 6 86 20 86 42 C 86 59 77 72 56 92 L 38 110 L 88 110 L 88 134 L 8 134 L 8 114 L 42 79 C 56 64 60 55 60 44 C 60 34 54 29 47 29 C 39 29 34 35 33 46 Z',
  '3': 'M 32 95 C 34 106 40 111 47 111 C 57 111 63 105 63 95 C 63 85 57 79 44 79 L 37 79 L 37 58 L 44 58 C 55 58 60 52 60 42 C 60 34 55 29 47 29 C 40 29 35 34 33 43 L 10 39 C 13 18 27 6 49 6 C 71 6 84 19 84 38 C 84 52 77 61 65 66 C 79 71 88 82 88 97 C 88 120 71 134 48 134 C 24 134 10 120 8 98 Z',
  '4': 'M 50 6 L 76 6 L 76 84 L 92 84 L 92 106 L 76 106 L 76 134 L 52 134 L 52 106 L 8 106 L 8 84 Z M 52 36 L 28 84 L 52 84 Z',
  '5': 'M 18 6 L 82 6 L 82 29 L 37 29 L 34 53 C 39 51 44 50 50 50 C 73 50 88 66 88 91 C 88 118 71 134 46 134 C 23 134 10 120 8 100 L 32 95 C 34 106 39 111 47 111 C 57 111 63 103 63 91 C 63 79 56 72 45 72 C 37 72 32 74 28 77 L 11 71 Z',
  '6': 'M 50 6 L 78 6 L 37 55 C 41 53 46 52 51 52 C 74 52 89 67 89 92 C 89 117 75 134 49 134 C 25 134 8 119 8 92 C 8 66 22 40 50 6 Z M 49 74 C 38 74 32 81 32 93 C 32 105 38 112 49 112 C 60 112 66 105 66 93 C 66 81 60 74 49 74 Z',
  '7': 'M 8 6 L 84 6 L 84 28 L 44 134 L 16 134 L 54 30 L 8 30 Z',
  '8': 'M 48 6 C 72 6 84 19 84 38 C 84 51 78 60 67 65 C 80 71 90 82 90 98 C 90 120 73 134 48 134 C 23 134 6 120 6 98 C 6 82 16 71 29 65 C 18 60 12 51 12 38 C 12 19 24 6 48 6 Z M 48 26 C 38 26 33 32 33 41 C 33 50 38 56 48 56 C 58 56 63 50 63 41 C 63 32 58 26 48 26 Z M 48 76 C 36 76 29 83 29 94 C 29 105 36 112 48 112 C 60 112 67 105 67 94 C 67 83 60 76 48 76 Z',
  '9': 'M 18 134 L 46 134 C 74 100 88 74 88 48 C 88 21 71 6 47 6 C 22 6 7 23 7 48 C 7 73 23 88 45 88 C 51 88 56 86 59 85 Z M 47 28 C 36 28 30 35 30 47 C 30 59 36 66 47 66 C 58 66 64 59 64 47 C 64 35 58 28 47 28 Z',
};

// StreamHub-styled Netflix Top 10 Showcase: oversized sculptural purple-rimmed obsidian SVG numerals overlapping crisp poster cards
const Top10Showcase = React.memo(({
  allTop,
  moviesTop,
  seriesTop,
  onSelect,
}: {
  allTop: TMDBResult[];
  moviesTop: TMDBResult[];
  seriesTop: TMDBResult[];
  onSelect: (item: TMDBResult) => void;
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'movies' | 'series'>('all');
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgBaseId = React.useId().replace(/:/g, '');

  const fillGradId = `${svgBaseId}-rank-fill`;
  const strokeGradId = `${svgBaseId}-rank-stroke`;
  const hoverStrokeGradId = `${svgBaseId}-rank-stroke-hover`;

  const displayItems = useMemo(() => {
    if (activeTab === 'movies') return moviesTop.slice(0, 10);
    if (activeTab === 'series') return seriesTop.slice(0, 10);
    return allTop.slice(0, 10);
  }, [activeTab, allTop, moviesTop, seriesTop]);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      scrollRef.current.scrollBy({
        left: direction === 'left' ? -420 : 420,
        behavior: 'smooth',
      });
    }
  };

  return (
    <Reveal className="mb-12 relative group/top10 z-10 cv-row">
      {/* Shared SVG gradient definitions for sculptural StreamHub numerals (dark & light theme reactive) */}
      <svg aria-hidden="true" className="absolute w-0 h-0 overflow-hidden pointer-events-none">
        <defs>
          <linearGradient id={fillGradId} x1="0%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor="rgb(var(--primary-color))" stopOpacity="0.28" />
            <stop offset="48%" stopColor="var(--bg-card)" stopOpacity="0.96" />
            <stop offset="100%" stopColor="var(--bg-main)" stopOpacity="0.98" />
          </linearGradient>
          <linearGradient id={strokeGradId} x1="0%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stopColor="rgb(var(--primary-color))" stopOpacity="1" />
            <stop offset="50%" stopColor="var(--text-main)" stopOpacity="0.6" />
            <stop offset="100%" stopColor="rgb(var(--primary-color))" stopOpacity="0.4" />
          </linearGradient>
          <linearGradient id={hoverStrokeGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgb(var(--primary-color))" stopOpacity="1" />
            <stop offset="65%" stopColor="rgb(var(--primary-color))" stopOpacity="0.9" />
            <stop offset="100%" stopColor="var(--text-main)" stopOpacity="0.75" />
          </linearGradient>
        </defs>
      </svg>

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5 px-4 sm:px-6">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--primary-color))] block mb-0.5">
            Daily Charts
          </span>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-main)] tracking-tight">
            Top 10 Today
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex apple-glass-pill p-1 rounded-xl text-xs font-semibold">
            {([
              { id: 'all', label: 'All' },
              { id: 'movies', label: 'Movies' },
              { id: 'series', label: 'Series' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[rgb(var(--primary-color))] text-white shadow-md shadow-[rgb(var(--primary-color))]/35 ring-1 ring-inset ring-white/20'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="hidden sm:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scroll('left')}
              className="p-2 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              aria-label="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scroll('right')}
              className="p-2 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              aria-label="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex overflow-x-auto overflow-y-hidden overscroll-x-contain space-x-5 sm:space-x-7 px-4 sm:px-6 pt-2 pb-4 custom-scrollbar scroll-smooth snap-x snap-proximity"
      >
        {displayItems.map((item, index) => {
          const itemKey = `${item.media_type || (item.title ? 'movie' : 'tv')}-${item.id}`;
          const posterSrc = resolveMediaImageUrl(item.poster_path || item.backdrop_path, 'poster');
          const rankNum = index + 1;
          const isDoubleDigit = rankNum >= 10;
          const isNarrowOne = rankNum === 1;
          const year = (item.first_air_date || item.release_date)?.split('-')[0];
          const score = item.vote_average ? item.vote_average.toFixed(1) : null;
          const digitPath = RANK_DIGIT_PATHS[String(rankNum)];

          return (
            <button
              key={itemKey}
              type="button"
              onClick={() => onSelect(item)}
              aria-label={`Rank ${rankNum}: ${item.name || item.title}`}
              className="snap-start shrink-0 inline-flex flex-col text-left group cursor-pointer focus-visible:outline-none"
            >
              {/* Overlapping Giant Numeral + Poster Lockup */}
              <div className="flex items-end">
                {/* Giant Sculptural Single-Contour Vector Rank Numeral */}
                <div
                  aria-hidden="true"
                  className={`relative shrink-0 select-none pointer-events-none flex items-end transition-all duration-300 ease-out group-hover:-translate-x-1 group-hover:scale-[1.03] ${
                    isDoubleDigit
                      ? 'w-[128px] sm:w-[150px] h-[182px] sm:h-[206px]'
                      : isNarrowOne
                        ? 'w-[68px] sm:w-[82px] h-[188px] sm:h-[214px]'
                        : 'w-[88px] sm:w-[104px] h-[188px] sm:h-[214px]'
                  }`}
                >
                  {rankNum <= 3 && (
                    <div className="absolute -left-1 bottom-4 w-16 h-28 rounded-full bg-[rgb(var(--primary-color))]/20 blur-xl opacity-80 group-hover:opacity-100 transition-opacity" />
                  )}

                  <svg
                    viewBox={isDoubleDigit ? '0 0 166 140' : isNarrowOne ? '0 0 70 140' : '0 0 98 140'}
                    preserveAspectRatio="xMidYMax meet"
                    className="w-full h-full overflow-visible drop-shadow-[0_12px_24px_rgba(0,0,0,0.72)] group-hover:drop-shadow-[0_14px_30px_rgba(var(--primary-color),0.45)] transition-all duration-300"
                  >
                    {isDoubleDigit ? (
                      <>
                        {/* Outer stroke layer behind fill -> crisp 3px perimeter, zero internal intersections */}
                        <g fill="none" stroke={`url(#${strokeGradId})`} strokeWidth="6" strokeLinejoin="round">
                          <path d={RANK_DIGIT_PATHS['1']} />
                          <path d={RANK_DIGIT_PATHS['0']} transform="translate(68 0)" />
                        </g>
                        <g fill="none" stroke={`url(#${hoverStrokeGradId})`} strokeWidth="6.5" strokeLinejoin="round" className="opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                          <path d={RANK_DIGIT_PATHS['1']} />
                          <path d={RANK_DIGIT_PATHS['0']} transform="translate(68 0)" />
                        </g>
                        {/* Solid obsidian-glass fill on top */}
                        <g fill={`url(#${fillGradId})`} fillRule="evenodd">
                          <path d={RANK_DIGIT_PATHS['1']} />
                          <path d={RANK_DIGIT_PATHS['0']} transform="translate(68 0)" />
                        </g>
                      </>
                    ) : (
                      <>
                        <path
                          d={digitPath}
                          fill="none"
                          stroke={`url(#${strokeGradId})`}
                          strokeWidth="6"
                          strokeLinejoin="round"
                        />
                        <path
                          d={digitPath}
                          fill="none"
                          stroke={`url(#${hoverStrokeGradId})`}
                          strokeWidth="6.5"
                          strokeLinejoin="round"
                          className="opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                        />
                        <path
                          d={digitPath}
                          fill={`url(#${fillGradId})`}
                          fillRule="evenodd"
                        />
                      </>
                    )}
                  </svg>
                </div>

                {/* Overlapping Poster Card */}
                <div
                  className={`relative z-10 w-[144px] sm:w-[162px] aspect-[2/3] rounded-2xl overflow-hidden bg-[var(--bg-card)] border border-[var(--glass-border)] group-hover:border-[rgba(var(--primary-color),0.8)] shadow-2xl shadow-black/65 group-hover:shadow-[0_18px_36px_-8px_rgba(var(--primary-color),0.45)] group-hover:-translate-y-1.5 transition-all duration-300 ${
                    isDoubleDigit ? '-ml-5 sm:-ml-6' : isNarrowOne ? '-ml-3.5 sm:-ml-4' : '-ml-5 sm:-ml-6'
                  }`}
                >
                  <img
                    src={posterSrc}
                    alt={item.name || item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = BACKDROP_FALLBACK_SVG;
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/15 pointer-events-none" />

                  {score && (
                    <div className="absolute top-2.5 right-2.5 bg-black/80 backdrop-blur-md px-1.5 py-0.5 rounded-md text-[11px] font-semibold text-amber-400 flex items-center gap-1 font-mono tabular-nums border border-white/10">
                      <Star className="w-3 h-3 fill-amber-400" />
                      <span>{score}</span>
                    </div>
                  )}

                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
                    <div className="w-11 h-11 rounded-full bg-[rgb(var(--primary-color))] text-white flex items-center justify-center shadow-lg shadow-[rgb(var(--primary-color))]/45 ring-1 ring-inset ring-white/25">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Clean Metadata Aligned Flush With Poster Column */}
              <div className="self-end w-[144px] sm:w-[162px] mt-2.5 px-0.5">
                <h3 className="text-xs sm:text-sm font-semibold text-[var(--text-main)] truncate group-hover:text-[rgb(var(--primary-color))] transition-colors">
                  {item.name || item.title}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5 tabular-nums">
                  <span>{item.media_type === 'tv' ? 'Series' : 'Movie'}</span>
                  {year && <span className="font-mono">· {year}</span>}
                </p>
              </div>
            </button>
          );
        })}
        <div className="w-4 shrink-0" />
      </div>
    </Reveal>
  );
});

export const Home: React.FC<HomeProps> = ({ onSelect }) => {
  const navigate = useNavigate();

  // Queries
  const { data: trending, isLoading: loadingTrending } = useQuery({
    queryKey: ['trending'],
    queryFn: getTrending,
    staleTime: 1000 * 60 * 15,
  });
  const { data: trendingWeek } = useQuery({
    queryKey: ['trending', 'week'],
    queryFn: getTrendingWeek,
    staleTime: 1000 * 60 * 30,
  });
  const { data: movies, isLoading: loadingMovies } = useQuery({
    queryKey: ['movies', 'popular'],
    queryFn: getPopularMovies,
    staleTime: 1000 * 60 * 30,
  });
  const { data: series, isLoading: loadingSeries } = useQuery({
    queryKey: ['series', 'popular'],
    queryFn: getPopularTV,
    staleTime: 1000 * 60 * 30,
  });
  const { data: topRatedMovies } = useQuery({
    queryKey: ['movies', 'top'],
    queryFn: getTopRatedMovies,
    staleTime: 1000 * 60 * 60,
  });
  const { data: topRatedSeries } = useQuery({
    queryKey: ['series', 'top'],
    queryFn: getTopRatedTV,
    staleTime: 1000 * 60 * 60,
  });
  const { data: nowPlaying } = useQuery({
    queryKey: ['movies', 'nowPlaying'],
    queryFn: getNowPlayingMovies,
    staleTime: 1000 * 60 * 30,
  });
  const { data: upcomingMovies } = useQuery({
    queryKey: ['movies', 'upcoming'],
    queryFn: getUpcomingMovies,
    staleTime: 1000 * 60 * 60,
  });

  // Local State
  const [heroIndex, setHeroIndex] = useState(0);
  const [isHeroHovered, setIsHeroHovered] = useState(false);
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [continueWatchingList, setContinueWatchingList] = useState<ContinueWatchingItem[]>([]);
  const [selectedTrailerKey, setSelectedTrailerKey] = useState<string | null>(null);
  const [selectedTrailerTitle, setSelectedTrailerTitle] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [inWatchlistState, setInWatchlistState] = useState<boolean>(false);
  const [activeCategory, setActiveCategory] = useState<string>('all');

  const toastTimerRef = useRef<number | null>(null);
  const SLIDE_DURATION_MS = 8000;
  const heroRemainingRef = useRef<number>(SLIDE_DURATION_MS);
  const heroDeadlineRef = useRef<number>(0);

  const showToast = (message: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2500);
  };

  useEffect(() => {
    const syncProgress = () => {
      setContinueWatchingList(getProgress());
    };
    syncProgress();
    window.addEventListener('streamhub_storage_update', syncProgress);
    window.addEventListener('storage', syncProgress);
    return () => {
      window.removeEventListener('streamhub_storage_update', syncProgress);
      window.removeEventListener('storage', syncProgress);
    };
  }, []);

  const featuredList = useMemo(() => curateHeroSlides(trending, 6), [trending]);
  const currentHero = featuredList[heroIndex] || featuredList[0] || trending?.[0];

  useEffect(() => {
    if (currentHero) {
      setInWatchlistState(isInWatchlist(currentHero.id));
    }
  }, [currentHero, heroIndex]);

  useEffect(() => {
    if (featuredList.length <= 1) return;

    const paused = isHeroHovered || isHeroPaused;
    if (paused) {
      heroRemainingRef.current = Math.max(0, heroDeadlineRef.current - Date.now());
      return;
    }

    heroDeadlineRef.current = Date.now() + heroRemainingRef.current;
    const timer = window.setTimeout(() => {
      heroRemainingRef.current = SLIDE_DURATION_MS;
      setHeroIndex((curr) => (curr + 1) % featuredList.length);
    }, heroRemainingRef.current);

    return () => window.clearTimeout(timer);
  }, [featuredList.length, isHeroHovered, isHeroPaused, heroIndex]);

  const resetHeroTimer = () => {
    heroRemainingRef.current = SLIDE_DURATION_MS;
    heroDeadlineRef.current = Date.now() + SLIDE_DURATION_MS;
  };

  const goToNextHero = () => {
    if (featuredList.length <= 1) return;
    resetHeroTimer();
    setHeroIndex((prev) => (prev + 1) % featuredList.length);
  };

  const goToPrevHero = () => {
    if (featuredList.length <= 1) return;
    resetHeroTimer();
    setHeroIndex((prev) => (prev - 1 + featuredList.length) % featuredList.length);
  };

  useEffect(() => {
    const handleHeroKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedTrailerKey) {
        setSelectedTrailerKey(null);
        return;
      }
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      if (window.scrollY < 450) {
        if (e.key === 'ArrowRight') {
          goToNextHero();
        } else if (e.key === 'ArrowLeft') {
          goToPrevHero();
        }
      }
    };
    window.addEventListener('keydown', handleHeroKeyDown);
    return () => window.removeEventListener('keydown', handleHeroKeyDown);
  }, [featuredList.length, selectedTrailerKey]);

  const handleSelect = (item: TMDBResult) => {
    if (onSelect) {
      onSelect(item);
      return;
    }
    const state = { item };
    if (item.media_type === 'movie') {
      navigate(`/movie/${item.id}`, { state });
    } else if (item.media_type === 'tv') {
      navigate(`/tv/${item.id}`, { state });
    } else if (item.title) {
      navigate(`/movie/${item.id}`, { state });
    } else {
      navigate(`/tv/${item.id}`, { state });
    }
  };

  const handleQuickPlay = (item: TMDBResult) => {
    const type = item.media_type === 'tv' ? MediaType.TV : MediaType.MOVIE;
    saveProgress({
      id: item.id,
      anilist_id: item.anilist_id,
      media_type: type,
      title: item.title || item.name || '',
      poster_path: item.poster_path || null,
      season: type === MediaType.TV ? 1 : undefined,
      episode: type === MediaType.TV ? 1 : undefined,
    });
    const anilistParam = item.anilist_id ? `?anilistId=${item.anilist_id}` : '';
    if (type === MediaType.MOVIE) {
      navigate(`/watch/movie/${item.id}${anilistParam}`);
    } else {
      navigate(`/watch/tv/${item.id}/1/1${anilistParam}`);
    }
  };

  const handleResumeContinueWatching = (cw: ContinueWatchingItem) => {
    const anilistParam = cw.anilist_id ? `?anilistId=${cw.anilist_id}` : '';
    if (cw.media_type === MediaType.MOVIE) {
      navigate(`/watch/movie/${cw.id}${anilistParam}`);
    } else {
      navigate(`/watch/tv/${cw.id}/${cw.season || 1}/${cw.episode || 1}${anilistParam}`);
    }
  };

  const handleRemoveContinueWatching = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    removeFromProgress(id);
    setContinueWatchingList((prev) => prev.filter((i) => i.id !== id));
    showToast('Removed from Continue Watching');
  };

  const toggleWatchlistForHero = () => {
    if (!currentHero) return;
    if (inWatchlistState) {
      removeFromWatchlist(currentHero.id);
      setInWatchlistState(false);
      showToast('Removed from Watchlist');
    } else {
      addToWatchlist(currentHero);
      setInWatchlistState(true);
      showToast('Added to Watchlist');
    }
  };

  const handleOpenTrailer = async (item: TMDBResult) => {
    const type = item.media_type === 'tv' ? MediaType.TV : MediaType.MOVIE;
    try {
      const vids = await getVideos(item.id, type);
      const yt = vids.find((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser')) || vids[0];
      if (yt?.key) {
        pauseMusicForVideo();
        setSelectedTrailerKey(yt.key);
        setSelectedTrailerTitle(item.title || item.name || 'Trailer');
      } else {
        showToast('No official trailer found for this title');
      }
    } catch {
      showToast('Unable to load trailer right now');
    }
  };

  const heroGenreNames = useMemo(() => {
    if (!currentHero?.genre_ids) return [];
    return currentHero.genre_ids
      .slice(0, 2)
      .map((id) => TMDB_GENRE_MAP[id])
      .filter(Boolean);
  }, [currentHero?.genre_ids]);

  const heroMetaParts = useMemo(() => {
    if (!currentHero) return [];
    return formatHeroMetadataParts(currentHero, heroGenreNames);
  }, [currentHero, heroGenreNames]);

  const isLoadingInitial = loadingTrending && loadingMovies && loadingSeries;

  if (isLoadingInitial) {
    return (
      <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] pb-20">
        <div className="relative h-[calc(100vh-4.5rem)] min-h-[460px] max-h-[700px] w-full bg-[var(--bg-card)] animate-pulse mb-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-full flex flex-col justify-end pb-16 space-y-4">
            <Skeleton width={180} height={20} variant="rectangular" className="rounded-md" />
            <Skeleton width={380} height={56} variant="rectangular" className="rounded-xl" />
            <Skeleton width={260} height={18} variant="rectangular" className="rounded-md" />
            <Skeleton width={500} height={64} variant="rectangular" className="rounded-xl" />
            <div className="flex gap-3 pt-2">
              <Skeleton width={150} height={46} variant="rectangular" className="rounded-xl" />
              <Skeleton width={120} height={46} variant="rectangular" className="rounded-xl" />
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <RowSkeleton />
          <RowSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 bg-[var(--bg-main)] text-[var(--text-main)] overflow-x-clip relative selection:bg-[rgb(var(--primary-color))]/30">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2.5 bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] px-4 py-3 rounded-xl shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-5">
          <CheckCircle2 className="w-4 h-4 text-[rgb(var(--primary-color))]" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Trailer Modal */}
      {selectedTrailerKey && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-fade-in"
          onClick={() => setSelectedTrailerKey(null)}
        >
          <div
            className="relative w-full max-w-4xl bg-black rounded-2xl overflow-hidden shadow-2xl border border-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 bg-zinc-950 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Youtube className="w-5 h-5 text-red-500" />
                <h3 className="font-bold text-white text-sm sm:text-base truncate max-w-md">{selectedTrailerTitle}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTrailerKey(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                aria-label="Close trailer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="aspect-video w-full">
              <iframe
                src={`https://www.youtube.com/embed/${selectedTrailerKey}?autoplay=1&rel=0`}
                title="Trailer"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full"
              />
            </div>
          </div>
        </div>
      )}

      {/* Cinematic Hero Spotlight Carousel (Zero-Pill Editorial Metadata) */}
      {currentHero && (
        <section
          aria-label="Featured Spotlight"
          className="relative h-[clamp(420px,68vh,580px)] lg:h-[clamp(470px,72vh,620px)] w-full group/hero overflow-hidden bg-black"
          onMouseEnter={() => setIsHeroHovered(true)}
          onMouseLeave={() => setIsHeroHovered(false)}
        >
          {/* Backdrop Images with Smooth Cross-Fade */}
          <div className="absolute inset-0 z-0 overflow-hidden">
            {featuredList.map((item, idx) => (
              <div
                key={`${item.media_type || 'hero'}-${item.id}`}
                className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${
                  idx === heroIndex ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                <img
                  src={`${TMDB_BACKDROP_W1280}${item.backdrop_path}`}
                  srcSet={item.backdrop_path ? `${TMDB_BACKDROP_W780}${item.backdrop_path} 780w, ${TMDB_BACKDROP_W1280}${item.backdrop_path} 1280w` : undefined}
                  sizes="100vw"
                  alt={item.title || item.name}
                  referrerPolicy="no-referrer"
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  {...(idx === 0 ? ({ fetchpriority: 'high' } as any) : {})}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = BACKDROP_FALLBACK_SVG;
                  }}
                  className="w-full h-full object-cover object-center transform scale-100 group-hover/hero:scale-105 transition-transform duration-[12s] ease-out"
                />
              </div>
            ))}

            {/* Layered Contrast Scrims */}
            <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 via-black/35 to-transparent pointer-events-none z-10" />
            <div className="absolute inset-0 bg-gradient-to-r from-black/95 via-black/65 to-transparent w-full lg:w-3/5 z-10 pointer-events-none" />
            <div className="absolute inset-x-0 bottom-0 h-44 sm:h-52 bg-gradient-to-t from-[var(--bg-main)] via-[var(--bg-main)]/45 to-transparent pointer-events-none z-10" />
          </div>

          {/* Desktop Direct Hero Chevrons */}
          <button
            type="button"
            onClick={goToPrevHero}
            className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 text-white items-center justify-center opacity-0 group-hover/hero:opacity-100 backdrop-blur-md transition-all cursor-pointer"
            aria-label="Previous Spotlight"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={goToNextHero}
            className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 border border-white/15 text-white items-center justify-center opacity-0 group-hover/hero:opacity-100 backdrop-blur-md transition-all cursor-pointer"
            aria-label="Next Spotlight"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {/* Hero Content Body */}
          <div className="relative z-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-full flex flex-col justify-end pb-10 sm:pb-12 lg:pb-14">
            <div className="max-w-2xl flex flex-col gap-2.5 sm:gap-3">
              {/* Clean Editorial Eyebrow (No Pill Box Clutter) */}
              <div className="flex items-center gap-3 text-xs font-semibold tracking-[0.16em] uppercase text-white/80">
                <span className="inline-flex items-center gap-1.5 text-[rgb(var(--primary-color))] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[rgb(var(--primary-color))]" />
                  <span>Spotlight · #{heroIndex + 1}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsHeroPaused((p) => !p)}
                  className="p-1 rounded-md text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title={isHeroPaused ? 'Resume spotlight rotation' : 'Pause spotlight rotation'}
                  aria-label={isHeroPaused ? 'Resume spotlight rotation' : 'Pause spotlight rotation'}
                >
                  {isHeroPaused ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3 fill-current" />}
                </button>
              </div>

              {/* Hero Display Title */}
              <h1
                className="font-display font-extrabold text-white leading-[1.04] tracking-tight line-clamp-2 max-w-2xl drop-shadow-[0_8px_28px_rgba(0,0,0,0.85)]"
                style={{ fontSize: 'clamp(2rem, 4.4vw, 3.75rem)', textWrap: 'balance' }}
              >
                {currentHero.title || currentHero.name}
              </h1>

              {/* Clean Unboxed Inline Metadata */}
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-white/85 tabular-nums">
                {typeof currentHero.vote_average === 'number' && currentHero.vote_average > 0 && (
                  <>
                    <span className="inline-flex items-center gap-1 text-amber-400 font-semibold font-mono">
                      <Star className="w-3.5 h-3.5 fill-amber-400 shrink-0" />
                      <span>{currentHero.vote_average.toFixed(1)}</span>
                    </span>
                    <span aria-hidden="true" className="text-white/35">·</span>
                  </>
                )}
                {heroMetaParts.map((part, idx) => (
                  <React.Fragment key={part}>
                    {idx > 0 && <span aria-hidden="true" className="text-white/35">·</span>}
                    <span className={/^\d{4}$/.test(part) ? 'font-mono' : ''}>{part}</span>
                  </React.Fragment>
                ))}
              </div>

              {/* Synopsis */}
              <p className="text-zinc-200/90 text-xs sm:text-sm line-clamp-2 max-w-xl font-normal leading-relaxed drop-shadow">
                {currentHero.overview}
              </p>

              {/* Action Row (Single crisp row at 390px mobile and desktop) */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2.5 pt-2 relative z-30">
                <button
                  type="button"
                  onClick={() => handleQuickPlay(currentHero)}
                  className="inline-flex items-center gap-1.5 sm:gap-2 bg-[rgb(var(--primary-color))] hover:brightness-110 active:scale-[0.98] text-white px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl font-bold text-xs sm:text-sm shadow-xl shadow-[rgb(var(--primary-color))]/40 ring-1 ring-inset ring-white/25 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current" />
                  <span>Watch Now</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenTrailer(currentHero)}
                  className="inline-flex items-center gap-1.5 bg-white/12 hover:bg-white/20 border border-white/20 text-white px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl font-semibold text-xs sm:text-sm backdrop-blur-xl transition-all cursor-pointer whitespace-nowrap"
                >
                  <Youtube className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[rgb(var(--primary-color))]" />
                  <span>Trailer</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelect(currentHero)}
                  className="inline-flex items-center gap-1.5 bg-white/12 hover:bg-white/20 border border-white/20 text-white px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl font-semibold text-xs sm:text-sm backdrop-blur-xl transition-all cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>Details</span>
                </button>

                <button
                  type="button"
                  onClick={toggleWatchlistForHero}
                  className={`p-2.5 sm:p-3 rounded-xl border backdrop-blur-xl transition-all inline-flex items-center justify-center cursor-pointer shrink-0 ${
                    inWatchlistState
                      ? 'bg-[rgb(var(--primary-color))]/30 border-[rgb(var(--primary-color))] text-white'
                      : 'bg-white/12 hover:bg-white/20 border-white/20 text-white/90 hover:text-white'
                  }`}
                  title={inWatchlistState ? 'In Watchlist' : 'Add to Watchlist'}
                  aria-label={inWatchlistState ? 'In Watchlist' : 'Add to Watchlist'}
                >
                  {inWatchlistState ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Carousel Thumbnail Strip (Bottom Right Desktop) */}
            <div className="hidden xl:flex items-center gap-2 absolute bottom-8 right-8 z-20 bg-black/55 p-1.5 rounded-2xl border border-white/15 backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
              {featuredList.map((item, idx) => {
                const isActive = idx === heroIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      resetHeroTimer();
                      setHeroIndex(idx);
                    }}
                    aria-label={`Spotlight ${idx + 1}: ${item.title || item.name}`}
                    className={`relative w-16 h-10 rounded-lg overflow-hidden border transition-all cursor-pointer ${
                      isActive
                        ? 'border-white opacity-100'
                        : 'border-transparent opacity-50 hover:opacity-90'
                    }`}
                    title={item.title || item.name}
                  >
                    <img
                      src={`${TMDB_BACKDROP_W300}${item.backdrop_path}`}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    {isActive && (
                      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-black/50 overflow-hidden">
                        <div
                          key={heroIndex}
                          className="h-full w-full bg-[rgb(var(--primary-color))] origin-left"
                          style={{
                            animation: `heroProgress ${SLIDE_DURATION_MS}ms linear forwards`,
                            animationPlayState: (isHeroHovered || isHeroPaused) ? 'paused' : 'running',
                          }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Mobile / Tablet Pager Dots */}
            <div className="flex xl:hidden items-center justify-start gap-1.5 pt-4">
              {featuredList.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    resetHeroTimer();
                    setHeroIndex(idx);
                  }}
                  aria-label={`Go to slide ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === heroIndex ? 'w-6 bg-[rgb(var(--primary-color))]' : 'w-2 bg-white/40'
                  }`}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Main Content Layout */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 space-y-8 relative z-20">
        {/* Clean Segmented Category Bar */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="inline-flex items-center gap-1 apple-glass-pill p-1 rounded-2xl overflow-x-auto no-scrollbar max-w-full">
            {[
              { id: 'all', label: 'All', icon: LayoutGrid },
              { id: 'movies', label: 'Movies', icon: Film },
              { id: 'series', label: 'TV Shows', icon: Tv },
              { id: 'theaters', label: 'In Theaters', icon: Ticket },
              { id: 'top', label: 'Top Rated', icon: Award },
            ].map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                    isActive
                      ? 'bg-[rgb(var(--primary-color))] text-white shadow-md shadow-[rgb(var(--primary-color))]/30 ring-1 ring-inset ring-white/20'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Continue Watching Row (Fixed AniList URL resolution + Keyboard Accessible) */}
        {continueWatchingList.length > 0 && activeCategory === 'all' && (
          <Reveal className="mb-10 animate-fade-in cv-row">
            <div className="flex items-end justify-between mb-4 px-4 sm:px-6 gap-3">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--primary-color))] block mb-0.5">
                  Pick Up Where You Left Off
                </span>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)] tracking-tight">
                  Continue Watching
                </h2>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                  {continueWatchingList.length} saved
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/library')}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                >
                  <span>Library</span>
                  <ArrowRight className="w-3 h-3 text-[rgb(var(--primary-color))]" />
                </button>
              </div>
            </div>

            <div className="flex overflow-x-auto space-x-4 px-4 sm:px-6 pb-4 custom-scrollbar scroll-smooth snap-x snap-proximity">
              {continueWatchingList.map((cw) => {
                const percent = computeWatchProgressPercent(cw.progress, cw.currentTime, cw.duration);
                const timeText = formatPlaybackClock(cw.currentTime);
                const thumbSrc = resolveMediaImageUrl(cw.poster_path, 'backdrop-sm');
                const epLabel = cw.season ? `S${cw.season} · E${cw.episode || 1}` : 'Movie';

                return (
                  <div
                    key={`${cw.media_type}_${cw.id}_${cw.season || 0}_${cw.episode || 0}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleResumeContinueWatching(cw)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleResumeContinueWatching(cw);
                      }
                    }}
                    className="snap-start relative w-64 sm:w-72 shrink-0 bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--primary-color))] rounded-2xl overflow-hidden group cursor-pointer transition-all duration-300 shadow-lg hover:-translate-y-1 flex flex-col"
                  >
                    <div className="relative aspect-video w-full bg-[var(--bg-elevated)] overflow-hidden">
                      <img
                        src={thumbSrc}
                        alt={cw.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = BACKDROP_FALLBACK_SVG;
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

                      <button
                        type="button"
                        onClick={(e) => handleRemoveContinueWatching(e, cw.id)}
                        className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 hover:bg-red-600 text-white/85 hover:text-white transition-colors z-10 border border-white/10"
                        title="Remove from Continue Watching"
                        aria-label={`Remove ${cw.title} from Continue Watching`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>

                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="w-10 h-10 rounded-full bg-[rgb(var(--primary-color))] text-white flex items-center justify-center shadow-lg shadow-[rgb(var(--primary-color))]/40 group-hover:scale-110 transition-transform">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </div>
                      </div>

                      <span className="absolute bottom-2 left-2.5 text-[11px] font-mono font-semibold text-white/95 bg-black/70 px-2 py-0.5 rounded-md border border-white/10">
                        {epLabel}
                      </span>
                    </div>

                    <div className="p-3.5 flex flex-col justify-between flex-1">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--text-main)] truncate group-hover:text-[rgb(var(--primary-color))] transition-colors">
                          {cw.title}
                        </h3>
                        <p className="text-[11px] text-[var(--text-muted)] mt-1 flex items-center justify-between font-mono tabular-nums">
                          <span>{percent}% watched</span>
                          {cw.currentTime && cw.currentTime > 0 ? <span>{timeText}</span> : null}
                        </p>
                      </div>
                      <div className="w-full bg-[var(--bg-hover)] h-1.5 rounded-full mt-2.5 overflow-hidden">
                        <div
                          className="bg-[rgb(var(--primary-color))] h-full rounded-full transition-all duration-300"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Reveal>
        )}

        {/* Unified Destinations Bento Strip (Surfaces Sports, Live TV, Anime, Music cleanly) */}
        {activeCategory === 'all' && (
          <Reveal className="px-4 sm:px-6 cv-row">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {PLATFORM_PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <button
                    key={pillar.path}
                    type="button"
                    onClick={() => navigate(pillar.path)}
                    className="group relative overflow-hidden rounded-2xl bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.55)] p-4 text-left transition-all duration-200 cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[rgba(var(--primary-color),0.14)] border border-[rgba(var(--primary-color),0.28)] flex items-center justify-center text-[rgb(var(--primary-color))] shrink-0 group-hover:bg-[rgb(var(--primary-color))] group-hover:text-white transition-colors">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-bold text-[var(--text-main)] truncate">
                          {pillar.title}
                        </h3>
                        <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                          {pillar.subtitle}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[rgb(var(--primary-color))] group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                );
              })}
            </div>
          </Reveal>
        )}

        {/* Top 10 Showcase */}
        {trending && trending.length > 0 && activeCategory === 'all' && (
          <Top10Showcase
            allTop={trending}
            moviesTop={trending.filter((i) => i.media_type !== 'tv')}
            seriesTop={trending.filter((i) => i.media_type === 'tv')}
            onSelect={handleSelect}
          />
        )}

        {/* Trending This Week Row */}
        {trendingWeek && (activeCategory === 'all' || activeCategory === 'movies' || activeCategory === 'series') && (
          <InteractiveRow
            eyebrow="Weekly Momentum"
            title="Trending This Week"
            items={trendingWeek}
            viewAllLink="/discover?type=movie"
            onSelect={handleSelect}
          />
        )}

        {/* Streaming Providers ("By platform") Showcase */}
        {(activeCategory === 'all' || activeCategory === 'movies' || activeCategory === 'series') && (
          <StreamingProvidersShowcase onSelect={handleSelect} />
        )}

        {/* Editorial Obsidian-Glass Cinema Genre Hubs (Cohesive Palette, Zero Loud Rainbow Clutter) */}
        {activeCategory === 'all' && (
          <Reveal className="mb-12">
            <div className="flex items-end justify-between mb-5 px-4 sm:px-6">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--primary-color))] block mb-0.5">
                  Curated Worlds
                </span>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)] tracking-tight">
                  Browse by Genre
                </h2>
              </div>

              <button
                type="button"
                onClick={() => navigate('/discover')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
              >
                <span>All genres</span>
                <ArrowRight className="w-3.5 h-3.5 text-[rgb(var(--primary-color))]" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 sm:px-6">
              {POPULAR_GENRE_HUBS.map((hub) => {
                const Icon = hub.icon;
                return (
                  <button
                    key={hub.id}
                    type="button"
                    onClick={() => navigate(`/discover?type=movie&genre=${hub.id}&genreName=${encodeURIComponent(hub.name)}`)}
                    className="relative overflow-hidden p-4 sm:p-5 rounded-2xl bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.55)] hover:-translate-y-0.5 transition-all duration-200 text-left group cursor-pointer flex flex-col justify-between h-28 sm:h-32"
                  >
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors group-hover:bg-[rgb(var(--primary-color))] group-hover:text-white group-hover:border-transparent ${hub.iconClass}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="relative z-10 flex items-end justify-between w-full gap-2">
                      <div className="min-w-0">
                        <span className="font-display text-sm sm:text-base font-bold text-[var(--text-main)] block truncate group-hover:text-[rgb(var(--primary-color))] transition-colors">
                          {hub.name}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] block truncate">
                          {hub.sub}
                        </span>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[rgb(var(--primary-color))] group-hover:translate-x-1 transition-all shrink-0" />
                    </div>
                  </button>
                );
              })}
            </div>
          </Reveal>
        )}

        {/* Popular Blockbusters */}
        {movies && (activeCategory === 'all' || activeCategory === 'movies') && (
          <InteractiveRow
            eyebrow="Cinema"
            title="Popular Movies"
            items={movies}
            viewAllLink="/discover?type=movie&sort=popularity.desc"
            onSelect={handleSelect}
          />
        )}

        {/* Popular TV Series */}
        {series && (activeCategory === 'all' || activeCategory === 'series') && (
          <InteractiveRow
            eyebrow="Television"
            title="Popular Series"
            items={series}
            viewAllLink="/discover?type=tv&sort=popularity.desc"
            onSelect={handleSelect}
          />
        )}

        {/* In Theaters / Now Playing */}
        {nowPlaying && nowPlaying.length > 0 && (activeCategory === 'all' || activeCategory === 'movies' || activeCategory === 'theaters') && (
          <InteractiveRow
            eyebrow="Box Office"
            title="Now in Theaters"
            items={nowPlaying}
            viewAllLink="/discover?type=movie"
            onSelect={handleSelect}
          />
        )}

        {/* Top Rated Films */}
        {topRatedMovies && (activeCategory === 'all' || activeCategory === 'movies' || activeCategory === 'top') && (
          <InteractiveRow
            eyebrow="Critically Acclaimed"
            title="Top Rated Films"
            items={topRatedMovies}
            viewAllLink="/discover?type=movie&sort=vote_average.desc"
            onSelect={handleSelect}
          />
        )}

        {/* Upcoming Releases */}
        {upcomingMovies && upcomingMovies.length > 0 && (activeCategory === 'all' || activeCategory === 'theaters') && (
          <InteractiveRow
            eyebrow="Coming Soon"
            title="Upcoming Releases"
            items={upcomingMovies}
            viewAllLink="/discover?type=movie"
            onSelect={handleSelect}
          />
        )}

        {/* Top Rated Series */}
        {topRatedSeries && (activeCategory === 'all' || activeCategory === 'series' || activeCategory === 'top') && (
          <InteractiveRow
            eyebrow="Acclaimed Television"
            title="Top Rated Series"
            items={topRatedSeries}
            viewAllLink="/discover?type=tv&sort=vote_average.desc"
            onSelect={handleSelect}
          />
        )}
      </div>
    </div>
  );
};
