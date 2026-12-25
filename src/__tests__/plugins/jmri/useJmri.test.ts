import { describe, it, expect, afterEach, vi } from 'vitest'
import { useJmri, ConnectionState, nextCommandStationPower, serverMessageEvent } from '@/plugins/jmri'
import { PowerState, LightState, SensorState } from 'jmri-client'

const MOCK_SETTINGS = {
  host: 'localhost',
  port: 12080,
  protocol: 'ws' as const,
  mockEnabled: true,
  mockDelay: 0,
}

async function connectMock(settings = MOCK_SETTINGS) {
  const jmri = useJmri()
  jmri.initialize(settings)
  await vi.waitFor(() => {
    expect(jmri.connectionState.value).toBe(ConnectionState.CONNECTED)
  }, { timeout: 3000 })
  return jmri
}

describe('useJmri', () => {
  afterEach(async () => {
    useJmri().disconnect()
    // Let the mock client's pending async callbacks settle before the next test
    await new Promise(resolve => setTimeout(resolve, 50))
  })

  describe('connection', () => {
    it('starts as DISCONNECTED', () => {
      const { connectionState } = useJmri()
      expect(connectionState.value).toBe(ConnectionState.DISCONNECTED)
    })

    it('transitions to CONNECTED after initialize with mock', async () => {
      const { connectionState } = await connectMock()
      expect(connectionState.value).toBe(ConnectionState.CONNECTED)
    })

    it('populates railroadName from hello response', async () => {
      const { railroadName } = await connectMock()
      expect(railroadName.value).toBe('Demo Railroad')
    })

    it('populates jmriVersion from hello response', async () => {
      const { jmriVersion } = await connectMock()
      expect(jmriVersion.value).toMatch(/^\d+\.\d+/)
    })

    it('transitions to DISCONNECTED after disconnect', async () => {
      const { connectionState, disconnect } = await connectMock()
      disconnect()
      expect(connectionState.value).toBe(ConnectionState.DISCONNECTED)
    })

    it('clears all state on disconnect', async () => {
      const { disconnect, jmriState, acquireThrottle } = await connectMock()
      await acquireThrottle(3)
      disconnect()
      expect(jmriState.value.throttles.size).toBe(0)
      expect(jmriState.value.lights.size).toBe(0)
      expect(jmriState.value.sensors.size).toBe(0)
      expect(jmriState.value.memories.size).toBe(0)
      expect(jmriState.value.routes.size).toBe(0)
      expect(jmriState.value.turnouts.size).toBe(0)
    })
  })

  describe('power', () => {
    it('sets power to ON', async () => {
      const { setPower, jmriState } = await connectMock()
      await setPower('on')
      expect(jmriState.value.power).toBe(PowerState.ON)
    })

    it('sets power to OFF', async () => {
      const { setPower, jmriState } = await connectMock()
      await setPower('on')
      await setPower('off')
      expect(jmriState.value.power).toBe(PowerState.OFF)
    })
  })

  describe('lights', () => {
    it('populates lights automatically on connect', async () => {
      const { lights } = await connectMock()
      await vi.waitFor(() => {
        expect(lights.value.length).toBeGreaterThan(0)
      }, { timeout: 3000 })
    })

    it('toggles a light from OFF to ON', async () => {
      const { lights, toggleLight, jmriState } = await connectMock()
      await vi.waitFor(() => expect(lights.value.length).toBeGreaterThan(0), { timeout: 3000 })
      expect(jmriState.value.lights.get('IL1')?.state).toBe(LightState.OFF)
      await toggleLight('IL1')
      await vi.waitFor(() => {
        expect(jmriState.value.lights.get('IL1')?.state).toBe(LightState.ON)
      }, { timeout: 3000 })
    })
  })

  describe('sensors', () => {
    it('populates sensors automatically on connect', async () => {
      const { sensors, jmriState } = await connectMock()
      await vi.waitFor(() => {
        expect(sensors.value.length).toBeGreaterThan(0)
      }, { timeout: 3000 })
      expect(jmriState.value.sensors.get('IS2')?.state).toBe(SensorState.ACTIVE)
      expect(jmriState.value.sensors.get('IS1')?.userName).toBe('Block 1 Occupancy')
    })
  })

  describe('routes', () => {
    it('populates routes automatically on connect', async () => {
      const { routes, jmriState } = await connectMock()
      await vi.waitFor(() => {
        expect(routes.value.length).toBeGreaterThan(0)
      }, { timeout: 3000 })
      expect(jmriState.value.routes.has('IORTE1')).toBe(true)
    })
  })

  describe('memories', () => {
    it('populates memories automatically on connect', async () => {
      const { memories, jmriState } = await connectMock()
      await vi.waitFor(() => {
        expect(memories.value.length).toBeGreaterThan(0)
      }, { timeout: 3000 })
      expect(jmriState.value.memories.has('IMSHOWSTATE')).toBe(true)
    })
  })

  describe('turnouts', () => {
    it('populates turnouts automatically on connect', async () => {
      const { turnouts } = await connectMock()
      await vi.waitFor(() => {
        expect(turnouts.value.length).toBeGreaterThan(0)
      }, { timeout: 3000 })
    })

    it('throws a turnout', async () => {
      const { turnouts, throwTurnout, jmriState } = await connectMock()
      await vi.waitFor(() => expect(turnouts.value.length).toBeGreaterThan(0), { timeout: 3000 })
      await throwTurnout('LT1')
      await vi.waitFor(() => {
        expect(jmriState.value.turnouts.get('LT1')?.state).toBe(4) // TurnoutState.THROWN
      }, { timeout: 3000 })
    })
  })

  describe('throttles', () => {
    it('adds a throttle to state on acquire', async () => {
      const { acquireThrottle, throttles } = await connectMock()
      await acquireThrottle(3)
      expect(throttles.value).toHaveLength(1)
      expect(throttles.value[0].address).toBe(3)
    })

    it('removes throttle from state on release', async () => {
      const { acquireThrottle, releaseThrottle, throttles } = await connectMock()
      await acquireThrottle(3)
      expect(throttles.value).toHaveLength(1)
      await releaseThrottle(3)
      expect(throttles.value).toHaveLength(0)
    })

    it('creates a synthetic roster entry for unknown addresses', async () => {
      const { acquireThrottle, jmriState } = await connectMock()
      await acquireThrottle(99)
      expect(jmriState.value.roster.has(99)).toBe(true)
      expect(jmriState.value.roster.get(99)?.name).toBe('Address 99')
    })

    it('sets F31 on acquire for DC loco addresses', async () => {
      const { acquireThrottle, jmriState } = await connectMock()
      await acquireThrottle(32)
      await vi.waitFor(() => {
        expect(jmriState.value.throttles.get(32)?.functions['F31']?.value).toBe(true)
      }, { timeout: 1000 })
    })

    it('does not set F31 on acquire for standard addresses', async () => {
      const { acquireThrottle, jmriState } = await connectMock()
      await acquireThrottle(3)
      expect(jmriState.value.throttles.get(3)?.functions['F31']?.value).not.toBe(true)
    })

    it('treats cab 33 as DC and sets F31 on acquire', async () => {
      const { acquireThrottle, jmriState } = await connectMock()
      await acquireThrottle(33)
      expect(jmriState.value.throttles.get(33)?.isDc).toBe(true)
      await vi.waitFor(() => {
        expect(jmriState.value.throttles.get(33)?.functions['F31']?.value).toBe(true)
      }, { timeout: 1000 })
    })

    it('treats a roster entry in the dc group as DC whatever its address', async () => {
      const { acquireThrottle, jmriState } = await connectMock()
      jmriState.value.roster.set(77, { address: 77, name: 'Cab', road: '', number: '', groups: ['dc'] })
      await acquireThrottle(77)
      expect(jmriState.value.throttles.get(77)?.isDc).toBe(true)
    })

    it('follows a configured DC group name', async () => {
      const { acquireThrottle, jmriState, setDcGroup } = await connectMock()
      setDcGroup('cabs')
      jmriState.value.roster.set(77, { address: 77, name: 'Cab', road: '', number: '', groups: ['dc'] })
      jmriState.value.roster.set(78, { address: 78, name: 'Cab 2', road: '', number: '', groups: ['cabs'] })
      await acquireThrottle(77)
      await acquireThrottle(78)
      expect(jmriState.value.throttles.get(77)?.isDc).toBeUndefined()
      expect(jmriState.value.throttles.get(78)?.isDc).toBe(true)
      setDcGroup('')
    })

    it('refuses speed and direction on a DC cab until a PWM function is on, but always allows stop', async () => {
      const { acquireThrottle, jmriState, setThrottleSpeed, setThrottleDirection } = await connectMock()
      await acquireThrottle(32)
      await vi.waitFor(() => {
        expect(jmriState.value.throttles.get(32)?.functions['F31']?.value).toBe(true)
      }, { timeout: 1000 })

      // Pull the PWM function out from under it
      const held = jmriState.value.throttles.get(32)!
      jmriState.value.throttles.set(32, { ...held, functions: { ...held.functions, F31: { ...held.functions['F31'], value: false } } })

      await setThrottleSpeed(32, 0.5)
      await setThrottleDirection(32, false)
      await new Promise(r => setTimeout(r, 100))
      expect(jmriState.value.throttles.get(32)?.speed).toBe(0)
      expect(jmriState.value.throttles.get(32)?.directionVerified).not.toBe(false)

      // With PWM confirmed again it moves
      jmriState.value.throttles.set(32, { ...jmriState.value.throttles.get(32)!, functions: { ...held.functions } })
      await setThrottleSpeed(32, 0.5)
      await vi.waitFor(() => expect(jmriState.value.throttles.get(32)?.speed).toBeCloseTo(0.5, 1), { timeout: 1000 })

      // Stop is never blocked, even with PWM off
      jmriState.value.throttles.set(32, { ...jmriState.value.throttles.get(32)!, functions: { ...held.functions, F31: { ...held.functions['F31'], value: false } } })
      await setThrottleSpeed(32, 0)
      await vi.waitFor(() => expect(jmriState.value.throttles.get(32)?.speed).toBe(0), { timeout: 1000 })
    })

    it('does not mark standard locos as DC', async () => {
      const { acquireThrottle, jmriState } = await connectMock()
      await acquireThrottle(3)
      expect(jmriState.value.throttles.get(3)?.isDc).toBeUndefined()
    })

    it('setThrottleFunction accepts F29+ without throwing', async () => {
      const { acquireThrottle, setThrottleFunction } = await connectMock()
      await acquireThrottle(32)
      await expect(setThrottleFunction(32, 29, true)).resolves.not.toThrow()
      await expect(setThrottleFunction(32, 30, false)).resolves.not.toThrow()
      await expect(setThrottleFunction(32, 31, true)).resolves.not.toThrow()
    })
  })

  describe('roster groups', () => {
    // Mock data: diesels = [CSX754 addr 754, BNSF5240 addr 5240], steam = [UP3985 addr 3985]
    // All groups are fetched unconditionally — no config filter

    it('fetchRosterGroups populates ALL JMRI groups in groupedRoster', async () => {
      const { fetchRosterGroups, groupedRoster } = await connectMock()
      await fetchRosterGroups()
      expect(groupedRoster.value.length).toBeGreaterThanOrEqual(2)
      const diesels = groupedRoster.value.find(g => g.name === 'diesels')
      const steam = groupedRoster.value.find(g => g.name === 'steam')
      expect(diesels).toBeDefined()
      expect(steam).toBeDefined()
    })

    it('groupedRoster contains correct entries per group', async () => {
      const { fetchRosterGroups, groupedRoster } = await connectMock()
      await fetchRosterGroups()
      const diesels = groupedRoster.value.find(g => g.name === 'diesels')
      expect(diesels!.entries.map(e => e.address)).toContain(754)
      expect(diesels!.entries.map(e => e.address)).toContain(5240)
    })

    it('ungroupedRoster excludes entries belonging to any fetched group', async () => {
      const { fetchRosterGroups, ungroupedRoster } = await connectMock()
      await fetchRosterGroups()
      expect(ungroupedRoster.value.some(e => e.address === 754)).toBe(false)
      expect(ungroupedRoster.value.some(e => e.address === 5240)).toBe(false)
      expect(ungroupedRoster.value.some(e => e.address === 3985)).toBe(false)
    })

    it('clears stale groups on re-fetch', async () => {
      const { fetchRosterGroups, groupedRoster } = await connectMock()
      await fetchRosterGroups()
      const countAfterFirst = groupedRoster.value.length
      await fetchRosterGroups()
      expect(groupedRoster.value.length).toBe(countAfterFirst)
    })
  })
})

