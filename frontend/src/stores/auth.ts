import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, apiClient, IS_MOCK_MODE } from '@/api'
import { ApiError, describeError } from '@/api/errors'
import type { ConnectionState, SessionInfo } from '@/types/models'

// A non-secret presentation preference only. It never grants access, identifies
// an account or persists the router session, device data, or credentials.
const SHELL_KEY = 'mywrt.ui.opened'
function readShellPreference(): boolean {
  try { return localStorage.getItem(SHELL_KEY) === '1' } catch { return false }
}
function saveShellPreference(opened: boolean): void {
  try {
    if (opened) localStorage.setItem(SHELL_KEY, '1')
    else localStorage.removeItem(SHELL_KEY)
  } catch { /* storage can be disabled */ }
}

export const useAuthStore = defineStore('auth', () => {
  const session = ref<SessionInfo | null>(null)
  const shellRequested = ref(!IS_MOCK_MODE && readShellPreference())
  const connectionState = ref<ConnectionState>(shellRequested.value ? 'connecting' : 'auth-required')
  const loading = ref(false)
  const errorMessage = ref('')
  const isMockMode = IS_MOCK_MODE
  const isAuthenticated = computed(() => Boolean(session.value))
  const canManage = computed(() => isAuthenticated.value && connectionState.value === 'connected')
  const showShell = computed(() => isAuthenticated.value || shellRequested.value || connectionState.value === 'offline')
  const username = computed(() => session.value?.username ?? '')
  let generation = 0
  let probing = false

  function markOffline(): void {
    if (isMockMode) return
    generation++
    shellRequested.value = true
    apiClient.setSuspended(true)
    connectionState.value = 'offline'
  }

  apiClient.setListeners({
    onSessionExpired() {
      session.value = null
      apiClient.setSuspended(true)
      // Loss of a memory-only credential is not proof of connectivity.
      if (connectionState.value !== 'offline') connectionState.value = 'auth-required'
      errorMessage.value = '登录会话已过期，请重新登录'
    },
    onNetworkLost() { markOffline() },
  })

  async function retryConnection(): Promise<void> {
    if (isMockMode || probing || loading.value || canManage.value) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      markOffline()
      return
    }
    probing = true
    const epoch = generation
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 3500)
    try {
      // HEAD bypasses the root worker's navigation/static cache. No auth data.
      const response = await fetch('/', {
        method: 'HEAD', cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: ctrl.signal,
      })
      if (epoch !== generation || loading.value || canManage.value) return
      if (!response.ok || response.headers.get('X-MyWrt-Shell') !== '1') {
        apiClient.setSuspended(true)
        connectionState.value = 'error'
        errorMessage.value = '路由器管理入口不可用或当前未启用 MyWrt'
        return
      }
      if (!session.value) {
        connectionState.value = 'auth-required'
        return
      }
      const result = await api.auth.verify()
      if (epoch !== generation || loading.value) return
      if (result.status === 'valid' || result.status === 'permission-denied') {
        apiClient.setSuspended(false)
        connectionState.value = 'connected'
        errorMessage.value = ''
      } else if (result.status === 'network-error') {
        markOffline()
      } else if (result.status === 'expired' || result.status === 'invalid') {
        session.value = null
        apiClient.setSession(null)
        apiClient.setSuspended(true)
        connectionState.value = 'auth-required'
      } else {
        apiClient.setSuspended(true)
        connectionState.value = 'error'
        errorMessage.value = '暂时无法验证路由器会话，请重试'
      }
    } catch {
      if (epoch === generation && !loading.value && !canManage.value) markOffline()
    } finally {
      clearTimeout(timer)
      probing = false
    }
  }

  async function login(user: string, password: string): Promise<boolean> {
    const epoch = ++generation
    loading.value = true
    errorMessage.value = ''
    connectionState.value = 'connecting'
    try {
      const info = await api.auth.login(user, password)
      if (epoch !== generation) {
        apiClient.setSession(null)
        return false
      }
      session.value = info
      shellRequested.value = true
      if (!isMockMode) saveShellPreference(true)
      apiClient.setSuspended(false)
      connectionState.value = 'connected'
      return true
    } catch (e) {
      session.value = null
      apiClient.setSession(null)
      apiClient.setSuspended(true)
      if (e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout')) markOffline()
      else if (connectionState.value !== 'offline') connectionState.value = 'auth-required'
      errorMessage.value = e instanceof ApiError && e.kind === 'auth' ? '用户名或密码错误' : describeError(e)
      return false
    } finally {
      loading.value = false
    }
  }

  async function logout(): Promise<void> {
    generation++
    shellRequested.value = false
    saveShellPreference(false)
    session.value = null
    apiClient.setSuspended(true)
    connectionState.value = 'auth-required'
    errorMessage.value = ''
    await api.auth.logout()
  }

  function clearError(): void { errorMessage.value = '' }

  return {
    session, connectionState, loading, errorMessage, isMockMode, isAuthenticated,
    canManage, showShell, username, login, logout, clearError, markOffline, retryConnection,
  }
})
