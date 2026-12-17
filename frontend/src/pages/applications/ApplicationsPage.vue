<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import FeatureModules from '@/components/FeatureModules.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'
import { statusLabel } from '@/utils/format'
import { useAuthStore } from '@/stores/auth'
import { safeNativePluginPath } from '@/features/native-compat'

const auth = useAuthStore()
const data = useRouterDataStore()
const ui = useUiStore()

const discoveredInstalled = computed(() =>
  data.applications.filter((a) => a.status === 'available'),
)
const discoveredMissing = computed(() =>
  data.applications.filter((a) => a.status !== 'available'),
)
</script>

<template>
  <PageHeader :tab-index="3" title="应用管理" />

  <article>
    <div class="row between">
      <h2>已发现应用</h2>
      <button class="link" @click="ui.openFeature('installed')">查看全部软件包</button>
    </div>

    <div v-if="discoveredInstalled.length > 0" class="list">
      <div v-for="app in discoveredInstalled" :key="app.id" class="row between line">
        <div class="row">
          <span class="icon"><AppIcon :index="app.iconIndex" /></span>
          <div>
            <div>{{ app.name }}</div>
            <small>{{ app.packageName }} {{ app.version ?? '' }} · {{ app.adapterMode }}</small>
          </div>
        </div>
        <div class="row">
          <span :class="['badge', app.running === false ? 'warn' : 'ok']">
            {{ app.running === true ? '运行中' : app.running === false ? '未启动' : '已安装' }}
          </span>
          <button v-if="auth.canManage && !auth.isMockMode" class="link" @click="ui.openApplication(app.id)">详情</button>
          <a v-if="auth.canManage && !auth.isMockMode && safeNativePluginPath(app.luciPath)" :href="safeNativePluginPath(app.luciPath)" class="link">管理</a>
          <small v-else-if="auth.canManage && !auth.isMockMode">未检测到对应管理菜单</small>
        </div>
      </div>
    </div>
    <p v-else class="sub" style="margin-top: 12px">
      {{ !data.lastUpdatedAt ? '应用数据尚不可用。' : data.packageQuerySupported ? '未检测到已注册的第三方应用插件。' : '需要 mywrt-core 以启用已安装应用自动发现。' }}
    </p>

    <div v-if="discoveredMissing.length > 0" class="border" style="margin-top: 16px">
      <small>已支持适配但当前未安装：</small>
      <div class="row" style="flex-wrap: wrap; margin-top: 8px; gap: 6px">
        <span v-for="app in discoveredMissing" :key="app.id" class="badge">
          {{ app.name }} ({{ statusLabel(app.status) }})
        </span>
      </div>
    </div>
  </article>

  <FeatureModules :tab-index="3" />
</template>
