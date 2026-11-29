/**
 * Optional Qobuz hi-res provider (up to 24-bit/192kHz FLAC), adapted from
 * fufu-noir/arcod's signing & token-rotation client.
 *
 * Activates automatically when QOBUZ_APP_ID, QOBUZ_SECRET, and
 * QOBUZ_AUTH_TOKENS are provided in the server environment (plus optional
 * QOBUZ_PROXY_URL / LAMBDA_PROXY_URL for datacenter IP routing). When unconfigured,
 * search/resolve short-circuit cleanly with zero overhead.
 */

import crypto from 'node:crypto';
import { qualityLabel } from '../flac.js';
import { searchCache, streamCache } from '../cache.js';

const PREFIX = 'qb';
const DIRECT_BASE = 'https://www.qobuz.com/api.json/0.2';

const failedTokens = new Set();

export function parseAuthTokens(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.map((t) => String(t || '').trim()).filter(Boolean);
      }
    } catch {}
  }
  return s.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
}

export function getQobuzConfig(env = process.env) {
  const appId = String(env.QOBUZ_APP_ID || '').trim();
  const secret = String(env.QOBUZ_SECRET || '').trim();
  const authTokens = parseAuthTokens(env.QOBUZ_AUTH_TOKENS);
  const proxyUrl = String(env.QOBUZ_PROXY_URL || env.LAMBDA_PROXY_URL || '').trim().replace(/\/+$/, '');
  return { appId, secret, authTokens, proxyUrl };
}

export function isQobuzConfigured(env = process.env) {
  const cfg = getQobuzConfig(env);
  return Boolean(cfg.appId && cfg.secret && cfg.authTokens.length > 0);
}

export function formatIdsForQuality(quality) {
  const q = String(quality || 'LOSSLESS').toUpperCase();
  if (q.includes('HIGH') || q.includes('LOW')) {
    return [6, 5];
  }
  // 27 = 24-bit/192kHz FLAC, 7 = 24-bit/96kHz FLAC, 6 = 16-bit/44.1kHz FLAC, 5 = MP3 320
  return [27, 7, 6, 5];
}

export function generateQobuzSignature(trackId, formatId, timestamp, secret) {
  const payload = `trackgetFileUrlformat_id${formatId}intentstreamtrack_id${trackId}${timestamp}${secret}`;
  return crypto.createHash('md5').update(payload).digest('hex');
}

export function mapQobuzTrack(item) {
  const rawId = String(item?.id || '');
  if (!/^\d+$/.test(rawId) || !item?.title) return null;
  if (item.streamable === false) return null;
  const album = item.album || {};
  const artist =
    item.performer?.name ||
    album.artist?.name ||
    (Array.isArray(album.artists) && album.artists[0]?.name) ||
    '';
  const title = item.version ? `${item.title} (${item.version})` : item.title;
  const maxRate = Number(item.maximum_sampling_rate || album.maximum_sampling_rate || 44.1);
  const maxDepth = Number(item.maximum_bit_depth || album.maximum_bit_depth || 16);
  const hires = Boolean(item.hires || maxDepth > 16 || maxRate > 44.1);
  return {
    id: `${PREFIX}:${rawId}`,
    title,
    artist,
    album: album.title || '',
    duration: Number(item.duration || 0) || undefined,
    artworkURL: album.image?.large || album.image?.small || undefined,
    format: 'flac',
    audioQuality: hires ? 'HI_RES_LOSSLESS' : 'LOSSLESS',
    source: 'Qobuz',
    _isrc: item.isrc || null,
    _hiRes: hires,
    _maxSampleRate: Math.round(maxRate * 1000),
  };
}

function pickToken(tokens) {
  const available = tokens.filter((t) => !failedTokens.has(t));
  if (available.length === 0) {
    failedTokens.clear();
    return tokens[Math.floor(Math.random() * tokens.length)];
  }
  return available[Math.floor(Math.random() * available.length)];
}

