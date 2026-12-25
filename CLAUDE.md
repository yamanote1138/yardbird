# YardBird - Project Guide

This file contains project conventions, architecture decisions, and development standards for maintaining consistency across Claude sessions.

## Project Overview

**YardBird** is a pure frontend SPA for model railroad control. The browser connects directly to JMRI via WebSocket — no backend server required. Connections are configured via the setup screen (manual entry or YAML import); layout config persists in `localStorage`.

### Tech Stack
- **Vue 3** with Composition API and TypeScript
- **Vite** for fast development and building
- **Nuxt UI 4** + **Tailwind CSS 4** for responsive UI components
- **Iconify** (Material Design Icons + Heroicons) for icons
- **jmri-client 6** for WebSocket-based JMRI communication (JMRI 5.19+; typed API, `watch*` subscriptions, connection prefix support, F0–F84)
- **js-yaml** for YAML import/export (`core/configFile.ts`)
- **gridstack 14** for drag-and-drop / resize dashboard grid (widget canvas; uses `mode: 'float'`, not the removed `float: true`)
- **vue-draggable-plus** (SortableJS) for tab reordering in edit mode
- **Node.js 24+** required

### Current Version
v9.0.1 — throttle controls follow their command station's power

## User Context & Preferences

**Train Enthusiasm**: The user is specifically interested in Japanese trains, particularly the Yamanote Line. When discussing trains in conversation or explanations, favour Japanese railway references. This is context for communication style only — do NOT add Japanese train references to code, documentation, or user-facing features.

## Architecture

### Pure Frontend SPA
- **No backend server** — browser communicates directly with JMRI via WebSocket
- **localStorage-first config** — `useConfig` is a pure localStorage manager; YAML is import/export only
- **Plugin system** — each integration lives in `src/plugins/<name>/` with an `index.ts` composable and `components/` directory
- **Mock mode** — run without hardware by opening the app with `?mock` in the address (not saved in the config)

### Project Structure
```
src/
├── core/
│   ├── types.ts          — Config (the one shape), WidgetInstance, WIDGET_TYPES, CommandStation
│   ├── parseConfig.ts    — parseConfig(): validate/repair any input into a Config, with warnings
│   ├── configFile.ts     — importConfigText / exportConfigText / downloadConfig (YAML, token left out by default)
│   └── useConfig.ts      — localStorage store: update, saveTabs, updateWidgetConfig, replace, reset, configured
│
├── composables/          — App-level singletons (not plugin-specific)
│   ├── useDisplayMode.ts — Detects fullscreen / installed-app mode
│   ├── useEditMode.ts    — Edit mode toggle (module-scope ref)
│   └── useWidgetConfig.ts — Widget config modal state (open/confirm/cancel)
│
├── widgets/              — Dashboard widget system
│   ├── registry.ts       — WidgetDefinition registry (type → component, size, plugin, config flag)
│   ├── WidgetFrame.vue   — Edit-mode wrapper (drag handle, ⚙ config, ✕ delete)
│   ├── WidgetPalette.vue — Slide-in sidebar listing draggable widget types (edit mode only)
│   ├── WidgetConfigModal.vue — Modal shell + per-type config sub-forms
│   ├── widgetContext.ts  — WIDGET_ID_KEY; WidgetFrame provides its widget id to the widget
│   ├── dragState.ts      — Widget type being dragged from the palette
│   └── config/
│       ├── ThrottleConfig.vue
│       ├── TurnoutConfig.vue
│       ├── LightConfig.vue
│       ├── SensorConfig.vue
│       ├── HaEntityConfig.vue
│       └── PowerConfig.vue
│
├── plugins/
│   ├── jmri/
│   │   ├── index.ts                — useJmri composable (singleton)
│   │   ├── speedRamp.ts            — createSpeedRamp: cancelable throttle ramping
│   │   ├── dc.ts                   — DC cab detection (isDcEntry) and PWM readiness (dcStatus)
│   │   ├── useRecentLocos.ts       — Last 5 acquired locos (localStorage yardbird:recentLocos)
│   │   └── components/
│   │       ├── ThrottleWidget.vue, ThrottleCard.vue
│   │       ├── TurnoutWidget.vue, LightWidget.vue, SensorWidget.vue, ClockWidget.vue, MemoryWidget.vue, RouteWidget.vue, PowerWidget.vue
│   │       └── RosterCard.vue, LocomotiveHeader.vue
│   └── homeassistant/
│       ├── index.ts                — useHomeAssistant composable (singleton)
│       └── components/
│           └── HaEntityWidget.vue
│
├── components/           — Shared UI (not plugin-specific)
│   ├── ConnectionSetup.vue   — Splash screen + connection management (add/edit JMRI, HA)
│   ├── TabCanvas.vue         — Gridstack-based grid canvas for a single tab's widgets
│   ├── TabManager.vue        — Edit-mode tab bar (add/rename/reorder/delete tabs)
│   └── HeaderButtons.vue     — Header button row: power, stop all, edit mode, info, exit
│
├── utils/
│   └── logger.ts         — setDebugMode(bool) controls debug output; called from App.vue
└── types/
    ├── jmri.ts
    └── homeAssistant.ts

public/
└── yardbird.yaml         — Factory-default layout and connection configuration
```

