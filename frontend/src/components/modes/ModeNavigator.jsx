/* ModeNavigator.jsx - Student Hardware Engineering Testbench Header */
import { useSelector, useDispatch } from "react-redux"
import { Cpu, Radio, MapPin, RotateCcw, Wifi, WifiOff, Lock } from "lucide-react"
import { selectCurrentMode, setCurrentMode } from "../../store/slices/modeSlice"
import { selectIncidents, selectSimulation } from "../../store/selectors"
import { resetSimulationBackend } from "../../services/simulationService"

const MODES = [
  { id: "device-lab", label: "1. Hardware Bench (3D)", icon: Cpu },
  { id: "network-simulator", label: "2. Mesh Testbed (10 Nodes)", icon: Radio },
  { id: "rescue-command", label: "3. Rescue Console", icon: MapPin },
]

const ModeNavigator = () => {
  const dispatch = useDispatch()
  const currentMode = useSelector(selectCurrentMode)
  const simulation = useSelector(selectSimulation)
  const incidents = useSelector(selectIncidents)
  const activeIncidents = Object.values(incidents).filter((i) => i.status !== "RESOLVED").length

  return (
    <header className="bg-white border-b border-slate-300 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="font-mono font-bold text-sm tracking-tight text-slate-900">
            RESQFIND v1.0
          </span>
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700">
            Capstone Prototype
          </span>
        </div>
        <div className="text-[11px] text-slate-500 hidden sm:block">
          Teensy 4.1 + Digi XBee-PRO Mesh + Raspberry Pi 4B / Wood-Copper Yagi-Uda
        </div>
      </div>

      <nav className="flex flex-wrap items-center gap-2">
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => dispatch(setCurrentMode(id))}
            className={`mode-btn flex items-center gap-1.5 ${currentMode === id ? "active" : ""}`}
          >
            <Icon size={14} />
            <span>{label}</span>
            {id === "rescue-command" && activeIncidents > 0 && (
              <span className="ml-1 px-1.5 py-0.2 text-[10px] font-bold rounded bg-red-600 text-white">
                {activeIncidents}
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="flex items-center gap-2.5 text-xs">
        <span className="hidden md:flex items-center gap-1 font-mono text-[11px] text-slate-700 bg-slate-100 px-2 py-1 rounded border border-slate-300">
          <Lock size={12} />
          <span>{simulation.encryption}</span>
        </span>
        <span
          title={
            simulation.backend_connected
              ? "FastAPI + AES-256-GCM simulation backend connected"
              : simulation.backend_error || "Waiting for /api/simulation/snapshot"
          }
          className={`flex items-center gap-1 px-2 py-1 rounded border font-mono text-[11px] ${
            simulation.backend_connected
              ? "border-green-300 text-green-800 bg-green-50"
              : "border-red-300 text-red-800 bg-red-50"
          }`}
        >
          {simulation.backend_connected ? <Wifi size={12} /> : <WifiOff size={12} />}
          <span>{simulation.backend_connected ? "Pi Server Online" : "Offline"}</span>
        </span>
        <button
          onClick={() => resetSimulationBackend(simulation.scenario_id || "kerry_flood", dispatch)}
          className="control-btn flex items-center gap-1"
          title="Reset simulation & reload scenario"
        >
          <RotateCcw size={12} />
          <span>Reset</span>
        </button>
      </div>
    </header>
  )
}

export default ModeNavigator
