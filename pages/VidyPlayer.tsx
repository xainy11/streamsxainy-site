import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { 
  ArrowLeft, Expand, ExternalLink, RotateCw, 
  Server, ChevronLeft, ChevronRight, AlertCircle, Tv, Film,
  Ghost, Volume2, Subtitles, Check, Clock,
  Maximize2, Minimize2, Keyboard, Sun, Moon, ListVideo, Zap, X,
  Star, Share2, Plus, Bookmark, Users, ChevronDown, Play, RotateCcw
} from 'lucide-react';
import { DirectVideoPlayer, isDirectPlayableStream } from '../components/DirectVideoPlayer';
import { getDetails, getSeasonDetails, getRecommendations } from '../services/tmdb';
import { searchAnimeByTitle, getAnimeById, mapAniListToTMDBDetail } from '../services/anilist';
import { getProgressForId, getTheme, saveProgress, addToWatchlist, removeFromWatchlist, isInWatchlist, removeFromProgress, getAutoplayNext, getDefaultServer } from '../services/storage';
import { getStreams, getEpisodeStreams } from '../services/addonService';
import { PROVIDERS, ANIME_PROVIDERS, ProviderId, AnimeProviderId, getAvailableProviders, hasFebboxAddon, isProviderAvailable, getHealthBook, bumpProviderHealth, providersByHealth, healthDotClass } from '../services/streamProviders';
import { fetchSubtitles, cueIndexAt, SUBTITLE_LANGUAGES, SubtitleTrack } from '../services/subtitles';
import { fetchScraperStreams, ScraperEmbed } from '../services/scraperStreams';
import { MediaType, TMDBResult, Stream } from '../types';
import { TMDB_POSTER_BASE, TMDB_IMAGE_BASE, TMDB_PROFILE_BASE, TMDB_BACKDROP_W1280 } from '../constants';
import { pauseMusicForVideo, resumeMusicAfterVideo } from '../services/musicAutoPause';
import { emitPlaybackNotice } from '../services/playbackNotice';
import { WatchPartyPanel } from '../components/WatchPartyPanel';

const getThemeHex = () => {
  const colors: Record<string, string> = {
    purple: '9333ea',
    red: 'dc2626',
    blue: '2563eb',
    green: '16a34a',
    orange: 'ea580c',
  };
  return colors[getTheme()] || '9333ea';
};

const safeStorageGet = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};

const safeStorageSet = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch {}
};

const formatResumeTime = (secs: number): string => {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
};

