<template>
  <div class="space-y-3">
    <div v-if="recentLocos.length > 0">
      <p class="text-xs text-neutral-400 mb-1">Recent</p>
      <div class="flex flex-wrap gap-1.5">
        <RosterButton
          v-for="loco in recentLocos"
          :key="`${loco.commandStation ?? ''}:${loco.address}`"
          :entry="loco"
          :selected="selectedAddress"
          :disabled="takenAddresses.has(loco.address)"
          @select="pickRecent(loco)"
        />
      </div>
    </div>

    <div>
      <label class="text-sm text-neutral-300 block mb-1">DCC Address</label>
      <UInput
        v-model="addressStr"
        type="number"
        min="1"
        max="9999"
        placeholder="e.g. 3"
        class="w-full"
      />
      <p v-if="takenAddresses.has(selectedAddress)" class="text-xs text-amber-400 mt-1">
        Address {{ selectedAddress }} is already on another throttle
      </p>
    </div>

    <div v-if="commandStations.length > 0">
      <label class="text-sm text-neutral-300 block mb-1">Command Station</label>
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="cs in commandStations"
          :key="cs.prefix"
          class="px-2 py-1 text-xs rounded border transition-colors"
          :class="selectedCommandStation === cs.prefix
            ? 'border-blue-500 bg-blue-500/20 text-blue-300'
            : 'border-white/20 bg-white/5 text-neutral-300 hover:border-white/40'"
          @click="selectedCommandStation = cs.prefix"
        >
          {{ cs.name }}
        </button>
      </div>
    </div>

    <div v-if="allRoster.length > 0" class="space-y-2">
      <div class="flex items-center justify-between">
        <p class="text-xs text-neutral-500">Or pick from roster:</p>
        <button
          :disabled="isReloading || !isConnected"
          class="text-neutral-500 hover:text-neutral-300 disabled:opacity-40 transition-colors"
          title="Reload roster from JMRI"
          @click="reloadRoster"
        >
          <UIcon name="i-mdi-refresh" class="w-3.5 h-3.5" :class="{ 'animate-spin': isReloading }" />
        </button>
      </div>

      <!-- Filter pills -->
      <div class="flex flex-wrap gap-1">
        <button
          class="px-2 py-0.5 text-xs rounded border transition-colors"
          :class="activeFilter === '__all__'
            ? 'border-blue-500 bg-blue-500/20 text-blue-300'
            : 'border-white/20 bg-white/5 text-neutral-300 hover:border-white/40'"
          @click="activeFilter = '__all__'"
        >
          All
        </button>
        <button
          v-for="group in groupedRoster"
          :key="group.name"
          class="px-2 py-0.5 text-xs rounded border transition-colors"
          :class="activeFilter === group.name
            ? 'border-blue-500 bg-blue-500/20 text-blue-300'
            : 'border-white/20 bg-white/5 text-neutral-300 hover:border-white/40'"
          @click="activeFilter = group.name"
        >
          {{ group.name }}
        </button>
        <button
          v-if="ungroupedRoster.length > 0 && groupedRoster.length > 0"
          class="px-2 py-0.5 text-xs rounded border transition-colors"
          :class="activeFilter === '__ungrouped__'
            ? 'border-blue-500 bg-blue-500/20 text-blue-300'
            : 'border-white/20 bg-white/5 text-neutral-300 hover:border-white/40'"
          @click="activeFilter = '__ungrouped__'"
        >
          Ungrouped
        </button>
      </div>

      <!-- All view: keep existing grouped-sections layout -->
      <template v-if="activeFilter === '__all__'">
        <div v-for="group in groupedRoster" :key="group.name">
          <p class="text-xs text-neutral-400 mb-1">{{ group.name }}</p>
          <div class="flex flex-wrap gap-1.5">
            <RosterButton
              v-for="entry in group.entries"
              :key="entry.address"
              :entry="entry"
              :selected="selectedAddress"
              :disabled="takenAddresses.has(entry.address)"
              @select="selectedAddress = $event"
            />
            <p v-if="!group.entries.length" class="text-xs text-neutral-600">None connected</p>
          </div>
        </div>
        <div v-if="ungroupedRoster.length > 0">
          <p v-if="groupedRoster.length > 0" class="text-xs text-neutral-400 mb-1">DCC Locos</p>
          <div class="flex flex-wrap gap-1.5">
            <RosterButton
              v-for="entry in ungroupedRoster"
              :key="entry.address"
              :entry="entry"
              :selected="selectedAddress"
              :disabled="takenAddresses.has(entry.address)"
              @select="selectedAddress = $event"
            />
          </div>
        </div>
      </template>

      <!-- Named group view: flat list -->
      <template v-else-if="activeFilter !== '__ungrouped__'">
        <div class="flex flex-wrap gap-1.5">
          <RosterButton
            v-for="entry in filteredGroupEntries"
            :key="entry.address"
            :entry="entry"
            :selected="selectedAddress"
            :disabled="takenAddresses.has(entry.address)"
            @select="selectedAddress = $event"
          />
          <p v-if="!filteredGroupEntries.length" class="text-xs text-neutral-600">None connected</p>
        </div>
      </template>

      <!-- Ungrouped view: flat list -->
      <template v-else>
        <div class="flex flex-wrap gap-1.5">
          <RosterButton
            v-for="entry in ungroupedRoster"
            :key="entry.address"
            :entry="entry"
            :selected="selectedAddress"
            :disabled="takenAddresses.has(entry.address)"
            @select="selectedAddress = $event"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, defineComponent, h } from 'vue'
