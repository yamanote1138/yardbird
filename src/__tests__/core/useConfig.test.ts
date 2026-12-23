import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Config } from '@/core/types'

const STORAGE_KEY = 'yardbird:config'

const stored: Config = {
  jmri: { host: 'raspi-jmri.local', port: 12080 },
  tabs: [{
    id: 't1', name: 'Main', icon: 'i-mdi-train',
    widgets: [{ id: 'w1', type: 'jmri-light', grid: { x: 0, y: 0, w: 2, h: 1 }, config: { name: 'IL1' } }],
  }],
}

// The store loads once when the module is imported, so each test imports it fresh
async function freshConfig() {
  vi.resetModules()
  const mod = await import('@/core/useConfig')
  return { cfg: mod.useConfig(), isMockMode: mod.isMockMode }
}

describe('useConfig', () => {
  beforeEach(() => {
    localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  describe('loading', () => {
    it('starts empty and not configured when nothing is stored', async () => {
      const { cfg } = await freshConfig()
      expect(cfg.config.value).toEqual({ jmri: { host: '', port: 12080 }, tabs: [] })
      expect(cfg.configured.value).toBe(false)
    })

    it('loads a stored config', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      const { cfg } = await freshConfig()
      expect(cfg.jmri.value.host).toBe('raspi-jmri.local')
      expect(cfg.tabs.value).toHaveLength(1)
      expect(cfg.configured.value).toBe(true)
    })

    it('falls back to empty on invalid JSON', async () => {
      localStorage.setItem(STORAGE_KEY, '{not json')
      const { cfg } = await freshConfig()
      expect(cfg.configured.value).toBe(false)
      expect(cfg.tabs.value).toEqual([])
    })

    it('repairs a stored config with a bad widget instead of rejecting it', async () => {
      const bad = { ...stored, tabs: [{ ...stored.tabs[0], widgets: [...stored.tabs[0].widgets, { id: 'x', type: 'gone' }] }] }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bad))
      const { cfg } = await freshConfig()
      expect(cfg.tabs.value[0].widgets.map(w => w.id)).toEqual(['w1'])
    })

    it('does not read the old stored shape', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, connections: { jmri: { host: 'old', port: 1 } }, tabs: [] }))
      const { cfg } = await freshConfig()
      expect(cfg.configured.value).toBe(false)
    })
  })

  describe('mock mode', () => {
    it('is off by default and on with ?mock', async () => {
      expect((await freshConfig()).isMockMode()).toBe(false)
      window.history.replaceState({}, '', '/?mock')
      expect((await freshConfig()).isMockMode()).toBe(true)
    })

    it('counts as configured without a host', async () => {
      window.history.replaceState({}, '', '/?mock')
      const { cfg } = await freshConfig()
      expect(cfg.configured.value).toBe(true)
    })
  })

  describe('update', () => {
    it('merges the patch and persists it', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      const { cfg } = await freshConfig()
      cfg.update({ jmri: { host: 'other.local', port: 9000 }, debug: true })
      expect(cfg.jmri.value.host).toBe('other.local')
      expect(cfg.debug.value).toBe(true)
      expect(cfg.tabs.value).toHaveLength(1)
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).jmri.port).toBe(9000)
    })

    it('works on a fresh install', async () => {
      const { cfg } = await freshConfig()
      cfg.update({ jmri: { host: 'first.local', port: 12080 } })
      expect(cfg.configured.value).toBe(true)
    })

    it('removes Home Assistant when set to undefined', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, homeAssistant: { url: 'http://ha', token: 't', area: 'a' } }))
      const { cfg } = await freshConfig()
      cfg.update({ homeAssistant: undefined })
      expect(cfg.homeAssistant.value).toBeUndefined()
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).homeAssistant).toBeUndefined()
    })
  })

  describe('tabs and widgets', () => {
    it('saveTabs replaces the tabs', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      const { cfg } = await freshConfig()
      cfg.saveTabs([])
      expect(cfg.tabs.value).toEqual([])
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).tabs).toEqual([])
    })

    it('updateWidgetConfig changes only that widget', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      const { cfg } = await freshConfig()
      cfg.updateWidgetConfig('w1', { name: 'IL2' })
      expect(cfg.tabs.value[0].widgets[0].config).toEqual({ name: 'IL2' })
      cfg.updateWidgetConfig('missing', { name: 'x' })
      expect(cfg.tabs.value[0].widgets[0].config).toEqual({ name: 'IL2' })
    })
  })

  describe('replace', () => {
    it('swaps in the new config and persists it', async () => {
      const { cfg } = await freshConfig()
      cfg.replace(stored)
      expect(cfg.configured.value).toBe(true)
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).jmri.host).toBe('raspi-jmri.local')
    })

    it('keeps the stored Home Assistant token when the import has none for the same url', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, homeAssistant: { url: 'http://ha', token: 'keep-me', area: 'a' } }))
      const { cfg } = await freshConfig()
      cfg.replace({ ...stored, homeAssistant: { url: 'http://ha', token: '', area: 'b' } })
      expect(cfg.homeAssistant.value).toEqual({ url: 'http://ha', token: 'keep-me', area: 'b' })
    })

    it('does not carry the token over to a different Home Assistant', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, homeAssistant: { url: 'http://ha', token: 'keep-me', area: 'a' } }))
      const { cfg } = await freshConfig()
      cfg.replace({ ...stored, homeAssistant: { url: 'http://other', token: '', area: 'a' } })
      expect(cfg.homeAssistant.value?.token).toBe('')
    })
  })

  describe('reset', () => {
    it('clears storage and returns to an unconfigured state', async () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
      const { cfg } = await freshConfig()
      cfg.reset()
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
      expect(cfg.configured.value).toBe(false)
      expect(cfg.tabs.value).toEqual([])
    })
  })

  it('exposes hidden stations as an empty list by default', async () => {
    const { cfg } = await freshConfig()
    expect(cfg.hiddenStations.value).toEqual([])
  })
})
