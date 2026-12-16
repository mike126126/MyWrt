<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { formatSpeedMBps } from '@/utils/format'
import type { TrafficPoint } from '@/types/models'

const props = defineProps<{
  history: TrafficPoint[]
  rxBytesPerSec: number | null
  txBytesPerSec: number | null
}>()

const period = ref<0 | 1 | 2>(0)
const hoverTip = ref<{ visible: boolean; leftPct: number; text: string }>({
  visible: false,
  leftPct: 50,
  text: '',
})

const PERIOD_LABELS = ['实时', '24 小时', '7 天'] as const
const AXIS_LABELS = [
  ['60秒前', '50秒', '40秒', '30秒', '20秒', '10秒', '现在'],
  ['24小时前', '20时', '16时', '12时', '8时', '4时', '现在'],
  ['6天前', '5天前', '4天前', '3天前', '前天', '昨天', '今天'],
] as const

const rxDisplay = computed(() => {
  if (period.value !== 0) return { value: '--', unit: 'GB' }
  return formatSpeedMBps(props.rxBytesPerSec)
})

const txDisplay = computed(() => {
  if (period.value !== 0) return { value: '--', unit: 'GB' }
  return formatSpeedMBps(props.txBytesPerSec)
})

function buildCurve(values: number[], maxVal: number): string {
  const count = 41
  const padded = new Array<number>(count).fill(0)
  const slice = values.slice(-count)
  const offset = count - slice.length
  for (let i = 0; i < slice.length; i++) padded[offset + i] = slice[i] ?? 0
  const scale = maxVal > 0 ? maxVal : 1
  const ys = padded.map((v) => 120 - Math.min(1, v / scale) * 102)
  let d = `M0 ${(ys[0] ?? 120).toFixed(1)}`
  for (let i = 1; i < ys.length; i++) {
    const prev = ys[i - 1] ?? 120
    const curr = ys[i] ?? 120
    const cx = 15 * (i - 1) + 7.5
    d += ` C${cx} ${prev.toFixed(1)} ${cx} ${curr.toFixed(1)} ${15 * i} ${curr.toFixed(1)}`
  }
  return d
}

const maxSeriesVal = computed(() => {
  if (period.value !== 0 || props.history.length === 0) return 1024 * 1024
  let max = 1024 * 100
  for (const pt of props.history) {
    if (pt.rxBytesPerSec > max) max = pt.rxBytesPerSec
    if (pt.txBytesPerSec > max) max = pt.txBytesPerSec
  }
  return max * 1.15
})

const rxPath = computed(() =>
  period.value === 0 ? buildCurve(props.history.map((p) => p.rxBytesPerSec), maxSeriesVal.value) : 'M0 120 L600 120',
)
const txPath = computed(() =>
  period.value === 0 ? buildCurve(props.history.map((p) => p.txBytesPerSec), maxSeriesVal.value) : 'M0 120 L600 120',
)

function onPointerMove(e: PointerEvent): void {
  if (period.value !== 0 || props.history.length === 0) return
  const svg = e.currentTarget as SVGSVGElement | null
  if (!svg) return
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
  const idx = Math.min(props.history.length - 1, Math.round(ratio * (props.history.length - 1)))
  const pt = props.history[idx]
  if (!pt) return
  const rx = formatSpeedMBps(pt.rxBytesPerSec)
  const tx = formatSpeedMBps(pt.txBytesPerSec)
  hoverTip.value = {
    visible: true,
    leftPct: Math.min(65, Math.max(5, ratio * 90)),
    text: `↓ ${rx.value} ${rx.unit}  ↑ ${tx.value} ${tx.unit}`,
  }
}

function onPointerLeave(): void {
  hoverTip.value.visible = false
}
</script>

<template>
  <article class="hero">
    <div class="row between">
      <h2>网络流量</h2>
      <div class="tabs">
        <button
          v-for="(label, idx) in PERIOD_LABELS"
          :key="label"
          :class="{ on: period === idx }"
          @click="period = idx as 0 | 1 | 2"
        >
          {{ label }}
        </button>
      </div>
    </div>

    <div class="metrics">
      <div>
        <small style="color: white">
          <AppIcon :index="17" />{{ period ? '累计' : '' }}下载
        </small>
        <div class="num">
          {{ rxDisplay.value }} <small>{{ rxDisplay.unit }}</small>
        </div>
      </div>
      <div>
        <small style="color: #80fff0">
          <AppIcon :index="18" />{{ period ? '累计' : '' }}上传
        </small>
        <div class="num">
          {{ txDisplay.value }} <small>{{ txDisplay.unit }}</small>
        </div>
      </div>
    </div>

    <svg
      class="plot"
      viewBox="0 0 600 130"
      preserveAspectRatio="none"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
    >
      <defs>
        <linearGradient id="mywrt-rx-grad" x2="0" y2="1">
          <stop stop-color="white" stop-opacity=".35" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="mywrt-tx-grad" x2="0" y2="1">
          <stop stop-color="#65f7ea" stop-opacity=".35" />
          <stop offset="1" stop-color="#65f7ea" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path
        v-for="y in [15, 50, 85, 120]"
        :key="y"
        :d="`M0 ${y}H600`"
        stroke="#ffffff38"
        stroke-dasharray="4 5"
      />
      <path v-if="period === 0 && history.length > 0" :d="`${rxPath} V130 H0 Z`" fill="url(#mywrt-rx-grad)" />
      <path v-if="period === 0 && history.length > 0" :d="rxPath" fill="none" stroke="white" stroke-width="2.6" vector-effect="non-scaling-stroke" />
      <path v-if="period === 0 && history.length > 0" :d="`${txPath} V130 H0 Z`" fill="url(#mywrt-tx-grad)" />
      <path v-if="period === 0 && history.length > 0" :d="txPath" fill="none" stroke="#65f7ea" stroke-width="2.6" vector-effect="non-scaling-stroke" />
    </svg>

    <div v-if="hoverTip.visible" id="tip" :style="{ left: hoverTip.leftPct + '%' }">
      {{ hoverTip.text }}
    </div>

    <div v-if="period !== 0" class="sub" style="margin: 4px 0 6px; font-size: 12px">
      历史累计流量统计将在 v0.1.0-alpha.2 接入持久化采样后启用
    </div>

    <div class="row between axis">
      <span v-for="t in AXIS_LABELS[period]" :key="t">{{ t }}</span>
    </div>
  </article>
</template>