import { useJmri } from '@/plugins/jmri'
import { useRecentLocos, type RecentLoco } from '@/plugins/jmri/useRecentLocos'
import { isDcEntry } from '@/plugins/jmri/dc'
import { useConfig } from '@/core/useConfig'
import { useWidgetConfig } from '@/composables/useWidgetConfig'

const props = defineProps<{ config: Record<string, unknown> }>()
const emit = defineEmits<{ update: [config: Record<string, unknown>] }>()

const { ungroupedRoster, groupedRoster, commandStations, fetchRosterGroups, isConnected, dcGroupName } = useJmri()
const { recentLocos } = useRecentLocos()
const { tabs } = useConfig()
const { pending } = useWidgetConfig()

// Addresses held by other throttle widgets — picking one would put two widgets on one loco
const takenAddresses = computed(() => {
  const self = pending.value?.widgetId
  return new Set(
    tabs.value.flatMap(t => t.widgets)
      .filter(w => w.type === 'jmri-throttle' && w.id !== self)
      .map(w => w.config.address as number),
  )
})

const isReloading = ref(false)

onMounted(async () => {
  if (!isConnected.value) return
  isReloading.value = true
  try {
    await fetchRosterGroups()
  } finally {
    isReloading.value = false
  }
})

async function reloadRoster() {
  if (isReloading.value || !isConnected.value) return
  isReloading.value = true
  try {
    await fetchRosterGroups()
  } finally {
    isReloading.value = false
  }
}

const activeFilter = ref<string>('__all__')

const selectedAddress = ref<number>((props.config.address as number) ?? 0)
const addressStr = computed({
  get: () => selectedAddress.value > 0 ? String(selectedAddress.value) : '',
  set: (v) => { const n = parseInt(v); if (!isNaN(n)) selectedAddress.value = n },
})

const selectedCommandStation = ref<string>(
  (props.config.commandStation as string) ?? commandStations.value[0]?.prefix ?? ''
)

const allRoster = computed(() => [
  ...groupedRoster.value.flatMap(g => g.entries),
  ...ungroupedRoster.value,
])

function pickRecent(loco: RecentLoco) {
  selectedAddress.value = loco.address
  if (loco.commandStation !== undefined) selectedCommandStation.value = loco.commandStation
}

// Entries for the currently selected named group
const filteredGroupEntries = computed(() =>
  groupedRoster.value.find(g => g.name === activeFilter.value)?.entries ?? []
)

const RosterButton = defineComponent({
  props: {
    entry: { type: Object as () => { address: number; name: string; groups?: string[] }, required: true },
    selected: { type: Number, required: true },
    disabled: { type: Boolean, default: false },
  },
  emits: ['select'],
  setup(props, { emit }) {
    return () => h('button', {
      class: [
        'px-2 py-1 text-xs rounded border transition-colors',
        props.disabled
          ? 'border-white/10 bg-white/5 text-neutral-600 cursor-not-allowed'
          : props.selected === props.entry.address
            ? 'border-blue-500 bg-blue-500/20 text-blue-300'
            : 'border-white/20 bg-white/5 text-neutral-300 hover:border-white/40',
      ],
      disabled: props.disabled,
      title: props.disabled ? 'On another throttle' : undefined,
      onClick: () => emit('select', props.entry.address),
    }, [
      `${props.entry.name} (${props.entry.address})`,
      isDcEntry(props.entry, dcGroupName?.value)
        ? h('span', { class: 'ml-1 px-1 rounded bg-amber-500/20 text-amber-300', 'data-testid': 'dc-badge' }, 'DC')
        : null,
    ])
  },
})

watch([selectedAddress, selectedCommandStation], ([addr, cs]) => {
  emit('update', { address: addr, commandStation: cs })
}, { immediate: true })
</script>
