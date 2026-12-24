<template>
  <div class="p-2">
    <div
      class="flex items-center gap-2 rounded-md px-3 py-1.5 border border-white/20 bg-white/5 text-neutral-200"
      data-testid="memory-box"
    >
      <UIcon name="i-mdi-memory" class="shrink-0 text-lg" />
      <div class="min-w-0 flex-1 leading-tight">
        <div class="truncate text-xs @[120px]:text-sm">{{ title }}</div>
        <div class="truncate text-[10px] text-neutral-400" data-testid="memory-value">{{ valueText }}</div>
      </div>
    </div>
    <div v-if="commandList.length" class="mt-1 flex flex-wrap gap-1">
      <UButton
        v-for="c in commandList"
        :key="c"
        size="xs"
        color="neutral"
        :disabled="!isConnected"
        :data-testid="`memory-command-${c}`"
        @click="send(c)"
      >{{ c }}</UButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useJmri } from '@/plugins/jmri'

const props = defineProps<{ name: string; label?: string; commands?: string }>()

const { jmriState, isConnected, setMemory } = useJmri()

const memory = computed(() => jmriState.value.memories.get(props.name))

const title = computed(() => props.label || memory.value?.userName || props.name)

const valueText = computed(() => {
  if (!memory.value) return `Memory not found: ${props.name}`
  return memory.value.value || 'Empty'
})

// Comma-separated values from the widget config; each becomes a button
const commandList = computed(() =>
  (props.commands ?? '').split(',').map(c => c.trim()).filter(Boolean)
)

function send(value: string) {
  setMemory(props.name, value).catch(() => { /* logged in useJmri */ })
}
</script>
