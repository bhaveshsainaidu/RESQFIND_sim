/* Links Slice - Mesh radio link state */
import { createSlice } from "@reduxjs/toolkit"

const initialState = {
  links: {},
}

export const linksSlice = createSlice({
  name: "links",
  initialState,
  reducers: {
    setLinks: (state, action) => {
      const payload = action.payload || {}
      state.links = payload.links || payload || {}
    },
  },
})

export const { setLinks } = linksSlice.actions

export default linksSlice.reducer
