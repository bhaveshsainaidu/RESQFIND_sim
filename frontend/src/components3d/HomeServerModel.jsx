/* HomeServerModel.jsx - 3D Home Base Server: Raspberry Pi 4B (4GB), XBee Coordinator & Homemade Wood/Copper Yagi-Uda */
import { useEffect, useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"

export const HOME_SERVER_COMPONENTS = {
  rpi4: {
    name: "Raspberry Pi 4 Model B (4GB RAM)",
    part: "Broadcom BCM2711 Quad-Core Cortex-A72 • 4GB LPDDR4",
    image: "/components/raspberry_pi4.jpg",
    pinout: "GPIO 14/15 (UART0) or USB0 /dev/ttyUSB0 ↔ XBee Coordinator • Local SQLite + FastAPI",
    specs: "4GB RAM, Gigabit Ethernet, Dual-band Wi-Fi, 2× USB 3.0, 2× USB 2.0, USB-C 5V/3A",
    role: "Runs the offline Home Base Server: verifies AES-256-GCM tags, logs SOS incidents to SQLite, and hosts Rescue Command.",
  },
  xbee_gw: {
    name: "XBee Coordinator Radio Module",
    part: "Digi XBee-PRO DigiMesh Coordinator + UART/USB Adapter",
    image: "/components/xbee.jpg",
    pinout: "DOUT → Pi RX • DIN → Pi TX • 3.3V/GND • Brass SMA → RG-58 Coax to Yagi Driven Plate",
    specs: "Coordinator node in DigiMesh PAN, external SMA feed to directional Yagi-Uda",
    role: "Receives direct & multi-hop SOS frames from up to 10 survivor devices and returns ACKs.",
  },
  yagi_antenna: {
    name: "Homemade Wood & Copper Yagi-Uda",
    part: "5-Element DIY Directional Antenna (Wooden Boom + Copper Rods & Plates)",
    image: "/components/xbee.jpg",
    pinout: "1× Copper Reflector • 1× Split Copper Driven Element + Copper Feed Plate • 3× Copper Directors",
    specs: "Hand-built timber boom & mast, solid copper elements, ~9–11 dBi directional forward gain",
    role: "Extends Home Base Server reception toward survivor zones without commercial tower hardware.",
  },
  coax_feed: {
    name: "RG-58 Coax & Copper Feed Bridge",
    part: "50Ω Coaxial Feedline + Soldered Copper Plate Terminal",
    image: "/components/raspberry_pi4.jpg",
    pinout: "XBee SMA Center Pin → Copper Feed Plate (+) • Coax Braid → Driven Ground Side (–)",
    specs: "Low-loss 50Ω coax routed along wooden mast with UART jumper harness to Pi",
    role: "Couples RF energy cleanly between the XBee transceiver and the copper driven dipole.",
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

function createWoodTexture() {
  const canvas = document.createElement("canvas")
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = "#b07d4f"
  ctx.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 48; i++) {
    ctx.strokeStyle = i % 2 === 0 ? "rgba(110, 68, 32, 0.35)" : "rgba(210, 165, 115, 0.25)"
    ctx.lineWidth = 1 + (i % 3)
    ctx.beginPath()
    const y = (i / 48) * 256
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(85, y + (i % 5) - 2, 170, y - (i % 4) + 2, 256, y)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}

function WireTube({ points, color, radius = 0.05, highlighted = false }) {
  const geometry = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
    return new THREE.TubeGeometry(curve, 28, radius, 8, false)
  }, [points, radius])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        color={color}
        roughness={0.4}
        emissive={highlighted ? color : "#000000"}
        emissiveIntensity={highlighted ? 0.45 : 0}
      />
    </mesh>
  )
}

