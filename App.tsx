import React, { useState, useEffect, useLayoutEffect, Suspense, lazy } from 'react';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { Home } from './pages/Home';
import { SettingsModal } from './components/SettingsModal';
import { PlaybackToast } from './components/PlaybackToast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { getTheme, getMode, setMode as setStorageMode, themeToRgb } from './services/storage';
import { Film, Loader2 } from 'lucide-react';
import { TMDBResult } from './types';
import { warmIdleRoutes } from './services/routePreloader';
// cloudSync (and the whole Firebase SDK it pulls in) is loaded lazily below —
// keeping it out of the entry chunk saves ~700KB of parse/execute on first load.
import { useMusicPlayerStore } from './src/modules/music/store/useMusicPlayerStore';
import { useListenTogetherStore } from './src/modules/music/store/useListenTogetherStore';

// Retry lazy chunk loads once if a transient network/stale-chunk error occurs
const lazyWithRetry = <T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) =>
  lazy(() =>
    factory().catch(
      () =>
        new Promise<{ default: T }>((resolve, reject) => {
          setTimeout(() => {
            factory().then(resolve).catch(reject);
          }, 250);
        })
    )
  );

// Code-split routes to keep the initial bundle small
const Details = lazyWithRetry(() => import('./pages/Details').then(m => ({ default: m.Details })));
const VidyPlayer = lazyWithRetry(() => import('./pages/VidyPlayer').then(m => ({ default: m.VidyPlayer })));
const Library = lazyWithRetry(() => import('./pages/Library').then(m => ({ default: m.Library })));
const Sports = lazyWithRetry(() => import('./pages/Sports').then(m => ({ default: m.Sports })));
const SportsPlayer = lazyWithRetry(() => import('./pages/SportsPlayer').then(m => ({ default: m.SportsPlayer })));
const Discover = lazyWithRetry(() => import('./pages/Discover').then(m => ({ default: m.Discover })));
const Person = lazyWithRetry(() => import('./pages/Person').then(m => ({ default: m.Person })));
const Anime = lazyWithRetry(() => import('./pages/Anime').then(m => ({ default: m.Anime })));
const LiveTV = lazyWithRetry(() => import('./pages/LiveTV').then(m => ({ default: m.LiveTV })));
const MusicModule = lazyWithRetry(() => import('./src/modules/music/MusicModule'));
const Search = lazyWithRetry(() => import('./pages/Search').then(m => ({ default: m.Search })));
const DMCA = lazyWithRetry(() => import('./pages/Legal').then(m => ({ default: m.DMCA })));
const Privacy = lazyWithRetry(() => import('./pages/Legal').then(m => ({ default: m.Privacy })));
const Terms = lazyWithRetry(() => import('./pages/Legal').then(m => ({ default: m.Terms })));
const NotFound = lazyWithRetry(() => import('./pages/NotFound').then(m => ({ default: m.NotFound })));
const AppHome = lazyWithRetry(() => import('./pages/AppHome').then(m => ({ default: m.AppHome })));
const GlobalMusicRuntime = lazyWithRetry(() => import('./src/modules/music/components/GlobalMusicRuntime'));

const PageLoadingFallback = () => (
  <div className="min-h-[70vh] w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 animate-fade-in">
    <div className="h-72 sm:h-96 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] animate-pulse mb-10" />
    {[0, 1].map(row => (
      <div key={row} className="mb-10">
        <div className="h-5 w-44 rounded-md bg-[var(--bg-card)] animate-pulse mb-5" />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="aspect-[2/3] rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] animate-pulse" />
          ))}
        </div>
      </div>
    ))}
  </div>
);

const SplashScreen = () => (
  <div className="fixed inset-0 bg-[#0B0B0D] z-[9999] flex flex-col items-center justify-center animate-out fade-out duration-700 delay-500 fill-mode-forwards pointer-events-none">
    <svg viewBox="0 0 32 32" className="w-10 h-10 text-[#F5F5F7]" fill="none" aria-hidden="true">
      <path d="M7 7L25 25M25 7L7 25" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.2" fill="#E5A00D" />
    </svg>
    <h1 className="mt-5 font-display text-2xl font-bold text-[#F5F5F7] tracking-tight">Xainy</h1>
  </div>
);

const ScrollToTop: React.FC = () => {
  const { pathname, search } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [pathname, search]);
  return null;
};