### Key Architectural Decisions

1. **jmri-client Browser Bundle**
   - CRITICAL: Vite aliases `jmri-client` → `node_modules/jmri-client/dist/browser/jmri-client.js`
   - The Node.js bundle breaks WebSocket reconnection in the browser — do NOT change this alias

2. **Singleton State Pattern**
   - All plugin composables (`useJmri`, `useHomeAssistant`) hold state at module scope
   - Single instance shared across all components — prevents multiple WebSocket connections
   - State persists across component mount/unmount cycles

3. **Config Flow (one shape, localStorage)**
   - There is a single `Config` shape (`core/types.ts`): localStorage, Export, Import and the Docker `yardbird.yaml` all use it, with no translation layer
   - `parseConfig()` validates anything into a `Config`: repairs what it can (defaults, clamped grids, regenerated duplicate ids), drops what it can't (unknown widget types) and returns `warnings`. It never throws. No `version` field or migration: a shape change means re-import
   - `useConfig.ts` always has a config (empty when nothing is saved); there is no loading or needsSetup state. `configured` = `jmri.host` is set, or `?mock`
   - Setup screen (`ConnectionSetup.vue`) is first run only: host, port, Connect, Import link, and a Docker banner (it fetches `/yardbird.yaml`; offered only if it has a real host)
   - Settings (`SettingsDialog.vue`, cog in the header) is the one place for connection, Home Assistant, debug, which command stations show, and Layout file export/import/reset
   - Export leaves the Home Assistant token out unless asked; `replace()` (import) keeps the stored token when the file has none for the same HA URL
   - `public/yardbird.yaml` is a blank template served for Docker operators to volume-mount a seed config

4. **Throttle Acquire**
   - If an address is not in the JMRI roster, a synthetic entry is created automatically on acquire
   - Throttles are released with speed set to 0 first; all throttles auto-released when JMRI power goes off

4a. **Throttle Ramping** (`speedRamp.ts`, matches z-duino)
   - Tapping a speed step ramps to exactly that level (lit or not) at 2 s per step; 0 is only reached via brake or E-stop
   - A new tap cancels the running ramp and re-targets from the current speed
   - JMRI echoes speed rounded to 128 DCC steps (30% → 0.3016) — "already there" check and segment colors use `AT_TARGET_TOLERANCE` (0.005)
   - Direction while moving: ramp to 0, 500 ms, flip, 100 ms, ramp back; any speed tap / brake / E-stop cancels the flip
   - E-stop is speed 0 (jmri-client 6 has no `emergencyStop()`)

4b. **Runtime Loco Swap**
   - Released throttle widgets show **Change loco** → opens the normal throttle config modal → `useConfig().updateWidgetConfig()`
   - Last-used loco sticks (overwrites widget config); recent locos recorded on successful acquire in `RosterCard`
   - `ThrottleConfig` disables addresses held by other throttle widgets (looked up via `useWidgetConfig().pending.widgetId`)

