// A JMRI power manager that gets a power button. Found from JMRI on connect, never configured.
export interface CommandStation {
  name: string
  prefix: string  // JMRI system connection prefix
}

export interface JmriConfig {
  host: string    // empty until first set up
  port: number
  secure?: boolean
}

export interface HomeAssistantConfig {
  url: string
  token: string
  area: string
}

// ── Widget / Dashboard types ──────────────────────────────────────────────────

export const WIDGET_TYPES = [
  'jmri-power',
  'jmri-throttle',
  'jmri-turnout',
  'jmri-light',
  'jmri-sensor',
  'jmri-clock',
  'jmri-memory',
  'jmri-route',
  'ha-entity',
] as const

export type WidgetType = typeof WIDGET_TYPES[number]

export interface WidgetGridPos {
  x: number
  y: number
  w: number
  h: number
}

export interface WidgetInstance {
  id: string                         // crypto.randomUUID()
  type: WidgetType
  grid: WidgetGridPos
  config: Record<string, unknown>    // widget-specific: address, entityId, prefix, label, etc.
}

export interface TabConfig {
  id: string
  name: string
  icon: string
  widgets: WidgetInstance[]
}

// ── Config ────────────────────────────────────────────────────────────────────

// The one shape: what is kept in localStorage, written to a config file and read back.
export interface Config {
  debug?: boolean
  jmri: JmriConfig
  homeAssistant?: HomeAssistantConfig   // present means enabled
  hiddenStations?: string[]             // command station prefixes hidden from the header
  dcGroup?: string                      // roster group that marks DC cab slots (default 'dc')
  tabs: TabConfig[]
}
