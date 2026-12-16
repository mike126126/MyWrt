import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import OverviewPage from '@/pages/overview/OverviewPage.vue'
import DevicesPage from '@/pages/devices/DevicesPage.vue'
import NetworkPage from '@/pages/network/NetworkPage.vue'
import ApplicationsPage from '@/pages/applications/ApplicationsPage.vue'
import SystemPage from '@/pages/system/SystemPage.vue'

export const routes: RouteRecordRaw[] = [
  { path: '/', redirect: '/overview' },
  { path: '/overview', name: 'overview', component: OverviewPage, meta: { tabIndex: 0, title: '网络概览' } },
  { path: '/devices', name: 'devices', component: DevicesPage, meta: { tabIndex: 1, title: '设备管理' } },
  { path: '/network', name: 'network', component: NetworkPage, meta: { tabIndex: 2, title: '网络设置' } },
  { path: '/applications', name: 'applications', component: ApplicationsPage, meta: { tabIndex: 3, title: '应用管理' } },
  { path: '/system', name: 'system', component: SystemPage, meta: { tabIndex: 4, title: '系统管理' } },
  { path: '/:pathMatch(.*)*', redirect: '/overview' },
]

/**
 * Hash history keeps all deep links working under OpenWrt uHTTPd without
 * needing server-side SPA rewrite rules or conflicting with `/cgi-bin/luci`.
 */
export function createAppRouter() {
  return createRouter({
    history: createWebHashHistory(import.meta.env.DEV ? import.meta.env.BASE_URL : '/'),
    routes,
    scrollBehavior() {
      return { top: 0 }
    },
  })
}
