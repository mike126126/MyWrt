import { createServer, type Server } from 'node:http'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, type Page } from '@playwright/test'
import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'

const here = fileURLToPath(new URL('.', import.meta.url))
const repoRoot = resolve(here, '../../..')
const protoDir = join(repoRoot, 'prototype/v0.1')
const mockDistDir = join(repoRoot, 'frontend/dist-mock')
const prodDistDir = join(repoRoot, 'frontend/dist')
const reportDir = join(repoRoot, 'frontend/test-results/visual-report')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

let mywrtSelected = true
let rootUnresponsive = false
let workerRevision = ''
let failPrecache = false

function startStaticServer(routes: Record<string, string>, production = false): Promise<{ server: Server; url: string }> {
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      const pathname = reqUrl.pathname
      if (pathname === '/' || (production && pathname === '/mywrt-sw.js')) {
        if (pathname === '/' && production && rootUnresponsive) {
          // Deliberately leave the connection unanswered until the worker aborts.
          req.on('close', () => res.destroy())
          return
        }
        if (pathname === '/' && production && !mywrtSelected) {
          res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          res.end('<html><body>Other theme</body></html>')
          return
        }
        const dir = production ? prodDistDir : mockDistDir
        res.writeHead(200, pathname === '/'
          ? { 'Content-Type': 'text/html; charset=utf-8', 'X-MyWrt-Shell': '1', 'Cache-Control': 'no-store' }
          : { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
        const body=readFileSync(join(dir, pathname === '/' ? 'index.html' : 'sw.js'),'utf8')
        res.end(production&&pathname==='/mywrt-sw.js'&&workerRevision?body.replace(/const CACHE_VERSION = "[0-9a-f]+"/,'const CACHE_VERSION = "'+workerRevision+'"'):body)
        return
      }
      if(production&&failPrecache&&pathname==='/luci-static/mywrt/index.html'){res.writeHead(503);res.end('temporary update failure');return}
      if (pathname === '/ubus' || pathname.startsWith('/cgi-bin/luci')) {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        res.end('native endpoint')
        return
      }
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

interface VisualMetric {
  caseName: string
  viewport: string
  headerDiffPct: number
  fullViewportDiffPct: number
  targetPct: number
  withinTarget: boolean
  reason?: string
}

const visualMetrics: VisualMetric[] = []

test.beforeAll(async () => {
  mkdirSync(reportDir, { recursive: true })
  const m = await startStaticServer({
    '/proto/': protoDir,
    '/luci-static/mywrt/': mockDistDir,
  })
  const p = await startStaticServer({
    '/luci-static/mywrt/': prodDistDir,
  }, true)
  mockServer = m.server
  prodServer = p.server
  mockUrl = m.url
  prodUrl = p.url
})

test.afterAll(async () => {
  writeFileSync(join(reportDir, 'visual-report.json'), JSON.stringify(visualMetrics, null, 2))
  await new Promise<void>((r) => mockServer?.close(() => r()))
  await new Promise<void>((r) => prodServer?.close(() => r()))
})

async function compareBuffers(
  name: string,
  protoBuf: Uint8Array,
  appBuf: Uint8Array,
): Promise<{ diffPct: number }> {
  const imgA = PNG.sync.read(protoBuf)
  const imgB = PNG.sync.read(appBuf)
  const width = Math.min(imgA.width, imgB.width)
  const height = Math.min(imgA.height, imgB.height)
  const diff = new PNG({ width, height })
  const diffPixels = pixelmatch(imgA.data, imgB.data, diff.data, width, height, { threshold: 0.15 })
  const diffPct = Number(((diffPixels / (width * height)) * 100).toFixed(2))
  writeFileSync(join(reportDir, `${name}-proto.png`), protoBuf)
  writeFileSync(join(reportDir, `${name}-app.png`), appBuf)
  writeFileSync(join(reportDir, `${name}-diff.png`), PNG.sync.write(diff))
  return { diffPct }
}

async function captureMaskedRegions(page: Page, selectors: string[]): Promise<Uint8Array> {
  // Mask dynamic live data areas (real-time SVG plot, status badge text, live device rows)
  // so layout, header, nav, colors, spacing, and static module cards are measured accurately.
  const masks = selectors.map((sel) => page.locator(sel))
  return await page.screenshot({ fullPage: false, mask: masks, maskColor: '#e5e7eb' })
}

const FIVE_PAGES = [
  { idx: 0, key: 'overview', heading: '网络概览', route: '/overview' },
  { idx: 1, key: 'devices', heading: '设备管理', route: '/devices' },
  { idx: 2, key: 'network', heading: '网络设置', route: '/network' },
  { idx: 3, key: 'applications', heading: '应用管理', route: '/applications' },
  { idx: 4, key: 'system', heading: '系统管理', route: '/system' },
] as const

test('Visual comparison across all 5 primary pages (desktop 1440x900 & mobile 390x844)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })

  for (const vp of [
    { width: 1440, height: 900, tag: '1440x900' },
    { width: 390, height: 844, tag: '390x844' },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height })

    for (const tab of FIVE_PAGES) {
      // 1. Prototype screenshot
      await page.goto(`${mockUrl}/proto/index.html`, { waitUntil: 'networkidle' })
      if (tab.idx > 0) {
        await page.evaluate((i) => {
          ;(window as unknown as { go: (n: number) => void }).go(i)
        }, tab.idx)
      }
      await page.waitForSelector(`h1:has-text("${tab.heading}")`)
      // Brand replacement is explicitly approved; keep comparison of all other layout pixels.
      const protoHeader = await page.locator('header').screenshot({ mask: [page.locator('header .brand svg')], maskColor: '#e5e7eb' })
      const protoFull = await captureMaskedRegions(page, ['.plot', '.metrics', '.rings', '.good', '.status-dot', '.note', '.avatar', 'header .brand svg, header .mywrt-brand-logo'])

      // 2. Formal app screenshot
      await page.goto(`${mockUrl}/#${tab.route}`, { waitUntil: 'networkidle' })
      await page.waitForSelector(`main h1:has-text("${tab.heading}")`)
      const appHeader = await page.locator('header').screenshot({ mask: [page.locator('header .mywrt-brand-logo')], maskColor: '#e5e7eb' })
      const mark = page.locator('header .mywrt-brand-logo')
      await expect(mark).toBeVisible()
      expect(await mark.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0 && el.naturalWidth === el.naturalHeight)).toBe(true)
      const bounds = await mark.boundingBox()
      expect(bounds?.width).toBe(vp.width <= 760 ? 34 : 39)
      expect(bounds?.height).toBe(bounds?.width)
      const appFull = await captureMaskedRegions(page, ['.plot', '.metrics', '.rings', '.good', '.status-dot', '.note', '.avatar', 'header .brand svg, header .mywrt-brand-logo'])

      const headerRes = await compareBuffers(`${tab.key}-${vp.tag}-header`, protoHeader, appHeader)
      const fullRes = await compareBuffers(`${tab.key}-${vp.tag}-full`, protoFull, appFull)

      const reason =
        fullRes.diffPct > 5
          ? '正式工程在设备/网络/应用/系统页新增了真实只读状态区（如在线/仅租约筛选、接口只读卡片、插件发现状态）及诚实未接入提示，导致下方模块纵向偏移。'
          : undefined

      visualMetrics.push({
        caseName: tab.key,
        viewport: vp.tag,
        headerDiffPct: headerRes.diffPct,
        fullViewportDiffPct: fullRes.diffPct,
        targetPct: 5,
        withinTarget: headerRes.diffPct <= 5 && fullRes.diffPct <= 5,
        reason,
      })

      // Both header and full masked viewport must stay strictly within <= 5% pixel diff of prototype
      expect(headerRes.diffPct, `${tab.key} ${vp.tag} header diff`).toBeLessThanOrEqual(5)
      expect(fullRes.diffPct, `${tab.key} ${vp.tag} full viewport diff`).toBeLessThanOrEqual(5)
    }
  }
})

