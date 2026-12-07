import React, { useEffect, useState, Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation, Link, useSearchParams } from 'react-router-dom';
import { Home, LayoutGrid, Library, Search, User, Users, Film } from 'lucide-react';
import { useSessionStore } from './store/useSessionStore';
import './styles/tokens.css';
import { useMusicPlayerStore, getMusicEngineControls } from './store/useMusicPlayerStore';
import { getInnertube, getRadioTracks } from './api/innertube';
import type { MusicTrack } from './types';
import { Sidebar } from './components/Sidebar';
import { PlayerChrome } from './components/PlayerChrome';
import { QueueDrawer } from './components/QueueDrawer';
import { ExtensionBanner } from './components/ExtensionBanner';
import { ImmersivePlayerOverlay } from './components/ImmersivePlayerOverlay';
import { listenTogetherClient } from './api/listenTogether';
import { useListenTogetherStore } from './store/useListenTogetherStore';
import { LivePartyHud } from './components/LivePartyHud';

// Keep home feed static for 0ms initial render
import { BrowseRoute } from './routes/BrowseRoute';

// Code-split secondary routes for lightweight initial bundle
const PlaylistsRoute = lazy(() => import('./routes/PlaylistsRoute').then(m => ({ default: m.PlaylistsRoute })));
const NewRoute = lazy(() => import('./routes/NewRoute').then(m => ({ default: m.NewRoute })));
const SearchRoute = lazy(() => import('./routes/SearchRoute').then(m => ({ default: m.SearchRoute })));
const AlbumRoute = lazy(() => import('./routes/AlbumRoute').then(m => ({ default: m.AlbumRoute })));
const ArtistRoute = lazy(() => import('./routes/ArtistRoute').then(m => ({ default: m.ArtistRoute })));
const SoundCloudArtistRoute = lazy(() => import('./routes/SoundCloudArtistRoute').then(m => ({ default: m.SoundCloudArtistRoute })));
const PlaylistRoute = lazy(() => import('./routes/PlaylistRoute').then(m => ({ default: m.PlaylistRoute })));
const RadioRoute = lazy(() => import('./routes/RadioRoute').then(m => ({ default: m.RadioRoute })));
const LibraryRoute = lazy(() => import('./routes/LibraryRoute').then(m => ({ default: m.LibraryRoute })));
const ReplayRoute = lazy(() => import('./routes/ReplayRoute').then(m => ({ default: m.ReplayRoute })));
const SettingsRoute = lazy(() => import('./routes/SettingsRoute').then(m => ({ default: m.SettingsRoute })));
const DebugInspectorRoute = lazy(() => import('./routes/DebugInspectorRoute').then(m => ({ default: m.DebugInspectorRoute })));
const SpotifyRoute = lazy(() => import('./routes/SpotifyRoute').then(m => ({ default: m.SpotifyRoute })));
const SpotifyPlaylistRoute = lazy(() => import('./routes/SpotifyPlaylistRoute').then(m => ({ default: m.SpotifyPlaylistRoute })));

// Lazy-load secondary overlay modals
const ListenTogetherModal = lazy(() => import('./components/ListenTogetherModal').then(m => ({ default: m.ListenTogetherModal })));
const YouTubeAccountModal = lazy(() => import('./components/YouTubeAccountModal').then(m => ({ default: m.YouTubeAccountModal })));

const RouteLoadingSkeleton = () => (
  <div className="space-y-6 animate-pulse max-w-7xl mx-auto py-4">
    <div className="h-8 w-44 bg-white/10 rounded-lg" />
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="aspect-square bg-white/5 rounded-xl" />
      ))}
    </div>
  </div>
);

