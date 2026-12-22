import { LyricsData, SyncedLyricLine } from '../types';
import { extensionBridge } from '../extension/bridge';
import { parseTtmlLyrics } from '../utils/ttml';

const BETTER_LYRICS_API = 'https://lyrics-api.boidu.dev/getLyrics';
const LYRICS_CACHE_TTL_MS = 30 * 60 * 1000;
const LYRICS_MISS_TTL_MS = 2 * 60 * 1000;
const MAX_LYRICS_CACHE = 120;

interface CacheEntry {
  data: LyricsData | null;
  expiresAt: number;
}

const lyricsCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<LyricsData | null>>();

function cleanTrackTitle(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\s*[\(\[](?:official\s*(?:video|audio|music\s*video|visualizer|lyric\s*video|hd|4k|hq)?|audio|lyrics?|visualizer|remastered|explicit|clean\s*version)[\)\]]/gi, '')
    .replace(/\s*-\s*official\s*(?:video|audio|music\s*video).*/gi, '')
    .replace(/\s*[\(\[](?:feat|ft)\.?\s+[^\)\]]+[\)\]]/gi, '')
    .replace(/\s+(?:feat|ft)\.?\s+.*/gi, '')
    .trim();
}

function cleanArtistName(raw: string): string {
  if (!raw) return '';
  return raw
    .split(/,|&|feat\.|ft\.|vs\./i)[0]
    .trim();
}

function parseLrc(lrcText: string): SyncedLyricLine[] {
  const synced: SyncedLyricLine[] = [];
  if (!lrcText) return synced;

  const lines = lrcText.split('\n');
  for (const line of lines) {
    // Matches [mm:ss.xx], [mm:ss.xxx], or [mm:ss]
    const match = line.match(/^\[(\d+):(\d{2})(?:\.(\d+))?\](.*)$/);
    if (match) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      let ms = 0;
      if (match[3]) {
        const msStr = match[3];
        if (msStr.length === 2) ms = parseInt(msStr, 10) / 100;
        else if (msStr.length === 3) ms = parseInt(msStr, 10) / 1000;
        else ms = parseInt(msStr.slice(0, 3), 10) / 1000;
      }
      const time = minutes * 60 + seconds + ms;
      const text = match[4].trim();
      if (text) {
        synced.push({ time, text });
      }
    }
  }

  // Sort by time ascending
  return synced.sort((a, b) => a.time - b.time);
}

function buildCacheKey(artist: string, title: string, duration?: number, videoId?: string): string {
  const durBucket = duration && duration > 0 ? Math.round(duration / 5) * 5 : 0;
  return `${artist.toLowerCase().trim()}|${title.toLowerCase().trim()}|${durBucket}|${videoId || ''}`;
}

function readLyricsCache(key: string): LyricsData | null | undefined {
  const entry = lyricsCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    lyricsCache.delete(key);
    return undefined;
  }
  lyricsCache.delete(key);
  lyricsCache.set(key, entry);
  return entry.data;
}

function writeLyricsCache(key: string, data: LyricsData | null): void {
  if (lyricsCache.size >= MAX_LYRICS_CACHE) {
    const oldest = lyricsCache.keys().next().value;
    if (oldest !== undefined) lyricsCache.delete(oldest);
  }
  lyricsCache.set(key, {
    data,
    expiresAt: Date.now() + (data ? LYRICS_CACHE_TTL_MS : LYRICS_MISS_TTL_MS),
  });
}

function buildBetterLyricsResult(ttml: string): LyricsData | null {
  const parsed = parseTtmlLyrics(ttml);
  if (!parsed.synced.length && !parsed.plain) return null;
  return {
    plain: parsed.plain,
    synced: parsed.synced,
    ttml,
    provider: 'better-lyrics',
    hasWordTiming: parsed.hasWordTiming,
  };
}