test('Core modal visual & structural parity ("全部功能" search modal & "设备信息" modal)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 })

  // All features search modal
  await page.goto(`${mockUrl}/proto/index.html`, { waitUntil: 'networkidle' })
  await page.click('.finder')
  const protoSearch = await page.screenshot({ fullPage: false })

  await page.goto(`${mockUrl}/#/overview`, { waitUntil: 'networkidle' })
  await page.waitForSelector('main h1:has-text("网络概览")')
  await page.click('.finder')
  await page.waitForSelector('[role="dialog"]')
  const appSearch = await page.screenshot({ fullPage: false })
  const searchRes = await compareBuffers('modal-search-1440x900', protoSearch, appSearch)
  visualMetrics.push({
    caseName: 'modal-search',
    viewport: '1440x900',
    headerDiffPct: 0,
    fullViewportDiffPct: searchRes.diffPct,
    targetPct: 5,
    withinTarget: searchRes.diffPct <= 5,
    reason: searchRes.diffPct > 5 ? '正式工程弹窗采用安全 Vue 居中模态容器与诚实状态副标题。' : undefined,
  })
  expect(searchRes.diffPct, 'modal-search diff').toBeLessThanOrEqual(5)
  expect(await page.locator('[role="dialog"] .action').count()).toBeGreaterThan(40)

  // Close & open System -> Device Info modal
  await page.keyboard.press('Escape')
  await page.goto(`${mockUrl}/#/system`, { waitUntil: 'networkidle' })
  await page.click('button:has-text("设备信息")')
  await page.waitForSelector('[role="dialog"]')
  expect(await page.locator('[role="dialog"]').textContent()).toContain('Radxa E20C')
  expect(await page.locator('[role="dialog"]').textContent()).toContain('OpenWrt')

  // Open System -> MyWrt Online Upgrade modal and capture screenshot for acceptance report
  await page.keyboard.press('Escape')
  await page.click('button:has-text("MyWrt 在线升级")')
  await page.waitForSelector('[role="dialog"] button:has-text("检查更新")')
  const upgradeShot = await page.screenshot({ fullPage: false })
  writeFileSync(join(reportDir, 'online-upgrade-modal-1440x900.png'), upgradeShot)
  expect(await page.locator('[role="dialog"]').textContent()).toContain('发布渠道')
  expect(await page.locator('[role="dialog"]').textContent()).toContain('下载源策略')
})

