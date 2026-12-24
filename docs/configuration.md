# YardBird — Configuration

## How config works

Everything YardBird uses lives in the browser's localStorage under `yardbird:config`: the JMRI connection, Home Assistant, which command stations are hidden, and your tabs, widgets and their positions. You change it in the app.

There is one config shape. The same data is what localStorage holds, what **Export** writes and what **Import** and a Docker-mounted `yardbird.yaml` read, so a file from any of them loads into any other.

| What | Used for |
|---|---|
| **Settings → Layout file → Export / Import** | Backing up your dashboard or moving it to another browser |
| `yardbird.yaml` (Docker) | Pre-fills a browser that has no setup yet; the setup screen offers to import it |
| Setup screen **Import config** | The same import, before you have connected |

Once a browser is set up, editing `yardbird.yaml` doesn't change it. Import the file (or Reset) to start over. Imports are checked first: anything unusable (an unknown widget type, a broken grid position, a duplicate id) is repaired or dropped, and the import preview lists what was changed.

The list of recently used locos is kept separately under `yardbird:recentLocos` and isn't exported.

### Settings

The cog in the header opens **Settings**:

- **JMRI** — host, port, secure (WSS)
- **Home Assistant** — URL, token, area (leave the URL blank to turn it off)
- **DC cabs** — the roster group that marks DC cab slots (default `dc`)
- **Debug logging**
- **Command stations** — every JMRI connection that supplies track power, with a checkbox to show or hide its power button
- **Layout file** — export, import and reset

Connection changes apply after a reload; Settings offers a Reload button.

### Command stations

Command stations are not configured: YardBird asks JMRI for its power managers when it connects and gives each one a power button. Connections JMRI is known not to give power control (a PR4 programmer, for example) are left out. Hide any you don't want in Settings.

### DC cabs

On DCC-EX a track in DC mode is driven through a cab address, and DC motors must run a supersonic PWM frequency or they whine. YardBird treats a roster entry as a DC cab when it is in the roster group `dc` (change the name in Settings), or when its address is 30–33.

A DC throttle shows the PWM buttons (Default F29, High Freq F30, Supersonic F31) instead of function buttons, plus a note to put the track in DC mode with that cab. On acquire YardBird sends F31 and waits for JMRI to echo it. Until one PWM function is confirmed on, speed and direction are locked; brake and E-stop always work. If the echo does not arrive within two seconds you get a toast and a **Retry** button.

YardBird cannot see DCC-EX track modes (JMRI does not expose them); setting the track to DC is up to you. Many DC locos can share one cab, so give each cab one roster entry (named for the track, no decoder) rather than one per loco.

### Mock mode

Add `?mock` to the address (`http://localhost:5173/?mock`) to run against built-in fixtures with no JMRI or Home Assistant. It isn't saved in the config.

---

## yardbird.yaml

The file is the stored config. Copy `yardbird.example.yaml` and edit it:

```yaml
# Verbose logging in the browser console
debug: false

jmri:
  host: jmri.local            # JMRI server hostname or IP
  port: 12080                 # JSON WebSocket port (default: 12080)
  secure: false               # true → wss:// (TLS / reverse proxy)

# Optional: leave this section out to turn Home Assistant off
homeAssistant:
  url: http://homeassistant.local:8123
  token: ''                   # Long-Lived Access Token (HA Profile → Security)
  area: train_room            # HA area_id: only entities in this area appear

# Command station prefixes to hide from the header (see Settings)
hiddenStations: []

# Roster group that marks DC cab slots (optional, default 'dc')
# dcGroup: dc

# Tabs are managed in the visual editor. Leave empty for a fresh start.
tabs: []
```

An exported file also holds your tabs and widgets:

```yaml
tabs:
  - id: trams-1234567890
    name: Trams
    icon: i-mdi-tram
    widgets:
      - id: f5338dd8-...
        type: jmri-throttle
        grid: { x: 0, y: 1, w: 4, h: 5 }
        config:
          address: 30
          commandStation: D
```

The Home Assistant token is left out of exports unless you tick **Include the Home Assistant token** in Settings. Importing a file with no token keeps the token already saved for the same Home Assistant URL.

---

## Dashboard configuration (visual editor)

Tabs and widgets are configured through the built-in editor — no YAML editing needed.

### Entering edit mode

