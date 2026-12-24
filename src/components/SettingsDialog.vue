<template>
  <UModal v-model:open="open" title="Settings" :ui="{ content: 'max-w-md' }">
    <template #body>
      <div class="space-y-5 text-sm">
        <!-- Connection -->
        <section class="space-y-2">
          <h3 class="text-xs uppercase tracking-wide text-neutral-500">JMRI</h3>
          <div class="flex items-center gap-3">
            <div class="flex-1">
              <label class="text-xs text-neutral-400 block mb-1">Host</label>
              <UInput v-model="form.host" placeholder="raspi-jmri.local" class="w-full" />
            </div>
            <div class="w-24">
              <label class="text-xs text-neutral-400 block mb-1">Port</label>
              <UInput v-model="form.port" type="number" placeholder="12080" class="w-full" />
            </div>
          </div>
          <label class="flex items-center gap-2 text-neutral-300 cursor-pointer">
            <UCheckbox v-model="form.secure" />
            Secure (WSS)
          </label>
        </section>

        <!-- Home Assistant -->
        <section class="space-y-2">
          <h3 class="text-xs uppercase tracking-wide text-neutral-500">Home Assistant</h3>
          <div>
            <label class="text-xs text-neutral-400 block mb-1">URL (leave blank to turn off)</label>
            <UInput v-model="form.haUrl" placeholder="http://homeassistant.local:8123" class="w-full" />
          </div>
          <div v-if="form.haUrl">
            <label class="text-xs text-neutral-400 block mb-1">Long-lived access token</label>
            <UInput v-model="form.haToken" type="password" placeholder="eyJ..." class="w-full" />
          </div>
          <div v-if="form.haUrl">
            <label class="text-xs text-neutral-400 block mb-1">Area (filter entities)</label>
            <UInput v-model="form.haArea" placeholder="e.g. train_room" class="w-full" />
          </div>
        </section>

        <section class="space-y-2">
          <h3 class="text-xs uppercase tracking-wide text-neutral-500">DC cabs</h3>
          <label class="text-xs text-neutral-400 block mb-1">Roster group for DC cab slots</label>
          <UInput v-model="form.dcGroup" placeholder="dc" class="w-full" data-testid="settings-dc-group" />
          <p class="text-xs text-neutral-500">
            Roster entries in this group are driven as DC: they move only once a PWM frequency is confirmed.
            Cab addresses 30–33 count as DC even when not in the group.
          </p>
        </section>

        <label class="flex items-center gap-2 text-neutral-300 cursor-pointer">
          <UCheckbox v-model="form.debug" />
          Debug logging
        </label>

        <div class="flex items-center gap-3">
          <UButton color="primary" size="sm" data-testid="settings-save" @click="saveSettings">Save</UButton>
          <template v-if="needsReload">
            <span class="text-xs text-amber-400">Saved. Reload to use the new connection.</span>
            <UButton color="neutral" variant="subtle" size="xs" @click="reload">Reload</UButton>
          </template>
        </div>

        <!-- Command stations -->
        <section class="space-y-2">
          <h3 class="text-xs uppercase tracking-wide text-neutral-500">Command stations</h3>
          <p v-if="stations.length === 0" class="text-xs text-neutral-500">
            None found yet. Connect to JMRI to see its command stations.
          </p>
          <label
            v-for="s in stations"
            :key="s.prefix"
            class="flex items-center gap-2 text-neutral-300 cursor-pointer"
          >
            <UCheckbox
              :model-value="!hidden.includes(s.prefix)"
              :data-testid="`station-${s.prefix}`"
              @update:model-value="toggleStation(s.prefix, !!$event)"
            />
            {{ s.name }}
            <span class="text-xs text-neutral-500">({{ s.prefix }})</span>
          </label>
          <p v-if="stations.length > 0" class="text-xs text-neutral-500">
            Checked stations get a power button. Connections JMRI reports as not supplying track power are not listed.
          </p>
        </section>

        <!-- Layout file -->
        <section class="space-y-2">
          <h3 class="text-xs uppercase tracking-wide text-neutral-500">Layout file</h3>
          <div class="flex flex-wrap items-center gap-2">
            <UButton color="neutral" variant="subtle" size="xs" data-testid="settings-export" @click="exportFile">Export</UButton>
            <UButton color="neutral" variant="subtle" size="xs" @click="fileInput?.click()">Import…</UButton>
            <UButton color="error" variant="ghost" size="xs" @click="confirmReset = true">Reset</UButton>
            <input ref="fileInput" type="file" accept=".yaml,.yml,.json" class="hidden" @change="chooseFile" />
          </div>
          <label v-if="cfg.homeAssistant.value" class="flex items-center gap-2 text-xs text-neutral-400 cursor-pointer">
            <UCheckbox v-model="includeToken" />
            Include the Home Assistant token in the export
          </label>

          <div v-if="pending" class="rounded-md border border-white/10 bg-white/5 p-3 space-y-2" data-testid="import-preview">
            <p v-if="!pending.config" class="text-red-400">{{ pending.warnings[0] }}</p>
            <template v-else>
              <p class="text-neutral-300">
                Replace the current layout with {{ pending.config.tabs.length }} tab(s) and {{ widgetCount }} widget(s)?
              </p>
              <ul v-if="pending.warnings.length" class="text-xs text-amber-400 list-disc list-inside space-y-0.5">
                <li v-for="w in pending.warnings" :key="w">{{ w }}</li>
              </ul>
              <div class="flex gap-2">
                <UButton color="primary" size="xs" data-testid="import-confirm" @click="commitImport">Import</UButton>
                <UButton color="neutral" variant="ghost" size="xs" @click="pending = null">Cancel</UButton>
              </div>
            </template>
          </div>

          <div v-if="confirmReset" class="rounded-md border border-red-500/40 bg-red-500/10 p-3 space-y-2">
            <p class="text-neutral-300">Clear the connection, tabs and widgets? This cannot be undone.</p>
            <div class="flex gap-2">
              <UButton color="error" size="xs" data-testid="reset-confirm" @click="doReset">Reset</UButton>
              <UButton color="neutral" variant="ghost" size="xs" @click="confirmReset = false">Cancel</UButton>
            </div>
          </div>
        </section>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch } from 'vue'
