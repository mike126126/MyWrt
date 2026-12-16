<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue'
import AppShell from '@/layouts/AppShell.vue'
import LoginView from '@/pages/auth/LoginView.vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
let retryTimer: ReturnType<typeof setInterval> | undefined

function retry(): void {
  if (!document.hidden) void auth.retryConnection()
}
function offline(): void { auth.markOffline() }

onMounted(() => {
  if (auth.isMockMode) {
    if (!window.location.search.includes('login=1') && !auth.isAuthenticated)
      void auth.login('root', 'mock-dev')
    return
  }
  if (!navigator.onLine) offline()
  else retry()
  window.addEventListener('online', retry)
  window.addEventListener('offline', offline)
  document.addEventListener('visibilitychange', retry)
  retryTimer = setInterval(retry, 10000)
})
onBeforeUnmount(() => {
  if (retryTimer !== undefined) clearInterval(retryTimer)
  window.removeEventListener('online', retry)
  window.removeEventListener('offline', offline)
  document.removeEventListener('visibilitychange', retry)
})
</script>

<template>
  <AppShell v-if="auth.showShell" />
  <LoginView v-else />
</template>
