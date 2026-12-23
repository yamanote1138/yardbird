<template>
  <div class="min-h-screen bg-neutral-950 text-white flex flex-col items-center justify-center">
    <div class="text-center max-w-sm w-full px-6">
      <img src="/favicon.svg" class="w-16 h-16 md:w-20 md:h-20 mx-auto mb-6" alt="YardBird" />
      <h1 class="text-3xl md:text-4xl font-bold mb-1">YardBird</h1>
      <p class="text-xs text-neutral-500 mb-2">v{{ version }}</p>
      <p class="text-neutral-400 md:text-lg mb-8">Your customizable layout control panel</p>

      <!-- Docker / server config banner (first run only, when a real config is found) -->
      <div
        v-if="serverConfig"
        class="mb-4 p-3 bg-success-500/10 border border-success-500/30 rounded-lg text-left flex items-start justify-between gap-2"
      >
        <div class="min-w-0">
          <p class="text-sm text-success-400 font-medium">Server config found</p>
          <p class="text-xs text-neutral-400 truncate">{{ serverConfig.jmri.host }}:{{ serverConfig.jmri.port }}</p>
        </div>
        <div class="flex gap-2 flex-shrink-0">
          <UButton size="xs" color="success" variant="subtle" @click="applyServerConfig">Import</UButton>
          <UButton size="xs" color="neutral" variant="ghost" @click="serverConfig = null">Dismiss</UButton>
        </div>
      </div>

      <!-- Import warnings -->
      <div
        v-if="importWarnings.length > 0"
        class="mb-4 p-3 bg-warning-500/10 border border-warning-500/30 rounded-lg text-left"
      >
        <p class="text-xs text-warning-400 font-medium mb-1">Import notes:</p>
        <ul class="text-xs text-neutral-400 space-y-0.5 list-disc list-inside">
          <li v-for="w in importWarnings" :key="w">{{ w }}</li>
        </ul>
      </div>

      <!-- JMRI connection -->
      <div class="space-y-3 mb-6 text-left">
        <p v-if="mock" class="text-sm text-success-500">Mock mode: no JMRI needed.</p>
        <template v-else>
          <div class="flex items-center gap-3">
            <div class="flex-1">
              <label class="text-xs text-neutral-400 block mb-1">JMRI host</label>
              <UInput v-model="form.host" placeholder="raspi-jmri.local" class="w-full" data-testid="setup-host" @keydown.enter="handleBoard" />
            </div>
            <div class="w-24">
              <label class="text-xs text-neutral-400 block mb-1">Port</label>
              <UInput v-model="form.port" type="number" placeholder="12080" class="w-full" data-testid="setup-port" @keydown.enter="handleBoard" />
            </div>
          </div>
          <label class="flex items-center gap-2 text-sm text-neutral-300 cursor-pointer">
            <UCheckbox v-model="form.secure" />
            Secure (WSS)
          </label>
        </template>
      </div>

      <UAlert
        v-if="errorMessage"
        color="error"
        icon="i-heroicons-exclamation-triangle"
        :title="errorMessage"
        class="mb-4 text-left"
      />

      <UButton
        size="xl"
        color="success"
        block
        :loading="isConnecting"
        :disabled="isConnecting || !canConnect"
        @click="handleBoard"
      >
        <template v-if="!isConnecting" #leading>
          <UIcon name="i-mdi-train-variant" />
        </template>
        {{ isConnecting ? 'Departing...' : 'All Aboard!' }}
      </UButton>

      <div class="mt-3 flex items-center justify-center">
        <label class="text-xs text-neutral-600 hover:text-neutral-400 transition-colors cursor-pointer">
          Import config
          <input ref="fileInput" type="file" accept=".yaml,.yml,.json" class="hidden" @change="handleFileImport" />
        </label>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue'
import { useConfig, isMockMode } from '@/core/useConfig'
import { importConfigText } from '@/core/configFile'
import { DEFAULT_PORT } from '@/core/parseConfig'
import type { Config } from '@/core/types'
import { version } from '../../package.json'

const emit = defineEmits<{ connect: [] }>()

const cfg = useConfig()
const mock = isMockMode()

const form = reactive({
  host: cfg.jmri.value.host,
  port: String(cfg.jmri.value.port),
  secure: !!cfg.jmri.value.secure,
})

const isConnecting   = ref(false)
const errorMessage   = ref('')
const importWarnings = ref<string[]>([])
const serverConfig   = ref<Config | null>(null)
const fileInput      = ref<HTMLInputElement | null>(null)

const canConnect = computed(() => mock || !!form.host.trim())

// ── Docker / server config banner ─────────────────────────────────────────────

onMounted(async () => {
  if (cfg.configured.value) return
  try {
    const res = await fetch('/yardbird.yaml')
    if (!res.ok) return
    const { config } = importConfigText(await res.text())
    // Only offer it when the file has a real host (not the blank template)
    if (config?.jmri.host) serverConfig.value = config
  } catch {
    // The server file is optional
  }
})

function applyServerConfig() {
  if (!serverConfig.value) return
  cfg.replace(serverConfig.value)
  form.host = serverConfig.value.jmri.host
  form.port = String(serverConfig.value.jmri.port)
  form.secure = !!serverConfig.value.jmri.secure
  serverConfig.value = null
}

// ── File import ───────────────────────────────────────────────────────────────

async function handleFileImport(event: Event) {
  importWarnings.value = []
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const { config, warnings } = importConfigText(await file.text())
  importWarnings.value = warnings
  if (config) {
    cfg.replace(config)
    form.host = config.jmri.host
    form.port = String(config.jmri.port)
    form.secure = !!config.jmri.secure
  }
  input.value = ''
}

// ── Connect ───────────────────────────────────────────────────────────────────

const handleBoard = () => {
  if (!canConnect.value || isConnecting.value) return
  errorMessage.value = ''
  if (!mock) {
    const port = Number(form.port)
    cfg.update({
      jmri: {
        host: form.host.trim(),
        port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_PORT,
        ...(form.secure && { secure: true }),
      },
    })
  }
  isConnecting.value = true
  emit('connect')
}

defineExpose({
  setError: (message: string) => {
    errorMessage.value = message
    isConnecting.value = false
  },
  setConnecting: (connecting: boolean) => {
    isConnecting.value = connecting
  },
})
</script>
