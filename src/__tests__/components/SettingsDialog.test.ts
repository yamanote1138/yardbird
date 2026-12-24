import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mountWithUI, connectMockJmri } from '@/__tests__/test-utils'
import SettingsDialog from '@/components/SettingsDialog.vue'
import { useConfig } from '@/core/useConfig'
import { useJmri } from '@/plugins/jmri'
import { downloadConfig } from '@/core/configFile'

vi.mock('@/core/configFile', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/core/configFile')>()
  return { ...mod, downloadConfig: vi.fn() }
})

const mountOpen = () => mountWithUI(SettingsDialog, { props: { open: true } })
const button = (w: ReturnType<typeof mountOpen>, label: string) =>
  w.findAll('button').find(b => b.text() === label)!

async function chooseFile(w: ReturnType<typeof mountOpen>, text: string) {
  const input = w.find('input[type="file"]')
  const file = new File([text], 'yardbird.yaml', { type: 'text/yaml' })
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await vi.waitFor(() => expect(w.find('[data-testid="import-preview"]').exists()).toBe(true))
}

describe('SettingsDialog', () => {
  beforeEach(() => {
    useConfig().reset()
    useConfig().update({ jmri: { host: 'raspi-jmri.local', port: 12080 } })
    vi.mocked(downloadConfig).mockClear()
  })

  afterEach(async () => {
    useJmri().disconnect()
    useConfig().reset()
    await new Promise(r => setTimeout(r, 50))
  })

  it('shows nothing while closed', () => {
    const wrapper = mountWithUI(SettingsDialog, { props: { open: false } })
    expect(wrapper.text()).not.toContain('JMRI')
  })

  it('loads the saved connection into the form', () => {
    const wrapper = mountOpen()
    const inputs = wrapper.findAll('input').map(i => (i.element as HTMLInputElement).value)
    expect(inputs).toContain('raspi-jmri.local')
    expect(inputs).toContain('12080')
  })

  describe('saving', () => {
    it('saves the connection and asks for a reload', async () => {
      const wrapper = mountOpen()
      const host = wrapper.findAll('input').find(i => (i.element as HTMLInputElement).value === 'raspi-jmri.local')!
      await host.setValue('other.local')
      await wrapper.find('[data-testid="settings-save"]').trigger('click')
      expect(useConfig().jmri.value.host).toBe('other.local')
      expect(wrapper.text()).toContain('Reload to use the new connection')
      expect(wrapper.emitted('changed')).toBeTruthy()
    })

    it('does not ask for a reload when only debug changed', async () => {
      const wrapper = mountOpen()
      const debug = wrapper.findAll('input[type="checkbox"]').at(-1)!
      await debug.setValue(true)
      await wrapper.find('[data-testid="settings-save"]').trigger('click')
      expect(useConfig().debug.value).toBe(true)
      expect(wrapper.text()).not.toContain('Reload to use')
    })

    it('turns Home Assistant on with a url and off when it is blank', async () => {
      const wrapper = mountOpen()
      const ha = wrapper.findAll('input').find(i => (i.element as HTMLInputElement).placeholder.includes('homeassistant'))!
      await ha.setValue('http://ha.local:8123')
      await wrapper.find('[data-testid="settings-save"]').trigger('click')
      expect(useConfig().homeAssistant.value?.url).toBe('http://ha.local:8123')

      await ha.setValue('')
      await wrapper.find('[data-testid="settings-save"]').trigger('click')
      expect(useConfig().homeAssistant.value).toBeUndefined()
    })

    it('falls back to the default port for a bad one', async () => {
      const wrapper = mountOpen()
      const port = wrapper.findAll('input').find(i => (i.element as HTMLInputElement).value === '12080')!
      await port.setValue('abc')
      await wrapper.find('[data-testid="settings-save"]').trigger('click')
      expect(useConfig().jmri.value.port).toBe(12080)
    })
  })

  describe('command stations', () => {
    it('says none are found before connecting', () => {
      expect(mountOpen().text()).toContain('None found yet')
    })

    it('lists the stations JMRI reports and hides one on uncheck', async () => {
      await connectMockJmri()
      await vi.waitFor(() => expect(useJmri().discoveredStations.value.length).toBeGreaterThan(0), { timeout: 3000 })
      const wrapper = mountOpen()
      expect(wrapper.text()).toContain('DCC-EX')
      const box = wrapper.find('[data-testid="station-D"]')
      expect((box.element as HTMLInputElement).checked).toBe(true)
      await box.setValue(false)
      expect(useConfig().hiddenStations.value).toEqual(['D'])
      await box.setValue(true)
      expect(useConfig().hiddenStations.value).toEqual([])
    })
  })

  describe('layout file', () => {
    it('exports without the token by default', async () => {
      const wrapper = mountOpen()
      await wrapper.find('[data-testid="settings-export"]').trigger('click')
      expect(downloadConfig).toHaveBeenCalledWith(expect.objectContaining({ jmri: expect.any(Object) }), { includeToken: false })
    })

    it('can include the token when Home Assistant is set up', async () => {
      useConfig().update({ homeAssistant: { url: 'http://ha', token: 't', area: 'a' } })
      const wrapper = mountOpen()
      const include = wrapper.findAll('input[type="checkbox"]').find(c => c.element.parentElement?.textContent?.includes('token'))!
      await include.setValue(true)
      await wrapper.find('[data-testid="settings-export"]').trigger('click')
      expect(downloadConfig).toHaveBeenCalledWith(expect.anything(), { includeToken: true })
    })

    it('previews an import, then replaces the config when confirmed', async () => {
      const wrapper = mountOpen()
      await chooseFile(wrapper, "jmri:\n  host: new.local\n  port: 12080\ntabs:\n  - id: t1\n    name: Yard\n    icon: i-mdi-map\n    widgets: []\n")
      expect(wrapper.find('[data-testid="import-preview"]').text()).toContain('1 tab(s)')
      expect(useConfig().jmri.value.host).toBe('raspi-jmri.local')
      await wrapper.find('[data-testid="import-confirm"]').trigger('click')
      expect(useConfig().jmri.value.host).toBe('new.local')
      expect(useConfig().tabs.value[0].name).toBe('Yard')
    })

    it('shows the problem and offers no import for an unreadable file', async () => {
      const wrapper = mountOpen()
      await chooseFile(wrapper, 'jmri: [unclosed')
      expect(wrapper.find('[data-testid="import-preview"]').text()).toContain('YAML')
      expect(wrapper.find('[data-testid="import-confirm"]').exists()).toBe(false)
    })

    it('lists what an import repaired', async () => {
      const wrapper = mountOpen()
      await chooseFile(wrapper, 'jmri:\n  host: h\ntabs:\n  - id: t\n    name: T\n    widgets:\n      - type: nope\n')
      expect(wrapper.find('[data-testid="import-preview"]').text()).toContain('nope')
    })

    it('resets only after confirmation', async () => {
      const wrapper = mountOpen()
      await button(wrapper, 'Reset').trigger('click')
      expect(useConfig().configured.value).toBe(true)
      await wrapper.find('[data-testid="reset-confirm"]').trigger('click')
      expect(useConfig().configured.value).toBe(false)
    })
  })
})
