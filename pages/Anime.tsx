import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { 
  getAnimeFeedsBundle,
  clearAniListCache,
  getAnimeByGenre,
  mapAniListToTMDB 
} from '../services/anilist';
import { searchMedia } from '../services/tmdb';
import { addToWatchlist, removeFromWatchlist, isInWatchlist } from '../services/storage';
import { TMDBResult, AniListResult, MediaType } from '../types';
import { TMDB_POSTER_BASE, POSTER_FALLBACK_SVG } from '../constants';
import { MediaCard } from '../components/MediaCard';
import { 
  Star, Play, AlertTriangle, 
  RefreshCw, Loader2, ChevronLeft, ChevronRight, 
  CheckCircle2, Info, Search, X,
  Plus, Check, Pause
} from 'lucide-react';
import { RowSkeleton, Skeleton } from '../components/Skeleton';

interface AnimeProps {
  onSelect: (item: TMDBResult) => void;
}

// Anime Genre Definitions
const ANIME_GENRES = [
  { id: 'all', label: 'All' },
  { id: 'Action', label: 'Action' },
  { id: 'Fantasy', label: 'Fantasy' },
  { id: 'Romance', label: 'Romance' },
  { id: 'Sci-Fi', label: 'Sci-Fi' },
  { id: 'Psychological', label: 'Psychological' },
  { id: 'Comedy', label: 'Comedy' },
  { id: 'Supernatural', label: 'Supernatural' },
];

