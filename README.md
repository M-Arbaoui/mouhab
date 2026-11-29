# Watchy

Watchy is a static HTML, CSS, and JavaScript application. It has no package manager dependencies, bundler, or production build step.

## Local development

The site loads its data through the serverless function at `/api/tmdb`, so a plain static file server is not enough locally. From the repository root, run the Vercel dev server:

```powershell
npx vercel dev
```

The first run asks you to link the folder to your Vercel project, and it reads the `TMDB_KEY` environment variable from the project settings (or from a local `.env` file). Open the local URL it prints.

Do not open `index.html` as a `file://` URL, and do not use `python -m http.server`: neither one provides `/api/tmdb`, so the app shell loads but no movie data appears.

## Production deployment

Deploy the repository root to Vercel (the serverless function in `api/` only runs there).

- Build command: none
- Output directory: repository root (`.`)
- Ensure all root assets and the `css/` and `js/` directories are published without changing their relative paths.

The manifest and root-scoped service worker require HTTP/HTTPS. The service worker is available at `/sw.js` and caches the app shell for offline use.

## TMDB API key

The TMDB key is not in the client code. Browser requests go to the Vercel serverless function `api/tmdb/[...path].js`, which attaches the key server-side. Set it on Vercel: Project → Settings → Environment Variables → add `TMDB_KEY` (your TMDB v3 key) → redeploy.

The proxy only allows the TMDB endpoints the app uses (`trending`, `movie`, `tv`, `search`, `discover`, `person`, `collection`, `genre`), times out after about 8 seconds, and only caches successful responses on the Vercel edge.

## Checks

Run the built-in Node.js tests with:

```powershell
node --test tests/*.test.js
```

Check JavaScript syntax with `node --check js/app.js` and `node --check sw.js`. The page loads `css/style.css` and `js/app.js` directly; there is no minification step.
