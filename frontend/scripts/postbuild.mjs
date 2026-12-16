import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const dist = join(root, '..', 'dist')

let totalBytes = 0
const files = []
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p)
    else {
      totalBytes += st.size
      files.push(p)
    }
  }
}
walk(dist)

const required = ['index.html', 'manifest.json', 'sw.js', 'version.json', 'offline.html', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png']
for (const rel of required) {
  const full = join(dist, rel)
  try {
    statSync(full)
  } catch {
    console.error(`ERROR: Missing required production artifact: dist/${rel}`)
    process.exit(1)
  }
}

// Security/isolation check: production bundle must NEVER contain mock transport markers
const forbiddenMarkers = ['mock-session-00000000000000000000', 'Synology NAS', '小米空调']
for (const f of files) {
  if (!f.endsWith('.js') && !f.endsWith('.html')) continue
  const text = readFileSync(f, 'utf8')
  for (const marker of forbiddenMarkers) {
    if (text.includes(marker)) {
      console.error(`ERROR: Production bundle ${f} contains forbidden mock marker "${marker}"!`)
      process.exit(1)
    }
  }
}

const kb = (totalBytes / 1024).toFixed(1)
const maxBytes = 2 * 1024 * 1024
console.log(`Postbuild check PASS: ${files.length} files, total ${kb} KB (budget <= 2048 KB), zero mock markers.`)
if (totalBytes > maxBytes) {
  console.error(`ERROR: Production static bundle exceeds 2 MB budget (${kb} KB).`)
  process.exit(1)
}
