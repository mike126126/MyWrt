import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '@/App.vue'
import { routes } from '@/router'
import { useAuthStore } from '@/stores/auth'

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

describe('UI pages, navigation, login gate, and honest feature states', () => {
  it('shows LoginView when unauthenticated and navigates all 5 pages once authenticated', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { headers: { 'X-MyWrt-Shell': '1' } })))
    const pinia = createPinia()
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/overview')
    await router.isReady()

    const wrapper = mount(App, { global: { plugins: [pinia, router] } })
    expect(wrapper.text()).toContain('登录路由器')

    const auth = useAuthStore()
    auth.session = {
      sid: 'test-sid',
      username: 'root',
      timeout: 1800,
      expiresAt: Date.now() + 1800_000,
      acls: {},
    }
    auth.connectionState = 'connected'
    await flushPromises()

    expect(wrapper.find('header').exists()).toBe(true)
    expect(wrapper.text()).toContain('网络概览')

    for (const [path, heading] of [
      ['/devices', '设备管理'],
      ['/network', '网络设置'],
      ['/applications', '应用管理'],
      ['/system', '系统管理'],
    ] as const) {
      await router.push(path)
      await flushPromises()
      expect(wrapper.find('h1').text()).toBe(heading)
    }

    // Dedicated port-forwarding view keeps its native fallback and does not claim a successful write.
    await router.push('/network')
    await flushPromises()
    const portsBtn = wrapper.findAll('button').find((b) => b.text().includes('端口转发'))
    expect(portsBtn).toBeTruthy()
    await portsBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('端口转发')
    expect(wrapper.find('a[href="/cgi-bin/luci/admin/network/firewall/forwards"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('已应用')

    auth.markOffline()
    await flushPromises()
    expect(wrapper.find('header').exists()).toBe(true)
    expect(wrapper.text()).toContain('离线 · 无法连接路由器')
    expect(wrapper.find('a[href="/cgi-bin/luci/admin/network/firewall/forwards"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
