<script setup lang="ts">
import { ICON_PATHS } from '@/utils/icons'

const logoUrl = `${import.meta.env.BASE_URL}icons/logo.svg`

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
  <img
    v-if="props.logo"
    :src="logoUrl"
    class="mywrt-brand-logo"
    width="39"
    height="39"
    alt=""
    aria-hidden="true"
  />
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
