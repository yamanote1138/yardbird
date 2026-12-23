import { describe, it, expect, afterEach } from 'vitest'
import { mountWithUI, connectMockJmri } from '@/__tests__/test-utils'
import ClockWidget from '@/plugins/jmri/components/ClockWidget.vue'
import { useJmri } from '@/plugins/jmri'

describe('ClockWidget', () => {
  afterEach(async () => {
    useJmri().disconnect()
    await new Promise(r => setTimeout(r, 50))
  })

  it('says so when the fast clock memories are absent', () => {
    const wrapper = mountWithUI(ClockWidget)
    expect(wrapper.text()).toContain('Fast clock not available')
  })

  it('shows the time and rate from the clock memories', async () => {
    await connectMockJmri()
    const { jmriState } = useJmri()
    jmriState.value.memories.set('IMCURRENTTIME', { name: 'IMCURRENTTIME', value: '9:05 AM' })
    jmriState.value.memories.set('IMRATEFACTOR', { name: 'IMRATEFACTOR', value: '4.0' })
    const wrapper = mountWithUI(ClockWidget)
    expect(wrapper.find('[data-testid="clock-time"]').text()).toBe('9:05 AM')
    expect(wrapper.find('[data-testid="clock-rate"]').text()).toBe('4:1')
  })

  it('shows the time alone when there is no rate memory', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.memories.set('IMCURRENTTIME', { name: 'IMCURRENTTIME', value: '12:00 PM' })
    const wrapper = mountWithUI(ClockWidget)
    expect(wrapper.find('[data-testid="clock-time"]').text()).toBe('12:00 PM')
    expect(wrapper.find('[data-testid="clock-rate"]').exists()).toBe(false)
  })
})
