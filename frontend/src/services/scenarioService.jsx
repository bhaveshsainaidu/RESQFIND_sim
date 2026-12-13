/* scenarioService.jsx - Scenario loading service */
import { loadPresetScenario } from "./simulationService"

export const loadScenario = (scenarioName, dispatch = null) => {
  return loadPresetScenario(scenarioName, dispatch)
}
