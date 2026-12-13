/* Mode Slice - Mode state management */
import { createSlice } from "@reduxjs/toolkit"

const initialState = {
  current: "device-lab",
  transitioningFrom: null,
}

export const modeSlice = createSlice({
  name: "mode",
  initialState,
  reducers: {
    setCurrentMode: (state, action) => {
      state.transitioningFrom = state.current
      state.current = action.payload
    },
    setTransitioningFrom: (state, action) => {
      state.transitioningFrom = action.payload
    },
    reset: (state) => {
      state.current = "device-lab"
      state.transitioningFrom = null
    },
  },
})

export const { setCurrentMode, setTransitioningFrom, reset } = modeSlice.actions
export const selectCurrentMode = (state) => state.mode.current

export default modeSlice.reducer
