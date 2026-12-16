<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { FEATURE_BY_ID, QUICK_LAUNCH_IDS } from '@/features/catalog'
import { useAuthStore } from '@/stores/auth'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  tabIndex: 0 | 1 | 2 | 3 | 4
  title: string
}>()

const auth = useAuthStore()
const data = useRouterDataStore()
const ui = useUiStore()

const statusClass = computed(() => {
  if (auth.isMockMode) return 'status-dot mock'
  if (auth.connectionState === 'connected') return 'status-dot connected'
  if (auth.connectionState === 'offline') return 'status-dot offline'
  return 'status-dot error'
})

const statusText = computed(() => {
  if (auth.isMockMode) return '模拟数据'
  if (auth.connectionState === 'connected') return '正常运行'
  if (auth.connectionState === 'offline') return '离线'
  if (auth.connectionState === 'connecting') return '连接中'
  if (auth.connectionState === 'auth-required') return '待验证'
  return '状态异常'
})

const subtitle = computed(() => {
  const host = data.overview?.hostname || data.capabilities?.hostname || '未连接路由器'
  const lanIp = data.network?.dhcp.lanAddress || data.network?.lanInterface?.ipv4Addresses[0]?.split('/')[0] || '--'
  return `${host}　·　${lanIp}`
})

const quickItems = computed(() =>
  (QUICK_LAUNCH_IDS[props.tabIndex] ?? [])
    .map((id) => FEATURE_BY_ID[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item)),
)

async function handleRefresh(): Promise<void> {
  if (!auth.canManage) {
    await auth.retryConnection()
    return
  }
  await data.loadAll()
  if (auth.canManage) ui.showToast(data.lastError ? data.lastError : auth.isMockMode ? '模拟数据已刷新' : '路由器数据已刷新')
}
</script>

<template>
  <div class="row between title">
    <div>
      <div class="row">
        <h1>{{ props.title }}</h1>
        <span :class="statusClass">{{ statusText }}</span>
      </div>
      <div class="sub">{{ subtitle }}</div>
    </div>
    <button class="link" :disabled="data.refreshing" @click="handleRefresh">
      <AppIcon :index="16" />
      <span class="desktop">{{ data.refreshing ? '刷新中' : '刷新' }}</span>
    </button>
  </div>

  <button class="finder" @click="ui.openFeature('all')">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <circle cx="10" cy="10" r="7" />
      <path d="M15 15l6 6" />
    </svg>
    <strong>全部功能</strong>
    <small>搜索设置、应用与工具</small>
    <AppIcon :index="6" />
  </button>

  <div class="launch">
    <button v-for="item in quickItems" :key="item.id" @click="ui.openFeature(item.id)">
      <span class="icon" :style="{ '--a': item.tone, '--t': item.tone + '12' }">
        <AppIcon :index="item.icon" />
      </span>
      {{ item.shortName }}
    </button>
  </div>
</template>
