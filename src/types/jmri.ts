import type { PowerState } from 'jmri-client'
import { TurnoutState, LightState, SensorState, RouteState } from 'jmri-client'

// Re-export for use in components
export { TurnoutState, LightState, SensorState, RouteState }

// JMRI's throttle direction is a boolean: true is forward
export const Direction = { FORWARD: true, REVERSE: false } as const
export type Direction = boolean

export interface RosterEntry {
  address: number;
  name: string;
  road: string;
  number: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  functionKeys?: Record<string, string>; // e.g., { "F0": "Headlight", "F1": "Bell" }
  groups?: string[]; // JMRI roster groups the entry belongs to
}

export interface Throttle extends RosterEntry {
  speed: number;
  direction: Direction;
  directionVerified: boolean; // True if direction has been confirmed by JMRI
  functions: Record<string, ThrottleFunction>;
  acquiredAt: number; // Timestamp when throttle was acquired
  prefix?: string; // Command station connection prefix (empty string = default)
  isDc?: boolean; // DC cab slot: moves only once a PWM function is confirmed on
  dcFailed?: boolean; // The PWM function was not confirmed in time
}

export interface ThrottleFunction {
  label: string;
  lockable: boolean;
  value: boolean;
}

export interface TurnoutData {
  name: string;           // System name: LT1, IT42, etc.
  userName?: string;      // User-friendly name
  state: TurnoutState;    // Current state
  inverted?: boolean;     // Whether turnout logic is inverted
  comment?: string;       // User comment
}

export interface LightData {
  name: string;           // System name: LL1, IL42, etc.
  userName?: string;      // User-friendly name
  comment?: string;       // User comment
  state: LightState;      // Current state
}

export interface SensorData {
  name: string;           // System name: IS1, MS02.01...;02.01..., etc.
  userName?: string;      // User-friendly name
  comment?: string;       // User comment
  state: SensorState;     // Current state
  lastChanged?: number;   // Epoch ms of the last change seen this session
  lastActive?: number;    // Epoch ms of the last time it went ACTIVE this session
}

export interface RouteData {
  name: string;           // System name: IO1, etc.
  userName?: string;      // User-friendly name
  comment?: string;       // User comment
  state: RouteState;      // Current state
}

export interface MemoryData {
  name: string;           // System name: IMCURRENTTIME, IMRATEFACTOR, etc.
  userName?: string;      // User-friendly name
  value: string | null;   // Text value; null when empty (objects are stored as JSON)
}

export interface JmriState {
  power: PowerState;
  roster: Map<number, RosterEntry>;
  throttles: Map<number, Throttle>;
  turnouts: Map<string, TurnoutData>;
  lights: Map<string, LightData>;
  sensors: Map<string, SensorData>;
  memories: Map<string, MemoryData>;
  routes: Map<string, RouteData>;
}
