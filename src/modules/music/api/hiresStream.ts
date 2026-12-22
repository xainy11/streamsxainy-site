/**
 * Client for /api/hires-stream — multi-source lossless FLAC resolver
 * (Monochrome / Netease / Internet Archive, Deezer catalogue matching).
 * Used when audio quality is set to "lossless"; every call fails soft so
 * the normal YouTube/Audius chain still runs when nothing resolves.
 */

export interface HiresTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  artworkURL?: string;
  format?: string;
  audioQuality?: string;
  source?: string;
}

export interface HiresStream {
  url: string;
  codec?: string;
  container?: string;
  format?: string;
  sampleRate?: number;
  bitDepth?: number;
  bitrate?: number;
  channels?: number;
  quality?: string;
  provider?: string;
  encrypted?: boolean;
}

const BASE = '/api/hires-stream';

// Client-side cache: track key -> resolved { url, meta } | null.// Prevents re-searching the same song on replay/queue loops.
const resolvedCache = new Map<string, { url: string; meta: HiresStream } | null>();
const CACHE_MAX = 300;
const CACHE_TTL = 30 * 60 * 1000; // stream URLs are signed; refresh after 30min
const cacheMeta = new Map<string, number>();

function cacheKey(title: string, artist: string, quality: 'lossless' | 'high' | 'low' = 'lossless') {
  return `${title.toLowerCase()}|${artist.toLowerCase()}|${quality}`;
}

function cacheGet(key: string) {
  const at = cacheMeta.get(key);
  const val = resolvedCache.get(key);
  const ttl = val === null ? 90_000 : CACHE_TTL;
  if (at === undefined || Date.now() - at > ttl) {
    resolvedCache.delete(key);
    cacheMeta.delete(key);
    return undefined;
  }
  return val;
}

function cacheSet(key: string, value: { url: string; meta: HiresStream } | null) {
  if (resolvedCache.size >= CACHE_MAX) {
    const oldest = resolvedCache.keys().next().value;
    if (oldest !== undefined) {
      resolvedCache.delete(oldest);
      cacheMeta.delete(oldest);
    }
  }
  resolvedCache.set(key, value);
  cacheMeta.set(key, Date.now());
}

/** Drop cached hi-res stream URL for a track after mid-song failure or expiry. */
export function invalidateHiresStreamCache(title?: string, artist?: string) {
  if (!title || !artist) return;
  for (const tier of ['lossless', 'high', 'low'] as const) {
    const key = cacheKey(title, artist, tier);
    resolvedCache.delete(key);
    cacheMeta.delete(key);
  }
}

const q = (quality?: 'lossless' | 'high' | 'low') =>
  quality ? `&quality=${quality.toUpperCase()}` : '';

export async function searchHires(
  query: string,
  quality?: 'lossless' | 'high' | 'low',
  timeoutMs = 6500
): Promise<HiresTrack[]> {
  try {
    const res = await fetch(`${BASE}?q=${encodeURIComponent(query)}${q(quality)}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.tracks) ? data.tracks : [];
  } catch {
    return [];
  }
}

export async function resolveHiresStream(
  id: string,
  quality?: 'lossless' | 'high' | 'low',
  timeoutMs = 5500,
  meta?: { title?: string; artist?: string; duration?: number }
): Promise<HiresStream | null> {
  try {
    const params = new URLSearchParams({ id });
    if (quality) params.set('quality', quality.toUpperCase());
    if (meta?.title) params.set('title', meta.title);
    if (meta?.artist) params.set('artist', meta.artist);
    if (meta?.duration && meta.duration > 0) params.set('duration', String(Math.round(meta.duration)));
    const res = await fetch(`${BASE}?${params.toString()}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.url || data.encrypted === true) return null;
    return data as HiresStream;
  } catch {
    return null;
  }
}

function formatHiresStreamResult(stream: HiresStream): { url: string; meta: HiresStream } {
  const needsProxy =
    /akamaized\.net|monochrome\.st|qqdl\.site|tidal\.com|kinoplus\.online|126\.net|music\.163\.com|kugou\.com|joox\.com|migu\.cn|deplexo\.com|qq\.com|kuwo\.cn|qianqian\.com/i.test(stream.url) ||
    stream.provider === 'Monochrome' ||
    stream.provider === 'Netease' ||
    stream.provider === 'Kugou' ||
    stream.provider === 'Joox' ||
    stream.provider === 'Migu';
  const url = needsProxy
    ? `${window.location.origin}${BASE}?proxy=${encodeURIComponent(stream.url)}`
    : stream.url;
  return { url, meta: stream };
}

/**
 * Try to find + resolve a stream for a track via /api/hires-stream.
 * Returns a playable CORS-clean URL plus real codec metadata, or null.
 */
