import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api, apiClient, IS_MOCK_MODE } from '@/api'
import { ApiError, describeError } from '@/api/errors'
import type { ConnectionState, SessionInfo } from '@/types/models'

export const useAuthStore = defineStore('auth', () => {
  const session = ref<SessionInfo | null>(null)
  const connectionState = ref<ConnectionState>('auth-required')
  const loading = ref(false)
  const errorMessage = ref('')
  const isMockMode = IS_MOCK_MODE

  const isAuthenticated = computed(() => Boolean(session.value))
  const username = computed(() => session.value?.username ?? '')

  apiClient.setListeners({
    onSessionExpired() {
      session.value = null
      connectionState.value = 'auth-required'
      errorMessage.value = '登录会话已过期，请重新登录'
    },
    onNetworkLost() {
      connectionState.value = 'offline'
    },
    onNetworkRecovered() {
      if (session.value) connectionState.value = 'connected'
    },
  })

  async function login(user: string, password: string): Promise<boolean> {
    loading.value = true
    errorMessage.value = ''
    connectionState.value = 'connecting'
    try {
      const info = await api.auth.login(user, password)
      session.value = info
      connectionState.value = 'connected'
      return true
    } catch (e) {
      session.value = null
      if (e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout')) {
        connectionState.value = 'offline'
      } else {
        connectionState.value = 'auth-required'
      }
      errorMessage.value = e instanceof ApiError && e.kind === 'auth' ? '用户名或密码错误' : describeError(e)
      return false
    } finally {
      loading.value = false
    }
  }

  async function logout(): Promise<void> {
    await api.auth.logout()
    session.value = null
    connectionState.value = 'auth-required'
    errorMessage.value = ''
  }

  function clearError(): void {
    errorMessage.value = ''
  }

  return {
    session,
    connectionState,
    loading,
    errorMessage,
    isMockMode,
    isAuthenticated,
    username,
    login,
    logout,
    clearError,
  }
})
