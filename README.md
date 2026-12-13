# RESQFIND — 3D Digital Twin & 10-Survivor Peer-Mesh Disaster Response Simulator

> *"When floods disconnect survivors from the world, RESQFIND aims to reconnect them with rescue."*

RESQFIND is an offline-capable emergency communication digital twin and hardware testbench built to demonstrate off-grid survivor localization and SOS routing when cellular networks and internet infrastructure fail. Instead of relying on dedicated external repeaters, **10 portable survivor devices form a self-healing DigiMesh peer-to-peer network**, forwarding **AES-256-GCM** encrypted SOS coordinates across nearest reachable neighbors to a **Raspberry Pi 4B + custom homemade Wood & Copper Yagi-Uda Home Base Server**.

---

## Core Architecture Overview

```mermaid
flowchart LR
    S5["Survivor Node (e.g. SURVIVOR-06)\nTeensy 4.1 + XBee + NEO-M8N GPS\nAES-256-GCM + Unique 12B Nonce"] -->|Peer Hop <= 3000m| S4["Nearest Reachable Peer\n(e.g. SURVIVOR-05)\nDigiMesh Auto-Relay"]
    S4 -->|Relay Hop <= 3000m| GW["GATEWAY-001 Home Base Server\nRaspberry Pi 4B (4 GB) + XBee\n+ Homemade Wood & Copper Yagi-Uda"]
    GW -->|Auth Tag + Replay Check| DB[("SQLite DB\ndatabase/resqfind.db")]
    DB -->|Only After Commit| REC["Delivery State: RECORDED\n+ Return ACK & Rescue Dispatch"]
```

### Key Design Principles
- **No internet required for core simulation**: Includes a deterministic local raster map tile generator (`/api/tiles/{z}/{x}/{y}.png`) and local SQLite persistence.
- **Zero Dedicated Relay Modules**: Every portable survivor unit (`SURVIVOR-01` through `SURVIVOR-10`) acts simultaneously as transmitter, receiver, and peer router.
- **Authentic Hardware Prototype Modeling**: Real official component photography mapped onto 3D assemblies in an openable casing—plus our custom **Home Base Server (`GATEWAY-001`)** with a **Raspberry Pi 4 Model B (4 GB)**, Digi XBee radio, and a **homemade 5-element Wood & Copper Yagi-Uda directional antenna**.
- **Strict Delivery & Security Semantics**: `TRANSMITTED -> RECEIVED -> RECORDED` (where `RECORDED` is emitted **only after successful DB commit**—never fake success states), real `AES-256-GCM` authenticated encryption with never-reused nonces, monotonic sequence replay protection, and tamper rejection.

---

## Three Integrated Simulation Modes

All three tabs share one live Redux + FastAPI backend simulation state:

### 1. Device Lab (3D Hardware & Enclosure Explorer)
- Toggle between **Portable Survivor Unit** (`Teensy 4.1`, `Digi XBee`, `u-blox NEO-M8N GPS`, `SSD1306 128x64 OLED`, `3.7V Li-Po battery`, tactile `SOS` switch + wiring harness) and **Home Base Server (`GATEWAY-001`)** (`Raspberry Pi 4B 4 GB`, `Digi XBee`, and handmade wooden-boom / copper-element `5-element Yagi-Uda` antenna with RG-58 coaxial feed).
- Interactive enclosure lid open/close, **Assembled / X-Ray / Exploded** views, clickable component inspector with real module photos, GPIO/SPI/UART pinout specs, and live interactive `CanvasTexture` OLED mirror + SOS / Tamper trigger buttons.

