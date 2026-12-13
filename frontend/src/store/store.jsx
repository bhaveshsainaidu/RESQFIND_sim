/* store.jsx - Redux Store Configuration */
import { configureStore } from "@reduxjs/toolkit"
import modeReducer from "./slices/modeSlice"
import simulationReducer from "./slices/simulationSlice"
import deviceReducer from "./slices/deviceSlice"
import linksReducer from "./slices/linksSlice"
import incidentsReducer from "./slices/incidentsSlice"

export const store = configureStore({
  reducer: {
    mode: modeReducer,
    simulation: simulationReducer,
    devices: deviceReducer,
    links: linksReducer,
    incidents: incidentsReducer,
  },
})
