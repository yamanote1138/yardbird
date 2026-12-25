import { describe, it, expect, afterEach, vi } from 'vitest'
import { mountWithUI, connectMockJmri } from '@/__tests__/test-utils'
import ThrottleCard from '@/plugins/jmri/components/ThrottleCard.vue'
import { useJmri } from '@/plugins/jmri'
import type { Throttle } from '@/types/jmri'
import { Direction } from '@/types/jmri'
import { PowerState } from 'jmri-client'

const LOCO_STUB = { template: '<div data-testid="loco-header" />' }

const makeThrottle = (overrides: Partial<Throttle> = {}): Throttle => ({
  address: 3,
  name: 'Flying Scotsman',
  road: 'LNER',
  number: '4472',
  speed: 0,
  direction: Direction.FORWARD,
  directionVerified: true,
  functions: {},
  acquiredAt: Date.now(),
  ...overrides,
})

describe('ThrottleCard', () => {
  afterEach(async () => {
    useJmri().disconnect()
    await new Promise(r => setTimeout(r, 50))
  })

  it('renders speed as percentage', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.power = PowerState.ON
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle({ speed: 0.5 }) },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    expect(wrapper.text()).toContain('50%')
  })

  it('shows Forward when direction is FORWARD and verified', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.power = PowerState.ON
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle({ direction: Direction.FORWARD, directionVerified: true }) },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    expect(wrapper.text()).toContain('Forward')
  })

  it('shows Reverse when direction is REVERSE and verified', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.power = PowerState.ON
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle({ direction: Direction.REVERSE, directionVerified: true }) },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    expect(wrapper.text()).toContain('Reverse')
  })

  it('shows Unknown when direction is not verified', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.power = PowerState.ON
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle({ directionVerified: false }) },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    expect(wrapper.text()).toContain('Unknown')
  })

  it('E-Stop button exists', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.power = PowerState.ON
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle() },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    expect(wrapper.text()).toContain('E-Stop')
  })

  it('controls are disabled when not connected', () => {
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle() },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    const buttons = wrapper.findAll('button')
    const disabledButtons = buttons.filter(b => b.attributes('disabled') !== undefined)
    expect(disabledButtons.length).toBeGreaterThan(0)
  })

  it.each([
    { station: PowerState.ON, other: PowerState.OFF, enabled: true },
    { station: PowerState.OFF, other: PowerState.ON, enabled: false },
  ])('follows the power of its own command station (enabled: $enabled)', async ({ station, other, enabled }) => {
    const { jmriState, powerByPrefix } = await connectMockJmri()
    await vi.waitFor(() => expect(powerByPrefix.value.has('D')).toBe(true), { timeout: 3000 })
    jmriState.value.power = other
    powerByPrefix.value = new Map([['D', other], ['E', station]])
    const wrapper = mountWithUI(ThrottleCard, {
      props: { throttle: makeThrottle({ prefix: 'E', functions: { F0: { label: 'Headlight', lockable: false, value: false } } }) },
      global: { stubs: { LocomotiveHeader: LOCO_STUB } },
    })
    const speed = wrapper.find('.speed-segment')
    const headlight = wrapper.findAll('button').find(b => b.text().includes('Headlight'))!
    expect(speed.attributes('disabled') === undefined).toBe(enabled)
    expect(headlight.attributes('disabled') === undefined).toBe(enabled)
  })

  describe('PWM frequency buttons (DC locos)', () => {
    it('shows PWM section for address 30', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: { throttle: makeThrottle({ address: 30, isDc: true }) },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      expect(wrapper.text()).toContain('PWM Frequency')
      expect(wrapper.text()).toContain('Default')
      expect(wrapper.text()).toContain('High Freq')
      expect(wrapper.text()).toContain('Supersonic')
    })

    it('shows PWM section for address 31', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: { throttle: makeThrottle({ address: 31, isDc: true }) },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      expect(wrapper.text()).toContain('PWM Frequency')
    })

    it('shows PWM section for address 32', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: { throttle: makeThrottle({ address: 32, isDc: true }) },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      expect(wrapper.text()).toContain('PWM Frequency')
    })

    it('does not show PWM section for a standard loco address', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: { throttle: makeThrottle({ address: 3 }) },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      expect(wrapper.text()).not.toContain('PWM Frequency')
    })

    it('suppresses standard function buttons for DC locos', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: {
          throttle: makeThrottle({
            address: 32,
            isDc: true,
            functions: { F0: { label: 'Headlight', value: true, lockable: false } },
          }),
        },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      expect(wrapper.text()).not.toContain('Headlight')
      expect(wrapper.text()).toContain('PWM Frequency')
    })

    it('highlights the active PWM button when F29 is on', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: {
          throttle: makeThrottle({
            address: 32,
            isDc: true,
            functions: { F29: { label: 'Default', value: true, lockable: false } },
          }),
        },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      const buttons = wrapper.findAll('button')
      const defaultBtn = buttons.find(b => b.text().includes('Default'))
      expect(defaultBtn?.attributes('color')).toBe('info')
    })

    it('highlights the active PWM button when F31 is on', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: {
          throttle: makeThrottle({
            address: 32,
            isDc: true,
            functions: { F31: { label: 'Supersonic', value: true, lockable: false } },
          }),
        },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      const buttons = wrapper.findAll('button')
      const supersonicBtn = buttons.find(b => b.text().includes('Supersonic'))
      expect(supersonicBtn?.attributes('color')).toBe('info')
    })

    it('no PWM button is highlighted when none are active', async () => {
      await connectMockJmri()
      const wrapper = mountWithUI(ThrottleCard, {
        props: { throttle: makeThrottle({ address: 32, isDc: true, functions: {} }) },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
      const buttons = wrapper.findAll('button')
      const pwmButtons = buttons.filter(b =>
        b.text().includes('Default') || b.text().includes('High Freq') || b.text().includes('Supersonic')
      )
      pwmButtons.forEach(b => expect(b.attributes('color')).not.toBe('info'))
    })
  })

  describe('DC PWM guard', () => {
    const mountDc = async (over: Partial<Throttle>) => {
      await connectMockJmri()
      useJmri().jmriState.value.power = PowerState.ON
      return mountWithUI(ThrottleCard, {
        props: { throttle: makeThrottle({ address: 30, isDc: true, ...over }) },
        global: { stubs: { LocomotiveHeader: LOCO_STUB } },
      })
    }
    const speedSegments = (w: ReturnType<typeof mountWithUI>) => w.findAll('.speed-segment')

    it('shows the DC mode note with the cab address', async () => {
      const wrapper = await mountDc({ functions: { F31: { label: '', value: true, lockable: false } } })
      expect(wrapper.find('[data-testid="dc-note"]').text()).toContain('cab 30')
    })

    it('locks speed and direction while the PWM function is unconfirmed, but not E-stop', async () => {
      const wrapper = await mountDc({ functions: {} })
      expect(wrapper.find('[data-testid="dc-pending"]').exists()).toBe(true)
      speedSegments(wrapper).forEach(b => expect(b.attributes('disabled')).toBeDefined())
      const estop = wrapper.findAll('button').find(b => b.text().includes('E-Stop'))
      expect(estop?.attributes('disabled')).toBeUndefined()
    })

    it('offers Retry when the PWM function was not confirmed', async () => {
      const wrapper = await mountDc({ functions: {}, dcFailed: true })
      expect(wrapper.find('[data-testid="dc-failed"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="dc-retry"]').exists()).toBe(true)
      speedSegments(wrapper).forEach(b => expect(b.attributes('disabled')).toBeDefined())
    })

    it('unlocks the controls once a PWM function is on', async () => {
      const wrapper = await mountDc({ functions: { F31: { label: '', value: true, lockable: false } } })
      expect(wrapper.find('[data-testid="dc-pending"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="dc-failed"]').exists()).toBe(false)
      speedSegments(wrapper).forEach(b => expect(b.attributes('disabled')).toBeUndefined())
    })
  })
})
