import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = dirname(fileURLToPath(import.meta.url))
const iconsDir = join(root, '..', 'public', 'icons')
const svg = readFileSync(join(iconsDir, 'logo.svg'), 'utf8')
const targets = [
  {
    "file": "favicon-16.png",
    "size": 16,
    "scale": 1
  },
  {
    "file": "favicon-32.png",
    "size": 32,
    "scale": 1
  },
  {
    "file": "icon-192.png",
    "size": 192,
    "scale": 1
  },
  {
    "file": "icon-512.png",
    "size": 512,
    "scale": 1
  },
  {
    "file": "maskable-512.png",
    "size": 512,
    "scale": 0.88
  },
  {
    "file": "apple-touch-icon-180.png",
    "size": 180,
    "scale": 1
  }
]

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const t of targets) {
    await page.setViewportSize({ width: t.size, height: t.size })
    await page.setContent(`
      <!doctype html>
      <html><body style="margin:0;width:${t.size}px;height:${t.size}px;display:grid;place-items:center;background:#1d1e22">
        <div style="width:${t.size * t.scale}px;height:${t.size * t.scale}px">${svg}</div>
      </body></html>
      <style>svg{display:block;width:100%;height:100%}</style>
    `)
    await page.screenshot({ path: join(iconsDir, t.file), type: 'png' })
    console.log(`Generated public/icons/${t.file} (${t.size}x${t.size})`)
  }
} finally {
  await browser.close()
}
