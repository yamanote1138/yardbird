/**
 * JMRI control composable
 * Handles connection and control of JMRI model railroad system
 */

import { ref, computed } from 'vue'
import { logger } from '@/utils/logger'
import type { JmriState, Throttle, RosterEntry, Direction, ThrottleFunction, LightData, SensorData, MemoryData, RouteData } from '@/types/jmri'

import { JmriClient, PowerState, LightState, SensorState, RouteState } from 'jmri-client'
import type { RosterEntry as JmriRosterEntry, ThrottleFunctionKey } from 'jmri-client'
import type { CommandStation } from '@/core/types'
import { DEFAULT_DC_GROUP, DEFAULT_PWM_FUNCTION, PWM_CONFIRM_TIMEOUT_MS, dcStatus, hasPwmOn, isDcEntry } from '@/plugins/jmri/dc'

// Connection state enum
export enum ConnectionState {
  UNKNOWN = 'unknown',      // JMRI state unknown (reconnecting, initializing, etc.)
  DISCONNECTED = 'disconnected', // JMRI disconnected
  CONNECTED = 'connected'   // JMRI connected
}

export interface JmriConnectionSettings {
  host: string
  port: number
  protocol: 'ws' | 'wss'
  mockEnabled: boolean
  mockDelay?: number
}

// Background-tab brake watchdog. JMRI's idle-kill is 30s; the heartbeat is 15s,
// so worst case the last beat fired at t=-14s leaving ~16s before JMRI cuts us.
// 12s leaves ~3-4s for the brake itself (1.5s ramp + per-throttle release).
const HIDDEN_BRAKE_WATCHDOG_MS = 12000
const BRAKE_RAMP_MS = 1500
const BRAKE_STEP_MS = 100

// Event surface for the UI to subscribe to (toast notifications).
// The classes JMRI gives an unsolicited message
export type MessageLevel = 'error' | 'info' | 'success' | 'warning'
const MESSAGE_LEVELS: readonly string[] = ['error', 'info', 'success', 'warning']

export interface JmriEvent {
  kind: 'preemptive-release' | 'unexpected-disconnect-released' | 'server-message' | 'dc-pwm-failed'
  names: string[]
  message?: string // server-message: text JMRI sent unprompted
  level?: MessageLevel // server-message: how JMRI classed it
}

// Singleton state
const jmriState = ref<JmriState>({
  power: 0, // PowerState.UNKNOWN
  roster: new Map(),
  throttles: new Map(),
  turnouts: new Map(),
  lights: new Map(),
  sensors: new Map(),
  memories: new Map(),
  routes: new Map()
})

// Group name → resolved entries; populated by fetchRosterGroups()
const groupedRosterEntries = ref<Map<string, RosterEntry[]>>(new Map())

const connectionState = ref<ConnectionState>(ConnectionState.DISCONNECTED)
const isServerOnline = ref<boolean>(true) // Browser/web server connectivity
const railroadName = ref<string>('Model Railroad')
const jmriVersion = ref<string>('')
const lastEvent = ref<JmriEvent | null>(null)
// A memory holds text, or an object for idTags/reporters/roster entries; keep it as text
function memoryText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return typeof value === 'string' ? value : JSON.stringify(value)
}

let jmriClient: JmriClient | null = null
let currentSettings: JmriConnectionSettings | null = null
const throttleIds = new Map<number, string>() // address -> throttleId mapping

// Listener refs + watchdog state so we can clean them up on disconnect.
let onVisibilityChange: (() => void) | null = null
let onBrowserOnline: (() => void) | null = null
let onBrowserOffline: (() => void) | null = null
let hiddenWatchdogId: ReturnType<typeof setTimeout> | null = null
let preemptiveReleaseInFlight = false
let preemptiveReleaseLastNames: string[] = []

// Every JMRI power manager that could be a command station, found on connect.
// Connections known not to supply track power (a PR4 programmer) never appear.
const discoveredStations = ref<CommandStation[]>([])
// Prefix of JMRI's default connection, whose state jmriState.power mirrors
let defaultStationPrefix = ''
// Prefixes the user has hidden in Settings
const hiddenStationPrefixes = ref<string[]>([])
const dcGroup = ref(DEFAULT_DC_GROUP)
// What the header and widgets show
const commandStations = computed(() =>
  discoveredStations.value.filter(s => !hiddenStationPrefixes.value.includes(s.prefix))
)
const powerByPrefix = ref<Map<string, PowerState>>(new Map())

function emitJmriEvent(ev: JmriEvent) {
  // Reassign to a fresh object so Vue watchers see the change even if names happen
  // to match a prior event.
  lastEvent.value = { kind: ev.kind, names: [...ev.names], message: ev.message, level: ev.level }
}

// powerCapable is false for connections known not to supply track power and undefined when
// unknown, never true, so only an explicit false is excluded.
async function discoverCommandStations(): Promise<CommandStation[]> {
  try {
    const managers = await jmriClient!.listPowerManagers()
    defaultStationPrefix = managers.find(m => m.default)?.prefix ?? ''
    return managers
      .filter(m => m.powerCapable !== false)
      .map(m => ({ name: m.name || m.prefix, prefix: m.prefix }))
  } catch (error) {
    logger.warn('Failed to discover command stations:', error)
    return []
  }
}

// Unsolicited text JMRI pushes to clients (the 'notification' event); blank messages are ignored.
export function serverMessageEvent(data: { message?: unknown; type?: unknown } | null | undefined): JmriEvent | null {
  const message = typeof data?.message === 'string' ? data.message.trim() : ''
  if (!message) return null
  const level: MessageLevel = typeof data?.type === 'string' && MESSAGE_LEVELS.includes(data.type)
    ? data.type as MessageLevel
    : 'info'
  return { kind: 'server-message', names: [], message, level }
}

