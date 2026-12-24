import { describe, it, expect } from 'vitest'
import { parseConfig, emptyConfig, DEFAULT_PORT } from '@/core/parseConfig'

const widget = (over: Record<string, unknown> = {}) => ({
  id: 'w1', type: 'jmri-light', grid: { x: 0, y: 0, w: 2, h: 1 }, config: { name: 'IL1' }, ...over,
})
const tab = (over: Record<string, unknown> = {}) => ({
  id: 't1', name: 'Main', icon: 'i-mdi-train', widgets: [widget()], ...over,
})

describe('parseConfig', () => {
  it('rejects anything that is not an object', () => {
    for (const bad of [null, undefined, 'x', 42, [], true]) {
      const { config, warnings } = parseConfig(bad)
      expect(config).toBeNull()
      expect(warnings.length).toBeGreaterThan(0)
    }
  })

  it('accepts a full valid config unchanged', () => {
    const input = {
      debug: true,
      jmri: { host: 'raspi-jmri.local', port: 12080, secure: true },
      homeAssistant: { url: 'http://ha.local:8123', token: 'abc', area: 'train_room' },
      hiddenStations: ['M'],
      tabs: [tab()],
    }
    const { config, warnings } = parseConfig(input)
    expect(warnings).toEqual([])
    expect(config).toEqual(input)
  })

  it('treats a missing jmri section as not set up, with a warning', () => {
    const { config, warnings } = parseConfig({ tabs: [] })
    expect(config?.jmri).toEqual({ host: '', port: DEFAULT_PORT })
    expect(warnings.join(' ')).toContain('JMRI host')
  })

  it('keeps an empty host, which means not set up yet', () => {
    expect(parseConfig({ jmri: { host: '', port: 12080 } }).config?.jmri.host).toBe('')
  })

  it('replaces an invalid port with the default and says so', () => {
    const { config, warnings } = parseConfig({ jmri: { host: 'h', port: 99999 } })
    expect(config?.jmri.port).toBe(DEFAULT_PORT)
    expect(warnings.join(' ')).toContain('port')
  })

  it('drops Home Assistant without a url', () => {
    const { config, warnings } = parseConfig({ jmri: { host: 'h' }, homeAssistant: { token: 'x' } })
    expect(config?.homeAssistant).toBeUndefined()
    expect(warnings.join(' ')).toContain('Home Assistant')
  })

  it('ignores fields it does not know', () => {
    const { config } = parseConfig({ jmri: { host: 'h', mock: true }, version: 1, connections: {}, extra: 1 })
    expect(config).toEqual({ jmri: { host: 'h', port: DEFAULT_PORT }, tabs: [] })
  })

  describe('widgets', () => {
    it('removes a widget of an unknown type and says so', () => {
      const { config, warnings } = parseConfig({
        jmri: { host: 'h' },
        tabs: [tab({ widgets: [widget(), widget({ id: 'w2', type: 'jmri-teleporter' })] })],
      })
      expect(config?.tabs[0].widgets.map(w => w.id)).toEqual(['w1'])
      expect(warnings.join(' ')).toContain('jmri-teleporter')
    })

    it('repairs a bad grid: minimums, whole numbers and the 12-column edge', () => {
      const { config } = parseConfig({
        jmri: { host: 'h' },
        tabs: [tab({ widgets: [widget({ grid: { x: 11, y: -3, w: 4.4, h: 0 } })] })],
      })
      expect(config?.tabs[0].widgets[0].grid).toEqual({ x: 8, y: 0, w: 4, h: 1 })
    })

    it('gives a missing grid a default size', () => {
      const { config } = parseConfig({ jmri: { host: 'h' }, tabs: [tab({ widgets: [widget({ grid: undefined })] })] })
      expect(config?.tabs[0].widgets[0].grid).toEqual({ x: 0, y: 0, w: 2, h: 1 })
    })

    it('replaces a duplicate widget id, even across tabs', () => {
      const { config, warnings } = parseConfig({
        jmri: { host: 'h' },
        tabs: [tab(), tab({ id: 't2', widgets: [widget()] })],
      })
      const ids = config!.tabs.flatMap(t => t.widgets.map(w => w.id))
      expect(new Set(ids).size).toBe(2)
      expect(warnings.join(' ')).toContain('duplicate widget id')
    })

    it('defaults a missing widget config to an empty object', () => {
      const { config } = parseConfig({ jmri: { host: 'h' }, tabs: [tab({ widgets: [widget({ config: undefined })] })] })
      expect(config?.tabs[0].widgets[0].config).toEqual({})
    })
  })

  describe('tabs', () => {
    it('fills in a missing name and icon', () => {
      const { config } = parseConfig({ jmri: { host: 'h' }, tabs: [{ id: 't1', widgets: [] }] })
      expect(config?.tabs[0]).toMatchObject({ name: 'Tab 1', icon: 'i-mdi-view-grid' })
    })

    it('replaces a missing or duplicate tab id', () => {
      const { config } = parseConfig({ jmri: { host: 'h' }, tabs: [tab(), tab({ widgets: [] }), { name: 'x' }] })
      expect(new Set(config!.tabs.map(t => t.id)).size).toBe(3)
    })

    it('drops entries that are not objects', () => {
      const { config, warnings } = parseConfig({ jmri: { host: 'h' }, tabs: [tab(), 'nope'] })
      expect(config?.tabs).toHaveLength(1)
      expect(warnings.join(' ')).toContain('Tab 2')
    })

    it('loads no tabs when tabs is not a list', () => {
      const { config, warnings } = parseConfig({ jmri: { host: 'h' }, tabs: {} })
      expect(config?.tabs).toEqual([])
      expect(warnings.join(' ')).toContain('tabs')
    })
  })
})

describe('emptyConfig', () => {
  it('is an unconfigured config with no tabs', () => {
    expect(emptyConfig()).toEqual({ jmri: { host: '', port: DEFAULT_PORT }, tabs: [] })
  })

  it('returns a fresh object each time', () => {
    expect(emptyConfig()).not.toBe(emptyConfig())
  })

  it('keeps a dcGroup name and drops a blank or non-string one', () => {
    expect(parseConfig({ jmri: { host: 'h' }, tabs: [], dcGroup: ' cabs ' }).config?.dcGroup).toBe('cabs')
    expect(parseConfig({ jmri: { host: 'h' }, tabs: [], dcGroup: '  ' }).config?.dcGroup).toBeUndefined()
    expect(parseConfig({ jmri: { host: 'h' }, tabs: [], dcGroup: 5 }).config?.dcGroup).toBeUndefined()
  })
})
