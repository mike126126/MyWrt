/* MyWrt Service Worker — generated at build time from src/pwa/sw-template.js.
 *
 * Security rules (docs/PWA.md, docs/SECURITY.md):
 *  - Only the explicit PRECACHE allow-list of static build files is ever stored.
 *  - Requests outside the registration scope (e.g. /ubus, /cgi-bin/luci) are never intercepted.
 *  - Non-GET requests and any response not in the allow-list are passed through untouched
 *    and never written to Cache Storage. Session tokens therefore never reach the cache.
 *  - A new version is installed in the background and only activated when the page asks
 *    for it (SKIP_WAITING), so open forms are never interrupted by a forced reload.
 */
/* eslint-disable no-restricted-globals */
const PRECACHE = __MYWRT_PRECACHE__
const CACHE_VERSION = __MYWRT_CACHE_VERSION__
const APP_VERSION = __MYWRT_APP_VERSION__
const CACHE_PREFIX = 'mywrt-static-'
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION

const scopeUrl = new URL(self.registration.scope)
const precacheUrls = new Set(PRECACHE.map((p) => new URL(p, scopeUrl).href))
const shellUrl = new URL('./index.html', scopeUrl).href
const offlineUrl = new URL('./offline.html', scopeUrl).href

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      // Fetch every file fresh; if any single file fails the install fails and the
      // currently active version keeps serving (no partial/broken update).
      await Promise.all(
        [...precacheUrls].map(async (url) => {
          const res = await fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }))
          if (!res.ok || res.type !== 'basic') throw new Error('precache failed: ' + url + ' ' + res.status)
          await cache.put(url, res)
        }),
      )
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  const data = event.data || {}
  if (data.type === 'SKIP_WAITING') self.skipWaiting()
  else if (data.type === 'GET_VERSION' && event.ports[0])
    event.ports[0].postMessage({ version: APP_VERSION, cache: CACHE_VERSION })
})

function inScope(url) {
  return url.origin === scopeUrl.origin && url.pathname.startsWith(scopeUrl.pathname)
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (!inScope(url)) return

  if (req.mode === 'navigate') {
    // Local-first App Shell: show the cached shell immediately, data loads separately.
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME)
        const cached = (await cache.match(shellUrl)) || (await cache.match(new URL('./', scopeUrl).href))
        if (cached) return cached
        try {
          return await fetch(req)
        } catch {
          return (await cache.match(offlineUrl)) || Response.error()
        }
      })(),
    )
    return
  }

  if (url.search) return // pass-through, never stored
  const key = url.origin + url.pathname
  if (!precacheUrls.has(key)) return // pass-through, never stored
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      return (await cache.match(key)) || fetch(req)
    })(),
  )
})
