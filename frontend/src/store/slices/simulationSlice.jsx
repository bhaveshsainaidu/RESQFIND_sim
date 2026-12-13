/* Simulation Slice - Simulation control state */
import { createSlice } from "@reduxjs/toolkit"

const initialState = {
  clock: 0,
  simulation_running: false,
  tick_rate: 1,
  selected_device: "SURVIVOR-01",
  selected_incident: null,
  communication_radius: 3000,
  scenario_id: "kerry_flood",
  backend_connected: false,
  backend_error: null,
  encryption: "AES-256-GCM",
  security_events: [],
  messages: [],
}

export const simulationSlice = createSlice({
  name: "simulation",
  initialState,
  reducers: {
    setClock: (state, action) => {
      state.clock = action.payload
    },
    setSimulationRunning: (state, action) => {
      state.simulation_running = action.payload
    },
    setTickRate: (state, action) => {
      state.tick_rate = action.payload
    },
    setSelectedDevice: (state, action) => {
      state.selected_device = action.payload
    },
    setSelectedIncident: (state, action) => {
      state.selected_incident = action.payload
    },
    setCommunicationRadius: (state, action) => {
      state.communication_radius = action.payload
    },
    setScenarioId: (state, action) => {
      state.scenario_id = action.payload
    },
    setBackendConnected: (state, action) => {
      state.backend_connected = action.payload
      if (action.payload) {
        state.backend_error = null
      }
    },
    setBackendError: (state, action) => {
      state.backend_error = action.payload || null
    },
    setSecurityEvents: (state, action) => {
      state.security_events = action.payload || []
    },
    setMessages: (state, action) => {
      state.messages = action.payload || []
    },
    reset: (state) => {
      state.clock = 0
      state.simulation_running = false
      state.tick_rate = 1
      state.selected_incident = null
    },
  },
})

export const {
  setClock,
  setSimulationRunning,
  setTickRate,
  setSelectedDevice,
  setSelectedIncident,
  setCommunicationRadius,
  setScenarioId,
  setBackendConnected,
  setBackendError,
  setSecurityEvents,
  setMessages,
  reset,
} = simulationSlice.actions

export default simulationSlice.reducer