import { useConfig } from '@/core/useConfig'
import { useJmri } from '@/plugins/jmri'
import { DEFAULT_PORT } from '@/core/parseConfig'
import { importConfigText, downloadConfig } from '@/core/configFile'
import type { ParseResult } from '@/core/parseConfig'
import type { JmriConfig } from '@/core/types'

const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ changed: [] }>()

const cfg = useConfig()
const { discoveredStations } = useJmri()

const stations = computed(() => discoveredStations.value)
const hidden = computed(() => cfg.hiddenStations.value)

const form = reactive({ host: '', port: String(DEFAULT_PORT), secure: false, haUrl: '', haToken: '', haArea: '', debug: false, dcGroup: '' })
const needsReload = ref(false)
const includeToken = ref(false)
const pending = ref<ParseResult | null>(null)
const confirmReset = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

function loadForm() {
  const { jmri, homeAssistant } = cfg.config.value
  form.host = jmri.host
  form.port = String(jmri.port)
  form.secure = !!jmri.secure
  form.haUrl = homeAssistant?.url ?? ''
  form.haToken = homeAssistant?.token ?? ''
  form.haArea = homeAssistant?.area ?? ''
  form.debug = cfg.debug.value
  form.dcGroup = cfg.dcGroup.value
  needsReload.value = false
  pending.value = null
  confirmReset.value = false
}

watch(open, (isOpen) => { if (isOpen) loadForm() }, { immediate: true })

function saveSettings() {
  const before = cfg.config.value
  const port = Number(form.port)
  const jmri: JmriConfig = {
    host: form.host.trim(),
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_PORT,
    ...(form.secure && { secure: true }),
  }
  const haUrl = form.haUrl.trim()
  cfg.update({
    jmri,
    homeAssistant: haUrl ? { url: haUrl, token: form.haToken, area: form.haArea.trim() } : undefined,
    debug: form.debug || undefined,
    dcGroup: form.dcGroup.trim() || undefined,
  })
  const after = cfg.config.value
  needsReload.value =
    JSON.stringify(before.jmri) !== JSON.stringify(after.jmri) ||
    JSON.stringify(before.homeAssistant) !== JSON.stringify(after.homeAssistant)
  emit('changed')
}

function toggleStation(prefix: string, visible: boolean) {
  const rest = hidden.value.filter(p => p !== prefix)
  cfg.update({ hiddenStations: visible ? rest : [...rest, prefix] })
}

function exportFile() {
  downloadConfig(cfg.config.value, { includeToken: includeToken.value })
}

async function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  pending.value = importConfigText(await file.text())
  input.value = ''
}

const widgetCount = computed(() =>
  pending.value?.config?.tabs.reduce((n, t) => n + t.widgets.length, 0) ?? 0
)

function commitImport() {
  if (!pending.value?.config) return
  cfg.replace(pending.value.config)
  pending.value = null
  loadForm()
  needsReload.value = true
  emit('changed')
}

function doReset() {
  cfg.reset()
  confirmReset.value = false
  loadForm()
  needsReload.value = true
  emit('changed')
}

function reload() {
  window.location.reload()
}
</script>