test('Zero horizontal overflow across all 7 target resolutions', async ({ page }) => {
  const viewports = [
    { width: 375, height: 812 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]
  for (const vp of viewports) {
    await page.setViewportSize(vp)
    await page.goto(`${mockUrl}/#/overview`, { waitUntil: 'networkidle' })
    await page.waitForSelector('main h1:has-text("网络概览")')
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `overflow at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1)
  }
})

test('Mobile swipe gesture switches tabs with preview pane and wrap-around (390x844)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${mockUrl}/#/overview`, { waitUntil: 'networkidle' })
  await page.waitForSelector('main h1:has-text("网络概览")')

  await page.mouse.move(320, 110)
  await page.mouse.down()
  await page.mouse.move(200, 110, { steps: 6 })
  await page.mouse.move(80, 110, { steps: 6 })
  await page.mouse.up()
  await page.waitForSelector('main h1:has-text("设备管理")')
  await page.waitForTimeout(260)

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
  await page.goto(`${prodUrl}/`, { waitUntil: 'networkidle' })
  await page.waitForSelector('text=登录路由器')

  const manifestResp = await page.request.get(`${prodUrl}/luci-static/mywrt/manifest.json`)
  expect(manifestResp.ok()).toBe(true)
  const manifest = await manifestResp.json()
  expect(manifest.name).toBe('MyWrt')
  expect(manifest.display).toBe('standalone')
  expect(manifest.id).toBe('/')
  expect(manifest.start_url).toBe('/')
  expect(manifest.scope).toBe('/')
  expect(new URL(page.url()).pathname).toBe('/')
  const loginMark = page.locator('.login-card .mywrt-brand-logo')
  await expect(loginMark).toBeVisible()
  expect(await loginMark.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === el.naturalHeight && el.naturalWidth > 0)).toBe(true)
  expect(manifest.icons.some((i: { src: string; sizes: string; purpose: string }) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true)
  for (const icon of manifest.icons) {
    const result = await page.request.get(new URL(icon.src, `${prodUrl}/luci-static/mywrt/manifest.json`).href)
    expect(result.ok()).toBe(true)
  }

  const swScope = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    return reg.scope
  })
  expect(swScope).toBe(`${prodUrl}/`)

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
  expect(cachedUrls.some((u) => u.endsWith('/luci-static/mywrt/index.html'))).toBe(true)
  expect(cachedUrls.every((u) => new URL(u).pathname.startsWith('/luci-static/mywrt/'))).toBe(true)
  expect(cachedUrls.some((u) => u.includes('/ubus'))).toBe(false)

  expect(await page.evaluate(async () => (await fetch('/ubus')).text())).toBe('native endpoint')
  expect(await page.evaluate(async () => (await fetch('/cgi-bin/luci/admin/system/system')).text())).toBe('native endpoint')
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('离线 · 无法连接路由器。', { exact: false })).toBeVisible()
  await expect(page.locator('header')).toBeVisible()
  await expect(page.locator('.login-card')).toHaveCount(0)
  await context.setOffline(false)
})

