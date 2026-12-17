<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '@/api'
import { ApiError, describeError } from '@/api/errors'
import { applyPwaUpdate, checkForPwaUpdate, pwaState } from '@/pwa/register'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import type {
  RouterUpdateStatus,
  UpdateChannel,
  UpdateCheckResult,
  UpdateHistoryItem,
  UpdateProgressInfo,
  UpdateSource,
} from '@/types/models'
import { formatBytes } from '@/utils/format'

const auth = useAuthStore()
const ui = useUiStore()

const loadingStatus = ref(true)
const checking = ref(false)
const confirmingStart = ref(false)
const confirmingRollback = ref(false)
const actionError = ref('')

const status = ref<RouterUpdateStatus | null>(null)
const checkResult = ref<UpdateCheckResult | null>(null)
const progressInfo = ref<UpdateProgressInfo | null>(null)
const taskLogs = ref('')
const historyItems = ref<UpdateHistoryItem[]>([])

const selectedChannel = ref<UpdateChannel>('development')
const selectedSource = ref<UpdateSource>('auto')
const autoCheckEnabled = ref(true)

const activePwaVersion = __APP_VERSION__
let pollTimer: ReturnType<typeof setInterval> | null = null

const ACTIVE_STATES = new Set([
  'checking',
  'downloading',
  'verifying',
  'preflight',
  'backing-up',
  'installing',
  'validating',
  'rolling-back',
])
const CANCELLABLE_STATES = new Set(['checking', 'downloading', 'verifying', 'preflight'])

const currentState = computed(() => progressInfo.value?.state ?? status.value?.state ?? 'idle')
const isRunning = computed(() => ACTIVE_STATES.has(currentState.value))
const canCancel = computed(() => CANCELLABLE_STATES.has(currentState.value) && Boolean(progressInfo.value?.taskId))

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

async function pollTask(taskId: string): Promise<void> {
  try {
    const [p, logs] = await Promise.all([api.updates.progress(taskId), api.updates.logs(taskId)])
    progressInfo.value = p
    taskLogs.value = logs
    if (!ACTIVE_STATES.has(p.state)) {
      stopPolling()
      await refreshStatus()
      if (p.state === 'completed' || p.state === 'rolled-back') {
        await checkForPwaUpdate()
      }
    }
  } catch (e) {
    // Session or rpcd may briefly restart during package upgrade; keep polling until recovered
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  }
}

function startPolling(taskId: string): void {
  stopPolling()
  pollTimer = setInterval(() => {
    void pollTask(taskId)
  }, 1500)
}

async function refreshStatus(): Promise<void> {
  loadingStatus.value = true
  actionError.value = ''
  try {
    const [st, hist] = await Promise.all([api.updates.getStatus(), api.updates.history()])
    status.value = st
    historyItems.value = hist
    selectedChannel.value = st.channel
    selectedSource.value = st.source
    autoCheckEnabled.value = st.autoCheck
    if (st.latestTaskId && ACTIVE_STATES.has(st.state)) {
      progressInfo.value = {
        taskId: st.latestTaskId,
        state: st.state,
        progress: st.progress,
        message: st.message,
        error: st.error,
        targetVersion: '',
        updatedAt: '',
      }
      startPolling(st.latestTaskId)
    }
  } catch (e) {
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  } finally {
    loadingStatus.value = false
  }
}

async function onCheckUpdate(): Promise<void> {
  checking.value = true
  actionError.value = ''
  confirmingStart.value = false
  try {
    const res = await api.updates.check(selectedChannel.value)
    checkResult.value = res
    if (!res.ok && res.error) {
      actionError.value = res.error
    }
  } catch (e) {
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  } finally {
    checking.value = false
  }
}

async function onSavePreferences(): Promise<void> {
  if (!status.value?.available) return
  try {
    const res = await api.updates.savePreferences({
      channel: selectedChannel.value,
      source: selectedSource.value,
      autoCheck: autoCheckEnabled.value,
    })
    if (!res.ok) {
      actionError.value = res.error || '保存更新偏好失败'
    } else {
      ui.showToast('更新渠道与偏好已保存')
    }
  } catch (e) {
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  }
}

async function onConfirmStartUpdate(): Promise<void> {
  confirmingStart.value = false
  actionError.value = ''
  try {
    const targetVer = checkResult.value?.latestVersion || ''
    const res = await api.updates.start(selectedChannel.value, targetVer, selectedSource.value)
    if (!res.ok || !res.taskId) {
      actionError.value = res.error || '启动在线更新任务失败'
      return
    }
    progressInfo.value = {
      taskId: res.taskId,
      state: 'checking',
      progress: 5,
      message: '已创建更新任务，正在路由器端独立执行...',
      error: '',
      targetVersion: targetVer,
      updatedAt: '',
    }
    startPolling(res.taskId)
  } catch (e) {
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  }
}

