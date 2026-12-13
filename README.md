# RESQFIND - 3D Digital Twin & Disaster Response Simulator

## Project Overview

RESQFIND is a disaster-response emergency communication and survivor rescue coordination system designed to operate independently of cellular infrastructure during disasters.

## Core Objective

When floods, earthquakes, landslides or other disasters disable cellular towers and internet connectivity, RESQFIND enables stranded survivors to communicate emergency SOS messages through an independent XBee DigiMesh wireless network, reaching rescue personnel via a Raspberry Pi gateway.

## Project Slogan

> "When floods disconnect survivors from the world, RESQFIND aims to reconnect them with rescue."

## Three Primary Modes

The application features three interactive modes accessible through the navigation interface:

### 1. Device Lab
Interactive 3D visualization of the survivor device with:
- Exterior view (rotatable, zoomable, pannable)
- Transparent enclosure mode (shows internal components)
- Exploded view (assembly animation)
- Internal component selection with descriptions
- Functional simulated OLED display

### 2. Network Simulator
Interactive wireless mesh network simulation with:
- Movable survivor and relay nodes
- Configurable communication radius (100m - 2000m)
- Direct and multi-hop communication routing
- Gateway unreachable scenario handling
- Message queue and retry logic
- Encrypted packet demonstration
- GPS acquisition simulation
- Live packet animation and delivery state tracking

### 3. Rescue Command
Geographical rescue coordination dashboard with:
- Interactive Leaflet map with OpenStreetMap tiles
- Survivor, relay, and base station markers
- Incident details and status panels
- Distance calculations (Haversine formula)
- Rescue team assignment and status tracking
- Live WebSocket updates
- Local database persistence

## Technology Stack

### Frontend
- React 18 + TypeScript
- Vite build tool
- Three.js + React Three Fiber + Drei
- Leaflet for geographical maps
- Tailwind CSS for styling
- Framer Motion for animations
- Lucide React icons

### Backend
- Python 3 + FastAPI
- WebSockets for live communication
- Pydantic for data validation
- SQLite for local incident persistence
- Custom deterministic discrete-event simulation engine

### Communication
- REST APIs for device management and configuration
- WebSockets for real-time state synchronization

## Installation

### Prerequisites
- Python 3.9+
- Node.js 18+
- npm or yarn

### Backend Setup

```bash
# 1. Navigate to backend
cd RESQFIND-SIMULATOR/backend

# 2. Create and activate virtual environment
python3 -m venv venv
source venv/bin/activate

# 3. Install dependencies
pip install fastapi uvicorn pytest pytest-asyncio pydantic

# 4. Initialize database
python3 -c "from app.main import init_db; init_db(); print('Database initialized')"

# 5. Start the backend server
cd app
python3 main.py
```

### Frontend Setup

```bash
# 1. Navigate to frontend
cd RESQFIND-SIMULATOR/frontend

# 2. Install dependencies
npm install

# 3. Start development server
npm run dev
```

### Using Start Scripts

#### Linux/macOS:
```bash
chmod +x scripts/start.sh
./scripts/start.sh
```

#### Windows:
```batch
scripts\start.bat
```

## Usage

Once both servers are running:

1. **Access the application** at `http://localhost:5173`
2. **Navigate between modes** using the top navigation buttons
3. **Device Lab**: Explore the 3D survivor device, switch between visualization modes (exterior, transparent, exploded), and select components for information panels
4. **Network Simulator**: 
   - Use the communication radius slider to adjust range
   - Position survivor devices by dragging or using controls
   - Click "ACTIVATE SOS" on a survivor device
   - Watch the emergency message travel through the mesh network
   - Observe routing, retries, and delivery states (TRANSMITTED → RECEIVED → RECORDED)
5. **Rescue Command**: 
   - View the geographical map with survivor locations
   - Click survivor markers for incident details
   - Acknowledge and assign incidents to rescue teams
   - Track live updates via WebSocket

