<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '@/api'
import { describeError } from '@/api/errors'
import { useAuthStore } from '@/stores/auth'
import { useRouterDataStore } from '@/stores/routerData'
import { formatBytes } from '@/utils/format'

const props = defineProps<{ mode: 'traffic' | 'connections' | 'logs' }>()
const auth = useAuthStore()
const data = useRouterDataStore()
const counts = ref<{ count: number | null; max: number | null } | null>(null)
const logs = ref<{ available: boolean; text: string } | null>(null)
const loading = ref(false)
const error = ref('')
const filter = ref('')
const filteredLogs = computed(() => (logs.value?.text ?? '').split('\n')
  .filter((line) => line.toLowerCase().includes(filter.value.toLowerCase())).join('\n'))
let controller: AbortController | null = null
async function refresh(): Promise<void> {
  if (!auth.canManage || auth.isMockMode || loading.value || props.mode === 'traffic') return
  controller?.abort()
  const ctrl = new AbortController()
  controller = ctrl
  loading.value = true
  error.value = ''
  try {
    if (props.mode === 'connections') {
      const res = await api.telemetry.connectionCounts(ctrl.signal)
      if (!ctrl.signal.aborted && auth.canManage) counts.value = res
    } else {
      const res = await api.telemetry.systemLogs(ctrl.signal)
      if (!ctrl.signal.aborted && auth.canManage) logs.value = res
    }
  } catch (e) {
    if (!ctrl.signal.aborted && auth.canManage) error.value = describeError(e)
  } finally {
    if (!ctrl.signal.aborted) loading.value = false
  }
}
onMounted(() => { void refresh() })
onBeforeUnmount(() => { controller?.abort(); counts.value = null; logs.value = null })
</script>

<template>
  <div v-if="auth.isMockMode" class="banner">真实路由器遥测仅在实机模式可用。</div>
  <template v-else-if="auth.canManage">
    <template v-if="props.mode === 'traffic'">
      <div v-if="data.network?.wanInterface" class="entry">
        <h3>WAN 接口 · {{ data.network.wanInterface.name }}</h3>
        <div class="row between line"><small>接口累计接收</small><b>{{ formatBytes(data.network.wanInterface.rxBytes) }}</b></div>
        <div class="row between line"><small>接口累计发送</small><b>{{ formatBytes(data.network.wanInterface.txBytes) }}</b></div>
        <div class="row between line"><small>本次实时采样点</small><b>{{ data.trafficHistory.length }}</b></div>
        <p class="sub">内核接口计数器，可能随接口重启重置；不是今日或历史累计。终端排行需要独立流量计量。</p>
      </div>
      <p v-else class="sub">WAN 数据暂不可用。</p>
      <div v-for="iface in data.network?.interfaces ?? []" :key="iface.name" class="entry">
        <div>{{ iface.name }} · {{ iface.device || '未知设备' }}</div>
        <div class="sub">接收 {{ formatBytes(iface.rxBytes) }} · 发送 {{ formatBytes(iface.txBytes) }}</div>
      </div>
    </template>
    <template v-else>
      <button class="link" :disabled="loading" @click="refresh">{{ loading ? '读取中…' : '刷新' }}</button>
      <p v-if="error" class="banner error" role="alert">{{ error }}</p>
      <template v-else-if="props.mode === 'connections'">
        <div class="row between line"><small>内核连接跟踪总数</small><b>{{ counts?.count ?? '不可用' }}</b></div>
        <div class="row between line"><small>连接跟踪上限</small><b>{{ counts?.max ?? '不可用' }}</b></div>
        <p class="sub">包含内核追踪的全部连接，不等同于在线设备数量或应用会话。</p>
      </template>
      <template v-else>
        <p class="sub">最近 200 条系统日志，最多 64 KiB；仅保留于当前页面内存。</p>
        <input v-model="filter" type="search" placeholder="筛选日志" aria-label="筛选日志" />
        <pre v-if="logs?.available" class="mywrt-log-output">{{ filteredLogs }}</pre>
        <p v-else-if="!loading" class="sub">日志为空或当前系统无法读取日志。</p>
      </template>
    </template>
  </template>
</template>

<style scoped>
.mywrt-log-output { max-height: 45vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
</style>
