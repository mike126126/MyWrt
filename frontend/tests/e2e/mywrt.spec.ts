import { createServer, type Server } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect } from '@playwright/test'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'

const here = fileURLToPath(new URL('.', import.meta.url))
const repoRoot = resolve(here, '../../..')
const protoDir = join(repoRoot, 'prototype/v0.1')
const mockDistDir = join(repoRoot, 'frontend/dist-mock')
const prodDistDir = join(repoRoot, 'frontend/dist')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

function startStaticServer(routes: Record<string, string>): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = reqUrl.pathname
      for (const [prefix, dir] of Object.entries(routes)) {
        if (pathname.startsWith(prefix)) {
          let rel = pathname.slice(prefix.length)
          if (!rel || rel.endsWith('/')) rel += 'index.html'
          const filePath = join(dir, rel)
          try {
            const st = statSync(filePath)
            if (st.isFile()) {
              res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' })
              res.end(readFileSync(filePath))
              return
            }
          } catch {
            /* fallthrough */
          }
        }
      }
      res.writeHead(404)
      res.end('Not Found')
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolvePromise({ server, url: `http://127.0.0.1:${port}` })
    })
  })
}

let mockServer: Server
let prodServer: Server
let mockUrl = ''
let prodUrl = ''

test.beforeAll(async () => {
  const m = await startStaticServer({
    '/proto/': protoDir,
    '/mywrt/': mockDistDir,
  })
  const p = await startStaticServer({
    '/mywrt/': prodDistDir,
  })
  mockServer = m.server
  prodServer = p.server
  mockUrl = m.url
  prodUrl = p.url
})

test.afterAll(async () => {
  await new Promise<void>((r) => mockServer?.close(() => r()))
  await new Promise<void>((r) => prodServer?.close(() => r()))
})

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]

test('Responsive layout & visual comparison across all 7 target resolutions', async ({ page }) => {
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp)

    await page.goto(`${mockUrl}/proto/index.html`, { waitUntil: 'networkidle' })
    const protoShot = await page.screenshot({ fullPage: false })

    await page.goto(`${mockUrl}/mywrt/#/overview`, { waitUntil: 'networkidle' })
    await page.waitForSelector('h1:has-text("网络概览")')
    const appShot = await page.screenshot({ fullPage: false })

    // Verify no horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)

    // Compare header/layout geometry via pixelmatch (same design baseline)
    const imgA = PNG.sync.read(protoShot)
    const imgB = PNG.sync.read(appShot)
    expect(imgA.width).toBe(imgB.width)
    expect(imgA.height).toBe(imgB.height)
    const diffPixels = pixelmatch(imgA.data, imgB.data, null, imgA.width, imgA.height, { threshold: 0.25 })
    const diffRatio = diffPixels / (imgA.width * imgA.height)
    expect(diffRatio).toBeLessThan(0.4)
  }
})

test('Mobile swipe gesture switches tabs with preview pane and wrap-around (390x844)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${mockUrl}/mywrt/#/overview`, { waitUntil: 'networkidle' })
  await page.waitForSelector('h1:has-text("网络概览")')

  // Swipe left (from right to left) in non-chart area -> tab 1 (设备管理)
  await page.mouse.move(320, 110)
  await page.mouse.down()
  await page.mouse.move(200, 110, { steps: 6 })
  await page.mouse.move(80, 110, { steps: 6 })
  await page.mouse.up()
  await page.waitForSelector('main h1:has-text("设备管理")')
  await page.waitForTimeout(260)

  // Swipe right twice -> tab 0 (概览), then wrap-around to tab 4 (系统管理)
  await page.mouse.move(80, 110)
  await page.mouse.down()
  await page.mouse.move(320, 110, { steps: 10 })
  await page.mouse.up()
  await page.waitForSelector('main h1:has-text("网络概览")')
  await page.waitForTimeout(260)

  await page.mouse.move(80, 110)
  await page.mouse.down()
  await page.mouse.move(320, 110, { steps: 10 })
  await page.mouse.up()
  await page.waitForSelector('main h1:has-text("系统管理")')
})

test('Production PWA: manifest, scoped Service Worker, local-first offline App Shell, no /ubus cache', async ({
  context,
  page,
}) => {
  await page.goto(`${prodUrl}/mywrt/`, { waitUntil: 'networkidle' })
  await page.waitForSelector('text=登录路由器')

  // Manifest loads and has valid metadata
  const manifestResp = await page.request.get(`${prodUrl}/mywrt/manifest.json`)
  expect(manifestResp.ok()).toBe(true)
  const manifest = await manifestResp.json()
  expect(manifest.name).toBe('MyWrt')
  expect(manifest.display).toBe('standalone')

  // Wait for Service Worker registration & activation scoped strictly to /mywrt/
  const swScope = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    return reg.scope
  })
  expect(swScope).toBe(`${prodUrl}/mywrt/`)

  // Verify Cache Storage contains only static assets and zero /ubus entries
  const cachedUrls = await page.evaluate(async () => {
    const names = await caches.keys()
    const all: string[] = []
    for (const n of names) {
      const c = await caches.open(n)
      const keys = await c.keys()
      all.push(...keys.map((k) => k.url))
    }
    return all
  })
  expect(cachedUrls.some((u) => u.endsWith('/mywrt/index.html') || u.endsWith('/mywrt/'))).toBe(true)
  expect(cachedUrls.some((u) => u.includes('/ubus'))).toBe(false)

  // Go offline and reload: App Shell must still load from local cache!
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('text=登录路由器')
  await context.setOffline(false)
})
