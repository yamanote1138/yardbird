<div align="center">
  <img src="public/favicon.svg" width="96" alt="YardBird" />
  <h1>YardBird</h1>
  <p>A drag-and-drop layout control panel for model railroads.</p>

  [![CI](https://github.com/yamanote1138/yardbird/actions/workflows/ci.yml/badge.svg)](https://github.com/yamanote1138/yardbird/actions/workflows/ci.yml)
  [![Docker Pulls](https://img.shields.io/docker/pulls/yamanote1138/yardbird?logo=docker&logoColor=white)](https://hub.docker.com/r/yamanote1138/yardbird)
  ![Vue](https://img.shields.io/badge/-Vue_3-4FC08D?logo=vuedotjs&logoColor=white)
  ![TypeScript](https://img.shields.io/badge/-TypeScript-3178C6?logo=typescript&logoColor=white)
  ![Vite](https://img.shields.io/badge/-Vite-646CFF?logo=vite&logoColor=white)
  ![Tailwind CSS](https://img.shields.io/badge/-Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white)
</div>

---

YardBird is a pure frontend SPA that connects directly to your layout hardware — no backend server, no database. Build your control panel visually: create tabs, drag widgets onto a grid, and configure each one. Your layout is saved locally and can be exported as a YAML file.

<p align="center">
  <img src="docs/screenshots/dashboard.png" width="70%" alt="YardBird dashboard — throttles, turnouts, and lights" />
</p>

## Features

- **Visual dashboard editor** — drag widgets onto a grid, resize, reorder tabs, import/export config
- **Locomotive throttles** — tap a speed step and the train ramps smoothly to it; direction and function buttons from your JMRI roster
- **Quick loco swaps** — change which loco a throttle drives without entering edit mode, with your recent locos one tap away
- **Turnouts** — toggle switch positions via JMRI / LCC
- **Lights** — toggle LCC lights, independent of track power
- **Sensors** — live state of any JMRI sensor, with when it last fired
- **Routes** — activate any JMRI route
- **Memories** — show any JMRI memory's value, with optional buttons that write a value to it
- **Fast clock** — the JMRI fast clock time and rate
- **DC cabs via DCC-EX** — cabs in the `dc` roster group (or addresses 30–33) get PWM frequency buttons, and stay at rest until a PWM frequency is confirmed
- **Command station power** — per-connection power buttons with combined on/off in the header
- **Home Assistant** — control HA lights and switches from your dashboard
- **Responsive** — works on desktop, tablet, and mobile

## Quick start

### Docker

```bash
mkdir -p config
cp yardbird.example.yaml config/yardbird.yaml
$EDITOR config/yardbird.yaml   # set your JMRI host
docker compose up -d
```

Open `http://localhost:9273`.

### Development

```bash
npm install
npm run dev    # http://localhost:5173
```

See [docs/installation.md](docs/installation.md) for full setup details, including JMRI prerequisites and DCC-EX setup.

## Configuration

Connection settings and your dashboard are managed in the app and saved in the browser's localStorage. On first run you fill in the setup screen or import a `yardbird.yaml`; Docker setups can mount one so the app offers to import it.

See [docs/configuration.md](docs/configuration.md) for the full YAML schema, widget reference, and export/import format.

## Architecture

See [docs/architecture.md](docs/architecture.md) for the plugin system, config flow, Gridstack canvas details, and how to add new widget types.

## License

Private use only
