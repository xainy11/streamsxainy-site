/**
 * Mobile & extensionless YouTube audio resolver + CORS Range stream proxy.
 *
 *  GET /api/stream?id=<11-char-videoId>  -> { url, proxyPath, mimeType, bitrate, source }
 *  GET /api/stream?proxy=<https-url>      -> proxied audio stream with clamped 2 MB Range chunks & CORS
 *
 * Why proxyPath matters for phones / extensionless browsers:
 * YouTube embeds the requester's IP in googlevideo.com URLs. Resolving server-side
 * and streaming chunks through /api/stream?proxy=... ensures the upstream IP matches
 * and guarantees Access-Control-Allow-Origin + 206 Partial Content for iOS Safari / Android Chrome.
 */

import {
  getCorsHeaders,
  isAuthorizedCaller,
  checkRateLimit,
  verifyProxySignature,
  buildSignedProxyPath,
} from '../server/security.js';
import { createCircuitBreaker } from '../server/circuitBreaker.js';

const STREAM_CACHE = new Map(); // videoId -> { url, mimeType, bitrate, source, expiresAt }
const STREAM_CACHE_MAX = 400;
const STREAM_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

const upstreamBreaker = createCircuitBreaker({ failureThreshold: 3, cooldownMs: 5 * 60 * 1000 });

const MAX_PROXY_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB keeps responses fast & avoids serverless truncation

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi-libre.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://piped-api.privacy.com.de',
  'https://api.piped.yt',
];

const PROXY_ALLOWED_SUFFIXES = [
  'googlevideo.com',
  'ytimg.com',
  'ggpht.com',
  'kavin.rocks',
  'adminforge.de',
  'privacy.com.de',
  'piped.yt',
  'piped.video',
  'audius.co',
  'sndcdn.com',
  'soundcloud.cloud',
];