5. **Command Stations (power)**
   - Not configured: on connect `discoverCommandStations()` calls jmri-client's `listPowerManagers()` and keeps connections whose `powerCapable` is not `false` (it is only ever `false` or unknown, never `true`; a PR4 is `false`). The user can hide stations in Settings (`Config.hiddenStations`); `commandStations` is the visible list, `discoveredStations` is everything found
   - Per-command-station state tracked in `powerByPrefix: Map<string, PowerState>` (key = prefix string). JMRI's default connection has a real prefix too (e.g. `D`), and its power events carry it
   - `jmriState.power` mirrors the default connection (`defaultStationPrefix`); `applyStationPower()` keeps both in step. A throttle's controls follow the power of its own command station (`Throttle.prefix`), not the default
   - JMRI does not reliably return named-connection power state via WebSocket prefix queries — command station state is applied **optimistically** after `setPower()` for an instant button, then confirmed by the prefixed event below
   - jmri-client 6 emits `power:changed (state, prefix)`; a prefixed event updates that command station only (`nextCommandStationPower` ignores the transient UNKNOWN JMRI sends while a command is in flight). Verified live on production DCC-EX (2026-12-23)
   - Programming-only connections (e.g. a PR4, prefix `L`) are not command stations: on JMRI 5.19.2 a power command to it throws a ClassCastException in JMRI (`DCCppThrottleManager` cannot be cast to `LnPr2ThrottleManager`) and JMRI closes the socket. discovery filters on `powerCapable` for this reason
   - Initial command station states are queried on connect; UNKNOWN is acceptable until first toggle
   - Uses official `PowerState` enum from jmri-client (0=UNKNOWN, 2=ON, 4=OFF)
   - Three-state UI per command station: ON (primary/blue), OFF (neutral/grey), UNKNOWN (warning/yellow)

7. **Green Colour Override**
   - `main.css` overrides `--ui-color-success-*` variables with YardBird greens (`#a1c54b` / `#98c130`)
   - Speed bar components use `bg-success-600` / `bg-success-600/50` (not `bg-green-*`)

8. **Lights & Turnouts / LCC Independence**
   - LCC entities (lights, turnouts) remain controllable when DCC track power is off
   - Only throttles require power to be on

9. **Heartbeat**
   - JMRI: 15-second heartbeat (JMRI disconnects after 30s idle)

