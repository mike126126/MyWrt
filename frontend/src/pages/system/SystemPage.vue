<script setup lang="ts">
import FeatureModules from '@/components/FeatureModules.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'
import { formatBytes, formatUptime } from '@/utils/format'

const data = useRouterDataStore()
const ui = useUiStore()
const appVersion = __APP_VERSION__
</script>

<template>
  <PageHeader :tab-index="4" title="系统管理" />

  <article>
    <div class="row between">
      <h2>{{ data.overview?.hostname || '路由器系统' }}</h2>
      <button class="link" @click="ui.openFeature('info')">设备信息</button>
    </div>
    <div class="row between line">
      <small>固件</small>
      <span>{{ data.overview ? `${data.overview.distro} · ${data.overview.version}` : '不可用' }}</span>
    </div>
    <div class="row between line">
      <small>内核 / 包管理</small>
      <span>{{ data.overview?.kernel ?? '不可用' }} · {{ data.overview?.packageManager ?? 'unknown' }}</span>
    </div>
    <div class="row between line">
      <small>运行时间</small>
      <span>{{ formatUptime(data.overview?.uptimeSeconds) }}</span>
    </div>
    <div class="row between line">
      <small>存储空间</small>
      <span>
        {{
          data.overview?.storage
            ? `${formatBytes(data.overview.storage.usedBytes)} / ${formatBytes(data.overview.storage.totalBytes)}`
            : '不可用'
        }}
      </span>
    </div>
    <div class="row between line">
      <small>MyWrt 版本</small>
      <span>v{{ appVersion }}</span>
    </div>
  </article>

  <FeatureModules :tab-index="4" />
</template>