test('Root worker yields to another theme and does not intercept native navigation', async ({ page }) => {
  mywrtSelected = true
  try {
    await page.goto(prodUrl + '/', { waitUntil: 'networkidle' })
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.goto(prodUrl + '/cgi-bin/luci/admin/system/system')
    await expect(page.locator('body')).toHaveText('native endpoint')
    mywrtSelected = false
    await page.goto(prodUrl + '/')
    await expect(page.locator('body')).toHaveText('Other theme')
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
    expect(await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('mywrt-static-')).length)).toBe(0)
  } finally {
    mywrtSelected = true
  }
})

for (const size of [{width:390,height:844},{width:820,height:1180},{width:1440,height:900}]) {
test('Offline cold start, reconnect and credential boundary '+size.width+'x'+size.height, async ({ context, page }) => {
  await page.setViewportSize(size)
  let loginCount = 0
  let rpcCount = 0
  await context.route('**/ubus', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    rpcCount++
    const body = route.request().postDataJSON()
    const [, object, method] = body.params
    if (object === 'session' && method === 'login') {
      loginCount++
      return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: [0, {
        ubus_rpc_session: 'e2e-test-credential-never-persist', expires: 1800, timeout: 1800,
        data: { username: 'root' }, acls: {},
      }] } })
    }
    const payload = object === 'session' && method === 'access' ? { access: true } : {}
    return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: [0, payload] } })
  })
  await page.goto(prodUrl + '/', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  await page.locator('input[name="password"]').fill('e2e-test-password')
  await page.getByRole('button', { name: '登录路由器', exact: true }).click()
  await expect(page.locator('header')).toBeVisible()
  expect(loginCount).toBe(1)
  expect(await page.evaluate(() => Object.entries(localStorage))).toEqual([['mywrt.ui.opened', '1']])

  // Simulate closing and reopening the standalone app while disconnected.
  await context.setOffline(true)
  await expect(page.getByText('离线 · 无法连接路由器。', { exact: false })).toBeVisible()
  await page.close()
  const cold = await context.newPage()
  await cold.setViewportSize(size)
  const before = rpcCount
  await cold.goto(prodUrl + '/#/devices', { waitUntil: 'domcontentloaded' })
  await expect(cold.getByRole('heading', { name: '设备管理', exact: true })).toBeVisible()
  await expect(cold.getByText('离线 · 无法连接路由器。', { exact: false })).toBeVisible()
  await expect(cold.locator('.login-card')).toHaveCount(0)
  await expect(cold.getByText('设备数据尚不可用', { exact: true })).toBeVisible()
  await cold.locator('nav[aria-label="主导航"]').getByRole('button', { name: '系统' }).click()
  await expect(cold.getByRole('heading', { name: '系统管理', exact: true })).toBeVisible()
  await cold.getByRole('button', { name: /MyWrt 在线升级/ }).click()
  await expect(cold.getByText('离线 · 连接路由器后可使用此功能', { exact: true })).toBeVisible()
  expect(rpcCount).toBe(before)
  await cold.getByRole('button', { name: '关闭', exact: true }).click()

  // Device has Internet connectivity but the router itself is unreachable.
  let unreachableChecks = 0
  await cold.route(prodUrl + '/', async (route) => {
    if (route.request().method() === 'HEAD') {
      unreachableChecks++
      return route.abort('failed')
    }
    return route.continue()
  })
  await context.setOffline(false)
  await expect.poll(() => unreachableChecks).toBeGreaterThan(0)
  await expect(cold.getByText('离线 · 无法连接路由器。', { exact: false })).toBeVisible()
  await expect(cold.locator('.login-card')).toHaveCount(0)
  expect(rpcCount).toBe(before)
  await cold.unroute(prodUrl + '/')
  await cold.getByRole('button', { name: '重试连接', exact: true }).click()
  await expect(cold.getByText('需要重新验证身份才能读取实时数据或管理路由器。')).toBeVisible()
  await expect(cold.locator('header')).toBeVisible()
  expect(loginCount).toBe(1)
  await cold.getByRole('button', { name: '重新登录', exact: true }).click()
  await cold.locator('input[name="password"]').fill('e2e-test-password')
  await cold.getByRole('button', { name: '登录路由器', exact: true }).click()
  await expect(cold.locator('.login-card')).toHaveCount(0)
  expect(loginCount).toBe(2)
  await cold.getByRole('button', { name: '账号与退出' }).click()
  await cold.getByRole('button', { name: '退出登录', exact: true }).click()
  await expect(cold.locator('.login-card')).toBeVisible()
  expect(await cold.evaluate(() => Object.entries(localStorage))).toEqual([])
  await cold.close()
})
}