10. **Roster Groups**
    - `rosterGroups` in YAML maps JMRI group names to command station prefixes (no address lists)
    - `fetchRosterGroups()` calls `getRosterGroups()` + `getRosterEntriesByGroup()` from jmri-client
    - All fetched entries are added to `jmriState.roster`; only configured groups go into `groupedRosterEntries`
    - `groupedRoster` computed: entries per configured group; `ungroupedRoster` computed: entries not in any configured group
    - `jmri-client` exports its own `RosterGroup` type — our config type is `RosterGroupConfig` to avoid collision
    - `fetchRoster()` mock mode is broken (issue #21); use `fetchRosterGroups()` to populate roster in tests

### Visual Configurator (feat/visual-configurator)

The dashboard editor allows runtime layout customisation without editing YAML.

#### Config Schema
```typescript
interface Config {
  debug?: boolean
  jmri: { host: string; port: number; secure?: boolean }          // host '' until set up
  homeAssistant?: { url: string; token: string; area: string }   // present means enabled
  hiddenStations?: string[]                                      // command station prefixes hidden from the header
  dcGroup?: string                                               // roster group marking DC cab slots (default 'dc')
  tabs: TabConfig[]   // TabConfig includes widgets: WidgetInstance[]
}

type WidgetType = 'jmri-power' | 'jmri-throttle' | 'jmri-turnout' | 'jmri-light' | 'jmri-sensor' | 'jmri-clock' | 'jmri-memory' | 'jmri-route' | 'ha-entity'

interface WidgetInstance {
  id: string                        // crypto.randomUUID()
  type: WidgetType
  grid: { x: number; y: number; w: number; h: number }
  config: Record<string, unknown>   // address, entityId, prefix, label, etc.
}
```

#### Widget Registry (`src/widgets/registry.ts`)
Each `WidgetType` entry defines: display name, icon, default/min grid size, Vue component, required plugin (`'jmri' | 'homeassistant'`), and whether a config modal is needed. To add a new widget type: add an entry here, create the component, and add a config sub-form if required.

#### Edit Mode
- Toggled via pencil/lock icon in the header (top-right)
- `useEditMode()` singleton — module-scope `ref<boolean>`
- When active: `WidgetPalette` sidebar visible, `TabCanvas` enables Gridstack drag/resize, `WidgetFrame` overlays show drag handle + config + delete, tab bar shows management controls
- When inactive: all editing UI hidden, Gridstack disabled

#### Gridstack Canvas (`src/components/TabCanvas.vue`)
- 12-column grid, cell height ~80px
- Mounts with vanilla Gridstack JS API on a `ref` div
- `GridStack.setupDragIn('.ybw-palette-item', { helper: 'clone' })` connects palette to canvas
- Layout `change` event → syncs positions back to `useConfig().saveTabs()`
- `added` event (palette drop) → opens `WidgetConfigModal` before final save
- `gridstack.disable()` in run mode, `gridstack.enable()` in edit mode

#### Tab Management
- `TabManager.vue` wraps the tab bar in edit mode
- Add tab (+) → modal: name + icon picker
- Double-click tab name to rename
- Drag to reorder tabs (vue-draggable-plus / SortableJS)
- × to delete (confirms if tab has widgets)

#### Connection and Settings
- `ConnectionSetup.vue` shows until the first successful connect (and after Exit): host, port, secure, Connect; optional Docker banner; "Import config" link
- The cog in the header opens `SettingsDialog.vue`: JMRI, Home Assistant (blank URL turns it off), debug, command station visibility, and Layout file (Export, Import with a preview of what was repaired, Reset). Connection changes need a reload, which the dialog offers
- Import/export/reset live only in Settings; the tab bar no longer has them

## Configuration

Config lives entirely in `localStorage` key `yardbird:config` (a `Config` JSON blob; see Config Schema above).

**First-run setup:** Enter JMRI host/port on the setup screen, or import a YAML file.

**Docker operators:** Volume-mount a pre-filled `yardbird.yaml` to `/config/yardbird.yaml`. The entrypoint symlinks it to the web root. The setup screen detects it and offers a one-click import. The file is the same shape as an exported config.

**In development:** `public/yardbird.yaml` is a blank template — edit it to test the Docker banner, or just fill in the setup form. `?mock` on the address runs against fixtures.

**Config notes:**
- Command stations are not configured; they come from JMRI. Hide any in Settings.

## Development Conventions

### Vue/TypeScript Style
- `<script setup>` syntax, Composition API only
- `@/` import alias for all `src/` imports — no relative `../../` paths
- Use `logger.debug/info/warn/error` from `@/utils/logger` — no direct `console.log`
- Debug output only shown when `debug: true` in connection settings

### Component Organisation
```
1. Imports (grouped: vue, external, local)
2. Props/Emits
3. Composables
4. Local state
5. Computed
6. Methods
7. Lifecycle hooks
```

### Naming Conventions
- Plugin composables: `use<Name>` in `plugins/<name>/index.ts`
- App-level composables: `use<Name>` in `src/composables/`
- Widget components: `<Noun>Widget.vue` (plugin-specific) or `<Noun>List.vue` / `<Noun>Card.vue`
- Dashboard infrastructure: `src/widgets/` (registry, frames, palette, config modals)
- Shared components (used by multiple plugins): `src/components/`
- Tab `id` must be unique within the `tabs` array in a `Config` / `yardbird.yaml`

### Testing

- **Framework**: Vitest v5+ with jsdom environment; `@vue/test-utils` for component tests
- **Run**: `npm test` (single run), `npm run test:watch` (watch mode), `npm run coverage` (coverage report)
- **Singleton reset**: module-scope composables must be reset in `afterEach`
  - `useEditMode().exit()` — resets edit mode to false
  - `useWidgetConfig().cancel()` — clears pending config state
  - `useJmri().disconnect()` — clears all JMRI state; add a 50ms `setTimeout` flush after to let mock callbacks settle
  - `useConfig` — the store loads once on import; use `vi.resetModules()` + dynamic import per test, or call `useConfig().reset()` in `beforeEach`/`afterEach` for component tests that use the real store
- **JMRI mock mode**: set `mockEnabled: true` in settings; mock client auto-connects and serves fixture data
- **`fetchRoster()` limitation (issue #21)**: mock data format differs from real JMRI; use `fetchRosterGroups()` to populate roster in tests — it calls `getRosterEntriesByGroup()` which works correctly in mock mode
- **`vi.waitFor()`**: use as `vi.waitFor(fn, opts)` — it is NOT a standalone named export from vitest
- **Test files**: `src/__tests__/<layer>/<module>.test.ts` mirroring `src/` structure

### Component Tests

Vue component tests use `@vue/test-utils` with `mount`. Global Nuxt UI stubs are configured in `src/__tests__/setup.ts` (loaded via `vitest.config.ts` `setupFiles`). Use the helpers from `src/__tests__/test-utils.ts`:

- **`mountWithUI(component, options?)`** — mounts with global stubs pre-applied; per-test stubs merge on top
- **`connectMockJmri()`** — initializes the JMRI mock client and waits for `CONNECTED` state; returns the `useJmri()` object

**Global stubs** (`src/__tests__/setup.ts`): UButton, UIcon, UInput, UCheckbox, UModal, UCard, UAlert, UToaster — all render minimal HTML that exposes `$attrs`, slots, and testable attributes like `data-icon="..."` and `disabled`.

**Key patterns:**
- `useConfig` tests: mock with `vi.mock('@/core/useConfig', () => ({ useConfig: () => ({...}) }))` — provide only the fields the component uses, and `isMockMode` if the component (or one it mounts) imports it
- `useJmri` state: mutate `jmriState.value.xxx` directly (module-scope ref) after `connectMockJmri()`
- `useHomeAssistant` state: call `useHomeAssistant().connectMock()` to seed 5 fixture entities (3 lights, 2 switches); `lights`/`switches` are read-only computed
- `fetchRosterGroups()` re-throws errors — mock it in components that call it on mount: `vi.mock('@/plugins/jmri', async (importOriginal) => { const mod = await importOriginal(); return { ...mod, useJmri: () => ({ ...mod.useJmri(), fetchRosterGroups: vi.fn().mockResolvedValue(undefined) }) } })`
- `gridstack`: stub with `vi.mock('gridstack', () => ({ GridStack: { setupDragIn: vi.fn() } }))`
- `VueDraggable` (TabManager): stub per-test with `{ props: ['modelValue'], emits: ['update:modelValue', 'end'], template: '<ul><slot /></ul>' }`
- `ConnectionSetup` fetch: set `global.fetch = vi.fn().mockResolvedValue({ ok: false })` to suppress the Docker banner fetch

**Icon assertions**: UIcon stub renders `<span :data-icon="name" />` — assert with `wrapper.find('[data-icon="i-mdi-..."]').exists()`

## Git Conventions

### Commit Format
- Feature/fix: `Brief description of change`
- Release: `Release vX.Y.Z: Brief description`
- No AI attribution in commits

### Release Workflow
```bash
# 1. Commit changes
git add <files>
git commit -m "Description"

# 2. Bump version in package.json, commit
git add package.json
git commit -m "Release vX.Y.Z: Brief description"

# 3. Tag and push
git tag -a vX.Y.Z -m "Release vX.Y.Z: Brief description"
git push && git push --tags

# 4. GitHub release
gh release create vX.Y.Z --title "vX.Y.Z: Title" --notes "..."
```
GitHub Actions builds and pushes the Docker image on tag push.

## Docker

- Multi-stage Dockerfile: Node 24 Alpine builder → Node 24 Alpine + Caddy production
- Multi-platform: linux/amd64 and linux/arm64
- Image: `yamanote1138/yardbird`

### Env Vars (Docker)
| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Host port for the web app | 9273 |

No `YB_*` variables — app config lives in the browser's localStorage; seed via `/config/yardbird.yaml` volume mount.

## Common Tasks

### Node Version (non-interactive shells)

Requires Node 24+ (`engines` in `package.json`, `.nvmrc`). Profile sourcing doesn't reliably reach non-interactive/scripted shells, so if `node --version` shows below 24, bootstrap nvm explicitly rather than assuming it's already on `PATH`:
```bash
export NVM_DIR="$HOME/.nvm" && source "$NVM_DIR/nvm.sh" && nvm use
```
`nvm use` with no argument reads `.nvmrc`. Run `nvm install` first if that version isn't installed yet. A stale system Node (e.g. an old Homebrew-linked one on `/usr/local/bin/node`) can ship an npm too old to resolve this project's dependency tree — always `nvm use` before `npm install`/`test`/`build` if unsure.

### Development
```bash
npm install
npm run dev          # Vite dev server
npm run build        # Type-check + production build
npm run type-check   # TypeScript check only
```

### Testing Without Hardware
Open the app with `?mock` on the address.

## JMRI Integration Notes

- **Connection lifecycle**: autoConnect off → manual connect → resolve command stations → fetch power/turnouts/lights → fetch roster
- **Throttles**: created on-demand by DCC address; stored in Map
- **Lights**: LCC-based, independent of DCC power; fetched and subscribed on connect via `watchLights()`; sensors the same way via `watchSensors()` (state tracks `lastChanged`/`lastActive` for short pulses such as beam breaks)
- **Command stations**: `getSystemConnections()` is only called when `discover: true` — avoid calling it unconditionally as it can time out on some JMRI versions
- **DCC-EX reconnect**: if JMRI loses its connection to DCC-EX (e.g. command station power-cycled), JMRI does NOT auto-reconnect — restart JMRI to restore. Affected power zones show UNKNOWN in this state.
- **DC cab PWM control**: a DC cab is a roster entry in the `dc` group (name set by `Config.dcGroup`, in Settings) or an address in 30–33 (`plugins/jmri/dc.ts` `isDcEntry`). It is a cab slot for a DCC-EX track in DC mode, not a loco. Acquire records `Throttle.isDc`, sends F31 and waits up to 2 s for JMRI's echo (`confirmDcPwm`). `dcStatus()` is derived: `ready` once any of F29/F30/F31 is on, else `pending`, or `failed` after the timeout (toast + Retry button). `setThrottleSpeed` above 0 and `setThrottleDirection` are refused unless ready; brake, idle and E-stop never are. `ThrottleCard` shows mutually exclusive PWM buttons instead of function buttons; picking one turns the new function on before the old one off. Yardbird cannot see DCC-EX track modes.

## Troubleshooting

**Throttle won't acquire / wrong hardware**
- Ensure `commandStation` in the JMRI connection config matches the DCC-EX prefix in JMRI Preferences → Connections
- Enable `debug: true` in the connection settings and check the browser console for acquisition errors

**Command station power shows UNKNOWN after connect**
- JMRI doesn't reliably return named-connection power state via WebSocket — this is expected
- Toggle the button once to set a known state

**Cannot connect to JMRI**
- Verify JMRI WebSocket server enabled: *Preferences → Web Server → JSON WebSocket*
- Enable `debug: true` in the connection settings and check browser console

**Config changes not appearing**
- Live config is in `localStorage` key `yardbird:config`
- To reset: click "Reset" on the setup screen, or clear `yardbird:config` from DevTools → Application → Local Storage
- Reload the page after any manual localStorage edit

---

## Visual Configurator — Complete (shipped in v8.0.0)

All phases implemented on `feat/visual-configurator`, merged to main at v8.0.0.

## Component Test Suite — Complete

41 test files, 346 tests covering all components except TabCanvas and App.vue (Gridstack/DOM-heavy). Infrastructure: `src/__tests__/setup.ts` + `src/__tests__/test-utils.ts`. See the **Component Tests** section above for patterns.

- [x] **Phase 1** — Config persistence layer: `src/core/types.ts`, `src/core/useConfig.ts`, update `App.vue`
- [x] **Phase 2** — Edit mode toggle: `src/composables/useEditMode.ts`, edit button in header
- [x] **Phase 3** — Widget registry + WidgetFrame: `src/widgets/registry.ts`, `src/widgets/WidgetFrame.vue`, `TurnoutWidget.vue`, `LightWidget.vue`
- [x] **Phase 4** — Gridstack canvas: `src/components/TabCanvas.vue`, replaced tabComponents in `App.vue`
- [x] **Phase 5** — Widget palette + drag-to-grid: `src/widgets/WidgetPalette.vue`, `GridStack.setupDragIn`
- [x] **Phase 6** — Widget config modals: `src/composables/useWidgetConfig.ts`, `src/widgets/WidgetConfigModal.vue`, all sub-forms
- [x] **Phase 7** — Tab management: `src/components/TabManager.vue`, import/export/reset
- [x] **Phase 8** — Connection management UI: `ConnectionSetup.vue`

### Drag-to-canvas: Key implementation notes

- Widget type passes through drag via module-level `draggingWidgetType` in `src/widgets/dragState.ts` (not element attributes — the clone is a new DOM node)
- Correct Gridstack event for external drag-ins is `dropped` `(event, prevNode, newNode)` — NOT `added` (which fires for `addWidget`/`makeWidget` only)
- `setupDragIn` uses `{ flush: 'post' }` watch so palette DOM exists when it runs; `dragInSetup` flag resets on edit mode exit so it re-runs when palette remounts via `v-if`
- **`acceptWidgets` must be `'.ybw-palette-item'`** — when set to `true`, Gridstack internally swaps in `.grid-stack-item` (still true in v14, `gridstack.js:2556`), which never matches our palette divs. Use the explicit class selector.
- Grid has `minRow: 3` (240px min height); empty-state overlay uses `pointer-events-none` so it never blocks drops

---

*Last updated: December 2026 — v9.0.1*