// JMRI reports UNKNOWN while a power command is in flight, then the real state a moment later
// (seen live on DCC-EX); keep the last definite state until it settles. Returns null to ignore the event.
export function nextCommandStationPower(current: PowerState | undefined, incoming: PowerState): PowerState | null {
  if (incoming === PowerState.UNKNOWN && current !== undefined && current !== PowerState.UNKNOWN) return null
  return incoming
}

// Record a command station's power, keeping jmriState.power in step when it is the default one
function applyStationPower(prefix: string, state: PowerState) {
  powerByPrefix.value = new Map(powerByPrefix.value).set(prefix, state)
  if (!prefix || prefix === defaultStationPrefix) jmriState.value.power = state
}

async function refreshAllCommandStationPower(): Promise<void> {
  if (!jmriClient || discoveredStations.value.length === 0) return
  const newMap = new Map<string, PowerState>()
  for (const station of discoveredStations.value) {
    try {
      const state = station.prefix
        ? await jmriClient.getPower(station.prefix)
        : await jmriClient.getPower()
      logger.info(`[Power] Command station "${station.name}" (prefix="${station.prefix}") → state=${state}`)
      newMap.set(station.prefix, state)
    } catch (err) {
      logger.warn(`[Power] Command station "${station.name}" (prefix="${station.prefix}") query failed:`, err)
      newMap.set(station.prefix, PowerState.UNKNOWN)
    }
  }
  powerByPrefix.value = newMap
}

/**
 * Turn a roster entry from JMRI into the shape the UI uses.
 * `thumbnailUrl` is undefined for an entry that has no icon (JMRI answers 404 for those).
 */
function toRosterEntry(entry: JmriRosterEntry): RosterEntry {
  const address = parseInt(entry.address)
  const thumbnailUrl = currentSettings?.mockEnabled
    ? `/locomotives/${entry.name}.png`
    : jmriClient?.getRosterIconUrl(entry, { maxHeight: 200 })

  // Only keys with a label are shown; F0 is the headlight unless the entry says otherwise
  const functionKeys: Record<string, string> = {}
  for (const fn of entry.functionKeys) {
    if (fn.label && fn.name) functionKeys[fn.name] = fn.label
  }
  if (!functionKeys.F0) functionKeys.F0 = 'Headlight'

  return {
    address,
    name: entry.name || `Loco ${address}`,
    road: entry.road || '',
    number: entry.number || '',
    thumbnailUrl,
    functionKeys,
    groups: [...(entry.rosterGroups ?? [])]
  }
}

/**
 * Main JMRI composable
 */
