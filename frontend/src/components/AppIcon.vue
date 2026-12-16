<script setup lang="ts">
import { BRAND_LOGO_PATH, ICON_PATHS } from '@/utils/icons'

const props = withDefaults(
  defineProps<{
    index?: number
    logo?: boolean
  }>(),
  {
    index: 0,
    logo: false,
  },
)
</script>

<template>
  <svg
    v-if="props.logo"
    viewBox="0 0 40 40"
    fill="none"
    stroke="#2165f5"
    stroke-width="4.3"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="BRAND_LOGO_PATH" />
  </svg>
  <svg
    v-else
    viewBox="0 0 24 24"
    stroke="currentColor"
    fill="none"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="ICON_PATHS[props.index] ?? ICON_PATHS[0]" />
  </svg>
</template>