export const VidyPlayer: React.FC = () => {
  const { mediaType: mediaTypeParam, id: idParam, season: seasonParam, episode: episodeParam } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const basePrefix = location.pathname.startsWith('/app') ? '/app' : '';
  const playerRef = useRef<HTMLIFrameElement>(null);
  const directFullscreenRef = useRef<(() => void) | null>(null);
  const loadingTimeout = useRef<number | undefined>(undefined);
  const lastSavedTime = useRef(0);
  const failoverAttempts = useRef(0);

  const mediaType = mediaTypeParam === MediaType.TV ? MediaType.TV : MediaType.MOVIE;
  const mediaScope = mediaType === MediaType.TV ? 'tv' : 'movie';
  const isEpisode = mediaType === MediaType.TV;
  const id = Number(idParam);
  const season = Math.max(1, Number(seasonParam) || 1);
  const episode = Math.max(1, Number(episodeParam) || 1);
  const anilistIdParam = Number(searchParams.get('anilistId')) || undefined;

  const providerStorageKey = `vidy:provider:${mediaType}:${id}`;
  const initialServer = searchParams.get('server') as ProviderId;
  const [addonVersion, setAddonVersion] = useState(0);
  const [isWatchPartyOpen, setIsWatchPartyOpen] = useState(false);
  const [watchPartyActive, setWatchPartyActive] = useState(false);
  const [watchPartyCount, setWatchPartyCount] = useState(0);
  useEffect(() => {
    const syncAddons = () => setAddonVersion(v => v + 1);
    window.addEventListener('xainy:settings-changed', syncAddons);
    window.addEventListener('storage', syncAddons);
    return () => {
      window.removeEventListener('xainy:settings-changed', syncAddons);
      window.removeEventListener('storage', syncAddons);
    };
  }, []);

  useEffect(() => {
    pauseMusicForVideo();
  }, [mediaTypeParam, idParam, seasonParam, episodeParam]);

  useEffect(() => {
    return () => {
      resumeMusicAfterVideo();
    };
  }, []);

  const availableProviders = useMemo(() => {
    void addonVersion;
    return getAvailableProviders();
  }, [addonVersion]);
  const febboxEnabled = useMemo(() => {
    void addonVersion;
    return hasFebboxAddon();
  }, [addonVersion]);

  const [providerHealthVersion, setProviderHealthVersion] = useState(0);
  const [provider, setProviderState] = useState<ProviderId>(() => {
    const allowed = getAvailableProviders();
    if (isProviderAvailable(initialServer)) return initialServer;
    const saved = safeStorageGet(providerStorageKey);
    if (isProviderAvailable(saved)) {
      // Honor the remembered choice unless that mirror has a proven bad record
      const key = `${mediaScope}:${saved}`;
      const e = getHealthBook()[key];
      if (!e || e.fail <= e.ok + 1) return saved;
    }
    const configuredDefault = getDefaultServer();
    if (isProviderAvailable(configuredDefault)) {
      const key = `${mediaScope}:${configuredDefault}`;
      const e = getHealthBook()[key];
      if (!e || e.fail <= e.ok + 1) return configuredDefault;
    }
    const best = providersByHealth(allowed, mediaScope)[0];
    return best.id;
  });

  useEffect(() => {
    if (!febboxEnabled && provider === 'direct') {
      const fallback = availableProviders[0]?.id || 'ishowstream';
      setProviderState(fallback);
    }
  }, [febboxEnabled, provider, availableProviders]);
  const [animeProvider, setAnimeProvider] = useState<AnimeProviderId>(() => {
    const saved = safeStorageGet('vidy:anime-provider');
    return ANIME_PROVIDERS.some(p => p.id === saved) ? (saved as AnimeProviderId) : 'aniembed';
  });
  const [animeLang, setAnimeLang] = useState<'sub' | 'dub'>(() => {
    const saved = safeStorageGet('vidy:anime-lang');
    return saved === 'dub' ? 'dub' : 'sub';
  });
  const [retryKey, setRetryKey] = useState(0);
  const [directStreamIndex, setDirectStreamIndex] = useState(0);
  const [fiveTvEmbedIndex, setFiveTvEmbedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [hasTimedOut, setHasTimedOut] = useState(false);
  const [isTheaterMode, setIsTheaterMode] = useState<boolean>(false);
  const [isLightsDimmed, setIsLightsDimmed] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState<boolean>(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isWatchlisted, setIsWatchlisted] = useState<boolean>(false);

  // Overlay subtitles (Synced via provider timeupdate postMessages)
  const [subsOn, setSubsOn] = useState<boolean>(() => safeStorageGet('vidy:subs-on') !== '0');
  const [subLang, setSubLang] = useState<string>(() => safeStorageGet('vidy:sub-lang') || 'en');
  const subOffsetKey = `vidy:sub-off:${mediaType}:${id}:${isEpisode ? `${season}x${episode}` : 'movie'}`;
  const [subOffset, setSubOffset] = useState<number>(() => {
    const v = parseFloat(safeStorageGet(subOffsetKey) || '0');
    return Number.isFinite(v) ? v : 0;
  });
  const [videoTime, setVideoTime] = useState<number>(0);
  const lastTimePush = useRef(0);

  const toastTimerRef = useRef<number | null>(null);
  const confirmedPlaybackFor = useRef<string>('');

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2500);
  }, []);

  // Query Details from TMDB
  const detailsQuery = useQuery({
    queryKey: ['details', id, mediaType],
    queryFn: () => getDetails(id, mediaType),
    enabled: Number.isSafeInteger(id) && id > 0,
    retry: 1,
    staleTime: 1000 * 60 * 30,
  });

  // Query AniList details if anilistId is present or if this is an anime
  const queryAnilistId = anilistIdParam || (detailsQuery.isError && mediaType === MediaType.TV ? id : undefined);
  const aniListQuery = useQuery({
    queryKey: ['anilist-detail-player', queryAnilistId],
    queryFn: () => getAnimeById(queryAnilistId!),
    enabled: !!queryAnilistId,
    staleTime: 1000 * 60 * 60,
  });

  const aniListConverted = useMemo(() => {
    if (!aniListQuery.data) return null;
    return mapAniListToTMDBDetail(aniListQuery.data);
  }, [aniListQuery.data]);

  const details = detailsQuery.data || aniListConverted;
  const imdbId: string | undefined = (details as any)?.external_ids?.imdb_id || (details as any)?.imdb_id || undefined;

  // Query Recommendations for "You May Also Like" below player
  const recommendationsQuery = useQuery({
    queryKey: ['player-recommendations', id, mediaType],
    queryFn: () => getRecommendations(id, mediaType),
    enabled: Number.isSafeInteger(id) && id > 0,
    staleTime: 1000 * 60 * 60,
  });

  // Detect whether this is an Anime title
  const isAnimeDetected = useMemo(() => {
    if (anilistIdParam || aniListConverted) return true;
    if (!details) return false;
    const isAnimation = Array.isArray(details.genres) && details.genres.some(g => g.id === 16 || g.name?.toLowerCase() === 'animation');
    const isJapanese = details.original_language === 'ja' || (details as any).origin_country?.includes('JP');
    return Boolean(isAnimation && isJapanese);
  }, [anilistIdParam, aniListConverted, details]);

  // Overlay subtitle track (movies + TV only; anime embeds carry their own subs)
  const subsQuery = useQuery<SubtitleTrack | null>({
    queryKey: ['overlay-subs', imdbId, isEpisode ? season : 0, isEpisode ? episode : 0, subLang],
    queryFn: () => fetchSubtitles({
      imdbId,
      season: isEpisode ? season : undefined,
      episode: isEpisode ? episode : undefined,
      lang: subLang,
      title: details?.title || details?.name || '',
    }),
    enabled: Boolean(imdbId) && !isAnimeDetected && subsOn,
    staleTime: 1000 * 60 * 30,
    retry: 0,
  });
  const subTrack = subsQuery.data || null;

  // Reload persisted sync offset when the episode/title changes
  useEffect(() => {
    const v = parseFloat(safeStorageGet(subOffsetKey) || '0');
    setSubOffset(Number.isFinite(v) ? v : 0);
    setVideoTime(0);
  }, [subOffsetKey]);

  const activeCue = useMemo(() => {
    if (!subsOn || !subTrack?.cues?.length) return null;
    const idx = cueIndexAt(subTrack.cues, videoTime + subOffset);
    return idx >= 0 ? subTrack.cues[idx] : null;
  }, [subsOn, subTrack, videoTime, subOffset]);

  // Lookup AniList ID automatically if missing for an anime title
  const anilistLookupQuery = useQuery({
    queryKey: ['anilist-id-lookup', id, details?.title || details?.name],
    queryFn: () => searchAnimeByTitle(details?.title || details?.name || ''),
    enabled: !anilistIdParam && isAnimeDetected && !!(details?.title || details?.name),
    staleTime: 1000 * 60 * 60,
  });

  const effectiveAnilistId = anilistIdParam || aniListConverted?.id || anilistLookupQuery.data || (isAnimeDetected ? id : undefined);
  const isAnime = Boolean(anilistIdParam || isAnimeDetected || aniListConverted);

  const isEgyDeadMode = provider === 'egydead' && !isAnime;
  const is5tvMode = provider === '5tv' && !isAnime;
  const isDirectMode = ((provider === 'direct' && febboxEnabled) || provider === 'egydead' || provider === '5tv') && !isAnime;
  const directStreamsQuery = useQuery({
    queryKey: ['direct-streams', imdbId, isEpisode ? `${season}x${episode}` : 'movie'],
    queryFn: () => isEpisode
      ? getEpisodeStreams(imdbId!, season, episode, { timeoutMs: 25000 })
      : getStreams(MediaType.MOVIE, imdbId!, { timeoutMs: 25000 }),
    enabled: provider === 'direct' && febboxEnabled && !isAnime && Boolean(imdbId),
    staleTime: 1000 * 60 * 5,
    retry: 0,
  });
  const addonDirectStreams = useMemo(
    () => (directStreamsQuery.data?.streams || []).filter(isDirectPlayableStream),
    [directStreamsQuery.data]
  );

  // EgyDead scraper provider: resolves HLS streams via /api/egydead
  const egyTitle = details?.title || details?.name || '';
  const egyYear = (() => {
    const d = details?.release_date || details?.first_air_date || '';
    return d ? parseInt(d, 10) || null : null;
  })();
  const egydeadQuery = useQuery<{ streams?: Stream[] }>({
    queryKey: ['egydead-streams', id, mediaType, isEpisode ? `${season}x${episode}` : 'movie'],
    queryFn: () => fetchScraperStreams('egydead', {
      type: mediaType, title: egyTitle, year: egyYear, tmdb: id,
      season: isEpisode ? season : undefined, episode: isEpisode ? episode : undefined,
    }),
    enabled: isEgyDeadMode && !!egyTitle,
    staleTime: 1000 * 60 * 10,
    retry: 0,
  });
  const egyDirectStreams = useMemo(
    () => ((egydeadQuery.data?.streams || []) as Stream[]).filter(isDirectPlayableStream),
    [egydeadQuery.data]
  );

  // 5TV scraper provider: resolves direct MP4 streams or embed mirrors via /api/5tv
  const fiveTvQuery = useQuery<{ streams?: Stream[]; embeds?: ScraperEmbed[] }>({
    queryKey: ['5tv-streams', id, mediaType, isEpisode ? `${season}x${episode}` : 'movie'],
    queryFn: () => fetchScraperStreams('5tv', {
      type: mediaType, title: egyTitle, year: egyYear, tmdb: id,
      season: isEpisode ? season : undefined, episode: isEpisode ? episode : undefined,
    }),
    enabled: is5tvMode && !!egyTitle,
    staleTime: 1000 * 60 * 10,
    retry: 0,
  });
  const fiveTvDirectStreams = useMemo(
    () => ((fiveTvQuery.data?.streams || []) as Stream[]).filter(isDirectPlayableStream),
    [fiveTvQuery.data]
  );
  const fiveTvEmbeds = useMemo(
    () => (fiveTvQuery.data?.embeds || []).filter((e) => Boolean(e?.embedUrl)),
    [fiveTvQuery.data]
  );

  const playableDirectStreams = isEgyDeadMode ? egyDirectStreams : is5tvMode ? fiveTvDirectStreams : addonDirectStreams;
  const directStream = playableDirectStreams[directStreamIndex];
  const activeFiveTvEmbed = is5tvMode ? fiveTvEmbeds[fiveTvEmbedIndex] : undefined;
  const is5tvEmbedMode = is5tvMode && playableDirectStreams.length === 0 && Boolean(activeFiveTvEmbed?.embedUrl);
  const isDirectPlayback = isDirectMode && Boolean(directStream?.url);
  const isDirectVideoActive = isDirectMode && (!is5tvMode || playableDirectStreams.length > 0);
  const isScraperFetching = (isEgyDeadMode && egydeadQuery.isFetching) || (is5tvMode && fiveTvQuery.isFetching);

  // Latest scraper query — read inside the loading-timeout callback so a slow
  // resolve isn't killed mid-flight before failing over or loading.
  const scraperQueryRef = useRef<{ isFetching: boolean; isFetched: boolean; isError: boolean } | null>(null);
  scraperQueryRef.current = isEgyDeadMode ? egydeadQuery : is5tvMode ? fiveTvQuery : null;

  useEffect(() => {
    setDirectStreamIndex(0);
    setFiveTvEmbedIndex(0);
  }, [provider, imdbId, isEpisode ? `${season}x${episode}` : 'movie', retryKey]);

  useEffect(() => {
    if (playableDirectStreams.length > 0 && directStreamIndex >= playableDirectStreams.length) {
      setDirectStreamIndex(0);
    }
  }, [playableDirectStreams.length, directStreamIndex]);

  useEffect(() => {
    if (fiveTvEmbeds.length > 0 && fiveTvEmbedIndex >= fiveTvEmbeds.length) {
      setFiveTvEmbedIndex(0);
    }
  }, [fiveTvEmbeds.length, fiveTvEmbedIndex]);

  // Sync watchlist status
  useEffect(() => {
    if (details) {
      setIsWatchlisted(isInWatchlist(details.id));
    }
  }, [details?.id]);

  const toggleWatchlist = () => {
    if (!details) return;
    if (isWatchlisted) {
      removeFromWatchlist(details.id);
      setIsWatchlisted(false);
      showToast('Removed from Watchlist');
    } else {
      addToWatchlist(details);
      setIsWatchlisted(true);
      showToast('Added to Watchlist');
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast('Player link copied to clipboard!');
    } catch {
      showToast('Could not copy link to clipboard');
    }
  };

  // Query Season Details for TV episodes navigation
  const seasonQuery = useQuery({
    queryKey: ['season', id, season],
    queryFn: () => getSeasonDetails(id, season),
    enabled: isEpisode && Number.isSafeInteger(id) && id > 0 && !aniListConverted,
    staleTime: 1000 * 60 * 30,
  });

  // Extract available seasons (filtering out specials season 0 if desired)
  const availableSeasons = useMemo(() => {
    if (!details?.seasons) return [];
    return details.seasons.filter(s => s.season_number > 0);
  }, [details?.seasons]);

  const totalEpisodesInSeason = useMemo(() => {
    if (details?.season_detail_fallback?.episodes) {
      return details.season_detail_fallback.episodes.length;
    }
    if (seasonQuery.data?.episodes && seasonQuery.data.episodes.length > 0) {
      return seasonQuery.data.episodes.length;
    }
    const seasonsList = (details as any)?.seasons;
    if (Array.isArray(seasonsList)) {
      const match = seasonsList.find((s: any) => s.season_number === season);
      if (match?.episode_count) return match.episode_count;
    }
    return details?.number_of_episodes || 24;
  }, [seasonQuery.data, details, season]);

  const title = details?.title || details?.name || 'Now playing';
  const poster = details?.poster_path 
    ? (details.poster_path.startsWith('http') ? details.poster_path : `${TMDB_POSTER_BASE}${details.poster_path}`) 
    : undefined;
  const backdrop = details?.backdrop_path ? `${TMDB_BACKDROP_W1280}${details.backdrop_path}` : undefined;

  const currentProviderName = PROVIDERS.find(p => p.id === provider)?.name || provider;
  const currentAnimeProvider = ANIME_PROVIDERS.find(p => p.id === animeProvider);

  // Providers sorted by observed health — failover walks this order so proven
  // dead mirrors get skipped instead of tried in fixed sequence.
  const movieProviderOrder = useMemo(() => {
    void providerHealthVersion;
    return providersByHealth(availableProviders, mediaScope);
  }, [providerHealthVersion, availableProviders, mediaScope]);

  const animeProviderOrder = useMemo(() => {
    void providerHealthVersion;
    return providersByHealth(ANIME_PROVIDERS, 'anime');
  }, [providerHealthVersion]);

  const healthBook = useMemo(() => {
    void providerHealthVersion;
    return getHealthBook();
  }, [providerHealthVersion]);

  const healthDot = (key: string) => healthDotClass(healthBook, key);
  const animeServerName = currentAnimeProvider
    ? `${currentAnimeProvider.name} (S${currentAnimeProvider.server})`
    : animeProvider;

  const isEpisodeUpcoming = useMemo(() => {
    if (!details) return false;
    const showStatus = (details.status || '').toLowerCase();
    if (showStatus === 'not_yet_released' || showStatus === 'upcoming' || showStatus === 'planned') {
      return true;
    }
    const fallbackEps = details.season_detail_fallback?.episodes;
    if (fallbackEps && fallbackEps.length > 0) {
      const match = fallbackEps.find(e => e.episode_number === episode);
      if (match?.is_upcoming) return true;
    }
    const seasonEps = seasonQuery.data?.episodes;
    if (seasonEps && seasonEps.length > 0) {
      const match = seasonEps.find(e => e.episode_number === episode);
      if (match?.is_upcoming) return true;
      if (match?.air_date) {
        const air = new Date(match.air_date).getTime();
        if (!isNaN(air) && air > Date.now()) return true;
      }
    }
    return false;
  }, [details, episode, seasonQuery.data]);

  const savedProgress = Number.isSafeInteger(id) ? getProgressForId(id) : undefined;
  const progressMatchesSelection = isAnime
    ? savedProgress?.episode === episode
    : !isEpisode || (savedProgress?.season === season && savedProgress?.episode === episode);
  const progress = progressMatchesSelection ? savedProgress?.currentTime : undefined;

  // Resume position SNAPSHOT for embed URLs. Must not track live savedProgress —
  // saveProgress writes every ~5s and each write would change `progress`, which
  // changes embedUrl, which reloads the iframe → infinite reload loop on any
  // provider that puts the resume timestamp in its URL (vidy.st, ishowstream,
  // vidsrc.sh, aniembed). This state only updates when the selection changes.
  const [resumeTime, setResumeTime] = useState<number | undefined>(() => {
    const sp = Number.isSafeInteger(id) ? getProgressForId(id) : undefined;
    const matches = isAnime
      ? sp?.episode === episode
      : !isEpisode || (sp?.season === season && sp?.episode === episode);
    return matches ? sp?.currentTime : undefined;
  });
  const resumeKeyRef = useRef('');
  useEffect(() => {
    const key = `${mediaType}:${id}:${season}:${episode}`;
    if (resumeKeyRef.current === key) return;
    resumeKeyRef.current = key;
    const sp = Number.isSafeInteger(id) ? getProgressForId(id) : undefined;
    const matches = isAnime
      ? sp?.episode === episode
      : !isEpisode || (sp?.season === season && sp?.episode === episode);
    setResumeTime(matches ? sp?.currentTime : undefined);
  }, [mediaType, id, season, episode, isAnime, isEpisode]);

  const themeHex = getThemeHex();
  const externalId = details?.external_ids?.imdb_id || id;

  const vidyParams = new URLSearchParams({ color: themeHex, autoplay: 'true' });
  if (resumeTime && resumeTime > 0) vidyParams.set('progress', String(Math.floor(resumeTime)));
  if (isEpisode || isAnime) {
    vidyParams.set('nextEpisode', 'true');
    vidyParams.set('episodeSelector', 'true');
    vidyParams.set('autoplayNextEpisode', 'true');
  }

  const vidLinkParams = new URLSearchParams({
    primaryColor: themeHex,
    secondaryColor: '18181b',
    autoplay: 'true',
  });

  // Embed URL generation:
  // For ANIME: Server 1 (AniEmbed), Server 2 (MegaVid), Server 3 (Vidly Pro), Server 4 (Anixo), Server 5 (iShowStream)
  // For MOVIES / TV: iShowStream (Fastest), Vidy Prime, Vidly Pro, VidLink Pro, Videasy HD, etc.
  const embedUrl = useMemo(() => {
    if (isAnime) {
      if (animeProvider === 'megavid' && effectiveAnilistId) {
        return `https://megavid.buzz/ani/${effectiveAnilistId}/${episode}/${animeLang}`;
      }
      if (animeProvider === 'vidly' && effectiveAnilistId) {
        return `https://vidly.pro/anime/${effectiveAnilistId}/${episode}/${animeLang}?player=custom`;
      }
      if (animeProvider === 'anixo' && effectiveAnilistId) {
        return `https://anixo.buzz/embed/ani/${effectiveAnilistId}/${episode}?track=${animeLang}&player=custom`;
      }
      if (animeProvider === 'ishowstream') {
        const ishowParams = new URLSearchParams({
          branding: 'xainy',
          loading: '3',
          subtitle: animeLang === 'dub' ? 'English' : 'Japanese',
        });
        if (themeHex) ishowParams.set('color', themeHex);
        if (resumeTime && resumeTime > 0) ishowParams.set('progress', String(Math.floor(resumeTime)));
        return isEpisode
          ? `https://ishowstream.cc/embed/tv/${id}/${season}/${episode}?${ishowParams.toString()}`
          : `https://ishowstream.cc/embed/movie/${id}?${ishowParams.toString()}`;
      }
      if (effectiveAnilistId) {
        const tParam = resumeTime && resumeTime > 0 ? `&t=${Math.floor(resumeTime)}` : '';
        return `https://aniembed.se/e/${effectiveAnilistId}/${episode}?lang=${animeLang}&autoplay=1${tParam}`;
      }
    }

    switch (provider) {
      case 'ishowstream': {
        const ishowParams = new URLSearchParams({
          branding: 'xainy',
          loading: '3',
          subtitle: 'English',
        });
        if (themeHex) ishowParams.set('color', themeHex);
        if (resumeTime && resumeTime > 0) ishowParams.set('progress', String(Math.floor(resumeTime)));
        return isEpisode
          ? `https://ishowstream.cc/embed/tv/${id}/${season}/${episode}?${ishowParams.toString()}`
          : `https://ishowstream.cc/embed/movie/${id}?${ishowParams.toString()}`;
      }
      case 'vidapi':
        return isEpisode
          ? `https://vidapi.xyz/embed/tv/${id}/${season}/${episode}`
          : `https://vidapi.xyz/embed/movie/${id}`;
      case 'vidy':
        return isEpisode
          ? `https://vidy.st/tv/${id}/${season}/${episode}?${vidyParams.toString()}`
          : `https://vidy.st/movie/${id}?${vidyParams.toString()}`;
      case 'vidlypro':
        return isEpisode
          ? `https://vidly.pro/tv/${id}/${season}/${episode}?player=custom&autoplay=true`
          : `https://vidly.pro/movie/${id}?player=custom&autoplay=true`;
      case 'vidsrc-wtf':
        return isEpisode
          ? `https://vidsrc.wtf/api/1/tv/?id=${id}&s=${season}&e=${episode}`
          : `https://vidsrc.wtf/api/1/movie/?id=${id}`;
      case 'vidsrc-sh': {
        const vidsrcParams = new URLSearchParams({ autoplay: '1' });
        if (resumeTime && resumeTime > 0) vidsrcParams.set('startAt', String(Math.floor(resumeTime)));
        if (isEpisode) vidsrcParams.set('autonext', '1');
        return isEpisode
          ? `https://vidsrc.sh/embed/tv/${externalId}/${season}/${episode}?${vidsrcParams.toString()}`
          : `https://vidsrc.sh/embed/movie/${externalId}?${vidsrcParams.toString()}`;
      }
      case 'videasy-xyz':
        return isEpisode
          ? `https://videasy.xyz/embed/tv/${id}/${season}/${episode}`
          : `https://videasy.xyz/embed/movie/${id}`;
      case 'cinemaos': {
        const cinemaParams = new URLSearchParams({ theme: themeHex });
        if (resumeTime && resumeTime > 0) cinemaParams.set('progress', String(Math.floor(resumeTime)));
        return isEpisode
          ? `https://cinemaos.tech/player/${id}/${season}/${episode}?${cinemaParams.toString()}`
          : `https://cinemaos.tech/player/${id}?${cinemaParams.toString()}`;
      }
      case 'vidlink':
        return isEpisode
          ? `https://vidlink.pro/tv/${id}/${season}/${episode}?${vidLinkParams.toString()}&nextbutton=true`
          : `https://vidlink.pro/movie/${id}?${vidLinkParams.toString()}`;
      case 'vidfastpro':
        return isEpisode
          ? `https://vidfast.pro/tv/${id}/${season}/${episode}?autoPlay=true`
          : `https://vidfast.pro/movie/${id}`;
      case 'vidsrc-to':
        return isEpisode
          ? `https://vidsrc.to/embed/tv/${id}/${season}/${episode}`
          : `https://vidsrc.to/embed/movie/${id}`;
      case 'vidsrc-me':
        return isEpisode
          ? `https://vidsrc.me/embed/tv/${id}/${season}/${episode}`
          : `https://vidsrc.me/embed/movie/${id}`;
      case '2embed':
        return isEpisode
          ? `https://www.2embed.cc/embedtv/${externalId}/${season}/${episode}`
          : `https://www.2embed.cc/embed/${externalId}`;
      case 'multiembed': {
        const mmParams = new URLSearchParams({ video_id: String(externalId), tmdb: '1' });
        if (isEpisode) { mmParams.set('s', String(season)); mmParams.set('e', String(episode)); }
        return `https://multiembed.mov/?${mmParams.toString()}`;
      }
      case 'direct':
      case 'egydead':
        return '';
      case '5tv':
        return is5tvEmbedMode ? (activeFiveTvEmbed?.embedUrl || '') : '';
      default: {
        const ishowParams = new URLSearchParams({
          branding: 'xainy',
          loading: '3',
          subtitle: 'English',
        });
        if (themeHex) ishowParams.set('color', themeHex);
        if (resumeTime && resumeTime > 0) ishowParams.set('progress', String(Math.floor(resumeTime)));
        return isEpisode
          ? `https://ishowstream.cc/embed/tv/${id}/${season}/${episode}?${ishowParams.toString()}`
          : `https://ishowstream.cc/embed/movie/${id}?${ishowParams.toString()}`;
      }
    }
  }, [provider, animeProvider, animeLang, isEpisode, isAnime, id, externalId, season, episode, effectiveAnilistId, resumeTime, themeHex, is5tvEmbedMode, activeFiveTvEmbed?.embedUrl]);

  const externalUrl = isDirectVideoActive ? directStream?.url : embedUrl;

  const advanceStreamServer = useCallback((manual = false, message?: string, persistChoice = true) => {
    if (isAnime) {
      const order = animeProviderOrder;
      const idx = order.findIndex(p => p.id === animeProvider);
      const next = order[(idx + 1) % order.length];
      setAnimeProvider(next.id);
      if (persistChoice) safeStorageSet('vidy:anime-provider', next.id);
      const msg = message || (manual ? `Switched to ${next.name}` : `Stream timed out — trying ${next.name}`);
      showToast(msg);
      if (!manual) emitPlaybackNotice(msg, 'warning');
    } else {
      const order = movieProviderOrder;
      const idx = order.findIndex(p => p.id === provider);
      const next = order[(idx + 1) % order.length];
      setProviderState(next.id);
      if (persistChoice) safeStorageSet(providerStorageKey, next.id);
      const msg = message || (manual ? `Switched to ${next.name}` : `Stream timed out — trying ${next.name}`);
      showToast(msg);
      if (!manual) emitPlaybackNotice(msg, 'warning');
    }
    if (manual) failoverAttempts.current = 0;
    setIsLoading(true);
    setHasTimedOut(false);
  }, [isAnime, animeProvider, provider, providerStorageKey, showToast, movieProviderOrder, animeProviderOrder]);

  // Keep a stable ref to the latest failover callback — the loading-timeout
  // effect must NOT depend on its identity, because provider-health bumps
  // recreate the provider order → new callback → effect re-runs → isLoading
  // flips back on → 12s later a working stream gets killed and cycled. That
  // was the infinite reload loop.
  const advanceStreamServerRef = useRef(advanceStreamServer);
  advanceStreamServerRef.current = advanceStreamServer;

  const handleSelectProvider = (p: (typeof PROVIDERS)[number]) => {
    failoverAttempts.current = 0;
    setProviderState(p.id);
    safeStorageSet(providerStorageKey, p.id);
    setIsLoading(true);
    showToast(`Switched to ${p.name}`);
  };

  const selectAnimeProvider = (id: AnimeProviderId) => {
    const meta = ANIME_PROVIDERS.find(p => p.id === id);
    failoverAttempts.current = 0;
    setAnimeProvider(id);
    safeStorageSet('vidy:anime-provider', id);
    setIsLoading(true);
    showToast(`Switched to ${meta?.name || id}${meta ? ` (Server ${meta.server})` : ''}`);
  };

  const selectAnimeLang = (lang: 'sub' | 'dub') => {
    failoverAttempts.current = 0;
    setAnimeLang(lang);
    safeStorageSet('vidy:anime-lang', lang);
    setIsLoading(true);
    showToast(lang === 'sub' ? 'Audio set to Subtitled (JP)' : 'Audio set to English Dub (EN)');
  };

  const failDirectAndFallback = (penalizeProvider = true, message = 'Direct streams unavailable — trying next server') => {
    if (penalizeProvider) {
      bumpProviderHealth(`${mediaScope}:${provider}`, 'fail');
      setProviderHealthVersion(v => v + 1);
    }
    advanceStreamServerRef.current(true, message, false);
  };

  const handleDirectPlaybackFailure = (reason: 'error' | 'timeout' | 'empty') => {
    if (reason === 'empty' || directStreamIndex + 1 >= playableDirectStreams.length) {
      failDirectAndFallback(
        reason !== 'empty',
        reason === 'empty' ? 'No playable direct streams — trying next server' : 'Direct streams unavailable — trying next server'
      );
      return;
    }
    const nextIndex = directStreamIndex + 1;
    setDirectStreamIndex(nextIndex);
    setIsLoading(true);
    setHasTimedOut(false);
    const label = reason === 'timeout' ? 'timed out' : 'failed';
    showToast(`Direct stream ${label} — trying ${nextIndex + 1}/${playableDirectStreams.length}`);
  };

  const handleDirectPlaybackFailureRef = useRef(handleDirectPlaybackFailure);
  handleDirectPlaybackFailureRef.current = handleDirectPlaybackFailure;

  // Loading safety timeout with automatic provider failover
  useEffect(() => {
    setIsLoading(true);
    setHasTimedOut(false);

    window.clearTimeout(loadingTimeout.current);
    const timeoutMs = isScraperFetching ? 45000 : isDirectVideoActive ? 30000 : 12000;
    loadingTimeout.current = window.setTimeout(() => {
      if (isScraperFetching || scraperQueryRef.current?.isFetching) {
        handleDirectPlaybackFailureRef.current('timeout');
        return;
      }
      if (isDirectVideoActive) {
        handleDirectPlaybackFailureRef.current('timeout');
        return;
      }
      if (is5tvMode && fiveTvEmbeds.length > 0 && fiveTvEmbedIndex + 1 < fiveTvEmbeds.length) {
        const nextEmbedIdx = fiveTvEmbedIndex + 1;
        setFiveTvEmbedIndex(nextEmbedIdx);
        showToast(`5TV mirror timed out — trying ${fiveTvEmbeds[nextEmbedIdx]?.host || `mirror ${nextEmbedIdx + 1}`}`);
        return;
      }
      const maxAttempts = isAnime ? ANIME_PROVIDERS.length - 1 : availableProviders.length - 1;
      const timedOutKey = isAnime ? `anime:${animeProvider}` : `${mediaScope}:${provider}`;
      bumpProviderHealth(timedOutKey, 'fail');
      setProviderHealthVersion(v => v + 1);
      if (failoverAttempts.current < maxAttempts) {
        failoverAttempts.current += 1;
        advanceStreamServerRef.current();
      } else {
        setHasTimedOut(true);
        setIsLoading(false);
      }
    }, timeoutMs);

    return () => window.clearTimeout(loadingTimeout.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, animeProvider, animeLang, season, episode, retryKey, isAnime, directStreamIndex, fiveTvEmbedIndex, isScraperFetching, is5tvEmbedMode]);

  // Handle postMessage playback events from providers
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      try {
        const rawData = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!rawData) return;

        let currentTime: number | undefined;
        let duration: number | undefined;

        if (rawData.type === 'PLAYER_BACK') {
          navigate(-1);
          return;
        }

        if (rawData.type === 'PLAYER_EVENT') {
          currentTime = rawData.data?.currentTime;
          duration = rawData.data?.duration;
        } else if (rawData.event === 'timeupdate') {
          currentTime = rawData.currentTime || rawData.time;
          duration = rawData.duration;
        }

        if (currentTime !== undefined && duration !== undefined && duration > 0) {
          // Feed overlay subtitle sync (throttled to ~4 updates/sec)
          const nowTs = Date.now();
          if (nowTs - lastTimePush.current > 250) {
            lastTimePush.current = nowTs;
            setVideoTime(currentTime);
          }
          // Real playback data arrived — this provider works. Reward it once.
          const healthKey = isAnime ? `anime:${animeProvider}` : `${mediaScope}:${provider}`;
          if (confirmedPlaybackFor.current !== healthKey) {
            confirmedPlaybackFor.current = healthKey;
            bumpProviderHealth(healthKey, 'ok');
            setProviderHealthVersion(v => v + 1);
          }
          const now = Date.now();
          if (now - lastSavedTime.current > 5000) {
            lastSavedTime.current = now;
            saveProgress({
              id,
              anilist_id: effectiveAnilistId,
              media_type: mediaType,
              title: details?.title || details?.name || '',
              poster_path: details?.poster_path || null,
              season: isEpisode && !isAnime ? season : undefined,
              episode: (isEpisode || isAnime) ? episode : undefined,
              currentTime,
              duration,
              progress: (currentTime / duration) * 100,
            });
          }
        }
      } catch {
        // Safe ignore
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [details, mediaType, isEpisode, isAnime, animeProvider, provider, season, episode, effectiveAnilistId]);

  // Direct mode has no iframe onLoad to clear the loading state — if the
  // configured addons return nothing browser-playable, move to the next
  // embed mirror instead of sitting on a black screen.
  useEffect(() => {
    if (!isDirectMode || !detailsQuery.isFetched) return;
    const scraperQuery = isEgyDeadMode ? egydeadQuery : is5tvMode ? fiveTvQuery : null;
    if (scraperQuery) {
      const settled = (scraperQuery.isFetched || scraperQuery.isError) && !scraperQuery.isFetching;
      const has5tvEmbeds = is5tvMode && fiveTvEmbeds.length > 0;
      if (settled && playableDirectStreams.length === 0 && !has5tvEmbeds) {
        handleDirectPlaybackFailureRef.current('empty');
      }
      return;
    }
    if (!imdbId || (directStreamsQuery.isFetched && !directStreamsQuery.isFetching && playableDirectStreams.length === 0)) {
      handleDirectPlaybackFailureRef.current('empty');
    }
  }, [
    isDirectMode,
    isEgyDeadMode,
    is5tvMode,
    detailsQuery.isFetched,
    imdbId,
    directStreamsQuery.isFetched,
    directStreamsQuery.isFetching,
    egydeadQuery.isFetched,
    egydeadQuery.isFetching,
    egydeadQuery.isError,
    fiveTvQuery.isFetched,
    fiveTvQuery.isFetching,
    fiveTvQuery.isError,
    playableDirectStreams.length,
    fiveTvEmbeds.length,
  ]);

  // Ensure item is tracked in Continue Watching upon starting playback
  useEffect(() => {
    if (details && id > 0) {
      saveProgress({
        id: details.id,
        anilist_id: effectiveAnilistId,
        media_type: mediaType,
        title: details.title || details.name || '',
        poster_path: details.poster_path || null,
        season: isEpisode && !isAnime ? season : undefined,
        episode: (isEpisode || isAnime) ? episode : undefined,
        currentTime: savedProgress?.currentTime || 30,
        progress: savedProgress?.progress || 10,
      });
    }
  }, [details?.id, effectiveAnilistId, season, episode]);

  const retryPlayer = () => {
    failoverAttempts.current = 0;
    setIsLoading(true);
    setHasTimedOut(false);
    setRetryKey(current => current + 1);
    if (isEgyDeadMode) void egydeadQuery.refetch();
    else if (is5tvMode) void fiveTvQuery.refetch();
    else if (provider === 'direct' && !isAnime) void directStreamsQuery.refetch();
    showToast('Reloading stream player...');
  };

  const handleStartOver = () => {
    removeFromProgress(id);
    setResumeTime(undefined);
    failoverAttempts.current = 0;
    setIsLoading(true);
    setHasTimedOut(false);
    setRetryKey(current => current + 1);
    showToast('Starting from the beginning');
  };

  const openFullscreen = () => {
    if (isDirectPlayback && directFullscreenRef.current) {
      directFullscreenRef.current();
      return;
    }
    const el = playerRef.current;
    if (el?.requestFullscreen) {
      void el.requestFullscreen().catch(() => {
        showToast('Fullscreen was blocked — use the player button inside the video.');
      });
    }
  };

  const handleEpisodeChange = (newEp: number, targetSeason: number = season) => {
    if (newEp < 1) return;
    failoverAttempts.current = 0;
    const params = new URLSearchParams();
    if (effectiveAnilistId) params.set('anilistId', String(effectiveAnilistId));
    if (!isAnime && provider) params.set('server', provider);
    const qs = params.toString() ? `?${params.toString()}` : '';
    if (isEpisode || isAnime) {
      navigate(`${basePrefix}/watch/tv/${id}/${targetSeason}/${newEp}${qs}`);
    } else {
      navigate(`${basePrefix}/watch/movie/${id}${qs}`);
    }
  };

  const handleSeasonChange = (newSeason: number) => {
    if (newSeason === season) return;
    handleEpisodeChange(1, newSeason);
  };

  const markDirectPlaybackOk = () => {
    const healthKey = `${mediaScope}:${provider}`;
    if (confirmedPlaybackFor.current !== healthKey) {
      confirmedPlaybackFor.current = healthKey;
      bumpProviderHealth(healthKey, 'ok');
      setProviderHealthVersion(v => v + 1);
    }
  };

  const selectDirectStreamIndex = (nextIndex: number) => {
    if (!playableDirectStreams.length) return;
    const count = playableDirectStreams.length;
    const idx = ((nextIndex % count) + count) % count;
    if (idx === directStreamIndex) return;
    setDirectStreamIndex(idx);
    setIsLoading(true);
    setHasTimedOut(false);
  };

  // Global Player Shortcuts: F (fullscreen), T (theater), L (lights), N (next), P (prev), R (reload), S (server)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showShortcutsModal) {
        e.preventDefault();
        setShowShortcutsModal(false);
        return;
      }
      const activeTag = document.activeElement?.tagName || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;

      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFullscreen();
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        setIsTheaterMode(prev => !prev);
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setIsLightsDimmed(prev => !prev);
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcutsModal(prev => !prev);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        retryPlayer();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        advanceStreamServer(true);
      } else if (e.key.toLowerCase() === 'n' && (isEpisode || isAnime)) {
        e.preventDefault();
        if (episode < totalEpisodesInSeason) handleEpisodeChange(episode + 1);
      } else if (e.key.toLowerCase() === 'p' && (isEpisode || isAnime)) {
        e.preventDefault();
        if (episode > 1) handleEpisodeChange(episode - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [episode, totalEpisodesInSeason, isEpisode, isAnime, isDirectPlayback, advanceStreamServer, showShortcutsModal]);

  const detailsUrl = isAnime && effectiveAnilistId 
    ? `${basePrefix}/tv/${id}?anilistId=${effectiveAnilistId}` 
    : `${basePrefix}/${mediaType}/${id}`;

  const isPlaybackVerified = confirmedPlaybackFor.current === (isAnime ? `anime:${animeProvider}` : `${mediaScope}:${provider}`);

  return (
    <main className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] flex flex-col font-sans selection:bg-[rgb(var(--primary-color))]/30 relative pb-24 lg:pb-8 transition-colors duration-300">
      
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2.5 bg-[var(--bg-elevated)]/95 border border-[var(--border-subtle)] text-[var(--text-main)] px-4 py-3 rounded-xl shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-5">
          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Top Header */}
      {!isTheaterMode && (
      <header className="border-b border-[var(--border-color)] bg-[var(--bg-elevated)]/95 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 sm:gap-4">
          
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 overflow-hidden">
            <button 
              type="button" 
              onClick={() => navigate(detailsUrl)} 
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] shrink-0 cursor-pointer" 
              aria-label="Back to details" 
              title="Back to details"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            {poster && (
              <img
                src={poster}
                alt=""
                referrerPolicy="no-referrer"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                className="w-8 h-11 rounded-lg object-cover hidden sm:block border border-[var(--border-color)] shadow shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <h1 className="font-bold text-sm sm:text-base text-[var(--text-main)] truncate">{title}</h1>
              <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-[var(--text-muted)] mt-0.5 min-w-0 overflow-hidden whitespace-nowrap tabular-nums">
                <span className="text-[rgb(var(--primary-color))] font-semibold shrink-0">
                  {isAnime ? (
                    <>
                      <span className="sm:hidden">Ep {episode} ({animeLang.toUpperCase()})</span>
                      <span className="hidden sm:inline">Episode {episode} ({animeLang.toUpperCase()})</span>
                    </>
                  ) : isEpisode ? (
                    <>
                      <span className="sm:hidden">S{season} · E{episode}</span>
                      <span className="hidden sm:inline">Season {season} · Episode {episode}</span>
                    </>
                  ) : 'Feature Film'}
                </span>
                <span className="shrink-0">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium min-w-0 truncate">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPlaybackVerified || isDirectPlayback ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                  <span className="truncate">{isAnime ? animeServerName : currentProviderName}</span>
                </span>
                {progress && progress > 30 && (
                  <span className="hidden md:inline-flex items-center gap-1.5 shrink-0">
                    <span>·</span>
                    <span className="text-sky-600 dark:text-sky-400 font-medium">Resume {formatResumeTime(progress)}</span>
                  </span>
                )}
                {details?.vote_average ? (
                  <span className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                      <Star className="w-3 h-3 fill-current" />
                      {details.vote_average.toFixed(1)}
                    </span>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Start Over — clears saved progress and reloads from 0:00 */}
            {progress && progress > 30 && (
              <button
                type="button"
                onClick={handleStartOver}
                className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] cursor-pointer"
                title="Start over from the beginning"
                aria-label="Start over"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            {/* Watchlist Toggle */}
            <button
              type="button"
              onClick={toggleWatchlist}
              className={`p-2 rounded-xl transition-colors border cursor-pointer ${
                isWatchlisted
                  ? 'bg-[rgb(var(--primary-color))]/20 text-[rgb(var(--primary-color))] border-[rgb(var(--primary-color))]/40'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
              }`}
              title={isWatchlisted ? 'In Watchlist' : 'Add to Watchlist'}
              aria-label={isWatchlisted ? 'In Watchlist' : 'Add to Watchlist'}
            >
              {isWatchlisted ? <Bookmark className="w-4 h-4 fill-current" /> : <Plus className="w-4 h-4" />}
            </button>

            {/* Share Link */}
            <button
              type="button"
              onClick={handleShare}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] cursor-pointer hidden sm:flex"
              title="Share Stream URL"
              aria-label="Share Stream URL"
            >
              <Share2 className="w-4 h-4" />
            </button>

            {/* Dim Lights Toggle */}
            <button
              type="button"
              onClick={() => setIsLightsDimmed(prev => !prev)}
              className={`p-2 rounded-xl transition-colors border cursor-pointer ${
                isLightsDimmed 
                  ? 'bg-amber-500/20 text-amber-400 border-amber-500/40' 
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
              }`}
              title="Dim Lights (L)"
              aria-label="Dim Lights"
            >
              {isLightsDimmed ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Theater Mode Toggle */}
            <button
              type="button"
              onClick={() => setIsTheaterMode(prev => !prev)}
              className={`p-2 rounded-xl transition-colors border hidden sm:flex cursor-pointer ${
                isTheaterMode 
                  ? 'bg-[rgb(var(--primary-color))]/20 text-[rgb(var(--primary-color))] border-[rgb(var(--primary-color))]/40' 
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
              }`}
              title="Theater Mode (T)"
              aria-label="Theater Mode"
            >
              {isTheaterMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {/* Watch Party */}
            <button
              type="button"
              onClick={() => setIsWatchPartyOpen(v => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                isWatchPartyOpen || watchPartyActive
                  ? 'bg-[rgb(var(--primary-color))]/15 text-[rgb(var(--primary-color))] border-[rgb(var(--primary-color))]/40'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
              }`}
              title="Watch Party"
              aria-label="Watch Party"
            >
              <Users className="w-4 h-4" />
              {watchPartyActive && watchPartyCount > 0 && (
                <span className="font-mono tabular-nums">{watchPartyCount}</span>
              )}
            </button>

            {/* Keyboard Shortcuts Dialog Trigger */}
            <button
              type="button"
              onClick={() => setShowShortcutsModal(true)}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] hidden md:flex cursor-pointer"
              title="Keyboard Shortcuts (?)"
              aria-label="Keyboard Shortcuts"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            {/* Reload Stream */}
            <button
              type="button"
              onClick={retryPlayer}
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] cursor-pointer"
              title="Reload player (R)"
              aria-label="Reload player"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            {/* Open in External Tab (only shown when URL exists) */}
            {externalUrl && (
              <a 
                href={externalUrl} 
                target="_blank" 
                rel="noreferrer" 
                className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] cursor-pointer" 
                aria-label="Open in new tab" 
                title="Open in new tab"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}

            {/* Fullscreen */}
            <button 
              type="button" 
              onClick={openFullscreen} 
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] transition-colors border border-[var(--border-color)] cursor-pointer" 
              aria-label="Fullscreen (F)" 
              title="Fullscreen (F)"
            >
              <Expand className="w-4 h-4" />
            </button>
          </div>

        </div>
      </header>
      )}

      {/* Dimmed Lights Overlay */}
      {isLightsDimmed && !isTheaterMode && (
        <div 
          onClick={() => setIsLightsDimmed(false)}
          className="fixed inset-0 bg-black/90 z-20 transition-opacity duration-500 cursor-pointer"
          title="Click to restore lights"
        />
      )}

      {/* Main Body — Video Stage comes first so playback is immediately above the fold on mobile & desktop */}
      <div className={`flex-1 w-full ${isTheaterMode ? 'max-w-none px-2 sm:px-6' : 'max-w-[1440px] px-3 sm:px-6'} mx-auto py-3 sm:py-4 flex flex-col space-y-4 transition-all duration-300`}>
        
        {/* The Video Iframe Viewport Container or Unreleased Episode Notice */}
        {isEpisodeUpcoming ? (
          <div className="relative w-full aspect-video bg-[#111115] rounded-2xl overflow-hidden ring-1 ring-amber-500/30 shadow-2xl flex flex-col items-center justify-center p-6 text-center">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center mb-4 text-amber-400 shadow-inner">
              <Clock className="w-8 h-8" />
            </div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400 font-mono mb-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/25">
              Episode Not Yet Released
            </span>
            <h3 className="text-xl sm:text-2xl font-black text-white max-w-lg mb-2">
              {title} {isEpisode || isAnime ? `– Episode ${episode}` : ''}
            </h3>
            <p className="text-xs sm:text-sm text-white/60 max-w-md mb-6 leading-relaxed">
              This episode has not yet aired on television or broadcast services. Please check back when it officially premieres.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {episode > 1 && (
                <button
                  type="button"
                  onClick={() => handleEpisodeChange(episode - 1)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-all border border-white/10 cursor-pointer"
                >
                  Watch Episode {episode - 1}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate(detailsUrl)}
                className="px-5 py-2 rounded-xl bg-[rgb(var(--primary-color))] text-white text-xs font-bold transition-all hover:brightness-110 shadow-lg cursor-pointer"
              >
                Back to Show Details
              </button>
            </div>
          </div>
        ) : (
          <div className="relative w-full group/cinema">
            {/* Ambient Reactive Cinema Glow */}
            <div className="absolute -inset-2 sm:-inset-4 bg-gradient-to-r from-[rgb(var(--primary-color))]/20 via-pink-500/10 to-blue-500/20 blur-3xl opacity-50 group-hover/cinema:opacity-75 transition-opacity duration-700 pointer-events-none rounded-3xl" />
            {backdrop && (
              <div className="absolute -inset-2 sm:-inset-4 overflow-hidden rounded-3xl opacity-25 pointer-events-none">
                <img
                  src={backdrop}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  className="w-full h-full object-cover blur-2xl scale-125"
                  loading="lazy"
                />
              </div>
            )}

            <div className={`relative w-full ${isTheaterMode ? 'aspect-[21/9] min-h-[480px] max-h-[84vh]' : 'min-h-[250px] sm:min-h-0 aspect-video max-h-[75vh]'} bg-black rounded-2xl ${isDirectVideoActive ? 'overflow-visible' : 'overflow-hidden'} ring-1 ring-white/15 shadow-2xl z-30 transition-all duration-300`}>
              {isDirectVideoActive ? (
                directStream?.url ? (
                  <DirectVideoPlayer
                    streams={playableDirectStreams}
                    activeStreamIndex={directStreamIndex}
                    onSelectStreamIndex={selectDirectStreamIndex}
                    onStreamHealthy={markDirectPlaybackOk}
                    onStreamFailure={(reason) => handleDirectPlaybackFailure(reason)}
                    onSwitchToEmbedFallback={() => advanceStreamServer(true, 'Switched to mirror embed server')}
                    fallbackButtonLabel="Try Mirror Embed"
                    onLoaded={() => {
                      window.clearTimeout(loadingTimeout.current);
                      setIsLoading(false);
                      setHasTimedOut(false);
                      markDirectPlaybackOk();
                    }}
                    onProgressSave={(ct, dur) => {
                      saveProgress({
                        id,
                        anilist_id: effectiveAnilistId,
                        media_type: mediaType,
                        title: details?.title || details?.name || '',
                        poster_path: details?.poster_path || null,
                        season: isEpisode && !isAnime ? season : undefined,
                        episode: isEpisode || isAnime ? episode : undefined,
                        currentTime: ct,
                        duration: dur,
                        progress: (ct / dur) * 100,
                      });
                    }}
                    resumeTime={resumeTime}
                    title={title}
                    subtitleLabel={isEpisode ? `S${season} · E${episode}` : undefined}
                    poster={backdrop}
                    imdbId={imdbId}
                    season={isEpisode ? season : undefined}
                    episode={isEpisode ? episode : undefined}
                    isAnime={isAnimeDetected}
                    hasNextEpisode={isEpisode && episode < totalEpisodesInSeason}
                    autoplayNext={getAutoplayNext()}
                    onNextEpisode={() => handleEpisodeChange(episode + 1)}
                    stageClassName="h-full w-full"
                    retryNonce={retryKey}
                    disableGlobalFullscreenKey
                    fullscreenTriggerRef={directFullscreenRef}
                  />
                ) : null
              ) : embedUrl ? (
                <iframe
                  key={`${isAnime ? animeProvider : provider}_${retryKey}_${season}_${episode}_${animeLang}_${fiveTvEmbedIndex}`}
                  ref={playerRef}
                  src={embedUrl}
                  title={`${title} player`}
                  className="absolute inset-0 w-full h-full border-0"
                  allow="encrypted-media; autoplay *; fullscreen *; picture-in-picture *"
                  referrerPolicy={is5tvMode ? 'no-referrer' : 'origin'}
                  onLoad={() => {
                    window.clearTimeout(loadingTimeout.current);
                    setIsLoading(false);
                    setHasTimedOut(false);
                  }}
                />
              ) : null}

              {/* Loading Indicator Overlay */}
              {isLoading && (!isDirectVideoActive || !directStream?.url) && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/90 backdrop-blur-sm gap-5 px-6 rounded-2xl">
                  <div className="flex items-end gap-1.5 h-12">
                    {[0, 1, 2, 3, 4].map(i => (
                      <span
                        key={i}
                        className="w-1.5 rounded-full bg-[rgb(var(--primary-color))] animate-pulse"
                        style={{ height: `${10 + ((i * 7) % 5) * 5}px`, animationDelay: `${i * 140}ms` }}
                      />
                    ))}
                  </div>
                  <div className="text-center space-y-1">
                    <p className="text-sm font-bold text-white">
                      Connecting to {isAnime ? animeServerName : currentProviderName}...
                    </p>
                    <p className="text-xs text-white/50">
                      {isAnime ? `Loading Episode ${episode} (${animeLang.toUpperCase()})` : provider === 'direct' ? 'Resolving direct stream sources' : 'Establishing secure media streaming handshake'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => advanceStreamServer(true)}
                    className="text-xs font-semibold text-white/60 hover:text-white underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    Taking too long? Try the next server
                  </button>
                </div>
              )}

              {/* Stream Failure Overlay (shown after all servers timed out) */}
              {hasTimedOut && !isLoading && (!isDirectVideoActive || !directStream?.url) && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/95 backdrop-blur-sm gap-4 p-6 text-center rounded-2xl">
                  <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-center justify-center text-red-400">
                    <AlertCircle className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-white">This server failed to respond</p>
                    <p className="text-xs text-white/50 max-w-xs">
                      {isAnime
                        ? 'Every anime server timed out. Try the next server or reload.'
                        : 'Every mirror timed out. Try the next server or reload.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => advanceStreamServer(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[rgb(var(--primary-color))] hover:brightness-110 text-white text-xs font-bold transition-all shadow-md cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" /> Try Next Server
                    </button>
                    <button
                      type="button"
                      onClick={retryPlayer}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors border border-white/10 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Reload
                    </button>
                    {externalUrl && (
                      <a
                        href={externalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/80 text-xs font-semibold transition-colors border border-white/10 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Open in New Tab
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Overlay subtitles synced to embed provider playback time */}
              {!isDirectPlayback && activeCue && !isLoading && !hasTimedOut && (
                <div className="absolute inset-x-0 bottom-[13%] z-30 flex justify-center px-6 sm:px-16 pointer-events-none">
                  <p
                    className="max-w-3xl text-center text-white text-sm sm:text-lg font-semibold leading-snug whitespace-pre-line"
                    style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.7)' }}
                  >
                    {activeCue.text}
                  </p>
                </div>
              )}

            </div>

            {/* Floating Theater Mode Controls */}
            {isTheaterMode && (
              <div className="absolute top-3 right-3 z-40 flex items-center gap-1.5">
                {(isEpisode || isAnime) && (
                  <>
                    <button
                      type="button"
                      disabled={episode <= 1}
                      onClick={() => handleEpisodeChange(episode - 1)}
                      className="p-2 rounded-xl bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/15 backdrop-blur-md transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
                      title="Previous Episode (P)"
                      aria-label="Previous Episode"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={totalEpisodesInSeason > 0 && episode >= totalEpisodesInSeason}
                      onClick={() => handleEpisodeChange(episode + 1)}
                      className="p-2 rounded-xl bg-black/70 hover:bg-black/90 text-white/80 hover:text-white border border-white/15 backdrop-blur-md transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
                      title="Next Episode (N)"
                      aria-label="Next Episode"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setIsTheaterMode(false)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/70 hover:bg-black/90 text-white text-xs font-bold border border-white/15 backdrop-blur-md transition-colors cursor-pointer"
                  title="Exit Theater Mode (T)"
                >
                  <Minimize2 className="w-3.5 h-3.5" /> Exit (T)
                </button>
              </div>
            )}
          </div>
        )}

        {/* Regular TV Season & Episode Navigation Bar (right under the player) */}
        {!isAnime && isEpisode && !isTheaterMode && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <Tv className="w-4 h-4 text-[rgb(var(--primary-color))]" />
                <span className="text-xs font-bold text-[var(--text-main)] uppercase tracking-wider">
                  Season {season} · Episode {episode}
                </span>
              </div>

              {/* Interactive Season Dropdown Selector */}
              {availableSeasons.length > 1 && (
                <div className="relative">
                  <select
                    value={season}
                    onChange={(e) => handleSeasonChange(Number(e.target.value))}
                    aria-label="Select season"
                    className="bg-[var(--bg-input)] border border-[var(--border-color)] text-[var(--text-main)] text-xs font-bold rounded-lg px-2.5 py-1.5 appearance-none pr-7 cursor-pointer hover:border-[rgb(var(--primary-color))] focus:outline-none"
                  >
                    {availableSeasons.map((s) => (
                      <option key={s.id} value={s.season_number}>
                        {s.name || `Season ${s.season_number}`} ({s.episode_count} eps)
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              )}
            </div>

            {/* Quick Prev / Next Buttons */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={episode <= 1}
                onClick={() => handleEpisodeChange(episode - 1)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-color)] text-xs font-semibold text-[var(--text-main)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                title="Previous Episode (P)"
              >
                <ChevronLeft className="w-4 h-4" /> Prev Ep
              </button>

              <span className="text-xs font-mono font-bold tabular-nums px-2.5 py-1 rounded-lg bg-[var(--bg-input)] text-[var(--text-main)] border border-[var(--border-color)]">
                Ep {episode} / {totalEpisodesInSeason}
              </span>

              <button
                type="button"
                disabled={episode >= totalEpisodesInSeason}
                onClick={() => handleEpisodeChange(episode + 1)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[rgb(var(--primary-color))] hover:brightness-110 text-white text-xs font-bold transition-all shadow-md disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                title="Next Episode (N)"
              >
                Next Ep <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* 5TV Asia Embed Mirror Picker (when using 5TV iframe embeds) */}
        {is5tvEmbedMode && fiveTvEmbeds.length > 0 && !isTheaterMode && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              5TV Mirrors ({fiveTvEmbeds.length})
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {fiveTvEmbeds.map((emb, idx) => {
                const active = idx === fiveTvEmbedIndex;
                return (
                  <button
                    key={`${emb.embedUrl}_${idx}`}
                    type="button"
                    onClick={() => {
                      setFiveTvEmbedIndex(idx);
                      setIsLoading(true);
                      setHasTimedOut(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[rgb(var(--primary-color))] text-white'
                        : 'bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border-color)]'
                    }`}
                  >
                    {emb.host || emb.name || `Mirror ${idx + 1}`}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* PLAYER SOURCE SELECTOR (placed directly beneath video for zero scroll block) */}
        {/* ========================================================================= */}
        {!isTheaterMode && (isAnime ? (
          <div className="bg-[var(--bg-card)] border border-pink-500/25 rounded-2xl p-3.5 sm:p-4 shadow-xl">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              
              {/* Anime Server Switcher */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 mr-1">
                  <div className="p-2 rounded-xl bg-pink-500/15 text-pink-500 shrink-0">
                    <Ghost className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[var(--text-main)] tracking-wide">
                      Anime Players
                    </h2>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Switch server if stream buffers or is missing
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border-color)] gap-1">
                  {ANIME_PROVIDERS.map(ap => {
                    const isActive = animeProvider === ap.id;
                    return (
                      <button
                        key={ap.id}
                        type="button"
                        onClick={() => selectAnimeProvider(ap.id)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          isActive
                            ? 'bg-[rgb(var(--primary-color))] text-white shadow-md'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${healthDot(`anime:${ap.id}`)}`} />
                          Server {ap.server}: {ap.name}
                        </span>
                        {isActive && <Check className="w-3 h-3 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sub / Dub Selector + Episode Switcher */}
              <div className="flex flex-wrap items-center gap-2">
                
                {/* Audio Language: Sub vs Dub */}
                <div className="flex items-center bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border-color)]">
                  <button
                    type="button"
                    onClick={() => selectAnimeLang('sub')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      animeLang === 'sub'
                        ? 'bg-[rgb(var(--primary-color))] text-white shadow-md'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    <span>Sub (JP)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectAnimeLang('dub')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      animeLang === 'dub'
                        ? 'bg-[rgb(var(--primary-color))] text-white shadow-md'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Dub (EN)</span>
                  </button>
                </div>

                {/* Episode Prev / Next Navigation */}
                <div className="flex items-center gap-1.5 bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border-color)]">
                  <button
                    type="button"
                    disabled={episode <= 1}
                    onClick={() => handleEpisodeChange(episode - 1)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                    title="Previous Episode (P)"
                    aria-label="Previous Episode"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 text-[var(--text-main)]">
                    Ep {episode}
                  </span>
                  <button
                    type="button"
                    disabled={totalEpisodesInSeason > 0 && episode >= totalEpisodesInSeason}
                    onClick={() => handleEpisodeChange(episode + 1)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                    title="Next Episode (N)"
                    aria-label="Next Episode"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

              </div>

            </div>
          </div>
        ) : (
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl p-3 sm:p-4 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-[rgb(var(--primary-color))]/15 text-[rgb(var(--primary-color))]">
                  <Server className="w-4 h-4" />
                </div>
                <h2 className="text-xs sm:text-sm font-bold text-[var(--text-main)] uppercase tracking-wider">
                  Select Player Source
                </h2>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[var(--bg-input)] text-[var(--text-muted)]">
                  {availableProviders.length} Streaming Mirrors
                </span>
              </div>
              <div className="flex items-center gap-2">
                <p className="text-[11px] sm:text-xs text-[var(--text-muted)] hidden md:block">
                  Switch provider if playback buffers or is unavailable
                </p>
                <button
                  type="button"
                  onClick={() => advanceStreamServer(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 text-xs font-semibold transition-colors border border-amber-500/30 cursor-pointer shrink-0"
                  title="Switch to next provider (S)"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Next Server</span>
                </button>
              </div>
            </div>

            {/* Provider Buttons — horizontal swipe on small screens, compact grid on tablet/desktop */}
            <div className="flex sm:grid sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-8 xl:grid-cols-10 gap-2 overflow-x-auto sm:overflow-visible pb-1 sm:pb-0 custom-scrollbar">
              {availableProviders.map((p, idx) => {
                const isActive = provider === p.id;
                const key = `${mediaScope}:${p.id}`;
                const verified = isActive && (confirmedPlaybackFor.current === key || isDirectPlayback);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProvider(p)}
                    className={`w-36 sm:w-auto shrink-0 flex flex-col items-start text-left p-2.5 rounded-xl border transition-all relative overflow-hidden group cursor-pointer ${
                      isActive
                        ? 'bg-[rgb(var(--primary-color))]/15 border-[rgb(var(--primary-color))] ring-1 ring-[rgb(var(--primary-color))]/50 shadow-lg shadow-[rgb(var(--primary-color))]/15'
                        : 'bg-[var(--bg-input)]/60 hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-[var(--text-muted)] group-hover:text-[var(--text-main)]">
                        <span className={`w-1.5 h-1.5 rounded-full ${healthDot(key)}`} title="Server health" />
                        S{idx + 1}
                      </span>
                      {isActive && (
                        <span className={`flex items-center gap-1 text-[10px] font-bold ${verified ? 'text-emerald-500' : 'text-[rgb(var(--primary-color))]'}`}>
                          <Check className="w-3 h-3" />
                          {verified ? 'Playing' : 'Selected'}
                        </span>
                      )}
                    </div>
                    <h3 className={`text-xs font-bold truncate w-full ${isActive ? 'text-[var(--text-main)]' : 'text-[var(--text-main)]/85 group-hover:text-[var(--text-main)]'}`}>
                      {p.name}
                    </h3>
                    <div className="mt-1 flex items-center justify-between w-full gap-1">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        isActive 
                          ? 'bg-[rgb(var(--primary-color))] text-white font-bold' 
                          : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-subtle)]'
                      }`}>
                        {p.quality}
                      </span>
                      <span className={`text-[9px] font-semibold uppercase tracking-wide truncate ${
                        p.badge === 'Arabic Sub'
                          ? 'text-amber-500 font-bold'
                          : 'text-[var(--text-muted)]/80'
                      }`}>
                        {p.badge}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {/* Quick Episode Selection Strip for Series & Anime */}
        {!isTheaterMode && (isEpisode || isAnime) && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl p-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-color)] mb-3">
              <div className="flex items-center gap-2">
                <ListVideo className="w-4 h-4 text-[rgb(var(--primary-color))]" />
                <h3 className="text-xs sm:text-sm font-bold text-[var(--text-main)] uppercase tracking-wider">
                  Episode Quick Jump {isAnime ? `(All ${totalEpisodesInSeason} Episodes)` : `(Season ${season})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEpisodeDrawer(prev => !prev)}
                className="text-xs text-[rgb(var(--primary-color))] hover:underline font-semibold cursor-pointer"
              >
                {showEpisodeDrawer ? 'Collapse Episodes' : 'Expand Episodes'}
              </button>
            </div>

            {showEpisodeDrawer && (
              <div className="flex gap-3 overflow-x-auto pb-2 custom-scrollbar">
                {seasonQuery.data?.episodes && seasonQuery.data.episodes.length > 0 ? (
                  seasonQuery.data.episodes.map(epItem => {
                    const isCur = episode === epItem.episode_number;
                    const epThumb = epItem.still_path ? `${TMDB_IMAGE_BASE}${epItem.still_path}` : poster;
                    return (
                      <button
                        key={epItem.id}
                        type="button"
                        onClick={() => handleEpisodeChange(epItem.episode_number)}
                        title={epItem.overview || epItem.name || `Episode ${epItem.episode_number}`}
                        className={`w-44 sm:w-52 shrink-0 p-2 rounded-xl border text-left transition-all group flex flex-col cursor-pointer ${
                          isCur
                            ? 'bg-[rgb(var(--primary-color))]/15 border-[rgb(var(--primary-color))] ring-1 ring-[rgb(var(--primary-color))] shadow-lg'
                            : 'bg-[var(--bg-input)]/60 hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
                        }`}
                      >
                        <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black/60 mb-2">
                          {epThumb ? (
                            <img
                              src={epThumb}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                if (poster && e.currentTarget.src !== poster) e.currentTarget.src = poster;
                                else e.currentTarget.style.display = 'none';
                              }}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-[var(--bg-input)] text-[var(--text-muted)] font-mono text-xs tabular-nums">
                              Ep {epItem.episode_number}
                            </div>
                          )}
                          {isCur && (
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[rgb(var(--primary-color))] text-white text-[9px] font-bold shadow">
                              Playing
                            </span>
                          )}
                          {epItem.runtime && (
                            <span className="absolute bottom-1.5 right-1.5 px-1 py-0.5 rounded bg-black/80 text-white text-[9px] font-mono">
                              {epItem.runtime}m
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between text-[11px] mb-0.5">
                          <span className={`font-bold font-mono ${isCur ? 'text-[rgb(var(--primary-color))]' : 'text-[var(--text-muted)]'}`}>
                            Ep {epItem.episode_number}
                          </span>
                          {epItem.vote_average ? (
                            <span className="text-amber-500 font-semibold text-[10px]">
                              ★ {epItem.vote_average.toFixed(1)}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs font-semibold text-[var(--text-main)] truncate w-full">
                          {epItem.name || `Episode ${epItem.episode_number}`}
                        </p>
                      </button>
                    );
                  })
                ) : (
                  [...Array(totalEpisodesInSeason || 24)].map((_, idx) => {
                    const epNum = idx + 1;
                    const isCur = episode === epNum;
                    return (
                      <button
                        key={epNum}
                        type="button"
                        onClick={() => handleEpisodeChange(epNum)}
                        className={`w-14 h-12 shrink-0 rounded-xl font-mono font-bold text-xs flex flex-col items-center justify-center border transition-all cursor-pointer ${
                          isCur
                            ? 'bg-[rgb(var(--primary-color))] text-white border-transparent shadow-lg scale-105'
                            : 'bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] border-[var(--border-color)]'
                        }`}
                      >
                        <span className="text-[9px] opacity-60">EP</span>
                        <span>{epNum}</span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* Media Details & Cast Showcase Below Player */}
        {details && !isTheaterMode && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl p-4 sm:p-6 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row gap-5 items-start">
              {poster && (
                <img 
                  src={poster} 
                  alt={title} 
                  referrerPolicy="no-referrer"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  className="w-24 sm:w-28 rounded-xl object-cover shadow-2xl shrink-0 border border-[var(--border-color)]" 
                />
              )}
              <div className="space-y-2 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-black text-[var(--text-main)] tracking-tight">
                    {title}
                  </h2>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border-color)] uppercase">
                    {mediaType === MediaType.TV ? 'Series' : 'Movie'}
                  </span>
                </div>

                {details.tagline && (
                  <p className="text-xs sm:text-sm italic text-[var(--text-muted)]">
                    "{details.tagline}"
                  </p>
                )}

                {/* Metadata Row */}
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] tabular-nums">
                  <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span>{details.vote_average ? details.vote_average.toFixed(1) : '8.0'}</span>
                  </div>
                  <span>·</span>
                  <span className="font-mono">
                    {(details.first_air_date || details.release_date)?.split('-')[0]}
                  </span>
                  {details.runtime ? (
                    <>
                      <span>·</span>
                      <span className="font-mono">{details.runtime} mins</span>
                    </>
                  ) : null}
                  {details.genres && details.genres.length > 0 && (
                    <>
                      <span>·</span>
                      <span>{details.genres.map(g => g.name).slice(0, 3).join(', ')}</span>
                    </>
                  )}
                </div>

                {/* Synopsis */}
                {details.overview && (
                  <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed pt-1 line-clamp-3">
                    {details.overview}
                  </p>
                )}
              </div>
            </div>

            {/* Cast Member Row */}
            {details.credits?.cast && details.credits.cast.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-color)]">
                <div className="flex items-center gap-2 mb-3">
                  <Users className="w-4 h-4 text-[rgb(var(--primary-color))]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-main)]">
                    Featured Cast
                  </h3>
                </div>
                <div className="flex items-center gap-3 overflow-x-auto pb-2 custom-scrollbar">
                  {details.credits.cast.slice(0, 8).map(person => (
                    <button
                      type="button"
                      key={person.id}
                      onClick={() => navigate(`${basePrefix}/person/${person.id}`)}
                      className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--bg-input)]/70 hover:bg-[var(--bg-hover)] border border-[var(--border-color)] shrink-0 cursor-pointer transition-all text-left"
                    >
                      {person.profile_path ? (
                        <img 
                          src={`${TMDB_PROFILE_BASE}${person.profile_path}`} 
                          alt={person.name} 
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          className="w-8 h-8 rounded-full object-cover shrink-0 border border-[var(--border-color)]" 
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-[var(--bg-hover)] flex items-center justify-center text-xs font-bold text-[var(--text-muted)] shrink-0">
                          {person.name.charAt(0)}
                        </div>
                      )}
                      <div className="text-left pr-2">
                        <div className="text-xs font-bold text-[var(--text-main)] truncate max-w-[110px]">
                          {person.name}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] truncate max-w-[110px]">
                          {person.character || 'Actor'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Recommended & Similar Titles Row */}
        {recommendationsQuery.data && recommendationsQuery.data.length > 0 && !isTheaterMode && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-2xl p-4 sm:p-5 shadow-xl">
            <div className="flex items-center gap-2 mb-4">
              <Film className="w-4 h-4 text-[rgb(var(--primary-color))]" />
              <h3 className="text-xs sm:text-sm font-bold text-[var(--text-main)] uppercase tracking-wider">
                You May Also Like
              </h3>
            </div>

            <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
              {recommendationsQuery.data.slice(0, 10).map(rec => {
                const recYear = (rec.release_date || rec.first_air_date)?.split('-')[0];
                const recRating = rec.vote_average ? rec.vote_average.toFixed(1) : '7.5';
                const recPoster = rec.poster_path
                  ? (rec.poster_path.startsWith('http') ? rec.poster_path : `${TMDB_POSTER_BASE}${rec.poster_path}`)
                  : '';

                return (
                  <button
                    type="button"
                    key={rec.id}
                    onClick={() => {
                      const recType = rec.media_type === 'tv' ? MediaType.TV : MediaType.MOVIE;
                      if (recType === MediaType.TV) {
                        navigate(`${basePrefix}/watch/tv/${rec.id}/1/1`);
                      } else {
                        navigate(`${basePrefix}/watch/movie/${rec.id}`);
                      }
                    }}
                    className="w-36 sm:w-44 shrink-0 group/card cursor-pointer flex flex-col space-y-1.5 text-left"
                  >
                    <div className="aspect-[2/3] w-full rounded-xl overflow-hidden bg-[var(--bg-input)] border border-[var(--border-color)] relative shadow-md group-hover/card:border-[rgb(var(--primary-color))]/60 group-hover/card:shadow-xl transition-all">
                      {recPoster ? (
                        <img 
                          src={recPoster} 
                          alt={rec.title || rec.name || 'Recommendation'} 
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          className="w-full h-full object-cover group-hover/card:scale-105 transition-transform duration-300" 
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs text-[var(--text-muted)] p-2 text-center">
                          {rec.title || rec.name}
                        </div>
                      )}
                      <div className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 flex items-center justify-center text-white opacity-0 group-hover/card:opacity-100 transition-opacity">
                        <Play className="w-3 h-3 fill-current ml-0.5" />
                      </div>
                    </div>
                    <h4 className="text-xs font-bold text-[var(--text-main)] truncate w-full group-hover/card:text-[rgb(var(--primary-color))] transition-colors">
                      {rec.title || rec.name}
                    </h4>
                    <div className="flex items-center justify-between w-full text-[10px] text-[var(--text-muted)] font-mono">
                      <span>{recYear}</span>
                      <span className="flex items-center gap-0.5 text-amber-500 font-bold">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        <span>{recRating}</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

      </div>

      {/* Keyboard Shortcuts Modal */}
      {showShortcutsModal && (
        <div 
          role="dialog"
          aria-modal="true"
          aria-label="Cinema Player Shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in"
          onClick={() => setShowShortcutsModal(false)}
        >
          <div 
            className="bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-md w-full shadow-2xl relative"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-color)] mb-4">
              <div className="flex items-center gap-2">
                <Keyboard className="w-5 h-5 text-[rgb(var(--primary-color))]" />
                <h3 className="font-bold text-[var(--text-main)] text-base">Cinema Player Shortcuts</h3>
              </div>
              <button 
                type="button"
                onClick={() => setShowShortcutsModal(false)} 
                aria-label="Close shortcuts"
                className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm max-h-[70vh] overflow-y-auto pr-1 custom-scrollbar">
              {[
                ['Play / Pause (Direct)', 'Space / K'],
                ['Seek ±5s (Direct)', '← / →'],
                ['Volume (Direct)', '↑ / ↓ / M'],
                ['Toggle Fullscreen', 'F'],
                ['Toggle Theater Cinema Mode', 'T'],
                ['Dim Lights (Cinema Mode)', 'L'],
                ['Next Episode', 'N'],
                ['Previous Episode', 'P'],
                ['Reload Stream Player', 'R'],
                ['Switch to Next Server', 'S'],
                ['Seek ±10s (double-click sides)', 'Double-click'],
                ['Playback Speed', ', / .'],
                ['Picture-in-Picture', 'I'],
                ['Toggle Subtitles (Direct)', 'C'],
                ['Aspect Fit: Original / Zoom / Fill', 'Z'],
                ['Seek to %', '0 – 9'],
                ['Show Keyboard Shortcuts', '?'],
              ].map(([label, keyText]) => (
                <div key={label} className="flex items-center justify-between py-1.5 border-b border-[var(--border-subtle)] last:border-b-0">
                  <span className="text-[var(--text-muted)]">{label}</span>
                  <kbd className="px-2 py-1 rounded bg-[var(--bg-input)] border border-[var(--border-color)] font-mono text-xs text-[var(--text-main)]">
                    {keyText}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <WatchPartyPanel
        isOpen={isWatchPartyOpen}
        onClose={() => setIsWatchPartyOpen(false)}
        title={isEpisode ? `${title} · S${season}E${episode}` : title}
        getCurrentTimeSec={() => lastSavedTime.current || 0}
        onRemoteSync={(payload) => {
          emitPlaybackNotice(
            payload.action === 'pause'
              ? `Watch Party paused at ${formatResumeTime(payload.timeSec)}`
              : `Watch Party jumped to ${formatResumeTime(payload.timeSec)}`,
            'info'
          );
        }}
        onActiveChange={(active, count) => {
          setWatchPartyActive(active);
          setWatchPartyCount(count);
        }}
      />
    </main>
  );
};