async function fetchBetterLyrics(
  artist: string,
  title: string,
  duration?: number,
): Promise<LyricsData | null> {
  let proxyResponded = false;

  // Try our cached serverless proxy first (avoids CORS and rate-limits cleanly)
  try {
    const params = new URLSearchParams({ artist, title });
    if (duration && duration > 0) params.set('duration', String(Math.round(duration)));
    const res = await fetch(`/api/better-lyrics?${params.toString()}`, {
      signal: AbortSignal.timeout(7500),
    });
    if (res.headers.get('X-Lyrics-Proxy') === 'better-lyrics') {
      proxyResponded = true;
    }
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.ttml === 'string' && data.ttml.trim()) {
        const result = buildBetterLyricsResult(data.ttml);
        if (result) return result;
      }
    }
  } catch {}

  // If the proxy wasn't mounted (e.g. static host without /api/better-lyrics),
  // query lyrics-api.boidu.dev directly.
  if (!proxyResponded) {
    try {
      const params = new URLSearchParams({ a: artist, s: title });
      const res = await extensionBridge.proxyFetch(`${BETTER_LYRICS_API}?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.ttml === 'string' && data.ttml.trim()) {
          return buildBetterLyricsResult(data.ttml);
        }
      }
    } catch {}
  }

  return null;
}

export async function fetchLyrics(
  artist: string,
  title: string,
  duration?: number,
  videoId?: string,
): Promise<LyricsData | null> {
  if (!artist || !title) return null;

  const cleanedTitle = cleanTrackTitle(title);
  const cleanedArtist = cleanArtistName(artist);
  const cacheKey = buildCacheKey(cleanedArtist || artist, cleanedTitle || title, duration, videoId);

  const cached = readLyricsCache(cacheKey);
  if (cached !== undefined) return cached;

  const existing = inFlightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<LyricsData | null> => {
    const fetchJson = async (url: string) => {
      try {
        const res = await extensionBridge.proxyFetch(url);
        if (res.ok) {
          return await res.json();
        }
      } catch {}
      return null;
    };

    let betterLineFallback: LyricsData | null = null;

    // 0. Better Lyrics (https://github.com/better-lyrics/better-lyrics)
    //    Apple Music-grade syllable/word-synced TTML lyrics.
    try {
      const bl = await fetchBetterLyrics(cleanedArtist || artist, cleanedTitle || title, duration);
      if (bl) {
        if (bl.hasWordTiming) return bl;
        betterLineFallback = bl;
      }
    } catch {}

    // 1. PaxSenix proxy — Apple Music word-timed lyrics first, then Spotify/LRC.
    //    Server-side so the API key never ships to the client.
    try {
      const paxUrl = `/api/paxsenix-lyrics?artist=${encodeURIComponent(cleanedArtist || artist)}&title=${encodeURIComponent(cleanedTitle || title)}${duration ? `&duration=${duration}` : ''}`;
      const res = await extensionBridge.proxyFetch(paxUrl);
      if (res.ok) {
        const data = await res.json();
        if (data?.provider && (data.synced?.length || data.plain)) {
          const parsedTtml = typeof data.ttml === 'string' && data.ttml ? parseTtmlLyrics(data.ttml) : null;
          const hasWords = Boolean(
            parsedTtml?.hasWordTiming ||
            (Array.isArray(data.synced) && data.synced.some((l: SyncedLyricLine) => l.words && l.words.length > 0))
          );
          if (hasWords || !betterLineFallback) {
            return {
              plain: data.plain || parsedTtml?.plain || '',
              synced: data.synced?.length ? data.synced : parsedTtml?.synced || [],
              ttml: data.ttml || '',
              provider: String(data.provider),
              hasWordTiming: hasWords,
            };
          }
        }
      }
    } catch {}

    if (betterLineFallback) return betterLineFallback;

    // 2. LRCLIB: Try exact get without duration constraint (avoids 404 from 2-3s difference)
    try {
      const getUrl = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(cleanedArtist || artist)}&track_name=${encodeURIComponent(cleanedTitle || title)}`;
      const data = await fetchJson(getUrl);
      if (data && (data.syncedLyrics || data.plainLyrics)) {
        const synced = parseLrc(data.syncedLyrics || '');
        const plain = data.plainLyrics || synced.map((s) => s.text).join('\n');
        const ttml = generateTTMLFromLRC(synced, cleanedTitle || title, cleanedArtist || artist);
        return { plain, synced, ttml, provider: 'lrclib', hasWordTiming: false };
      }
    } catch {}

    // 3. LRCLIB: Try search by artist and track name
    try {
      const searchUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanedTitle || title)}&artist_name=${encodeURIComponent(cleanedArtist || artist)}`;
      const results = await fetchJson(searchUrl);
      if (Array.isArray(results) && results.length > 0) {
        const best = results.find((r) => r.syncedLyrics) || results[0];
        if (best && (best.syncedLyrics || best.plainLyrics)) {
          const synced = parseLrc(best.syncedLyrics || '');
          const plain = best.plainLyrics || synced.map((s) => s.text).join('\n');
          const ttml = generateTTMLFromLRC(synced, best.trackName || cleanedTitle, best.artistName || cleanedArtist);
          return { plain, synced, ttml, provider: 'lrclib', hasWordTiming: false };
        }
      }
    } catch {}

    // 4. LRCLIB: Broad query search
    try {
      const qUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanedArtist} ${cleanedTitle}`.trim())}`;
      const results = await fetchJson(qUrl);
      if (Array.isArray(results) && results.length > 0) {
        const best = results.find((r) => r.syncedLyrics) || results[0];
        if (best && (best.syncedLyrics || best.plainLyrics)) {
          const synced = parseLrc(best.syncedLyrics || '');
          const plain = best.plainLyrics || synced.map((s) => s.text).join('\n');
          const ttml = generateTTMLFromLRC(synced, best.trackName || title, best.artistName || artist);
          return { plain, synced, ttml, provider: 'lrclib', hasWordTiming: false };
        }
      }
    } catch {}

    // 5. Lyrics.ovh fallback for plain lyrics
    try {
      const ovhUrl = `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanedArtist || artist)}/${encodeURIComponent(cleanedTitle || title)}`;
      const data = await fetchJson(ovhUrl);
      if (data && data.lyrics) {
        return {
          plain: data.lyrics,
          synced: [],
          ttml: '',
          provider: 'lyrics-ovh',
          hasWordTiming: false,
        };
      }
    } catch {}

    // 6. YouTube Music's own lyrics endpoint — official timed lyrics for
    //    tracks LRCLIB/ovh don't carry. Needs a videoId, resolved lazily.
    try {
      const { getInnertube, resolveVideoId } = await import('./innertube');
      const resolvedId = videoId || (await resolveVideoId({ title, artist }));
      if (resolvedId) {
        const yt: any = await getInnertube();
        const lyricsRes: any = await yt.music.getLyrics(resolvedId);
        const timed: any[] = lyricsRes?.timedLyrics || [];
        const plain: string = lyricsRes?.lyrics || '';
        if (timed.length > 0 || plain) {
          const synced: SyncedLyricLine[] = timed
            .map((l: any) => ({
              time: (Number(l.textStartMs) || 0) / 1000,
              text: String(l.text || '').trim(),
            }))
            .filter((l: SyncedLyricLine) => l.text);
          return {
            plain: plain || synced.map((s) => s.text).join('\n'),
            synced,
            ttml: generateTTMLFromLRC(synced, cleanedTitle || title, cleanedArtist || artist),
            provider: 'youtube-music',
            hasWordTiming: false,
          };
        }
      }
    } catch {}

    return null;
  })()
    .then((result) => {
      writeLyricsCache(cacheKey, result);
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

export function formatLyricsSourceLabel(lyrics: LyricsData | null | undefined): string {
  if (!lyrics) return 'Synchronized lyrics';
  const hasWords = Boolean(lyrics.hasWordTiming || lyrics.synced?.some((l) => l.words && l.words.length > 0));
  const isSynced = Boolean(lyrics.synced && lyrics.synced.length > 0);
  switch (lyrics.provider) {
    case 'better-lyrics':
      return hasWords ? 'Better Lyrics · Word-synced' : 'Better Lyrics · Line-synced';
    case 'lrclib':
      return isSynced ? 'LRCLIB · Line-synced' : 'LRCLIB';
    case 'lyrics-ovh':
      return 'Lyrics.ovh';
    case 'youtube-music':
      return isSynced ? 'YouTube Music · Line-synced' : 'YouTube Music';
    default:
      if (hasWords) return 'Word-synced lyrics';
      if (isSynced) return 'Synchronized lyrics';
      return 'Lyrics';
  }
}

function escapeTtmlText(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function generateTTMLFromLRC(lines: SyncedLyricLine[], title: string, artist: string): string {
  if (lines.length === 0) return '';

  const formatTTMLTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 1000);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  };

  const pTags = lines
    .map((line, idx) => {
      const nextLineTime = lines[idx + 1]?.time ?? line.time + 5;
      const begin = formatTTMLTime(line.time);
      const end = formatTTMLTime(nextLineTime);
      return `      <p begin="${begin}" end="${end}">${escapeTtmlText(line.text)}</p>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml">
  <head>
    <metadata>
      <title>${escapeTtmlText(title)}</title>
      <itunes:artist>${escapeTtmlText(artist)}</itunes:artist>
    </metadata>
  </head>
  <body>
    <div>
${pTags}
    </div>
  </body>
</tt>`;
}