async function onCancelTask(): Promise<void> {
  const tid = progressInfo.value?.taskId
  if (!tid) return
  try {
    const res = await api.updates.cancel(tid)
    if (!res.ok) {
      actionError.value = res.error || '当前阶段无法取消'
    } else {
      ui.showToast('已请求安全取消')
    }
  } catch (e) {
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  }
}

async function onConfirmRollback(): Promise<void> {
  confirmingRollback.value = false
  actionError.value = ''
  try {
    const res = await api.updates.rollback()
    if (!res.ok) {
      actionError.value = res.error || '回退失败，请使用下方 SSH 应急恢复命令'
    } else {
      ui.showToast('已回退至上一个已验证版本')
    }
    await refreshStatus()
    await checkForPwaUpdate()
  } catch (e) {
    actionError.value = e instanceof ApiError && e.kind === 'invalid' ? e.message : describeError(e)
  }
}

onMounted(() => {
  void refreshStatus().then(() => {
    if (status.value?.available && autoCheckEnabled.value && !isRunning.value && !auth.isMockMode) {
      void onCheckUpdate()
    }
  })
})

onBeforeUnmount(() => {
  stopPolling()
})
</script>

<template>
  <div>
    <p v-if="api.transaction.hasUnresolved()" class="banner error">存在待确认配置，暂不能升级或回退 MyWrt。请先确认或等待回滚。</p>
    <div v-if="loadingStatus" class="skeleton" style="margin: 12px 0; height: 22px" />

    <template v-else-if="status">
      <div class="row between line">
        <small>路由器已安装版本</small>
        <span>{{ status.currentVersion }} ({{ status.apkVersion }})</span>
      </div>
      <div class="row between line">
        <small>当前浏览器 PWA 版本</small>
        <span>v{{ activePwaVersion }}</span>
      </div>
      <div v-if="pwaState.pendingVersion || pwaState.updateReady" class="row between line">
        <small>待激活 PWA 资源</small>
        <span class="badge ok">{{ pwaState.pendingVersion || '新版本已就绪' }}</span>
      </div>
      <div class="row between line">
        <small>更新状态</small>
        <span
          :class="[
            'badge',
            currentState === 'completed' || currentState === 'rolled-back'
              ? 'ok'
              : currentState === 'failed' || currentState === 'recovery-required'
                ? 'err'
                : 'warn',
          ]"
        >
          {{ currentState }}
        </span>
      </div>
      <div class="row between line">
        <small>构建提交 / 协议版本</small>
        <span>{{ status.gitRevision }} · v{{ status.protocolVersion }}</span>
      </div>

      <div v-if="!status.available" class="banner" style="margin-top: 10px">
        <span>{{ status.message }}</span>
      </div>

      <div v-if="status.state === 'recovery-required'" class="banner error" style="margin-top: 10px">
        <span>{{ status.error || '检测到上次更新异常中断，请使用下方 SSH 应急恢复命令。' }}</span>
      </div>

      <div v-if="actionError" class="banner error" style="margin-top: 10px">
        <span>{{ actionError }}</span>
      </div>

      <label>
        发布渠道
        <select v-model="selectedChannel" :disabled="isRunning" @change="onSavePreferences">
          <option value="stable">稳定版 (stable)</option>
          <option value="beta">测试版 (beta)</option>
          <option value="development">开发预发行版 (development)</option>
        </select>
      </label>

      <label>
        下载源策略
        <select v-model="selectedSource" :disabled="isRunning" @change="onSavePreferences">
          <option value="auto">自动选择（加速镜像优先，失败回退 GitHub 官方）</option>
          <option value="official">GitHub 官方直连</option>
          <option value="mirror">优先加速镜像</option>
        </select>
      </label>

      <div class="entry row between">
        <div>
          自动检查更新
          <div class="sub">仅自动检查并提示新版本，绝不自动安装</div>
        </div>
        <button
          role="switch"
          :aria-checked="autoCheckEnabled"
          :class="['switch', { on: autoCheckEnabled }]"
          :disabled="isRunning"
          @click="
            autoCheckEnabled = !autoCheckEnabled;
            onSavePreferences();
          "
        />
      </div>

      <div class="row" style="margin-top: 14px; gap: 10px">
        <button
          class="primary"
          style="margin-top: 0; flex: 1"
          :disabled="checking || isRunning || !status.available"
          @click="onCheckUpdate"
        >
          {{ checking ? '正在检查 GitHub 发行版...' : '检查更新' }}
        </button>
        <button
          v-if="pwaState.updateReady || pwaState.pendingVersion"
          class="pill on"
          @click="applyPwaUpdate()"
        >
          切换新版 PWA
        </button>
      </div>

      <!-- Check Update Result -->
      <div v-if="checkResult && checkResult.ok" class="border" style="margin-top: 16px">
        <div class="row between line">
          <small>最新兼容版本</small>
          <strong>{{ checkResult.latestVersion || '暂无发布' }}</strong>
        </div>
        <div v-if="checkResult.latestApkVersion" class="row between line">
          <small>APK 版本 / 大小</small>
          <span>{{ checkResult.latestApkVersion }} · {{ formatBytes(checkResult.totalSizeBytes) }}</span>
        </div>
        <div v-if="checkResult.releaseNotes" class="sub" style="margin: 8px 0">
          {{ checkResult.releaseNotes }}
        </div>

        <template v-if="checkResult.updateAvailable && !isRunning">
          <div v-if="!confirmingStart">
            <button class="primary" :disabled="auth.isMockMode" @click="confirmingStart = true">
              {{ auth.isMockMode ? '模拟模式下不执行真实更新' : `一键更新至 ${checkResult.latestVersion}` }}
            </button>
          </div>
          <div v-else class="banner" style="margin-top: 12px; flex-direction: column; align-items: stretch">
            <span>
              确认更新至 <strong>{{ checkResult.latestVersion }}</strong>？更新将在路由器端独立执行并自动备份当前版本以支持失败回退，不会修改网络或 LuCI 配置。
            </span>
            <div class="row" style="margin-top: 10px">
              <button class="pill on" @click="onConfirmStartUpdate">确认开始更新</button>
              <button class="pill" @click="confirmingStart = false">取消</button>
            </div>
          </div>
        </template>
        <p v-else-if="!checkResult.updateAvailable" class="sub" style="margin-top: 8px">
          {{ checkResult.message || '当前已是该渠道最新兼容版本。' }}
        </p>
      </div>

      <!-- Active / Recent Task Progress & Real Logs -->
      <div v-if="progressInfo && progressInfo.taskId" class="border" style="margin-top: 16px">
        <div class="row between line">
          <small>任务 {{ progressInfo.taskId }}</small>
          <span>{{ progressInfo.progress }}% · {{ progressInfo.state }}</span>
        </div>
        <progress :value="progressInfo.progress" max="100" />
        <p class="sub" style="margin: 6px 0">{{ progressInfo.message }}</p>
        <p v-if="progressInfo.error" class="sub" style="color: #b91c1c">{{ progressInfo.error }}</p>
        <button v-if="canCancel" class="pill" style="margin-top: 8px" @click="onCancelTask">
          安全取消任务
        </button>
        <pre v-if="taskLogs" style="margin-top: 10px; max-height: 180px; overflow: auto">{{ taskLogs }}</pre>
      </div>

      <!-- Rollback to previous verified version -->
      <div v-if="status.rollbackAvailable && !isRunning" class="border" style="margin-top: 16px">
        <div class="row between line">
          <small>可回退版本</small>
          <span>{{ status.previousVersion }}</span>
        </div>
        <button v-if="!confirmingRollback" class="pill" :disabled="auth.isMockMode" @click="confirmingRollback = true">
          回退至上一版本 ({{ status.previousVersion }})
        </button>
        <div v-else class="banner" style="margin-top: 8px; flex-direction: column; align-items: stretch">
          <span>确认使用本地已验证备份回退至 {{ status.previousVersion }}？</span>
          <div class="row" style="margin-top: 8px">
            <button class="pill on" @click="onConfirmRollback">确认回退</button>
            <button class="pill" @click="confirmingRollback = false">取消</button>
          </div>
        </div>
      </div>

      <!-- History -->
      <details v-if="historyItems.length > 0" style="margin-top: 14px">
        <summary style="cursor: pointer; font-size: 14px; color: var(--blue)">历史更新记录 ({{ historyItems.length }})</summary>
        <div v-for="item in historyItems" :key="item.timestamp + item.to" class="entry row between">
          <div>
            {{ item.action }}: {{ item.from }} → {{ item.to }}
            <div class="sub">{{ item.timestamp }}</div>
          </div>
          <span :class="['badge', item.result === 'completed' || item.result === 'rolled-back' ? 'ok' : 'err']">
            {{ item.result }}
          </span>
        </div>
      </details>

      <!-- SSH Manual Update & Emergency Recovery -->
      <details style="margin-top: 14px">
        <summary style="cursor: pointer; font-size: 14px; color: var(--blue)">SSH 手动更新与应急恢复命令</summary>
        <pre style="margin-top: 8px"># SSH 手动检查与更新
mywrt check-update --channel {{ selectedChannel }}
mywrt update --channel {{ selectedChannel }}

# SSH 回退与应急修复
mywrt rollback
mywrt repair --channel {{ selectedChannel }}</pre>
      </details>
    </template>
  </div>
</template>
