import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountWithUI } from '@/__tests__/test-utils'
import ConnectionSetup from '@/components/ConnectionSetup.vue'
import { useConfig } from '@/core/useConfig'

// The Docker banner fetch must not hit the network
const noServerFile = () => vi.fn().mockResolvedValue({ ok: false })

const board = (wrapper: ReturnType<typeof mountWithUI>) =>
  wrapper.findAll('button').find(b => b.text().includes('All Aboard'))!

describe('ConnectionSetup', () => {
  beforeEach(() => {
    useConfig().reset()
    window.history.replaceState({}, '', '/')
    global.fetch = noServerFile()
  })

  afterEach(() => {
    useConfig().reset()
  })

  it('renders the YardBird heading', () => {
    expect(mountWithUI(ConnectionSetup).text()).toContain('YardBird')
  })

  it('disables All Aboard until a host is entered', async () => {
    const wrapper = mountWithUI(ConnectionSetup)
    expect(board(wrapper).attributes('disabled')).toBeDefined()
    await wrapper.find('[data-testid="setup-host"]').setValue('raspi-jmri.local')
    expect(board(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('starts with the saved host and port', () => {
    useConfig().update({ jmri: { host: 'raspi-jmri.local', port: 12081 } })
    const wrapper = mountWithUI(ConnectionSetup)
    expect((wrapper.find('[data-testid="setup-host"]').element as HTMLInputElement).value).toBe('raspi-jmri.local')
    expect((wrapper.find('[data-testid="setup-port"]').element as HTMLInputElement).value).toBe('12081')
  })

  it('saves the form and emits connect on All Aboard', async () => {
    const wrapper = mountWithUI(ConnectionSetup)
    await wrapper.find('[data-testid="setup-host"]').setValue('  layout.local ')
    await wrapper.find('[data-testid="setup-port"]').setValue('9000')
    await board(wrapper).trigger('click')
    expect(useConfig().jmri.value).toEqual({ host: 'layout.local', port: 9000 })
    expect(wrapper.emitted('connect')).toHaveLength(1)
  })

  it('falls back to the default port for a bad port', async () => {
    const wrapper = mountWithUI(ConnectionSetup)
    await wrapper.find('[data-testid="setup-host"]').setValue('layout.local')
    await wrapper.find('[data-testid="setup-port"]').setValue('0')
    await board(wrapper).trigger('click')
    expect(useConfig().jmri.value.port).toBe(12080)
  })

  it('shows mock mode and needs no host with ?mock', () => {
    window.history.replaceState({}, '', '/?mock')
    const wrapper = mountWithUI(ConnectionSetup)
    expect(wrapper.text()).toContain('Mock mode')
    expect(wrapper.find('[data-testid="setup-host"]').exists()).toBe(false)
    expect(board(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('offers a server config only when it has a real host', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => 'jmri:\n  host: docker-jmri.local\n  port: 12080\n' })
    const wrapper = mountWithUI(ConnectionSetup)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Server config found'))
    expect(wrapper.text()).toContain('docker-jmri.local')
  })

  it('does not offer the blank template', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => "jmri:\n  host: ''\n  port: 12080\n" })
    const wrapper = mountWithUI(ConnectionSetup)
    await new Promise(r => setTimeout(r, 20))
    expect(wrapper.text()).not.toContain('Server config found')
  })

  it('does not look for a server config once configured', async () => {
    useConfig().update({ jmri: { host: 'raspi-jmri.local', port: 12080 } })
    mountWithUI(ConnectionSetup)
    await new Promise(r => setTimeout(r, 20))
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('imports a server config into the store and the form', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, text: async () => 'jmri:\n  host: docker-jmri.local\n  port: 12082\n' })
    const wrapper = mountWithUI(ConnectionSetup)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Server config found'))
    await wrapper.findAll('button').find(b => b.text() === 'Import')!.trigger('click')
    expect(useConfig().jmri.value).toEqual({ host: 'docker-jmri.local', port: 12082 })
    expect((wrapper.find('[data-testid="setup-host"]').element as HTMLInputElement).value).toBe('docker-jmri.local')
  })

  it('shows the error passed in by the parent', async () => {
    const wrapper = mountWithUI(ConnectionSetup)
    ;(wrapper.vm as unknown as { setError: (m: string) => void }).setError('Connection timeout')
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('Connection timeout')
  })
})