### 2. Network Simulator (10-Survivor Draggable Peer-Mesh)
- Dual **3D Tactical Terrain + 2D Interactive Map** view with **10 freely draggable survivor nodes (`SURVIVOR-01`..`SURVIVOR-10`)** and **`GATEWAY-001`** (`Home Base Server`).
- Adjustable **Digi XBee communication radius** (`100 m – 8000 m`, defaulting to `3000 m` / 3 km).
- Press **SOS** on individual devices or trigger a **Concurrent Multi-SOS Storm** across multiple devices simultaneously; packets hop seamlessly at ~`80 ms/hop` across nearest reachable survivors with live animated route beams.
- Toggle node power/sleep states, simulate **Base Station Outage** (store-and-forward peer buffering until gateway recovery), inject **tampered packets**, and load presets (`Kerry Flood`, `Urban Earthquake`, `Custom Topology`).

### 3. Rescue Command (Offline Dispatch Dashboard)
- Offline-ready Leaflet operational map using local `/api/tiles/{z}/{x}/{y}.png` topographic tiles (with optional online tile toggle).
- Distinct survivor and Home Base Server markers, live **Haversine** ground distances from `GATEWAY-001`, real-time GPS acquisition transition (`ACQUIRING -> FIX_ACQUIRED`), packet hex/nonce/auth-tag inspector, replay verification test, and incident workflow (`NEW -> ACKNOWLEDGED -> RESCUE_ASSIGNED -> RESOLVED`).

---

## Technology Stack

- **Frontend**: React 18, Vite 5 (JavaScript `.jsx`), Redux Toolkit, Three.js (`@react-three/fiber` + `@react-three/drei`), Leaflet + React-Leaflet, Tailwind CSS, Framer Motion, Lucide React
- **Backend**: Python 3.11+, FastAPI, Uvicorn, WebSockets, Pydantic, SQLite3, `cryptography` (`AESGCM`), Pillow
- **Hosting Targets (Docker-Free)**: Local Windows (`scripts\start.bat`) / Linux & macOS (`scripts/start.sh`), Vercel (`vercel.json` + `api/index.py`), Render (`render.yaml`), Procfile

---

## Repository Structure

```text
RESQFIND_sim/
├── api/
│   ├── __init__.py
│   ├── _engine.py                         # Unified FastAPI engine, DigiMesh router, AES-256-GCM, SQLite, PNG tile fallback
│   └── index.py                           # Vercel serverless entrypoint (imports ._engine cleanly with diagnostic fallback)
├── backend/
│   ├── __init__.py
│   ├── app/
│   │   ├── __init__.py
│   │   └── main.py                        # Local/Render uvicorn & CLI entrypoint re-exporting api._engine
│   └── tests/
│       └── test_simulation.py             # 13-test end-to-end backend & security test battery
├── database/
│   └── .gitkeep                           # Holds local resqfind.db at runtime (gitignored)
├── frontend/
│   ├── index.html                         # Root HTML entry
│   ├── package.json                       # Frontend React/Three/Leaflet/Tailwind dependencies
│   ├── package-lock.json
│   ├── postcss.config.js
│   ├── tailwind.config.js                 # Light hardware-testbench theme config
│   ├── vite.config.js                     # Vite dev proxy (/api, /ws -> 127.0.0.1:8000)
│   ├── public/
│   │   └── components/                    # Real reference component photos mapped onto 3D boards & inspector cards
│   │       ├── gps_neom8n.jpg
│   │       ├── lipo_battery.jpg
│   │       ├── oled_ssd1306.png
│   │       ├── raspberry_pi4.jpg
│   │       ├── sos_button.jpg
│   │       ├── teensy41.jpg
│   │       └── xbee.jpg
│   └── src/
│       ├── App.jsx                        # Main mode router & state bootstrap
│       ├── main.jsx                       # React + Redux Provider entry
│       ├── index.css                      # Student hardware testbench graph-paper styling
│       ├── components/
│       │   ├── map/AgentIcons.jsx         # Custom Leaflet SVG markers for Survivors & Home Base Server
│       │   └── modes/
│       │       ├── ModeNavigator.jsx      # Top navigation bar + scenario/reset controls
│       │       ├── NetworkSimulator.jsx   # 10-node draggable mesh UI + 3D/2D controls
│       │       ├── RescueCommand.jsx      # Incident triage, Haversine telemetry & dispatch dashboard
│       │       └── DeviceLab/
│       │           ├── DeviceLab.jsx      # 3D CAD viewer & real hardware inspector
│       │           └── index.jsx
│       ├── components3d/
│       │   ├── DeviceModel.jsx            # 3D openable Survivor Unit (Teensy 4.1, XBee, NEO-M8N, OLED, Li-Po)
│       │   ├── HomeServerModel.jsx        # 3D Home Base Server (RPi 4B 4GB, XBee, Wood & Copper Yagi-Uda)
│       │   └── MeshAgents.jsx             # 3D terrain grid, agents & animated multi-hop beams
│       ├── hooks/useNavigation.jsx
│       ├── services/
│       │   ├── scenarioService.jsx
│       │   └── simulationService.jsx      # Unified /simulation/snapshot sync + WebSocket push
│       ├── utils/
│       │   └── simulationHelpers.js       # Shared geo conversions, HTML XSS escaping, route timing
│       └── store/
│           ├── store.jsx
│           ├── index.jsx
│           ├── selectors/index.jsx
│           └── slices/{deviceSlice,incidentsSlice,linksSlice,modeSlice,simulationSlice}.jsx
├── frontend/tests/
│   └── simulation.test.mjs                # Automated frontend security, sync & asset unit tests
├── scripts/
│   ├── start.bat                          # Windows one-click launcher (checks deps, frees ports, opens browser)
│   └── start.sh                           # Linux / macOS launcher
├── .env.example
├── .gitignore
├── LICENSE                                # MIT License
├── Procfile                               # Generic ASGI process command
├── render.yaml                            # Render single-service Blueprint (no Docker)
├── requirements.txt                       # Python dependencies
└── vercel.json                            # Vercel frontend + Python serverless API rewrite config (no Docker)
```