export function useJmri() {
  /**
   * Initialize JMRI client with connection settings
   */
  const initialize = (settings: JmriConnectionSettings) => {
    if (jmriClient) {
      logger.warn('JMRI client already initialized, disconnecting first')
      disconnect()
    }

    currentSettings = { ...settings }
    const wsUrl = `${settings.protocol}://${settings.host}:${settings.port}/json`
    logger.debug('Initializing JMRI client with URL:', wsUrl)
    logger.debug('Mock mode enabled:', settings.mockEnabled)

    // Initialize extended JMRI client with named power support
    jmriClient = new JmriClient({
      host: settings.host,
      port: settings.port,
      protocol: settings.protocol,
      autoConnect: false, // Disable auto-connect, we'll connect manually
      mock: {
        enabled: settings.mockEnabled,
        responseDelay: settings.mockDelay || 50
      },
      reconnection: {
        enabled: true,
        maxAttempts: 0, // Infinite retries
        initialDelay: 1000,
        maxDelay: 30000,
        multiplier: 1.5,
        jitter: true
      },
      heartbeat: {
        enabled: !settings.mockEnabled, // Disable in mock mode
        interval: 15000,
        timeout: 5000
      }
    })

    // Set up event handlers
    jmriClient.on('connected', () => {
      logger.info('JMRI client connected')
      connectionState.value = ConnectionState.CONNECTED
    })

    // `ready` comes after JMRI's greeting has passed the version check, on every connect and
    // reconnect: the time to read the state JMRI holds.
    jmriClient.on('ready', async () => {
      if (!jmriClient) return

      // Fetch initial power state
      try {
        const powerState = await jmriClient.getPower()
        jmriState.value.power = powerState
        logger.info('Initial power state:', powerState === PowerState.ON ? 'ON' : powerState === PowerState.OFF ? 'OFF' : 'UNKNOWN')
      } catch (error) {
        logger.error('Failed to get initial power state:', error)
      }

      // Resolve command stations and fetch each one's power state
      try {
        discoveredStations.value = await discoverCommandStations()
        if (discoveredStations.value.length > 0) {
          logger.info(`Command stations found: ${discoveredStations.value.map(z => `"${z.name}" (prefix="${z.prefix}")`).join(', ')}`)
          await refreshAllCommandStationPower()
        }
      } catch (error) {
        logger.error('Failed to resolve command stations:', error)
      }

      // Fetch turnouts
      try {
        await fetchTurnouts()
      } catch (error) {
        logger.error('Failed to fetch turnouts on connect:', error)
      }

      // Fetch lights
      try {
        await fetchLights()
      } catch (error) {
        logger.error('Failed to fetch lights on connect:', error)
      }

      // Fetch sensors
      try {
        await fetchSensors()
      } catch (error) {
        logger.error('Failed to fetch sensors on connect:', error)
      }

      // Fetch memories (fast clock, show state, etc.)
      try {
        await fetchMemories()
      } catch (error) {
        logger.error('Failed to fetch memories on connect:', error)
      }

      // Fetch routes
      try {
        await fetchRoutes()
      } catch (error) {
        logger.error('Failed to fetch routes on connect:', error)
      }
    })

    jmriClient.on('compatibility', (result) => {
      if (result.status !== 'supported') {
        logger.warn(`JMRI compatibility: ${result.message}`)
      }
    })

    jmriClient.on('hello', (data: any) => {
      if (data?.railroad) {
        railroadName.value = data.railroad
        logger.info('Railroad name:', railroadName.value)
      }
      if (data?.JMRI) {
        jmriVersion.value = data.JMRI
        logger.info('JMRI version:', jmriVersion.value)
      }
    })

    jmriClient.on('disconnected', (reason: any) => {
      logger.warn('JMRI client disconnected:', reason)
      connectionState.value = ConnectionState.UNKNOWN

      // Capture acquired throttle names before clearing so we can toast them.
      // JMRI has already released them server-side; their throttle IDs are dead.
      const releasedNames = Array.from(jmriState.value.throttles.values()).map(t => t.name)
      throttleIds.clear()
      jmriState.value.throttles.clear()

      if (releasedNames.length === 0) return

      // If the preemptive (visibility-driven) release just handled exactly
      // these throttles, suppress the duplicate "unexpected disconnect" toast.
      const handledByVisibility =
        preemptiveReleaseLastNames.length > 0 &&
        releasedNames.every(n => preemptiveReleaseLastNames.includes(n))

      if (handledByVisibility) {
        preemptiveReleaseLastNames = []
        return
      }

      emitJmriEvent({ kind: 'unexpected-disconnect-released', names: releasedNames })
    })

    jmriClient.on('reconnecting', (attempt: number, delay: number) => {
      logger.info(`Reconnecting to JMRI (attempt ${attempt}, delay ${delay}ms)`)
      connectionState.value = ConnectionState.UNKNOWN
    })

    jmriClient.on('reconnected', () => {
      logger.info('JMRI client reconnected successfully')
      connectionState.value = ConnectionState.CONNECTED
    })

    jmriClient.on('reconnectionFailed', (attempts: number) => {
      logger.error(`Failed to reconnect to JMRI after ${attempts} attempts`)
    })

    jmriClient.on('error', (error: any) => {
      logger.error('JMRI client error:', error)
    })

    jmriClient.on('notification', (data) => {
      const ev = serverMessageEvent(data)
      if (ev) emitJmriEvent(ev)
    })

    jmriClient.on('debug', (message: string) => {
      logger.debug('[JMRI]', message)
    })

    jmriClient.on('heartbeat:sent', () => {
      logger.debug('Heartbeat ping sent')
    })

    jmriClient.on('heartbeat:timeout', () => {
      logger.warn('JMRI heartbeat timeout - connection lost')
      connectionState.value = ConnectionState.UNKNOWN
    })

    jmriClient.on('connectionStateChanged', (state: any) => {
      logger.debug('Connection state changed:', state)
    })

    jmriClient.on('power:changed', (state: PowerState, prefix?: string) => {
      logger.info(`Power state changed${prefix !== undefined ? ` [prefix="${prefix}"]` : ''}:`, state === 2 ? 'ON' : state === 4 ? 'OFF' : 'UNKNOWN')

      const isCommandStation = prefix !== undefined && discoveredStations.value.some(z => z.prefix === prefix)
      if (isCommandStation) {
        // setPower applies the state optimistically; this event confirms or corrects it
        const next = nextCommandStationPower(powerByPrefix.value.get(prefix), state)
        if (next !== null) applyStationPower(prefix, next)
      } else if (prefix === undefined || discoveredStations.value.length === 0) {
        jmriState.value.power = state
      }
      // A prefixed event for a connection that is not a configured command station is ignored
      // so it cannot clobber the default command station's state.
    })

    jmriClient.on('turnout:changed', (name: string, state: any) => {
      logger.info(`Turnout ${name} changed to`, state === 2 ? 'CLOSED' : state === 4 ? 'THROWN' : state === 8 ? 'INCONSISTENT' : 'UNKNOWN')

      // Update existing turnout or add new one
      const existing = jmriState.value.turnouts.get(name)
      if (existing) {
        jmriState.value.turnouts.set(name, { ...existing, state })
      } else {
        // Turnout not in our list - add with minimal data
        jmriState.value.turnouts.set(name, { name, state })
      }
    })

    jmriClient.on('light:changed', (name: string, state: any) => {
      logger.info(`Light ${name} changed to`, state === LightState.ON ? 'ON' : state === LightState.OFF ? 'OFF' : 'UNKNOWN')

      // Update existing light or add new one
      const existing = jmriState.value.lights.get(name)
      if (existing) {
        jmriState.value.lights.set(name, { ...existing, state })
      } else {
        jmriState.value.lights.set(name, { name, state })
      }
    })

    jmriClient.on('sensor:changed', (name: string, state: SensorState) => {
      logger.debug(`Sensor ${name} changed to`, state)

      const now = Date.now()
      const existing = jmriState.value.sensors.get(name)
      const lastActive = state === SensorState.ACTIVE ? now : existing?.lastActive
      jmriState.value.sensors.set(name, {
        ...(existing ?? { name }),
        state,
        lastChanged: now,
        lastActive,
      })
    })

    jmriClient.on('route:changed', (name: string, state: RouteState) => {
      logger.debug(`Route ${name} changed to`, state)

      const existing = jmriState.value.routes.get(name)
      jmriState.value.routes.set(name, { ...(existing ?? { name }), state })
    })

    jmriClient.on('memory:changed', (name: string, value: unknown) => {
      logger.debug(`Memory ${name} changed to`, value)

      const existing = jmriState.value.memories.get(name)
      jmriState.value.memories.set(name, {
        ...(existing ?? { name }),
        value: memoryText(value),
      })
    })

    jmriClient.on('throttle:updated', (throttleId: string, data: any) => {
      logger.debug('Throttle update event:', throttleId, data)

      // Find address from our throttleIds map (reverse lookup)
      let address: number | undefined
      for (const [addr, tId] of throttleIds.entries()) {
        if (tId === throttleId) {
          address = addr
          break
        }
      }

      if (!address) {
        logger.error('Received update for unknown throttle:', throttleId)
        return
      }

      // Get existing throttle and merge updates
      const existing = jmriState.value.throttles.get(address)
      if (!existing) {
        logger.error('No throttle found for address:', address)
        return
      }

      // Handle function updates - functions come directly in data as F0, F1, etc.
      // Extract any function keys (F0-F28) from the data
      const functionUpdates: Record<string, any> = {}
      for (const key in data) {
        if (key.match(/^F\d+$/)) {
          // Preserve existing label and lockable, only update value
          const existingFn = existing.functions[key]
          if (existingFn) {
            functionUpdates[key] = {
              ...existingFn,
              value: typeof data[key] === 'boolean' ? data[key] : data[key].value || false
            }
          } else if (typeof data[key] === 'boolean') {
            // New function not in our list - use function key as label
            functionUpdates[key] = { value: data[key], label: key, lockable: false }
          } else {
            // New function with full object
            functionUpdates[key] = data[key]
          }
        }
      }

      // Update only the changed fields
      const updated: Throttle = {
        ...existing,
        speed: data.speed !== undefined ? data.speed : existing.speed,
        direction: data.forward !== undefined ? data.forward : existing.direction,
        directionVerified: data.forward !== undefined ? true : existing.directionVerified,
        functions: Object.keys(functionUpdates).length > 0
          ? { ...existing.functions, ...functionUpdates }
          : existing.functions
      }

      jmriState.value.throttles.set(address, updated)
    })

    // Connect to JMRI
    jmriClient.connect()

    // Listen for browser-level connectivity changes
    // This detects when the web server (Vite/production) goes down
    onBrowserOffline = () => {
      logger.warn('Browser detected offline - web server may be down')
      isServerOnline.value = false
    }
    onBrowserOnline = () => {
      logger.info('Browser detected back online')
      isServerOnline.value = true
    }
    window.addEventListener('offline', onBrowserOffline)
    window.addEventListener('online', onBrowserOnline)

    // Check initial browser connectivity state
    if (!navigator.onLine) {
      logger.warn('Browser is offline at initialization')
      isServerOnline.value = false
    }

    // Background-tab brake. When the tab is hidden, the browser throttles JS
    // timers, the jmri-client heartbeat eventually misses, and JMRI cuts the
    // socket — hard-releasing all throttles. To preempt that, schedule a
    // watchdog when the tab hides; if still hidden when it fires, gracefully
    // brake and release all throttles while we still have a live socket.
    // Skipped in mock mode (no real JMRI to time out).
    if (!settings.mockEnabled) {
      onVisibilityChange = () => {
        if (document.hidden) {
          if (hiddenWatchdogId !== null) return
          if (connectionState.value !== ConnectionState.CONNECTED) return
          logger.info(`Tab hidden — scheduling preemptive brake in ${HIDDEN_BRAKE_WATCHDOG_MS}ms`)
          hiddenWatchdogId = setTimeout(handleHiddenWatchdogFire, HIDDEN_BRAKE_WATCHDOG_MS)
        } else {
          if (hiddenWatchdogId !== null) {
            clearTimeout(hiddenWatchdogId)
            hiddenWatchdogId = null
            logger.debug('Tab visible again — preemptive brake cancelled')
          }
          // If a brake is mid-flight, let it finish; aborting would leave
          // throttles in an intermediate state.
        }
      }
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    // In development, listen to Vite's HMR connection state
    if (import.meta.hot) {
      import.meta.hot.on('vite:ws:disconnect', () => {
        logger.warn('Vite dev server connection lost')
        isServerOnline.value = false
      })

      import.meta.hot.on('vite:ws:connect', () => {
        logger.info('Vite dev server connection restored')
        isServerOnline.value = true
      })
    }
  }

  /**
   * Set track power on/off, optionally targeting a specific system connection.
   * When prefix is provided, only throttles belonging to that connection are
   * released on power-off. When omitted, all throttles are released.
   */
  async function setPower(state: 'on' | 'off', prefix?: string) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot set power: JMRI client not connected')
      return
    }

    try {
      const label = prefix !== undefined ? `[prefix="${prefix}"] ` : ''
      logger.info(`Setting ${label}power:`, state.toUpperCase())

      if (state === 'off') {
        for (const [address, throttle] of jmriState.value.throttles.entries()) {
          const shouldRelease = prefix === undefined || (throttle.prefix ?? '') === prefix
          if (shouldRelease) await releaseThrottle(address)
        }
      }

      const powerState = state === 'on' ? PowerState.ON : PowerState.OFF
      await jmriClient.setPower(powerState, prefix)

      if (discoveredStations.value.length > 0 && prefix !== undefined) {
        // Apply the state at once for a responsive button; the prefixed power:changed
        // event that follows is the source of truth and corrects it if needed.
        applyStationPower(prefix, powerState)
      } else {
        const actualState = await jmriClient.getPower()
        jmriState.value.power = actualState
        logger.info('Power state after setting:', actualState === PowerState.ON ? 'ON' : actualState === PowerState.OFF ? 'OFF' : 'UNKNOWN')
      }
    } catch (error) {
      logger.error('Failed to set power:', error)
      throw error
    }
  }

  /**
   * Set throttle speed
   */
  async function setThrottleSpeed(address: number, speed: number) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot set throttle speed: JMRI client not connected')
      return
    }

    const throttleId = throttleIds.get(address)
    if (!throttleId) {
      logger.error(`No throttle acquired for address ${address}`)
      return
    }

    // A DC cab does not move until a PWM frequency is confirmed; stopping is never blocked
    const held = jmriState.value.throttles.get(address)
    if (speed > 0 && held && dcStatus(held) !== 'none' && dcStatus(held) !== 'ready') {
      logger.warn(`Refusing speed ${Math.round(speed * 100)}% on DC cab ${address}: PWM frequency not confirmed`)
      return
    }

    try {
      logger.debug(`Setting throttle ${address} speed to ${Math.round(speed * 100)}%`)
      await jmriClient.setThrottleSpeed(throttleId, speed)
    } catch (error) {
      logger.error('Failed to set throttle speed:', error)
      throw error
    }
  }

  /**
   * Set throttle direction
   */
  async function setThrottleDirection(address: number, direction: Direction) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot set throttle direction: JMRI client not connected')
      return
    }

    const throttleId = throttleIds.get(address)
    if (!throttleId) {
      logger.error(`No throttle acquired for address ${address}`)
      return
    }

    const held = jmriState.value.throttles.get(address)
    if (held && dcStatus(held) !== 'none' && dcStatus(held) !== 'ready') {
      logger.warn(`Refusing direction change on DC cab ${address}: PWM frequency not confirmed`)
      return
    }

    try {
      logger.debug(`Setting throttle ${address} direction to ${direction ? 'FORWARD' : 'REVERSE'}`)
      await jmriClient.setThrottleDirection(throttleId, direction)

      // Mark direction as verified after successful command
      const throttle = jmriState.value.throttles.get(address)
      if (throttle) {
        jmriState.value.throttles.set(address, { ...throttle, directionVerified: true })
      }
    } catch (error) {
      logger.error('Failed to set throttle direction:', error)
      throw error
    }
  }

  /**
   * Set throttle function
   */
  async function setThrottleFunction(address: number, fn: number, state: boolean) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot set throttle function: JMRI client not connected')
      return
    }

    const throttleId = throttleIds.get(address)
    if (!throttleId) {
      logger.error(`No throttle acquired for address ${address}`)
      return
    }

    try {
      logger.debug(`Setting throttle ${address} function F${fn} to ${state ? 'ON' : 'OFF'}`)
      await jmriClient.setThrottleFunction(throttleId, `F${fn}` as ThrottleFunctionKey, state)
    } catch (error) {
      logger.error('Failed to set throttle function:', error)
      throw error
    }
  }

  /**
   * Fetch roster from JMRI
   */
  async function fetchRoster() {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot fetch roster: JMRI client not connected')
      return
    }

    try {
      logger.info('Fetching roster from JMRI')
      const roster = await jmriClient.getRoster()

      // Process roster entries (don't acquire yet)
      for (const entry of roster) {
        const rosterEntry = toRosterEntry(entry)
        logger.debug(`Function keys for ${rosterEntry.name}:`, rosterEntry.functionKeys)
        jmriState.value.roster.set(rosterEntry.address, rosterEntry)
      }

      logger.info(`Loaded ${roster.length} locomotives from roster`)
    } catch (error) {
      logger.error('Failed to fetch roster:', error)
      throw error
    }
  }

  /**
   * Fetch roster groups from JMRI and populate roster + groupedRosterEntries
   */
  async function fetchRosterGroups() {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot fetch roster groups: JMRI client not connected')
      return
    }
    try {
      logger.info('Fetching roster groups from JMRI')
      groupedRosterEntries.value.clear()
      const allGroups = await jmriClient.getRosterGroups()
      const httpProtocol = currentSettings?.protocol === 'wss' ? 'https' : 'http'
      const { host, port, mockEnabled } = currentSettings ?? { host: '', port: 0, mockEnabled: false }

      // "All Entries" is JMRI's built-in catch-all — skip it, we have our own "All" pill
      const namedGroups = allGroups.filter((g: { name: string }) => g.name !== 'All Entries')
      for (const group of namedGroups) {
        groupedRosterEntries.value.set(group.name, [])
      }

      // An entry can be in several groups, so it can appear in several group lists.
      // Keep one roster entry for each address, and use the entry's own rosterGroups
      // field as the truth for group membership.
      const seenAddresses = new Set<number>()

      for (const group of namedGroups) {
        const entries = await jmriClient.getRosterEntriesByGroup(group.name)

        for (const entry of entries) {
          const rosterEntry = toRosterEntry(entry)
          if (seenAddresses.has(rosterEntry.address)) continue
          seenAddresses.add(rosterEntry.address)
          jmriState.value.roster.set(rosterEntry.address, rosterEntry)

          for (const groupName of entry.rosterGroups) {
            groupedRosterEntries.value.get(groupName)?.push(rosterEntry)
          }
        }
      }
      logger.info(`Loaded ${namedGroups.length} roster group(s) from JMRI`)
    } catch (error) {
      logger.error('Failed to fetch roster groups:', error)
      throw error
    }
  }

  /**
   * Fetch turnouts from JMRI
   */
  async function fetchTurnouts() {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot fetch turnouts: JMRI client not connected')
      return
    }

    try {
      logger.info('Fetching turnouts from JMRI')
      // watch, not list: JMRI sends a turnout's changes only to a client that has asked for it by name
      const turnouts = await jmriClient.watchTurnouts()

      // Process turnout entries
      for (const turnout of turnouts) {
        const turnoutData = {
          name: turnout.name,
          userName: turnout.userName ?? undefined,
          state: turnout.state ?? 0, // Default to UNKNOWN
          inverted: turnout.inverted,
          comment: turnout.comment ?? undefined
        }
        jmriState.value.turnouts.set(turnout.name, turnoutData)
      }

      logger.info(`Loaded ${turnouts.length} turnouts from JMRI`)
    } catch (error) {
      logger.error('Failed to fetch turnouts:', error)
      throw error
    }
  }

  /**
   * Fetch lights from JMRI
   */
  async function fetchLights() {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot fetch lights: JMRI client not connected')
      return
    }

    try {
      logger.info('Fetching lights from JMRI')
      // watch, not list: see fetchTurnouts
      const lights = await jmriClient.watchLights()

      for (const light of lights) {
        const lightData: LightData = {
          name: light.name,
          userName: light.userName ?? undefined,
          comment: light.comment ?? undefined,
          state: light.state ?? LightState.UNKNOWN
        }
        jmriState.value.lights.set(light.name, lightData)
      }

      logger.info(`Loaded ${lights.length} lights from JMRI`)
    } catch (error) {
      logger.error('Failed to fetch lights:', error)
      throw error
    }
  }

  /**
   * Fetch sensors from JMRI and subscribe to their changes
   */
  async function fetchSensors() {
    if (!jmriClient) {
      logger.error('Cannot fetch sensors: JMRI client not connected')
      return
    }

    try {
      logger.info('Fetching sensors from JMRI')
      const sensors = await jmriClient.watchSensors()

      for (const sensor of sensors) {
        const previous = jmriState.value.sensors.get(sensor.name)
        const sensorData: SensorData = {
          name: sensor.name,
          userName: sensor.userName ?? undefined,
          comment: sensor.comment ?? undefined,
          state: sensor.state ?? SensorState.UNKNOWN,
          lastChanged: previous?.lastChanged,
          lastActive: previous?.lastActive,
        }
        jmriState.value.sensors.set(sensor.name, sensorData)
      }

      logger.info(`Loaded ${sensors.length} sensors from JMRI`)
    } catch (error) {
      logger.error('Failed to fetch sensors:', error)
    }
  }

  /**
   * Fetch memories from JMRI and subscribe to their changes
   */
  async function fetchMemories() {
    if (!jmriClient) {
      logger.error('Cannot fetch memories: JMRI client not connected')
      return
    }

    try {
      logger.info('Fetching memories from JMRI')
      const memories = await jmriClient.watchMemories()

      for (const memory of memories) {
        jmriState.value.memories.set(memory.name, {
          name: memory.name,
          userName: memory.userName ?? undefined,
          value: memoryText(memory.value),
        })
      }

      logger.info(`Loaded ${memories.length} memories from JMRI`)
    } catch (error) {
      logger.error('Failed to fetch memories:', error)
    }
  }

  /**
   * Fetch routes from JMRI and subscribe to their changes
   */
  async function fetchRoutes() {
    if (!jmriClient) {
      logger.error('Cannot fetch routes: JMRI client not connected')
      return
    }

    try {
      logger.info('Fetching routes from JMRI')
      const routes = await jmriClient.watchRoutes()

      for (const route of routes) {
        jmriState.value.routes.set(route.name, {
          name: route.name,
          userName: route.userName ?? undefined,
          comment: route.comment ?? undefined,
          state: route.state ?? RouteState.UNKNOWN,
        })
      }

      logger.info(`Loaded ${routes.length} routes from JMRI`)
    } catch (error) {
      logger.error('Failed to fetch routes:', error)
    }
  }

  /**
   * Activate a route so JMRI runs its actions
   */
  async function activateRoute(name: string) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot activate route: JMRI client not connected')
      return
    }

    try {
      logger.info(`Activating route ${name}`)
      await jmriClient.activateRoute(name)
    } catch (error) {
      logger.error(`Failed to activate route ${name}:`, error)
      throw error
    }
  }

  /**
   * Set a memory's text value (null clears it)
   */
  async function setMemory(name: string, value: string | null) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot set memory: JMRI client not connected')
      return
    }

    try {
      logger.info(`Setting memory ${name} to`, value)
      await jmriClient.setMemory(name, value)
      // JMRI sends the change back; also record it now so the UI never lags
      const existing = jmriState.value.memories.get(name)
      jmriState.value.memories.set(name, { ...(existing ?? { name }), value })
    } catch (error) {
      logger.error(`Failed to set memory ${name}:`, error)
      throw error
    }
  }

  /**
   * Toggle light state (ON <-> OFF)
   */
  async function toggleLight(name: string) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot toggle light: JMRI client not connected')
      return
    }

    const light = jmriState.value.lights.get(name)
    if (!light) {
      logger.error(`No light found with name ${name}`)
      return
    }

    try {
      if (light.state === LightState.ON) {
        logger.info(`Turning off light ${name}`)
        await jmriClient.turnOffLight(name)
      } else {
        logger.info(`Turning on light ${name}`)
        await jmriClient.turnOnLight(name)
      }
    } catch (error) {
      logger.error(`Failed to toggle light ${name}:`, error)
      throw error
    }
  }

  /**
   * Acquire a throttle for control
   */
  async function acquireThrottle(address: number, prefix?: string) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot acquire throttle: JMRI client not connected')
      return
    }

    // Create a synthetic roster entry for addresses not in the JMRI roster
    if (!jmriState.value.roster.has(address)) {
      logger.info(`No roster entry for address ${address} — creating synthetic entry`)
      jmriState.value.roster.set(address, {
        address,
        name: `Address ${address}`,
        road: '',
        number: '',
        functionKeys: {}
      })
    }

    const rosterEntry = jmriState.value.roster.get(address)!

    try {
      logger.info(`Acquiring throttle for ${rosterEntry.name} (address ${address}${prefix ? `, prefix ${prefix}` : ''})`)
      const throttleId = await jmriClient.acquireThrottle({ address, ...(prefix && { prefix }) })
      throttleIds.set(address, throttleId)
      logger.debug(`Acquired throttle ID: ${throttleId}`)

      // JMRI's reply to the acquire holds the throttle's real speed, direction and function states
      const initial = jmriClient.getThrottleState(throttleId)

      // Initialize functions from roster entry's functionKeys
      const functions: Record<string, ThrottleFunction> = {}
      logger.debug(`Initializing functions for ${rosterEntry.name} with functionKeys:`, rosterEntry.functionKeys)
      if (rosterEntry.functionKeys) {
        for (const [key, label] of Object.entries(rosterEntry.functionKeys)) {
          functions[key] = {
            label,
            lockable: false,
            value: initial?.functions.get(key as ThrottleFunctionKey) ?? false
          }
        }
      }
      logger.debug(`Total functions initialized:`, Object.keys(functions).length)

      // Create throttle from roster entry
      const throttle: Throttle = {
        ...rosterEntry,
        speed: initial?.speed ?? 0,
        direction: initial?.forward ?? true,
        directionVerified: initial !== undefined, // JMRI reported it in the acquire reply
        functions,
        acquiredAt: Date.now(),
        prefix: prefix ?? '',
        ...(isDcEntry(rosterEntry, dcGroup.value) && { isDc: true }),
      }
      jmriState.value.throttles.set(address, throttle)

      if (throttle.isDc) await confirmDcPwm(address)
    } catch (error) {
      logger.error(`Failed to acquire throttle for address ${address}:`, error)
      throw error
    }
  }

  // Wait until the throttle shows a PWM function on, or the timeout passes
  async function waitForPwm(address: number): Promise<boolean> {
    const deadline = Date.now() + PWM_CONFIRM_TIMEOUT_MS
    for (;;) {
      const held = jmriState.value.throttles.get(address)
      if (!held) return false
      if (hasPwmOn(held)) return true
      if (Date.now() >= deadline) return false
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }

  /**
   * Send the default PWM function to a DC cab and wait for JMRI to echo it back.
   * Until it does the cab cannot move; a failure is left for the user to retry.
   */
  async function confirmDcPwm(address: number): Promise<boolean> {
    const held = jmriState.value.throttles.get(address)
    if (!held?.isDc) return false
    jmriState.value.throttles.set(address, { ...held, dcFailed: false })

    let confirmed = false
    try {
      await setThrottleFunction(address, DEFAULT_PWM_FUNCTION, true)
      confirmed = await waitForPwm(address)
    } catch (error) {
      logger.error(`Failed to set PWM function on DC cab ${address}:`, error)
    }

    const now = jmriState.value.throttles.get(address)
    if (!now) return false
    if (!confirmed) {
      jmriState.value.throttles.set(address, { ...now, dcFailed: true })
      logger.warn(`PWM function not confirmed on DC cab ${address}`)
      emitJmriEvent({ kind: 'dc-pwm-failed', names: [now.name] })
    }
    return confirmed
  }

  /**
   * Set throttle to idle (speed to 0, maintain direction)
   */
  async function idleThrottle(address: number) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot idle throttle: JMRI client not connected')
      return
    }

    const throttleId = throttleIds.get(address)
    if (!throttleId) {
      logger.error(`No throttle acquired for address ${address}`)
      return
    }

    try {
      logger.debug(`Setting throttle ${address} to idle`)
      await jmriClient.idleThrottle(throttleId)
    } catch (error) {
      logger.error('Failed to idle throttle:', error)
      throw error
    }
  }

  /**
   * Stop all acquired throttles (set speed to 0)
   */
  async function stopAllThrottles() {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot stop throttles: JMRI client not connected')
      return
    }

    try {
      logger.info('Stopping all throttles')
      const addresses = Array.from(jmriState.value.throttles.keys())
      for (const address of addresses) {
        const throttleId = throttleIds.get(address)
        if (throttleId) {
          await jmriClient.setThrottleSpeed(throttleId, 0)
        }
      }
      logger.info('All throttles stopped successfully')
    } catch (error) {
      logger.error('Failed to stop all throttles:', error)
      throw error
    }
  }

  /**
   * Release all acquired throttles
   */
  async function releaseAllThrottles() {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot release throttles: JMRI client not connected')
      return
    }

    try {
      logger.info('Releasing all throttles')
      await jmriClient.releaseAllThrottles()
      throttleIds.clear()
      jmriState.value.throttles.clear()
      logger.info('All throttles released successfully')
    } catch (error) {
      logger.error('Failed to release all throttles:', error)
      throw error
    }
  }

  /**
   * Ramp a throttle linearly from its current speed to 0, then release it.
   * If speed is already 0, releases immediately. Tolerant of errors mid-brake —
   * always proceeds to release the handle and clear local state. Never throws.
   * Returns the throttle's name and starting speed for caller toast composition,
   * or null if no such throttle was acquired.
   */
  async function brakeAndRelease(
    address: number
  ): Promise<{ name: string; brakedFrom: number } | null> {
    const throttleId = throttleIds.get(address)
    const throttle = jmriState.value.throttles.get(address)
    if (!throttleId || !throttle) return null

    const startSpeed = throttle.speed
    const name = throttle.name

    // Connection already gone: just clean up local state, no remote calls.
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.debug(`brakeAndRelease(${name}): connection already gone, cleaning local state only`)
      throttleIds.delete(address)
      jmriState.value.throttles.delete(address)
      return { name, brakedFrom: startSpeed }
    }

    try {
      if (jmriClient && connectionState.value === ConnectionState.CONNECTED) {
        if (startSpeed > 0.01) {
          logger.info(`Braking ${name} from ${Math.round(startSpeed * 100)}% to 0 over ${BRAKE_RAMP_MS}ms`)
        } else {
          await jmriClient.setThrottleSpeed(throttleId, 0)
        }
        logger.info(`Releasing throttle for ${name}`)
        // jmri-client slows a moving locomotive to a stop first, and still releases if that fails
        await jmriClient.releaseThrottle(throttleId, { brakeMs: BRAKE_RAMP_MS, brakeStepMs: BRAKE_STEP_MS })
      }
    } catch (err) {
      logger.warn(`brakeAndRelease: release failed for ${name} (socket likely gone):`, err)
    } finally {
      throttleIds.delete(address)
      jmriState.value.throttles.delete(address)
    }

    return { name, brakedFrom: startSpeed }
  }

  /**
   * Release a throttle. Delegates to brakeAndRelease so locomotives at speed
   * decelerate gracefully rather than slamming to 0.
   */
  async function releaseThrottle(address: number) {
    if (!throttleIds.has(address)) {
      logger.error(`No throttle acquired for address ${address}`)
      return
    }
    await brakeAndRelease(address)
  }

  /**
   * Watchdog fire: tab has been hidden long enough that JMRI's idle timeout is
   * imminent. Brake and release all acquired throttles while we still have a
   * live socket, then emit a preemptive-release event for the UI to toast.
   */
  async function handleHiddenWatchdogFire() {
    hiddenWatchdogId = null
    if (!document.hidden) return
    if (connectionState.value !== ConnectionState.CONNECTED) return
    if (preemptiveReleaseInFlight) return
    if (jmriState.value.throttles.size === 0) return

    preemptiveReleaseInFlight = true
    try {
      const snapshot = Array.from(jmriState.value.throttles.values()).map(t => ({
        address: t.address,
        name: t.name,
      }))
      preemptiveReleaseLastNames = snapshot.map(s => s.name)
      logger.info(`Preemptive brake firing for ${snapshot.length} throttle(s): ${preemptiveReleaseLastNames.join(', ')}`)

      // Sequential, not parallel — JMRI processes one message at a time and we
      // want predictable, observable braking.
      for (const { address } of snapshot) {
        await brakeAndRelease(address)
      }

      emitJmriEvent({ kind: 'preemptive-release', names: preemptiveReleaseLastNames })
    } finally {
      preemptiveReleaseInFlight = false
    }
  }

  /**
   * Set turnout to CLOSED (straight through)
   */
  async function closeTurnout(name: string) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot close turnout: JMRI client not connected')
      return
    }

    try {
      logger.info(`Closing turnout ${name}`)
      await jmriClient.closeTurnout(name)
    } catch (error) {
      logger.error(`Failed to close turnout ${name}:`, error)
      throw error
    }
  }

  /**
   * Set turnout to THROWN (diverging route)
   */
  async function throwTurnout(name: string) {
    if (!jmriClient || connectionState.value !== ConnectionState.CONNECTED) {
      logger.error('Cannot throw turnout: JMRI client not connected')
      return
    }

    try {
      logger.info(`Throwing turnout ${name}`)
      await jmriClient.throwTurnout(name)
    } catch (error) {
      logger.error(`Failed to throw turnout ${name}:`, error)
      throw error
    }
  }

  /**
   * Toggle turnout state (CLOSED <-> THROWN)
   */
  async function toggleTurnout(name: string) {
    const turnout = jmriState.value.turnouts.get(name)
    if (!turnout) {
      logger.error(`No turnout found with name ${name}`)
      return
    }

    if (turnout.state === 2) { // TurnoutState.CLOSED
      await throwTurnout(name)
    } else {
      await closeTurnout(name)
    }
  }

  // Name of the roster group that marks DC cab slots (blank falls back to the default)
  function setDcGroup(name: string | undefined): void {
    dcGroup.value = name?.trim() || DEFAULT_DC_GROUP
  }

  // Hide or show command stations by prefix; the header and widgets follow at once
  function setHiddenStations(prefixes: string[]): void {
    hiddenStationPrefixes.value = [...prefixes]
  }

  /**
   * Disconnect from JMRI and clean up
   */
  function disconnect() {
    if (!jmriClient) {
      return
    }

    logger.info('Disconnecting from JMRI')

    // Stop listening first. The client reports its close a moment after disconnect(), and by then
    // a new client may exist: its late 'disconnected' event must not reset the new connection.
    const closing = jmriClient
    closing.removeAllListeners()
    closing.disconnect().catch((error: unknown) => {
      logger.error('Error during disconnect:', error)
    })

    // Remove DOM listeners so they don't leak across reconnect cycles.
    if (onVisibilityChange) {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      onVisibilityChange = null
    }
    if (onBrowserOnline) {
      window.removeEventListener('online', onBrowserOnline)
      onBrowserOnline = null
    }
    if (onBrowserOffline) {
      window.removeEventListener('offline', onBrowserOffline)
      onBrowserOffline = null
    }
    if (hiddenWatchdogId !== null) {
      clearTimeout(hiddenWatchdogId)
      hiddenWatchdogId = null
    }
    preemptiveReleaseInFlight = false
    preemptiveReleaseLastNames = []

    jmriClient = null
    currentSettings = null
    connectionState.value = ConnectionState.DISCONNECTED
    throttleIds.clear()
    jmriState.value.throttles.clear()
    jmriState.value.roster.clear()
    jmriState.value.turnouts.clear()
    jmriState.value.lights.clear()
    jmriState.value.sensors.clear()
    jmriState.value.memories.clear()
    jmriState.value.routes.clear()
    groupedRosterEntries.value.clear()
    jmriState.value.power = 0
    railroadName.value = 'Model Railroad'
    jmriVersion.value = ''
    discoveredStations.value = []
    defaultStationPrefix = ''
    powerByPrefix.value = new Map()
  }

  return {
    // State
    jmriState,
    connectionState,
    isServerOnline,
    railroadName,
    jmriVersion,
    commandStations,
    discoveredStations: computed(() => discoveredStations.value),
    powerByPrefix,
    lastEvent,

    // Computed
    isConnected: computed(() => connectionState.value === ConnectionState.CONNECTED),
    isMockMode: computed(() => currentSettings?.mockEnabled ?? false),
    ungroupedRoster: computed(() => {
      const groupedAddresses = new Set(
        [...groupedRosterEntries.value.values()].flatMap(entries => entries.map(e => e.address))
      )
      return Array.from(jmriState.value.roster.values())
        .filter(e => !groupedAddresses.has(e.address))
    }),
    groupedRoster: computed<{ name: string; entries: RosterEntry[] }[]>(() =>
      [...groupedRosterEntries.value.entries()].map(([name, entries]) => ({ name, entries }))
    ),
    throttles: computed(() => Array.from(jmriState.value.throttles.values())),
    turnouts: computed(() => Array.from(jmriState.value.turnouts.values())),
    lights: computed(() => Array.from(jmriState.value.lights.values())),
    sensors: computed(() => Array.from(jmriState.value.sensors.values())),
    memories: computed(() => Array.from(jmriState.value.memories.values())),
    routes: computed(() => Array.from(jmriState.value.routes.values())),
    power: computed(() => jmriState.value.power),
    // Methods
    initialize,
    disconnect,
    setHiddenStations,
    setDcGroup,
    dcGroupName: computed(() => dcGroup.value),
    confirmDcPwm,
    setPower,
    setThrottleSpeed,
    setThrottleDirection,
    setThrottleFunction,
    fetchRoster,
    fetchRosterGroups,
    fetchTurnouts,
    fetchLights,
    fetchSensors,
    fetchMemories,
    fetchRoutes,
    toggleLight,
    setMemory,
    activateRoute,
    acquireThrottle,
    idleThrottle,
    releaseThrottle,
    stopAllThrottles,
    releaseAllThrottles,
    closeTurnout,
    throwTurnout,
    toggleTurnout
  }
}
