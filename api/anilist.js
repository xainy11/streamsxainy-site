/**
 * AniList GraphQL proxy — prevents browser CORS errors on 429/5xx responses
 * and shields against upstream rate limits via short-TTL caching + single-flight dedupe.
 */

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;

const responseCache = new Map();
const inFlight = new Map();

function hashBody(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return `${h >>> 0}:${str.length}`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const bodyObj = req.body && typeof req.body === 'object' ? req.body : {};
  const query = typeof bodyObj.query === 'string' ? bodyObj.query.trim() : '';
  const variables = bodyObj.variables && typeof bodyObj.variables === 'object' ? bodyObj.variables : {};

  if (!query) {
    return res.status(400).json({ error: 'Missing GraphQL query' });
  }

  const serialized = JSON.stringify({ query, variables });
  const key = hashBody(serialized);

  const cached = responseCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    res.setHeader('x-anilist-cache', 'HIT');
    return res.status(200).json(cached.payload);
  }

  if (inFlight.has(key)) {
    try {
      const payload = await inFlight.get(key);
      return res.status(200).json(payload);
    } catch (err) {
      return res.status(err?.status || 502).json({ error: err?.message || 'AniList request failed' });
    }
  }

  const work = (async () => {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const upstream = await fetch(ANILIST_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': 'StreamHub/1.0 (+https://xainy.me)',
          },
          body: serialized,
        });

        const text = await upstream.text();
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }

        if (upstream.status === 429 && attempt === 0) {
          const retryAfter = Math.min(2000, (Number(upstream.headers.get('retry-after')) || 1) * 1000);
          await new Promise((r) => setTimeout(r, retryAfter));
          continue;
        }

        if (!upstream.ok || !json) {
          const err = new Error(json?.errors?.[0]?.message || `AniList upstream HTTP ${upstream.status}`);
          err.status = upstream.status || 502;
          throw err;
        }

        if (json.errors?.length && !json.data) {
          const err = new Error(json.errors[0]?.message || 'AniList GraphQL error');
          err.status = 502;
          throw err;
        }

        if (responseCache.size >= CACHE_MAX) {
          const oldest = responseCache.keys().next().value;
          if (oldest) responseCache.delete(oldest);
        }
        responseCache.set(key, { at: Date.now(), payload: json });
        return json;
      } catch (e) {
        lastErr = e;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    }
    throw lastErr || new Error('AniList request failed');
  })();

  inFlight.set(key, work);
  try {
    const payload = await work;
    return res.status(200).json(payload);
  } catch (err) {
    // Serve stale cache if upstream temporarily fails
    if (cached?.payload) {
      res.setHeader('x-anilist-cache', 'STALE');
      return res.status(200).json(cached.payload);
    }
    return res.status(err?.status || 502).json({ error: err?.message || 'AniList unavailable' });
  } finally {
    inFlight.delete(key);
  }
}
