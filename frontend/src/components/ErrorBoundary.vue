<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue'

const errorText = ref<string | null>(null)

onErrorCaptured((err) => {
  errorText.value = err instanceof Error ? err.message : String(err)
  return false
})

function reset(): void {
  errorText.value = null
}
</script>

<template>
  <article v-if="errorText" class="wide" style="margin-top: 24px">
    <h2>界面渲染出现异常</h2>
    <p class="sub" style="margin: 12px 0">{{ errorText }}</p>
    <button class="primary" @click="reset">重试渲染</button>
  </article>
  <slot v-else />
</template>
