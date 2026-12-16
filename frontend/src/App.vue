<script setup lang="ts">
import { onMounted } from 'vue'
import AppShell from '@/layouts/AppShell.vue'
import LoginView from '@/pages/auth/LoginView.vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()

onMounted(() => {
  // In isolated mock mode (dev / visual diff), auto-establish a mock session
  // unless `?login=1` is passed to inspect the login view directly.
  if (auth.isMockMode && !window.location.search.includes('login=1') && !auth.isAuthenticated) {
    void auth.login('root', 'mock-dev')
  }
})
</script>

<template>
  <AppShell v-if="auth.isAuthenticated" />
  <LoginView v-else />
</template>
