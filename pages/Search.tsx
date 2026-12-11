import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { searchMedia } from '../services/tmdb';
import { searchAnimeList, mapAniListToTMDB } from '../services/anilist';
import { categorizeResults, rankSearchResults, getSpellCorrection } from '../services/searchUtils';
import { MediaCard } from '../components/MediaCard';
import { TMDBResult } from '../types';
import { 
  Search as SearchIcon, Ghost, Film, Tv, User, X
} from 'lucide-react';

interface SearchProps {
  onSelect: (item: TMDBResult) => void;
}

type FilterTab = 'all' | 'movie' | 'tv' | 'anime' | 'person';

export const Search: React.FC<SearchProps> = ({ onSelect }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') || '';
  const navigate = useNavigate();

  const [inputVal, setInputVal] = useState(query);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');

  // Keep inputVal in sync with query parameter
  useEffect(() => {
    setInputVal(query);
  }, [query]);

  // Compute typo spell correction if query was misspelled
  const spellCorrection = useMemo(() => {
    if (!query) return null;
    const correction = getSpellCorrection(query);
    if (correction && correction.toLowerCase() !== query.toLowerCase().trim()) {
      return correction;
    }
    return null;
  }, [query]);

  // Query for TMDB media results
  const { data: tmdbResults, isLoading: isTmdbLoading } = useQuery({
    queryKey: ['search', query],
    queryFn: () => searchMedia(query),
    enabled: !!query.trim(),
    staleTime: 1000 * 60 * 5,
  });

  // Query for AniList anime results in parallel
  const { data: animeRawResults, isLoading: isAnimeLoading } = useQuery({
    queryKey: ['search-anilist', query],
    queryFn: () => searchAnimeList(query),
    enabled: !!query.trim(),
    staleTime: 1000 * 60 * 5,
  });

  // Map AniList results to standard TMDBResult
  const animeResults: TMDBResult[] = useMemo(() => {
    if (!animeRawResults || animeRawResults.length === 0) return [];
    return animeRawResults.map(mapAniListToTMDB);
  }, [animeRawResults]);

  // Categorize TMDB results
  const categorized = useMemo(() => {
    if (!tmdbResults) return { movies: [], tvShows: [], people: [] };
    return categorizeResults(tmdbResults);
  }, [tmdbResults]);

  // Combined Results (De-duplicated & Globally Ranked)
  const combinedAll = useMemo(() => {
    const list: TMDBResult[] = [];
    const seenTitles = new Set<string>();

    // Add AniList anime first so they are preferred if deduplicated by title
    for (const a of animeResults) {
      const key = (a.title || a.name || '').toLowerCase().trim();
      if (key) {
        seenTitles.add(key);
        list.push(a);
      }
    }

    // Add TMDB results
    if (tmdbResults) {
      for (const item of tmdbResults) {
        const key = (item.title || item.name || '').toLowerCase().trim();
        // If it's already present from AniList, keep the AniList one (which has direct anilist_id)
        if (!seenTitles.has(key)) {
          if (key) {
            seenTitles.add(key);
          }
          list.push(item);
        }
      }
    }

    // Rank the entire combined list of both TMDB and AniList together based on relevance, vote count and popularity!
    return rankSearchResults(list, query, spellCorrection || undefined);
  }, [animeResults, tmdbResults, query, spellCorrection]);

  const filteredItems = useMemo(() => {
    if (activeTab === 'movie') return categorized.movies;
    if (activeTab === 'tv') return categorized.tvShows;
    if (activeTab === 'anime') return animeResults;
    if (activeTab === 'person') return categorized.people;
    return combinedAll;
  }, [activeTab, categorized, animeResults, combinedAll]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputVal.trim();
    if (trimmed) {
      setSearchParams({ q: trimmed });
    } else {
      setSearchParams({});
    }
  };

  const clearSearch = () => {
    setInputVal('');
    setSearchParams({});
  };

  const quickSearches = ['The Outlaws', 'AKA', 'Unstoppable', 'Havoc', 'The Judge from Hell', 'Demon Slayer', 'Solo Leveling', 'Jujutsu Kaisen'];

  const isLoading = isTmdbLoading || isAnimeLoading;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 min-h-screen animate-fade-in text-[var(--text-main)]">
      
      {/* Search Bar Input Container */}
      <div className="mb-8">
        <form onSubmit={handleSearchSubmit} className="relative max-w-3xl">
          <div className="relative flex items-center">
            <SearchIcon className="absolute left-4 w-5 h-5 text-[var(--text-muted)] pointer-events-none" />
            <input
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder="Search movies, TV shows, anime, or actors..."
              aria-label="Search movies, TV shows, anime, or actors"
              className="w-full bg-[var(--bg-card)] border border-[var(--border-color)] text-[var(--text-main)] placeholder-[var(--text-muted)] rounded-xl pl-12 pr-28 py-3.5 sm:py-4 text-base sm:text-lg focus:outline-none focus:ring-2 focus:ring-[rgb(var(--primary-color))] transition-colors"
            />
            {inputVal && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear search input"
                className="absolute right-24 p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                title="Clear input"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="submit"
              className="absolute right-2 px-4 py-2 bg-[var(--text-main)] hover:opacity-90 text-[var(--bg-main)] font-semibold text-sm rounded-lg transition-opacity cursor-pointer"
            >
              Search
            </button>
          </div>
        </form>

        {/* Popular / Quick Search Tags */}
        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 text-xs text-[var(--text-muted)] custom-scrollbar">
          <span className="shrink-0 font-medium">
            Popular:
          </span>
          {quickSearches.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => {
                setInputVal(term);
                setSearchParams({ q: term });
              }}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {/* Header and Filter Tabs Bar */}
      {query && (
        <div className="mb-8 border-b border-[var(--border-subtle)] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-main)] flex items-center gap-2 tracking-tight">
              <span>Results for</span>
              <span className="text-[rgb(var(--primary-color))] truncate max-w-sm sm:max-w-md">"{query}"</span>
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1 tabular-nums">
              Found {combinedAll.length} {combinedAll.length === 1 ? 'title' : 'titles'} across Xainy.
            </p>
          </div>

          {/* Filter Tabs */}
          {combinedAll.length > 0 && (
            <div className="flex items-center gap-1.5 bg-[var(--bg-card)] border border-[var(--border-subtle)] p-1 rounded-lg text-xs font-semibold self-start sm:self-auto overflow-x-auto max-w-full tabular-nums">
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                  activeTab === 'all'
                    ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                All ({combinedAll.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('movie')}
                className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  activeTab === 'movie'
                    ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <Film className="w-3 h-3" />
                <span>Movies ({categorized.movies.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tv')}
                className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  activeTab === 'tv'
                    ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <Tv className="w-3 h-3" />
                <span>Series ({categorized.tvShows.length})</span>
              </button>
              {animeResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('anime')}
                  className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                    activeTab === 'anime'
                      ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <span>Anime ({animeResults.length})</span>
                </button>
              )}
              {categorized.people.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('person')}
                  className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                    activeTab === 'person'
                      ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <User className="w-3 h-3" />
                  <span>People ({categorized.people.length})</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Spell Correction / Did You Mean Banner */}
      {spellCorrection && query && (
        <div className="mb-6 p-3.5 sm:p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm animate-fade-in">
          <div>
            <span className="text-[var(--text-muted)] text-xs sm:text-sm">Did you mean: </span>
            <button
              type="button"
              onClick={() => {
                setInputVal(spellCorrection);
                setSearchParams({ q: spellCorrection });
              }}
              className="font-semibold text-[rgb(var(--primary-color))] hover:underline capitalize ml-1 text-sm sm:text-base inline-flex items-center gap-1"
            >
              {spellCorrection}
            </button>
          </div>
          <div className="text-xs text-[var(--text-muted)] sm:self-center">
            Showing closest matches
          </div>
        </div>
      )}

      {/* Loading State */}
      {isLoading && !tmdbResults && !animeRawResults ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6">
          {[...Array(12)].map((_, idx) => (
            <div key={idx} className="space-y-2.5">
              <div className="aspect-[2/3] skeleton-loader rounded-lg border border-[var(--border-subtle)]" />
              <div className="h-3.5 w-4/5 skeleton-loader rounded" />
              <div className="h-3 w-1/2 skeleton-loader rounded" />
            </div>
          ))}
        </div>
      ) : filteredItems && filteredItems.length > 0 ? (
        /* Results Grid */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6 animate-in fade-in slide-in-from-bottom-3">
          {filteredItems.map(item => (
            <div key={`${item.media_type || 'media'}_${item.id}`} className="flex flex-col">
              <MediaCard item={item} onClick={onSelect} />
            </div>
          ))}
        </div>
      ) : query ? (
        /* No Results Empty State */
        <div className="flex flex-col items-center justify-center py-28 text-center text-[var(--text-muted)]">
          <div className="w-20 h-20 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-center mb-6">
            <Ghost className="w-10 h-10 text-[var(--text-muted)] opacity-50" />
          </div>
          <h2 className="text-2xl font-bold text-[var(--text-main)] mb-2">No matching titles found</h2>
          <p className="max-w-md text-sm text-[var(--text-muted)] mb-6 leading-relaxed">
            We couldn't find any titles matching <span className="text-[var(--text-main)] font-semibold">"{query}"</span>. 
            Try verifying your spelling or checking alternative English and Romanized anime titles.
          </p>
          <div className="flex flex-wrap gap-3 justify-center">
            <button 
              onClick={() => navigate('/discover')}
              className="px-6 py-2.5 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg hover:bg-[var(--bg-hover)] transition-colors font-semibold text-sm text-[var(--text-main)] cursor-pointer"
            >
              Explore Discover
            </button>
            <button 
              onClick={() => navigate('/anime')}
              className="px-6 py-2.5 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-lg hover:bg-[var(--bg-hover)] transition-colors font-semibold text-sm text-[var(--text-main)] cursor-pointer"
            >
              Browse Anime
            </button>
            <button 
              onClick={() => navigate('/')}
              className="px-6 py-2.5 bg-[var(--text-main)] rounded-lg hover:opacity-90 transition-opacity font-semibold text-sm text-[var(--bg-main)] cursor-pointer"
            >
              Back to Home
            </button>
          </div>
        </div>
      ) : (
        /* Initial Empty Search State */
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <div className="w-16 h-16 rounded-2xl bg-[rgba(var(--primary-color),0.14)] border border-[rgba(var(--primary-color),0.3)] text-[rgb(var(--primary-color))] flex items-center justify-center mb-4">
            <SearchIcon className="w-8 h-8" />
          </div>
          <h2 className="font-display text-xl font-bold text-[var(--text-main)] mb-2">Search the Catalog</h2>
          <p className="text-sm text-[var(--text-muted)] max-w-sm">
            Search across movies, television series, anime, and cast or crew.
          </p>
        </div>
      )}
    </div>
  );
};
