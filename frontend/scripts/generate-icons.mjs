import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = dirname(fileURLToPath(import.meta.url))
const iconsDir = join(root, '..', 'public', 'icons')
const svg = readFileSync(join(iconsDir, 'logo.svg'), 'utf8')

const targets = [
  { file: 'icon-192.png', size: 192, padding: 26, bg: '#ffffff' },
  { file: 'icon-512.png', size: 512, padding: 68, bg: '#ffffff' },
  { file: 'maskable-512.png', size: 512, padding: 112, bg: '#ffffff' },
  { file: 'apple-touch-icon-180.png', size: 180, padding: 24, bg: '#ffffff' },
]

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const t of targets) {
    await page.setViewportSize({ width: t.size, height: t.size })
    await page.setContent(`
      <!doctype html>
      <html><body style="margin:0;width:${t.size}px;height:${t.size}px;display:grid;place-items:center;background:${t.bg}">
        <div style="width:${t.size - t.padding * 2}px;height:${t.size - t.padding * 2}px">${svg}</div>
      </body></html>
    `)
    await page.screenshot({ path: join(iconsDir, t.file), type: 'png' })
    console.log(`Generated public/icons/${t.file} (${t.size}x${t.size})`)
  }
} finally {
  await browser.close()
}
