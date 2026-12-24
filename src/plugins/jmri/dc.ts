import type { RosterEntry, Throttle } from '@/types/jmri'

// A DC "loco" is a cab slot: a DCC-EX track in DC mode driven through a cab address.
// DC motors must run a supersonic PWM frequency or they whine, so a DC throttle only
// moves once one of the PWM functions is confirmed on.

// Roster group that marks cab slots as DC. Configurable in Settings.
export const DEFAULT_DC_GROUP = 'dc'

// Cab addresses treated as DC when the roster does not say (tracks A-D).
export const DC_FALLBACK_ADDRESSES: readonly number[] = [30, 31, 32, 33]

// PWM frequency functions on DCC-EX DC cabs, and the one sent on acquire.
export const PWM_FUNCTIONS = [29, 30, 31] as const
export const DEFAULT_PWM_FUNCTION = 31

// How long to wait for JMRI to echo the PWM function before calling it failed.
export const PWM_CONFIRM_TIMEOUT_MS = 2000

export function isDcEntry(
  entry: Pick<RosterEntry, 'address' | 'groups'>,
  group: string = DEFAULT_DC_GROUP,
): boolean {
  const name = group.trim().toLowerCase()
  if (name && entry.groups?.some(g => g.toLowerCase() === name)) return true
  return DC_FALLBACK_ADDRESSES.includes(entry.address)
}

export function hasPwmOn(throttle: Pick<Throttle, 'functions'>): boolean {
  return PWM_FUNCTIONS.some(fn => throttle.functions[`F${fn}`]?.value === true)
}

export type DcStatus = 'none' | 'pending' | 'ready' | 'failed'

// 'none' for a normal loco. A DC throttle is ready once a PWM function is confirmed on.
export function dcStatus(throttle: Pick<Throttle, 'isDc' | 'dcFailed' | 'functions'>): DcStatus {
  if (!throttle.isDc) return 'none'
  if (hasPwmOn(throttle)) return 'ready'
  return throttle.dcFailed ? 'failed' : 'pending'
}
