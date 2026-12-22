import { monochrome } from './providers/monochrome.js';
import { netease } from './providers/netease.js';
import { deezer } from './providers/deezer.js';
import { archive } from './providers/archive.js';
import { kugou, joox, migu } from './providers/meting.js';
import { streamCache, createCache } from './cache.js';
import { createCircuitBreaker } from '../circuitBreaker.js';

// Public lossless/high sources (Monochrome, Netease, Meting, Internet Archive)
const AUDIO_SOURCES = [monochrome, netease, kugou, joox, migu, archive];
const CATALOGUE_SOURCES = [monochrome, netease, deezer, kugou, joox, migu, archive];

const providerBreaker = createCircuitBreaker({ failureThreshold: 3, cooldownMs: 5 * 60 * 1000 });
const metaCache = createCache(60 * 60 * 1000, 2000);

export function getProviderBreakerStatus() {
  return providerBreaker.getSnapshot();
}

function decodeRow(row) {
  const { _isrc, _hiRes, _maxSampleRate, ...rest } = row;
  return rest;
}

function tierKey(raw) {
  const q = String(raw || 'LOSSLESS').toUpperCase();
  if (q.includes('HIGH')) return 'HIGH';
  if (q.includes('LOW')) return 'LOW';
  return 'LOSSLESS';
}

export async function searchAll(query, quality) {
  const activeSources = CATALOGUE_SOURCES.filter((p) => !providerBreaker.isOpen(p.id));
  const sourcesToQuery = activeSources.length ? activeSources : CATALOGUE_SOURCES;
  const results = await Promise.allSettled(sourcesToQuery.map((p) => p.search(query, quality)));
  const tracks = [];
  const seen = new Set();
  const perSource = {};
  for (let i = 0; i < results.length; i++) {
    const provider = sourcesToQuery[i];
    const result = results[i];
    if (result.status === 'rejected') {
      providerBreaker.recordFailure(provider.id, result.reason);
      perSource[provider.id] = { ok: false, count: 0 };
      continue;
    }
    if (!result.value?.tracks?.length) {
      perSource[provider.id] = { ok: true, count: 0 };
      continue;
    }
    providerBreaker.recordSuccess(provider.id);
    perSource[provider.id] = { ok: true, count: result.value.tracks.length };
    for (const row of result.value.tracks) {
      const key = `${row.title.toLowerCase()}|${row.artist.toLowerCase()}|${row.duration || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const decoded = decodeRow(row);
      metaCache.set(decoded.id, {
        title: decoded.title,
        artist: decoded.artist,
        duration: decoded.duration || 0,
      });
      tracks.push(decoded);
      if (tracks.length >= 40) break;
    }
  }
  return { tracks, perSource };
}

export async function resolveStream(id, quality, metaHint) {
  const raw = String(id || '');
  const providerId = raw.includes(':') ? raw.split(':')[0] : '';
  if (metaHint?.title) {
    metaCache.set(raw, {
      title: String(metaHint.title),
      artist: String(metaHint.artist || ''),
      duration: Number(metaHint.duration) || 0,
    });
  }
  const cached = streamCache.get(`final:${raw}:${tierKey(quality)}`);
  if (cached !== undefined) return cached;
  const own = AUDIO_SOURCES.find((p) => p.id === providerId);
  if (own && !providerBreaker.isOpen(own.id)) {
    try {
      const resolved = await own.resolve(raw, quality);
      if (resolved) {
        providerBreaker.recordSuccess(own.id);
        return streamCache.set(`final:${raw}:${tierKey(quality)}`, resolved);
      }
    } catch (err) {
      providerBreaker.recordFailure(own.id, err);
    }
  }
  const cross = await crossResolve(raw, quality, metaHint);
  if (cross) return streamCache.set(`final:${raw}:${tierKey(quality)}`, cross);
  return null;
}

async function crossResolve(id, quality, metaHint) {
  const providerId = id.includes(':') ? id.split(':')[0] : '';
  let meta = metaCache.get(id) || (metaHint?.title ? metaHint : null);
  if (!meta && providerId === deezer.id) {
    const dzMeta = await deezer.getTrack(id);
    if (dzMeta) {
      meta = { title: dzMeta.title, artist: dzMeta.artist, duration: dzMeta.duration };
    }
  }
  if (!meta || !meta.title) return null;
  const cleanTitle = String(meta.title)
    .replace(/\s*[\(\[](?:feat|ft|with|prod)[^)\]]*[\)\]]/gi, '')
    .trim();
  const query = `${meta.artist} ${cleanTitle || meta.title}`.trim();
  const activeCandidates = AUDIO_SOURCES.filter((p) => p.id !== providerId && !providerBreaker.isOpen(p.id));
  const candidates = activeCandidates.length ? activeCandidates : AUDIO_SOURCES.filter((p) => p.id !== providerId);
  const probes = await Promise.allSettled(candidates.map((source) => source.search(query, quality)));
  for (let i = 0; i < candidates.length; i++) {
    const source = candidates[i];
    const probe = probes[i];
    if (probe.status !== 'fulfilled') {
      providerBreaker.recordFailure(source.id, probe.reason);
      continue;
    }
    const best = pickBestMatch(probe.value?.tracks || [], meta);
    if (!best) continue;
    try {
      const resolved = await source.resolve(best.id, quality);
      if (resolved) {
        providerBreaker.recordSuccess(source.id);
        return resolved;
      }
    } catch (err) {
      providerBreaker.recordFailure(source.id, err);
    }
  }
  return null;
}

function pickBestMatch(rows, meta) {
  let best = null;
  let bestScore = 0;
  for (const row of rows) {
    if (norm(row.title) !== norm(meta.title)) continue;
    if (!artistsOverlap(row.artist, meta.artist)) continue;
    let score = 60;
    if (meta.duration && row.duration) {
      const drift = Math.abs(row.duration - meta.duration);
      if (drift <= 3) score += 40;
      else if (drift <= 10) score += 20;
      else if (drift <= 45) score += 8;
      else continue;
    } else {
      score += 15;
    }
    if (score > bestScore) {
      bestScore = score;
      best = row;
    }
  }
  return best;
}

function norm(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function artistsOverlap(a, b) {
  const parts = (v) => String(v || '')
    .split(/\s*(?:,|;|&|\bfeat\.?\b|\bft\.?\b|\band\b|\bx\b)\s*/i)
    .map((p) => norm(p))
    .filter((p) => p.length > 2);
  const pa = parts(a);
  const pb = parts(b);
  if (!pa.length || !pb.length) return false;
  if (pa.includes(pb[0]) || pb.includes(pa[0])) return true;
  const reversed = (name) => name.split(' ').reverse().join(' ');
  return pa.some((x) => pb.some((y) => x === y || reversed(x) === reversed(y)));
}
