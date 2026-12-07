import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TMDBResult, MediaType } from '../types';
import { discoverMedia, getGenres } from '../services/tmdb';
import { buildActiveFilterChips, filterCatalogByKeyword, resolveMediaImageUrl } from '../services/homeHelpers';
import { MediaCard } from '../components/MediaCard';
import { POSTER_FALLBACK_SVG } from '../constants';
import { STREAMING_PROVIDERS } from '../components/StreamingProvidersShowcase';
import {
  Filter, Dices, X, Loader2, Play, RefreshCw, Star,
  Film, Tv, AlertCircle, Search, RotateCcw,
} from 'lucide-react';

interface DiscoverProps {
  onSelect: (item: TMDBResult) => void;
}

export const Discover: React.FC<DiscoverProps> = ({ onSelect }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialGenre = searchParams.get('genre') ? Number(searchParams.get('genre')) : undefined;
  const initialProvider = searchParams.get('provider') ? Number(searchParams.get('provider')) : undefined;
  const initialType = searchParams.get('type') === 'tv' ? MediaType.TV : MediaType.MOVIE;
  const initialYear = searchParams.get('year') ? Number(searchParams.get('year')) : undefined;
  const initialSortBy = searchParams.get('sortBy') || searchParams.get('sort') || 'popularity.desc';

  const [items, setItems] = useState<TMDBResult[]>([]);
  const [mediaType, setMediaType] = useState<MediaType>(initialType);
  const [genres, setGenres] = useState<{ id: number; name: string }[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<number | undefined>(initialGenre);
  const [selectedYear, setSelectedYear] = useState<number | undefined>(initialYear);
  const [selectedProvider, setSelectedProvider] = useState<number | undefined>(initialProvider);
  const [sortBy, setSortBy] = useState(initialSortBy);
  const [keyword, setKeyword] = useState('');
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rouletteError, setRouletteError] = useState<string | null>(null);

  // Sync state when searchParams change
  useEffect(() => {
    const pGenre = searchParams.get('genre') ? Number(searchParams.get('genre')) : undefined;
    const pProvider = searchParams.get('provider') ? Number(searchParams.get('provider')) : undefined;
    const pType = searchParams.get('type') === 'tv' ? MediaType.TV : MediaType.MOVIE;
    const pYear = searchParams.get('year') ? Number(searchParams.get('year')) : undefined;
    const pSort = searchParams.get('sortBy') || searchParams.get('sort') || 'popularity.desc';

    setSelectedGenre(pGenre);
    setSelectedProvider(pProvider);
    setMediaType(pType);
    setSelectedYear(pYear);
    setSortBy(pSort);
    setCurrentPage(1);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [searchParams]);

  // Roulette State
  const [isRouletteOpen, setIsRouletteOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rouletteWinner, setRouletteWinner] = useState<TMDBResult | null>(null);
  const [displayItem, setDisplayItem] = useState<TMDBResult | null>(null);

  const years = useMemo(() => Array.from({ length: 35 }, (_, i) => new Date().getFullYear() - i), []);

  useEffect(() => {
    getGenres(mediaType).then(setGenres);
    setCurrentPage(1);
  }, [mediaType]);

  useEffect(() => {
    const fetchCatalog = async () => {
      setLoading(true);
      try {
        const res = await discoverMedia(mediaType, sortBy, selectedGenre, selectedYear, currentPage, selectedProvider);
        if (currentPage === 1) {
          setItems(res);
        } else {
          setItems((prev) => {
            const existingIds = new Set(prev.map((i) => i.id));
            const newOnes = res.filter((i) => !existingIds.has(i.id));
            return [...prev, ...newOnes];
          });
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchCatalog();
  }, [mediaType, sortBy, selectedGenre, selectedYear, currentPage, selectedProvider]);

  const handleGenreChange = (genreId?: number) => {
    setSelectedGenre(genreId);
    setCurrentPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (genreId) {
        next.set('genre', genreId.toString());
        const match = genres.find((g) => g.id === genreId);
        if (match) next.set('genreName', match.name);
      } else {
        next.delete('genre');
        next.delete('genreName');
      }
      return next;
    });
  };

  const handleMediaTypeChange = (type: MediaType) => {
    setMediaType(type);
    setSelectedGenre(undefined);
    setCurrentPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('type', type === MediaType.TV ? 'tv' : 'movie');
      next.delete('genre');
      next.delete('genreName');
      return next;
    });
  };

  const handleResetFilters = () => {
    setSelectedGenre(undefined);
    setSelectedProvider(undefined);
    setSelectedYear(undefined);
    setSortBy('popularity.desc');
    setKeyword('');
    setCurrentPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams();
      next.set('type', prev.get('type') === 'tv' ? 'tv' : 'movie');
      return next;
    });
  };

  const activeGenreName = searchParams.get('genreName') || genres.find((g) => g.id === selectedGenre)?.name;
  const activeProviderName = searchParams.get('providerName') || STREAMING_PROVIDERS.find((p) => p.id === selectedProvider)?.name;

  const activeChips = useMemo(
    () =>
      buildActiveFilterChips({
        selectedGenre,
        genreName: activeGenreName,
        selectedProvider,
        providerName: activeProviderName,
        selectedYear,
        sortBy,
      }),
    [selectedGenre, activeGenreName, selectedProvider, activeProviderName, selectedYear, sortBy]
  );

  const visibleItems = useMemo(() => filterCatalogByKeyword(items, keyword), [items, keyword]);

  const handleRemoveChip = (key: 'genre' | 'provider' | 'year' | 'sort') => {
    setCurrentPage(1);
    if (key === 'genre') handleGenreChange(undefined);
    if (key === 'provider') {
      setSelectedProvider(undefined);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('provider');
        next.delete('providerName');
        return next;
      });
    }
    if (key === 'year') {
      setSelectedYear(undefined);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('year');
        return next;
      });
    }
    if (key === 'sort') {
      setSortBy('popularity.desc');
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('sort');
        next.delete('sortBy');
        return next;
      });
    }
  };

  const handleSpin = async () => {
    setSpinning(true);
    setRouletteWinner(null);
    setDisplayItem(null);
    setRouletteError(null);

    try {
      const randomPage = Math.floor(Math.random() * 15) + 1;
      const results = await discoverMedia(
        mediaType,
        'popularity.desc',
        selectedGenre,
        selectedYear,
        randomPage,
        selectedProvider
      );

      if (results.length > 0) {
        let steps = 0;
        const maxSteps = 16;
        const interval = setInterval(() => {
          const randomIdx = Math.floor(Math.random() * results.length);
          setDisplayItem(results[randomIdx]);
          steps++;

          if (steps >= maxSteps) {
            clearInterval(interval);
            const finalWinner = results[Math.floor(Math.random() * results.length)];
            setDisplayItem(finalWinner);
            setRouletteWinner(finalWinner);
            setSpinning(false);
          }
        }, 105);
      } else {
        setSpinning(false);
        setRouletteError('No titles found for these exact filters. Try choosing "All Genres" or any year.');
      }
    } catch {
      setSpinning(false);
      setRouletteError('Roulette encountered a network error. Please try spinning again.');
    }
  };

  const handleRouletteClose = () => {
    setIsRouletteOpen(false);
    setRouletteWinner(null);
    setDisplayItem(null);
    setRouletteError(null);
  };

  useEffect(() => {
    if (!isRouletteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleRouletteClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRouletteOpen]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 min-h-screen animate-fade-in relative text-[var(--text-main)]">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-5 mb-7 border-b border-[var(--border-subtle)] pb-6">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[rgb(var(--primary-color))] block mb-1">
            Catalog Explorer
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[var(--text-main)] tracking-tight">
            Discover
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
            Filter films and series by genre, streaming platform, release year, or rating.
          </p>
        </div>

        {/* Media Type Segmented Switcher + Integrated Roulette CTA */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1 apple-glass-pill p-1 rounded-xl">
            <button
              type="button"
              onClick={() => handleMediaTypeChange(MediaType.MOVIE)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                mediaType === MediaType.MOVIE
                  ? 'bg-[rgb(var(--primary-color))] text-white shadow-md shadow-[rgb(var(--primary-color))]/30'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <Film className="w-4 h-4" />
              <span>Movies</span>
            </button>
            <button
              type="button"
              onClick={() => handleMediaTypeChange(MediaType.TV)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                mediaType === MediaType.TV
                  ? 'bg-[rgb(var(--primary-color))] text-white shadow-md shadow-[rgb(var(--primary-color))]/30'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>TV Shows</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsRouletteOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.55)] text-xs sm:text-sm font-semibold text-[var(--text-main)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Dices className="w-4 h-4 text-[rgb(var(--primary-color))]" />
            <span>Surprise Me</span>
          </button>
        </div>
      </div>

      {/* Filter Selectors Bar */}
      <div className="apple-glass p-4 sm:p-5 rounded-2xl mb-7 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Quick Title Filter */}
          <div className="flex flex-col gap-1">
            <label htmlFor="discover-keyword" className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              Filter Loaded
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-3 pointer-events-none" />
              <input
                id="discover-keyword"
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Match title..."
                className="w-full bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-main)] placeholder-[var(--text-muted)] text-xs sm:text-sm rounded-xl pl-8 pr-8 py-2.5 focus:border-[rgb(var(--primary-color))] outline-none font-medium"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  aria-label="Clear keyword"
                  className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Genre Dropdown */}
          <div className="flex flex-col gap-1">
            <label htmlFor="discover-genre" className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              Genre
            </label>
            <select
              id="discover-genre"
              value={selectedGenre || ''}
              onChange={(e) => handleGenreChange(e.target.value ? Number(e.target.value) : undefined)}
              className="w-full bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-main)] text-xs sm:text-sm rounded-xl px-3.5 py-2.5 focus:border-[rgb(var(--primary-color))] outline-none font-medium cursor-pointer"
            >
              <option value="">All Genres</option>
              {genres.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          {/* Streaming Provider Dropdown */}
          <div className="flex flex-col gap-1">
            <label htmlFor="discover-provider" className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              Platform
            </label>
            <select
              id="discover-provider"
              value={selectedProvider || ''}
              onChange={(e) => {
                setSelectedProvider(e.target.value ? Number(e.target.value) : undefined);
                setCurrentPage(1);
              }}
              className="w-full bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-main)] text-xs sm:text-sm rounded-xl px-3.5 py-2.5 focus:border-[rgb(var(--primary-color))] outline-none font-medium cursor-pointer"
            >
              <option value="">All Platforms</option>
              {STREAMING_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Release Year Dropdown */}
          <div className="flex flex-col gap-1">
            <label htmlFor="discover-year" className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              Year
            </label>
            <select
              id="discover-year"
              value={selectedYear || ''}
              onChange={(e) => {
                setSelectedYear(e.target.value ? Number(e.target.value) : undefined);
                setCurrentPage(1);
              }}
              className="w-full bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-main)] text-xs sm:text-sm rounded-xl px-3.5 py-2.5 focus:border-[rgb(var(--primary-color))] outline-none font-medium cursor-pointer font-mono tabular-nums"
            >
              <option value="">All Years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {/* Sort By Dropdown */}
          <div className="flex flex-col gap-1">
            <label htmlFor="discover-sort" className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
              Sort Order
            </label>
            <select
              id="discover-sort"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-main)] text-xs sm:text-sm rounded-xl px-3.5 py-2.5 focus:border-[rgb(var(--primary-color))] outline-none font-medium cursor-pointer"
            >
              <option value="popularity.desc">Most Popular</option>
              <option value="vote_average.desc">Highest Rated</option>
              <option value="primary_release_date.desc">Newest Releases</option>
              <option value="revenue.desc">Box Office</option>
            </select>
          </div>
        </div>

        {/* Quick Streaming Platform Strip */}
        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider shrink-0 pr-1">
            Platforms
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedProvider(undefined);
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
              !selectedProvider
                ? 'bg-[rgb(var(--primary-color))] text-white shadow-sm'
                : 'bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            All
          </button>
          {STREAMING_PROVIDERS.slice(0, 10).map((p) => {
            const active = selectedProvider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedProvider(active ? undefined : p.id);
                  setCurrentPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 border transition-all cursor-pointer ${
                  active
                    ? 'bg-[rgba(var(--primary-color),0.16)] border-[rgb(var(--primary-color))] text-[var(--text-main)] shadow-sm'
                    : 'bg-[var(--bg-main)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="w-4 h-4 rounded bg-[#121216] p-0.5 flex items-center justify-center shrink-0">
                  <img
                    src={`https://image.tmdb.org/t/p/original${p.logoPath}`}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </span>
                <span className="whitespace-nowrap">{p.name}</span>
              </button>
            );
          })}
        </div>

        {/* Active Filter Summary */}
        {(activeChips.length > 0 || keyword.trim().length > 0) && (
          <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 flex-wrap text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[var(--text-muted)] font-medium">Active:</span>
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => handleRemoveChip(chip.key)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[rgba(var(--primary-color),0.16)] border border-[rgba(var(--primary-color),0.35)] text-[var(--text-main)] hover:bg-[rgba(var(--primary-color),0.25)] transition-colors cursor-pointer"
                >
                  <span className="text-[var(--text-muted)]">{chip.label}:</span>
                  <span className="font-semibold">{chip.value}</span>
                  <X className="w-3 h-3 text-[rgb(var(--primary-color))]" />
                </button>
              ))}
              {keyword.trim() && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-main)] cursor-pointer"
                >
                  <span>Title: "{keyword.trim()}"</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[rgb(var(--primary-color))] hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset all</span>
            </button>
          </div>
        )}
      </div>

      {/* Results Header */}
      <div>
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-main)] tracking-tight">
              {activeGenreName || 'Curated'} {mediaType === MediaType.TV ? 'Series' : 'Films'}
            </h2>
            <span className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
              {visibleItems.length} {visibleItems.length === 1 ? 'title' : 'titles'}
            </span>
          </div>
        </div>

        {loading && currentPage === 1 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
            {[...Array(18)].map((_, i) => (
              <div key={i} className="space-y-2.5">
                <div className="aspect-[2/3] skeleton-loader rounded-2xl border border-[var(--border-subtle)]" />
                <div className="h-3.5 w-4/5 skeleton-loader rounded" />
                <div className="h-3 w-1/2 skeleton-loader rounded" />
              </div>
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="text-center py-24 text-[var(--text-muted)] bg-[var(--bg-card)] rounded-3xl border border-[var(--border-subtle)] p-8">
            <Filter className="w-10 h-10 mx-auto mb-3 opacity-40" />
            <h3 className="font-display text-lg font-bold text-[var(--text-main)] mb-1">No matching titles</h3>
            <p className="text-sm max-w-sm mx-auto mb-5">
              No titles match this combination of filters. Reset filters or broaden the release year.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-5 py-2.5 rounded-xl bg-[rgb(var(--primary-color))] text-white text-xs font-bold hover:brightness-110 transition-all cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
              {visibleItems.map((item) => (
                <MediaCard key={`${mediaType}-${item.id}`} item={item} onClick={onSelect} />
              ))}
            </div>

            <div className="flex justify-center mt-12 mb-6">
              <button
                type="button"
                onClick={() => setCurrentPage((prev) => prev + 1)}
                disabled={loading}
                className="px-7 py-3 bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-[var(--text-main)] border border-[var(--border-subtle)] rounded-xl font-semibold text-sm transition-colors flex items-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading...</span>
                  </>
                ) : (
                  <span>Load More</span>
                )}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Movie Roulette Modal */}
      {isRouletteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Random Title Roulette"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in"
          onClick={handleRouletteClose}
        >
          <div
            className="bg-[var(--bg-card)] border border-[var(--border-subtle)] w-full max-w-md rounded-2xl p-6 relative shadow-2xl flex flex-col items-center text-[var(--text-main)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={handleRouletteClose}
              className="absolute top-4 right-4 p-1.5 rounded-lg bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="text-center mb-5">
              <h3 className="font-display text-xl font-bold text-[var(--text-main)] flex items-center justify-center gap-2 tracking-tight">
                <Dices className="w-5 h-5 text-[rgb(var(--primary-color))]" />
                {spinning ? 'Picking a title...' : rouletteWinner ? 'Selected Title' : 'Random Pick'}
              </h3>
              <p className="text-[var(--text-muted)] text-xs mt-1">
                {spinning
                  ? 'Filtering matching releases...'
                  : rouletteWinner
                    ? 'Ready to watch'
                    : 'Pick a random film or series from your current filters.'}
              </p>
            </div>

            {rouletteError && (
              <div className="w-full mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{rouletteError}</span>
              </div>
            )}

            <div className="w-full aspect-[2/3] max-h-[360px] bg-black/80 rounded-2xl mb-5 relative overflow-hidden border border-[var(--border-subtle)] shadow-2xl flex items-center justify-center group">
              {!spinning && !displayItem && !rouletteWinner && (
                <div className="text-center p-6 opacity-70">
                  <Dices className="w-12 h-12 mx-auto mb-3 text-[rgb(var(--primary-color))]" />
                  <p className="font-bold text-sm text-white">Press Spin to Start</p>
                  <p className="text-xs text-white/50 mt-1">Uses your currently selected filters</p>
                </div>
              )}

              {displayItem && (
                <>
                  <img
                    src={resolveMediaImageUrl(displayItem.poster_path, 'poster') || POSTER_FALLBACK_SVG}
                    alt={displayItem.title || displayItem.name || 'Poster'}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = POSTER_FALLBACK_SVG;
                    }}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent" />

                  <div className="absolute bottom-0 left-0 w-full p-4 text-center">
                    <h2 className="font-display text-white text-lg sm:text-xl font-bold leading-tight drop-shadow-md mb-1 line-clamp-2">
                      {displayItem.title || displayItem.name}
                    </h2>
                    <div className="flex justify-center items-center gap-2 text-xs text-white/80 font-medium tabular-nums">
                      {typeof displayItem.vote_average === 'number' && displayItem.vote_average > 0 && (
                        <span className="text-amber-400 flex items-center gap-1 font-bold font-mono">
                          <Star className="w-3.5 h-3.5 fill-amber-400" />
                          {displayItem.vote_average.toFixed(1)}
                        </span>
                      )}
                      {(displayItem.release_date || displayItem.first_air_date) && (
                        <>
                          <span>·</span>
                          <span className="font-mono">{(displayItem.release_date || displayItem.first_air_date)?.split('-')[0]}</span>
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="w-full space-y-2.5">
              {!rouletteWinner ? (
                <button
                  type="button"
                  onClick={handleSpin}
                  disabled={spinning}
                  className="w-full py-3 bg-[rgb(var(--primary-color))] hover:brightness-110 text-white rounded-xl font-semibold text-sm disabled:opacity-50 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {spinning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Dices className="w-4 h-4" />}
                  <span>{spinning ? 'Selecting...' : 'Spin Roulette'}</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 animate-in fade-in slide-in-from-bottom-2">
                  <button
                    type="button"
                    onClick={handleSpin}
                    className="py-3 bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border-subtle)] rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" /> Spin Again
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleRouletteClose();
                      onSelect(rouletteWinner);
                    }}
                    className="py-3 bg-[rgb(var(--primary-color))] hover:brightness-110 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[rgb(var(--primary-color))]/25 transition-transform hover:scale-[1.02] cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" /> Watch Now
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
