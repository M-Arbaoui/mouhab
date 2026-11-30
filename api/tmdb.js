/* ═══════════════════════════════════════════════
   Watchy. — api/tmdb.js
   Vercel serverless function (rewritten from /api/tmdb/*).
   Proxy for the TMDB API. The browser calls
   /api/tmdb/<tmdb-path>?<params> and this function adds
   the API key server-side from the TMDB_KEY
   environment variable, so the key never ships in
   the client JavaScript.

   Setup on Vercel:
     Project → Settings → Environment Variables →
     add TMDB_KEY = <your TMDB v3 API key> → redeploy.
   ═══════════════════════════════════════════════ */

const TMDB_BASE = 'https://api.themoviedb.org/3';

// Timeout for the upstream TMDB request, so a slow TMDB does not hang
// the function. Overridable via env, e.g. TMDB_TIMEOUT_MS=5000.
const TMDB_TIMEOUT_MS = Number(process.env.TMDB_TIMEOUT_MS || 8000);

// Only plain TMDB endpoint paths (e.g. /trending/movie/week,
// /search/multi, /movie/550, /tv/1399/season/1) are proxied.
// This keeps the function from being usable as an open proxy.
const PATH_RE = /^\/[A-Za-z0-9_\/-]+$/;

// Allowlist of TMDB top-level endpoints the app actually uses.
// Anything else (or anything outside api.themoviedb.org) is rejected.
const ALLOWED_TOP = new Set([
  'trending',
  'movie',
  'tv',
  'search',
  'discover',
  'person',
  'collection',
  'genre',
]);

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const key = process.env.TMDB_KEY;
  if (!key) {
    res.status(500).json({ error: 'TMDB_KEY is not set on the server' });
    return;
  }

  // req.query.path is everything after /api/tmdb/, as an array of
  // segments (via vercel.json rewrite). Join it back into the TMDB path.
  const segs = req.query.path;
  const tmdbPath = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  const top = tmdbPath.split('/')[1] || '';
  if (!PATH_RE.test(tmdbPath) || tmdbPath.includes('..') || !ALLOWED_TOP.has(top)) {
    res.status(400).json({ error: 'Bad path' });
    return;
  }

  const url = new URL(`${TMDB_BASE}${tmdbPath}`);
  url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(req.query)) {
    if (k === 'path' || k === 'api_key') continue;
    url.searchParams.set(k, String(v));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TMDB_TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const body = await r.text();
    // Cache only successful TMDB responses on Vercel's edge for 10
    // minutes, serve stale for a day while revalidating. Errors are
    // never cached, so one temporary failure does not stick around.
    if (r.ok) {
      res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
    res.status(r.status).send(body);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      res.status(504).json({ error: 'TMDB request timed out' });
    } else {
      res.status(502).json({ error: 'TMDB request failed' });
    }
  } finally {
    clearTimeout(timer);
  }
};