const App: React.FC = () => {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [themeColor, setThemeColor] = useState(() => themeToRgb(getTheme()));
  const [mode, setMode] = useState<'dark' | 'light'>(getMode());
  const [isAppReady] = useState(true);
  
  const location = useLocation();
  const navigate = useNavigate();

  const musicActiveNow = useMusicPlayerStore(
    (s) => s.playbackStatus === 'playing' || s.playbackStatus === 'loading' || s.trackPlayNonce > 0
  );
  const partyActive = useListenTogetherStore((s) => Boolean(s.activeCode));
  const [hasActivatedMusic, setHasActivatedMusic] = useState(
    () => typeof window !== 'undefined' && window.location.pathname.startsWith('/music')
  );

  useEffect(() => {
    if (location.pathname.startsWith('/music') || musicActiveNow || partyActive) {
      setHasActivatedMusic(true);
    }
  }, [location.pathname, musicActiveNow, partyActive]);

  useEffect(() => {
    let cancelled = false;
    let idleId: number | undefined;
    let timeoutId: number | undefined;
    const start = () => {
      import('./services/cloudSync')
        .then((m) => { if (!cancelled) m.initCloudSync(); })
        .catch(() => {});
    };
    // Defer until the browser is idle so Firebase doesn't compete with first render
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof window !== 'undefined' && typeof ric === 'function') {
      idleId = ric.call(window, start, { timeout: 4000 });
    } else {
      timeoutId = window.setTimeout(start, 1500);
    }
    return () => {
      cancelled = true;
      if (idleId !== undefined) (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(idleId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode);
    document.documentElement.classList.toggle('dark', mode === 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', mode === 'light' ? '#FFFFFF' : '#0B0B0D');
    }
  }, [mode]);

  useEffect(() => {
    const applyStored = () => {
      setThemeColor(themeToRgb(getTheme()));
      setMode(getMode());
    };
    const openSettingsHandler = () => setIsSettingsOpen(true);
    applyStored();
    // Settings modal applies changes live via this event — no reload needed
    window.addEventListener('xainy:settings-changed', applyStored);
    window.addEventListener('xainy:open-settings', openSettingsHandler);
    return () => {
      window.removeEventListener('xainy:settings-changed', applyStored);
      window.removeEventListener('xainy:open-settings', openSettingsHandler);
    };
  }, [isSettingsOpen]);

  useEffect(() => {
    // Preload common route chunks while idle
    warmIdleRoutes();
  }, []);

  const toggleMode = () => {
    const newMode = mode === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newMode);
    document.documentElement.classList.toggle('dark', newMode === 'dark');
    setMode(newMode);
    setStorageMode(newMode);
  };

  const handleMediaSelect = (item: TMDBResult) => {
    if (!item || !item.id) return;
    // Pass the selected item in router state for immediate header display
    const state = { item };
    
    if (item.media_type === 'movie') {
        navigate(`/movie/${item.id}`, { state });
    } else if (item.media_type === 'tv') {
      const animeQuery = item.anilist_id ? `?anilistId=${item.anilist_id}` : '';
      navigate(`/tv/${item.id}${animeQuery}`, { state });
    } else if (item.media_type === 'person') {
        navigate(`/person/${item.id}`, { state });
    } else {
        // Fallback if media_type is missing based on properties
        if (item.title && !item.name) navigate(`/movie/${item.id}`, { state });
        else if (item.name && !item.title) navigate(`/tv/${item.id}`, { state });
        else navigate(`/movie/${item.id}`, { state }); // Default safe fallback
    }
  };

  // Check if we are in player or music mode to isolate layout
  const isPlayer = location.hash === '#player' || location.pathname.includes('/watch') || location.pathname.includes('/sports/watch');
  const isMusic = location.pathname.startsWith('/music');
  const isApp = location.pathname.startsWith('/app');
  const hideSiteChrome = isPlayer || isMusic || isApp;

  if (!isAppReady) return <SplashScreen />;

  return (
    <div 
      className={`${isMusic ? 'h-screen h-[100dvh] overflow-hidden' : 'min-h-screen'} bg-[var(--bg-main)] text-[var(--text-main)] font-sans flex flex-col`} 
      style={({ '--primary-color': themeColor } as React.CSSProperties)}
    >
      <ScrollToTop />
      {!hideSiteChrome && (
        <Navbar 
            onOpenSettings={() => setIsSettingsOpen(true)} 
            currentMode={mode}
            onToggleMode={toggleMode}
        />
      )}
      
      <main className={isMusic ? "flex-1 h-full min-h-0 overflow-hidden" : "flex-grow"}>
        <ErrorBoundary resetKey={`${location.pathname}${location.search}`}>
          <Suspense fallback={<PageLoadingFallback />}>
            <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/movie/:id" element={<Details />} />
                <Route path="/tv/:id" element={<Details />} />
                <Route path="/watch/:mediaType/:id/:season?/:episode?" element={<VidyPlayer />} />
                <Route path="/search" element={<Search onSelect={handleMediaSelect} />} />
                <Route path="/discover" element={<Discover onSelect={handleMediaSelect} />} />
                <Route path="/library" element={<Library onSelect={handleMediaSelect} />} />
                <Route path="/sports" element={<Sports />} />
                <Route path="/sports/watch" element={<SportsPlayer />} />
                <Route path="/anime" element={<Anime onSelect={handleMediaSelect} />} />
                <Route path="/livetv" element={<LiveTV />} />
                <Route path="/music/*" element={<MusicModule />} />
                <Route path="/app" element={<AppHome />} />
                <Route path="/app/movie/:id" element={<Details />} />
                <Route path="/app/tv/:id" element={<Details />} />
                <Route path="/app/watch/:mediaType/:id/:season?/:episode?" element={<VidyPlayer />} />
                <Route path="/app/person/:id" element={<Person onSelect={handleMediaSelect} />} />
                <Route path="/person/:id" element={<Person onSelect={handleMediaSelect} />} />
                <Route path="/dmca" element={<DMCA />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>

      {!hideSiteChrome && <Footer />}
      {hasActivatedMusic && (
        <Suspense fallback={null}>
          <GlobalMusicRuntime />
        </Suspense>
      )}
      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
      <PlaybackToast />
    </div>
  );
};

export default App;