---

## Local Setup & Quick Start

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** and **npm**

### Option 1: Windows One-Click Launch
Double-click `scripts\start.bat` or run from the repo root:
```bat
scripts\start.bat
```
It installs Python (`requirements.txt`) and frontend (`--legacy-peer-deps`) dependencies if missing, clears ports `8000`/`5173`, launches backend + frontend windows, and opens `http://localhost:5173`.

### Option 2: Linux / macOS Launcher
```bash
chmod +x scripts/start.sh
./scripts/start.sh
```

### Option 3: Manual Startup
```bash
# Terminal 1 — Backend (http://127.0.0.1:8000)
python -m pip install -r requirements.txt
python -B backend/app/main.py

# Terminal 2 — Frontend (http://localhost:5173)
cd frontend
npm install --legacy-peer-deps
npm run dev
```

---

## Cloud Deployment (Docker-Free)

This repository deploys cleanly without Docker using single-origin hosting:
- **Vercel**: Uses `vercel.json` + `api/index.py` + `requirements.txt`. Builds `frontend/dist` (`--include=dev --legacy-peer-deps`) and routes `/api/*` requests directly to FastAPI with synchronous serverless SOS routing/ACK completion (`IS_SERVERLESS`), SQLite cold-start recovery, and single-snapshot `2s` fallback polling (`GET /api/simulation/snapshot`). Note: Vercel `/tmp` storage is instance-local scratch storage rather than a multi-region managed database—for multi-instance concurrent traffic on persistent hosts, deploy as a single stateful service on **Render**.
- **Render (Recommended for Live Multi-Judge Demos)**: Uses `render.yaml` (`pip install -r requirements.txt && npm --prefix frontend install --include=dev --legacy-peer-deps && npm --prefix frontend run build`) and starts `uvicorn app.main:app`, keeping live WebSockets, bidirectional state, and SQLite persistence in one unified service.
- **Public Deployment Protection**: Set `RESQFIND_API_KEY` (plus `VITE_API_KEY` and `CORS_ORIGINS` if cross-origin) in your host environment variables before exposing a public URL to restrict state-changing `POST`/`PUT`/`DELETE` routes.

---

## Security Model & Verification Guarantees

