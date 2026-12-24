import { describe, it, expect, afterEach } from 'vitest'
import { mountWithUI, connectMockJmri } from '@/__tests__/test-utils'
import SensorWidget from '@/plugins/jmri/components/SensorWidget.vue'
import { useJmri } from '@/plugins/jmri'
import { SensorState } from '@/types/jmri'

describe('SensorWidget', () => {
  afterEach(async () => {
    useJmri().disconnect()
    await new Promise(r => setTimeout(r, 50))
  })

  it('shows "not found" message when sensor is absent', () => {
    const wrapper = mountWithUI(SensorWidget, { props: { name: 'IS99' } })
    expect(wrapper.text()).toContain('Sensor not found: IS99')
  })

  it('shows user name and Active state', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.sensors.set('IS1', {
      name: 'IS1', userName: 'Beam', state: SensorState.ACTIVE,
    })
    const wrapper = mountWithUI(SensorWidget, { props: { name: 'IS1' } })
    expect(wrapper.text()).toContain('Beam')
    expect(wrapper.find('[data-testid="sensor-status"]').text()).toBe('Active')
    expect(wrapper.find('[data-icon="i-mdi-radiobox-marked"]').exists()).toBe(true)
  })

  it('shows when an inactive sensor was last active', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.sensors.set('IS1', {
      name: 'IS1', state: SensorState.INACTIVE, lastActive: Date.now() - 5000,
    })
    const wrapper = mountWithUI(SensorWidget, { props: { name: 'IS1' } })
    expect(wrapper.find('[data-testid="sensor-status"]').text()).toMatch(/Inactive · last active \d+s ago/)
  })

  it('shows Unknown for an unknown state', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.sensors.set('IS1', { name: 'IS1', state: SensorState.UNKNOWN })
    const wrapper = mountWithUI(SensorWidget, { props: { name: 'IS1' } })
    expect(wrapper.find('[data-testid="sensor-status"]').text()).toBe('Unknown')
  })
})