// Curated Anime Studios
const ANIME_STUDIOS = [
  { 
    name: 'MAPPA', 
    badge: 'Jujutsu Kaisen · Chainsaw Man · Vinland Saga',
    description: 'Studio behind Jujutsu Kaisen, Chainsaw Man, and Attack on Titan: The Final Season.',
    masterpieces: [
      { id: 95479, anilist_id: 113415, title: 'JUJUTSU KAISEN', poster_path: '/6qQzMJG27XOJsyAEEIisoJB45j2.jpg', media_type: MediaType.TV, vote_average: 8.6, first_air_date: '2020-10-03' },
      { id: 114410, anilist_id: 127230, title: 'Chainsaw Man', poster_path: '/npdB6eFzizki0WaZ1OvKcJrWe97.jpg', media_type: MediaType.TV, vote_average: 8.5, first_air_date: '2022-10-12' },
      { id: 88803, anilist_id: 101348, title: 'Vinland Saga', poster_path: '/vUHlpA5c1NXkds59reY3HMb4Abs.jpg', media_type: MediaType.TV, vote_average: 8.5, first_air_date: '2019-07-08' },
      { id: 1429, anilist_id: 16498, title: 'Attack on Titan', poster_path: '/hTP1DtLGFamjfu8WqjnuQdP1n4i.jpg', media_type: MediaType.TV, vote_average: 8.7, first_air_date: '2013-04-07' },
      { id: 117465, anilist_id: 128893, title: "Hell's Paradise", poster_path: '/1V9I7SvZbYoMbSvdtnlkkq9SB1k.jpg', media_type: MediaType.TV, vote_average: 8.2, first_air_date: '2023-04-01' }
    ]
  },
  { 
    name: 'Ufotable', 
    badge: 'Demon Slayer · Fate/Zero · Unlimited Blade Works',
    description: 'Known for high-contrast digital compositing across Demon Slayer and the Fate series.',
    masterpieces: [
      { id: 85937, anilist_id: 101922, title: 'Demon Slayer: Kimetsu no Yaiba', poster_path: '/xUfRZu2mi8jH6SzQEJGP6tjBuYj.jpg', media_type: MediaType.TV, vote_average: 8.6, first_air_date: '2019-04-06' },
      { id: 45845, anilist_id: 10087, title: 'Fate/Zero', poster_path: '/chUbHBiMX7buj8TzOEIjHHPCJfF.jpg', media_type: MediaType.TV, vote_average: 8.0, first_air_date: '2011-10-02' },
      { id: 37858, anilist_id: 356, title: 'Fate/stay night', poster_path: '/x7nYPOveHhINREhTtwBHot9ersB.jpg', media_type: MediaType.TV, vote_average: 7.2, first_air_date: '2006-01-07' }
    ]
  },
  { 
    name: 'Wit Studio', 
    badge: 'Attack on Titan · Spy x Family · Ranking of Kings',
    description: 'Animation studio recognized for early Attack on Titan seasons, Spy x Family, and Ranking of Kings.',
    masterpieces: [
      { id: 1429, anilist_id: 16498, title: 'Attack on Titan', poster_path: '/hTP1DtLGFamjfu8WqjnuQdP1n4i.jpg', media_type: MediaType.TV, vote_average: 8.7, first_air_date: '2013-04-07' },
      { id: 120089, anilist_id: 140960, title: 'SPY x FAMILY', poster_path: '/7NAvPYPAu7MeHwP8E9sn81PqsRh.jpg', media_type: MediaType.TV, vote_average: 8.5, first_air_date: '2022-04-09' },
      { id: 112613, anilist_id: 113717, title: 'Ranking of Kings', poster_path: '/ujMjMUi6z02uOfQEerEDC4rH6aG.jpg', media_type: MediaType.TV, vote_average: 8.0, first_air_date: '2021-10-15' }
    ]
  },
  { 
    name: 'Bones', 
    badge: 'Fullmetal Alchemist · Mob Psycho 100 · My Hero',
    description: 'Action-focused studio behind Fullmetal Alchemist: Brotherhood, Mob Psycho 100, and My Hero Academia.',
    masterpieces: [
      { id: 31911, anilist_id: 5114, title: 'Fullmetal Alchemist: Brotherhood', poster_path: '/5ZFUEOULaVml7pQuXxhpR2SmVUw.jpg', media_type: MediaType.TV, vote_average: 8.7, first_air_date: '2009-04-05' },
      { id: 67075, anilist_id: 21507, title: 'Mob Psycho 100', poster_path: '/vR7hwaGQ0ySRoq1WobiNRaPs4WO.jpg', media_type: MediaType.TV, vote_average: 8.5, first_air_date: '2016-07-12' },
      { id: 65930, anilist_id: 21459, title: 'My Hero Academia', poster_path: '/phuYuzqWW9ru8EA3HVjE9W2Rr3M.jpg', media_type: MediaType.TV, vote_average: 8.6, first_air_date: '2016-04-03' }
    ]
  },
  { 
    name: 'Madhouse', 
    badge: 'Frieren · Hunter x Hunter · Death Note · Monster',
    description: 'Long-running Tokyo studio behind Frieren: Beyond Journey\'s End, Hunter x Hunter, and Death Note.',
    masterpieces: [
      { id: 209867, anilist_id: 154587, title: "Frieren: Beyond Journey's End", poster_path: '/dqZENchTd7lp5zht7BdlqM7RBhD.jpg', media_type: MediaType.TV, vote_average: 8.8, first_air_date: '2023-09-29' },
      { id: 46298, anilist_id: 11061, title: 'Hunter x Hunter', poster_path: '/eobAuhCJA8oRp814V67WhezVXtQ.jpg', media_type: MediaType.TV, vote_average: 8.9, first_air_date: '2011-10-02' },
      { id: 13916, anilist_id: 1535, title: 'Death Note', poster_path: '/tCZFfYTIwrR7n94J6G14Y4hAFU6.jpg', media_type: MediaType.TV, vote_average: 8.6, first_air_date: '2006-10-04' }
    ]
  },
  { 
    name: 'CloverWorks', 
    badge: 'Bocchi the Rock! · Horimiya · Wind Breaker',
    description: 'Studio behind Bocchi the Rock!, Horimiya, and Wind Breaker.',
    masterpieces: [
      { id: 119100, anilist_id: 130003, title: 'BOCCHI THE ROCK!', poster_path: '/Af4tZ3eKjKWXG4vfiQ8R1NJomAP.jpg', media_type: MediaType.TV, vote_average: 8.4, first_air_date: '2022-10-09' },
      { id: 110070, anilist_id: 124080, title: 'Horimiya', poster_path: '/iSOKGl5KIeOCAtigUDCfFZe2cOi.jpg', media_type: MediaType.TV, vote_average: 8.5, first_air_date: '2021-01-10' },
      { id: 223500, anilist_id: 163270, title: 'WIND BREAKER', poster_path: '/h9IHHVR6piicaaWOgNLSsvRSC3r.jpg', media_type: MediaType.TV, vote_average: 8.1, first_air_date: '2024-04-05' }
    ]
  },
];

// Interactive Anime Row with Desktop Scroll Arrows
const AnimeRow = React.memo(({ 
  title, 
  items, 
  onClick 
}: { 
  title: string; 
  items: TMDBResult[]; 
  onClick: (item: TMDBResult) => void; 
}) => {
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
        behavior: 'smooth'
      });
    }
  };

  if (!items || items.length === 0) return null;

  return (
    <div className="mb-12 relative group/row">
      <div className="flex items-center justify-between mb-4 px-4 sm:px-6">
        <h2 className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)] tracking-tight">
          {title}
        </h2>

        {/* Desktop Arrow Controls */}
        <div className="hidden sm:flex items-center gap-1.5 opacity-0 group-hover/row:opacity-100 transition-opacity">
          <button
            onClick={() => scroll('left')}
            disabled={!canScrollLeft}
            aria-label="Scroll left"
            className="p-1.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-all shadow-md"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => scroll('right')}
            disabled={!canScrollRight}
            aria-label="Scroll right"
            className="p-1.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-all shadow-md"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      
      <div 
        ref={scrollRef}
        onScroll={checkScroll}
        className="flex overflow-x-auto overflow-y-hidden overscroll-x-contain space-x-4 px-4 sm:px-6 pb-4 custom-scrollbar scroll-smooth snap-x snap-proximity"
      >
        {items.map((item, idx) => (
          <div key={idx} className="snap-start shrink-0">
             <MediaCard item={item} onClick={onClick} />
          </div>
        ))}
        <div className="w-4 shrink-0" />
      </div>
    </div>
  );
});

