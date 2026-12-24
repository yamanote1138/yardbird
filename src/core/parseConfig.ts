import { WIDGET_TYPES } from './types'
import type { Config, TabConfig, WidgetInstance, WidgetType, JmriConfig, HomeAssistantConfig } from './types'

export const DEFAULT_PORT = 12080
export const GRID_COLUMNS = 12
const DEFAULT_TAB_ICON = 'i-mdi-view-grid'

export interface ParseResult {
  config: Config | null     // null only when the input is not usable at all
  warnings: string[]        // everything repaired or dropped along the way
}

export function emptyConfig(): Config {
  return { jmri: { host: '', port: DEFAULT_PORT }, tabs: [] }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)

function whole(v: unknown, min: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.round(v)) : fallback
}

function parseJmri(raw: unknown, warnings: string[]): JmriConfig {
  if (!isObject(raw)) {
    warnings.push('No jmri section: the JMRI host is not set')
    return { host: '', port: DEFAULT_PORT }
  }
  let port = DEFAULT_PORT
  if (raw.port !== undefined) {
    if (typeof raw.port === 'number' && Number.isInteger(raw.port) && raw.port >= 1 && raw.port <= 65535) port = raw.port
    else warnings.push(`jmri.port "${String(raw.port)}" is not a valid port; using ${DEFAULT_PORT}`)
  }
  return {
    host: text(raw.host).trim(),
    port,
    ...(raw.secure === true && { secure: true }),
  }
}

function parseHomeAssistant(raw: unknown, warnings: string[]): HomeAssistantConfig | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!isObject(raw) || !text(raw.url).trim()) {
    warnings.push('homeAssistant has no url; Home Assistant is off')
    return undefined
  }
  return { url: text(raw.url).trim(), token: text(raw.token), area: text(raw.area).trim() }
}

function parseWidget(raw: unknown, where: string, usedIds: Set<string>, warnings: string[]): WidgetInstance | null {
  if (!isObject(raw)) {
    warnings.push(`${where}: a widget that is not an object was removed`)
    return null
  }
  if (!(WIDGET_TYPES as readonly string[]).includes(raw.type as string)) {
    warnings.push(`${where}: removed a widget of unknown type "${String(raw.type)}"`)
    return null
  }
  const g = isObject(raw.grid) ? raw.grid : {}
  const w = Math.min(GRID_COLUMNS, whole(g.w, 1, 2))
  const h = whole(g.h, 1, 1)
  const x = Math.min(whole(g.x, 0, 0), GRID_COLUMNS - w)
  const y = whole(g.y, 0, 0)

  let id = text(raw.id)
  if (!id || usedIds.has(id)) {
    if (id) warnings.push(`${where}: a duplicate widget id was replaced`)
    id = crypto.randomUUID()
  }
  usedIds.add(id)

  return {
    id,
    type: raw.type as WidgetType,
    grid: { x, y, w, h },
    config: isObject(raw.config) ? raw.config : {},
  }
}

function parseTabs(raw: unknown, warnings: string[]): TabConfig[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    warnings.push('tabs is not a list; no tabs were loaded')
    return []
  }
  const tabIds = new Set<string>()
  const widgetIds = new Set<string>()
  const tabs: TabConfig[] = []

  raw.forEach((t, i) => {
    if (!isObject(t)) {
      warnings.push(`Tab ${i + 1} is not an object and was removed`)
      return
    }
    let id = text(t.id)
    if (!id || tabIds.has(id)) {
      if (id) warnings.push(`Tab ${i + 1}: a duplicate tab id was replaced`)
      id = crypto.randomUUID()
    }
    tabIds.add(id)
    const name = text(t.name).trim() || `Tab ${i + 1}`
    const widgets = (Array.isArray(t.widgets) ? t.widgets : [])
      .map(w => parseWidget(w, `Tab "${name}"`, widgetIds, warnings))
      .filter((w): w is WidgetInstance => w !== null)
    tabs.push({ id, name, icon: text(t.icon) || DEFAULT_TAB_ICON, widgets })
  })
  return tabs
}

// Turn anything (localStorage JSON, a parsed config file) into a valid Config.
// Repairs what it can and says so in `warnings`; never throws.
export function parseConfig(raw: unknown): ParseResult {
  if (!isObject(raw)) return { config: null, warnings: ['The config is not an object'] }
  const warnings: string[] = []

  const homeAssistant = parseHomeAssistant(raw.homeAssistant, warnings)
  const hidden = Array.isArray(raw.hiddenStations)
    ? raw.hiddenStations.filter((p): p is string => typeof p === 'string')
    : []

  const dcGroup = text(raw.dcGroup).trim()

  const config: Config = {
    ...(raw.debug === true && { debug: true }),
    jmri: parseJmri(raw.jmri, warnings),
    ...(homeAssistant && { homeAssistant }),
    ...(hidden.length > 0 && { hiddenStations: hidden }),
    ...(dcGroup && { dcGroup }),
    tabs: parseTabs(raw.tabs, warnings),
  }
  return { config, warnings }
}
