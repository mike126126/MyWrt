import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@adapters': fileURLToPath(new URL('../adapters', import.meta.url)),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify('0.1.0-alpha.1'),
    __GIT_REVISION__: JSON.stringify('test'),
    __BUILD_TIME__: JSON.stringify('2026-12-16T00:00:00.000Z'),
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.spec.ts'],
    globals: true,
  },
})
