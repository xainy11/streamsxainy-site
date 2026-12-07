import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { IPTVChannel } from '../types';
import { 
  Tv2, Search, PictureInPicture, Heart, Globe, Filter, 
  Eye, EyeOff, Clock, Info, Play, X, RotateCw, AlertTriangle, Radio
} from 'lucide-react';
import { fetchAndParseEPG, getCurrentProgram, EPGData } from '../services/epg';
import Hls from 'hls.js';
import { getRecentChannels, addRecentChannel, isFavoriteChannel, toggleFavoriteChannel } from '../services/storage';
import { initializeIPTVOrgData, getCountryInfo, enrichChannelMetadata, fetchIPTVOrgChannels } from '../services/iptv';
import type { IPTVOrgChannel } from '../services/iptv';
import { Skeleton } from '../components/Skeleton';
import { pauseMusicForVideo } from '../services/musicAutoPause';

const parseCategoryTags = (raw?: string, existing?: string[]): string[] => {
  const seen = new Map<string, string>();
  const push = (val?: string) => {
    if (!val) return;
    for (const part of val.split(/[;|]/)) {
      const cleaned = part.trim().replace(/\s+/g, ' ');
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (!seen.has(key)) seen.set(key, cleaned);
    }
  };
  if (Array.isArray(existing)) existing.forEach(push);
  push(raw);
  return seen.size > 0 ? Array.from(seen.values()) : ['Uncategorized'];
};

// --- Virtual List Component ---
interface ListChildComponentProps {
  index: number;
  style: React.CSSProperties;
  data: {
    channels: IPTVChannel[];
    activeChannel: IPTVChannel | null;
    epg: EPGData;
    onSelect: (c: IPTVChannel) => void;
    onToggleFav: (c: IPTVChannel, e: React.MouseEvent) => void;
  };
}

const List: React.FC<{
  height: number;
  width: number;
  itemCount: number;
  itemSize: number;
  className?: string;
  itemData: any;
  children: React.ComponentType<ListChildComponentProps>;
}> = ({ height, width, itemCount, itemSize, className, itemData, children: Row }) => {
  const [scrollTop, setScrollTop] = useState(0);
  const totalHeight = itemCount * itemSize;
  const overscan = 6;
  const startIndex = Math.max(0, Math.floor(scrollTop / itemSize) - overscan);
  const endIndex = Math.min(itemCount - 1, Math.floor((scrollTop + height) / itemSize) + overscan);

  const items: React.ReactNode[] = [];
  for (let i = startIndex; i <= endIndex; i++) {
    items.push(
      <Row
        key={i}
        index={i}
        style={{ 
          position: 'absolute', 
          top: 0, 
          left: 0, 
          width: '100%', 
          height: `${itemSize}px`, 
          transform: `translateY(${i * itemSize}px)` 
        }}
        data={itemData}
      />
    );
  }

  return (
    <div 
      className={className} 
      style={{ height, width, overflowY: 'auto', position: 'relative' }} 
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: totalHeight, width: '100%', position: 'relative' }}>{items}</div>
    </div>
  );
};

