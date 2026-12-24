<template>
  <div class="p-2">
    <div
      v-if="time"
      class="flex items-center gap-2 rounded-md px-3 py-1.5 border border-white/20 bg-white/5 text-neutral-200"
      data-testid="clock-box"
    >
      <UIcon name="i-mdi-clock-fast" class="shrink-0 text-lg" />
      <div class="min-w-0 flex-1 leading-tight">
        <div class="truncate text-sm @[120px]:text-base font-medium tabular-nums" data-testid="clock-time">{{ time }}</div>
        <div v-if="rate" class="truncate text-[10px] text-neutral-400" data-testid="clock-rate">{{ rate }}</div>
      </div>
    </div>
    <p v-else class="text-neutral-500 text-sm">Fast clock not available</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useJmri } from '@/plugins/jmri'

// JMRI publishes the fast clock through two internal memories
const TIME_MEMORY = 'IMCURRENTTIME'
const RATE_MEMORY = 'IMRATEFACTOR'

const { jmriState } = useJmri()

const time = computed(() => jmriState.value.memories.get(TIME_MEMORY)?.value || '')

const rate = computed(() => {
  const raw = jmriState.value.memories.get(RATE_MEMORY)?.value
  if (!raw) return ''
  const n = Number(raw)
  return Number.isFinite(n) ? `${n}:1` : raw
})
</script>
