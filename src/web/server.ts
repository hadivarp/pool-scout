import { createServer } from 'node:http';
import { loadConfig } from '../config.ts';
import { Store } from '../db/index.ts';
import { makeProvider } from '../providers/index.ts';
import { renderPage, type PageData } from './view.ts';

/**
 * A read-only web view of what the scout has already stored.
 *
 * It opens no write path: the store methods it calls are SELECTs, and there
 * is no route that takes a body. It binds to a configurable host, defaulting
 * to loopback, so putting it on the public internet is a deliberate act
 * (a reverse proxy in front) rather than something that happens by running it.
 */

const CACHE_MS = 15_000;

export async function buildPage(store: Store, attribution: string): Promise<PageData> {
  const [pools, briefs] = await Promise.all([store.recentScored(25), store.recentBriefs(5)]);
  return { generatedAt: new Date().toISOString(), attribution, pools, briefs, backtest: null };
}

export async function startServer(): Promise<{ port: number; close: () => Promise<void> }> {
  const cfg = loadConfig();
  if (!cfg.databaseUrl) throw new Error('the web view needs DATABASE_URL');
  const store = new Store(cfg.databaseUrl);
  const attribution = makeProvider(cfg).attribution;

  // The page is rebuilt at most this often. Every viewer otherwise costs a
  // full join across findings, and the data only changes once a scan lands.
  let cached: { at: number; html: string } | null = null;

  const server = createServer((req, res) => {
    void (async () => {
      const url = req.url ?? '/';
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' }).end('method not allowed');
        return;
      }
      if (url.startsWith('/health')) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('ok');
        return;
      }
      if (url !== '/' && !url.startsWith('/?')) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
        return;
      }
      try {
        if (cached === null || Date.now() - cached.at > CACHE_MS) {
          cached = { at: Date.now(), html: renderPage(await buildPage(store, attribution)) };
        }
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=15',
          // The page embeds no inline script and loads only the portfolio's
          // stylesheet and its two font hosts.
          'content-security-policy':
            "default-src 'none'; style-src https://hadivarp.github.io https://api.fontshare.com https://fonts.googleapis.com 'unsafe-inline'; font-src https://cdn.fontshare.com https://fonts.gstatic.com; img-src 'self' data:",
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
        }).end(cached.html);
      } catch (err) {
        // The reason stays in the log; a visitor gets no detail of the
        // database behind the page.
        console.error('web view failed to render:', err instanceof Error ? err.message : err);
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('temporarily unavailable');
      }
    })();
  });

  await new Promise<void>((resolve) => server.listen(cfg.web.port, cfg.web.host, resolve));
  return {
    port: cfg.web.port,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startServer();
  const cfg = loadConfig();
  console.log(`pool-scout web view listening on ${cfg.web.host}:${port}`);
}
