import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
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
  let root = ''
  return {
    name: 'mywrt-pwa',
    apply: 'build',
    configResolved(cfg) {
      root = cfg.root
    },
    // Vite writes index.html late in the HTML plugin. Read the final output,
    // rather than assuming that generateBundle already contains the shell.
    writeBundle(output) {
      if (!opts.enabled) return
      if (!output.dir) throw new Error('PWA requires a directory build')
      const out = output.dir
      const precache = listPublic(out).filter((f) => !EXCLUDE.some((re) => re.test(f))).sort()
      if (!precache.includes('index.html')) throw new Error('Missing static App Shell')
      const hash = createHash('sha256')
      for (const f of precache) {
        hash.update(f)
        hash.update(readFileSync(join(out, f)))
      }
      const template = readFileSync(join(root, 'src/pwa/sw-template.js'), 'utf8')
      hash.update(template)
      const cacheVersion = hash.digest('hex').slice(0, 16)
      const urls = precache.map((f) => opts.base + f)
      const sw = template
        .replace('__MYWRT_PRECACHE__', JSON.stringify(urls))
        .replace('__MYWRT_CACHE_VERSION__', JSON.stringify(cacheVersion))
        .replace('__MYWRT_APP_VERSION__', JSON.stringify(opts.version))
      writeFileSync(join(out, 'sw.js'), sw)
      writeFileSync(join(out, 'version.json'), JSON.stringify(
        { name: 'MyWrt', version: opts.version, cache: cacheVersion, files: precache.length },
        null,
        2,
      ))
    },
  }
}
