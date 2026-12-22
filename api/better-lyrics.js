// Better Lyrics TTML proxy (https://github.com/better-lyrics/better-lyrics)
// GET /api/better-lyrics?artist=..&title=..&album=..&duration=..
// Queries lyrics-api.boidu.dev for syllable/word-synced TTML lyrics, caches in memory,
// and applies origin + rate-limit checks via server/security.js.
import { checkRateLimit, getCorsHeaders, isAuthorizedCaller } from '../server/security.js';

const BETTER_LYRICS_API = 'https://lyrics-api.boidu.dev/getLyrics';
const HIT_TTL_MS = 60 * 60 * 1000;  // 1 hour
const MISS_TTL_MS = 5 * 60 * 1000;  // 5 minutes
const MAX_CACHE = 400;
const MAX_PARAM_LEN = 200;

const cache = new Map();

function sendJson(res, req, code, body, cacheControl = 'public, max-age=300') {
  const cors = getCorsHeaders(req, { methods: 'GET, OPTIONS', headers: 'Content-Type' });
  res.statusCode = code;
  Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Lyrics-Proxy', 'better-lyrics');
  res.end(JSON.stringify(body));
}

function cleanTitle(raw = '') {
  return String(raw)
    .replace(/\s*[\(\[](?:official\s*(?:video|audio|music\s*video|visualizer|lyric\s*video|hd|4k|hq)?|audio|lyrics?|visualizer|remastered|explicit|clean\s*version)[\)\]]/gi, '')
    .replace(/\s*-\s*official\s*(?:video|audio|music\s*video).*/gi, '')
    .replace(/\s*[\(\[](?:feat|ft)\.?\s+[^\)\]]+[\)\]]/gi, '')
    .replace(/\s+(?:feat|ft)\.?\s+.*/gi, '')
    .trim();
}

function cleanArtist(raw = '') {
  return String(raw)
    .split(/,|&|feat\.|ft\.|vs\./i)[0]
    .trim();
}

function readCache(key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  // Refresh LRU ordering
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function writeCache(key, value, ttlMs) {
  if (cache.size >= MAX_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function fetchBetterLyricsUpstream(artist, title, album, durationSec) {
  const params = new URLSearchParams({ a: artist, s: title });
  if (album) params.set('al', album);
  if (durationSec > 0) params.set('d', String(Math.round(durationSec)));

  const res = await fetch(`${BETTER_LYRICS_API}?${params.toString()}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'XainyMusic/1.0 (+https://www.xainy.me)',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const ttml = typeof data?.ttml === 'string' ? data.ttml.trim() : '';
  if (!ttml || !ttml.includes('<p')) return null;
  return ttml;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    const cors = getCorsHeaders(req, { methods: 'GET, OPTIONS', headers: 'Content-Type' });
    res.statusCode = 204;
    Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, req, 405, { error: 'Method not allowed' }, 'no-store');
    return;
  }

  if (!isAuthorizedCaller(req)) {
    sendJson(res, req, 403, { error: 'Forbidden' }, 'no-store');
    return;
  }

  const rl = checkRateLimit(req, { bucket: 'better-lyrics', maxRequests: 60, windowMs: 60_000 });
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    sendJson(res, req, 429, { error: 'Rate limit exceeded' }, 'no-store');
    return;
  }

  const query = req.query || Object.fromEntries(new URL(req.url || '/', 'http://localhost').searchParams.entries());
  const rawArtist = String(query.artist || '').trim().slice(0, MAX_PARAM_LEN);
  const rawTitle = String(query.title || '').trim().slice(0, MAX_PARAM_LEN);
  const rawAlbum = String(query.album || '').trim().slice(0, MAX_PARAM_LEN);
  const durationNum = Number(query.duration);
  const durationSec = Number.isFinite(durationNum) && durationNum > 0 && durationNum < 10_000 ? durationNum : 0;

  if (!rawArtist || !rawTitle) {
    sendJson(res, req, 400, { error: 'Missing artist or title' }, 'no-store');
    return;
  }

  const artist = cleanArtist(rawArtist) || rawArtist;
  const title = cleanTitle(rawTitle) || rawTitle;
  const cacheKey = `${artist.toLowerCase()}|${title.toLowerCase()}|${rawAlbum.toLowerCase()}`;

  const cached = readCache(cacheKey);
  if (cached !== undefined) {
    if (!cached) {
      sendJson(res, req, 404, { error: 'Not found' }, 'public, max-age=300');
      return;
    }
    sendJson(res, req, 200, { provider: 'better-lyrics', ttml: cached }, 'public, max-age=3600');
    return;
  }

  try {
    let ttml = await fetchBetterLyricsUpstream(artist, title, rawAlbum, durationSec);

    // Retry without album/duration hints if the strict lookup missed
    if (!ttml && (rawAlbum || durationSec > 0)) {
      ttml = await fetchBetterLyricsUpstream(artist, title, '', 0);
    }

    // Retry once with uncleaned title/artist if cleaning changed them
    if (!ttml && (artist !== rawArtist || title !== rawTitle)) {
      ttml = await fetchBetterLyricsUpstream(rawArtist, rawTitle, '', 0);
    }

    if (!ttml) {
      writeCache(cacheKey, null, MISS_TTL_MS);
      sendJson(res, req, 404, { error: 'Not found' }, 'public, max-age=300');
      return;
    }

    writeCache(cacheKey, ttml, HIT_TTL_MS);
    sendJson(res, req, 200, { provider: 'better-lyrics', ttml }, 'public, max-age=3600');
  } catch {
    sendJson(res, req, 502, { error: 'Upstream unavailable' }, 'no-store');
  }
}
