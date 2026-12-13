/* useNavigation.jsx - Navigation hook between modes */
import { useDispatch } from "react-redux"
import { setCurrentMode } from "../store/slices/modeSlice"
import { resetSimulationBackend } from "../services/simulationService"

export const useNavigation = () => {
  const dispatch = useDispatch()

  const navigate = (mode) => {
    dispatch(setCurrentMode(mode))
  }

  const resetSimulation = async (scenarioName = "kerry_flood") => {
    await resetSimulationBackend(scenarioName, dispatch)
  }

  return { navigate, resetSimulation }
}
