import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { searchMedia } from '../services/tmdb';
import { searchAnimeList, mapAniListToTMDB } from '../services/anilist';
import { rankSearchResults } from '../services/searchUtils';
import { getProgress, getMode, setMode } from '../services/storage';
import { useMusicPlayerStore } from '../src/modules/music/store/useMusicPlayerStore';
import { TMDBResult, MediaType } from '../types';
import { TMDB_POSTER_BASE, POSTER_FALLBACK_SVG } from '../constants';
import {
  Search, Star, X, Loader2, ArrowRight, CornerDownLeft,
  Settings, SunMoon, Play, Radio, Music, Heart, Sliders, DownloadCloud
} from 'lucide-react';

interface CommandSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (item: TMDBResult) => void;
}

interface QuickActionItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  isOpen,
  onClose,
  onSelect,
}) => {
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    } else {
      setQuery('');
      setHighlightedIdx(-1);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const trimmed = query.trim();

  // Keyboard-first quick actions available right inside Cmd+K
  const quickActions = useMemo<QuickActionItem[]>(() => {
    if (!isOpen) return [];
    const lastProgress = getProgress()[0];
    const audioQuality = useMusicPlayerStore.getState().audioQuality;
    const nextQuality = audioQuality === 'auto' ? 'high' : audioQuality === 'high' ? 'lossless' : 'auto';
    const currentMode = getMode();

    const list: QuickActionItem[] = [];
    if (lastProgress) {
      list.push({
        id: 'resume-last',
        label: `Resume ${lastProgress.title}`,
        hint: lastProgress.media_type === 'tv' && lastProgress.season
          ? `S${lastProgress.season} E${lastProgress.episode || 1}`
          : 'Continue Watching',
        keywords: `resume continue play last watch ${lastProgress.title}`,
        icon: <Play className="w-4 h-4 text-[rgb(var(--primary-color))]" />,
        run: () => {
          const epPath = lastProgress.media_type === 'tv'
            ? `/watch/tv/${lastProgress.id}/${lastProgress.season || 1}/${lastProgress.episode || 1}`
            : `/watch/movie/${lastProgress.id}`;
          navigate(epPath);
        },
      });
    }

    list.push(
      {
        id: 'live-sports',
        label: 'Live Sports & Scores',
        hint: 'Go to /sports',
        keywords: 'sports live football scores matches fixtures',
        icon: <Radio className="w-4 h-4 text-rose-500" />,
        run: () => navigate('/sports'),
      },
      {
        id: 'music-home',
        label: 'Open Xainy Music',
        hint: 'Go to /music',
        keywords: 'music songs player albums audio',
        icon: <Music className="w-4 h-4 text-[#FA2D48]" />,
        run: () => navigate('/music'),
      },
      {
        id: 'music-likes',
        label: 'Play Liked Songs',
        hint: 'Music library',
        keywords: 'liked songs favorites heart music library',
        icon: <Heart className="w-4 h-4 text-pink-500" />,
        run: () => navigate('/music/library/liked'),
      },
      {
        id: 'music-offline',
        label: 'Offline Audio Library',
        hint: 'Cached tracks',
        keywords: 'offline downloads cache saved audio music',
        icon: <DownloadCloud className="w-4 h-4 text-emerald-500" />,
        run: () => navigate('/music/library/offline'),
      },
      {
        id: 'audio-quality',
        label: `Cycle Audio Quality (${audioQuality} → ${nextQuality})`,
        hint: 'Music preference',
        keywords: 'audio quality lossless flac high auto bitrate sound',
        icon: <Sliders className="w-4 h-4 text-sky-500" />,
        run: () => {
          useMusicPlayerStore.getState().setAudioQuality(nextQuality);
          window.dispatchEvent(new Event('xainy:settings-changed'));
        },
      },
      {
        id: 'toggle-mode',
        label: `Switch to ${currentMode === 'dark' ? 'Light' : 'Dark'} Mode`,
        hint: 'Appearance',
        keywords: 'theme dark light mode appearance color',
        icon: <SunMoon className="w-4 h-4 text-amber-500" />,
        run: () => {
          const next = currentMode === 'dark' ? 'light' : 'dark';
          setMode(next);
          document.documentElement.setAttribute('data-theme', next);
          document.documentElement.classList.toggle('dark', next === 'dark');
          window.dispatchEvent(new Event('xainy:settings-changed'));
        },
      },
      {
        id: 'open-settings',
        label: 'Open Settings',
        hint: 'Preferences & sync',
        keywords: 'settings preferences account sync server',
        icon: <Settings className="w-4 h-4 text-[var(--text-muted)]" />,
        run: () => window.dispatchEvent(new Event('xainy:open-settings')),
      },
    );

    if (!trimmed) return list;
    const q = trimmed.toLowerCase();
    return list.filter(
      (a) => a.label.toLowerCase().includes(q) || a.keywords.toLowerCase().includes(q)
    );
  }, [isOpen, trimmed, navigate]);

  const { data: tmdbResults, isLoading: isTmdbLoading } = useQuery({
    queryKey: ['cmd-search', query],
    queryFn: () => searchMedia(query),
    enabled: trimmed.length >= 2,
    staleTime: 1000 * 60 * 3,
  });

  const { data: animeResultsRaw, isLoading: isAnimeLoading } = useQuery({
    queryKey: ['cmd-search-anime', query],
    queryFn: () => searchAnimeList(query),
    enabled: trimmed.length >= 2,
    staleTime: 1000 * 60 * 3,
  });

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

  const visibleMedia = useMemo(() => results.slice(0, 8), [results]);
  const visibleActions = useMemo(() => quickActions.slice(0, trimmed ? 4 : 6), [quickActions, trimmed]);
  const totalNavigable = visibleActions.length + visibleMedia.length;

  useEffect(() => {
    setHighlightedIdx(-1);
  }, [query]);

  useEffect(() => {
    if (highlightedIdx >= 0 && itemRefs.current[highlightedIdx]) {
      itemRefs.current[highlightedIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIdx]);

  const hasAnyResults = results.length > 0;
  const isLoading = (isTmdbLoading || isAnimeLoading) && !hasAnyResults && trimmed.length >= 2;

  if (!isOpen) return null;

  const handleItemClick = (item: TMDBResult) => {
    onClose();
    onSelect(item);
  };

  const handleActionClick = (action: QuickActionItem) => {
    onClose();
    action.run();
  };

  const handleViewAllResults = () => {
    onClose();
    if (trimmed) {
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/search');
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (totalNavigable === 0) return;
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % totalNavigable);
    } else if (e.key === 'ArrowUp') {
      if (totalNavigable === 0) return;
      e.preventDefault();
      setHighlightedIdx((prev) => (prev <= 0 ? totalNavigable - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIdx >= 0) {
        if (highlightedIdx < visibleActions.length) {
          handleActionClick(visibleActions[highlightedIdx]);
        } else {
          const mediaItem = visibleMedia[highlightedIdx - visibleActions.length];
          if (mediaItem) handleItemClick(mediaItem);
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
      aria-label="Global quick search and commands"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-start justify-center pt-14 sm:pt-20 px-4 pb-6 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-elevated)]/95 backdrop-blur-2xl border border-[var(--border-subtle)] rounded-xl shadow-[0_24px_60px_rgba(0,0,0,0.55)] overflow-hidden flex flex-col max-h-[82vh] text-[var(--text-main)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center px-4 py-3.5 border-b border-[var(--border-subtle)] gap-3 bg-[var(--bg-card)]">
          <Search className="w-5 h-5 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search titles, channels, actors, or actions..."
            aria-label="Search titles, channels, actors, or actions"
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

        {/* Results Container */}
        <div className="overflow-y-auto flex-1 custom-scrollbar p-3 space-y-3">
          {/* Quick Actions */}
          {visibleActions.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider px-2 py-0.5">
                Quick Actions
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {visibleActions.map((action, idx) => {
                  const isHighlighted = highlightedIdx === idx;
                  return (
                    <button
                      key={action.id}
                      ref={(el) => { itemRefs.current[idx] = el; }}
                      type="button"
                      onClick={() => handleActionClick(action)}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg cursor-pointer transition-colors border ${
                        isHighlighted
                          ? 'bg-[var(--bg-hover)] border-[rgba(var(--primary-color),0.45)]'
                          : 'border-transparent hover:bg-[var(--bg-hover)]/75'
                      }`}
                    >
                      <span className="w-7 h-7 rounded-md bg-[var(--bg-input)] flex items-center justify-center shrink-0">
                        {action.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-[var(--text-main)] truncate">{action.label}</span>
                        <span className="block text-[10px] text-[var(--text-muted)] truncate">{action.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-[var(--text-muted)] gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[rgb(var(--primary-color))]" />
              <span className="text-xs">Searching catalog...</span>
            </div>
          ) : hasAnyResults ? (
            <div className="space-y-1">
              <div className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider px-2 py-1 flex items-center justify-between">
                <span>Top Titles</span>
                <span className="tabular-nums">{results.length} found</span>
              </div>

              {visibleMedia.map((item, mediaIdx) => {
                const idx = visibleActions.length + mediaIdx;
                const isHighlighted = highlightedIdx === idx;
                const title = item.title || item.name || 'Untitled';
                const year = (item.release_date || item.first_air_date)?.split('-')[0] || '';
                const poster = item.poster_path
                  ? (item.poster_path.startsWith('http') ? item.poster_path : `${TMDB_POSTER_BASE}${item.poster_path}`)
                  : POSTER_FALLBACK_SVG;

                return (
                  <button
                    key={`${item.media_type || 'media'}_${item.id}`}
                    ref={(el) => { itemRefs.current[idx] = el; }}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    onMouseEnter={() => setHighlightedIdx(idx)}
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

              <button
                type="button"
                onClick={handleViewAllResults}
                className="w-full mt-2 py-2.5 px-3 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[rgb(var(--primary-color))] flex items-center justify-center gap-2 transition-colors border border-[var(--border-subtle)] cursor-pointer"
              >
                <span>View all results for "{query}"</span>
                <CornerDownLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : trimmed.length >= 2 && visibleActions.length === 0 ? (
            <div className="py-12 text-center text-[var(--text-muted)]">
              <p className="text-sm font-medium text-[var(--text-main)]">No titles or actions found for "{query}"</p>
              <p className="text-xs mt-1">Try another title or browse genres from Discover.</p>
            </div>
          ) : !trimmed ? (
            <div className="px-2 pt-1 pb-2">
              <div className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-2">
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
          ) : null}
        </div>

        {/* Footer shortcuts */}
        <div className="px-4 py-2.5 bg-[var(--bg-card)] border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span><kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-main)] font-mono">↑↓</kbd> Navigate</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-main)] font-mono">↵</kbd> Open</span>
            <span><kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-main)] font-mono">ESC</kbd> Close</span>
          </div>
          <span className="text-[10px] opacity-75">Xainy Command</span>
        </div>
      </div>
    </div>
  );
};