describe('nextCommandStationPower', () => {
  it('accepts a definite state', () => {
    expect(nextCommandStationPower(PowerState.OFF, PowerState.ON)).toBe(PowerState.ON)
    expect(nextCommandStationPower(PowerState.ON, PowerState.OFF)).toBe(PowerState.OFF)
  })

  it('ignores the transient UNKNOWN JMRI sends while a command is in flight', () => {
    expect(nextCommandStationPower(PowerState.ON, PowerState.UNKNOWN)).toBeNull()
    expect(nextCommandStationPower(PowerState.OFF, PowerState.UNKNOWN)).toBeNull()
  })

  it('accepts UNKNOWN when nothing definite was known', () => {
    expect(nextCommandStationPower(undefined, PowerState.UNKNOWN)).toBe(PowerState.UNKNOWN)
    expect(nextCommandStationPower(PowerState.UNKNOWN, PowerState.UNKNOWN)).toBe(PowerState.UNKNOWN)
  })
})

describe('command stations', () => {
  afterEach(async () => {
    useJmri().setHiddenStations([])
    useJmri().disconnect()
    await new Promise(resolve => setTimeout(resolve, 50))
  })

  it('discovers the power managers JMRI reports on connect', async () => {
    const { discoveredStations, commandStations, powerByPrefix } = await connectMock()
    await vi.waitFor(() => expect(discoveredStations.value.length).toBeGreaterThan(0), { timeout: 3000 })
    expect(discoveredStations.value).toEqual([{ name: 'DCC-EX', prefix: 'D' }])
    expect(commandStations.value).toEqual(discoveredStations.value)
    await vi.waitFor(() => expect(powerByPrefix.value.get('D')).toBe(PowerState.OFF), { timeout: 3000 })
  })

  it('hides a station by prefix without forgetting it', async () => {
    const { discoveredStations, commandStations, setHiddenStations } = await connectMock()
    await vi.waitFor(() => expect(discoveredStations.value.length).toBeGreaterThan(0), { timeout: 3000 })
    setHiddenStations(['D'])
    expect(commandStations.value).toEqual([])
    expect(discoveredStations.value).toHaveLength(1)
    setHiddenStations([])
    expect(commandStations.value).toHaveLength(1)
  })

  it('keeps the default power in step with the default command station', async () => {
    const { discoveredStations, powerByPrefix, power, setPower } = await connectMock()
    await vi.waitFor(() => {
      expect(discoveredStations.value).toHaveLength(1)
      expect(powerByPrefix.value.has('D')).toBe(true)
    }, { timeout: 3000 })
    await setPower('off', 'D')
    expect(power.value).toBe(PowerState.OFF)
    await setPower('on', 'D')
    expect(power.value).toBe(PowerState.ON)
  })

  it('clears discovered stations on disconnect', async () => {
    const { discoveredStations, disconnect } = await connectMock()
    await vi.waitFor(() => expect(discoveredStations.value.length).toBeGreaterThan(0), { timeout: 3000 })
    disconnect()
    expect(discoveredStations.value).toEqual([])
  })
})

describe('serverMessageEvent', () => {
  it('turns a JMRI notification into a server-message event', () => {
    expect(serverMessageEvent({ message: '  Layout saved  ' })).toEqual({
      kind: 'server-message',
      names: [],
      message: 'Layout saved',
      level: 'info',
    })
  })

  it('keeps the class JMRI gave the message', () => {
    for (const type of ['error', 'info', 'success', 'warning']) {
      expect(serverMessageEvent({ message: 'x', type })?.level).toBe(type)
    }
  })

  it('treats a missing or unknown class as info', () => {
    expect(serverMessageEvent({ message: 'x' })?.level).toBe('info')
    expect(serverMessageEvent({ message: 'x', type: 'fatal' })?.level).toBe('info')
  })

  it('ignores blank or malformed notifications', () => {
    expect(serverMessageEvent({ message: '   ' })).toBeNull()
    expect(serverMessageEvent({ message: 42 })).toBeNull()
    expect(serverMessageEvent(null)).toBeNull()
  })
})