// --- Channel Row (No nested buttons, no left-border stripe) ---
const ChannelRow: React.FC<ListChildComponentProps> = ({ index, style, data }) => {
  const channel = data.channels[index];
  const isFav = isFavoriteChannel(channel.url);
  const tvgId = (channel as any).tvgId;
  const programs = tvgId ? data.epg.programs[tvgId] : undefined;
  const currentProgram = programs ? getCurrentProgram(programs) : null;
  const countryInfo = channel.country ? getCountryInfo(channel.country) : null;
  const [imgError, setImgError] = useState(false);

  const isActive = data.activeChannel?.url === channel.url;

  return (
    <div style={style} className="px-2 py-1">
      <div
        className={`w-full h-full rounded-xl flex items-center gap-2 pr-2 transition-colors group ${
          isActive
            ? 'bg-[rgba(var(--primary-color),0.14)] ring-1 ring-[rgb(var(--primary-color))]/40'
            : 'hover:bg-[var(--bg-hover)]'
        }`}
      >
        <button
          type="button"
          onClick={() => data.onSelect(channel)}
          className="flex-1 min-w-0 h-full px-2.5 flex items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--primary-color))] rounded-xl"
        >
          <div className="w-11 h-11 bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg flex items-center justify-center shrink-0 overflow-hidden relative">
            {!imgError && channel.logo ? (
              <img
                src={channel.logo}
                className="w-full h-full object-contain p-1"
                onError={() => setImgError(true)}
                loading="lazy"
                referrerPolicy="no-referrer"
                alt=""
              />
            ) : (
              <Tv2 className="w-5 h-5 text-[var(--text-muted)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className={`text-sm font-bold truncate ${isActive ? 'text-[rgb(var(--primary-color))]' : 'text-[var(--text-main)]'}`}>
                {channel.name}
              </p>
              {countryInfo && <span className="text-xs shrink-0">{countryInfo.flag}</span>}
              {channel.quality && (
                <span className="text-[10px] font-mono font-bold bg-[rgba(var(--primary-color),0.16)] text-[rgb(var(--primary-color))] px-1.5 py-0.5 rounded shrink-0">
                  {channel.quality}
                </span>
              )}
            </div>
            {currentProgram ? (
              <p className="text-xs text-[rgb(var(--primary-color))] truncate flex items-center gap-1 mt-0.5">
                <Clock className="w-3 h-3 shrink-0" />
                <span className="truncate">{currentProgram.title}</span>
              </p>
            ) : (
              <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                {(channel.categories?.length ? channel.categories : parseCategoryTags(channel.group)).join(' · ')}
              </p>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={(e) => data.onToggleFav(channel, e)}
          aria-label={isFav ? `Remove ${channel.name} from favorite channels` : `Add ${channel.name} to favorite channels`}
          aria-pressed={isFav}
          className={`p-2 rounded-lg transition-all shrink-0 ${
            isFav
              ? 'text-red-500 bg-red-500/10'
              : 'text-[var(--text-muted)] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[var(--bg-input)] hover:text-red-500'
          }`}
        >
          <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
        </button>
      </div>
    </div>
  );
};

// --- Main LiveTV Component ---
export const LiveTV: React.FC = () => {
  const location = useLocation();
  const initialStateChannel = (location.state as { channel?: IPTVChannel } | null)?.channel;

  // Data States
  const [playlistUrl] = useState('https://iptv-org.github.io/iptv/index.m3u');
  const [epgData, setEpgData] = useState<EPGData>({ channels: [], programs: {} });
  const [channels, setChannels] = useState<IPTVChannel[]>([]);
  const [activeChannel, setActiveChannel] = useState<IPTVChannel | null>(initialStateChannel || null);
  const [recentChannels, setRecentChannels] = useState<IPTVChannel[]>([]);
  const [orgChannels, setOrgChannels] = useState<IPTVOrgChannel[]>([]);

  // UI States
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState('All');
  const [sortBy, setSortBy] = useState<'name' | 'recently-watched'>('name');
  const [loading, setLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamRetryKey, setStreamRetryKey] = useState(0);
  const [tick, setTick] = useState(0); // Used to force re-render on fav toggle

  // Advanced Filter States
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<string | null>(null);
  const [hideNSFW, setHideNSFW] = useState(true);
  const [showFilters, setShowFilters] = useState(false);

  // Refs
  const listContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [listDimensions, setListDimensions] = useState({ width: 0, height: 420 });

  // Sync route state updates when navigating from Library
  useEffect(() => {
    const navChannel = (location.state as { channel?: IPTVChannel } | null)?.channel;
    if (navChannel && navChannel.url) {
      setActiveChannel(navChannel);
    }
  }, [location.state]);

  // --- Initialization ---
  useEffect(() => {
    setRecentChannels(getRecentChannels());

    initializeIPTVOrgData()
      .then(() => fetchIPTVOrgChannels())
      .then((c) => setOrgChannels(c))
      .catch((e) => console.warn('IPTV Data fetch failed', e));

    fetchPlaylist(playlistUrl);

    const node = listContainerRef.current;
    if (node) {
      const ro = new ResizeObserver((entries) => {
        for (const e of entries) {
          setListDimensions({ width: e.contentRect.width, height: e.contentRect.height });
        }
      });
      ro.observe(node);
      return () => ro.disconnect();
    }
  }, []);

  // --- Playlist Fetching ---
  const fetchPlaylist = async (url: string) => {
    setLoading(true);
    setPlaylistError(null);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();

      const epgMatch = text.match(/x-tvg-url="([^"]*)"/) || text.match(/url-tvg="([^"]*)"/);
      if (epgMatch && epgMatch[1]) {
        fetchAndParseEPG(epgMatch[1]).then(setEpgData).catch(() => {});
      }

      const lines = text.split('\n');
      const parsed: IPTVChannel[] = [];
      let current: Partial<IPTVChannel> = {};

      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#EXTINF:')) {
          const info = line.substring(8);
          const name = info.split(',').pop() || '';
          const logo = line.match(/tvg-logo="([^"]*)"/)?.[1];
          const rawGroup = line.match(/group-title="([^"]*)"/)?.[1] || '';
          const tags = parseCategoryTags(rawGroup);
          const group = tags.join(' · ');
          const tvgId = line.match(/tvg-id="([^"]*)"/)?.[1];
          current = { name, logo, group, categories: tags };
          if (tvgId) (current as any).tvgId = tvgId;
        } else if (!line.startsWith('#')) {
          if (current.name) {
            parsed.push({ ...current, url: line } as IPTVChannel);
            current = {};
          }
        }
      }

      const enriched = (orgChannels.length > 0 
        ? parsed.map((ch) => {
            const next = enrichChannelMetadata(ch, orgChannels);
            const mergedTags = parseCategoryTags(ch.group, next.categories);
            return {
              ...next,
              categories: mergedTags,
              group: mergedTags.join(' · '),
            };
          })
        : parsed);
      setChannels(enriched);
    } catch (e) {
      console.error('Failed to fetch playlist', e);
      setPlaylistError('Unable to load the public IPTV channel directory. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // --- Video Player Effect ---
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeChannel) return;

    pauseMusicForVideo();
    setStreamError(null);
    addRecentChannel(activeChannel);
    setRecentChannels(getRecentChannels());

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
      });
      hls.loadSource(activeChannel.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setStreamError(null);
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setStreamError('Broadcast feed offline or blocked by broadcaster CORS policy.');
        }
      });
      return () => hls.destroy();
    } else if (video.canPlayType && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = activeChannel.url;
      video.play().catch(() => {});
    } else {
      setStreamError('Your browser does not support HLS live playback for this channel.');
    }
  }, [activeChannel, streamRetryKey]);

  // --- Computed Data ---
  const groups = useMemo(() => {
    const s = new Set<string>();
    channels.forEach((c) => {
      const tags = c.categories?.length ? c.categories : parseCategoryTags(c.group);
      tags.forEach((t) => s.add(t));
    });
    return ['All', 'Favorites', ...Array.from(s).sort((a, b) => a.localeCompare(b))];
  }, [channels]);

  const countries = useMemo(() => {
    const list = channels.map((c) => c.country).filter((c): c is string => Boolean(c));
    return Array.from(new Set(list)).sort();
  }, [channels]);

  const languages = useMemo(() => {
    const out = new Set<string>();
    channels.forEach((c) => {
      if (c.language) {
        (Array.isArray(c.language) ? c.language : [c.language]).forEach((l) => out.add(l));
      }
    });
    return Array.from(out).sort();
  }, [channels]);

  const filteredChannels = useMemo(() => {
    let list = channels;

    if (activeGroup === 'Favorites') list = list.filter((c) => isFavoriteChannel(c.url));
    else if (activeGroup !== 'All') {
      list = list.filter((c) => {
        const tags = c.categories?.length ? c.categories : parseCategoryTags(c.group);
        return tags.includes(activeGroup);
      });
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q));
    }

    if (selectedCountry) list = list.filter((c) => c.country === selectedCountry);

    if (selectedLanguage) {
      list = list.filter((c) => {
        if (!c.language) return false;
        const langs = Array.isArray(c.language) ? c.language : [c.language];
        return langs.includes(selectedLanguage);
      });
    }

    if (hideNSFW) list = list.filter((c) => !c.isNsfw);

    if (sortBy === 'name') {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === 'recently-watched') {
      const recents = getRecentChannels().map(r => r.url);
      list = [...list].sort((a, b) => {
        const indexA = recents.indexOf(a.url);
        const indexB = recents.indexOf(b.url);
        if (indexA === -1 && indexB === -1) return 0;
        if (indexA === -1) return 1;
        if (indexB === -1) return -1;
        return indexA - indexB;
      });
    }

    return list;
  }, [channels, activeGroup, search, selectedCountry, selectedLanguage, hideNSFW, tick, sortBy]);

  // --- Handlers ---
  const togglePiP = async () => {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (videoRef.current) await videoRef.current.requestPictureInPicture();
  };

  const handleToggleFav = (c: IPTVChannel, e: React.MouseEvent) => {
    e.stopPropagation();
    toggleFavoriteChannel(c);
    setTick((t) => t + 1);
  };

  const resetFilters = () => {
    setSearch('');
    setActiveGroup('All');
    setSelectedCountry(null);
    setSelectedLanguage(null);
    setSortBy('name');
    setHideNSFW(true);
  };

  const activeTvgId = activeChannel ? (activeChannel as any).tvgId : undefined;
  const activeProgram = activeTvgId && epgData.programs[activeTvgId] ? getCurrentProgram(epgData.programs[activeTvgId]) : null;
  const activeProgramProgress = useMemo(() => {
    if (!activeProgram?.start || !activeProgram?.stop) return null;
    const startMs = new Date(activeProgram.start).getTime();
    const stopMs = new Date(activeProgram.stop).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(stopMs) || stopMs <= startMs) return null;
    const pct = Math.min(100, Math.max(0, Math.round(((Date.now() - startMs) / (stopMs - startMs)) * 100)));
    return pct;
  }, [activeProgram]);

  // --- Main Render ---
  return (
    <div className="min-h-screen lg:h-[calc(100vh-4.25rem)] lg:overflow-hidden pb-24 lg:pb-0 animate-fade-in flex flex-col bg-[var(--bg-main)]">
      {/* Header */}
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-3.5 shrink-0">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[rgb(var(--primary-color))] to-violet-700 ring-1 ring-inset ring-white/25 flex items-center justify-center text-white shadow-md shadow-[rgb(var(--primary-color))]/30 shrink-0">
              <Tv2 className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-main)] tracking-tight">Live TV</h1>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                {channels.length.toLocaleString()} channels · {filteredChannels.length.toLocaleString()} shown
              </p>
            </div>
          </div>

          {activeChannel && (
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              <span className="font-bold text-[var(--text-main)] truncate max-w-[220px]">{activeChannel.name}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 lg:min-h-0 max-w-7xl w-full mx-auto p-4 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Player & Info */}
        <div className="lg:col-span-2 flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto custom-scrollbar pr-0 lg:pr-1">
          
          {/* Video Player */}
          <div className="w-full aspect-video bg-black rounded-2xl overflow-hidden shadow-2xl relative group border border-[var(--border-subtle)] shrink-0">
            {activeChannel ? (
              <>
                <video
                  ref={videoRef}
                  controls
                  className="w-full h-full"
                  autoPlay
                  playsInline
                  onPlay={() => pauseMusicForVideo()}
                  onError={() => setStreamError('Stream playback encountered an error. Try another channel or retry.')}
                />

                {!streamError && (
                  <div className="absolute top-3 right-3 flex gap-2 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-20">
                    <button
                      type="button"
                      onClick={togglePiP}
                      className="bg-black/70 hover:bg-black text-white p-2.5 rounded-full transition-colors border border-white/15"
                      title="Picture in Picture"
                      aria-label="Picture in Picture"
                    >
                      <PictureInPicture className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Stream Error Recovery Overlay */}
                {streamError && (
                  <div className="absolute inset-0 z-30 bg-black/88 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mb-3 text-amber-400">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-white mb-1">{activeChannel.name}</h3>
                    <p className="text-xs text-zinc-300 max-w-sm mb-4">{streamError}</p>
                    <button
                      type="button"
                      onClick={() => setStreamRetryKey(k => k + 1)}
                      className="px-4 py-2 rounded-xl bg-[rgb(var(--primary-color))] hover:brightness-110 text-white text-xs font-bold flex items-center gap-2 transition-all"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Retry Stream
                    </button>
                  </div>
                )}

                {/* Program Overlay */}
                {activeProgram && !streamError && (
                  <div className="absolute bottom-14 left-4 right-4 bg-black/90 backdrop-blur-md p-3.5 rounded-xl border border-white/10 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-20">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <h3 className="text-white font-bold text-sm truncate">{activeProgram.title || 'Now Playing'}</h3>
                      {activeProgramProgress !== null && (
                        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">{activeProgramProgress}%</span>
                      )}
                    </div>
                    {activeProgram.desc && (
                      <p className="text-zinc-300 text-xs line-clamp-2">{activeProgram.desc}</p>
                    )}
                    {activeProgramProgress !== null && (
                      <div className="mt-2 h-1 w-full bg-white/15 rounded-full overflow-hidden">
                        <div className="h-full bg-[rgb(var(--primary-color))] rounded-full" style={{ width: `${activeProgramProgress}%` }} />
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-zinc-400 bg-gradient-to-b from-zinc-950/90 to-black p-6 text-center">
                <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mb-3">
                  <Radio className="w-7 h-7 opacity-40" />
                </div>
                <p className="text-sm font-semibold text-white">Select a channel to start watching</p>
                <p className="text-xs text-zinc-400 mt-1 max-w-xs">
                  Browse live public broadcasts by category, country, or favorites.
                </p>
              </div>
            )}
          </div>

          {/* Channel Info Card */}
          {activeChannel && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-4 shadow-sm">
              <div className="flex items-center gap-3 mb-3">
                {activeChannel.logo && (
                  <img
                    src={activeChannel.logo}
                    alt={activeChannel.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-contain bg-[var(--bg-input)] border border-[var(--border-subtle)] p-1.5"
                    onError={(e) => (e.currentTarget.style.display = 'none')}
                  />
                )}
                <div className="flex-1 min-w-0">
                  <h2 className="text-lg font-bold text-[var(--text-main)] truncate">{activeChannel.name}</h2>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {(activeChannel.categories?.length ? activeChannel.categories : parseCategoryTags(activeChannel.group)).map((cat) => (
                      <span
                        key={cat}
                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                      >
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleToggleFav(activeChannel, e)}
                  aria-label={isFavoriteChannel(activeChannel.url) ? `Remove ${activeChannel.name} from favorites` : `Add ${activeChannel.name} to favorites`}
                  aria-pressed={isFavoriteChannel(activeChannel.url)}
                  className={`p-3 rounded-xl transition-colors border ${
                    isFavoriteChannel(activeChannel.url)
                      ? 'bg-red-500/10 border-red-500/30 text-red-500'
                      : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-red-500'
                  }`}
                >
                  <Heart className={`w-5 h-5 ${isFavoriteChannel(activeChannel.url) ? 'fill-current' : ''}`} />
                </button>
              </div>

              {activeProgram && (
                <div className="mb-3 p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--text-main)] flex items-center gap-1.5 truncate">
                      <Play className="w-3 h-3 text-[rgb(var(--primary-color))] fill-current shrink-0" />
                      <span className="truncate">{activeProgram.title}</span>
                    </span>
                    {activeProgramProgress !== null && (
                      <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums shrink-0">{activeProgramProgress}% elapsed</span>
                    )}
                  </div>
                  {activeProgramProgress !== null && (
                    <div className="mt-2 h-1.5 w-full bg-[var(--bg-card)] rounded-full overflow-hidden">
                      <div className="h-full bg-[rgb(var(--primary-color))] rounded-full transition-all" style={{ width: `${activeProgramProgress}%` }} />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 text-xs">
                {activeChannel.country && getCountryInfo(activeChannel.country) && (
                  <div className="flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span className="text-[var(--text-muted)]">{getCountryInfo(activeChannel.country)!.flag} {getCountryInfo(activeChannel.country)!.name}</span>
                  </div>
                )}
                {activeChannel.network && (
                  <div className="flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span className="text-[var(--text-muted)] truncate">{activeChannel.network}</span>
                  </div>
                )}
                {activeChannel.quality && (
                  <span className="text-[rgb(var(--primary-color))] font-semibold font-mono">{activeChannel.quality}</span>
                )}
                {activeChannel.isNsfw && (
                  <div className="flex items-center gap-1 text-amber-500">
                    <Eye className="w-3.5 h-3.5" />
                    <span>18+</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Recent Channels */}
          {recentChannels.length > 0 && (
            <div>
              <p className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2.5 pl-1">Recently Watched</p>
              <div className="flex gap-2.5 overflow-x-auto pb-2 custom-scrollbar">
                {recentChannels.map((rc) => (
                  <button
                    key={rc.url}
                    type="button"
                    onClick={() => setActiveChannel(rc)}
                    className={`w-24 shrink-0 aspect-video bg-[var(--bg-card)] rounded-xl border flex items-center justify-center p-2 hover:border-[rgb(var(--primary-color))] group transition-all ${
                      activeChannel?.url === rc.url ? 'border-[rgb(var(--primary-color))] ring-1 ring-[rgb(var(--primary-color))]/40 shadow-md' : 'border-[var(--border-subtle)]'
                    }`}
                    title={rc.name}
                  >
                    {rc.logo ? (
                      <img
                        src={rc.logo}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                        onError={(e) => (e.currentTarget.style.display = 'none')}
                        alt={rc.name}
                      />
                    ) : (
                      <Tv2 className="w-5 h-5 text-[var(--text-muted)] group-hover:text-[rgb(var(--primary-color))]" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Filters & List */}
        <div className="lg:col-span-1 flex flex-col bg-[var(--bg-card)] rounded-2xl border border-[var(--border-subtle)] overflow-hidden shadow-lg min-h-[460px] lg:min-h-0" ref={listContainerRef}>
          <div className="p-4 border-b border-[var(--border-subtle)] space-y-3">
            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder="Search channels..."
                aria-label="Search live TV channels"
                className="w-full bg-[var(--bg-input)] rounded-xl pl-9 pr-9 py-2.5 text-sm text-[var(--text-main)] outline-none border border-[var(--border-subtle)] focus:border-[rgb(var(--primary-color))] transition-colors"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear channel search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Groups */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 fancy-scrollbar">
              {groups.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setActiveGroup(g)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all border ${
                    activeGroup === g
                      ? 'bg-[rgb(var(--primary-color))] text-white border-[rgb(var(--primary-color))] shadow-sm'
                      : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-main)]'
                  }`}
                >
                  {g === 'All' && <Globe className="w-3 h-3 inline mr-1" />}
                  {g === 'Favorites' && <Heart className="w-3 h-3 inline mr-1" />}
                  {g}
                </button>
              ))}
            </div>

            {/* Advanced Filters Toggle */}
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className="w-full px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border-subtle)] hover:text-[var(--text-main)] flex items-center justify-center gap-2 transition-colors"
            >
              <Filter className="w-3.5 h-3.5" />
              Advanced Filters {showFilters ? '▾' : '▸'}
            </button>

            {/* Advanced Filters Panel */}
            {showFilters && (
              <div className="space-y-3 p-3 bg-[var(--bg-input)] rounded-xl border border-[var(--border-subtle)]">
                {countries.length > 0 && (
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] uppercase mb-1.5 block">Country</label>
                    <select
                      value={selectedCountry || ''}
                      onChange={(e) => setSelectedCountry(e.target.value || null)}
                      className="w-full bg-[var(--bg-card)] text-sm text-[var(--text-main)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 outline-none focus:border-[rgb(var(--primary-color))]"
                    >
                      <option value="">All Countries</option>
                      {countries.map((c) => (
                        <option key={c} value={c}>
                          {getCountryInfo(c)?.flag || ''} {getCountryInfo(c)?.name || c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {languages.length > 0 && (
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] uppercase mb-1.5 block">Language</label>
                    <select
                      value={selectedLanguage || ''}
                      onChange={(e) => setSelectedLanguage(e.target.value || null)}
                      className="w-full bg-[var(--bg-card)] text-sm text-[var(--text-main)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 outline-none focus:border-[rgb(var(--primary-color))]"
                    >
                      <option value="">All Languages</option>
                      {languages.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-[var(--text-muted)] uppercase">Hide 18+</label>
                  <button
                    type="button"
                    onClick={() => setHideNSFW(!hideNSFW)}
                    aria-label={hideNSFW ? 'Show adult channels' : 'Hide adult channels'}
                    className={`p-2 rounded-lg transition-colors ${hideNSFW ? 'bg-[rgb(var(--primary-color))] text-white' : 'bg-[var(--bg-hover)] text-[var(--text-muted)]'}`}
                  >
                    {hideNSFW ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={resetFilters}
                  className="w-full px-2 py-1.5 rounded-lg text-xs font-bold bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                >
                  Reset All
                </button>
              </div>
            )}

            {/* Sort Options */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSortBy('name')}
                className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  sortBy === 'name'
                    ? 'bg-[rgb(var(--primary-color))] text-white border-[rgb(var(--primary-color))]'
                    : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-main)]'
                }`}
              >
                A–Z
              </button>
              <button
                type="button"
                onClick={() => setSortBy('recently-watched')}
                className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  sortBy === 'recently-watched'
                    ? 'bg-[rgb(var(--primary-color))] text-white border-[rgb(var(--primary-color))]'
                    : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-main)]'
                }`}
              >
                Recently Watched
              </button>
            </div>
          </div>

          <div className="px-4 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tabular-nums">
              {filteredChannels.length.toLocaleString()} channels
            </span>
          </div>

          {/* List Content */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
            {loading ? (
              <div className="p-4 space-y-2">
                {[...Array(10)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3 p-2">
                    <Skeleton className="w-10 h-10 rounded-lg shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton width="60%" height={13} className="rounded" />
                      <Skeleton width="35%" height={11} className="rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : playlistError ? (
              <div className="p-8 text-center text-[var(--text-muted)] flex flex-col items-center justify-center h-full">
                <AlertTriangle className="w-8 h-8 mb-2 text-amber-500" />
                <p className="text-xs max-w-[220px] mb-3">{playlistError}</p>
                <button
                  type="button"
                  onClick={() => fetchPlaylist(playlistUrl)}
                  className="px-4 py-2 rounded-xl bg-[rgb(var(--primary-color))] text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            ) : filteredChannels.length === 0 ? (
              <div className="p-8 text-center text-[var(--text-muted)] flex flex-col items-center justify-center h-full">
                <Tv2 className="w-8 h-8 mb-2 opacity-25" />
                <p className="text-sm font-medium mb-2">No channels found</p>
                {(search || activeGroup !== 'All' || selectedCountry || selectedLanguage) && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-main)]"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <List 
                height={Math.max(300, listDimensions.height - 200)}
                itemCount={filteredChannels.length} 
                itemSize={72} 
                width={listDimensions.width || 360} 
                className="custom-scrollbar" 
                itemData={{ channels: filteredChannels, activeChannel, epg: epgData, onSelect: setActiveChannel, onToggleFav: handleToggleFav }}
              >
                {ChannelRow}
              </List>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveTV;