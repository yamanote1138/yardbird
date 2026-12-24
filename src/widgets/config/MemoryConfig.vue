<template>
  <div class="space-y-3">
    <div>
      <label class="text-sm text-neutral-300 block mb-1">Memory</label>
      <div v-if="options.length > 0" class="flex flex-col gap-1 max-h-48 overflow-y-auto">
        <button
          v-for="m in options"
          :key="m.name"
          class="px-3 py-2 text-sm rounded border text-left transition-colors"
          :class="selected === m.name
            ? 'border-blue-500 bg-blue-500/20 text-blue-300'
            : 'border-white/20 bg-white/5 text-neutral-300 hover:border-white/40'"
          @click="selected = m.name"
        >
          {{ m.userName || m.name }}
          <span class="text-xs text-neutral-500 ml-1">({{ m.name }})</span>
        </button>
      </div>
      <div v-else>
        <UInput v-model="selected" placeholder="Memory system name (e.g. IMSHOWSTATE)" class="w-full" />
        <p class="text-xs text-neutral-500 mt-1">No memories loaded yet — enter name manually</p>
      </div>
    </div>
    <div>
      <label class="text-sm text-neutral-300 block mb-1">Label (optional)</label>
      <UInput v-model="label" placeholder="Shown instead of the memory name" class="w-full" />
    </div>
    <div>
      <label class="text-sm text-neutral-300 block mb-1">Command buttons (optional)</label>
      <UInput v-model="commands" placeholder="Comma-separated values, e.g. start, stop" class="w-full" />
      <p class="text-xs text-neutral-500 mt-1">Each value becomes a button that writes it to the memory</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useJmri } from '@/plugins/jmri'

const props = defineProps<{ config: Record<string, unknown> }>()
const emit = defineEmits<{ update: [config: Record<string, unknown>] }>()

const { memories } = useJmri()

const selected = ref<string>((props.config.name as string) ?? '')
const label = ref<string>((props.config.label as string) ?? '')
const commands = ref<string>((props.config.commands as string) ?? '')

const options = computed(() =>
  [...memories.value].sort((a, b) => (a.userName || a.name).localeCompare(b.userName || b.name))
)

watch([selected, label, commands], () => {
  emit('update', { name: selected.value, label: label.value, commands: commands.value })
}, { immediate: true })
</script>