export const HomeServer3D = ({
  position = [0, 0, 0],
  scale = 1,
  viewMode = "open",
  selectedComponent = null,
  onSelectComponent = () => {},
  isOnline = true,
}) => {
  const actLedRef = useRef()
  const rpiTex = useCrispTexture("/components/raspberry_pi4.jpg")
  const xbeeTex = useCrispTexture("/components/xbee.jpg")
  const woodTex = useMemo(() => createWoodTexture(), [])

  useEffect(() => () => woodTex.dispose(), [woodTex])

  useFrame((state) => {
    if (actLedRef.current) {
      actLedRef.current.emissiveIntensity = isOnline
        ? 0.7 + Math.sin(state.clock.elapsedTime * 8) * 0.5
        : 0.05
    }
  })

  const explode = viewMode === "exploded" ? 1 : 0
  const isTransparent = viewMode === "transparent"
  const sel = (key, def) => (selectedComponent === key ? "#ea580c" : def)

  return (
    <group position={position} scale={scale}>
      {/* ================= WOODEN WORKSHOP BASE PLATFORM ================= */}
      <mesh position={[0, -3.5 - explode * 0.5, 0]}>
        <boxGeometry args={[9.2, 0.45, 5.4]} />
        <meshStandardMaterial
          map={woodTex}
          roughness={0.78}
          transparent={isTransparent}
          opacity={isTransparent ? 0.35 : 1}
        />
      </mesh>

      {/* ================= RASPBERRY PI 4B (4GB RAM) BOARD ================= */}
      <group
        position={[-1.4 - explode * 0.9, -2.95, 0.5]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("rpi4")
        }}
      >
        {/* Brass Standoffs */}
        {[
          [-1.7, -1.2],
          [1.7, -1.2],
          [-1.7, 1.2],
          [1.7, 1.2],
        ].map(([sx, sz], i) => (
          <mesh key={i} position={[sx, -0.15, sz]}>
            <cylinderGeometry args={[0.09, 0.09, 0.3, 8]} />
            <meshStandardMaterial color="#d4af37" metalness={0.8} />
          </mesh>
        ))}

        {/* Pi 4B PCB (413x309 = 1.336:1 -> 4.0 x 3.0) */}
        <mesh>
          <boxGeometry args={[4.05, 0.14, 3.02]} />
          <meshStandardMaterial color={sel("rpi4", "#15803d")} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[3.95, 2.95]} />
          <meshBasicMaterial map={rpiTex} />
        </mesh>

        {/* 3D Ethernet & Dual USB-A Port Cages along Right Edge */}
        <mesh position={[1.65, 0.42, -0.85]}>
          <boxGeometry args={[0.85, 0.65, 0.78]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.85} roughness={0.22} />
        </mesh>
        <mesh position={[1.65, 0.42, 0.1]}>
          <boxGeometry args={[0.85, 0.68, 0.68]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.22} />
        </mesh>
        <mesh position={[1.65, 0.42, 0.95]}>
          <boxGeometry args={[0.85, 0.68, 0.68]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.85} roughness={0.22} />
        </mesh>

        {/* 40-Pin Gold GPIO Header */}
        <mesh position={[-0.2, 0.22, -1.22]}>
          <boxGeometry args={[2.5, 0.28, 0.28]} />
          <meshStandardMaterial color="#f59e0b" metalness={0.85} roughness={0.25} />
        </mesh>

        {/* PWR (Red) & ACT (Green) Status LEDs */}
        <mesh position={[-1.75, 0.16, 1.15]}>
          <sphereGeometry args={[0.08, 10, 10]} />
          <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={isOnline ? 1 : 0.1} />
        </mesh>
        <mesh position={[-1.5, 0.16, 1.15]}>
          <sphereGeometry args={[0.08, 10, 10]} />
          <meshStandardMaterial
            ref={actLedRef}
            color="#22c55e"
            emissive="#22c55e"
            emissiveIntensity={0.8}
          />
        </mesh>
      </group>

      {/* ================= XBEE COORDINATOR MODULE ================= */}
      <group
        position={[2.3 + explode * 0.9, -2.9, 0.7]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("xbee_gw")
        }}
      >
        <mesh>
          <boxGeometry args={[2.0, 0.16, 2.0]} />
          <meshStandardMaterial color={sel("xbee_gw", "#0c4a6e")} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.09, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.92, 1.92]} />
          <meshBasicMaterial map={xbeeTex} />
        </mesh>
        {/* Brass SMA Output Jack */}
        <mesh position={[0, 0.28, -0.8]}>
          <cylinderGeometry args={[0.16, 0.16, 0.4, 14]} />
          <meshStandardMaterial color="#d97706" metalness={0.85} roughness={0.2} />
        </mesh>
      </group>

      {/* ================= UART JUMPER HARNESS (RPi 4B <-> XBee) ================= */}
      <WireTube
        points={[
          [-0.4, -2.65, -0.7],
          [0.8, -2.25, -0.1],
          [1.6, -2.75, 0.45],
        ]}
        color="#2563eb"
        highlighted={selectedComponent === "rpi4" || selectedComponent === "xbee_gw"}
      />
      <WireTube
        points={[
          [-0.1, -2.65, -0.7],
          [0.95, -2.2, 0.05],
          [1.8, -2.75, 0.65],
        ]}
        color="#ea580c"
        highlighted={selectedComponent === "rpi4" || selectedComponent === "xbee_gw"}
      />
      <WireTube
        points={[
          [-0.7, -2.65, -0.7],
          [0.6, -2.35, -0.25],
          [1.45, -2.75, 0.25],
        ]}
        color="#dc2626"
        highlighted={selectedComponent === "rpi4" || selectedComponent === "xbee_gw"}
      />

      {/* ================= HOMEMADE WOOD & COPPER YAGI-UDA ANTENNA ================= */}
      <group
        position={[0.4, 1.2 + explode * 1.4, -0.8]}
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("yagi_antenna")
        }}
      >
        {/* Vertical Wooden Support Mast */}
        <mesh position={[0, -2.35, 0]}>
          <boxGeometry args={[0.38, 4.4, 0.38]} />
          <meshStandardMaterial map={woodTex} roughness={0.8} />
        </mesh>

        {/* Horizontal Wooden Boom (T-Mount) */}
        <mesh position={[0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <boxGeometry args={[0.34, 6.8, 0.34]} />
          <meshStandardMaterial map={woodTex} roughness={0.78} />
        </mesh>

        {/* Metal Mounting Bracket at Mast/Boom Junction */}
        <mesh position={[0, -0.05, 0]}>
          <boxGeometry args={[0.55, 0.46, 0.44]} />
          <meshStandardMaterial color="#64748b" metalness={0.75} roughness={0.35} />
        </mesh>

        {/* 1. COPPER REFLECTOR (Rear, longest element) */}
        <mesh position={[-2.75, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.075, 0.075, 4.4, 14]} />
          <meshStandardMaterial color={sel("yagi_antenna", "#b87333")} metalness={0.88} roughness={0.22} />
        </mesh>

        {/* 2. SPLIT COPPER DRIVEN ELEMENT + COPPER FEED PLATES */}
        <mesh position={[-1.35, 0, 1.05]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.075, 0.075, 1.8, 14]} />
          <meshStandardMaterial color={sel("yagi_antenna", "#c87d3a")} metalness={0.88} roughness={0.2} />
        </mesh>
        <mesh position={[-1.35, 0, -1.05]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.075, 0.075, 1.8, 14]} />
          <meshStandardMaterial color={sel("yagi_antenna", "#c87d3a")} metalness={0.88} roughness={0.2} />
        </mesh>
        {/* Copper Feed Plate & Solder Pads on Wooden Boom */}
        <mesh position={[-1.35, 0.22, 0.26]}>
          <boxGeometry args={[0.42, 0.08, 0.36]} />
          <meshStandardMaterial color="#d97706" metalness={0.9} roughness={0.2} />
        </mesh>
        <mesh position={[-1.35, 0.22, -0.26]}>
          <boxGeometry args={[0.42, 0.08, 0.36]} />
          <meshStandardMaterial color="#d97706" metalness={0.9} roughness={0.2} />
        </mesh>

        {/* 3. COPPER DIRECTORS D1, D2, D3 (Progressively shorter forward elements) */}
        {[
          { x: -0.1, len: 3.45 },
          { x: 1.35, len: 3.1 },
          { x: 2.85, len: 2.75 },
        ].map((dir, i) => (
          <mesh key={i} position={[dir.x, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.068, 0.068, dir.len, 14]} />
            <meshStandardMaterial color={sel("yagi_antenna", "#b87333")} metalness={0.88} roughness={0.22} />
          </mesh>
        ))}
      </group>

      {/* ================= RG-58 COAXIAL CABLE (XBee SMA -> Copper Driven Plate) ================= */}
      <group
        onClick={(e) => {
          e.stopPropagation()
          onSelectComponent("coax_feed")
        }}
      >
        <WireTube
          points={[
            [2.3 + explode * 0.9, -2.55, -0.1],
            [1.6, -1.8, -0.8],
            [0.2, -0.4, -0.8],
            [-0.95, 1.15 + explode * 1.4, -0.55],
          ]}
          color={sel("coax_feed", "#1e293b")}
          radius={0.07}
          highlighted={selectedComponent === "coax_feed"}
        />
      </group>
    </group>
  )
}
