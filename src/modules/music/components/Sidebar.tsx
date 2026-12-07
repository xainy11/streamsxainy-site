import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { 
  Search, Home, LayoutGrid, Clock, Mic2, Disc, Music2, Heart,
  UserCheck, History, Settings, ExternalLink, ChevronsUpDown,
  Film, Users, Radio, LogOut, Check, Music, Terminal, ListMusic, LayoutList, Puzzle,
  Cloud, ArrowDownCircle
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import { extensionBridge } from '../extension/bridge';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { useCloudSyncStore, signInWithCloudGoogle } from '../../../../services/cloudSync';

import { useSessionStore } from '../store/useSessionStore';
import { resetInnertube } from '../api/innertube';
import { syncUserYouTubeMusicLibrary } from '../api/youtubeAuth';
import { getLibraryPlaylists } from '../api/innertube';
import { getAllSpotifyPlaylists } from '../data/spotify';
import { ARTWORK_PLACEHOLDER } from '../api/ytmParse';

interface SidebarProps {
  isOpenOnMobile?: boolean;
  onCloseMobile?: () => void;
  onOpenSettings?: () => void;
  onOpenListenTogether?: () => void;
  onOpenYouTubeLink?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpenOnMobile = false,
  onCloseMobile,
  onOpenSettings,
  onOpenListenTogether,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const extensionConnected = useMusicPlayerStore(state => state.extensionConnected);
  const partyCode = useListenTogetherStore(state => state.activeCode);
  const partyMembers = useListenTogetherStore(state => state.members);
  const unreadChatCount = useListenTogetherStore(state => state.unreadChatCount);
  const cloudUser = useCloudSyncStore(state => state.user);
  const cloudSyncing = useCloudSyncStore(state => state.isSyncing);
  const cloudSigningIn = useCloudSyncStore(state => state.isSigningIn);
  
  // Connect to unified session store for alt channels & YouTube identity
  const channels = useSessionStore(state => state.channels);
  const activeChannel = useSessionStore(state => state.activeChannel);
  const refreshSession = useSessionStore(state => state.refreshSession);
  const authStatus = useSessionStore(state => state.authStatus);
  const selectChannel = useSessionStore(state => state.selectChannel);
  const disconnectSession = useSessionStore(state => state.disconnect);

  // Live library playlists for the sidebar list (shared cache with the All Playlists page)
  const { data: libraryPlaylists } = useQuery({
    queryKey: ['ytm-library-playlists', activeChannel?.id || 'default'],
    queryFn: getLibraryPlaylists,
    enabled: authStatus === 'authenticated',
    staleTime: 1000 * 60 * 15,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  // Popover state
  const [showAccountPopover, setShowAccountPopover] = useState(false);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Active user representation
  const activeUser = {
    id: activeChannel?.id || 'channel_primary',
    name: activeChannel?.name || 'Not signed in',
    avatar: activeChannel?.avatarUrl || ARTWORK_PLACEHOLDER,
    handle: activeChannel?.handle || 'YouTube Music',
  };

  // =========================================================================
  // Phase 3: Spotify Playlists Race Condition Fix
  // =========================================================================
  const [isBridgeReady, setIsBridgeReady] = useState(false);

  useEffect(() => {
    const unsubscribe = extensionBridge.subscribe((status) => {
      setIsBridgeReady(status.available);
    });
    return unsubscribe;
  }, []);

  const { data: spotifyPlaylists } = useQuery({
    queryKey: ['spotifyPlaylists'],
    queryFn: getAllSpotifyPlaylists,
    enabled: isBridgeReady, // CRITICAL: Prevent fetching until extension is ready
    staleTime: 1000 * 60 * 5,
  });

  // Click outside or Escape to dismiss popover
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowAccountPopover(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAccountPopover(false);
      }
    };
    if (showAccountPopover) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showAccountPopover]);

  // Handle open popover: refresh session channels from extension
  const handleOpenAccountPopover = async () => {
    const nextState = !showAccountPopover;
    setShowAccountPopover(nextState);

    if (nextState) {
      setIsLoadingAccounts(true);
      try {
        await refreshSession(true);
      } catch (e) {
        console.debug('Failed to refresh session:', e);
      } finally {
        setIsLoadingAccounts(false);
      }
    }
  };

  // Account Selection Handler
  const handleAccountSelect = async (channelId: string) => {
    try {
      await selectChannel(channelId); // throws if the extension refuses; state unchanged then
      resetInnertube();
      queryClient.invalidateQueries();
      setShowAccountPopover(false);
      // Pull the new account's real library; Library page refreshes on the update event.
      syncUserYouTubeMusicLibrary().catch(err => console.warn('[YT sync]', err?.message || err));
    } catch (err: any) {
      console.warn('[YT select channel] failed:', err?.message || err);
    }
  };

  // Verify the session on load instead of trusting whatever was cached in localStorage.
  useEffect(() => {
    refreshSession(false).catch(() => {});
  }, []);

  const handleDisconnect = () => {
    disconnectSession();
    queryClient.invalidateQueries();
    setShowAccountPopover(false);
  };

  const navLinks = [
    { path: '/music/search', label: 'Search', icon: Search },
    { path: '/music', label: 'Home', icon: Home },
    { path: '/music/new', label: 'New', icon: LayoutGrid },
    { path: '/music/radio', label: 'Radio', icon: Radio },
  ];

  const libraryLinks = [
    { path: '/music/library/liked', label: 'Liked Songs', icon: Heart },
    { path: '/music/library/recent', label: 'Recently Played', icon: Clock },
    { path: '/music/library/offline', label: 'Offline Downloads', icon: ArrowDownCircle },
    { path: '/music/library/artists', label: 'Artists', icon: Mic2 },
    { path: '/music/library/albums', label: 'Albums', icon: Disc },
    { path: '/music/library/songs', label: 'Songs', icon: Music2 },
    { path: '/music/replay', label: `Replay '${String(new Date().getFullYear()).slice(-2)}`, icon: History },
    { path: '/music/library/for-you', label: 'Made for You', icon: UserCheck },
  ];

  const isCurrentPath = (path: string) => {
    if (path === '/music') {
      return location.pathname === '/music' || location.pathname === '/music/';
    }
    return location.pathname.startsWith(path);
  };

  const sidebarContent = (
    <div 
      className="w-[230px] h-full bg-[#121212] text-[#a3a3a3] flex flex-col justify-between select-none border-r border-[#1a1a1a] pb-40 lg:pb-0"
      style={{ fontFamily: 'var(--bitchord-font)' }}
    >
      
      {/* Top Section */}
      <div className="p-4 space-y-4 overflow-y-auto no-scrollbar">
        
        {/* StreamHub Music Brand Header */}
        <div className="flex items-center justify-between px-1 pt-1 pb-1 gap-2">
          <Link 
            to="/music" 
            className="flex items-center gap-2 group cursor-pointer min-w-0"
            onClick={onCloseMobile}
          >
            <div className="flex items-center justify-center w-7 h-7 rounded-xl bg-gradient-to-br from-[rgb(var(--primary-color))] via-fuchsia-600 to-violet-700 shadow-lg shadow-[rgb(var(--primary-color))]/25 ring-1 ring-white/20 shrink-0">
              <Music2 className="w-4 h-4 text-white" strokeWidth={2.4} />
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-[15px] text-white tracking-tight truncate">
                StreamHub
              </span>
              <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-[9px] font-bold uppercase tracking-wider text-white/80 shrink-0">
                Music
              </span>
            </div>
          </Link>
          <Link
            to="/"
            onClick={onCloseMobile}
            title="Switch to StreamHub Cinema"
            className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[10px] font-semibold text-white/75 hover:text-white flex items-center gap-1 transition-colors shrink-0"
          >
            <Film className="w-3 h-3" />
            <span>Cinema</span>
          </Link>
        </div>

        {/* Main Nav (Search, Home, New, Radio) */}
        <div className="space-y-0.5">
          {navLinks.map(link => {
            const isCurrent = isCurrentPath(link.path);
            const Icon = link.icon;

            return (
              <Link
                key={link.path}
                to={link.path}
                onClick={onCloseMobile}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  isCurrent
                    ? 'bg-[#282828] text-[#ffffff]'
                    : 'text-[#a3a3a3] hover:text-[#ffffff] hover:bg-[#1a1a1a]'
                }`}
              >
                <Icon 
                  className={`w-4 h-4 shrink-0 ${
                    isCurrent ? 'text-white' : 'text-[#a3a3a3]'
                  }`} 
                />
                <span className="truncate">{link.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Listen Together Action Button */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => {
              if (onOpenListenTogether) onOpenListenTogether();
              if (onCloseMobile) onCloseMobile();
            }}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer shadow-sm group ${
              partyCode
                ? 'bg-[rgba(var(--primary-color),0.16)] hover:bg-[rgba(var(--primary-color),0.24)] border-[rgba(var(--primary-color),0.4)] text-white'
                : 'bg-[#1a1a1a] hover:bg-[#222222] border-white/5 text-white/90 hover:text-white'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Users className="w-4 h-4 text-purple-300 group-hover:scale-110 transition-transform shrink-0" />
              <div className="min-w-0 text-left">
                <span className="block truncate">Listen Together</span>
                {partyCode && (
                  <span className="block text-[10px] font-mono text-purple-200/80 truncate">
                    {partyCode} · {Math.max(1, partyMembers.length)} live
                  </span>
                )}
              </div>
            </div>
            {partyCode ? (
              <span className="flex items-center gap-1 shrink-0 tabular-nums">
                {unreadChatCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[rgb(var(--primary-color))] text-white text-[9px] font-bold">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
              </span>
            ) : (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[rgba(var(--primary-color),0.2)] text-purple-200 border border-[rgba(var(--primary-color),0.3)]">
                Party
              </span>
            )}
          </button>
        </div>

        {/* Settings */}
        <div className="pt-1">
          <Link
            to="/music/settings"
            onClick={onCloseMobile}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              location.pathname === '/music/settings'
                ? 'bg-[#282828] text-white'
                : 'text-[#a3a3a3] hover:text-white hover:bg-[#1a1a1a]'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span className="truncate">Settings</span>
          </Link>
        </div>

        {/* Library Section */}
        <div className="space-y-1 pt-1">
          <p className="px-3 text-[11px] font-medium text-[#777777] uppercase tracking-wider">
            Library
          </p>
          <div className="space-y-0.5 pt-1">
            {libraryLinks.map(link => {
              const isCurrent = isCurrentPath(link.path);
              const Icon = link.icon;

              return (
                <Link
                  key={link.path}
                  to={link.path}
                  onClick={onCloseMobile}
                  className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                    isCurrent
                      ? 'bg-[#282828] text-[#ffffff]'
                      : 'text-[#a3a3a3] hover:text-[#ffffff] hover:bg-[#1a1a1a]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isCurrent ? 'text-white' : 'text-[#a3a3a3]'}`} />
                  <span className="truncate">{link.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* YouTube Music playlists (live from the signed-in library) */}
        {authStatus === 'authenticated' && (
          <div className="space-y-1 pt-2 border-t border-white/5">
            <p className="px-3 text-[11px] font-medium text-[#777777] uppercase tracking-wider">
              YouTube Playlists
            </p>
            <div className="space-y-0.5 pt-1">
              <Link
                to="/music/library/playlists"
                onClick={onCloseMobile}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  location.pathname === '/music/library/playlists'
                    ? 'bg-[#282828] text-white'
                    : 'text-[#a3a3a3] hover:text-white hover:bg-[#1a1a1a]'
                }`}
              >
                <LayoutList className="w-4 h-4 shrink-0" />
                <span className="truncate">All Playlists</span>
              </Link>
              {(libraryPlaylists ?? []).slice(0, 8).map(pl => {
                const path = `/music/playlist/${pl.id}`;
                const isCurrent = location.pathname === path;
                return (
                  <Link
                    key={pl.id}
                    to={path}
                    onClick={onCloseMobile}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                      isCurrent ? 'bg-[#282828] text-white' : 'text-[#a3a3a3] hover:text-white hover:bg-[#1a1a1a]'
                    }`}
                  >
                    <ListMusic className="w-4 h-4 shrink-0" />
                    <span className="truncate">{pl.title}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Spotify Playlists entry */}
        <div className="space-y-1 pt-2 border-t border-white/5">
          <Link
            to="/music/spotify"
            onClick={onCloseMobile}
            className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer ${
              location.pathname.startsWith('/music/spotify')
                ? 'bg-[#282828] text-white'
                : 'text-[#a3a3a3] hover:text-white hover:bg-[#1a1a1a]'
            }`}
          >
            <Music2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span className="truncate">Spotify Playlists</span>
          </Link>
        </div>

        {/* Phase 3: Spotify Playlists in Sidebar */}
        {spotifyPlaylists && spotifyPlaylists.length > 0 && (
          <div className="space-y-1 pt-2 border-t border-white/5">
            <p className="px-3 text-[11px] font-medium text-[#777777] uppercase tracking-wider flex items-center gap-1.5">
              <Music className="w-3 h-3 text-emerald-400" />
              <span>Imported Playlists</span>
            </p>
            <div className="flex flex-col gap-1 mt-1">
              {spotifyPlaylists.map((playlist: any) => (
                <Link 
                  className="text-[#a3a3a3] hover:text-white hover:bg-[#1a1a1a] px-3 py-2 rounded-md truncate text-xs transition-colors" 
                  key={playlist.id} 
                  to={`/music/spotify/${playlist.id}`}
                  onClick={onCloseMobile}
                >
                  {playlist.name}
                </Link>
              ))}
            </div>
          </div>
        )}

      </div>

      {/* Bottom Section */}
      <div className="p-3 space-y-2 border-t border-[#1a1a1a] bg-[#121212] relative">
        
        {/* ========================================================================= */}
        {/* Phase 2: User Profile Popover (Account Switcher & Alt Accounts)           */}
        {/* ========================================================================= */}
        <div className="relative" ref={popoverRef}>
          
          {/* Profile Trigger Button */}
          <button
            type="button"
            onClick={handleOpenAccountPopover}
            aria-expanded={showAccountPopover}
            aria-haspopup="menu"
            className="w-full text-left flex items-center justify-between px-3 py-2 rounded-xl bg-[#1a1a1a] hover:bg-[#242424] text-xs font-medium text-white cursor-pointer transition-colors shadow-sm"
            title="Switch YouTube Music Account"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <img 
                src={activeUser.avatar} 
                alt={activeUser.name} 
                referrerPolicy="no-referrer"
                onError={(e) => { e.currentTarget.src = ARTWORK_PLACEHOLDER; }}
                className="w-7 h-7 rounded-full object-cover ring-1 ring-white/20 shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="truncate font-semibold text-white text-xs">{activeUser.name}</span>
                <span className="truncate text-[10px] text-[#a3a3a3]">{activeUser.handle || 'YouTube Music'}</span>
              </div>
            </div>
            <ChevronsUpDown className="w-3.5 h-3.5 text-[#a3a3a3] shrink-0 ml-1" />
          </button>

          {/* Popover Card */}
          {showAccountPopover && (
            <div className="absolute left-0 bottom-full mb-2 w-64 bg-[#181818] border border-white/10 rounded-2xl shadow-2xl p-2 z-50 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3 py-2 border-b border-white/10 mb-1">
                <p className="text-xs font-bold text-white">Switch YouTube Account</p>
                <p className="text-[11px] text-[#a3a3a3]">Select an active channel or alt account</p>
              </div>

              {/* Account list with nested channel mapping */}
              <div className="account-list max-h-56 overflow-y-auto space-y-1 py-1">
                {isLoadingAccounts ? (
                  <div className="p-4 text-center text-xs text-[#a3a3a3]">
                    Loading channels...
                  </div>
                ) : channels.length > 0 ? (
                  channels.map((channel: any) => {
                    const isSelected = activeUser.id === channel.id;

                    return (
                      <button
                        type="button"
                        key={channel.id} 
                        onClick={() => handleAccountSelect(channel.id)}
                        className={`w-full text-left flex items-center justify-between gap-3 p-2.5 hover:bg-[#282828] cursor-pointer rounded-xl transition-colors ${
                          isSelected ? 'bg-white/10' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img 
                            src={channel.avatarUrl || channel.photoUrl || ARTWORK_PLACEHOLDER} 
                            alt={channel.name} 
                            referrerPolicy="no-referrer"
                            onError={(e) => { e.currentTarget.src = ARTWORK_PLACEHOLDER; }}
                            className="w-8 h-8 rounded-full object-cover shrink-0" 
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="text-white font-semibold text-xs truncate">{channel.name}</span>
                            <span className="text-[#a3a3a3] text-[10px] truncate">{channel.handle || 'YouTube Music'}</span>
                          </div>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                      </button>
                    );
                  })
                ) : (
                  <div className="p-3 text-center text-xs text-[#a3a3a3]">
                    No accounts found in extension session.
                  </div>
                )}
              </div>

              {/* Disconnect Button */}
              <div className="pt-2 border-t border-white/10 mt-1">
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#a3a3a3] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>

            </div>
          )}

        </div>

        {/* StreamHub Music Extension Status */}
        {extensionConnected ? (
          <div 
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium bg-[#161616] text-[#a3a3a3]"
            title="StreamHub Music Extension Active (Full YouTube Engine)"
          >
            <div className="flex items-center gap-2.5">
              <Puzzle className="w-4 h-4 text-white/60" />
              <span className="text-xs">Companion Extension</span>
            </div>
            <span className="w-2 h-2 rounded-full bg-emerald-400" title="Connected" />
          </div>
        ) : (
          <a 
            href="https://chromewebstore.google.com/detail/bitchord-companion/pkddffeebcmhhanjcigilehaeonkkfih"
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium bg-[#161616] hover:bg-[#1a1a1a] text-[#a3a3a3] hover:text-white transition-colors cursor-pointer"
            title="Click to install StreamHub Music Companion Extension"
          >
            <div className="flex items-center gap-2.5">
              <Puzzle className="w-4 h-4 text-white/60" />
              <span className="text-xs">Companion Extension</span>
            </div>
            <span className="w-2 h-2 rounded-full bg-zinc-600" title="Not connected" />
          </a>
        )}

        {/* Cloud Profile Sync + Debug */}
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          {cloudUser ? (
            <Link
              to="/music/settings"
              onClick={onCloseMobile}
              className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/20 text-[11px] font-medium text-emerald-300 transition-colors"
              title={`Cloud Synced as ${cloudUser.email || cloudUser.displayName || 'User'}`}
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{cloudSyncing ? 'Syncing…' : 'Cloud Synced'}</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithCloudGoogle()}
              disabled={cloudSigningIn}
              className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#161616] hover:bg-[#1e1e1e] border border-white/5 text-[11px] font-medium text-[#a3a3a3] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              title="Sign in with Google to sync Desktop & Phone"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              <span className="truncate">{cloudSigningIn ? 'Connecting…' : 'Cloud Sync'}</span>
            </button>
          )}
          <div className="flex items-center gap-1 shrink-0">
            <Link 
              to="/music/debug"
              onClick={onCloseMobile}
              className="p-1.5 rounded-lg text-[#777777] hover:text-white transition-colors cursor-pointer"
              title="Extension Debug Inspector"
            >
              <Terminal className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Cinema Switcher */}
        <Link
          to="/"
          className="flex items-center justify-between gap-2 w-full px-2.5 py-2.5 rounded-2xl bg-gradient-to-r from-[rgba(var(--primary-color),0.22)] via-violet-500/10 to-transparent hover:from-[rgba(var(--primary-color),0.32)] border border-[rgba(var(--primary-color),0.35)] hover:border-[rgba(var(--primary-color),0.65)] text-white transition-all group cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[rgb(var(--primary-color))] to-violet-700 ring-1 ring-inset ring-white/25 flex items-center justify-center shadow-lg shadow-[rgb(var(--primary-color))]/30 shrink-0 group-hover:scale-105 transition-transform">
              <Film className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-white whitespace-nowrap">StreamHub Cinema</p>
              <p className="text-[10px] text-white/55 truncate">Movies, shows &amp; sports</p>
            </div>
          </div>
          <ExternalLink className="w-3 h-3 text-white/40 group-hover:text-white/80 transition-colors shrink-0" />
        </Link>

      </div>

    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[230px] shrink-0 h-full z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay Drawer */}
      {isOpenOnMobile && (
        <div className="lg:hidden fixed inset-0 z-[60] flex">
          <div 
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm animate-fade-in" 
          />
          <div className="relative z-10 animate-in slide-in-from-left duration-200">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
