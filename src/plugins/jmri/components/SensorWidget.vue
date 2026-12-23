<template>
  <div class="p-2">
    <div
      v-if="sensor"
      class="flex items-center gap-2 rounded-md px-3 py-1.5 border"
      :class="boxClass"
      data-testid="sensor-box"
    >
      <UIcon :name="icon" class="shrink-0 text-lg" />
      <div class="min-w-0 flex-1 leading-tight">
        <div class="truncate text-xs @[120px]:text-sm">{{ sensor.userName || sensor.name }}</div>
        <div class="truncate text-[10px] text-neutral-400" data-testid="sensor-status">{{ status }}</div>
      </div>
    </div>
    <p v-else class="text-neutral-500 text-sm">Sensor not found: {{ name }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useJmri } from '@/plugins/jmri'
import { SensorState } from '@/types/jmri'

const props = defineProps<{ name: string }>()

const { jmriState } = useJmri()

const sensor = computed(() => jmriState.value.sensors.get(props.name))

// Tick so the "last active" age stays current
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => { if (timer) clearInterval(timer) })

const boxClass = computed(() => {
  switch (sensor.value?.state) {
    case SensorState.ACTIVE:   return 'border-red-500/60 bg-red-500/20 text-red-200'
    case SensorState.INACTIVE: return 'border-white/20 bg-white/5 text-neutral-300'
    default:                   return 'border-amber-500/60 bg-amber-500/15 text-amber-200'
  }
})

const icon = computed(() => {
  switch (sensor.value?.state) {
    case SensorState.ACTIVE:   return 'i-mdi-radiobox-marked'
    case SensorState.INACTIVE: return 'i-mdi-radiobox-blank'
    default:                   return 'i-heroicons-question-mark-circle'
  }
})

function ago(from: number): string {
  const s = Math.max(0, Math.round((now.value - from) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  return `${Math.floor(s / 3600)}h ago`
}

const status = computed(() => {
  const s = sensor.value
  if (!s) return ''
  switch (s.state) {
    case SensorState.ACTIVE:       return 'Active'
    case SensorState.INACTIVE:
      // Short pulses (e.g. a beam break) are easy to miss, so show when it last fired
      return s.lastActive ? `Inactive · last active ${ago(s.lastActive)}` : 'Inactive'
    case SensorState.INCONSISTENT: return 'Inconsistent'
    default:                       return 'Unknown'
  }
})
</script>
