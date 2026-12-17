<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { api } from '@/api'
import { describeError } from '@/api/errors'
import { useAuthStore } from '@/stores/auth'
import type { ReservationSnapshot, LeaseCandidate } from '@/api/reservations'
const props = defineProps<{ deviceMac?: string }>()
const auth = useAuthStore()
const snapshot = ref<ReservationSnapshot | null>(null)
const selected = ref('')
const busy = ref(false)
const message = ref('')
const error = ref('')
const pending = ref<ReturnType<typeof api.reservations.currentPending>>(null)
const clock = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
let active = true
const candidates = computed(() => (snapshot.value?.candidates ?? []).filter(c => !props.deviceMac || c.mac === props.deviceMac))
const entries = computed(() => (snapshot.value?.entries ?? []).filter(e => !props.deviceMac || e.macs.includes(props.deviceMac)))
const choice = computed(() => candidates.value.find(c => c.mac === selected.value))
const seconds = computed(() => Math.max(0, Math.ceil(((pending.value?.deadline ?? 0) - clock.value) / 1000)))
async function refresh(): Promise<void> {
  if (busy.value || !auth.canManage || auth.isMockMode) return
  busy.value = true
  error.value = ''
  try {
    const result = await api.reservations.snapshot()
    if (!active || !auth.canManage) return
    snapshot.value = result
    pending.value = api.reservations.currentPending()
    selected.value = candidates.value[0]?.mac ?? ''
  } catch (e) { if (active) error.value = describeError(e) }
  finally { if (active) busy.value = false }
}
async function stage(action: 'add' | 'remove', c: LeaseCandidate): Promise<void> {
  if (busy.value || !auth.canManage || !snapshot.value?.canWrite) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await api.reservations.stage(action, c.mac, c.ip)
    if (active && auth.canManage) {
      pending.value = result
      clock.value = Date.now()
      message.value = '临时应用请求已成功。确认后保留，否则由路由器定时回滚。'
    }
  } catch (e) {
    if (active) {
      error.value = describeError(e) + '。若应用结果不确定，请勿重复操作，等待回滚后重新读取。'
      if (auth.canManage) pending.value = api.reservations.currentPending()
    }
  } finally { if (active) busy.value = false }
}
async function finish(keep: boolean): Promise<void> {
  if (busy.value || !auth.canManage || !pending.value || seconds.value === 0) return
  busy.value = true
  error.value = ''
  message.value = ''
  let success = false
  try {
    await api.reservations.finish(keep)
    success = true
    if (active) message.value = keep ? '路由器已确认保留配置，请核对下方绑定。' : '路由器已返回回滚成功，请核对配置。'
  } catch (e) { if (active) error.value = describeError(e) + '。结果不确定，请等待超时后重新读取。' }
  finally {
    if (active) {
      pending.value = auth.canManage ? api.reservations.currentPending() : null
      busy.value = false
      if (success) await refresh()
    }
  }
}
async function cleanup(): Promise<void> {
  if (busy.value || !auth.canManage) return
  busy.value = true
  error.value = ''
  try {
    await api.reservations.cleanup()
    if (active) {
      pending.value = null
      message.value = '本次残留暂存已清理，请核对实际静态绑定。'
    }
  } catch (e) { if (active) error.value = describeError(e) }
  finally {
    if (active) {
      busy.value = false
      if (!pending.value) await refresh()
    }
  }
}
onMounted(() => {
  void refresh()
  timer = setInterval(() => {
    clock.value = Date.now()
    if (pending.value && seconds.value === 0 && !busy.value && !error.value)
      message.value = '确认窗口已结束。等待原生回滚完成后清理本次暂存并核对配置。'
  }, 1000)
})
onBeforeUnmount(() => { active = false; if (timer) clearInterval(timer); snapshot.value = null })
</script>

<template>
  <div v-if="auth.isMockMode" class="banner">静态 IP 配置仅在真实路由器模式开放。</div>
  <template v-else-if="auth.canManage">
    <p class="sub">只为当前有效 DHCP 租约保留原 IPv4 地址，不更改 LAN 地址或地址池。不覆盖其他工具创建的绑定。</p>
    <button class="link" :disabled="busy || !!pending" @click="refresh">{{ busy ? '处理中…' : '重新读取' }}</button>
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="message" class="banner" role="status">{{ message }}</p>
    <div v-if="pending" class="entry">
      <div>临时配置：{{ pending.label }}</div>
      <p>剩余确认时间约 {{ seconds }} 秒。关闭页面或失联时不要重复操作，等待路由器回滚。</p>
      <div class="row" style="flex-wrap: wrap; gap: 8px">
        <button class="primary" :disabled="busy || seconds === 0" @click="finish(true)">确认保留</button>
        <button class="pill" :disabled="busy || seconds === 0" @click="finish(false)">立即回滚</button>
        <button v-if="seconds === 0" class="pill" :disabled="busy || clock < pending.recoverAfter" @click="cleanup()">清理本次暂存并重新读取</button>
      </div>
    </div>
    <template v-else-if="snapshot">
      <h3>已有静态绑定</h3>
      <div v-for="e in entries" :key="e.section" class="entry">
        <div>{{ e.name || e.macs.join(', ') || e.section }}</div>
        <small>{{ e.ip || '未指定 IPv4' }} · {{ e.macs.join(', ') }}</small>
        <div v-if="e.managed && snapshot.canWrite" class="row" style="margin-top:8px">
          <button class="pill" :disabled="busy" @click="stage('remove', { mac: e.macs[0]!, ip: e.ip, name: e.name })">临时移除此绑定</button>
        </div>
        <small v-else>由原生 DHCP 配置管理</small>
      </div>
      <p v-if="!entries.length" class="sub">没有匹配的静态绑定。</p>
      <template v-if="snapshot.canWrite">
        <h3>保留当前租约</h3>
        <select v-if="candidates.length" v-model="selected" aria-label="选择有效 DHCP 租约" :disabled="busy">
          <option v-for="c in candidates" :key="c.mac" :value="c.mac">{{ c.name || c.mac }} · {{ c.ip }}</option>
        </select>
        <p v-else class="sub">没有可安全绑定的有效租约，或已存在绑定。</p>
        <p v-if="choice" class="sub">{{ choice.mac }} · {{ choice.ip }}</p>
        <button v-if="choice" class="primary" :disabled="busy" @click="stage('add', choice)">临时应用固定 IP（90 秒确认）</button>
      </template>
      <p v-else class="sub">当前账号没有完整的原生 UCI 写入及回滚权限，仅可查看。</p>
    </template>
  </template>
</template>
