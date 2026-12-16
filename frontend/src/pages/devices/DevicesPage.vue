<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import FeatureModules from '@/components/FeatureModules.vue'
import PageHeader from '@/components/PageHeader.vue'
import { formatConnectionType } from '@/api/parsers'
import { useRouterDataStore } from '@/stores/routerData'
import { useUiStore } from '@/stores/ui'

const data = useRouterDataStore()
const ui = useUiStore()

const filter = ref<'all' | 'online' | 'lease'>('all')
const query = ref('')

const filteredDevices = computed(() => {
  const q = query.value.trim().toLowerCase()
  return data.devices.filter((d) => {
    if (filter.value === 'online' && d.state !== 'online') return false
    if (filter.value === 'lease' && d.state !== 'lease-only') return false
    if (!q) return true
    return [d.name, d.ip, d.mac].join(' ').toLowerCase().includes(q)
  })
})
</script>

<template>
  <PageHeader :tab-index="1" title="设备管理" />

  <article>
    <div class="row tools">
      <button :class="['pill', { on: filter === 'all' }]" @click="filter = 'all'">
        全部 {{ data.lastUpdatedAt ? data.devices.length : '--' }}
      </button>
      <button :class="['pill', { on: filter === 'online' }]" @click="filter = 'online'">
        在线 {{ data.lastUpdatedAt ? data.onlineDevices.length : '--' }}
      </button>
      <button :class="['pill', { on: filter === 'lease' }]" @click="filter = 'lease'">
        仅租约 {{ data.lastUpdatedAt ? data.leaseOnlyDevices.length : '--' }}
      </button>
      <input v-model="query" type="search" placeholder="搜索设备名称 / IP / MAC" />
    </div>

    <div class="list">
      <button v-for="dev in filteredDevices" :key="dev.id" class="device" @click="ui.openDevice(dev)">
        <span class="icon"><AppIcon :index="dev.connectionType === 'wired' ? 9 : 8" /></span>
        <span>
          {{ dev.name }}
          <small>{{ dev.ip || dev.mac }}</small>
        </span>
        <small class="conn">{{ formatConnectionType(dev.connectionType) }}</small>
        <span>{{ dev.state === 'online' ? '在线' : '仅租约' }}</span>
        <AppIcon :index="6" />
      </button>
      <p v-if="filteredDevices.length === 0" class="sub">{{ data.lastUpdatedAt ? '没有符合条件的设备' : '设备数据尚不可用' }}</p>
    </div>
  </article>

  <FeatureModules :tab-index="1" />
</template>