- **Authenticated Encryption**: Uses real `AES-256-GCM` (`cryptography.hazmat.primitives.ciphers.aead.AESGCM`) with per-session demo keys (`never hardcode production secrets`).
- **Replay & Integrity Protection**: Enforceable device identities, sequence numbers, replay protection (`(device_id, nonce_hex)` cache + monotonic sequence verification), and 16-byte authentication tag validation (`never reuse nonces`).
- **Map & Input Hardening**: All dynamic identifiers rendered into Leaflet HTML markers (`AgentIcons.jsx`) are HTML-escaped, and Pydantic models enforce numeric/string bounds on positions, radio radii, team IDs, and tile indices.
- **Tamper Handling**: Modified ciphertexts or auth tags are rejected cleanly (`status = "REJECTED"`) and logged under `/api/security-events`.
- **Database Commit Integrity**: `RECORDED` state triggers strictly inside post-commit handling—simulated SQLite failures mark `RECEIVED_DB_ERROR` rather than falsely claiming persistence; return ACKs traverse the physical reverse mesh path rather than assuming success.

---

## Automated Testing

Run both the backend pytest battery (`13` end-to-end tests) and the frontend unit tests (`npm test`):

```bash
python -B -m pytest backend/tests/test_simulation.py -v
npm --prefix frontend test
```

Verified test coverage includes:
1. Health check, unified `/api/simulation/snapshot` monotonic versioning, and 10-survivor relay-free DigiMesh (`3000 m` default radius, `AES-256-GCM`)
2. Direct (1-hop) and multi-hop (`5 km+`) peer-survivor SOS routing + replay blocking + Rescue Command lifecycle + SQLite `rescue_team_id` persistence
3. Concurrent 10-survivor SOS storm with 10 distinct nonces & full `RECORDED` delivery
4. Ciphertext/tag tamper detection (`REJECTED` + security log) & reverse-mesh ACK blocking when an intermediate node powers off
5. Gateway outage peer buffering, recovery flushing, cold-start SQLite incident restoration, and scenario incident cleanup
6. Dynamic node dragging from multi-hop (`5.1 km`) into direct gateway range (`1.0 km`) & input validation bounds (`422` / `400`)
7. Packet-loss retry recovery, DB-write failure handling (never falsely marking `RECORDED`), duplicate SOS rejection, TX/sleep battery drain, and offline map PNG tile generation
8. Frontend HTML XSS escaping (`escapeHtml`), snapshot version deduplication, route animation completion gating, geo coordinate conversions, and hardware image asset presence

---

## Regulatory Compliance (India WPC / DoT Notes)

- **2.4 GHz License-Exempt ISM (`2400–2483.5 MHz`)**: Digi XBee DigiMesh 2.4 modules operate within India's Wireless Planning & Coordination (WPC) Wing / DoT license-exempt band rules (G.S.R. 45(E)), subject to Equipment Type Approval (ETA) and transmit EIRP limits (max 4 W / 36 dBm).
- **Sub-GHz Restriction Warning (`902–928 MHz` vs `865–867 MHz`)**: North American 900 MHz modules (e.g., XBee-PRO 900HP at 902–928 MHz) are **not** license-exempt in India (which allocates `865–867 MHz` for sub-GHz SRD/RFID) and require explicit WPC licensing or regional 865–868 MHz RF hardware before field deployment.

---

## Hardware vs. Simulation Scope (Technical Clarity)

- Radio propagation uses geometric communication radii rather than full terrain multipath / Fresnel RF solvers.
- Offline maps use deterministic synthetically generated local topographic PNG tiles (`/api/tiles/{z}/{x}/{y}.png`) rather than bundled commercial map tile extracts.
- `AES-256-GCM` encryption executes genuinely in the Python backend using ephemeral session keys; embedded Teensy 4.1 C++ firmware + physical Digi XBee / Raspberry Pi 4B UART hardware-in-the-loop integration and WPC ETA RF certification are the next physical field step.

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
