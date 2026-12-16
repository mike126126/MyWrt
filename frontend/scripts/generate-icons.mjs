import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = dirname(fileURLToPath(import.meta.url))
const iconsDir = join(root, '..', 'public', 'icons')
const svg = readFileSync(join(root, '..', '..', 'assets', 'brand', 'mywrt-logo.svg'))
const expected = '968120df61496ccb91b825c805a87c4e94da2c6480222add7840c46571e04cd9'
if (createHash('sha256').update(svg).digest('hex') !== expected)
  throw new Error('Approved original SVG checksum mismatch; do not redraw or replace without approval.')
mkdirSync(iconsDir, { recursive: true })
writeFileSync(join(iconsDir, 'logo.svg'), svg)
const src = 'data:image/svg+xml;base64,' + svg.toString('base64')
const targets = [
  { file: 'favicon-16.png', size: 16, scale: 1 },
  { file: 'favicon-32.png', size: 32, scale: 1 },
  { file: 'icon-192.png', size: 192, scale: 1 },
  { file: 'icon-512.png', size: 512, scale: 1 },
  { file: 'maskable-512.png', size: 512, scale: 0.88 },
  { file: 'apple-touch-icon-180.png', size: 180, scale: 1 },
]
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  for (const t of targets) {
    await page.setViewportSize({ width: t.size, height: t.size })
    await page.setContent(`<!doctype html><html><body style="margin:0;width:${t.size}px;height:${t.size}px;display:grid;place-items:center;background:#1c1e22"><img alt="" src="${src}" style="display:block;width:${t.size * t.scale}px;height:${t.size * t.scale}px;object-fit:contain"></body></html>`)
    await page.locator('img').evaluate((img) => img.decode())
    await page.screenshot({ path: join(iconsDir, t.file), type: 'png' })
    console.log(`Generated public/icons/${t.file} (${t.size}x${t.size}) from the original SVG`)
  }
} finally {
  await browser.close()
}