function isProxyableHost(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return PROXY_ALLOWED_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function clampRangeHeader(rawRange) {
  if (!rawRange) return null;
  const m = /^bytes=(\d+)-(\d*)$/i.exec(String(rawRange).trim());
  if (!m) return String(rawRange);
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : NaN;
  if (!Number.isFinite(start) || start < 0) return String(rawRange);
  if (Number.isFinite(end) && end >= start && end - start < MAX_PROXY_CHUNK_BYTES) {
    return `bytes=${start}-${end}`;
  }
  return `bytes=${start}-${start + MAX_PROXY_CHUNK_BYTES - 1}`;
}

function json(req, res, code, body, extraHeaders = {}) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...getCorsHeaders(req),
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function pickBestAudioFormat(formats) {
  if (!Array.isArray(formats) || !formats.length) return null;
  const playable = formats.filter((f) => f && typeof f.url === 'string' && f.url.startsWith('https://'));
  if (!playable.length) return null;

  // Strongly prefer audio/mp4 (AAC) because iOS Safari + Android Chrome + Web Audio all play it natively
  const mp4Audio = playable
    .filter((f) => /audio\/mp4/i.test(f.mimeType || ''))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  if (mp4Audio.length) return mp4Audio[0];

  const otherAudio = playable
    .filter((f) => /audio\//i.test(f.mimeType || ''))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  return otherAudio[0] || null;
}

const INNERTUBE_CLIENTS = [
  {
    name: 'IOS',
    headers: {
      'User-Agent': 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
      'X-YouTube-Client-Name': '5',
      'X-YouTube-Client-Version': '20.10.4',
    },
    client: {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID_VR',
    headers: {
      'User-Agent': 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      'X-YouTube-Client-Name': '28',
      'X-YouTube-Client-Version': '1.60.19',
    },
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32,
      hl: 'en',
      gl: 'US',
    },
  },
];

async function resolveFromInnerTube(videoId) {
  const available = INNERTUBE_CLIENTS.filter((p) => !upstreamBreaker.isOpen(`yt:${p.name}`));
  const targets = available.length ? available : INNERTUBE_CLIENTS;
  try {
    return await Promise.any(
      targets.map(async (profile) => {
        const breakerKey = `yt:${profile.name}`;
        try {
          const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              ...profile.headers,
            },
            body: JSON.stringify({
              videoId,
              context: { client: profile.client },
              contentCheckOk: true,
              racyCheckOk: true,
            }),
            signal: AbortSignal.timeout(4500),
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = await r.json();
          if (data?.playabilityStatus?.status !== 'OK') throw new Error('unplayable');
          const best = pickBestAudioFormat(data?.streamingData?.adaptiveFormats);
          if (!best?.url) throw new Error('no audio url');
          upstreamBreaker.recordSuccess(breakerKey);
          return {
            url: best.url,
            mimeType: best.mimeType || 'audio/mp4',
            bitrate: Number(best.bitrate) || 0,
            source: `youtube-${profile.name.toLowerCase()}`,
          };
        } catch (err) {
          upstreamBreaker.recordFailure(breakerKey, err);
          throw err;
        }
      })
    );
  } catch {
    return null;
  }
}

async function resolveFromPiped(videoId) {
  const available = PIPED_INSTANCES.filter((base) => !upstreamBreaker.isOpen(`piped:${base}`));
  const targets = available.length ? available : PIPED_INSTANCES;
  try {
    return await Promise.any(
      targets.map(async (base) => {
        const breakerKey = `piped:${base}`;
        try {
          const r = await fetch(`${base}/streams/${videoId}`, {
            signal: AbortSignal.timeout(3500),
          });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const data = await r.json();
          const streams = (data.audioStreams || []).filter((s) => s && typeof s.url === 'string' && s.url.startsWith('https://'));
          const mp4 = streams.filter((s) => /mp4|m4a/i.test(s.mimeType || s.format || '')).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          const best = mp4[0] || streams.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
          if (!best?.url) throw new Error('no stream');
          upstreamBreaker.recordSuccess(breakerKey);
          return {
            url: best.url,
            mimeType: best.mimeType || 'audio/mp4',
            bitrate: Number(best.bitrate) || 0,
            source: 'piped',
          };
        } catch (err) {
          upstreamBreaker.recordFailure(breakerKey, err);
          throw err;
        }
      })
    );
  } catch {
    return null;
  }
}

async function resolveFastStream(videoId) {
  const innerPromise = resolveFromInnerTube(videoId);
  let settled = false;
  let pipedTimer = null;

  const pipedHeadStartPromise = new Promise((resolve) => {
    pipedTimer = setTimeout(() => {
      if (settled) return resolve(null);
      resolveFromPiped(videoId).then(resolve);
    }, 600);
  });

  try {
    const first = await Promise.any([
      innerPromise.then((res) => {
        if (!res?.url) throw new Error('innertube empty');
        return res;
      }),
      pipedHeadStartPromise.then((res) => {
        if (!res?.url) throw new Error('piped empty');
        return res;
      }),
    ]);
    settled = true;
    if (pipedTimer) clearTimeout(pipedTimer);
    return first;
  } catch {
    settled = true;
    if (pipedTimer) clearTimeout(pipedTimer);
    return null;
  }
}

async function proxyAudioStream(req, res, targetUrl) {
  if (!isProxyableHost(targetUrl)) {
    return json(req, res, 403, { error: 'host not allowed' });
  }
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: '*/*',
    'Accept-Encoding': 'identity',
  };
  const clampedRange = clampRangeHeader(req.headers.range);
  if (clampedRange) headers.Range = clampedRange;

  const ac = new AbortController();
  const connectTimer = setTimeout(() => ac.abort(), 15000);
  const abortOnClose = () => {
    try { ac.abort(); } catch {}
  };
  req.on?.('close', abortOnClose);
  res.on?.('close', abortOnClose);

  let upstream;
  try {
    upstream = await fetch(targetUrl, { headers, redirect: 'follow', signal: ac.signal });
  } catch (err) {
    clearTimeout(connectTimer);
    req.off?.('close', abortOnClose);
    res.off?.('close', abortOnClose);
    if (res.headersSent || res.writableEnded) return;
    return json(req, res, 502, { error: `upstream unreachable: ${err?.message || err}` });
  }
  clearTimeout(connectTimer);

  const outHeaders = {
    'Content-Type': upstream.headers.get('content-type') || 'audio/mp4',
    ...getCorsHeaders(req),
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
    'Cache-Control': 'no-store',
  };
  for (const h of ['content-length', 'content-range']) {
    const v = upstream.headers.get(h);
    if (v) outHeaders[h === 'content-length' ? 'Content-Length' : 'Content-Range'] = v;
  }
  res.writeHead(upstream.status, outHeaders);

  if (!upstream.body) {
    req.off?.('close', abortOnClose);
    res.off?.('close', abortOnClose);
    res.end();
    return;
  }

  const reader = upstream.body.getReader();
  try {
    for (;;) {
      if (ac.signal.aborted || res.destroyed || res.writableEnded) break;
      const { done, value } = await reader.read();
      if (done) break;
      const ok = res.write(Buffer.from(value));
      if (!ok && !res.destroyed && !res.writableEnded) {
        await new Promise((resolve) => {
          const doneDrain = () => {
            res.off?.('drain', doneDrain);
            res.off?.('close', doneDrain);
            resolve();
          };
          res.once('drain', doneDrain);
          res.once('close', doneDrain);
        });
      }
    }
  } catch {
    // upstream aborted or client closed mid-stream
  } finally {
    try { await reader.cancel(); } catch {}
    req.off?.('close', abortOnClose);
    res.off?.('close', abortOnClose);
    if (!res.writableEnded) res.end();
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...getCorsHeaders(req),
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }
  if (req.method !== 'GET') {
    return json(req, res, 405, { error: 'method not allowed' });
  }

  const parsed = new URL(req.url || '/', 'http://localhost');
  const proxyTarget = (req.query?.proxy ?? parsed.searchParams.get('proxy')) || '';
  const expParam = req.query?.exp ?? parsed.searchParams.get('exp');
  const sigParam = req.query?.sig ?? parsed.searchParams.get('sig');

  if (proxyTarget) {
    const rate = checkRateLimit(req, { bucket: 'stream-proxy', maxRequests: 240, windowMs: 60_000 });
    if (!rate.allowed) {
      return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': String(rate.retryAfterSec) });
    }
    const validSig = verifyProxySignature(String(proxyTarget), expParam, sigParam);
    if (!validSig && !isAuthorizedCaller(req)) {
      return json(req, res, 403, { error: 'forbidden origin' });
    }
    return proxyAudioStream(req, res, String(proxyTarget));
  }

  if (!isAuthorizedCaller(req)) {
    return json(req, res, 403, { error: 'forbidden origin' });
  }

  const rate = checkRateLimit(req, { bucket: 'stream-resolve', maxRequests: 90, windowMs: 60_000 });
  if (!rate.allowed) {
    return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': String(rate.retryAfterSec) });
  }

  if (String(req.query?.health ?? parsed.searchParams.get('health')) === '1') {
    return json(req, res, 200, { ok: true, breakers: upstreamBreaker.getSnapshot() });
  }

  const id = String((req.query?.id ?? parsed.searchParams.get('id')) || '').trim();
  if (!/^[\w-]{11}$/.test(id)) {
    return json(req, res, 400, { error: 'bad id' });
  }

  const cached = STREAM_CACHE.get(id);
  if (cached && cached.expiresAt > Date.now()) {
    return json(req, res, 200, {
      url: cached.url,
      proxyPath: buildSignedProxyPath('/api/stream', cached.url),
      mimeType: cached.mimeType,
      bitrate: cached.bitrate,
      source: cached.source,
    });
  }

  const resolved = await resolveFastStream(id);
  if (resolved?.url) {
    if (STREAM_CACHE.size >= STREAM_CACHE_MAX) {
      STREAM_CACHE.delete(STREAM_CACHE.keys().next().value);
    }
    STREAM_CACHE.set(id, { ...resolved, expiresAt: Date.now() + STREAM_CACHE_TTL_MS });
    return json(req, res, 200, {
      url: resolved.url,
      proxyPath: buildSignedProxyPath('/api/stream', resolved.url),
      mimeType: resolved.mimeType,
      bitrate: resolved.bitrate,
      source: resolved.source,
    });
  }

  return json(req, res, 502, { error: 'no stream available' });
}