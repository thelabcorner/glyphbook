/// <reference lib="webworker" />
// Service worker (built by vite-plugin-pwa with injectManifest). Caches the app shell, the Mojang
// client JARs the glyph textures come from, and Mojang's version metadata.
import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { ExpirationPlugin } from "workbox-expiration";
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";
import { RangeRequestsPlugin } from "workbox-range-requests";
import { registerRoute } from "workbox-routing";
import { CacheFirst, StaleWhileRevalidate } from "workbox-strategies";

declare const __GLYPHBOOK_BUILD_ID__: string;
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

// A new build takes over on the next load instead of waiting for every tab to close.
self.skipWaiting();
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// injectManifest can mark the single-file index as revisionless. Stamp it with the build ID so changes
// to metadata or the analytics tag invalidate the offline shell and reach returning visitors.
const appShellManifest = self.__WB_MANIFEST.map((entry) => {
  const file = typeof entry === "string" ? { url: entry, revision: null } : entry;
  return file.url === "index.html" ? { ...file, revision: __GLYPHBOOK_BUILD_ID__ } : file;
});
precacheAndRoute(appShellManifest);
cleanupOutdatedCaches();

const MOJANG_HOST = /(^|\.)mojang\.com$/;

// Client JARs are addressed by their SHA-1, so a cached copy never goes stale. The whole file is cached once and the
// page's byte-range reads are answered from that copy (RangeRequestsPlugin slices it). A range that misses the cache
// goes to Mojang unchanged, and its partial response is not stored.
registerRoute(
  ({ url, request }) => request.method === "GET" && MOJANG_HOST.test(url.hostname) && url.pathname.endsWith(".jar"),
  new CacheFirst({
    cacheName: "mojang-jars",
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new RangeRequestsPlugin(),
      // Bounded: a few jars cover the versions people actually browse; older ones are re-fetched when needed.
      new ExpirationPlugin({ maxEntries: 8, purgeOnQuotaError: true }),
    ],
  }),
);

// Version manifests and per-version metadata are small and change rarely: serve the cached copy and refresh it behind.
registerRoute(
  ({ url }) => MOJANG_HOST.test(url.hostname) && /\.json$/.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: "mojang-meta",
    plugins: [new CacheableResponsePlugin({ statuses: [200] }), new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 })],
  }),
);
