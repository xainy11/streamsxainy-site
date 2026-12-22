/**
 * Hi-res lossless audio resolver — multi-source FLAC with automatic failover.
 *
 * Sources (all public, no auth):
 *   - Monochrome  (FLAC/DASH, auto-discovered instances)
 *   - Netease     (FLAC up to 24/96 via losslessbridge + Meting)
 *   - Internet Archive (last-resort FLAC)
 *   - Deezer      (catalog only — rows resolve on any audio source)
 *
 * Shared provider code lives in server/hires/ (outside api/ so Vercel only
 * builds this one function).
 *
 *   GET /api/hires-stream?q=...&quality=LOSSLESS  → { tracks }
 *   GET /api/hires-stream?id=mc:123&quality=...  → stream descriptor
 *   GET /api/hires-stream?health=1               → per-provider status
 */

import { searchAll, resolveStream, getProviderBreakerStatus } from '../server/hires/router.js';
import {
  getCorsHeaders,
  isAuthorizedCaller,
  checkRateLimit,
  verifyProxySignature,
} from '../server/security.js';

const json = (req, res, status, body, extraHeaders = {}) => {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...getCorsHeaders(req, { methods: 'GET, OPTIONS', headers: 'Content-Type, Range' }),
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
};

async function checkProvider(key, url, { headers = {}, timeoutMs = 8000, parse } = {}) {
  const started = Date.now();
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: ac.signal });
    let reachable = res.ok;
    if (reachable && parse) {
      const body = await res.json();
      reachable = parse(body);
    }
    return { provider: key, reachable, latencyMs: Date.now() - started };
  } catch (err) {
    return { provider: key, reachable: false, latencyMs: Date.now() - started, error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

async function health() {
  const checks = await Promise.all([
    checkProvider('monochrome', 'https://raw.githubusercontent.com/monochrome-music/monochrome/main/public/instances.json', {
      parse: (b) => Array.isArray(b?.api) && b.api.length > 0,
    }),
    checkProvider('netease', 'https://api.qijieya.cn/meting/?server=netease&type=search&id=test&limit=1', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      timeoutMs: 12000,
      parse: (b) => Array.isArray(b),
    }),
    checkProvider('deezer', 'https://api.deezer.com/search?q=test&limit=1', {
      parse: (b) => Array.isArray(b?.data),
    }),
    checkProvider('archive', 'https://archive.org/advancedsearch.php?q=mediatype%3Aaudio&rows=1&output=json', {
      parse: (b) => Array.isArray(b?.response?.docs),
    }),
  ]);
  return {
    ok: checks.some((c) => c.reachable),
    audioSources: [
      'Monochrome',
      'Netease',
      'Internet Archive',
    ],
    providers: checks,
    breakers: getProviderBreakerStatus(),
  };
}

// Hosts we are willing to proxy audio from — prevents open-proxy abuse.
const PROXY_ALLOWED_SUFFIXES = [
  'akamaized.net',
  'monochrome.st',
  'qqdl.site',
  'tidal.com',
  'kinoplus.online',
  '126.net',
  'archive.org',
  'music.163.com',
  'kugou.com',
  'joox.com',
  'migu.cn',
  'audius.co',
  'deplexo.com',
  'qq.com',
  'kuwo.cn',
  'qianqian.com',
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

const MAX_PROXY_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB keeps responses fast & avoids serverless truncation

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

function sanitizeAttachmentFilename(rawName) {
  const clean = String(rawName || 'track.flac')
    .replace(/[\r\n"/\\<>:|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  return clean || 'track.flac';
}

/**
 * Stream-proxy for upstream audio URLs that lack CORS headers or direct file downloads.
 * Clamps open-ended Range requests to 2 MB chunks during streaming playback so long
 * lossless tracks stream smoothly without hitting serverless duration timeouts mid-song.
 */
async function proxyStream(req, res, targetUrl, { download = false, filename = '' } = {}) {
  if (!isProxyableHost(targetUrl)) {
    return json(req, res, 403, { error: 'host not allowed' });
  }
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: '*/*',
    'Accept-Encoding': 'identity',
  };
  const clampedRange = download ? null : clampRangeHeader(req.headers.range);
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
    'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
    ...getCorsHeaders(req, { methods: 'GET, OPTIONS', headers: 'Content-Type, Range' }),
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Disposition',
    'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
    'Cache-Control': 'no-store',
  };
  if (download) {
    const safeName = sanitizeAttachmentFilename(filename);
    const asciiName = safeName.replace(/[^\x20-\x7e]/g, '_') || 'track.flac';
    outHeaders['Content-Disposition'] = `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`;
  }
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
      ...getCorsHeaders(req, { methods: 'GET, OPTIONS', headers: 'Content-Type, Range' }),
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }
  if (req.method !== 'GET') {
    return json(req, res, 405, { error: 'method not allowed' }, { Allow: 'GET, OPTIONS' });
  }

  const url = new URL(req.url, 'http://localhost');

  const proxyTarget = url.searchParams.get('proxy');
  if (proxyTarget) {
    const rate = checkRateLimit(req, { bucket: 'hires-proxy', maxRequests: 180, windowMs: 60_000 });
    if (!rate.allowed) {
      return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': String(rate.retryAfterSec) });
    }
    const validSig = verifyProxySignature(proxyTarget, url.searchParams.get('exp'), url.searchParams.get('sig'));
    if (!validSig && !isAuthorizedCaller(req)) {
      return json(req, res, 403, { error: 'forbidden origin' });
    }
    return proxyStream(req, res, proxyTarget, {
      download: url.searchParams.get('download') === '1',
      filename: url.searchParams.get('filename') || '',
    });
  }

  if (!isAuthorizedCaller(req)) {
    return json(req, res, 403, { error: 'forbidden origin' });
  }

  const rate = checkRateLimit(req, { bucket: 'hires-api', maxRequests: 60, windowMs: 60_000 });
  if (!rate.allowed) {
    return json(req, res, 429, { error: 'too many requests' }, { 'Retry-After': String(rate.retryAfterSec) });
  }

  if (url.searchParams.get('health') === '1') {
    try {
      return json(req, res, 200, await health());
    } catch (err) {
      return json(req, res, 500, { ok: false, error: String(err?.message || err) });
    }
  }

  const directId = url.searchParams.get('id');
  if (directId) {
    const titleHint = (url.searchParams.get('title') || '').trim().slice(0, 200);
    const artistHint = (url.searchParams.get('artist') || '').trim().slice(0, 200);
    const durationRaw = Number(url.searchParams.get('duration'));
    const metaHint = titleHint
      ? {
          title: titleHint,
          artist: artistHint,
          duration: Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0,
        }
      : undefined;
    const stream = await resolveStream(directId, url.searchParams.get('quality'), metaHint);
    if (!stream) return json(req, res, 404, { error: 'not available' });
    return json(req, res, 200, stream);
  }

  const query = url.searchParams.get('q') || '';
  if (!query.trim()) {
    return json(req, res, 200, {
      name: 'xainy-hires',
      description: 'Multi-source lossless FLAC resolver with automatic failover',
      endpoints: ['?q=', '?id=', '?health=1'],
    });
  }

  try {
    const { tracks, perSource } = await searchAll(query, url.searchParams.get('quality'));
    return json(req, res, 200, { tracks }, { 'X-Addon-Sources': encodeURIComponent(JSON.stringify(perSource)) });
  } catch (err) {
    return json(req, res, 200, { tracks: [], error: String(err?.message || err) });
  }
}