test('Unresponsive router root has a bounded local-shell fallback', async ({ page }) => {
  await page.goto(prodUrl + '/', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => !!navigator.serviceWorker.controller)
  rootUnresponsive = true
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 8000 })
    await expect(page.locator('header')).toBeVisible({ timeout: 10000 })
    await expect(page.getByText('离线 · 无法连接路由器。', { exact: false })).toBeVisible()
    await expect(page.locator('.login-card')).toHaveCount(0)
  } finally {
    rootUnresponsive = false
  }
})

test('PWA update keeps the old shell on failed precache and stages a verified replacement',async({page,context})=>{
  try{
    await page.goto(prodUrl+'/',{waitUntil:'networkidle'})
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
    const old=await page.evaluate(async()=> (await caches.keys()).filter(k=>k.startsWith('mywrt-static-')))
    expect(old).toHaveLength(1)
    workerRevision='fffffffffffffff1';failPrecache=true
    await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update().catch(()=>{});const worker=reg.installing;if(worker&&!['redundant','installed'].includes(worker.state))await new Promise<void>(resolve=>{const done=()=>{if(['redundant','installed'].includes(worker.state)){worker.removeEventListener('statechange',done);resolve()}};worker.addEventListener('statechange',done);done()})})
    await expect.poll(()=>page.evaluate(async()=> (await caches.keys()).filter(k=>k.startsWith('mywrt-static-')))).toEqual(old)
    failPrecache=false;workerRevision='fffffffffffffff2'
    await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update()})
    await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.ready).waiting)).toBe(true)
    expect(await page.evaluate(async()=> (await caches.keys()).filter(k=>k.startsWith('mywrt-static-')))).toEqual(expect.arrayContaining([...old,'mywrt-static-fffffffffffffff2']))
    await context.setOffline(true)
    await page.reload({waitUntil:'domcontentloaded'})
    await expect(page.getByText('离线 · 无法连接路由器。',{exact:false})).toBeVisible()
    await context.setOffline(false)
    // Explicitly activate the verified worker; the actual app defers activation
    // until the user requests it or all controlled windows have closed.
    await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;reg.waiting?.postMessage({type:'SKIP_WAITING'})})
    // Controller activation may reload the page; retry across that navigation.
    await expect.poll(async()=>{try{return await page.evaluate(async()=> (await caches.keys()).filter(k=>k.startsWith('mywrt-static-')))}catch{return []}}).toEqual(['mywrt-static-fffffffffffffff2'])
  }finally{await context.setOffline(false);workerRevision='';failPrecache=false}
})
