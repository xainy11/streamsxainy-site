import crypto from 'node:crypto';

/**
 * Shared security helpers for Xainy serverless proxy routes (/api/stream, /api/hires-stream).
 * - Origin validation (prevents arbitrary third-party cross-origin abuse)
 * - Per-IP sliding-window rate limiting
 * - Short-lived HMAC-signed proxy URL tokens
 * - Safe CORS headers scoped to allowed origins
 */

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);
const DEFAULT_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function getSigningSecret() {
  const configured = process.env.PROXY_SIGNING_SECRET;
  if (configured && configured.trim().length >= 16) {
    return Buffer.from(configured.trim(), 'utf8');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

const ALLOWED_EXACT_HOSTS = new Set([
  'xainy.me',
  'www.xainy.me',
  'localhost',
  '127.0.0.1',
  '[::1]',
]);

const ALLOWED_HOST_SUFFIXES = [
  '.xainy.me',
  '.vercel.app',
  '.run.app',
];

function extractHost(urlOrOrigin) {
  try {
    const parsed = new URL(urlOrOrigin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function isAllowedOrigin(originOrReferer, reqHost = '') {
  if (!originOrReferer) return false;
  const host = extractHost(originOrReferer);
  if (!host) return false;
  const normalizedReqHost = String(reqHost || '').split(':')[0].trim().toLowerCase();
  if (normalizedReqHost && host === normalizedReqHost) return true;
  if (ALLOWED_EXACT_HOSTS.has(host)) return true;
  return ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function getCorsHeaders(req, { methods = 'GET, OPTIONS', headers = 'Content-Type, Range' } = {}) {
  const origin = req.headers?.origin || '';
  const reqHost = req.headers?.['x-forwarded-host'] || req.headers?.host || '';
  const allowedOrigin = origin && isAllowedOrigin(origin, reqHost) ? origin : '';

  const out = {
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': headers,
    'Vary': 'Origin',
  };
  if (allowedOrigin) {
    out['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return out;
}

export function isAuthorizedCaller(req) {
  const origin = String(req.headers?.origin || '');
  const referer = String(req.headers?.referer || '');
  const reqHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '');
  const secFetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();

  // Explicit cross-site browser requests from unknown origins are always blocked
  if (origin) return isAllowedOrigin(origin, reqHost);
  if (referer) return isAllowedOrigin(referer, reqHost);
  if (secFetchSite === 'same-origin' || secFetchSite === 'same-site') {
    return true;
  }
  // Allow only true loopback requests without Origin/Referer (local dev / health checks)
  const hostOnly = reqHost.split(':')[0].trim().toLowerCase();
  return hostOnly === 'localhost' || hostOnly === '127.0.0.1' || hostOnly === '[::1]';
}

export function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();
  return req.socket?.remoteAddress || 'unknown';
}

const rateBuckets = new Map();
const MAX_RATE_BUCKETS = 2000;

export function checkRateLimit(req, { bucket = 'default', maxRequests = 120, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const key = `${bucket}:${getClientIp(req)}`;
  let entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      // Drop expired or oldest bucket to bound memory
      for (const [k, v] of rateBuckets) {
        if (v.resetAt <= now || rateBuckets.size >= MAX_RATE_BUCKETS) {
          rateBuckets.delete(k);
          if (rateBuckets.size < MAX_RATE_BUCKETS * 0.85) break;
        }
      }
    }
    entry = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, entry);
  }
  entry.count += 1;
  const remaining = Math.max(0, maxRequests - entry.count);
  const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  return {
    allowed: entry.count <= maxRequests,
    remaining,
    retryAfterSec,
  };
}

export function signProxyUrl(targetUrl, ttlMs = DEFAULT_TOKEN_TTL_MS) {
  const exp = Date.now() + ttlMs;
  const payload = `${exp}.${targetUrl}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return { exp, sig };
}

export function verifyProxySignature(targetUrl, expRaw, sigRaw) {
  if (!targetUrl || !expRaw || !sigRaw) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${exp}.${targetUrl}`)
    .digest('base64url');
  try {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(String(sigRaw), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function buildSignedProxyPath(basePath, targetUrl, ttlMs = DEFAULT_TOKEN_TTL_MS) {
  const { exp, sig } = signProxyUrl(targetUrl, ttlMs);
  return `${basePath}?proxy=${encodeURIComponent(targetUrl)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}
