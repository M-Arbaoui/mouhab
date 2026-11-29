/* ═══════════════════════════════════════════════
   Watchy. — api/tmdb/[...path].js
   Vercel serverless function (catch-all route).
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

// Only plain TMDB endpoint paths (e.g. /trending/movie/week,
// /search/multi, /movie/550, /tv/1399/season/1) are proxied.
// This keeps the function from being usable as an open proxy.
const PATH_RE = /^\/[A-Za-z0-9_\/-]+$/;

export default async function handler(req, res) {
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
  // segments (Vercel catch-all route). Join it back into the TMDB path.
  const segs = req.query.path;
  const tmdbPath = '/' + (Array.isArray(segs) ? segs.join('/') : String(segs || ''));
  if (!PATH_RE.test(tmdbPath) || tmdbPath.includes('..')) {
    res.status(400).json({ error: 'Bad path' });
    return;
  }

  const url = new URL(`${TMDB_BASE}${tmdbPath}`);
  url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(req.query)) {
    if (k === 'path' || k === 'api_key') continue;
    url.searchParams.set(k, String(v));
  }

  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await r.text();
    // Cache TMDB responses on Vercel's edge for 10 minutes, serve stale
    // for a day while revalidating. Same data for everyone, so this is
    // safe and it keeps TMDB rate limits far away.
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=86400');
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
    res.status(r.status).send(body);
  } catch (_) {
    res.status(502).json({ error: 'TMDB request failed' });
  }
}
