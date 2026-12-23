import { describe, it, expect, afterEach, vi } from 'vitest'
import { mountWithUI, connectMockJmri } from '@/__tests__/test-utils'
import MemoryWidget from '@/plugins/jmri/components/MemoryWidget.vue'
import { useJmri } from '@/plugins/jmri'

describe('MemoryWidget', () => {
  afterEach(async () => {
    useJmri().disconnect()
    await new Promise(r => setTimeout(r, 50))
  })

  it('says so when the memory is absent', () => {
    const wrapper = mountWithUI(MemoryWidget, { props: { name: 'IMNOPE' } })
    expect(wrapper.find('[data-testid="memory-value"]').text()).toBe('Memory not found: IMNOPE')
  })

  it('shows the label and current value', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.memories.set('IM1', { name: 'IM1', value: 'Running' })
    const wrapper = mountWithUI(MemoryWidget, { props: { name: 'IM1', label: 'Show' } })
    expect(wrapper.text()).toContain('Show')
    expect(wrapper.find('[data-testid="memory-value"]').text()).toBe('Running')
  })

  it('shows Empty for a null value', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.memories.set('IM1', { name: 'IM1', value: null })
    const wrapper = mountWithUI(MemoryWidget, { props: { name: 'IM1' } })
    expect(wrapper.find('[data-testid="memory-value"]').text()).toBe('Empty')
  })

  it('renders a button per command and writes the value on click', async () => {
    const { jmriState, memories } = await connectMockJmri()
    await vi.waitFor(() => expect(memories.value.length).toBeGreaterThan(0), { timeout: 3000 })
    const wrapper = mountWithUI(MemoryWidget, { props: { name: 'IMSHOWCOMMAND', commands: 'start, stop' } })
    expect(wrapper.find('[data-testid="memory-command-start"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="memory-command-stop"]').exists()).toBe(true)
    await wrapper.find('[data-testid="memory-command-start"]').trigger('click')
    await vi.waitFor(() => {
      expect(jmriState.value.memories.get('IMSHOWCOMMAND')?.value).toBe('start')
    }, { timeout: 3000 })
  })

  it('shows no buttons without commands', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.memories.set('IM1', { name: 'IM1', value: 'x' })
    const wrapper = mountWithUI(MemoryWidget, { props: { name: 'IM1' } })
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
