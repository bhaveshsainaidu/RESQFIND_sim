/* DeviceLab.jsx - Student Hardware Testbench: Survivor Node (Teensy 4.1) & Home Base Server (RPi 4B + Yagi-Uda) */
import { Suspense, useState } from "react"
import { Canvas } from "@react-three/fiber"
import { OrbitControls } from "@react-three/drei"
import { useDispatch, useSelector } from "react-redux"
import {
  Box,
  DoorOpen,
  Eye,
  Layers,
  AlertTriangle,
  Cpu,
  Navigation,
  Cable,
  Server,
  Radio,
} from "lucide-react"
import { DEVICE_COMPONENTS, SurvivorDevice3D } from "../../../components3d/DeviceModel"
import { HOME_SERVER_COMPONENTS, HomeServer3D } from "../../../components3d/HomeServerModel"
import {
  selectBaseStation,
  selectDevices,
  selectIncidents,
  selectSelectedDevice,
} from "../../../store/selectors"
import { setSelectedDevice } from "../../../store/slices/simulationSlice"
import { activateSOS } from "../../../services/simulationService"

export const DeviceLab = () => {
  const dispatch = useDispatch()
  const devices = useSelector(selectDevices)
  const baseStation = useSelector(selectBaseStation)
  const incidents = useSelector(selectIncidents)
  const selectedDeviceId = useSelector(selectSelectedDevice)

  const [hardwareTarget, setHardwareTarget] = useState("survivor") // "survivor" | "home_server"
  const [viewMode, setViewMode] = useState("open")
  const [selectedComponent, setSelectedComponent] = useState("mcu")
  const [sosFeedback, setSosFeedback] = useState("")

  const survivorDevices = Object.values(devices)
    .filter((d) => d.type === "survivor")
    .sort((a, b) => a.device_id.localeCompare(b.device_id))

  const activeDevice =
    survivorDevices.find((d) => d.device_id === selectedDeviceId) || survivorDevices[0] || null

  const activeIncident = activeDevice
    ? Object.values(incidents)
        .filter((i) => i.device_id === activeDevice.device_id)
        .slice(-1)[0]
    : null

  const componentMap = hardwareTarget === "survivor" ? DEVICE_COMPONENTS : HOME_SERVER_COMPONENTS
  const componentInfo =
    componentMap[selectedComponent] || Object.values(componentMap)[0]

  const switchTarget = (target) => {
    setHardwareTarget(target)
    setSelectedComponent(target === "survivor" ? "mcu" : "yagi_antenna")
  }

  const handleTriggerSOS = async () => {
    const targetId = activeDevice?.device_id || "SURVIVOR-01"
    setSosFeedback("Encrypting & transmitting SOS...")
    const res = await activateSOS(targetId, { forceImmediate: true }, dispatch)
    if (res.success) {
      setSosFeedback(`SOS ${res.data.delivery_state} (${res.data.incident_id})`)
    } else {
      setSosFeedback(res.error || "SOS activation failed")
    }
  }

  const baseOnline = baseStation.is_online !== false && baseStation.status === "online"

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 max-w-[1680px] mx-auto">
      {/* Left Sidebar: Target Hardware Switcher & Module List */}
      <aside className="lg:col-span-3 flex flex-col gap-4">
        <div className="controls-panel space-y-4">
          <div className="panel-section">
            <h3>Hardware Unit Under Test</h3>
            <div className="grid grid-cols-1 gap-1.5">
              <button
                onClick={() => switchTarget("survivor")}
                className={`mode-btn flex items-center gap-2 text-xs text-left ${
                  hardwareTarget === "survivor" ? "active" : ""
                }`}
              >
                <Radio size={14} />
                <span>Survivor Node (Teensy 4.1 + XBee)</span>
              </button>
              <button
                onClick={() => switchTarget("home_server")}
                className={`mode-btn flex items-center gap-2 text-xs text-left ${
                  hardwareTarget === "home_server" ? "active" : ""
                }`}
              >
                <Server size={14} />
                <span>Home Server (RPi 4B 4GB + Yagi-Uda)</span>
              </button>
            </div>
          </div>

          <div className="panel-section">
            <h3>3D Inspection View</h3>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => setViewMode("open")}
                className={`mode-btn flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs ${
                  viewMode === "open" ? "active" : ""
                }`}
              >
                <DoorOpen size={14} />
                {hardwareTarget === "survivor" ? "Open Box" : "Assembled"}
              </button>
              {hardwareTarget === "survivor" && (
                <button
                  onClick={() => setViewMode("exterior")}
                  className={`mode-btn flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs ${
                    viewMode === "exterior" ? "active" : ""
                  }`}
                >
                  <Box size={14} />
                  Closed Box
                </button>
              )}
              <button
                onClick={() => setViewMode("transparent")}
                className={`mode-btn flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs ${
                  viewMode === "transparent" ? "active" : ""
                }`}
              >
                <Eye size={14} />
                X-Ray
              </button>
              <button
                onClick={() => setViewMode("exploded")}
                className={`mode-btn flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs ${
                  viewMode === "exploded" ? "active" : ""
                }`}
              >
                <Layers size={14} />
                Exploded
              </button>
            </div>
          </div>

          {hardwareTarget === "survivor" && (
            <div className="panel-section">
              <h3>Active Survivor Unit</h3>
              <select
                className="control-input"
                value={activeDevice?.device_id || "SURVIVOR-01"}
                onChange={(e) => dispatch(setSelectedDevice(e.target.value))}
              >
                {survivorDevices.length === 0 && <option value="SURVIVOR-01">SURVIVOR-01</option>}
                {survivorDevices.map((dev) => (
                  <option key={dev.id} value={dev.device_id}>
                    {dev.device_id} ({dev.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="panel-section">
            <h3>Hardware Subsystems</h3>
            <div className="grid grid-cols-1 gap-1.5 max-h-[360px] overflow-y-auto pr-1">
              {Object.entries(componentMap).map(([key, info]) => (
                <button
                  key={key}
                  onClick={() => setSelectedComponent(key)}
                  className={`flex items-center gap-2.5 text-left p-2 rounded text-xs border transition ${
                    selectedComponent === key
                      ? "border-blue-600 bg-blue-50 text-blue-900"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400"
                  }`}
                >
                  <img
                    src={info.image}
                    alt={info.name}
                    className="w-9 h-9 rounded object-contain border border-slate-300 bg-white shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{info.name}</div>
                    <div className="text-[10px] text-slate-500 truncate">{info.part}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Center: 3D Hardware Workbench */}
      <main className="lg:col-span-6 bg-white border border-slate-300 rounded-md overflow-hidden flex flex-col min-h-[600px] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 bg-slate-50 text-xs text-slate-600">
          <span className="font-medium">
            {hardwareTarget === "survivor"
              ? "Survivor Portable Unit — Drag to orbit, click any PCB or jumper harness"
              : "Home Base Server — Raspberry Pi 4B (4GB) + XBee + Wood & Copper Yagi-Uda"}
          </span>
          <div className="flex items-center gap-2">
            {hardwareTarget === "survivor" && (
              <button
                onClick={() => setViewMode(viewMode === "open" ? "exterior" : "open")}
                className="control-btn"
              >
                {viewMode === "open" ? "Close Lid" : "Open Lid"}
              </button>
            )}
            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 uppercase">
              {viewMode}
            </span>
          </div>
        </div>

        <div className="flex-1 min-h-[540px]">
          <Canvas camera={{ position: [2.5, 1.5, 16.5], fov: 46 }} gl={{ antialias: true }}>
            <color attach="background" args={["#e8edf3"]} />
            <ambientLight intensity={0.9} />
            <directionalLight position={[10, 14, 12]} intensity={1.25} />
            <directionalLight position={[-8, -6, 6]} intensity={0.45} />
            <Suspense fallback={null}>
              {hardwareTarget === "survivor" ? (
                <SurvivorDevice3D
                  scale={0.85}
                  viewMode={viewMode}
                  selectedComponent={selectedComponent}
                  onSelectComponent={setSelectedComponent}
                  device={activeDevice}
                  incident={activeIncident}
                />
              ) : (
                <HomeServer3D
                  scale={0.9}
                  viewMode={viewMode}
                  selectedComponent={selectedComponent}
                  onSelectComponent={setSelectedComponent}
                  isOnline={baseOnline}
                />
              )}
            </Suspense>
            <OrbitControls enableDamping dampingFactor={0.07} />
          </Canvas>
        </div>
      </main>

      {/* Right Sidebar: Real Photo Card, Pinout Table, Live OLED / Pi Status & SOS */}
      <aside className="lg:col-span-3 flex flex-col gap-4">
        <div className="controls-panel">
          <div className="panel-section">
            <h3 className="flex items-center gap-1.5">
              <Cpu size={14} /> Component Reference &amp; Wiring
            </h3>
            <div className="space-y-2.5 text-xs">
              <div className="rounded border border-slate-200 bg-white p-2">
                <img
                  src={componentInfo.image}
                  alt={componentInfo.name}
                  className="w-full h-36 object-contain rounded"
                />
              </div>
              <div className="text-sm font-bold text-slate-900">{componentInfo.name}</div>
              <div className="text-slate-600">
                <strong>Part:</strong> {componentInfo.part}
              </div>
              <div className="p-2 rounded bg-slate-50 border border-slate-300 text-slate-800 font-mono text-[11px] flex items-start gap-1.5">
                <Cable size={14} className="shrink-0 mt-0.5 text-blue-700" />
                <span>{componentInfo.pinout}</span>
              </div>
              <div className="text-slate-600">
                <strong>Specs:</strong> {componentInfo.specs}
              </div>
              <div className="text-slate-800 pt-1.5 border-t border-slate-200">
                {componentInfo.role}
              </div>
            </div>
          </div>
        </div>

        <div className="controls-panel space-y-4">
          {hardwareTarget === "survivor" ? (
            <>
              <div className="panel-section">
                <h3>SSD1306 OLED Output</h3>
                <div className="bg-slate-950 border-2 border-slate-400 rounded p-3 font-mono text-xs text-emerald-300 space-y-1.5">
                  <div className="flex justify-between border-b border-slate-700 pb-1">
                    <span>{activeDevice?.device_id || "SURVIVOR-01"}</span>
                    <span>BAT {activeDevice?.battery?.percentage ?? 100}%</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-sky-300">
                    <Navigation size={12} />
                    <span>GPS: {activeDevice?.gps_fix?.status || "ACQUIRING"}</span>
                  </div>
                  {activeDevice?.gps_fix?.status === "FIX_ACQUIRED" && (
                    <div className="text-[11px] text-slate-300">
                      {activeDevice.gps_fix.latitude.toFixed(4)}, {activeDevice.gps_fix.longitude.toFixed(4)}
                    </div>
                  )}
                  <div className="pt-1 border-t border-slate-700">
                    <div>
                      STATE:{" "}
                      <span className={activeDevice?.is_sending_sos ? "text-red-400 font-bold" : ""}>
                        {activeIncident?.delivery_state ||
                          (activeDevice?.is_sending_sos ? "SOS TRANSMITTING" : "MESH STANDBY")}
                      </span>
                    </div>
                    {activeIncident?.route_taken && (
                      <div className="text-[10px] text-slate-300 truncate">
                        ROUTE: {activeIncident.route_taken}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="panel-section">
                <h3>Test SOS Transmission</h3>
                <button onClick={handleTriggerSOS} className="sos-button flex items-center justify-center gap-2">
                  <AlertTriangle size={16} />
                  <span>ACTIVATE SOS</span>
                </button>
                <div className="sos-status font-mono">{sosFeedback || "Ready to transmit AES-256-GCM SOS"}</div>
              </div>
            </>
          ) : (
            <div className="panel-section">
              <h3>Home Base Server Status</h3>
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-xs space-y-1.5 font-mono">
                <div><strong>Host:</strong> Raspberry Pi 4B (4GB RAM)</div>
                <div><strong>Radio:</strong> XBee DigiMesh Coordinator</div>
                <div><strong>Antenna:</strong> 5-El Wood &amp; Copper Yagi-Uda</div>
                <div>
                  <strong>Gateway:</strong>{" "}
                  <span className={baseOnline ? "text-green-700 font-bold" : "text-red-700 font-bold"}>
                    {baseOnline ? "ONLINE (Listening)" : "OFFLINE / OUTAGE"}
                  </span>
                </div>
                <div><strong>Incidents Logged:</strong> {Object.keys(incidents).length}</div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}

export default DeviceLab
