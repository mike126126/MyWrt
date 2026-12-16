import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import App from '@/App.vue'
import { routes } from '@/router'
import { useAuthStore } from '@/stores/auth'

describe('UI pages, navigation, login gate, and honest feature states', () => {
  it('shows LoginView when unauthenticated and navigates all 5 pages once authenticated', async () => {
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

    // Verify unimplemented feature shows honest "暂未接入" state rather than fake success
    await router.push('/network')
    await flushPromises()
    const portsBtn = wrapper.findAll('button').find((b) => b.text().includes('端口转发'))
    expect(portsBtn).toBeTruthy()
    await portsBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('暂未接入')
    expect(wrapper.text()).not.toContain('已应用')

    wrapper.unmount()
  })
})
