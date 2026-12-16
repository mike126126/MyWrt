/* MyWrt root-scope worker. The scope is not a cache allow-list.
 * Never cache dynamic root/LuCI/RPC/auth responses or intercept their non-GET requests.
 */
/* eslint-disable no-restricted-globals */
const PRECACHE = __MYWRT_PRECACHE__
const CACHE_VERSION = __MYWRT_CACHE_VERSION__
const APP_VERSION = __MYWRT_APP_VERSION__
const CACHE_PREFIX = 'mywrt-static-'
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION
const origin = self.location.origin
const precacheUrls = new Set(PRECACHE.map((p) => new URL(p, origin).href))
const shellUrl = new URL('/luci-static/mywrt/index.html', origin).href
const offlineUrl = new URL('/luci-static/mywrt/offline.html', origin).href

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    try {
      await Promise.all([...precacheUrls].map(async (url) => {
        const res = await fetch(new Request(url, { cache: 'reload', credentials: 'omit', redirect: 'error' }))
        if (!res.ok || res.type !== 'basic' || res.url !== url)
          throw new Error('precache failed: ' + url)
        await cache.put(url, res)
      }))
    } catch (e) {
      await caches.delete(CACHE_NAME)
      throw e
    }
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  const data = event.data || {}
  if (data.type === 'SKIP_WAITING') self.skipWaiting()
  else if (data.type === 'GET_VERSION' && event.ports[0])
    event.ports[0].postMessage({ version: APP_VERSION, cache: CACHE_VERSION })
})

async function rootNavigation(req) {
  // Verify current UCI theme on every online root navigation. A stale worker must
  // never replace another theme's homepage. Only immutable shell/assets are cached.
  let response
  // A reachable network does not imply a reachable router. Bound the wait
  // rather than allowing a dead LAN/VPN route to block standalone startup.
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 2500)
  try {
    response = await fetch(req, { cache: 'no-store', signal: ctrl.signal })
  } catch {
    const cache = await caches.open(CACHE_NAME)
    return (await cache.match(shellUrl)) || (await cache.match(offlineUrl)) || Response.error()
  } finally {
    clearTimeout(timer)
  }
  if (response.ok && response.headers.get('X-MyWrt-Shell') === '1') {
    const cache = await caches.open(CACHE_NAME)
    return (await cache.match(shellUrl)) || response
  }
  // A successful non-MyWrt root or a redirect means the router changed theme.
  // Return it untouched; do not unregister on a transient server error.
  if (response.ok || response.type === 'opaqueredirect' || response.redirected) {
    await self.registration.unregister()
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX)).map((k) => caches.delete(k)))
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== origin) return
  if (req.mode === 'navigate') {
    if (url.pathname === '/') event.respondWith(rootNavigation(req))
    return
  }
  if (url.search || !precacheUrls.has(url.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    return (await cache.match(url.href)) || fetch(req)
  })())
})
