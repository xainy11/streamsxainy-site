import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Search,
  Home,
  LayoutGrid,
  Clock,
  Heart,
  History,
  Settings,
  ChevronsUpDown,
  ArrowLeft,
  Users,
  Radio,
  LogOut,
  Check,
  Music,
  ListMusic,
  LayoutList,
  Cloud,
  ArrowDownCircle,
  ChevronRight,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import { extensionBridge } from '../extension/bridge';
import { openExtensionInstall } from './ExtensionBanner';
import { useListenTogetherStore } from '../store/useListenTogetherStore';
import { useCloudSyncStore, signInWithCloudGoogle } from '../../../../services/cloudSync';

import { useSessionStore } from '../store/useSessionStore';
import { resetInnertube, getLibraryPlaylists } from '../api/innertube';
import { syncUserYouTubeMusicLibrary } from '../api/youtubeAuth';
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
  onOpenListenTogether,
}) => {
  const location = useLocation();
  const queryClient = useQueryClient();

  const extensionConnected = useMusicPlayerStore((state) => state.extensionConnected);
  const partyCode = useListenTogetherStore((state) => state.activeCode);
  const partyMembers = useListenTogetherStore((state) => state.members);
  const unreadChatCount = useListenTogetherStore((state) => state.unreadChatCount);
  const cloudUser = useCloudSyncStore((state) => state.user);
  const cloudSyncing = useCloudSyncStore((state) => state.isSyncing);
  const cloudSigningIn = useCloudSyncStore((state) => state.isSigningIn);
  const cloudError = useCloudSyncStore((state) => state.error);

  const channels = useSessionStore((state) => state.channels);
  const activeChannel = useSessionStore((state) => state.activeChannel);
  const refreshSession = useSessionStore((state) => state.refreshSession);
  const authStatus = useSessionStore((state) => state.authStatus);
  const selectChannel = useSessionStore((state) => state.selectChannel);
  const disconnectSession = useSessionStore((state) => state.disconnect);

  const { data: libraryPlaylists } = useQuery({
    queryKey: ['ytm-library-playlists', activeChannel?.id || 'default'],
    queryFn: getLibraryPlaylists,
    enabled: authStatus === 'authenticated',
    staleTime: 1000 * 60 * 15,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const [showAccountPopover, setShowAccountPopover] = useState(false);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(false);
  const [playlistsExpanded, setPlaylistsExpanded] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeUser = {
    id: activeChannel?.id || 'channel_primary',
    name: activeChannel?.name || 'Not signed in',
    avatar: activeChannel?.avatarUrl || ARTWORK_PLACEHOLDER,
    handle: activeChannel?.handle || 'YouTube Music',
  };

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
    enabled: isBridgeReady,
    staleTime: 1000 * 60 * 5,
  });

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

  const handleAccountSelect = async (channelId: string) => {
    try {
      await selectChannel(channelId);
      resetInnertube();
      queryClient.invalidateQueries();
      setShowAccountPopover(false);
      syncUserYouTubeMusicLibrary().catch((err) =>
        console.warn('[YT sync]', err?.message || err)
      );
    } catch (err: any) {
      console.warn('[YT select channel] failed:', err?.message || err);
    }
  };

  useEffect(() => {
    refreshSession(false).catch(() => {});
  }, []);

  const handleDisconnect = () => {
    disconnectSession();
    queryClient.invalidateQueries();
    setShowAccountPopover(false);
  };

  const browseLinks = [
    { path: '/music', label: 'Home', icon: Home },
    { path: '/music/new', label: 'New', icon: LayoutGrid },
    { path: '/music/radio', label: 'Radio', icon: Radio },
    { path: '/music/search', label: 'Search', icon: Search },
  ];

  const libraryLinks = [
    { path: '/music/library/liked', label: 'Liked Songs', icon: Heart },
    { path: '/music/library/playlists', label: 'Playlists', icon: LayoutList },
    { path: '/music/library/recent', label: 'Recently Played', icon: Clock },
    { path: '/music/library/offline', label: 'Offline', icon: ArrowDownCircle },
  ];

  const isCurrentPath = (path: string) => {
    if (path === '/music') {
      return location.pathname === '/music' || location.pathname === '/music/';
    }
    return location.pathname.startsWith(path);
  };

  const savedYouTubePlaylists = (libraryPlaylists ?? []).slice(0, 8);
  const savedSpotifyPlaylists = spotifyPlaylists ?? [];
  const hasQuickPlaylists =
    savedYouTubePlaylists.length > 0 || savedSpotifyPlaylists.length > 0;

  const sidebarContent = (
    <div
      className="w-[230px] h-full bg-[#1e1e21] text-[#a1a1aa] flex flex-col justify-between select-none border-r border-white/[0.08] pb-28 lg:pb-0"
      style={{ fontFamily: 'var(--music-font)' }}
    >
      {/* Top Scrollable Navigation */}
      <div className="p-3.5 space-y-5 overflow-y-auto no-scrollbar">
        {/* Header + Single Return to Cinema Link */}
        <div className="flex items-center justify-between px-1 pt-0.5 gap-2">
          <Link
            to="/music"
            className="flex items-center gap-2 group cursor-pointer min-w-0"
            onClick={onCloseMobile}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                d="M5.5 5.5L22.5 22.5"
                stroke="#F5F5F7"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M22.5 5.5L5.5 22.5"
                stroke="#F5F5F7"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeOpacity="0.45"
              />
              <circle cx="14" cy="14" r="2.2" fill="rgb(var(--primary-color))" />
            </svg>
            <span className="font-bold text-[15px] text-[#F5F5F7] tracking-tight truncate">
              Xainy
            </span>
          </Link>

          <Link
            to="/"
            onClick={onCloseMobile}
            title="Back to Xainy Cinema"
            className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] font-medium text-white/80 hover:text-white flex items-center gap-1 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>Cinema</span>
          </Link>
        </div>

        {/* Group 1: Browse */}
        <div className="space-y-0.5">
          {browseLinks.map((link) => {
            const isCurrent = isCurrentPath(link.path);
            const Icon = link.icon;
            return (
              <Link
                key={link.path}
                to={link.path}
                onClick={onCloseMobile}
                className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-white/[0.1] text-white'
                    : 'text-[#a1a1aa] hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isCurrent ? 'text-[rgb(var(--primary-color))]' : 'text-[#8e8e98]'
                  }`}
                />
                <span className="truncate">{link.label}</span>
              </Link>
            );
          })}
        </div>

        {/* Group 2: Library */}
        <div className="space-y-1">
          <p className="px-2.5 text-[10px] font-semibold text-[#6b6b76] uppercase tracking-wider">
            Library
          </p>
          <div className="space-y-0.5">
            {libraryLinks.map((link) => {
              const isCurrent = isCurrentPath(link.path);
              const Icon = link.icon;
              return (
                <Link
                  key={link.path}
                  to={link.path}
                  onClick={onCloseMobile}
                  className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-white/[0.1] text-white'
                      : 'text-[#a1a1aa] hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isCurrent ? 'text-[rgb(var(--primary-color))]' : 'text-[#8e8e98]'
                    }`}
                  />
                  <span className="truncate">{link.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Group 3: Collapsible Playlists Drawer (keeps sidebar calm by default) */}
        {hasQuickPlaylists && (
          <div className="pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={() => setPlaylistsExpanded((v) => !v)}
              aria-expanded={playlistsExpanded}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#8e8e98] hover:text-white hover:bg-white/[0.04] transition-colors cursor-pointer"
            >
              <span className="uppercase tracking-wider">Saved Playlists</span>
              <ChevronRight
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  playlistsExpanded ? 'rotate-90 text-white' : ''
                }`}
              />
            </button>

            {playlistsExpanded && (
              <div className="mt-1 space-y-0.5">
                {savedYouTubePlaylists.map((pl) => {
                  const path = `/music/playlist/${pl.id}`;
                  const isCurrent = location.pathname === path;
                  return (
                    <Link
                      key={pl.id}
                      to={path}
                      onClick={onCloseMobile}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-white/[0.1] text-white'
                          : 'text-[#9e9ea9] hover:text-white hover:bg-white/[0.05]'
                      }`}
                    >
                      <ListMusic className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      <span className="truncate">{pl.title}</span>
                    </Link>
                  );
                })}
                {savedSpotifyPlaylists.map((playlist: any) => {
                  const path = `/music/spotify/${playlist.id}`;
                  const isCurrent = location.pathname === path;
                  return (
                    <Link
                      key={playlist.id}
                      to={path}
                      onClick={onCloseMobile}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-white/[0.1] text-white'
                          : 'text-[#9e9ea9] hover:text-white hover:bg-white/[0.05]'
                      }`}
                    >
                      <Music className="w-3.5 h-3.5 shrink-0 text-emerald-400/80" />
                      <span className="truncate">{playlist.name}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Group 4: Listen Together */}
        <div className="pt-2 border-t border-white/[0.06] space-y-0.5">
          <button
            type="button"
            onClick={() => {
              if (onOpenListenTogether) onOpenListenTogether();
              if (onCloseMobile) onCloseMobile();
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
              partyCode
                ? 'bg-[rgba(var(--primary-color),0.16)] text-white'
                : 'text-[#a1a1aa] hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Users
                className={`w-4 h-4 shrink-0 ${
                  partyCode ? 'text-[rgb(var(--primary-color))]' : 'text-[#8e8e98]'
                }`}
              />
              <span className="truncate">
                {partyCode ? `Party · ${partyCode}` : 'Listen Together'}
              </span>
            </div>
            {partyCode && (
              <span className="flex items-center gap-1 shrink-0 tabular-nums text-[10px] text-white/75">
                {unreadChatCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[rgb(var(--primary-color))] text-white font-bold">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
                <span>{Math.max(1, partyMembers.length)}</span>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Compact Bottom Footer: Account + Settings & Synced Strip */}
      <div className="p-3 space-y-2 border-t border-white/[0.08] bg-[#1a1a1d] relative">
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={handleOpenAccountPopover}
            aria-expanded={showAccountPopover}
            aria-haspopup="menu"
            className="w-full text-left flex items-center justify-between px-2.5 py-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-white cursor-pointer transition-colors"
            title="Switch YouTube Music Account"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={activeUser.avatar}
                alt={activeUser.name}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.src = ARTWORK_PLACEHOLDER;
                }}
                className="w-7 h-7 rounded-full object-cover ring-1 ring-white/15 shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="truncate font-semibold text-white text-xs">
                  {activeUser.name}
                </span>
                <span className="truncate text-[10px] text-[#8e8e98]">
                  {activeUser.handle || 'YouTube Music'}
                </span>
              </div>
            </div>
            <ChevronsUpDown className="w-3.5 h-3.5 text-[#8e8e98] shrink-0 ml-1" />
          </button>

          {showAccountPopover && (
            <div className="absolute left-0 bottom-full mb-2 w-64 bg-[#18181b] border border-white/10 rounded-xl shadow-2xl p-2 z-50 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-2.5 py-2 border-b border-white/10 mb-1">
                <p className="text-xs font-bold text-white">Switch YouTube Account</p>
                <p className="text-[11px] text-[#8e8e98]">Select an active channel</p>
              </div>

              <div className="account-list max-h-56 overflow-y-auto space-y-1 py-1">
                {isLoadingAccounts ? (
                  <div className="p-4 text-center text-xs text-[#8e8e98]">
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
                        className={`w-full text-left flex items-center justify-between gap-3 p-2 hover:bg-white/[0.08] cursor-pointer rounded-lg transition-colors ${
                          isSelected ? 'bg-white/10' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={
                              channel.avatarUrl ||
                              channel.photoUrl ||
                              ARTWORK_PLACEHOLDER
                            }
                            alt={channel.name}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.src = ARTWORK_PLACEHOLDER;
                            }}
                            className="w-7 h-7 rounded-full object-cover shrink-0"
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="text-white font-semibold text-xs truncate">
                              {channel.name}
                            </span>
                            <span className="text-[#8e8e98] text-[10px] truncate">
                              {channel.handle || 'YouTube Music'}
                            </span>
                          </div>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                      </button>
                    );
                  })
                ) : (
                  <div className="p-3 text-center text-xs text-[#8e8e98]">
                    No accounts found in extension session.
                  </div>
                )}
              </div>

              <div className="pt-1.5 border-t border-white/10 mt-1">
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-[#a1a1aa] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Settings + Cloud Synced right under signed-in account */}
        <div className="flex items-center justify-between gap-1.5">
          <Link
            to="/music/settings"
            onClick={onCloseMobile}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
              location.pathname === '/music/settings'
                ? 'bg-white/[0.14] text-white'
                : 'bg-white/[0.05] hover:bg-white/[0.1] text-[#b4b4bd] hover:text-white'
            }`}
          >
            <Settings
              className={`w-3.5 h-3.5 shrink-0 ${
                location.pathname === '/music/settings'
                  ? 'text-[rgb(var(--primary-color))]'
                  : 'text-[#8e8e98]'
              }`}
            />
            <span>Settings</span>
          </Link>

          {cloudUser ? (
            <Link
              to="/music/settings"
              onClick={onCloseMobile}
              title={cloudError || `Cloud Synced as ${cloudUser.email || cloudUser.displayName || 'User'}`}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                cloudError
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300'
                  : 'bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-300'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span>{cloudSyncing ? 'Syncing…' : cloudError ? 'Paused' : 'Synced'}</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithCloudGoogle()}
              disabled={cloudSigningIn}
              title="Sign in with Google to sync across devices"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[11px] font-medium text-[#b4b4bd] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>{cloudSigningIn ? 'Linking…' : 'Sync'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between px-1 pt-0.5">
          {extensionConnected ? (
            <span
              title="Companion Extension Connected"
              className="inline-flex items-center gap-1.5 text-[10px] text-[#8e8e98]"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              Bridge connected
            </span>
          ) : (
            <button
              type="button"
              onClick={openExtensionInstall}
              title="Install Companion Extension"
              className="inline-flex items-center gap-1.5 text-[10px] text-[#8e8e98] hover:text-white transition-colors cursor-pointer bg-transparent border-0 p-0"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-zinc-500" />
              Get bridge
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[230px] shrink-0 h-full z-30">
        {sidebarContent}
      </aside>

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