async function qobuzGet(path, params, token, cfg) {
  const url = cfg.proxyUrl
    ? new URL(cfg.proxyUrl)
    : new URL(`${DIRECT_BASE}${path.startsWith('/') ? path : `/${path}`}`);
  if (cfg.proxyUrl) {
    url.searchParams.set('path', path.startsWith('/') ? path : `/${path}`);
  }
  url.searchParams.set('app_id', cfg.appId);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 9000);
  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'X-User-Auth-Token': token,
        'User-Agent': 'Mozilla/5.0',
      },
      signal: ac.signal,
    });
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      failedTokens.add(token);
      return { ok: false, status: res.status, rotate: true };
    }
    if (!res.ok) return { ok: false, status: res.status, rotate: false };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, status: 0, rotate: false };
  } finally {
    clearTimeout(timer);
  }
}

async function requestWithRotation(path, paramsBuilder, cfg) {
  const attempts = Math.min(3, Math.max(1, cfg.authTokens.length));
  for (let i = 0; i < attempts; i++) {
    const token = pickToken(cfg.authTokens);
    const params = typeof paramsBuilder === 'function' ? paramsBuilder() : paramsBuilder;
    const result = await qobuzGet(path, params, token, cfg);
    if (result.ok) return result.data;
    if (!result.rotate) break;
  }
  return null;
}

export async function search(query) {
  const cfg = getQobuzConfig();
  if (!cfg.appId || !cfg.secret || !cfg.authTokens.length) return { tracks: [] };
  const q = String(query || '').trim();
  if (!q) return { tracks: [] };

  const key = `qb:${q.toLowerCase()}`;
  const cached = searchCache.get(key);
  if (cached !== undefined) return cached;

  const data = await requestWithRotation(
    '/catalog/search',
    { query: q, type: 'tracks', limit: 15 },
    cfg
  );
  const items = Array.isArray(data?.tracks?.items) ? data.tracks.items : [];
  const tracks = items.map(mapQobuzTrack).filter(Boolean);
  return searchCache.set(key, { tracks });
}

export async function resolve(id, quality) {
  const cfg = getQobuzConfig();
  if (!cfg.appId || !cfg.secret || !cfg.authTokens.length) return null;

  const rawId = String(id || '').replace(/^qb:/, '');
  if (!/^\d+$/.test(rawId)) return null;

  const cacheKey = `qb:${rawId}:${String(quality || 'LOSSLESS').toUpperCase()}`;
  const cached = streamCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const formatIds = formatIdsForQuality(quality);
  for (const formatId of formatIds) {
    const data = await requestWithRotation(
      '/track/getFileUrl',
      () => {
        const ts = Math.floor(Date.now() / 1000);
        return {
          track_id: rawId,
          format_id: formatId,
          intent: 'stream',
          request_ts: ts,
          request_sig: generateQobuzSignature(rawId, formatId, ts, cfg.secret),
        };
      },
      cfg
    );
    if (!data?.url) continue;

    const isMp3 = formatId === 5 || String(data.mime_type || '').includes('mpeg');
    const sampleRate = Number(data.sampling_rate || 0)
      ? Math.round(Number(data.sampling_rate) * 1000)
      : (formatId === 27 ? 192000 : formatId === 7 ? 96000 : 44100);
    const bitDepth = Number(data.bit_depth || 0) || (formatId >= 7 ? 24 : 16);

    const stream = isMp3
      ? {
          url: data.url,
          codec: 'mp3',
          container: 'mp3',
          manifest: 'none',
          encrypted: false,
          bitrate: 320000,
          format: 'mp3',
          quality: 'MP3 320 kbps',
          provider: 'Qobuz',
        }
      : {
          url: data.url,
          codec: 'flac',
          container: 'flac',
          manifest: 'none',
          encrypted: false,
          sampleRate,
          bitDepth,
          format: 'flac',
          quality: qualityLabel({ codec: 'flac', sampleRate, bitDepth }),
          provider: 'Qobuz',
        };
    return streamCache.set(cacheKey, stream);
  }
  return null;
}

export const qobuz = { id: PREFIX, name: 'Qobuz', isConfigured: isQobuzConfigured, search, resolve };