## Project Structure

```
RESQFIND-SIMULATOR/
├── README.md                    # This file
├── PROJECT_MASTER_SPECIFICATION.md  # Master project specification
├── requirements.txt             # Backend Python dependencies
├── package.json                 # Frontend npm dependencies
├── .env.example               # Environment variables example
│
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI application + simulation engine
│   │   ├── api/              # API route handlers
│   │   ├── models/           # Pydantic data models
│   │   ├── simulation/       # Simulation engine logic
│   │   ├── networking/       # Network graph and routing
│   │   ├── security/         # Encryption demonstration
│   │   ├── database/         # SQLite schema and operations
│   │   └── services/         # Business logic services
│   └── database/
│       └── resqfind.db        # SQLite database (created on first run)
│
├── frontend/
│   ├── src/
│   │   ├── main.jsx           # React entry point
│   │   ├── App.jsx           # Main application component
│   │   ├── index.css         # Global styles (Tailwind + custom)
│   │   ├── components/
│   │   │   ├── modes/
│   │   │   │   ├── DeviceLab/
│   │   │   │   ├── NetworkSimulator.jsx
│   │   │   │   └── RescueCommand.jsx
│   │   │   ├── components3d/
│   │   │   │   └── DeviceModel.jsx
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   ├── store/
│   │   │   │   ├── slices/
│   │   │   │   └── store.jsx
│   │   ├── types/
│   │   └── public/
│   ├── index.html
│   ├── vite.config.ts
│   └── tailwind.config.js
│
├── scripts/
│   ├── start.sh               # Linux/macOS startup
│   └── start.bat              # Windows startup
│
└── documentation/
    ├── ARCHITECTURE.md
    ├── SIMULATION_MODEL.md
    ├── SECURITY_MODEL.md
    ├── HARDWARE_ASSUMPTIONS.md
    └── TESTING.md
```

## Key Features

### Device Lab
- 3D conceptual model of survivor device with modular components
- Three visualization modes: exterior, transparent enclosure, exploded view
- Interactive component selection with verified specification panels
- Simulated OLED display showing real-time device status
- Connection visualization (conceptual, not fabrication-ready)

### Network Simulator
- Graph-based multi-hop routing algorithm
- Adjustable communication radius with automatic link recalculation
- Node power state control (on/off/sleep)
- Route recalculation on connectivity changes
- Bounded SOS message queues with configurable retry policies
- GPS acquisition simulation with ACQUIRING/FIX_ACQUIRED/UNLOCKED states
- Three mandatory delivery states: TRANSMITTED, RECEIVED, RECORDED
- Encrypted packet simulation with AES-256-GCM (demo keys)
- Packet tamper detection and replay protection
- Scenario presets (Kerry flood, earthquake, custom) and reset

### Rescue Command
- Interactive map with OpenStreetMap basemap
- Distinguishable markers for survivors, relays, and base station
- Incident status tracking (NEW → ACKNOWLEDGED → RESCUE_ASSIGNED → RESCUE_IN_PROGRESS → RESOLVED)
- Rescue team assignment and status tracking
- Haversine distance calculations
- Local database persistence of incidents
- WebSocket live updates for all state changes

### Integration
- All three modes share the same underlying Redux store and simulation state
- One SOS event propagates across the complete application
- Database persistence is real - RECORDED state follows successful commit
- No fake success states or non-functional controls

## Simulation Behavior

### SOS Event Flow

1. **User activates SOS** on a survivor device
2. **Device wakes up** and enters emergency state
3. **Initial SOS packet transmitted** without waiting for GPS
   - GPS status: ACQUIRING
   - Packet includes: device ID, SOS type, timestamp
4. **GPS acquisition begins** in parallel
5. **Route to gateway calculated** using mesh network graph
6. **Packet forwarded** via direct or multi-hop path
7. **Gateway receives and validates** the packet
8. **Incident stored in SQLite** database
9. **Acknowledgement sent back** through the network
10. **Survivor display updates** with final status

