<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import FeatureModules from '@/components/FeatureModules.vue'
import PageHeader from '@/components/PageHeader.vue'
import ResourceRings from '@/components/ResourceRings.vue'
import TrafficChart from '@/components/TrafficChart.vue'
import { formatConnectionType } from '@/api/parsers'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'
import { formatUptime } from '@/utils/format'

const router = useRouter()
const data = useRouterDataStore()
const ui = useUiStore()

const topDevices = computed(() => data.onlineDevices.slice(0, 4))
const loadText = computed(() =>
  data.overview?.loadAvg ? data.overview.loadAvg.map((n) => n.toFixed(2)).join(' / ') : '不可用',
)
const firmwareText = computed(() => {
  if (!data.overview) return '不可用'
  return `${data.overview.distro} ${data.overview.version}`
})
const wirelessSubtitle = computed(() => {
  if (!data.network) return '状态暂不可用'
  if (!data.network.wireless.supported) return '当前设备无 Wi-Fi 硬件'
  const first = data.network.wireless.radios[0]
  return first?.ssid || '已配置无线射频'
})
</script>

<template>
  <PageHeader :tab-index="0" title="网络概览" />

  <div class="grid">
    <TrafficChart
      :history="data.trafficHistory"
      :device="data.network?.wanInterface?.device"
      :rx-bytes-per-sec="data.currentRxBytesPerSec"
      :tx-bytes-per-sec="data.currentTxBytesPerSec"
    />

    <article v-if="data.panelVisibility.systemStatus">
      <div class="row between">
        <h2>系统状态</h2>
        <button class="link" @click="router.push('/system')">查看详情</button>
      </div>
      <ResourceRings
        :cpu-percent="data.overview?.cpuPercent ?? null"
        :memory-percent="data.overview?.memory?.usedPercent ?? null"
        :temperature-c="data.overview?.temperatureC ?? null"
        :storage-percent="data.overview?.storage?.usedPercent ?? null"
      />
      <div class="border">
        <div class="row between line">
          <small>运行时间</small>
          <span>{{ formatUptime(data.overview?.uptimeSeconds) }}</span>
        </div>
        <div class="row between line">
          <small>固件版本</small>
          <span>{{ firmwareText }}</span>
        </div>
        <div class="row between line">
          <small>系统负载</small>
          <span>{{ loadText }}</span>
        </div>
      </div>
    </article>

    <article v-if="data.panelVisibility.onlineDevices">
      <div class="row between">
        <h2>
          在线设备　<small>{{ data.lastUpdatedAt ? data.onlineDevices.length : '--' }} 台</small>
        </h2>
        <button class="link" @click="router.push('/devices')">查看全部</button>
      </div>
      <div class="list">
        <button v-for="dev in topDevices" :key="dev.id" class="device" @click="ui.openDevice(dev)">
          <span class="icon"><AppIcon :index="dev.connectionType === 'wired' ? 9 : 8" /></span>
          <span>
            {{ dev.name }}
            <small>{{ dev.ip || dev.mac }}</small>
          </span>
          <small class="conn">{{ formatConnectionType(dev.connectionType) }}</small>
          <span>在线</span>
          <AppIcon :index="6" />
        </button>
        <p v-if="topDevices.length === 0" class="sub">{{ data.lastUpdatedAt ? '暂无已识别的在线终端' : '设备数据尚不可用' }}</p>
      </div>
    </article>

    <article v-if="data.panelVisibility.quickActions">
      <h2>快捷操作</h2>
      <div class="list">
        <button
          class="action"
          style="--a: #2368f4; --t: #2368f412"
          @click="ui.openFeature('wifi')"
        >
          <span class="icon"><AppIcon :index="11" /></span>
          <span>无线设置<small>{{ wirelessSubtitle }}</small></span>
          <AppIcon :index="6" />
        </button>
        <button
          class="action"
          style="--a: #08ae88; --t: #08ae8812"
          @click="ui.openFeature('guest')"
        >
          <span class="icon"><AppIcon :index="12" /></span>
          <span>访客网络<small>暂未接入（alpha.4）</small></span>
          <AppIcon :index="6" />
        </button>
        <button
          class="action"
          style="--a: #8159ed; --t: #8159ed12"
          @click="ui.openFeature('speed')"
        >
          <span class="icon"><AppIcon :index="13" /></span>
          <span>网络测速<small>暂未接入（alpha.4）</small></span>
          <AppIcon :index="6" />
        </button>
        <button
          class="action"
          style="--a: #f58a31; --t: #f58a3112"
          @click="ui.openFeature('restart')"
        >
          <span class="icon"><AppIcon :index="14" /></span>
          <span>重启路由器<small>暂未开放（alpha.6）</small></span>
          <AppIcon :index="6" />
        </button>
      </div>
    </article>
  </div>

  <FeatureModules :tab-index="0" />
</template>
