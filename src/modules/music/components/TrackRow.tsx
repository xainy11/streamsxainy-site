import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Pause, Heart, MoreHorizontal, Plus, Disc, Loader2, ListPlus, Moon, Link2, User, Disc3, MinusCircle, ArrowDownCircle, CheckCircle2, Trash2 } from 'lucide-react';
import { MusicTrack } from '../types';
import { useMusicPlayerStore } from '../store/useMusicPlayerStore';
import { prefetchStreamUrl } from '../api/innertube';
import { prefetchSoundCloudStream } from '../api/soundcloud';
import { useOfflineCacheStore, cacheTrackOffline, removeOfflineTrack } from '../api/offlineCache';

interface TrackRowProps {
  track: MusicTrack;
  index?: number;
  showArtwork?: boolean;
  showAlbum?: boolean;
  playlistContext?: MusicTrack[];
  onAddToPlaylist?: (track: MusicTrack) => void;
  onRemoveFromPlaylist?: (track: MusicTrack) => void;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  showArtwork = true,
  showAlbum = true,
  playlistContext,
  onAddToPlaylist,
  onRemoveFromPlaylist,
}) => {
  const currentTrack = useMusicPlayerStore(state => state.currentTrack);
  const playbackStatus = useMusicPlayerStore(state => state.playbackStatus);
  const playTrack = useMusicPlayerStore(state => state.playTrack);
  const togglePlayPause = useMusicPlayerStore(state => state.togglePlayPause);
  const toggleLike = useMusicPlayerStore(state => state.toggleLike);
  const isLiked = useMusicPlayerStore(state => state.isLiked(track.id));
  const addToQueue = useMusicPlayerStore(state => state.addToQueue);
  const setSleepTimer = useMusicPlayerStore(state => state.setSleepTimer);

  const [showMenu, setShowMenu] = useState(false);
  const isOfflineSaved = useOfflineCacheStore(state => Boolean(state.cachedIds[track.id]));
  const isOfflineDownloading = useOfflineCacheStore(state => Boolean(state.downloadingIds[track.id]));
  const offlineError = useOfflineCacheStore(state => state.errorById[track.id]);

  const isCurrent = currentTrack?.id === track.id;
  const isPlaying = isCurrent && playbackStatus === 'playing';
  const isLoading = isCurrent && playbackStatus === 'loading';

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCurrent) {
      if (playbackStatus === 'playing') {
        togglePlayPause();
      } else {
        playTrack(track, playlistContext);
      }
    } else {
      playTrack(track, playlistContext);
    }
  };

  const formatTime = (secs: number) => {
    if (isNaN(secs) || secs <= 0) return '0:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div
      onClick={handlePlayClick}
      onMouseEnter={() => {
        if (isCurrent) return;
        if (track.source === 'soundcloud' || track.soundcloudUrl) prefetchSoundCloudStream(track);
        else if (track.youtubeId) prefetchStreamUrl(track);
      }}
      className={`group grid grid-cols-12 items-center px-3 sm:px-4 py-2 rounded-[6px] transition-colors duration-150 cursor-pointer select-none relative ${
        isCurrent
          ? 'bg-white/[0.08] text-white'
          : 'hover:bg-white/[0.04] text-white/90'
      }`}
      style={{ fontFamily: 'var(--music-font)' }}
    >
      {/* 1. Song Column (Cover + Title) */}
      <div className={`col-span-12 sm:col-span-6 ${showAlbum ? 'md:col-span-5' : 'md:col-span-6'} flex items-center gap-3 min-w-0 pr-2`}>
        {/* Play indicator / Index */}
        <div className="w-5 text-center flex items-center justify-center shrink-0">
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
          ) : isPlaying ? (
            <div className="flex items-end justify-center gap-0.5 h-3.5 w-3.5">
              <span className="w-0.5 bg-white h-2.5 animate-pulse rounded-full" />
              <span className="w-0.5 bg-white h-3.5 animate-pulse rounded-full" style={{ animationDelay: '150ms' }} />
              <span className="w-0.5 bg-white h-2 animate-pulse rounded-full" style={{ animationDelay: '300ms' }} />
            </div>
          ) : (
            <>
              <span className={`text-xs font-normal group-hover:hidden ${isCurrent ? 'text-white font-semibold' : 'text-[#777777]'}`}>
                {index !== undefined ? index + 1 : ''}
              </span>
              <button
                type="button"
                onClick={handlePlayClick}
                className="hidden group-hover:flex items-center justify-center text-white cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current text-white ml-0.5" />
              </button>
            </>
          )}
        </div>

        {/* Artwork Thumbnail */}
        {showArtwork && (
          <div className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-[6px] overflow-hidden shrink-0 shadow bg-black/40 border border-white/5">
            <img 
              src={track.artwork} 
              alt="" 
              loading="lazy" 
              decoding="async" 
              className="w-full h-full object-cover" 
            />
            {track.isLive && (
              <span className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-black" />
            )}
          </div>
        )}

        {/* Track Title */}
        <div className="min-w-0 flex-1 text-left flex items-center gap-1.5">
          <h4 className="text-[13px] sm:text-[14px] font-medium text-white truncate text-left">
            {track.title}
          </h4>
          {track.isExplicit && (
            <span className="px-1 py-0.2 rounded bg-white/20 text-[9px] font-mono font-bold text-white/90 shrink-0">
              E
            </span>
          )}
          {track.isLive && (
            <span className="px-1.5 py-0.2 rounded bg-white/15 text-white/90 text-[9px] font-mono font-bold border border-white/20 shrink-0">
              LIVE
            </span>
          )}
          {isOfflineDownloading ? (
            <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" aria-label="Downloading offline" />
          ) : isOfflineSaved ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-label="Available offline" />
          ) : null}
          {/* Duration on mobile (the actions cell is hidden below sm) */}
          <span className="sm:hidden ml-auto text-[11px] text-[#98989d] font-mono shrink-0">
            {track.isLive ? 'LIVE' : formatTime(track.duration)}
          </span>
        </div>
      </div>

      {/* 2. Artist Column */}
      <div className={`hidden sm:block sm:col-span-3 ${showAlbum ? 'md:col-span-3' : 'md:col-span-4'} text-left truncate pr-2`}>
        <p className="text-[13px] text-[#98989d] hover:text-white truncate font-normal">
          {track.artistId ? (
            <Link
              to={`/music/artist/${track.artistId}`}
              onClick={(e) => e.stopPropagation()}
              className="hover:underline transition-colors"
            >
              {track.artist}
            </Link>
          ) : track.soundcloudArtistId ? (
            <Link
              to={`/music/soundcloud/artist/${track.soundcloudArtistId}`}
              onClick={(e) => e.stopPropagation()}
              className="hover:underline transition-colors"
            >
              {track.artist}
            </Link>
          ) : (
            <span>{track.artist}</span>
          )}
        </p>
      </div>

      {/* 3. Album Column */}
      {showAlbum && (
      <div className="hidden md:block md:col-span-3 text-left truncate pr-2">
        <p className="text-[13px] text-[#98989d] hover:text-white truncate font-normal">
          {track.album && (
            track.albumId ? (
              <Link
                to={`/music/album/${track.albumId}`}
                onClick={(e) => e.stopPropagation()}
                className="hover:underline transition-colors"
              >
                {track.album}
              </Link>
            ) : (
              <span>{track.album}</span>
            )
          )}
        </p>
      </div>
      )}

      {/* 4. Duration & Actions Column */}
      <div className={`hidden sm:flex sm:col-span-3 ${showAlbum ? 'md:col-span-1' : 'md:col-span-2'} items-center justify-end gap-1.5 text-right`}>
        {/* Duration swaps out for action icons on hover so nothing collides */}
        <span className="text-[12px] text-[#98989d] font-normal font-mono group-hover:hidden">
          {track.isLive ? 'LIVE' : formatTime(track.duration)}
        </span>

        {/* Quick queue actions (hover) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addToQueue(track, true);
          }}
          className="hidden group-hover:flex p-1 text-white/60 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
          title="Play Next"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            addToQueue(track, false);
          }}
          className="hidden group-hover:flex p-1 text-white/60 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
          title="Add to Queue"
        >
          <ListPlus className="w-3.5 h-3.5" />
        </button>

        {/* More Actions Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowMenu(!showMenu);
            }}
            className="p-1.5 text-white/30 hover:text-white rounded-lg hover:bg-white/5 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
            title="More Options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {showMenu && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-1 w-44 bg-[#1e1e20] border border-white/10 rounded-2xl shadow-2xl z-30 p-1.5 text-xs animate-in fade-in"
            >
              <button
                type="button"
                onClick={() => {
                  addToQueue(track, true);
                  setShowMenu(false);
                }}
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Play Next</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  addToQueue(track, false);
                  setShowMenu(false);
                }}
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
              >
                <Disc className="w-3.5 h-3.5" />
                <span>Add to Queue</span>
              </button>
              {onAddToPlaylist && (
                <button
                  type="button"
                  onClick={() => {
                    onAddToPlaylist(track);
                    setShowMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>Add to Playlist</span>
                </button>
              )}
              {onRemoveFromPlaylist && (
                <button
                  type="button"
                  onClick={() => {
                    onRemoveFromPlaylist(track);
                    setShowMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
                >
                  <MinusCircle className="w-3.5 h-3.5" />
                  <span>Remove from Playlist</span>
                </button>
              )}
              {!track.isLive && (
                <button
                  type="button"
                  disabled={isOfflineDownloading}
                  onClick={() => {
                    if (isOfflineSaved) {
                      void removeOfflineTrack(track.id);
                    } else {
                      void cacheTrackOffline(track).catch(() => {});
                    }
                    setShowMenu(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer disabled:opacity-50"
                  title={offlineError || (isOfflineSaved ? 'Remove offline copy' : 'Download track for offline playback')}
                >
                  {isOfflineDownloading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  ) : isOfflineSaved ? (
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <ArrowDownCircle className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>
                    {isOfflineDownloading
                      ? 'Saving Offline…'
                      : isOfflineSaved
                        ? 'Remove Offline'
                        : 'Save Offline'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  playTrack(track, playlistContext);
                  setSleepTimer('trackEnd');
                  setShowMenu(false);
                }}
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Play &amp; sleep after song</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowMenu(false);
                  // Prefer the canonical source URL so recipients land on the real track
                  const url = track.soundcloudUrl
                    || (track.youtubeId ? `https://music.youtube.com/watch?v=${track.youtubeId}` : null)
                    || `${window.location.origin}/music/search?q=${encodeURIComponent(`${track.artist} ${track.title}`)}`;
                  const payload = { title: `${track.artist} - ${track.title}`, text: `Listen to ${track.title} by ${track.artist}`, url };
                  try {
                    if (navigator.share) { await navigator.share(payload); return; }
                  } catch (err: any) {
                    if (err?.name === 'AbortError') return;
                  }
                  try { await navigator.clipboard.writeText(url); } catch {}
                }}
                className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
              {track.artistId && (
                <Link
                  to={`/music/artist/${track.artistId}`}
                  onClick={() => setShowMenu(false)}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Go to Artist</span>
                </Link>
              )}
              {track.soundcloudArtistId && (
                <Link
                  to={`/music/soundcloud/artist/${track.soundcloudArtistId}`}
                  onClick={() => setShowMenu(false)}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Go to Artist</span>
                </Link>
              )}
              {track.albumId && (
                <Link
                  to={`/music/album/${track.albumId}`}
                  onClick={() => setShowMenu(false)}
                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2 text-white/80 hover:text-white cursor-pointer"
                >
                  <Disc3 className="w-3.5 h-3.5" />
                  <span>Go to Album</span>
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
