<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import ErrorBoundary from '@/components/ErrorBoundary.vue'
import FeatureModal from '@/components/FeatureModal.vue'
import { useSwipeNav } from '@/composables/useSwipeNav'
import OverviewPage from '@/pages/overview/OverviewPage.vue'
import DevicesPage from '@/pages/devices/DevicesPage.vue'
import NetworkPage from '@/pages/network/NetworkPage.vue'
import ApplicationsPage from '@/pages/applications/ApplicationsPage.vue'
import SystemPage from '@/pages/system/SystemPage.vue'
import { applyPwaUpdate, pwaState } from '@/pwa/register'
import { useAuthStore } from '@/stores/auth'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'
import { NAV_ITEMS } from '@/utils/icons'

const PAGE_COMPONENTS = [
  OverviewPage,
  DevicesPage,
  NetworkPage,
  ApplicationsPage,
  SystemPage,
] as const

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const data = useRouterDataStore()
const ui = useUiStore()

const viewportRef = ref<HTMLElement | null>(null)
const mainRef = ref<HTMLElement | null>(null)
const navRef = ref<HTMLElement | null>(null)

const currentTabIndex = computed(() => {
  const idx = Number(route.meta.tabIndex)
  return Number.isFinite(idx) && idx >= 0 && idx < NAV_ITEMS.length ? idx : 0
})

const avatarInitial = computed(() => {
  const u = auth.username.trim()
  return u ? u.slice(0, 1).toUpperCase() : 'R'
})

function navigateToIndex(index: number): void {
  const target = NAV_ITEMS[index]
  if (!target) return
  if (mainRef.value) mainRef.value.scrollTop = 0
  ui.closeModal()
  void router.push(target.path)
}

const swipe = useSwipeNav({
  viewportRef,
  mainRef,
  navRef,
  pageCount: NAV_ITEMS.length,
  getCurrentIndex: () => currentTabIndex.value,
  isBlocked: () => ui.modal.kind !== 'none',
  onNavigate: navigateToIndex,
})

watch(currentTabIndex, (idx) => {
  swipe.syncIndicator(idx)
})

const mainStyle = computed(() =>
  swipe.mainOffsetPx.value !== 0
    ? { transform: `translate3d(${swipe.mainOffsetPx.value}px, 0, 0)` }
    : undefined,
)

const previewStyle = computed(() => ({
  transform: `translate3d(${swipe.previewOffsetPx.value}px, 0, 0)`,
}))

const previewComponent = computed(() =>
  swipe.previewIndex.value !== null ? PAGE_COMPONENTS[swipe.previewIndex.value] ?? null : null,
)

const footerNote = computed(() =>
  auth.isMockMode
    ? `MyWrt v${__APP_VERSION__} · 开发模拟模式 · 数据仅用于界面验证`
    : `MyWrt v${__APP_VERSION__} · OpenWrt 原生响应式 PWA`,
)

function onVisibilityChange(): void {
  if (!document.hidden && auth.isAuthenticated) {
    void data.pollStatus()
  }
}

onMounted(() => {
  void data.loadAll().then(() => {
    data.startPolling()
  })
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  data.stopPolling()
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <header>
    <div class="row between">
      <button class="brand" @click="navigateToIndex(0)">
        <AppIcon :logo="true" />
        MyWrt
      </button>

      <nav ref="navRef" aria-label="主导航">
        <i aria-hidden="true" />
        <button
          v-for="item in NAV_ITEMS"
          :key="item.key"
          :class="{ on: currentTabIndex === item.index }"
          :aria-current="currentTabIndex === item.index ? 'page' : undefined"
          @click="navigateToIndex(item.index)"
        >
          <AppIcon :index="item.icon" />
          {{ item.name }}
        </button>
      </nav>

      <div class="row">
        <button id="bell" aria-label="消息" @click="ui.openMessages()">
          <AppIcon :index="5" />
        </button>
        <button class="avatar" aria-label="账号与退出" @click="ui.openAccount()">
          {{ avatarInitial }}
        </button>
      </div>
    </div>
  </header>

  <div id="viewport" ref="viewportRef">
    <main
      ref="mainRef"
      :class="{ 'swipe-animating': swipe.isAnimating.value }"
      :style="mainStyle"
    >
      <div v-if="auth.connectionState === 'offline'" class="banner error" style="margin-top: 14px">
        <span>路由器暂时无法连接，当前仅可浏览本地缓存界面，实时数据与管理操作已暂停。</span>
        <button class="pill" @click="data.loadAll()">重试连接</button>
      </div>

      <div v-if="pwaState.updateReady" class="banner info" style="margin-top: 14px">
        <span>MyWrt 新版界面资源已在后台准备就绪，随时可安全切换。</span>
        <button class="pill on" @click="applyPwaUpdate()">刷新切换</button>
      </div>

      <div v-if="data.lastError && auth.connectionState !== 'offline'" class="banner" style="margin-top: 14px">
        <span>{{ data.lastError }}</span>
        <button class="pill" @click="data.loadAll()">重新读取</button>
      </div>

      <ErrorBoundary>
        <RouterView />
      </ErrorBoundary>

      <div class="note">{{ footerNote }}</div>
    </main>

    <div
      v-if="previewComponent"
      :class="['preview', { 'swipe-animating': swipe.isAnimating.value }]"
      :style="previewStyle"
      inert
      aria-hidden="true"
    >
      <component :is="previewComponent" />
    </div>
  </div>

  <FeatureModal />

  <div id="toast" :hidden="!ui.toastVisible" role="status" aria-live="polite">
    {{ ui.toastMessage }}
  </div>
</template>
