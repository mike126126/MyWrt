import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

interface Options {
  base: string
  version: string
  enabled: boolean
}

/** Files that must never enter the precache, even if present in the output. */
const EXCLUDE = [/^sw\.js$/, /^version\.json$/, /\.map$/, /^\./]

function listPublic(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      if (statSync(p).isDirectory()) walk(p)
      else out.push(relative(dir, p).split(sep).join('/'))
    }
  }
  try {
    walk(dir)
  } catch {
    /* no public dir */
  }
  return out
}

/**
 * Minimal, dependency-free PWA build step.
 *
 * Emits `sw.js` (from src/pwa/sw-template.js) with an explicit allow-list of
 * static assets to precache and a content-derived cache version, plus a
 * `version.json` describing the build. Only static build output is listed;
 * RPC endpoints are never cached (see docs/PWA.md).
 */
export function mywrtPwa(opts: Options): Plugin {
  let publicDir = ''
  let root = ''
  return {
    name: 'mywrt-pwa',
    apply: 'build',
    configResolved(cfg) {
      publicDir = cfg.publicDir
      root = cfg.root
    },
    generateBundle(_out, bundle) {
      if (!opts.enabled) return
      const files = new Map<string, string | Uint8Array>()
      for (const [name, chunk] of Object.entries(bundle)) {
        files.set(name, chunk.type === 'chunk' ? chunk.code : chunk.source)
      }
      for (const name of listPublic(publicDir)) {
        if (!files.has(name)) files.set(name, readFileSync(join(publicDir, name)))
      }
      const precache = [...files.keys()].filter((f) => !EXCLUDE.some((re) => re.test(f))).sort()
      const hash = createHash('sha256')
      for (const f of precache) {
        hash.update(f)
        hash.update(files.get(f) ?? '')
      }
      const template = readFileSync(join(root, 'src/pwa/sw-template.js'), 'utf8')
      hash.update(template)
      const cacheVersion = hash.digest('hex').slice(0, 16)
      if (!precache.includes('index.html')) throw new Error('Missing static App Shell')
      const urls = precache.map((f) => opts.base + f)
      const sw = template
        .replace('__MYWRT_PRECACHE__', JSON.stringify(urls))
        .replace('__MYWRT_CACHE_VERSION__', JSON.stringify(cacheVersion))
        .replace('__MYWRT_APP_VERSION__', JSON.stringify(opts.version))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          { name: 'MyWrt', version: opts.version, cache: cacheVersion, files: precache.length },
          null,
          2,
        ),
      })
    },
  }
}
