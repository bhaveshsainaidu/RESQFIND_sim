/* DeviceModel.jsx - Detailed 3D Survivor Device with Unstretched High-Res Official Hardware Photos & Live OLED */
import { useEffect, useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"

export const DEVICE_COMPONENTS = {
  mcu: {
    name: "Teensy 4.1 Microcontroller",
    part: "PJRC Teensy 4.1 (ARM Cortex-M7 @ 600 MHz)",
    image: "/components/teensy41.jpg",
    pinout: "Pin 2: SOS IRQ • Pins 0/1: GPS UART1 • Pins 7/8: XBee UART2 • Pins 18/19: OLED I2C",
    specs: "1MB RAM, 8MB Flash, hardware TRNG, microSD slot, USB port, 42 I/O pins",
    role: "Central controller: encrypts SOS payloads with AES-256-GCM, routes peer mesh packets, drives OLED & XBee.",
  },
  xbee: {
    name: "Digi XBee-PRO DigiMesh",
    part: "XBee-PRO DigiMesh RF Transceiver (3 km Range)",
    image: "/components/xbee.jpg",
    pinout: "VCC → 3.3V • GND → GND • DOUT → Teensy RX2 (Pin 7) • DIN → Teensy TX2 (Pin 8)",
    specs: "Peer-to-peer DigiMesh transceiver (transmit & receive), up to 3–6.5 km LoS, AES-256-GCM payload",
    role: "Every survivor device acts as both transmitter and receiver to form a relay-free self-healing mesh.",
  },
  gps: {
    name: "u-blox NEO-M8N GPS Module",
    part: "NEO-M8N GNSS Receiver + Ceramic Patch Antenna",
    image: "/components/gps_neom8n.jpg",
    pinout: "VCC → 3.3V • GND → GND • TX → Teensy RX1 (Pin 0) • RX → Teensy TX1 (Pin 1)",
    specs: "GPS / GLONASS / Galileo concurrent reception, ±4.5m CEP, coin-cell hot-start",
    role: "Acquires survivor WGS84 coordinates in parallel while immediate SOS transmits over mesh.",
  },
  oled: {
    name: "SSD1306 0.96\" OLED Display",
    part: "128×64 I2C Monochrome OLED Module",
    image: "/components/oled_ssd1306.png",
    pinout: "VCC → 3.3V • GND → GND • SCL → Teensy Pin 19 • SDA → Teensy Pin 18",
    specs: "0.96-inch high-contrast SSD1306 panel, 4-pin I2C bus (0x3C)",
    role: "Displays real-time SOS delivery state (TRANSMITTED → RECEIVED → RECORDED), GPS fix, and battery.",
  },
  battery: {
    name: "3.7V 2000mAh Li-Po Battery",
    part: "Adafruit LiPoly Cell w/ JST-PH Connector",
    image: "/components/lipo_battery.jpg",
    pinout: "JST-PH Red (+) → Power Rail / VIN • JST-PH Black (–) → Common GND",
    specs: "3.7V nominal (4.2V max), integrated protection circuit, 72+ hrs standby",
    role: "Provides grid-independent power during multi-day disasters.",
  },
  sos_button: {
    name: "16mm Illuminated SOS Pushbutton",
    part: "Waterproof Momentary Switch w/ Red LED Ring",
    image: "/components/sos_button.jpg",
    pinout: "NO → Teensy Pin 2 (Interrupt FALLING) • COM → GND • LED+ → Pin 13",
    specs: "Panel-mount 16mm IP67 switch, tactile actuation, recessed guard collar",
    role: "Wakes Teensy 4.1 immediately and broadcasts encrypted SOS across the survivor mesh.",
  },
  enclosure: {
    name: "IP67 Rugged Enclosure",
    part: "ABS-Polycarbonate Hinged Case w/ Silicone Gasket",
    image: "/components/sos_button.jpg",
    pinout: "Mechanical shell: M3 brass standoffs, O-ring perimeter seal, SMA antenna bulkhead",
    specs: "Waterproof IP67 rated, shock-absorbing ribs, 125 × 82 × 48 mm",
    role: "Protects internal electronics during floods, rain, and debris impact.",
  },
  gateway_pi: {
    name: "Home Base Server (Raspberry Pi 4)",
    part: "Raspberry Pi 4 Model B + XBee Coordinator",
    image: "/components/raspberry_pi4.jpg",
    pinout: "UART /dev/ttyUSB0 ↔ XBee Coordinator ↔ Local SQLite DB",
    specs: "Quad-core Cortex-A72, local SQLite incident store, WebSocket command server",
    role: "Offline Home Base Station receiving direct & multi-hop survivor SOS packets within 3 km mesh.",
  },
}

function useCrispTexture(url) {
  const tex = useMemo(() => {
    const loader = new THREE.TextureLoader()
    const loaded = loader.load(url)
    loaded.colorSpace = THREE.SRGBColorSpace
    loaded.anisotropy = 16
    loaded.minFilter = THREE.LinearMipmapLinearFilter
    loaded.magFilter = THREE.LinearFilter
    return loaded
  }, [url])

  useEffect(() => () => tex.dispose(), [tex])
  return tex
}

function WireTube({ points, color, radius = 0.045, highlighted = false }) {
  const geometry = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
    return new THREE.TubeGeometry(curve, 24, radius, 8, false)
  }, [points, radius])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        color={color}
        roughness={0.35}
        emissive={highlighted ? color : "#000000"}
        emissiveIntensity={highlighted ? 0.5 : 0}
      />
    </mesh>
  )
}

