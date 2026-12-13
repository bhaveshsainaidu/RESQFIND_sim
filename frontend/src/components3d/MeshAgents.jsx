/* MeshAgents.jsx - 3D Physical Agents (Home Server w/ Wood+Copper Yagi-Uda + 10 Survivor Units) */
import { useRef } from "react"
import { useFrame } from "@react-three/fiber"
import { Html, Line } from "@react-three/drei"
import * as THREE from "three"

/* ================= 1. HOME BASE SERVER WITH WOOD & COPPER YAGI-UDA ================= */
export const BaseStationBuilding3D = ({
  position = [0, 0, 0],
  isOnline = true,
  deviceId = "GATEWAY-001",
  aimAngle = 0.6,
}) => {
  const beaconRef = useRef()
  const ringRef = useRef()

  useFrame((state) => {
    const t = state.clock.elapsedTime
    if (beaconRef.current) {
      beaconRef.current.emissiveIntensity = isOnline ? 0.8 + Math.sin(t * 4) * 0.4 : 0.6 + Math.sin(t * 8) * 0.5
    }
    if (ringRef.current) {
      const s = 1 + ((t * 0.7) % 1) * 1.4
      ringRef.current.scale.set(s, s, 1)
      ringRef.current.material.opacity = isOnline ? Math.max(0, 0.7 - ((t * 0.7) % 1) * 0.7) : 0
    }
  })

  return (
    <group position={position}>
      {/* Concrete Base Pad */}
      <mesh position={[0, 0, 0.06]}>
        <boxGeometry args={[2.2, 2.2, 0.12]} />
        <meshStandardMaterial color="#475569" roughness={0.9} />
      </mesh>
      {/* Home Command Shelter */}
      <mesh position={[0, 0, 0.65]}>
        <boxGeometry args={[1.6, 1.35, 1.05]} />
        <meshStandardMaterial color={isOnline ? "#334155" : "#451a1a"} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0, 1.4]} rotation={[Math.PI / 2, Math.PI / 4, 0]}>
        <coneGeometry args={[1.28, 0.6, 4]} />
        <meshStandardMaterial color={isOnline ? "#1e3a8a" : "#7f1d1d"} roughness={0.55} />
      </mesh>

      {/* Visible Raspberry Pi 4B + XBee Gateway Window */}
      <mesh position={[0, -0.69, 0.62]}>
        <boxGeometry args={[0.85, 0.06, 0.62]} />
        <meshStandardMaterial color="#0f172a" />
      </mesh>
      <mesh position={[0, -0.73, 0.62]}>
        <boxGeometry args={[0.6, 0.04, 0.38]} />
        <meshStandardMaterial color="#15803d" />
      </mesh>
      <mesh position={[0, -0.74, 0.86]}>
        <boxGeometry args={[0.48, 0.04, 0.08]} />
        <meshStandardMaterial
          ref={beaconRef}
          color={isOnline ? "#22c55e" : "#ef4444"}
          emissive={isOnline ? "#22c55e" : "#ef4444"}
          emissiveIntensity={0.9}
        />
      </mesh>

      {/* Wooden Mast + Homemade Wood & Copper Yagi-Uda Directional Antenna */}
      <group position={[0.35, 0.2, 1.85]}>
        {/* Wooden Vertical Pole */}
        <mesh position={[0, 0, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.06, 0.08, 1.4, 10]} />
          <meshStandardMaterial color="#a47148" roughness={0.85} />
        </mesh>

        {/* Directional Yagi-Uda Boom + Copper Elements aimed toward target */}
        <group position={[0, 0, 1.25]} rotation={[0, 0, aimAngle]}>
          {/* Wooden Boom */}
          <mesh>
            <boxGeometry args={[1.7, 0.1, 0.1]} />
            <meshStandardMaterial color="#a47148" roughness={0.8} />
          </mesh>
          {/* Copper Reflector, Driven Element, Directors */}
          {[
            { x: -0.65, len: 1.15 },
            { x: -0.25, len: 0.98 },
            { x: 0.18, len: 0.85 },
            { x: 0.6, len: 0.72 },
          ].map((el, i) => (
            <mesh key={i} position={[el.x, 0, 0]}>
              <cylinderGeometry args={[0.028, 0.028, el.len, 10]} />
              <meshStandardMaterial color="#c87d3a" metalness={0.88} roughness={0.22} />
            </mesh>
          ))}
        </group>
      </group>

      <mesh ref={ringRef} position={[0, 0, 0.08]}>
        <ringGeometry args={[0.9, 1.05, 32]} />
        <meshBasicMaterial color="#16a34a" transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>

      <Html position={[0, 0, 3.6]} center distanceFactor={20}>
        <div
          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold whitespace-nowrap border shadow ${
            isOnline
              ? "bg-white/95 text-[#14532d] border-[#16a34a]"
              : "bg-[#fef2f2]/95 text-[#991b1b] border-[#dc2626]"
          }`}
        >
          {deviceId} [RPi4 + Yagi] • {isOnline ? "ONLINE" : "OUTAGE"}
        </div>
      </Html>
    </group>
  )
}

/* ================= 2. STRANDED SURVIVOR AGENT (TX + RX MESH NODE) ================= */
export const SurvivorPerson3D = ({
  position = [0, 0, 0],
  deviceId = "SURVIVOR-01",
  status = "online",
  isSendingSOS = false,
  hasBuffered = false,
  isSelected = false,
}) => {
  const groupRef = useRef()
  const pulseRef = useRef()
  const beaconRef = useRef()
  const targetVec = useRef(new THREE.Vector3(...position))
  targetVec.current.set(position[0], position[1], position[2])

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime
    if (groupRef.current) {
      groupRef.current.position.lerp(targetVec.current, Math.min(1, delta * 12))
    }
    if (pulseRef.current) {
      if (isSendingSOS) {
        const s = 1 + ((t * 1.6) % 1) * 2.2
        pulseRef.current.scale.set(s, s, 1)
        pulseRef.current.material.opacity = Math.max(0, 0.85 - ((t * 1.6) % 1) * 0.85)
      } else {
        pulseRef.current.material.opacity = 0
      }
    }
    if (beaconRef.current) {
      beaconRef.current.emissiveIntensity = isSendingSOS ? 1.0 + Math.sin(t * 10) * 0.7 : 0.25
    }
  })

  const offline = status !== "online"
  const jacketColor = offline ? "#64748b" : isSendingSOS ? "#dc2626" : "#ea580c"

  return (
    <group ref={groupRef} position={position}>
      {isSelected && (
        <mesh position={[0, 0, 0.04]}>
          <ringGeometry args={[0.62, 0.76, 28]} />
          <meshBasicMaterial color="#2563eb" side={THREE.DoubleSide} />
        </mesh>
      )}
      <mesh position={[-0.12, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.08, 0.09, 0.6, 10]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
      <mesh position={[0.12, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.08, 0.09, 0.6, 10]} />
        <meshStandardMaterial color="#1e293b" />
      </mesh>
      <mesh position={[0, 0, 0.84]}>
        <boxGeometry args={[0.46, 0.26, 0.56]} />
        <meshStandardMaterial color={jacketColor} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0, 1.3]}>
        <sphereGeometry args={[0.18, 14, 14]} />
        <meshStandardMaterial color="#fde68a" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0, 1.38]}>
        <sphereGeometry args={[0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={isSendingSOS ? "#dc2626" : "#eab308"} />
      </mesh>

      {/* Handheld XBee TX/RX Transceiver */}
      <group position={[0.36, -0.22, 1.0]}>
        <mesh>
          <boxGeometry args={[0.15, 0.11, 0.24]} />
          <meshStandardMaterial color="#0f172a" />
        </mesh>
        <mesh position={[0, 0, 0.3]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.02, 0.03, 0.42, 8]} />
          <meshStandardMaterial color="#b45309" />
        </mesh>
        <mesh position={[0, 0, 0.52]}>
          <sphereGeometry args={[0.07, 10, 10]} />
          <meshStandardMaterial
            ref={beaconRef}
            color={isSendingSOS ? "#dc2626" : "#16a34a"}
            emissive={isSendingSOS ? "#dc2626" : "#16a34a"}
            emissiveIntensity={0.4}
          />
        </mesh>
      </group>

      {hasBuffered && (
        <mesh position={[0, 0, 0.9]}>
          <torusGeometry args={[0.55, 0.04, 10, 24]} />
          <meshStandardMaterial color="#2563eb" emissive="#2563eb" emissiveIntensity={0.8} />
        </mesh>
      )}

      <mesh ref={pulseRef} position={[0, 0, 0.05]}>
        <ringGeometry args={[0.5, 0.65, 32]} />
        <meshBasicMaterial color="#dc2626" transparent opacity={0} side={THREE.DoubleSide} />
      </mesh>

      <Html position={[0, 0, 1.9]} center distanceFactor={20}>
        <div
          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold whitespace-nowrap border shadow-sm ${
            isSendingSOS
              ? "bg-[#dc2626] text-white border-[#991b1b]"
              : offline
              ? "bg-[#e2e8f0] text-[#475569] border-[#94a3b8]"
              : hasBuffered
              ? "bg-[#eff6ff] text-[#1d4ed8] border-[#2563eb]"
              : "bg-white/95 text-[#1e293b] border-[#ea580c]"
          }`}
        >
          {deviceId.replace("SURVIVOR-", "NODE-")} {isSendingSOS ? "SOS" : ""} {hasBuffered ? "BUF" : ""}
        </div>
      </Html>
    </group>
  )
}

/* ================= 3. ANIMATED ENCRYPTED PACKET CAPSULE IN FLIGHT ================= */
export const AnimatedPacket3D = ({ fromPos, toPos, color = "#ea580c" }) => {
  const meshRef = useRef()

  useFrame((state) => {
    if (!meshRef.current || !fromPos || !toPos) return
    const t = (state.clock.elapsedTime * 3.0) % 1
    const x = THREE.MathUtils.lerp(fromPos[0], toPos[0], t)
    const y = THREE.MathUtils.lerp(fromPos[1], toPos[1], t)
    const arcZ = Math.sin(t * Math.PI) * 1.2 + THREE.MathUtils.lerp(fromPos[2], toPos[2], t)
    meshRef.current.position.set(x, y, arcZ)
    meshRef.current.rotation.y = state.clock.elapsedTime * 6
  })

  if (!fromPos || !toPos) return null

  return (
    <group>
      <Line points={[fromPos, toPos]} color={color} lineWidth={3.5} />
      <mesh ref={meshRef} position={fromPos}>
        <octahedronGeometry args={[0.26, 0]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.1} />
      </mesh>
    </group>
  )
}
