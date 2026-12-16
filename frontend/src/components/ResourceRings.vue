<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  cpuPercent: number | null
  memoryPercent: number | null
  temperatureC: number | null
  storagePercent: number | null
}>()

const rings = computed(() => [
  {
    label: 'CPU',
    color: '#2971ff',
    pct: props.cpuPercent ?? 0,
    text: props.cpuPercent !== null ? `${props.cpuPercent}%` : '--',
  },
  {
    label: '内存',
    color: '#18bec1',
    pct: props.memoryPercent ?? 0,
    text: props.memoryPercent !== null ? `${props.memoryPercent}%` : '--',
  },
  props.temperatureC !== null
    ? {
        label: '温度',
        color: '#ff9f47',
        pct: Math.min(100, Math.max(0, props.temperatureC)),
        text: `${props.temperatureC}°C`,
      }
    : {
        label: '存储',
        color: '#ff9f47',
        pct: props.storagePercent ?? 0,
        text: props.storagePercent !== null ? `${props.storagePercent}%` : '--',
      },
])
</script>

<template>
  <div class="rings">
    <div v-for="ring in rings" :key="ring.label">
      <div class="ring" :style="{ '--c': ring.color, '--v': `${ring.pct}%` }">
        <b>{{ ring.text }}</b>
      </div>
      <small>{{ ring.label }}</small>
    </div>
  </div>
</template>