### Delivery States (Mandatory)

- **TRANSMITTED**: Survivor sent the application packet
- **RECEIVED**: Gateway received and validated the packet
- **RECORDED**: Gateway committed incident to database (only after successful DB transaction)

### Failure Scenarios

- **Base station unreachable**: Message queued locally, retries attempted
- **No reachable gateway**: Message retained in bounded queue, continues retrying
- **Relay node failure**: Routes recalculated, alternate paths attempted
- **Packet loss**: Configurable loss probability, retries handled
- **Tampered packets**: Gateway rejects, security event recorded
- **Replay attempts**: Detected and rejected

## Security Model

### Encryption Demonstration

- AES-256-GCM authenticated encryption (simulated)
- Device identity and unique message IDs
- Sequence numbers for replay protection
- Nonce management (never reuse with same key)
- Authentication tags for integrity verification
- Relay nodes forward encrypted payloads without decryption
- Gateway verifies authenticity on receipt
- Tampered packet rejection and security event logging

### Key Management

- Each device has authorized identity
- Demonstration keys generated per session
- Real credentials never hardcoded or committed
- Keys used only in simulation mode

### Security Events Tracked

- Packet loss detection
- Tampered packet rejection
- Replay attempt detection
- Unauthorized access attempts

## Hardware Assumptions (Future Support)

### Current: Software Simulator
- Virtual devices with virtual radio links
- Simulated GPS coordinates
- Software-based encryption

### Future: Hardware-in-the-Loop
- Two Teensy 4.1 survivor devices
- Three XBee DigiMesh radios
- Two GPS/GNSS receivers
- Two small OLED displays
- One Raspberry Pi 4 gateway

### Abstraction Layers
- Simulation mode: virtual devices and links
- Hardware-in-the-loop mode: real device messages from serial/gateway
- Modular interface for Raspberry Pi gateway replacement

## Testing

### Automated Tests

Minimum test coverage includes:

1. Direct survivor-to-gateway communication
2. Multi-hop survivor-to-gateway communication
3. Gateway unreachable scenario
4. No available relay path
5. Relay node powered off
6. Relay node returning online
7. Route recalculation after changes
8. SOS transmission before GPS fix
9. GPS fix arriving after SOS
10. Packet loss and retries
11. Duplicate SOS message prevention
12. Invalid encrypted packet rejection
13. Tampered packet detection
14. Replay attempt rejection
15. Gateway database failure handling
16. RECORDED acknowledgement after successful commit
17. Delayed acknowledgement return path
18. Battery status changes
19. Survivor display status updates
20. Rescue dashboard live updates

Run tests:
```bash
cd RESQFIND-SIMULATOR/backend
python3 -m pytest
```

### Regulatory Compliance (India WPC / DoT Notes)
- **2.4 GHz License-Exempt ISM (`2400–2483.5 MHz`)**: Digi XBee DigiMesh 2.4 modules operate within India's Wireless Planning & Coordination (WPC) Wing / DoT license-exempt band rules (G.S.R. 45(E)), subject to Equipment Type Approval (ETA) and transmit EIRP limits (max 4 W / 36 dBm).
- **Sub-GHz Restriction Warning (`902–928 MHz` vs `865–867 MHz`)**: North American 900 MHz modules (e.g., XBee-PRO 900HP at 902–928 MHz) are **not** license-exempt in India (which allocates `865–867 MHz` for sub-GHz SRD/RFID) and require explicit WPC licensing or regional 865–868 MHz RF hardware before field deployment.

## Known Limitations

- Simulation does not replicate actual XBee DigiMesh radio propagation
- GPS coordinates are simulated, not from real receivers
- Battery models are conceptual only
- Encryption uses session keys in simulation (embedded Teensy firmware integration pending)
- 3D hardware models represent conceptual integration prototypes
- Physical RF field certification / WPC ETA testing required prior to hardware commercialization

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.