export async function tryHiresStream(
  title: string,
  artist: string,
  duration?: number,
  quality: 'lossless' | 'high' | 'low' = 'lossless'
): Promise<{ url: string; meta: HiresStream } | null> {
  if (!title || !artist) return null;

  const key = cacheKey(title, artist, quality);
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;

  // Strip featured-artist noise for a cleaner catalog query
  const cleanTitle = title.replace(/\s*[([](?:feat|ft|with|prod)[^)\]]*[)\]]/gi, '').trim();
  const tracks = await searchHires(`${artist} ${cleanTitle || title}`, quality);
  if (!tracks.length) {
    cacheSet(key, null);
    return null;
  }

  const target = norm(`${title} ${artist}`);
  const targetSecs = duration || 0;

  const scored = tracks
    .map((t) => {
      const name = norm(`${t.title} ${t.artist}`);
      let score = 0;
      if (name === target) score += 100;
      else if (name.includes(norm(cleanTitle || title)) && name.includes(norm(artist.split(',')[0]))) score += 50;
      if (targetSecs && t.duration) {
        const drift = Math.abs(t.duration - targetSecs);
        if (drift <= 3) score += 40;
        else if (drift <= 10) score += 20;
        else if (drift <= 45) score += 8;
        else return { t, score: -1 };
      }
      return { t, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (!scored.length) {
    cacheSet(key, null);
    return null;
  }

  try {
    const candidates = scored.map(async ({ t }) => {
      const resolved = await resolveHiresStream(t.id, quality, 5500, {
        title: t.title || title,
        artist: t.artist || artist,
        duration: t.duration || duration,
      });
      if (!resolved?.url) throw new Error('unavailable');
      return resolved;
    });
    const stream = await new Promise<HiresStream>((resolve, reject) => {
      let remaining = candidates.length;
      let settled = false;
      for (const p of candidates) {
        p.then(
          (val) => {
            if (!settled) {
              settled = true;
              resolve(val);
            }
          },
          () => {
            remaining -= 1;
            if (remaining === 0 && !settled) reject(new Error('all failed'));
          }
        );
      }
    });
    const result = formatHiresStreamResult(stream);
    cacheSet(key, result);
    return result;
  } catch {
    cacheSet(key, null);
    return null;
  }
}

/** Warm the hires cache for an upcoming track so playback starts instantly. */
export function prefetchHiresStream(track: { title?: string; artist?: string; duration?: number } | null | undefined) {
  if (!track?.title || !track?.artist) return;
  const key = cacheKey(track.title, track.artist);
  if (cacheGet(key) !== undefined) return;
  tryHiresStream(track.title, track.artist, track.duration).catch(() => {});
}

function norm(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildHiresDownloadFilename(
  title: string,
  artist: string,
  meta?: Pick<HiresStream, 'codec' | 'container' | 'format'>
): string {
  const cleanPart = (v: string) =>
    String(v || '')
      .replace(/[\r\n"/\\<>:|?*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const base = [cleanPart(artist), cleanPart(title)].filter(Boolean).join(' - ') || 'track';
  const rawExt = String(meta?.container || meta?.format || meta?.codec || 'flac').toLowerCase();
  const ext = rawExt === 'mpeg' ? 'mp3' : rawExt.replace(/[^a-z0-9]/g, '') || 'flac';
  return `${base.slice(0, 120)}.${ext}`;
}

export function extractRawUpstreamUrl(maybeProxiedUrl: string): string {
  try {
    const parsed = new URL(maybeProxiedUrl, 'http://localhost');
    if (parsed.pathname.endsWith('/api/hires-stream') && parsed.searchParams.has('proxy')) {
      return parsed.searchParams.get('proxy') || maybeProxiedUrl;
    }
  } catch {}
  return maybeProxiedUrl;
}

export function buildHiresDownloadUrl(maybeProxiedUrl: string, filename: string): string {
  const upstream = extractRawUpstreamUrl(maybeProxiedUrl);
  return `${BASE}?proxy=${encodeURIComponent(upstream)}&download=1&filename=${encodeURIComponent(filename)}`;
}

export async function resolveHiresDownload(track: {
  title: string;
  artist: string;
  duration?: number;
}): Promise<{ downloadUrl: string; filename: string; quality?: string; provider?: string } | null> {
  if (!track?.title || !track?.artist) return null;
  const resolved =
    (await tryHiresStream(track.title, track.artist, track.duration, 'lossless')) ||
    (await tryHiresStream(track.title, track.artist, track.duration, 'high'));
  if (!resolved?.url) return null;
  const filename = buildHiresDownloadFilename(track.title, track.artist, resolved.meta);
  return {
    downloadUrl: buildHiresDownloadUrl(resolved.url, filename),
    filename,
    quality: resolved.meta.quality,
    provider: resolved.meta.provider,
  };
}

