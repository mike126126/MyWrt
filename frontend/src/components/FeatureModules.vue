<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { FEATURE_GROUPS } from '@/features/catalog'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  tabIndex: 0 | 1 | 2 | 3 | 4
}>()

const ui = useUiStore()
const groups = computed(() => FEATURE_GROUPS.filter((g) => g.tab === props.tabIndex))
</script>

<template>
  <div class="modules">
    <article v-for="group in groups" :key="group.title" :style="{ '--tone': group.tone }">
      <h2>{{ group.title }}</h2>
      <button
        v-for="item in group.items"
        :key="item.id"
        class="action"
        :style="{ '--a': item.tone, '--t': item.tone + '12' }"
        @click="ui.openFeature(item.id)"
      >
        <span class="icon"><AppIcon :index="item.icon" /></span>
        <span>
          {{ item.name }}
          <small>{{ item.hint }}</small>
        </span>
        <AppIcon :index="6" />
      </button>
    </article>
  </div>
</template>
