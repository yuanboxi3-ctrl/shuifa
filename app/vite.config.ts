/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function walkRelative(rootDir: string, curDir = rootDir): string[] {
  if (!fs.existsSync(curDir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkRelative(rootDir, full));
    } else {
      out.push('./' + path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

/** Auto-generates dist/sw.js with all built static & offline statute JSON files. */
function generateOfflineServiceWorker(): Plugin {
  return {
    name: 'shuifatong-offline-sw',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(distDir)) return;

      const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8')) as {
        version: string;
      };
      const allFiles = walkRelative(distDir)
        .filter((p) => !p.endsWith('/sw.js') && !p.endsWith('/.nojekyll') && !p.endsWith('.map'))
        .sort();

      const lawAssets = allFiles.filter((p) => p.startsWith('./data/laws/'));
      const coreAssets = ['./', ...allFiles.filter((p) => !p.startsWith('./data/laws/'))];

      const hash = crypto
        .createHash('md5')
        .update(pkg.version + '|' + coreAssets.join('|') + '|' + lawAssets.length)
        .digest('hex')
        .slice(0, 8);
      const cacheName = `shuifatong-v${pkg.version}-${hash}`;

      const swSource = `/* 水法通离线 Service Worker (${cacheName}) - 自动生成 */
const CACHE_NAME = ${JSON.stringify(cacheName)};
const CORE_ASSETS = ${JSON.stringify(coreAssets)};
const LAW_ASSETS = ${JSON.stringify(lawAssets)};
const ALL_ASSETS = [...CORE_ASSETS, ...LAW_ASSETS];

async function cacheInBatches(cache, urls, batchSize, onProgress) {
  let done = 0;
  for (let i = 0; i < urls.length; i += batchSize) {
    const slice = urls.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async (url) => {
        try {
          const hit = await cache.match(url);
          if (!hit) {
            const res = await fetch(url, { cache: 'no-cache' });
            if (res.ok) await cache.put(url, res);
          }
        } catch (_err) {
          // Ignore transient offline errors; retried on next open
        } finally {
          done += 1;
        }
      }),
    );
    if (onProgress) onProgress(done, urls.length);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('shuifatong-') && k !== CACHE_NAME).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
      // Silently warm all 44 law shards in the background for Airplane Mode readiness
      const cache = await caches.open(CACHE_NAME);
      cacheInBatches(cache, LAW_ASSETS, 6).catch(() => {});
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept cross-origin requests (e.g. DeepSeek/Qwen AI API calls)
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first with instant cached index.html fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
        }),
    );
    return;
  }

  // Same-origin static & offline dataset: cache-first, fill cache on miss
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    }),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'PRECACHE_ALL') {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        await cacheInBatches(cache, ALL_ASSETS, 6, (cached, total) => {
          if (port) port.postMessage({ type: 'PRECACHE_PROGRESS', cached, total, done: false });
        });
        if (port) port.postMessage({ type: 'PRECACHE_PROGRESS', cached: ALL_ASSETS.length, total: ALL_ASSETS.length, done: true });
      })(),
    );
  }
  if (data.type === 'GET_CACHE_STATUS') {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        let cachedCount = 0;
        for (const u of ALL_ASSETS) {
          if (await cache.match(u)) cachedCount += 1;
        }
        if (port) port.postMessage({ type: 'CACHE_STATUS', cachedCount, totalExpected: ALL_ASSETS.length, cacheName: CACHE_NAME });
      })(),
    );
  }
});
`;
      fs.writeFileSync(path.join(distDir, 'sw.js'), swSource, 'utf-8');
      console.log(`[shuifatong-offline-sw] Generated sw.js (${cacheName}): ${coreAssets.length} core + ${lawAssets.length} law shards`);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), generateOfflineServiceWorker()],
  server: {
    port: 5173,
    host: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
