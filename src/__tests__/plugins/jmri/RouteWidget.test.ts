import { describe, it, expect, afterEach, vi } from 'vitest'
import { mountWithUI, connectMockJmri } from '@/__tests__/test-utils'
import RouteWidget from '@/plugins/jmri/components/RouteWidget.vue'
import { useJmri } from '@/plugins/jmri'
import { RouteState } from '@/types/jmri'

describe('RouteWidget', () => {
  afterEach(async () => {
    useJmri().disconnect()
    await new Promise(r => setTimeout(r, 50))
  })

  it('shows "not found" message when the route is absent', () => {
    const wrapper = mountWithUI(RouteWidget, { props: { name: 'IO99' } })
    expect(wrapper.text()).toContain('Route not found: IO99')
  })

  it('shows the route user name', async () => {
    await connectMockJmri()
    useJmri().jmriState.value.routes.set('IO1', { name: 'IO1', userName: 'Main to Yard', state: RouteState.INACTIVE })
    const wrapper = mountWithUI(RouteWidget, { props: { name: 'IO1' } })
    expect(wrapper.text()).toContain('Main to Yard')
  })

  it('activates the route on click', async () => {
    const { routes, activateRoute } = await connectMockJmri()
    await vi.waitFor(() => expect(routes.value.length).toBeGreaterThan(0), { timeout: 3000 })
    expect(typeof activateRoute).toBe('function')
    const wrapper = mountWithUI(RouteWidget, { props: { name: 'IORTE1' } })
    await wrapper.find('button').trigger('click')
    await vi.waitFor(() => {
      expect(useJmri().jmriState.value.routes.get('IORTE1')?.state).toBe(RouteState.ACTIVE)
    }, { timeout: 3000 })
  })
})
