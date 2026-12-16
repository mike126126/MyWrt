import { fileURLToPath, URL } from 'node:url'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { mywrtPwa } from './build/pwa-plugin'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

function gitRevision(): string {
  try {
    return execSync('git rev-parse --short=10 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

// Assets live in the standard theme namespace; the app itself starts at /.
const BASE = '/luci-static/mywrt/'
const buildVersion = process.env.MYWRT_SEMVER || pkg.version

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'MYWRT_')
  const routerUrl = env.MYWRT_ROUTER_URL // e.g. http://192.168.88.1 for `npm run dev:router`
  const isMock = mode === 'mock'
  return {
    base: BASE,
    plugins: [vue(), mywrtPwa({ base: BASE, version: buildVersion, enabled: !isMock })],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@adapters': fileURLToPath(new URL('../adapters', import.meta.url)),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(buildVersion),
      __GIT_REVISION__: JSON.stringify(gitRevision()),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    },
    build: {
      target: ['es2020', 'safari14'],
      assetsInlineLimit: 0,
      sourcemap: false,
      reportCompressedSize: true,
      chunkSizeWarningLimit: 300,
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      // Development only: forward ubus JSON-RPC to a router you control.
      proxy: routerUrl ? { '/ubus': { target: routerUrl, changeOrigin: true } } : undefined,
    },
    preview: { host: '127.0.0.1', port: 4173 },
  }
})
