import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { createHash } from 'node:crypto'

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

// Verify the exact approved SVG survives the production build.
if (createHash('sha256').update(readFileSync(join(dist, 'icons', 'logo.svg'))).digest('hex') !== '968120df61496ccb91b825c805a87c4e94da2c6480222add7840c46571e04cd9') throw new Error('Built logo differs from approved original')

// Verify actual built icons, dimensions, opacity, color and maskable safe zone.
const iconSizes = {"favicon-16.png":16,"favicon-32.png":32,"icon-192.png":192,"icon-512.png":512,"maskable-512.png":512,"apple-touch-icon-180.png":180}
for (const [name, size] of Object.entries(iconSizes)) {
  const png = PNG.sync.read(readFileSync(join(dist, 'icons', name)))
  if (png.width !== size || png.height !== size) throw new Error('Icon dimensions: ' + name)
  let white = 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4
    if (png.data[i+3] !== 255) throw new Error('Icon must be opaque: ' + name)
    if (png.data[i] > 140 && png.data[i+1] > 140 && png.data[i+2] > 140) {
      white++
      if (name.startsWith('maskable') && Math.hypot(x+.5-size/2,y+.5-size/2) > size*.4)
        throw new Error('Maskable logo outside safe zone')
    }
  }
  if (white < size*size*.04) throw new Error('Missing visible logo: ' + name)
  if (Math.max(Math.abs(png.data[0]-28),Math.abs(png.data[1]-30),Math.abs(png.data[2]-34)) > 3)
    throw new Error('Wrong approved background: ' + name)
}
console.log('Approved logo PNG sizes and maskable safe zone: PASS')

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
