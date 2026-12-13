/* store/selectors/index.jsx - Unified Redux Selectors */
export const selectCurrentMode = (state) => state.mode.current
export const selectDevices = (state) => state.devices.devices
export const selectBaseStation = (state) => state.devices.base_station
export const selectLinks = (state) => state.links.links
export const selectIncidents = (state) => state.incidents.incidents
export const selectSimulation = (state) => state.simulation
export const selectSelectedDevice = (state) => state.simulation.selected_device
export const selectSelectedIncident = (state) => state.simulation.selected_incident
export const selectCommunicationRadius = (state) => state.simulation.communication_radius
export const selectScenarioId = (state) => state.simulation.scenario_id
export const selectSecurityEvents = (state) => state.simulation.security_events
export const selectMessages = (state) => state.simulation.messages
export const selectScenarios = () => ["kerry_flood", "earthquake", "custom"]
