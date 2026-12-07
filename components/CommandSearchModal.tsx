import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { searchMedia } from '../services/tmdb';
import { searchAnimeList, mapAniListToTMDB } from '../services/anilist';
import { rankSearchResults, getSpellCorrection } from '../services/searchUtils';
import { TMDBResult, MediaType } from '../types';
import { TMDB_POSTER_BASE, POSTER_FALLBACK_SVG } from '../constants';
import { Search, Star, X, Loader2, ArrowRight, CornerDownLeft, Music, Play } from 'lucide-react';
import type { MusicTrack } from '../src/modules/music/types';

interface CommandSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (item: TMDBResult) => void;
}

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  isOpen,
  onClose,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'video' | 'music'>('all');
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const navigate = useNavigate();

  // Focus input when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    } else {
      setQuery('');
      setFilterMode('all');
      setHighlightedIdx(-1);
    }
  }, [isOpen]);

  // Handle Escape key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // TMDB search query hook
  const { data: tmdbResults, isLoading: isTmdbLoading } = useQuery({
    queryKey: ['cmd-search', query],
    queryFn: () => searchMedia(query),
    enabled: query.trim().length >= 2,
    staleTime: 1000 * 60 * 3,
  });

  // AniList search query hook
  const { data: animeResultsRaw, isLoading: isAnimeLoading } = useQuery({
    queryKey: ['cmd-search-anime', query],
    queryFn: () => searchAnimeList(query),
    enabled: query.trim().length >= 2,
    staleTime: 1000 * 60 * 3,
  });

  // Xainy Music song search — lazy-imported so youtubei.js stays out of the main bundle
  const { data: musicTracks, isLoading: isMusicLoading } = useQuery({
    queryKey: ['cmd-music-search', query],
    queryFn: async () => {
      const { searchInnerTube } = await import('../src/modules/music/api/innertube');
      return searchInnerTube(query);
    },
    enabled: query.trim().length >= 2,
    staleTime: 1000 * 60 * 3,
  });

  // Play a song: queue it in the music store, then ensure the music module is mounted
  const handlePlaySong = async (track: MusicTrack, queue?: MusicTrack[]) => {
    onClose();
    const { useMusicPlayerStore } = await import('../src/modules/music/store/useMusicPlayerStore');
    useMusicPlayerStore.getState().playTrack(track, queue);
    navigate('/music');
  };

  // Combined hybrid results
  const results = useMemo(() => {
    const combined: TMDBResult[] = [];
    const seen = new Set<string>();

    if (animeResultsRaw && animeResultsRaw.length > 0) {
      for (const a of animeResultsRaw.slice(0, 4)) {
        const mapped = mapAniListToTMDB(a);
        const key = (mapped.title || mapped.name || '').toLowerCase().trim();
        seen.add(key);
        combined.push(mapped);
      }
    }

    if (tmdbResults && tmdbResults.length > 0) {
      for (const t of tmdbResults) {
        const key = (t.title || t.name || '').toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(t);
        }
      }
    }

    return rankSearchResults(combined, query);
  }, [animeResultsRaw, tmdbResults, query]);

  const songResults = musicTracks ?? [];
  const visibleSongs = useMemo(
    () => (filterMode === 'video' ? [] : songResults.slice(0, filterMode === 'music' ? 8 : 4)),
    [filterMode, songResults]
  );
  const visibleMedia = useMemo(
    () => (filterMode === 'music' ? [] : results.slice(0, filterMode === 'video' ? 10 : 8)),
    [filterMode, results]
  );

  // Build ordered navigable entries for keyboard Up/Down/Enter
  const flatEntries = useMemo(() => {
    const entries: Array<
      | { kind: 'song'; track: MusicTrack }
      | { kind: 'media'; item: TMDBResult }
    > = [];
    visibleSongs.forEach((track) => entries.push({ kind: 'song', track }));
    visibleMedia.forEach((item) => entries.push({ kind: 'media', item }));
    return entries;
  }, [visibleSongs, visibleMedia]);

  useEffect(() => {
    setHighlightedIdx(-1);
  }, [query, filterMode]);

  useEffect(() => {
    if (highlightedIdx >= 0 && itemRefs.current[highlightedIdx]) {
      itemRefs.current[highlightedIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIdx]);

  const hasAnyResults = results.length > 0 || songResults.length > 0;
  const isLoading = (isTmdbLoading || isAnimeLoading || isMusicLoading) && !hasAnyResults;

  if (!isOpen) return null;

  const handleItemClick = (item: TMDBResult) => {
    onClose();
    onSelect(item);
  };

  const handleViewAllResults = () => {
    onClose();
    const trimmed = query.trim();
    if (trimmed) {
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/search');
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (flatEntries.length === 0) return;
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % flatEntries.length);
    } else if (e.key === 'ArrowUp') {
      if (flatEntries.length === 0) return;
      e.preventDefault();
      setHighlightedIdx((prev) => (prev <= 0 ? flatEntries.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIdx >= 0 && flatEntries[highlightedIdx]) {
        const entry = flatEntries[highlightedIdx];
        if (entry.kind === 'song') {
          void handlePlaySong(entry.track, songResults);
        } else {
          handleItemClick(entry.item);
        }
      } else {
        handleViewAllResults();
      }
    }
  };

  const trendingTags = ['The Outlaws', 'AKA', 'Unstoppable', 'Havoc', 'Demon Slayer', 'The Judge from Hell', 'Mouse'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global quick search"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-start justify-center pt-14 sm:pt-20 px-4 pb-6 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-elevated)]/95 backdrop-blur-2xl backdrop-saturate-150 border border-[var(--glass-border)] rounded-3xl shadow-[0_24px_60px_rgba(0,0,0,0.5)] overflow-hidden flex flex-col max-h-[82vh] text-[var(--text-main)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3.5 border-b border-[var(--border-subtle)] gap-3 bg-[var(--bg-card)]/80">
          <Search className="w-5 h-5 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search movies, series, anime, actors, or songs..."
            className="w-full bg-transparent text-sm sm:text-base text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search query"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="hidden sm:flex items-center gap-1 text-[11px] font-mono text-[var(--text-muted)] bg-[var(--bg-input)] px-2 py-0.5 rounded border border-[var(--border-subtle)] shrink-0">
            <span>ESC</span> to exit
          </div>
        </div>

        {/* Filter Scope Strip when results exist */}
        {hasAnyResults && (
          <div className="flex items-center gap-1.5 px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-main)]/40 text-xs">
            {[
              { id: 'all' as const, label: `All (${results.length + songResults.length})` },
              { id: 'video' as const, label: `Titles (${results.length})` },
              { id: 'music' as const, label: `Music (${songResults.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer tabular-nums ${
                  filterMode === tab.id
                    ? 'bg-[rgb(var(--primary-color))] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* Results Container */}
        <div className="overflow-y-auto flex-1 custom-scrollbar p-3">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-[var(--text-muted)] gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[rgb(var(--primary-color))]" />
              <span className="text-xs">Searching catalog...</span>
            </div>
          ) : hasAnyResults ? (
            <div className="space-y-1">
              {visibleSongs.length > 0 && (
                <>
                  <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider px-2 py-1 flex items-center gap-1.5">
                    <Music className="w-3 h-3 text-[rgb(var(--primary-color))]" />
                    <span>Songs</span>
                    <span className="normal-case font-medium opacity-75">· StreamHub Music</span>
                  </div>

                  {visibleSongs.map((track, idx) => {
                    const isHighlighted = highlightedIdx === idx;
                    const fmtDur = (s?: number) => {
                      if (!s || s <= 0) return '';
                      const m = Math.floor(s / 60);
                      const sec = Math.floor(s % 60);
                      return `${m}:${sec < 10 ? '0' : ''}${sec}`;
                    };
                    return (
                      <button
                        key={`song-${track.id}`}
                        ref={(el) => { itemRefs.current[idx] = el; }}
                        type="button"
                        onClick={() => handlePlaySong(track, songResults)}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        className={`w-full text-left flex items-center gap-3.5 p-2 rounded-xl cursor-pointer transition-all group border ${
                          isHighlighted
                            ? 'bg-[var(--bg-hover)] border-[rgba(var(--primary-color),0.45)]'
                            : 'border-transparent hover:bg-[var(--bg-hover)]/75'
                        }`}
                      >
                        <img
                          src={track.artwork}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = POSTER_FALLBACK_SVG;
                          }}
                          className="w-10 h-10 rounded-lg object-cover bg-[var(--bg-input)] shrink-0 shadow group-hover:scale-105 transition-transform"
                        />
                        <div className="min-w-0 flex-1">
                          <h4 className="text-sm font-bold text-[var(--text-main)] truncate group-hover:text-[rgb(var(--primary-color))] transition-colors">
                            {track.title}
                          </h4>
                          <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                            {track.artist}{track.album ? ` · ${track.album}` : ''}
                          </p>
                        </div>
                        {track.duration ? (
                          <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">{fmtDur(track.duration)}</span>
                        ) : null}
                        <Play className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-main)] shrink-0 ml-1" />
                      </button>
                    );
                  })}
                </>
              )}

              {visibleMedia.length > 0 && (
                <>
                  <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider px-2 py-1 flex items-center justify-between pt-2">
                    <span>Top Titles</span>
                    <span className="tabular-nums">{results.length} found</span>
                  </div>

                  {visibleMedia.map((item, idx) => {
                    const flatIdx = visibleSongs.length + idx;
                    const isHighlighted = highlightedIdx === flatIdx;
                    const title = item.title || item.name || 'Untitled';
                    const year = (item.release_date || item.first_air_date)?.split('-')[0] || '';
                    const poster = item.poster_path
                      ? (item.poster_path.startsWith('http') ? item.poster_path : `${TMDB_POSTER_BASE}${item.poster_path}`)
                      : POSTER_FALLBACK_SVG;

                    return (
                      <button
                        key={`${item.media_type || 'media'}_${item.id}`}
                        ref={(el) => { itemRefs.current[flatIdx] = el; }}
                        type="button"
                        onClick={() => handleItemClick(item)}
                        onMouseEnter={() => setHighlightedIdx(flatIdx)}
                        className={`w-full text-left flex items-center gap-3.5 p-2 rounded-xl cursor-pointer transition-all group border ${
                          isHighlighted
                            ? 'bg-[var(--bg-hover)] border-[rgba(var(--primary-color),0.45)]'
                            : 'border-transparent hover:bg-[var(--bg-hover)]/75'
                        }`}
                      >
                        <img
                          src={poster}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = POSTER_FALLBACK_SVG;
                          }}
                          className="w-10 h-14 rounded-lg object-cover bg-[var(--bg-input)] shrink-0 shadow group-hover:scale-105 transition-transform"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-bold text-[var(--text-main)] truncate group-hover:text-[rgb(var(--primary-color))] transition-colors">
                              {title}
                            </h4>
                            {item.vote_average ? (
                              <span className="flex items-center gap-0.5 text-xs text-amber-500 shrink-0 font-semibold font-mono tabular-nums">
                                <Star className="w-3 h-3 fill-amber-500" />
                                {item.vote_average.toFixed(1)}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-0.5">
                            {item.anilist_id ? (
                              <span className="text-[rgb(var(--primary-color))] font-medium">
                                Anime
                              </span>
                            ) : (
                              <span className="capitalize">{item.media_type === MediaType.TV ? 'Series' : item.media_type === MediaType.MOVIE ? 'Movie' : 'Person'}</span>
                            )}
                            {year && <span className="font-mono tabular-nums">· {year}</span>}
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--text-main)] group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>
                    );
                  })}
                </>
              )}

              {visibleSongs.length === 0 && visibleMedia.length === 0 && (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                  No matches in this filter tab. Switch to All results below.
                </div>
              )}

              {/* View all button */}
              <button
                type="button"
                onClick={handleViewAllResults}
                className="w-full mt-2 py-2.5 px-3 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[rgb(var(--primary-color))] flex items-center justify-center gap-2 transition-colors border border-[var(--border-subtle)] cursor-pointer"
              >
                <span>View all results for "{query}"</span>
                <CornerDownLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : query.trim().length >= 2 ? (
            <div className="py-16 text-center text-[var(--text-muted)]">
              <p className="text-sm font-medium text-[var(--text-main)]">No titles found matching "{query}"</p>
              <p className="text-xs mt-1">Try another title or browse genres from Discover.</p>
            </div>
          ) : (
            /* Quick suggestions */
            <div className="p-3">
              <div className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-2.5">
                Popular Searches
              </div>
              <div className="flex flex-wrap gap-2">
                {trendingTags.map(tag => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuery(tag)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors border border-[var(--border-subtle)] cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer shortcuts */}
        <div className="px-4 py-2.5 bg-[var(--bg-card)]/90 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span><kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-main)] font-mono">↑↓</kbd> Navigate</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-main)] font-mono">↵</kbd> Open</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-main)] font-mono">ESC</kbd> Close</span>
          </div>
          <span className="text-[10px] opacity-75">StreamHub Search</span>
        </div>
      </div>
    </div>
  );
};
