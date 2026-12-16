<script setup lang="ts">
import { ref } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{ embedded?: boolean }>()
const auth = useAuthStore()
const username = ref('root')
const password = ref('')
const appVersion = __APP_VERSION__

async function onSubmit(): Promise<void> {
  if (auth.loading) return
  await auth.login(username.value, password.value)
  // Always clear password from reactive state immediately after submit
  password.value = ''
}
</script>

<template>
  <div :class="['login-shell', { 'login-embedded': props.embedded }]">
    <section class="login-card" aria-label="登录 MyWrt">
      <div class="brand">
        <AppIcon :logo="true" />
        MyWrt
      </div>
      <p class="sub">
        {{ auth.isMockMode ? '开发模拟环境 · 任意非空密码登录（输入 wrong 测试错误）' : '使用 OpenWrt 路由器管理员账号登录' }}
      </p>

      <form autocomplete="on" @submit.prevent="onSubmit">
        <label>
          用户名
          <input
            v-model="username"
            name="username"
            autocomplete="username"
            required
            :disabled="auth.loading"
          />
        </label>
        <label>
          密码
          <input
            v-model="password"
            type="password"
            name="password"
            autocomplete="current-password"
            :disabled="auth.loading"
          />
        </label>

        <div v-if="auth.errorMessage" role="alert" class="alert">
          {{ auth.errorMessage }}
        </div>

        <button class="primary" type="submit" :disabled="auth.loading">
          {{ auth.loading ? '正在验证...' : '登录路由器' }}
        </button>
      </form>

      <div class="login-footer">
        <span>MyWrt v{{ appVersion }}</span>
        <a v-if="!props.embedded" class="link" href="/cgi-bin/luci" rel="noopener">系统兼容管理</a>
      </div>
    </section>
  </div>
</template>
