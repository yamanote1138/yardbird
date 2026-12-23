import { describe, it, expect } from 'vitest'
import { importConfigText, exportConfigText } from '@/core/configFile'
import type { Config } from '@/core/types'

const config: Config = {
  jmri: { host: 'raspi-jmri.local', port: 12080 },
  homeAssistant: { url: 'http://ha.local:8123', token: 'secret-token', area: 'train_room' },
  hiddenStations: ['M'],
  tabs: [{
    id: 't1', name: 'Main', icon: 'i-mdi-train',
    widgets: [{ id: 'w1', type: 'jmri-power', grid: { x: 0, y: 0, w: 2, h: 1 }, config: { label: 'DCC', prefix: 'D' } }],
  }],
}

describe('configFile', () => {
  it('round-trips a config through export and import', () => {
    const { config: back, warnings } = importConfigText(exportConfigText(config, { includeToken: true }))
    expect(warnings).toEqual([])
    expect(back).toEqual(config)
  })

  it('leaves the Home Assistant token out of the export by default', () => {
    const text = exportConfigText(config)
    expect(text).not.toContain('secret-token')
    expect(importConfigText(text).config?.homeAssistant).toEqual({ url: 'http://ha.local:8123', token: '', area: 'train_room' })
  })

  it('includes the token when asked', () => {
    expect(exportConfigText(config, { includeToken: true })).toContain('secret-token')
  })

  it('does not change the config it exports', () => {
    exportConfigText(config)
    expect(config.homeAssistant?.token).toBe('secret-token')
  })

  it('reads JSON too, since JSON is YAML', () => {
    const { config: parsed } = importConfigText(JSON.stringify(config))
    expect(parsed?.jmri.host).toBe('raspi-jmri.local')
  })

  it('reports a YAML syntax error without throwing', () => {
    const { config: parsed, warnings } = importConfigText('jmri: [unclosed')
    expect(parsed).toBeNull()
    expect(warnings[0]).toContain('YAML')
  })

  it('rejects a file that is not a mapping', () => {
    expect(importConfigText('- just\n- a list').config).toBeNull()
    expect(importConfigText('').config).toBeNull()
  })

  it('passes validation warnings through', () => {
    const { warnings } = importConfigText('jmri:\n  host: h\ntabs:\n  - id: t\n    widgets:\n      - type: nope\n')
    expect(warnings.join(' ')).toContain('nope')
  })
})
