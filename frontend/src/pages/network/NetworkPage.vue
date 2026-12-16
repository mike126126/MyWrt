<script setup lang="ts">
import FeatureModules from '@/components/FeatureModules.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useRouterDataStore } from '@/stores/routerData'

const data = useRouterDataStore()
</script>

<template>
  <PageHeader :tab-index="2" title="网络设置" />

  <article v-if="data.network" style="margin-bottom: 18px">
    <div class="row between">
      <h2>接口状态（只读）</h2>
      <span :class="['badge', data.network.wanConnected ? 'ok' : 'warn']">
        {{ data.network.wanConnected ? 'WAN 已连接' : 'WAN 未连接' }}
      </span>
    </div>
    <div class="list">
      <div v-for="iface in data.network.interfaces" :key="iface.name" class="row between line">
        <div>
          <strong>{{ iface.name.toUpperCase() }}</strong>
          <small style="margin-left: 8px">{{ iface.proto }} · {{ iface.device || '--' }}</small>
        </div>
        <span>{{ iface.ipv4Addresses[0] || (iface.up ? '已连接' : '未连接') }}</span>
      </div>
      <div class="row between line">
        <small>无线硬件能力</small>
        <span>{{ data.network.wireless.supported ? `${data.network.wireless.radios.length} 个射频` : '未检测到 Wi-Fi 硬件' }}</span>
      </div>
      <div class="row between line">
        <small>DNS 服务器</small>
        <span>{{ data.network.dnsServers.join(', ') || '无' }}</span>
      </div>
    </div>
  </article>

  <FeatureModules :tab-index="2" />
</template>
