/* App.jsx - RESQFIND Capstone Testbench Root */
import { lazy, Suspense } from "react"
import { useSelector } from "react-redux"
import ModeNavigator from "./components/modes/ModeNavigator"
import { selectCurrentMode } from "./store/selectors"
import { useSimulationUpdates } from "./services/simulationService"

import "./index.css"

const DeviceLab = lazy(() => import("./components/modes/DeviceLab"))
const NetworkSimulator = lazy(() => import("./components/modes/NetworkSimulator"))
const RescueCommand = lazy(() => import("./components/modes/RescueCommand"))

function App() {
  const currentMode = useSelector(selectCurrentMode)
  useSimulationUpdates()

  return (
    <div className="app-root min-h-screen flex flex-col text-slate-900">
      <ModeNavigator />
      <div className="flex-1">
        <Suspense
          fallback={
            <div className="flex items-center justify-center h-[70vh] text-xs font-mono text-slate-600">
              Loading module...
            </div>
          }
        >
          {currentMode === "device-lab" && <DeviceLab />}
          {currentMode === "network-simulator" && <NetworkSimulator />}
          {currentMode === "rescue-command" && <RescueCommand />}
        </Suspense>
      </div>
    </div>
  )
}

export default App