export const Anime: React.FC<AnimeProps> = ({ onSelect }) => {
  const navigate = useNavigate();

  const [heroIndex, setHeroIndex] = useState(0);
  const [isHeroHovered, setIsHeroHovered] = useState(false);
  const [loadingHero, setLoadingHero] = useState(false);
  const [activeGenre, setActiveGenre] = useState<string>('all');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [matchCandidateDialog, setMatchCandidateDialog] = useState<{
    query: string;
    candidates: TMDBResult[];
    aniListId: number;
  } | null>(null);

  const [selectedStudio, setSelectedStudio] = useState<typeof ANIME_STUDIOS[0] | null>(null);
  const [audioMode, setAudioMode] = useState<'all' | 'sub' | 'dub'>('all');
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [heroInWatchlist, setHeroInWatchlist] = useState(false);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = (message: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2500);
  };

  // Batched single-request AniList feed loader (avoids 6x parallel rate-limit hits)
  const {
    data: bundle,
    isLoading: loading,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['anime', 'feeds-bundle'],
    queryFn: getAnimeFeedsBundle,
    staleTime: 1000 * 60 * 15,
    retry: 2,
    retryDelay: (attempt) => Math.min(2000, 500 * (attempt + 1)),
  });

  const airingRaw = bundle?.airing;
  const trendingRaw = bundle?.trending;
  const popularRaw = bundle?.popular;
  const seasonRaw = bundle?.season;
  const upcomingRaw = bundle?.upcoming;
  const topRatedRaw = bundle?.topRated;

  // Dynamic Genre Query
  const { data: genreRaw, isLoading: loadingGenre } = useQuery({
    queryKey: ['anime', 'genre', activeGenre],
    queryFn: () => getAnimeByGenre(activeGenre),
    enabled: activeGenre !== 'all',
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  const handleRetry = async () => {
    clearAniListCache();
    await refetch();
  };

  // Memoize mapped results
  const airing = useMemo(() => airingRaw?.map(mapAniListToTMDB) || [], [airingRaw]);
  const trending = useMemo(() => trendingRaw?.map(mapAniListToTMDB) || [], [trendingRaw]);
  const popular = useMemo(() => popularRaw?.map(mapAniListToTMDB) || [], [popularRaw]);
  const season = useMemo(() => seasonRaw?.map(mapAniListToTMDB) || [], [seasonRaw]);
  const upcoming = useMemo(() => upcomingRaw?.map(mapAniListToTMDB) || [], [upcomingRaw]);
  const topRated = useMemo(() => topRatedRaw?.map(mapAniListToTMDB) || [], [topRatedRaw]);
  const genreItems = useMemo(() => genreRaw?.map(mapAniListToTMDB) || [], [genreRaw]);

  // Audio filter helper (All / Japanese Sub / English Dub)
  const filterByAudio = (list: TMDBResult[]) => {
    if (audioMode === 'all') return list;
    if (audioMode === 'dub') return list.filter(i => i.is_dubbed);
    return list.filter(i => !i.is_dubbed);
  };

  // Featured Carousel List (Top 5 Trending Anime)
  const featuredAnime = useMemo(() => trendingRaw?.slice(0, 5) || [], [trendingRaw]);
  const currentHero = featuredAnime[heroIndex] || trendingRaw?.[0] || null;

  useEffect(() => {
    if (currentHero) {
      setHeroInWatchlist(isInWatchlist(currentHero.id));
    }
  }, [currentHero, heroIndex]);

  const toggleHeroWatchlist = () => {
    if (!currentHero) return;
    if (heroInWatchlist) {
      removeFromWatchlist(currentHero.id);
      setHeroInWatchlist(false);
      showToast('Removed from Watchlist');
    } else {
      addToWatchlist(mapAniListToTMDB(currentHero));
      setHeroInWatchlist(true);
      showToast('Added to Watchlist');
    }
  };

  // Auto-advance hero carousel
  useEffect(() => {
    if (featuredAnime.length <= 1 || isHeroHovered || isHeroPaused) return;
    const interval = setInterval(() => {
      setHeroIndex(prev => (prev + 1) % featuredAnime.length);
    }, 7000);
    return () => clearInterval(interval);
  }, [featuredAnime.length, isHeroHovered, isHeroPaused]);

  // Clean HTML from AniList descriptions
  const cleanDescription = (html?: string) => {
    if (!html) return '';
    return html.replace(/<[^>]*>?/gm, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  };

  // Format time remaining for next episode
  const formatCountdown = (airingAt?: number) => {
    if (!airingAt) return null;
    const now = Math.floor(Date.now() / 1000);
    const diff = airingAt - now;
    if (diff <= 0) return 'Airing soon';
    const days = Math.floor(diff / 86400);
    const hours = Math.floor((diff % 86400) / 3600);
    if (days > 0) return `${days}d ${hours}h left`;
    return `${hours}h left`;
  };

  // Smart Select: Bridges AniList ID to TMDB ID WITHOUT any alert()
  const handleAnimeSelect = async (item: TMDBResult) => {
    if (item.poster_path && !item.poster_path.startsWith('http')) {
      onSelect(item);
      return;
    }

    setLoadingHero(true);
    try {
      const allRaw = [
        ...(trendingRaw || []), 
        ...(popularRaw || []), 
        ...(seasonRaw || []), 
        ...(upcomingRaw || []),
        ...(topRatedRaw || []),
        ...(genreRaw || [])
      ];
      const raw = allRaw.find(r => r.id === item.id);
      
      const year = raw?.seasonYear || (item.first_air_date ? parseInt(item.first_air_date) : null);
      const isUpcoming = raw?.status === 'NOT_YET_RELEASED';
      
      // If the anime is upcoming or unreleased (e.g. Steel Ball Run), DO NOT bridge to an older released TMDB series!
      // Navigate directly using its authoritative AniList identity so upcoming episodes are correctly locked.
      if (isUpcoming) {
        onSelect({
          ...item,
          id: item.id,
          anilist_id: raw?.id ?? item.id,
          media_type: MediaType.TV,
        });
        return;
      }

      const cleanTitle = (t: string) => {
        return t.replace(/Season \d+|Part \d+|Cour \d+|Arc|Chapter \d+/gi, '').trim();
      };

      let queries: string[] = [];
      if (raw?.title?.english) {
        queries.push(raw.title.english);
        queries.push(cleanTitle(raw.title.english));
      }
      if (raw?.title?.romaji) {
        queries.push(raw.title.romaji);
        queries.push(cleanTitle(raw.title.romaji));
      }
      if (queries.length === 0) queries.push(item.title || item.name || '');
      queries = [...new Set(queries.filter(Boolean))];

      let bestMatch: TMDBResult | null = null;
      let highestScore = -1;
      let allFoundResults: TMDBResult[] = [];

      for (const q of queries) {
        if (!q) continue;
        const results = await searchMedia(q);
        allFoundResults.push(...results);
        
        for (const r of results) {
          let score = 0;
          if (r.genre_ids?.includes(16)) score += 10;
          
          const rYear = r.first_air_date?.split('-')[0] || r.release_date?.split('-')[0];
          if (year && rYear) {
            const diff = Math.abs(parseInt(rYear) - year);
            if (diff === 0) score += 5;
            else if (diff <= 1) score += 2;
            else if (isUpcoming && diff <= 2) score += 2;
          } else if (isUpcoming && !rYear) {
            score += 3;
          }

          const rTitle = (r.title || r.name || '').toLowerCase();
          if (rTitle === q.toLowerCase()) score += 5;
          else if (rTitle.includes(q.toLowerCase())) score += 2;

          if (score > highestScore) {
            highestScore = score;
            bestMatch = r;
          }
        }

        if (highestScore >= 12) break;
      }
      
      if (bestMatch && highestScore >= 10) {
        onSelect({ ...bestMatch, anilist_id: raw?.id ?? item.id });
      } else if (allFoundResults.length > 0) {
        // Remove duplicates and show friendly in-app modal instead of browser alert
        const unique = Array.from(new Map(allFoundResults.map(i => [i.id, i])).values()).slice(0, 6);
        setMatchCandidateDialog({
          query: raw?.title?.english || item.title || item.name || '',
          candidates: unique,
          aniListId: raw?.id ?? item.id
        });
      } else {
        // Direct search navigation without browser alert
        const term = raw?.title?.english || item.title || item.name || '';
        showToast(`Searching for "${term}" on TMDB...`);
        navigate(`/search?q=${encodeURIComponent(term)}`);
      }
    } catch (e) {
      const term = item.title || item.name || '';
      navigate(`/search?q=${encodeURIComponent(term)}`);
    } finally {
      setLoadingHero(false);
    }
  };

  const currentSeasonName = useMemo(() => {
    const month = new Date().getMonth();
    const year = new Date().getFullYear();
    if (month >= 2 && month <= 4) return `Spring ${year}`;
    if (month >= 5 && month <= 7) return `Summer ${year}`;
    if (month >= 8 && month <= 10) return `Fall ${year}`;
    return `Winter ${year}`;
  }, []);

  if (isError && trending.length === 0 && popular.length === 0) {
    return (
      <div className="min-h-screen bg-[var(--bg-main)] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-red-500/10 rounded-2xl flex items-center justify-center mb-4 border border-red-500/20">
          <AlertTriangle className="w-8 h-8 text-red-500" />
        </div>
        <h2 className="text-2xl font-bold text-[var(--text-main)] mb-2">Unable to Load Anime Feed</h2>
        <p className="text-[var(--text-muted)] mb-6 text-sm max-w-md">
          AniList did not respond in time. Please check your connection and try again.
        </p>
        <button 
          type="button"
          onClick={handleRetry}
          disabled={isFetching}
          className="flex items-center gap-2 bg-[var(--text-main)] text-[var(--bg-main)] px-6 py-2.5 rounded-lg font-semibold hover:opacity-90 transition-opacity disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
          <span>{isFetching ? 'Retrying...' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen pb-20 bg-[var(--bg-main)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-5 mb-8">
          <div className="h-[440px] sm:h-[490px] lg:h-[540px] w-full rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] relative overflow-hidden">
            <Skeleton className="w-full h-full" />
            <div className="absolute bottom-0 left-0 w-full px-6 sm:px-10 pb-8 sm:pb-10 space-y-4">
              <Skeleton width={180} height={22} className="rounded-md" />
              <Skeleton width="55%" height={54} className="rounded-lg" />
              <Skeleton width="40%" height={20} className="rounded-md" />
              <div className="flex gap-3 pt-1">
                <Skeleton width={150} height={44} variant="rectangular" className="rounded-lg" />
                <Skeleton width={130} height={44} variant="rectangular" className="rounded-lg" />
              </div>
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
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
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2.5 bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-main)] px-4 py-3 rounded-lg shadow-2xl animate-in fade-in slide-in-from-bottom-5">
          <CheckCircle2 className="w-4 h-4 text-[rgb(var(--primary-color))]" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Match Candidate Modal Dialog (Eliminates all native alerts) */}
      {matchCandidateDialog && (
        <div 
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-fade-in"
          onClick={() => setMatchCandidateDialog(null)}
        >
          <div 
            className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-bold text-[var(--text-main)]">Select TMDB Release</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Multiple matches found for "{matchCandidateDialog.query}". Choose the correct title:
                </p>
              </div>
              <button 
                type="button"
                aria-label="Close dialog"
                onClick={() => setMatchCandidateDialog(null)}
                className="p-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto custom-scrollbar pr-1">
              {matchCandidateDialog.candidates.map(candidate => (
                <button
                  type="button"
                  key={candidate.id}
                  onClick={() => {
                    setMatchCandidateDialog(null);
                    onSelect({ ...candidate, anilist_id: matchCandidateDialog.aniListId });
                  }}
                  className="flex items-center gap-3 p-2.5 bg-[var(--bg-main)] hover:bg-[var(--bg-hover)] rounded-xl border border-[var(--border-subtle)] cursor-pointer transition-all hover:border-[rgb(var(--primary-color))]/50 group text-left"
                >
                  <img 
                    src={candidate.poster_path ? `${TMDB_POSTER_BASE}${candidate.poster_path}` : POSTER_FALLBACK_SVG} 
                    alt="" 
                    referrerPolicy="no-referrer"
                    className="w-12 h-16 object-cover rounded-lg shrink-0 group-hover:scale-105 transition-transform" 
                  />
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-[var(--text-main)] group-hover:text-[rgb(var(--primary-color))] transition-colors truncate">
                      {candidate.title || candidate.name}
                    </h4>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                      {(candidate.first_air_date || candidate.release_date)?.split('-')[0]} · {candidate.media_type === 'movie' ? 'Movie' : 'TV'}
                    </p>
                    {candidate.vote_average ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-400 mt-1 tabular-nums">
                        <Star className="w-2.5 h-2.5 fill-current" /> {candidate.vote_average.toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex justify-end">
              <button
                type="button"
                onClick={() => {
                  const q = matchCandidateDialog.query;
                  setMatchCandidateDialog(null);
                  navigate(`/search?q=${encodeURIComponent(q)}`);
                }}
                className="text-xs font-semibold text-[rgb(var(--primary-color))] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" /> Search manually instead
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cinematic Anime Hero Carousel */}
      {currentHero && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 sm:pt-5 mb-6">
          <section 
            aria-label="Featured Anime"
            className="relative h-[440px] sm:h-[490px] lg:h-[540px] w-full rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[#0B0B0D] group/hero shadow-sm"
            onMouseEnter={() => setIsHeroHovered(true)}
            onMouseLeave={() => setIsHeroHovered(false)}
          >
            {/* Backdrop Images with Smooth Fade */}
            <div className="absolute inset-0 z-0 overflow-hidden">
              {featuredAnime.map((item, idx) => (
                <div
                  key={item.id}
                  className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                    idx === heroIndex ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                >
                  <img 
                    src={item.bannerImage || item.coverImage.extraLarge} 
                    alt={item.title.english || item.title.romaji} 
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-[center_22%] filter brightness-95"
                  />
                </div>
              ))}

              {/* Self-contained bottom-left vignette */}
              <div
                className="absolute inset-0 pointer-events-none z-10"
                style={{
                  background: 'linear-gradient(to top, rgba(11,11,13,0.92) 0%, rgba(11,11,13,0.45) 42%, transparent 78%), radial-gradient(ellipse 85% 80% at 0% 100%, rgba(11,11,13,0.88) 0%, rgba(11,11,13,0.38) 48%, transparent 75%)',
                }}
              />
            </div>

            {/* Desktop Hero Chevrons */}
            {featuredAnime.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setHeroIndex((prev) => (prev - 1 + featuredAnime.length) % featuredAnime.length)}
                  aria-label="Previous anime spotlight"
                  className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white items-center justify-center opacity-0 group-hover/hero:opacity-100 backdrop-blur-md transition-all cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setHeroIndex((prev) => (prev + 1) % featuredAnime.length)}
                  aria-label="Next anime spotlight"
                  className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-30 w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white items-center justify-center opacity-0 group-hover/hero:opacity-100 backdrop-blur-md transition-all cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            {/* Hero Content Body */}
            <div className="relative z-20 px-6 sm:px-9 lg:px-10 h-full flex flex-col justify-end pb-7 sm:pb-9 lg:pb-10">
              <div className="max-w-xl flex flex-col gap-2 sm:gap-2.5">
                
                {/* Hero Media Label */}
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-white/85">
                  <span className="text-amber-400 font-semibold">
                    Featured Anime
                  </span>
                  {currentHero.title.native && (
                    <>
                      <span aria-hidden="true" className="text-white/35">·</span>
                      <span className="text-white/75 font-medium">
                        {currentHero.title.native}
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsHeroPaused((p) => !p)}
                    className="p-1 rounded-md text-white/65 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    title={isHeroPaused ? 'Resume spotlight rotation' : 'Pause spotlight rotation'}
                    aria-label={isHeroPaused ? 'Resume spotlight rotation' : 'Pause spotlight rotation'}
                  >
                    {isHeroPaused ? <Play className="w-3 h-3 fill-current" /> : <Pause className="w-3 h-3 fill-current" />}
                  </button>
                </div>

                {/* Main Title */}
                <h1
                  className="font-display font-extrabold text-white leading-[1.06] tracking-tight line-clamp-2 max-w-xl drop-shadow-[0_6px_22px_rgba(0,0,0,0.8)]"
                  style={{ fontSize: 'clamp(1.75rem, 3.6vw, 3.1rem)', textWrap: 'balance' }}
                >
                  {currentHero.title.english || currentHero.title.romaji}
                </h1>

                {/* Inline Metadata */}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-white/85 tabular-nums">
                  {currentHero.averageScore && (
                    <span className="inline-flex items-center gap-1 text-amber-400 font-semibold font-mono">
                      <Star className="w-3.5 h-3.5 fill-amber-400 shrink-0" />
                      <span>{(currentHero.averageScore / 10).toFixed(1)}</span>
                    </span>
                  )}
                  {currentHero.nextAiringEpisode && (
                    <>
                      <span aria-hidden="true" className="text-white/35">·</span>
                      <span className="text-emerald-400 font-semibold">
                        Ep {currentHero.nextAiringEpisode.episode} in {formatCountdown(currentHero.nextAiringEpisode.airingAt)}
                      </span>
                    </>
                  )}
                  {currentHero.status && (
                    <>
                      <span aria-hidden="true" className="text-white/35">·</span>
                      <span className="capitalize">{currentHero.status.replace(/_/g, ' ').toLowerCase()}</span>
                    </>
                  )}
                  {currentHero.genres && currentHero.genres.length > 0 && (
                    <>
                      <span aria-hidden="true" className="text-white/35">·</span>
                      <span>{currentHero.genres.slice(0, 3).join(', ')}</span>
                    </>
                  )}
                </div>

                {/* Synopsis */}
                <p className="text-zinc-200/90 text-xs sm:text-sm line-clamp-2 max-w-lg font-normal leading-relaxed drop-shadow">
                  {cleanDescription(currentHero.description)}
                </p>

                {/* CTA Action Buttons */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-2.5 pt-2 relative z-30">
                  <button
                    type="button"
                    onClick={() => handleAnimeSelect(mapAniListToTMDB(currentHero))}
                    disabled={loadingHero}
                    className="inline-flex items-center gap-2 bg-[#F5F5F7] hover:bg-white text-[#0B0B0D] px-4 sm:px-5 py-2.5 rounded-lg font-semibold text-xs sm:text-sm transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {loadingHero ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    <span>{loadingHero ? 'Loading...' : 'Watch Now'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAnimeSelect(mapAniListToTMDB(currentHero))}
                    className="inline-flex items-center gap-2 bg-[#151518]/90 hover:bg-[#222227] border border-white/15 text-white px-4 sm:px-5 py-2.5 rounded-lg font-semibold text-xs sm:text-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Info className="w-4 h-4" />
                    <span>Details</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleHeroWatchlist}
                    aria-label={heroInWatchlist ? 'Remove from watchlist' : 'Add to watchlist'}
                    title={heroInWatchlist ? 'In Watchlist' : 'Add to Watchlist'}
                    className={`p-2.5 rounded-lg border transition-colors inline-flex items-center justify-center cursor-pointer shrink-0 ${
                      heroInWatchlist
                        ? 'bg-[rgba(var(--primary-color),0.25)] border-amber-400 text-white'
                        : 'bg-[#151518]/90 hover:bg-[#222227] border-white/15 text-white/90 hover:text-white'
                    }`}
                  >
                    {heroInWatchlist ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Desktop Carousel Thumbnail Switcher */}
              <div className="hidden lg:flex items-center gap-2 absolute bottom-7 right-8 z-20 bg-[#111114]/90 p-1.5 rounded-xl border border-white/15">
                {featuredAnime.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    className={`relative w-16 h-10 rounded-lg overflow-hidden border transition-all group cursor-pointer ${
                      idx === heroIndex 
                        ? 'border-white opacity-100' 
                        : 'border-transparent opacity-55 hover:opacity-95'
                    }`}
                    title={item.title.english || item.title.romaji}
                  >
                    <img 
                      src={item.coverImage.large || item.bannerImage} 
                      alt="" 
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover" 
                    />
                    {idx === heroIndex && (
                      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-[rgb(var(--primary-color))]" />
                    )}
                  </button>
                ))}
              </div>

              {/* Mobile Pager Dots */}
              <div className="flex lg:hidden items-center justify-start gap-1.5 pt-4">
                {featuredAnime.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Go to slide ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === heroIndex ? 'w-6 bg-[rgb(var(--primary-color))]' : 'w-2 bg-white/40'
                    }`}
                  />
                ))}
              </div>

            </div>
          </section>
        </div>
      )}

      {/* Main Anime Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12 relative z-20">

        {/* Genre Navigation & Audio Switcher */}
        <div className="mb-2 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[var(--bg-card)] border border-[var(--border-subtle)] p-2 rounded-xl">
          
          {/* Genre Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar pb-1 md:pb-0 flex-1">
            {ANIME_GENRES.map(genre => {
              const isActive = activeGenre === genre.id;
              return (
                <button
                  key={genre.id}
                  onClick={() => setActiveGenre(genre.id)}
                  className={`shrink-0 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    isActive 
                      ? 'bg-[var(--text-main)] text-[var(--bg-main)]' 
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]/70'
                  }`}
                >
                  {genre.label}
                </button>
              );
            })}
          </div>

          {/* Subbed vs Dubbed Audio Mode Switcher */}
          <div className="flex items-center gap-1 bg-[var(--bg-main)] p-1 rounded-lg border border-[var(--border-subtle)] shrink-0 self-start md:self-auto">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] px-2">
              Audio
            </span>
            {([
              { id: 'all', label: 'All' },
              { id: 'sub', label: 'Sub' },
              { id: 'dub', label: 'Dub' },
            ] as const).map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAudioMode(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  audioMode === opt.id
                    ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

        </div>

        {/* Selected Genre Highlights (If active) */}
        {activeGenre !== 'all' && (
          <div className="animate-fade-in">
            {loadingGenre ? (
              <RowSkeleton />
            ) : (
              <AnimeRow 
                title={`${activeGenre} Anime`} 
                items={filterByAudio(genreItems)} 
                onClick={handleAnimeSelect} 
              />
            )}
          </div>
        )}

        {/* Airing Schedule & Countdowns Row */}
        {airing && airing.length > 0 && (
          <AnimeRow 
            title="Airing Schedule" 
            items={filterByAudio(airing)} 
            onClick={handleAnimeSelect} 
          />
        )}

        {/* Seasonal Anime Broadcast Row */}
        {season && (
          <AnimeRow 
            title={`This Season (${currentSeasonName})`} 
            items={filterByAudio(season)} 
            onClick={handleAnimeSelect} 
          />
        )}

        {/* Trending Anime Row */}
        {trending && (
          <AnimeRow 
            title="Trending Anime" 
            items={filterByAudio(trending)} 
            onClick={handleAnimeSelect} 
          />
        )}

        {/* All-Time Fan Favorites */}
        {popular && (
          <AnimeRow 
            title="Most Popular" 
            items={filterByAudio(popular)} 
            onClick={handleAnimeSelect} 
          />
        )}

        {/* Top Rated */}
        {topRated && topRated.length > 0 && (
          <AnimeRow 
            title="Top Rated" 
            items={filterByAudio(topRated)} 
            onClick={handleAnimeSelect} 
          />
        )}

        {/* Studios Directory Section */}
        <div className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border-subtle)] relative overflow-hidden">
          <div className="mb-5">
            <h3 className="font-display text-lg sm:text-xl font-bold text-[var(--text-main)]">
              Animation Studios
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Select a studio to browse notable releases
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {ANIME_STUDIOS.map((studio) => {
              const isSelected = selectedStudio?.name === studio.name;
              return (
                <button
                  type="button"
                  key={studio.name}
                  onClick={() => setSelectedStudio(isSelected ? null : studio)}
                  className={`p-4 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border text-left transition-colors cursor-pointer group ${
                    isSelected
                      ? 'border-[rgb(var(--primary-color))] bg-[rgba(var(--primary-color),0.08)]'
                      : 'border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.45)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <h4 className={`font-display text-base font-bold transition-colors ${isSelected ? 'text-[rgb(var(--primary-color))]' : 'text-[var(--text-main)] group-hover:text-[rgb(var(--primary-color))]'}`}>
                      {studio.name}
                    </h4>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                      {studio.masterpieces.length} titles
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2">
                    {studio.badge}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Interactive Studio Works Showcase */}
          {selectedStudio && (
            <div 
              ref={(el) => {
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
              className="mt-6 pt-5 border-t border-[var(--border-subtle)] animate-fade-in"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h4 className="font-display text-lg font-semibold text-[var(--text-main)]">
                    {selectedStudio.name}
                  </h4>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{selectedStudio.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/search?q=${encodeURIComponent(selectedStudio.name)}`)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border-subtle)] text-xs font-medium transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span>Browse {selectedStudio.name}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStudio(null)}
                    aria-label="Close studio showcase"
                    className="p-1.5 rounded-lg bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3.5">
                {selectedStudio.masterpieces.map((anime: any) => (
                  <button
                    type="button"
                    key={anime.id}
                    onClick={() => onSelect(anime as TMDBResult)}
                    className="group text-left cursor-pointer flex flex-col gap-1.5"
                  >
                    <div className="aspect-[2/3] w-full rounded-lg overflow-hidden bg-[var(--bg-main)] border border-[var(--border-subtle)] group-hover:border-[rgba(var(--primary-color),0.6)] transition-colors relative">
                      <img 
                        src={`https://image.tmdb.org/t/p/w342${anime.poster_path}`} 
                        alt={anime.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = 'data:image/svg+xml;charset=UTF-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22300%22%20height%3D%22450%22%20viewBox%3D%220%200%20300%20450%22%3E%3Crect%20fill%3D%22%2318181b%22%20width%3D%22300%22%20height%3D%22450%22%2F%3E%3Ctext%20fill%3D%22%23a1a1aa%22%20font-family%3D%22sans-serif%22%20font-size%3D%2214%22%20font-weight%3D%22bold%22%20x%3D%2250%25%22%20y%3D%2250%25%22%20text-anchor%3D%22middle%22%3E' + encodeURIComponent(anime.title) + '%3C%2Ftext%3E%3C%2Fsvg%3E';
                        }}
                      />
                      <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[11px] font-semibold text-amber-400 font-mono tabular-nums">
                        ★ {anime.vote_average}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[var(--text-main)] truncate w-full group-hover:text-[rgb(var(--primary-color))] transition-colors">
                      {anime.title}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Upcoming Anime Seasons */}
        {upcoming && (
          <AnimeRow 
            title="Upcoming Anime" 
            items={upcoming} 
            onClick={handleAnimeSelect} 
          />
        )}

      </div>
    </div>
  );
};