Click the pencil (✏) icon in the header toolbar. The widget palette slides in on the left and all widgets get a drag handle + config/delete overlay.

### Adding widgets

Drag a widget from the left palette onto the canvas. A config modal opens immediately. Fill in the details and click **Add Widget**.

### Configuring existing widgets

In edit mode, click the ⚙ (gear) icon on any widget.

### Changing a throttle's loco (no edit mode needed)

When a throttle is released, its widget shows a **Change loco** button. It opens the same picker as the gear:

- **Recent** — the last 5 locos you acquired, at the top
- **Roster** — your JMRI roster, with group filters
- **DCC address** — type any address

Your pick is saved right away and stays after a reload. Locos already on another throttle widget are grayed out. The button is hidden while the throttle is acquired, so you can't swap a loco that might still be moving.

### Driving a throttle

- **Speed steps** — tap any of the 10 steps (10%–100%) and the loco ramps there at 2 seconds per step. Tap another step mid-ramp to change course.
- **Direction** — if moving, ramps down, flips, and ramps back up to the same speed
- **Brake** — ramps down to a stop
- **E-Stop** — stops immediately and cancels any ramp

### Moving and resizing

In edit mode, drag widgets by their handle bar. Resize by dragging the bottom-right corner.

### Tab management

In edit mode, the tab bar shows management controls:

- **+** — add a new tab (choose name and icon)
- **Double-click a tab name** — rename inline
- **Hover a tab** — pencil (edit icon and name) + × (delete) buttons appear
- **Drag tabs** — reorder

### Export, import, and reset

These live in **Settings → Layout file** (the cog in the header), not in the tab bar:

- **Export** — downloads `yardbird.yaml`
- **Import…** — pick a file; a preview shows the tab and widget counts and anything that was repaired, and nothing changes until you confirm
- **Reset** — clears the connection, tabs and widgets (asks first)

---

## Widget types

| Widget | Plugin | Config fields |
|---|---|---|
| **Throttle** (`jmri-throttle`) | JMRI | DCC address, command station (loco can also be changed at runtime) |
| **Turnout** (`jmri-turnout`) | JMRI | JMRI turnout system name |
| **Light** (`jmri-light`) | JMRI | JMRI light system name |
| **Sensor** (`jmri-sensor`) | JMRI | JMRI sensor system name; shows Active/Inactive and when it last went active |
| **Route** (`jmri-route`) | JMRI | JMRI route system name; the button activates the route and shows whether it is active |
| **Memory** (`jmri-memory`) | JMRI | JMRI memory system name, optional label, and optional comma-separated command values; shows the memory's value and each command becomes a button that writes it |
| **Fast Clock** (`jmri-clock`) | JMRI | No settings; shows the JMRI fast clock time and rate (read from the `IMCURRENTTIME` / `IMRATEFACTOR` memories) |
| **Command Station** (`jmri-power`) | JMRI | Connection prefix, label |
| **Room Control** (`ha-entity`) | Home Assistant | HA entity ID |

### Adding a new widget type

See [architecture.md](architecture.md) — Widget Registry section.

---

## Troubleshooting

**Cannot connect to JMRI**
- Verify JSON WebSocket is enabled: JMRI → Preferences → Web Server → JSON WebSocket
- Confirm the host and port in Settings (or on the setup screen) match your JMRI server
- Browser and JMRI must be on the same network

**A command station is missing, or one shows that shouldn't**
- Stations come from JMRI when you connect. Open Settings → Command stations to see everything found and to hide any you don't want
- A programmer-only connection (a PR4) never appears: JMRI can't switch power on it, and asking it to makes JMRI close the connection
- If a station you expect isn't listed, reconnect (Exit, then connect again) so YardBird asks JMRI again

**Command station power shows UNKNOWN after connect**
- Some connections don't report power until they are first switched, or JMRI has lost its link to the hardware
- Toggle the button once; the state follows JMRI's updates from then on

**DCC-EX / Trams command station stays UNKNOWN**
- JMRI has lost its DCC-EX connection (common after power-cycling the command station)
- Restart JMRI to restore the connection

**Config changes not appearing**
- `yardbird.yaml` is only offered for import on a browser with no saved setup
- Changes to the active config are made in the app or by importing
- To start over: Settings → Layout file → Reset, or clear `yardbird:config` from DevTools → Application → Local Storage, then reload