export const MusicModule: React.FC = () => {
  const location = useLocation();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const isListenTogetherOpen = useListenTogetherStore(state => state.isModalOpen);
  const partyJoinCode = useListenTogetherStore(state => state.prefillJoinCode);
  const partyCode = useListenTogetherStore(state => state.activeCode);
  const partyMembersCount = useListenTogetherStore(state => state.members.length);
  const openListenTogetherModal = useListenTogetherStore(state => state.openModal);
  const closeListenTogetherModal = useListenTogetherStore(state => state.closeModal);
  const [searchParams, setSearchParams] = useSearchParams();
  const [isYtLinkOpen, setIsYtLinkOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const currentTrack = useMusicPlayerStore(state => state.currentTrack);
  const showLyrics = useMusicPlayerStore(state => state.showLyrics);
  const togglePlayPause = useMusicPlayerStore(state => state.togglePlayPause);
  const activeChannel = useSessionStore(state => state.activeChannel);

  const handleSeek = (seconds: number) => {
    const safeSec = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const controls = getMusicEngineControls();
    if (controls) controls.seek(safeSec);
    else useMusicPlayerStore.getState().seek(safeSec);
  };

  const handleUnlockAudio = () => {
    getMusicEngineControls()?.unlockAudio();
  };

  const handlePrepareAudio = () => {
    getMusicEngineControls()?.unlockForAutoplay();
  };

  const advanceShortcutTrack = async () => {
    if (listenTogetherClient.currentPartyCode && !listenTogetherClient.isCurrentHost) return;
    const st = useMusicPlayerStore.getState();
    if (
      st.queueIndex >= st.queue.length - 1 &&
      st.repeatMode !== 'all' &&
      !st.shuffle &&
      st.currentTrack?.youtubeId &&
      !st.currentTrack.isLive &&
      st.autoplayRadio
    ) {
      try {
        const more = await getRadioTracks(st.currentTrack.youtubeId);
        st.appendToQueue(more);
      } catch {}
    }
    useMusicPlayerStore.getState().nextTrack();
  };

  // Deep link: /music?party=ABC123 opens Listen Together with the code prefilled
  useEffect(() => {
    const code = searchParams.get('party');
    if (!code) return;
    openListenTogetherModal(code.trim().toUpperCase());
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('party');
      return next;
    }, { replace: true });
  }, [searchParams, setSearchParams, openListenTogetherModal]);

  // Deep link: /music?track=<youtubeId> plays a shared track
  useEffect(() => {
    const trackId = searchParams.get('track');
    if (!trackId) return;
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('track');
      return next;
    }, { replace: true });

    let cancelled = false;
    (async () => {
      try {
        const yt = await getInnertube();
        const info: any = await yt.getBasicInfo(trackId);
        const vd = info?.videoDetails || info?.basic_info?.video_details;
        if (cancelled || !vd) return;
        const track: MusicTrack = {
          id: trackId,
          title: vd.title || 'Shared track',
          artist: vd.author || '',
          album: '',
          artwork: vd.thumbnail?.thumbnails?.slice(-1)[0]?.url || '',
          duration: Math.round(Number(vd.lengthSeconds) || 0),
          youtubeId: trackId,
          source: 'innertube',
        };
        useMusicPlayerStore.getState().playTrack(track);
      } catch (e) {
        console.debug('Shared track load failed:', e);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scoped Keyboard shortcuts listener (only active while viewing /music routes)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!location.pathname.startsWith('/music')) return;

      const target = e.target as HTMLElement | null;
      const isFormField = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      );
      if (isFormField) return;

      if (showShortcuts && (e.key === 'Escape' || e.key === '?')) {
        e.preventDefault();
        setShowShortcuts(false);
        return;
      }

      if (useMusicPlayerStore.getState().showLyrics) return;

      const ltState = useListenTogetherStore.getState();
      const activePartyCode = listenTogetherClient.currentPartyCode;
      const isPartyHost = listenTogetherClient.isCurrentHost;
      const isGuestRestricted = !!activePartyCode && !isPartyHost && ltState.roomSettings.controlMode === 'host';
      const isOpenDjGuest = !!activePartyCode && !isPartyHost && ltState.roomSettings.controlMode === 'everyone';

      switch (e.code) {
        case 'Space':
          if ((target as HTMLElement | null)?.closest('button, a, [role="button"]')) return;
          e.preventDefault();
          if (activePartyCode && !isPartyHost && (ltState.autoplayBlocked || useMusicPlayerStore.getState().playbackStatus === 'error')) {
            handleUnlockAudio();
          } else if (isGuestRestricted) {
            return;
          } else if (isOpenDjGuest) {
            listenTogetherClient.requestRemoteControl(
              useMusicPlayerStore.getState().playbackStatus === 'playing' ? 'pause' : 'play'
            );
          } else {
            togglePlayPause();
          }
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (isGuestRestricted) break;
          if (e.shiftKey) {
            if (isOpenDjGuest) listenTogetherClient.requestRemoteControl('prev');
            else useMusicPlayerStore.getState().prevTrack();
          } else {
            const targetSec = Math.max(0, useMusicPlayerStore.getState().currentTime - 5);
            if (isOpenDjGuest) {
              listenTogetherClient.requestRemoteControl('seek', { positionMs: Math.round(targetSec * 1000) });
            } else {
              handleSeek(targetSec);
            }
          }
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (isGuestRestricted) break;
          if (e.shiftKey) {
            if (isOpenDjGuest) listenTogetherClient.requestRemoteControl('next');
            else void advanceShortcutTrack();
          } else {
            const targetSec = useMusicPlayerStore.getState().currentTime + 5;
            if (isOpenDjGuest) {
              listenTogetherClient.requestRemoteControl('seek', { positionMs: Math.round(targetSec * 1000) });
            } else {
              handleSeek(targetSec);
            }
          }
          break;
        case 'KeyM':
          e.preventDefault();
          useMusicPlayerStore.getState().toggleMute();
          break;
        case 'KeyL':
          e.preventDefault();
          useMusicPlayerStore.getState().toggleLyrics();
          break;
        case 'KeyQ':
          e.preventDefault();
          useMusicPlayerStore.getState().toggleQueue();
          break;
        case 'Slash':
          if (e.shiftKey) {
            e.preventDefault();
            setShowShortcuts(true);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [location.pathname, togglePlayPause, showShortcuts]);

  return (
    <div 
      className="bitchord-shell h-full w-full flex bg-[#0f0f0f] text-[#ffffff] relative overflow-hidden"
      style={{ fontFamily: 'var(--bitchord-font)' }}
    >
      {/* Full-Height Left Sidebar */}
      <Sidebar
        isOpenOnMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onOpenListenTogether={() => openListenTogetherModal()}
        onOpenYouTubeLink={() => setIsYtLinkOpen(true)}
      />

      {/* Main Content Scroll View */}
      <main className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-8 pt-3 sm:pt-6 am-scrollbar bg-black lg:bg-[#0f0f0f] pb-[172px] lg:pb-[140px]">
        {/* Mobile top navigation header */}
        <div className="lg:hidden flex items-center justify-between pt-1 pb-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(true)}
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Open navigation menu"
            title="Menu"
          >
            <svg viewBox="0 0 36 26" className="w-8 h-6" fill="none" aria-hidden="true">
              <path d="M3 7.5C11 11.5 23 11.5 33 6.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
              <path d="M4.5 14C12 17.8 23.5 17.8 32 13" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
              <path d="M7 20.5C14 23.8 23.5 23.8 30.5 19.5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
            </svg>
          </button>

          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="min-h-[38px] px-3 rounded-full bg-white/[0.06] border border-white/12 text-white/85 hover:text-white hover:bg-white/[0.12] flex items-center gap-1.5 text-xs font-semibold transition-colors"
              aria-label="Back to StreamHub Cinema"
            >
              <Film className="w-3.5 h-3.5 text-[rgb(var(--primary-color))]" />
              <span>Cinema</span>
            </Link>

            <button
              type="button"
              onClick={() => openListenTogetherModal()}
              className={`min-h-[38px] px-3 rounded-full border flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                partyCode
                  ? 'bg-[rgba(var(--primary-color),0.2)] border-[rgba(var(--primary-color),0.45)] text-purple-200'
                  : 'bg-white/[0.06] border-white/12 text-white/80 hover:bg-white/[0.12]'
              }`}
              aria-label={partyCode ? `Listen Together room ${partyCode}` : 'Open Listen Together'}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{partyCode ? `${partyCode} · ${Math.max(1, partyMembersCount)}` : 'Party'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsYtLinkOpen(true)}
              className="w-10 h-10 min-w-[44px] min-h-[44px] rounded-full bg-white/[0.08] border border-white/15 flex items-center justify-center overflow-hidden hover:bg-white/15 transition-colors cursor-pointer"
              aria-label={activeChannel ? `Account: ${activeChannel.name}` : 'YouTube Music account'}
              title={activeChannel ? activeChannel.name : 'Sign in to YouTube Music'}
            >
              {activeChannel?.avatarUrl ? (
                <img src={activeChannel.avatarUrl} alt={activeChannel.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-7 h-7 rounded-full border border-white/25 flex items-center justify-center text-white/75">
                  <User className="w-4 h-4" />
                </div>
              )}
            </button>
          </div>
        </div>
        
        {/* Extension Detection Banner (desktop only) */}
        <div className="hidden lg:block">
          <ExtensionBanner />
        </div>

        {/* Subroutes */}
        <Suspense fallback={<RouteLoadingSkeleton />}>
          <div key={location.pathname} className="animate-route-fade">
          <Routes>
            <Route path="/" element={<BrowseRoute onOpenAccountModal={() => setIsYtLinkOpen(true)} />} />
            <Route path="/browse" element={<BrowseRoute onOpenAccountModal={() => setIsYtLinkOpen(true)} />} />
            <Route path="/new" element={<NewRoute />} />
            <Route path="/search" element={<SearchRoute />} />
            <Route path="/album/:id" element={<AlbumRoute />} />
            <Route path="/artist/:id" element={<ArtistRoute />} />
            <Route path="/soundcloud/artist/:id" element={<SoundCloudArtistRoute />} />
            <Route path="/playlist/:id" element={<PlaylistRoute />} />
            <Route path="/spotify" element={<SpotifyRoute />} />
            <Route path="/spotify/:id" element={<SpotifyPlaylistRoute />} />
            <Route path="/radio" element={<RadioRoute />} />
            <Route path="/replay" element={<ReplayRoute />} />
            <Route path="/settings" element={<SettingsRoute />} />
            <Route path="/debug" element={<DebugInspectorRoute />} />
            <Route path="/inspector" element={<DebugInspectorRoute />} />
            <Route path="/library/playlists" element={<PlaylistsRoute />} />
            <Route path="/library/recent" element={<LibraryRoute defaultTab="recent" />} />
            <Route path="/library/songs" element={<LibraryRoute defaultTab="songs" />} />
            <Route path="/library/artists" element={<LibraryRoute defaultTab="artists" />} />
            <Route path="/library/albums" element={<LibraryRoute defaultTab="albums" />} />
            <Route path="/library/for-you" element={<LibraryRoute defaultTab="for-you" />} />
            <Route path="/library/liked" element={<LibraryRoute defaultTab="liked" />} />
            <Route path="/library/offline" element={<LibraryRoute defaultTab="offline" />} />
            <Route path="/library/replay" element={<ReplayRoute />} />
            <Route path="/library/*" element={<LibraryRoute />} />
            <Route path="*" element={<Navigate to="/music" replace />} />
          </Routes>
          </div>
        </Suspense>
      </main>

      {/* Mobile bottom tab bar */}
      <nav aria-label="Music navigation" className="lg:hidden fixed bottom-[calc(0.65rem+env(safe-area-inset-bottom))] inset-x-3 z-40">
        <div className="relative grid grid-cols-4 items-center h-[60px] rounded-full bg-[#1a1a1d]/88 backdrop-blur-2xl border border-white/[0.12] shadow-[0_16px_48px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.1)] px-1.5 overflow-hidden">
          {([
            { to: '/music', label: 'Home', icon: Home, exact: true },
            { to: '/music/new', label: 'Explore', icon: LayoutGrid, exact: false },
            { to: '/music/library', label: 'Library', icon: Library, exact: false },
            { to: '/music/search', label: 'Search', icon: Search, exact: false },
          ] as const).map(tab => {
            const Icon = tab.icon;
            const active = tab.exact
              ? location.pathname === '/music' || location.pathname === '/music/' || location.pathname === '/music/browse'
              : location.pathname.startsWith(tab.to);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] h-12 rounded-full transition-colors cursor-pointer ${
                  active ? 'text-white bg-white/[0.11]' : 'text-white/50 hover:text-white/80'
                }`}
              >
                <Icon className={`w-5 h-5 ${active && tab.label === 'Home' ? 'fill-white' : ''}`} />
                <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Live Listen Together Floating HUD & Reaction Bar */}
      <LivePartyHud onUnlockAudio={handleUnlockAudio} />

      {/* Floating Glassmorphic Player Capsule Dock */}
      <PlayerChrome
        onToggleMobileSidebar={() => setIsMobileSidebarOpen(prev => !prev)}
        onSeek={handleSeek}
        onUnlockAudio={handleUnlockAudio}
      />

      {/* Full-Screen Lyrics & Queue Immersive View */}
      {showLyrics && currentTrack && (
        <ImmersivePlayerOverlay
          steeredClock={getMusicEngineControls()?.getSteeredClock() ?? undefined}
          onSeek={handleSeek}
          onUnlockAudio={handleUnlockAudio}
        />
      )}

      {/* Up Next Slide-over Queue Drawer */}
      <QueueDrawer />

      {/* Listen Together Live Room Modal (Lazy) */}
      {isListenTogetherOpen && (
        <Suspense fallback={null}>
          <ListenTogetherModal
            isOpen={isListenTogetherOpen}
            onClose={closeListenTogetherModal}
            joinCode={partyJoinCode}
            onUnlockAudio={handleUnlockAudio}
            onPrepareAudio={handlePrepareAudio}
          />
        </Suspense>
      )}

      {/* Keyboard Shortcuts Help Overlay */}
      {showShortcuts && (
        <div
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="w-full max-w-sm bg-[#1c1c1e] border border-white/10 rounded-3xl shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Keyboard Shortcuts</h3>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                className="text-white/40 hover:text-white text-sm cursor-pointer px-2"
              >
                Esc
              </button>
            </div>
            <div className="space-y-2 text-sm">
              {([
                ['Space', 'Play / Pause'],
                ['← / →', 'Seek ∓5s'],
                ['Shift + ← / →', 'Previous / Next track'],
                ['M', 'Mute'],
                ['L', 'Lyrics'],
                ['Q', 'Queue'],
                ['?', 'This help'],
              ] as const).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-white/70">{label}</span>
                  <kbd className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[11px] font-mono text-white/90">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* YouTube Music Sync & Account Switcher Modal (Lazy) */}
      {isYtLinkOpen && (
        <Suspense fallback={null}>
          <YouTubeAccountModal
            isOpen={isYtLinkOpen}
            onClose={() => setIsYtLinkOpen(false)}
          />
        </Suspense>
      )}

    </div>
  );
};

export const MusicTab = MusicModule;
export default MusicModule;
