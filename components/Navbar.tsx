import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Search, X, Settings, Sun, Moon, Command,
  Github, Instagram, ChevronRight, Home, Compass,
  Flame, Trophy, Tv, Music2, Bookmark, PanelLeft
} from 'lucide-react';
import { CommandSearchModal } from './CommandSearchModal';
import { NavbarNowPlayingPill } from './NavbarNowPlayingPill';
import { TMDBResult, MediaType } from '../types';
import { preloadRoute } from '../services/routePreloader';
import { getWatchlist } from '../services/storage';

interface NavbarProps {
  onOpenSettings: () => void;
  currentMode: 'light' | 'dark';
  onToggleMode: () => void;
}

const XainyMark: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 32 32"
    className={`${className} text-[var(--text-main)] transition-transform duration-200 group-hover:scale-105 shrink-0`}
    fill="none"
    aria-hidden="true"
  >
    <path d="M7 7L25 25M25 7L7 25" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
    <circle cx="16" cy="16" r="2.2" fill="rgb(var(--primary-color))" />
  </svg>
);

export const Navbar: React.FC<NavbarProps> = ({ onOpenSettings, currentMode, onToggleMode }) => {
  const [query, setQuery] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [watchlistCount, setWatchlistCount] = useState(0);

  const navigate = useNavigate();
  const location = useLocation();
  const sidebarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const next = window.scrollY > 12;
        setIsScrolled((prev) => (prev === next ? prev : next));
      });
    };
    setIsScrolled(window.scrollY > 12);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const updateCount = () => {
      try {
        const list = getWatchlist();
        setWatchlistCount(Array.isArray(list) ? list.length : 0);
      } catch {
        setWatchlistCount(0);
      }
    };
    updateCount();
    window.addEventListener('storage', updateCount);
    window.addEventListener('xainy_storage_update', updateCount);
    return () => {
      window.removeEventListener('storage', updateCount);
      window.removeEventListener('xainy_storage_update', updateCount);
    };
  }, [location.pathname]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandOpen(prev => !prev);
      } else if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        setIsCommandOpen(true);
      } else if (e.key === 'Escape' && isSidebarOpen) {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSidebarOpen]);

  useEffect(() => {
    document.body.style.overflow = isSidebarOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isSidebarOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
    setIsSidebarOpen(false);
  };

  const handleCommandSelect = (item: TMDBResult) => {
    const state = { item };
    if (item.media_type === MediaType.MOVIE) {
      navigate(`/movie/${item.id}`, { state });
    } else if (item.media_type === MediaType.TV) {
      navigate(`/tv/${item.id}`, { state });
    } else if (item.title) {
      navigate(`/movie/${item.id}`, { state });
    } else {
      navigate(`/tv/${item.id}`, { state });
    }
  };

  const navLinks = [
    { path: '/', label: 'Home', icon: Home, description: 'Featured films, series and resume queue' },
    { path: '/discover', label: 'Discover', icon: Compass, description: 'Filter by genre, year, platform and rating' },
    { path: '/anime', label: 'Anime', icon: Flame, description: 'Seasonal simulcasts, top series and studios' },
    { path: '/sports', label: 'Sports', icon: Trophy, description: 'Live match fixtures, scores and standings' },
    { path: '/livetv', label: 'Live TV', icon: Tv, description: 'Global broadcast channels and EPG guide' },
    { path: '/music', label: 'Music', icon: Music2, description: 'Tracks, soundtracks and live radio' },
    {
      path: '/library',
      label: 'Library',
      icon: Bookmark,
      count: watchlistCount > 0 ? watchlistCount : undefined,
      description: 'Saved watchlist and playback progress',
    },
  ];

  const quickGenres = [
    { id: 28, name: 'Action' },
    { id: 878, name: 'Sci-Fi' },
    { id: 18, name: 'Drama' },
    { id: 35, name: 'Comedy' },
    { id: 27, name: 'Horror' },
    { id: 16, name: 'Animation' },
  ];

  const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent || '');
  const normalizedPath = (() => {
    const raw = location.pathname === '/index.html' ? '/' : location.pathname;
    if (!raw || raw === '/') return '/';
    return raw.replace(/\/+$/, '') || '/';
  })();
  const isNavActive = (path: string) =>
    path === '/' ? normalizedPath === '/' : normalizedPath === path || normalizedPath.startsWith(`${path}/`);

  return (
    <>
      <nav
        aria-label="Main navigation"
        className={`sticky top-0 z-40 transition-all duration-200 overflow-x-clip ${
          isScrolled
            ? 'bg-[var(--glass-bg)] backdrop-blur-xl border-b border-[var(--glass-border)] py-2.5'
            : 'bg-gradient-to-b from-[var(--bg-main)]/90 via-[var(--bg-main)]/50 to-transparent py-3'
        }`}
      >
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-3 min-w-0">

            {/* Left: Sidebar Toggle + Brand Lockup */}
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open navigation sidebar"
                aria-expanded={isSidebarOpen}
                title="Navigation Menu"
                className="p-2.5 sm:p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[rgba(var(--primary-color),0.5)] transition-colors cursor-pointer shrink-0"
              >
                <PanelLeft className="w-4 h-4" />
              </button>

              <Link
                to="/"
                className="flex items-center gap-2 shrink-0 select-none group"
                title="Xainy Home"
              >
                <XainyMark className="w-6 h-6" />
                <span className="font-display font-bold text-[18px] tracking-[-0.03em] text-[var(--text-main)] whitespace-nowrap">
                  Xainy
                </span>
              </Link>
            </div>

            {/* Center: Segmented Navigation Bar */}
            <div className="hidden lg:flex items-center gap-0.5 xl:gap-1 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-full p-1 shrink-0">
              {navLinks.map(link => {
                const Icon = link.icon;
                const isCurrent = isNavActive(link.path);
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    onPointerEnter={() => preloadRoute(link.path)}
                    onFocus={() => preloadRoute(link.path)}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={`relative px-2.5 xl:px-3 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors duration-150 ${
                      isCurrent
                        ? 'bg-[var(--bg-hover)] text-[var(--text-main)] font-semibold border border-[rgba(var(--primary-color),0.45)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]/60 border border-transparent'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${isCurrent ? 'text-[rgb(var(--primary-color))]' : 'text-[var(--text-muted)]'}`} />
                    <span>{link.label}</span>
                    {link.count !== undefined && (
                      <span
                        className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded-full ${
                          isCurrent
                            ? 'bg-[rgba(var(--primary-color),0.18)] text-[rgb(var(--primary-color))]'
                            : 'bg-[var(--bg-input)] text-[var(--text-muted)]'
                        }`}
                      >
                        {link.count}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <NavbarNowPlayingPill />
              <button
                type="button"
                onClick={() => setIsCommandOpen(true)}
                className="hidden md:flex items-center gap-2 bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.5)] rounded-full px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                aria-label="Search titles"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline pr-1">Search</span>
                <kbd className="hidden xl:inline-flex items-center gap-0.5 text-[10px] font-mono text-[var(--text-muted)] bg-[var(--bg-input)] px-1.5 py-0.5 rounded-full border border-[var(--border-subtle)]">
                  {isMac ? <Command className="w-2.5 h-2.5" /> : <span>Ctrl</span>}
                  <span>K</span>
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => setIsCommandOpen(true)}
                className="md:hidden p-2.5 min-w-[42px] min-h-[42px] flex items-center justify-center rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                aria-label="Open search"
              >
                <Search className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleMode}
                aria-label={currentMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={currentMode === 'dark' ? 'Light mode' : 'Dark mode'}
                className="p-2.5 sm:p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer shrink-0"
              >
                {currentMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => onOpenSettings()}
                aria-label="Open settings"
                title="Preferences"
                data-settings-trigger="header"
                className="p-2.5 sm:p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[rgb(var(--primary-color))] hover:border-[rgba(var(--primary-color),0.5)] transition-colors cursor-pointer shrink-0"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Navigation Sidebar Drawer */}
      {isSidebarOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden" role="dialog" aria-modal="true" aria-label="Navigation sidebar">
          <div
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-md animate-fade-in"
            aria-hidden="true"
          />

          <div className="fixed inset-y-0 left-0 max-w-full flex pr-8 sm:pr-12">
            <div
              ref={sidebarRef}
              className="relative w-screen max-w-[340px] apple-glass-sidebar border-r flex flex-col justify-between overflow-y-auto custom-scrollbar"
            >
              <div>
                {/* Sidebar Header */}
                <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
                  <Link
                    to="/"
                    onClick={() => setIsSidebarOpen(false)}
                    className="flex items-center gap-2 group"
                  >
                    <XainyMark className="w-6 h-6" />
                    <span className="font-display font-bold text-lg tracking-[-0.03em] text-[var(--text-main)]">
                      Xainy
                    </span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen(false)}
                    aria-label="Close sidebar"
                    className="p-2 rounded-full bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Search Input */}
                <div className="p-4 pb-2">
                  <form onSubmit={handleSubmit} className="relative">
                    <input
                      type="text"
                      className="w-full bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg pl-9 pr-8 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[rgb(var(--primary-color))]"
                      placeholder="Search titles, channels..."
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <Search className="absolute left-3 top-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Clear search query"
                        className="absolute right-2.5 top-2.5 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </form>
                </div>

                {/* Navigation List */}
                <div className="px-3.5 py-2 space-y-1">
                  <div className="px-2 pb-1 text-xs font-medium text-[var(--text-muted)]">
                    Browse
                  </div>
                  {navLinks.map(link => {
                    const Icon = link.icon;
                    const isCurrent = isNavActive(link.path);
                    return (
                      <Link
                        key={link.path}
                        to={link.path}
                        onTouchStart={() => preloadRoute(link.path)}
                        onPointerEnter={() => preloadRoute(link.path)}
                        onClick={() => setIsSidebarOpen(false)}
                        className={`flex items-center justify-between px-3 py-2.5 rounded-lg transition-colors duration-150 border ${
                          isCurrent
                            ? 'bg-[rgba(var(--primary-color),0.12)] border-[rgba(var(--primary-color),0.38)] text-[var(--text-main)]'
                            : 'border-transparent hover:bg-[var(--bg-hover)]/75 hover:border-[var(--border-subtle)] text-[var(--text-main)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 pr-2">
                          <span
                            className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                              isCurrent
                                ? 'bg-[rgba(var(--primary-color),0.18)] text-[rgb(var(--primary-color))]'
                                : 'bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold">
                                {link.label}
                              </span>
                              {link.count !== undefined && (
                                <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.2 rounded-full bg-[rgba(var(--primary-color),0.18)] text-[rgb(var(--primary-color))]">
                                  {link.count}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                              {link.description}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 shrink-0 ${isCurrent ? 'text-[rgb(var(--primary-color))]' : 'text-[var(--text-muted)]'}`} />
                      </Link>
                    );
                  })}
                </div>

                {/* Quick Genres */}
                <div className="px-4 py-4 mt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="text-xs font-medium text-[var(--text-muted)]">Genres</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigate('/discover');
                        setIsSidebarOpen(false);
                      }}
                      className="text-xs font-semibold text-[rgb(var(--primary-color))] hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {quickGenres.map(genre => (
                      <button
                        key={genre.id}
                        type="button"
                        onClick={() => {
                          navigate(`/discover?type=movie&genre=${genre.id}&genreName=${encodeURIComponent(genre.name)}`);
                          setIsSidebarOpen(false);
                        }}
                        className="px-2.5 py-1.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.5)] text-xs font-medium text-[var(--text-main)] transition-colors cursor-pointer text-center truncate"
                      >
                        {genre.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Controls */}
              <div className="p-4 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--bg-elevated)]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleMode}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[rgba(var(--primary-color),0.5)] text-xs font-semibold text-[var(--text-main)] transition-colors cursor-pointer"
                  >
                    {currentMode === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                    <span>{currentMode === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                  </button>

                  <button
                    type="button"
                    data-settings-trigger="sidebar"
                    aria-label="Open settings from sidebar"
                    onClick={() => {
                      setIsSidebarOpen(false);
                      onOpenSettings();
                    }}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[var(--text-main)] text-[var(--bg-main)] hover:opacity-90 text-xs font-semibold transition-opacity cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Settings</span>
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-1">
                  <div className="flex items-center gap-3">
                    <a
                      href="https://github.com/anassar12jS"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[var(--text-main)] transition-colors inline-flex items-center gap-1"
                    >
                      <Github className="w-3.5 h-3.5" />
                      <span>GitHub</span>
                    </a>
                    <a
                      href="https://instagram.com/xainyx_"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[var(--text-main)] transition-colors inline-flex items-center gap-1"
                    >
                      <Instagram className="w-3.5 h-3.5" />
                      <span>Instagram</span>
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link to="/dmca" onClick={() => setIsSidebarOpen(false)} className="hover:text-[var(--text-main)]">DMCA</Link>
                    <span>·</span>
                    <Link to="/privacy" onClick={() => setIsSidebarOpen(false)} className="hover:text-[var(--text-main)]">Privacy</Link>
                    <span>·</span>
                    <Link to="/terms" onClick={() => setIsSidebarOpen(false)} className="hover:text-[var(--text-main)]">Terms</Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Quick Navigation Dock */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 min-h-[3.75rem] apple-glass border-t border-[var(--glass-border)] px-2 py-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] flex items-center justify-around"
      >
        {[
          { path: '/', label: 'Home', icon: Home },
          { path: '/discover', label: 'Discover', icon: Compass },
          { path: '/sports', label: 'Sports', icon: Trophy },
          { path: '/livetv', label: 'Live TV', icon: Tv },
          { path: '/music', label: 'Music', icon: Music2 },
        ].map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.path);
          return (
            <Link
              key={item.path}
              to={item.path}
              onTouchStart={() => preloadRoute(item.path)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl min-w-[56px] min-h-[44px] transition-colors ${
                active
                  ? 'text-[rgb(var(--primary-color))] bg-[rgba(var(--primary-color),0.1)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {active && (
                <span aria-hidden="true" className="absolute top-0.5 w-5 h-0.5 rounded-full bg-[rgb(var(--primary-color))]" />
              )}
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-semibold leading-none">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <CommandSearchModal
        isOpen={isCommandOpen}
        onClose={() => setIsCommandOpen(false)}
        onSelect={handleCommandSelect}
      />
    </>
  );
};
