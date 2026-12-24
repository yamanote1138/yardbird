import { ref, computed } from 'vue'
import { parseConfig, emptyConfig } from './parseConfig'
import { logger } from '@/utils/logger'
import type { Config, TabConfig } from './types'

const STORAGE_KEY = 'yardbird:config'

// ?mock in the address bar runs against built-in fixtures instead of JMRI (not saved in the config)
export function isMockMode(): boolean {
  return new URLSearchParams(window.location.search).has('mock')
}

function load(): Config {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyConfig()
    const { config, warnings } = parseConfig(JSON.parse(raw))
    if (warnings.length > 0) logger.warn('[Config] Repaired the saved config:', warnings)
    return config ?? emptyConfig()
  } catch (e) {
    logger.warn('[Config] Could not read the saved config:', e)
    return emptyConfig()
  }
}

const config = ref<Config>(load())

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config.value))
  } catch (e) {
    logger.error('[Config] Could not save the config:', e)
  }
}

export function useConfig() {
  function update(patch: Partial<Config>): void {
    config.value = { ...config.value, ...patch }
    persist()
  }

  function saveTabs(tabs: TabConfig[]): void {
    update({ tabs })
  }

  function updateWidgetConfig(widgetId: string, widgetConfig: Record<string, unknown>): void {
    saveTabs(config.value.tabs.map(t => ({
      ...t,
      widgets: t.widgets.map(w => w.id === widgetId ? { ...w, config: widgetConfig } : w),
    })))
  }

  // Replace everything, as an import does. A file exported without the Home Assistant token
  // keeps the token already stored for the same Home Assistant.
  function replace(next: Config): void {
    const current = config.value.homeAssistant
    const keepToken = next.homeAssistant && !next.homeAssistant.token && current?.url === next.homeAssistant.url
    config.value = keepToken
      ? { ...next, homeAssistant: { ...next.homeAssistant!, token: current!.token } }
      : next
    persist()
    logger.info('[Config] Replaced the config')
  }

  function reset(): void {
    localStorage.removeItem(STORAGE_KEY)
    config.value = emptyConfig()
    logger.info('[Config] Config reset')
  }

  return {
    config:         computed(() => config.value),
    jmri:           computed(() => config.value.jmri),
    homeAssistant:  computed(() => config.value.homeAssistant),
    tabs:           computed(() => config.value.tabs),
    debug:          computed(() => config.value.debug ?? false),
    hiddenStations: computed(() => config.value.hiddenStations ?? []),
    dcGroup:        computed(() => config.value.dcGroup ?? ''),
    // Ready to connect: a JMRI host is set, or mock mode is on
    configured:     computed(() => !!config.value.jmri.host || isMockMode()),
    update,
    saveTabs,
    updateWidgetConfig,
    replace,
    reset,
  }
}
