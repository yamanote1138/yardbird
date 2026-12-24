import { describe, it, expect } from 'vitest'
import { isDcEntry, dcStatus, hasPwmOn, DEFAULT_DC_GROUP } from '@/plugins/jmri/dc'

const fn = (value: boolean) => ({ label: '', lockable: false, value })

describe('isDcEntry', () => {
  it('matches a roster entry in the dc group, case-insensitively', () => {
    expect(isDcEntry({ address: 99, groups: ['DC'] })).toBe(true)
    expect(isDcEntry({ address: 99, groups: ['trams', 'dc'] })).toBe(true)
  })

  it('uses a configured group name', () => {
    expect(isDcEntry({ address: 99, groups: ['cabs'] }, 'cabs')).toBe(true)
    expect(isDcEntry({ address: 99, groups: ['dc'] }, 'cabs')).toBe(false)
  })

  it('falls back to cab addresses 30-33 when the roster does not say', () => {
    for (const address of [30, 31, 32, 33]) expect(isDcEntry({ address })).toBe(true)
    expect(isDcEntry({ address: 34 })).toBe(false)
    expect(isDcEntry({ address: 3, groups: [] })).toBe(false)
  })

  it('has dc as the default group name', () => {
    expect(DEFAULT_DC_GROUP).toBe('dc')
  })
})

describe('dcStatus', () => {
  it('is none for a normal loco', () => {
    expect(dcStatus({ functions: { F31: fn(true) } })).toBe('none')
  })

  it('is pending until a PWM function is confirmed on', () => {
    expect(dcStatus({ isDc: true, functions: {} })).toBe('pending')
    expect(dcStatus({ isDc: true, functions: { F31: fn(false) } })).toBe('pending')
  })

  it('is ready once any of F29, F30 or F31 is on', () => {
    for (const key of ['F29', 'F30', 'F31']) {
      expect(dcStatus({ isDc: true, functions: { [key]: fn(true) } })).toBe('ready')
    }
    expect(hasPwmOn({ functions: { F28: fn(true) } })).toBe(false)
  })

  it('is failed when confirmation timed out and no PWM function is on', () => {
    expect(dcStatus({ isDc: true, dcFailed: true, functions: {} })).toBe('failed')
    expect(dcStatus({ isDc: true, dcFailed: true, functions: { F31: fn(true) } })).toBe('ready')
  })
})