function createOledCanvasTexture() {
  const canvas = document.createElement("canvas")
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext("2d")
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return { canvas, ctx, tex }
}

export const SurvivorDevice3D = ({
  position = [0, 0, 0],
  scale = 1,
  viewMode = "open",
  selectedComponent = null,
  onSelectComponent = () => {},
  device = null,
  incident = null,
}) => {
  const lidGroupRef = useRef()
  const sosLedRef = useRef()

  const teensyTex = useCrispTexture("/components/teensy41.jpg")
  const xbeeTex = useCrispTexture("/components/xbee.jpg")
  const gpsTex = useCrispTexture("/components/gps_neom8n.jpg")
  const lipoTex = useCrispTexture("/components/lipo_battery.jpg")
  const oledPhotoTex = useCrispTexture("/components/oled_ssd1306.png")

  const oledHandle = useMemo(() => createOledCanvasTexture(), [])

  useEffect(() => {
    const { canvas, ctx, tex } = oledHandle
    ctx.fillStyle = "#030b12"
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    ctx.fillStyle = "#00f5c4"
    ctx.font = "bold 16px monospace"
    ctx.fillText(device?.device_id || "SURVIVOR-01", 10, 22)
    ctx.fillText(`BAT:${device?.battery?.percentage ?? 100}%`, 168, 22)
    ctx.fillRect(8, 30, 240, 2)

    ctx.fillStyle = "#38bdf8"
    ctx.font = "14px monospace"
    const gpsStat = device?.gps_fix?.status || "ACQUIRING"
    ctx.fillText(`GPS: ${gpsStat}`, 10, 54)
    if (gpsStat === "FIX_ACQUIRED" && device?.gps_fix?.latitude) {
      ctx.font = "12px monospace"
      ctx.fillText(
        `${device.gps_fix.latitude.toFixed(4)}, ${device.gps_fix.longitude.toFixed(4)}`,
        10,
        74
      )
    } else {
      ctx.font = "12px monospace"
      ctx.fillText("XBEE MESH TX/RX", 10, 74)
    }

    const stateLabel =
      incident?.delivery_state ||
      (device?.is_sending_sos ? "SOS TRANSMITTING" : "MESH STANDBY")
    ctx.fillStyle = device?.is_sending_sos ? "#ff5252" : "#00f5c4"
    ctx.font = "bold 15px monospace"
    ctx.fillText(`STATE: ${stateLabel}`, 10, 108)
    tex.needsUpdate = true
  }, [device, incident, oledHandle])

  useEffect(() => () => oledHandle.tex.dispose(), [oledHandle])

  const explode = viewMode === "exploded" ? 1 : 0
  const isOpen = viewMode === "open"
  const isTransparent = viewMode === "transparent"
  const isSendingSOS = Boolean(device?.is_sending_sos)

  useFrame((state, delta) => {
    if (lidGroupRef.current) {
      const targetAngle = isOpen ? -2.05 : 0
      lidGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        lidGroupRef.current.rotation.y,
        targetAngle,
        Math.min(1, delta * 6)
      )
      const targetZ = explode * 3.4
      lidGroupRef.current.position.z = THREE.MathUtils.lerp(
        lidGroupRef.current.position.z,
        targetZ,
        Math.min(1, delta * 6)
      )
    }
    if (sosLedRef.current) {
      const pulse = isSendingSOS ? 0.8 + Math.sin(state.clock.elapsedTime * 7) * 0.6 : 0.25
      sosLedRef.current.emissiveIntensity = pulse
    }
  })

  const ringColor = (key, defaultColor) => (selectedComponent === key ? "#00f5c4" : defaultColor)

  return (
    <group position={position} scale={scale}>
      {/* ================= LOWER RUGGED CHASSIS ================= */}
      <group
        position={[0, 0, -explode * 1.4]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("enclosure")
        }}
      >
        <mesh position={[0, 0, -1.25]}>
          <boxGeometry args={[7.2, 10.6, 0.35]} />
          <meshStandardMaterial
            color={ringColor("enclosure", "#1a1f2e")}
            roughness={0.65}
            metalness={0.25}
            transparent={isTransparent}
            opacity={isTransparent ? 0.25 : 1}
          />
        </mesh>
        <mesh position={[-3.42, 0, -0.15]}>
          <boxGeometry args={[0.35, 10.6, 2.2]} />
          <meshStandardMaterial
            color="#202638"
            roughness={0.6}
            transparent={isTransparent}
            opacity={isTransparent ? 0.22 : 1}
          />
        </mesh>
        <mesh position={[3.42, 0, -0.15]}>
          <boxGeometry args={[0.35, 10.6, 2.2]} />
          <meshStandardMaterial
            color="#202638"
            roughness={0.6}
            transparent={isTransparent}
            opacity={isTransparent ? 0.22 : 1}
          />
        </mesh>
        <mesh position={[0, 5.12, -0.15]}>
          <boxGeometry args={[7.2, 0.35, 2.2]} />
          <meshStandardMaterial
            color="#202638"
            roughness={0.6}
            transparent={isTransparent}
            opacity={isTransparent ? 0.22 : 1}
          />
        </mesh>
        <mesh position={[0, -5.12, -0.15]}>
          <boxGeometry args={[7.2, 0.35, 2.2]} />
          <meshStandardMaterial
            color="#202638"
            roughness={0.6}
            transparent={isTransparent}
            opacity={isTransparent ? 0.22 : 1}
          />
        </mesh>
        <mesh position={[0, 0, 0.96]}>
          <boxGeometry args={[6.8, 10.2, 0.06]} />
          <meshStandardMaterial color="#00d4aa" wireframe />
        </mesh>
        {[-3.0, 3.0].map((hy, idx) => (
          <mesh key={idx} position={[-3.65, hy, 0.95]}>
            <cylinderGeometry args={[0.16, 0.16, 0.9, 12]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* ================= INTERNAL REAL HARDWARE BOARDS (EXACT ASPECT RATIOS, UNOBSTRUCTED) ================= */}

      {/* 1. TEENSY 4.1 MICROCONTROLLER (493x142 landscape photo rotated 90deg onto 1.45 x 5.0 PCB) */}
      <group
        position={[1.35 + explode * 0.8, 0.4, -0.35 + explode * 0.4]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("mcu")
        }}
      >
        <mesh>
          <boxGeometry args={[1.55, 5.1, 0.16]} />
          <meshStandardMaterial color={ringColor("mcu", "#0f5132")} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0, 0.095]} rotation={[0, 0, Math.PI / 2]}>
          <planeGeometry args={[5.0, 1.44]} />
          <meshBasicMaterial map={teensyTex} />
        </mesh>
        {/* Dual Gold Pin Header Rails */}
        {[-0.68, 0.68].map((px, idx) => (
          <mesh key={idx} position={[px, 0, 0.13]}>
            <boxGeometry args={[0.1, 4.7, 0.1]} />
            <meshStandardMaterial color="#f59e0b" metalness={0.85} roughness={0.25} />
          </mesh>
        ))}
      </group>

      {/* 2. DIGI XBEE-PRO DIGIMESH MODULE (600x600 square photo, unobstructed + SMA whip antenna) */}
      <group
        position={[-1.45 - explode * 1.2, 2.3 + explode * 0.6, -0.3 + explode * 0.7]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("xbee")
        }}
      >
        <mesh>
          <boxGeometry args={[2.3, 2.3, 0.18]} />
          <meshStandardMaterial color={ringColor("xbee", "#0c4a6e")} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0, 0.1]}>
          <planeGeometry args={[2.22, 2.22]} />
          <meshBasicMaterial map={xbeeTex} />
        </mesh>
        {/* Brass SMA Connector + Articulated Whip Antenna */}
        <mesh position={[0, 1.35, 0.08]}>
          <cylinderGeometry args={[0.18, 0.18, 0.5, 16]} />
          <meshStandardMaterial color="#d97706" metalness={0.85} roughness={0.2} />
        </mesh>
        <mesh position={[0, 3.1, 0.08]}>
          <cylinderGeometry args={[0.09, 0.16, 3.2, 16]} />
          <meshStandardMaterial color="#1e293b" roughness={0.5} />
        </mesh>
        <mesh position={[0, 4.7, 0.08]}>
          <sphereGeometry args={[0.12, 12, 12]} />
          <meshStandardMaterial color="#00d4aa" emissive="#00d4aa" emissiveIntensity={0.4} />
        </mesh>
      </group>

      {/* 3. u-blox NEO-M8N GPS MODULE (800x800 square photo, unobstructed) */}
      <group
        position={[-1.45 - explode * 1.1, -0.65, -0.35 + explode * 0.5]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("gps")
        }}
      >
        <mesh>
          <boxGeometry args={[2.2, 2.2, 0.18]} />
          <meshStandardMaterial color={ringColor("gps", "#1d4ed8")} roughness={0.45} />
        </mesh>
        <mesh position={[0, 0, 0.1]}>
          <planeGeometry args={[2.12, 2.12]} />
          <meshBasicMaterial map={gpsTex} />
        </mesh>
      </group>

      {/* 4. 3.7V LI-PO BATTERY PACK (970x728 4:3 photo, exact ratio 3.2 x 2.4) */}
      <group
        position={[0, -3.55 - explode * 0.9, -0.4 + explode * 0.2]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("battery")
        }}
      >
        <mesh>
          <boxGeometry args={[3.3, 2.5, 0.55]} />
          <meshStandardMaterial color={ringColor("battery", "#cbd5e1")} metalness={0.45} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0, 0.29]}>
          <planeGeometry args={[3.2, 2.4]} />
          <meshBasicMaterial map={lipoTex} />
        </mesh>
        <mesh position={[1.25, 1.32, 0.08]}>
          <boxGeometry args={[0.5, 0.3, 0.25]} />
          <meshStandardMaterial color="#f8fafc" />
        </mesh>
      </group>

      {/* ================= 3D CURVED MULTI-COLORED WIRING HARNESSES ================= */}
      {/* Power: Battery JST (+) Red & (-) Black -> Teensy VIN/GND */}
      <WireTube
        points={[
          [1.2, -2.2, -0.25],
          [1.45, -2.15, 0.15],
          [1.45, -1.9, -0.15],
        ]}
        color="#ef4444"
        radius={0.055}
        highlighted={selectedComponent === "battery" || selectedComponent === "mcu"}
      />
      <WireTube
        points={[
          [1.35, -2.2, -0.25],
          [1.62, -2.15, 0.15],
          [1.62, -1.9, -0.15],
        ]}
        color="#334155"
        radius={0.055}
        highlighted={selectedComponent === "battery" || selectedComponent === "mcu"}
      />

      {/* XBee UART2 Harness (DOUT/DIN/3V3 -> Teensy Pins 7/8) */}
      <WireTube
        points={[
          [-0.35, 2.1, -0.15],
          [0.15, 1.9, 0.35],
          [0.65, 1.65, -0.15],
        ]}
        color="#06b6d4"
        highlighted={selectedComponent === "xbee" || selectedComponent === "mcu"}
      />
      <WireTube
        points={[
          [-0.35, 1.85, -0.15],
          [0.15, 1.65, 0.38],
          [0.65, 1.4, -0.15],
        ]}
        color="#3b82f6"
        highlighted={selectedComponent === "xbee" || selectedComponent === "mcu"}
      />
      <WireTube
        points={[
          [-0.35, 2.35, -0.15],
          [0.15, 2.15, 0.32],
          [0.65, 1.9, -0.15],
        ]}
        color="#ef4444"
        highlighted={selectedComponent === "xbee" || selectedComponent === "mcu"}
      />

      {/* GPS UART1 Harness (TX/RX -> Teensy Pins 0/1) */}
      <WireTube
        points={[
          [-0.35, -0.5, -0.15],
          [0.15, -0.45, 0.35],
          [0.65, -0.4, -0.15],
        ]}
        color="#f59e0b"
        highlighted={selectedComponent === "gps" || selectedComponent === "mcu"}
      />
      <WireTube
        points={[
          [-0.35, -0.8, -0.15],
          [0.15, -0.75, 0.32],
          [0.65, -0.7, -0.15],
        ]}
        color="#22c55e"
        highlighted={selectedComponent === "gps" || selectedComponent === "mcu"}
      />

      {/* ================= HINGED TOP LID (OLED + SOS BUTTON) ================= */}
      <group position={[-3.6, 0, 1.0]}>
        <group ref={lidGroupRef}>
          <group position={[3.6, 0, 0]}>
            <mesh
              position={[0, 0, 0.15]}
              onClick={(e) => {
                e.stopPropagation()
                onSelectComponent("enclosure")
              }}
            >
              <boxGeometry args={[7.2, 10.6, 0.3]} />
              <meshStandardMaterial
                color="#1e2436"
                roughness={0.5}
                metalness={0.3}
                transparent={isTransparent}
                opacity={isTransparent ? 0.25 : 0.96}
              />
            </mesh>

            {/* SSD1306 0.96" OLED Module + Real Board Backing + Live Canvas Screen */}
            <group
              position={[0, 1.8, 0.36]}
              onClick={(e) => {
                e.stopPropagation()
                onSelectComponent("oled")
              }}
            >
              <mesh>
                <boxGeometry args={[4.2, 4.2, 0.14]} />
                <meshStandardMaterial color={ringColor("oled", "#0f3460")} />
              </mesh>
              <mesh position={[0, 0, 0.08]}>
                <planeGeometry args={[4.1, 4.1]} />
                <meshBasicMaterial map={oledPhotoTex} />
              </mesh>
              <mesh position={[0, -0.05, 0.095]}>
                <planeGeometry args={[3.5, 1.75]} />
                <meshBasicMaterial map={oledHandle.tex} />
              </mesh>
            </group>

            {/* 16mm Guarded Red Illuminated SOS Pushbutton */}
            <group
              position={[0, -2.2, 0.42]}
              onClick={(e) => {
                e.stopPropagation()
                onSelectComponent("sos_button")
              }}
            >
              <mesh>
                <torusGeometry args={[1.05, 0.18, 16, 32]} />
                <meshStandardMaterial color={ringColor("sos_button", "#ffb300")} metalness={0.4} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.92, 0.92, 0.35, 24]} />
                <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.2} />
              </mesh>
              <mesh position={[0, 0, 0.22]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.74, 0.78, 0.38, 24]} />
                <meshStandardMaterial
                  ref={sosLedRef}
                  color="#e53935"
                  emissive="#ff1744"
                  emissiveIntensity={0.35}
                />
              </mesh>
            </group>

            <WireTube
              points={[
                [0, 3.6, -0.05],
                [-1.8, 3.4, -0.1],
                [-3.1, 1.8, -0.1],
              ]}
              color="#00d4aa"
              radius={0.04}
              highlighted={selectedComponent === "oled"}
            />
            <WireTube
              points={[
                [0, -2.2, -0.05],
                [-1.8, -2.2, -0.1],
                [-3.1, -0.8, -0.1],
              ]}
              color="#ef4444"
              radius={0.04}
              highlighted={selectedComponent === "sos_button"}
            />
          </group>
        </group>
      </group>
    </group>
  )
}
