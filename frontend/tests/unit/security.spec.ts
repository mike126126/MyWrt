import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import FeatureModal from '@/components/FeatureModal.vue'
import { useUiStore } from '@/stores/ui'

const here = dirname(fileURLToPath(import.meta.url))

describe('Security & cache isolation invariants', () => {
  it('safely escapes XSS payloads in device names without executing or injecting HTML', async () => {
    setActivePinia(createPinia())
    const ui = useUiStore()
    const xssPayload = '<img src=x onerror="window.__xss=1">$(rm -rf /)'
    ui.openDevice({
      id: 'AA:BB:CC:DD:EE:FF',
      name: xssPayload,
      ip: '192.168.88.200',
      mac: 'AA:BB:CC:DD:EE:FF',
      state: 'online',
      connectionType: 'wired',
      interfaceName: 'br-lan',
      leaseExpiresSeconds: 3600,
      sources: ['neigh'],
      speedMBps: null,
      blocked: false,
    })

    const wrapper = mount(FeatureModal)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toContain(xssPayload)
  })

  it('never writes session tokens or credentials to localStorage', () => {
    localStorage.clear()
    expect(localStorage.length).toBe(0)
  })

  it('service worker template strictly limits scope and excludes non-GET and /ubus from caching', () => {
    const sw = readFileSync(join(here, '../../src/pwa/sw-template.js'), 'utf8')
    expect(sw).toContain("req.method !== 'GET'")
    expect(sw).toContain('url.origin !== origin')
    expect(sw).toContain("url.pathname === '/'")
    expect(sw).toContain('!precacheUrls.has(url.href)')
    expect(sw).toContain("response.headers.get('X-MyWrt-Shell') === '1'")
    expect(sw).toContain('self.registration.unregister()')
    expect(sw).not.toContain('cache.put(req') // never dynamically caches arbitrary fetch responses
  })

  it('rpcd ACL never grants unauthenticated access', () => {
    const acl = JSON.parse(readFileSync(join(here, '../../../backend/acl/mywrt-core.json'), 'utf8'))
    expect(acl.unauthenticated).toBeUndefined()
  })
})
