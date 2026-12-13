/* Incidents Slice - Emergency incident state */
import { createSlice } from "@reduxjs/toolkit"

const initialState = {
  incidents: {},
}

export const incidentsSlice = createSlice({
  name: "incidents",
  initialState,
  reducers: {
    setIncidents: (state, action) => {
      const payload = action.payload || {}
      state.incidents = payload.incidents || payload || {}
    },
    updateIncident: (state, action) => {
      const inc = action.payload
      if (inc && inc.incident_id) {
        state.incidents[inc.incident_id] = inc
      }
    },
  },
})

export const { setIncidents, updateIncident } = incidentsSlice.actions

export default incidentsSlice.reducer
