/* Device Slice - Device state management */
import { createSlice } from "@reduxjs/toolkit"

const initialState = {
  devices: {},
  base_station: {
    id: "BASE_STATION_GATEWAY",
    device_id: "GATEWAY-001",
    type: "base_station",
    status: "online",
    battery: {
      percentage: 100,
      charging: false,
    },
    position: {
      x: 0,
      y: 0,
      z: 0,
    },
    is_online: true,
  },
}

export const deviceSlice = createSlice({
  name: "devices",
  initialState,
  reducers: {
    setDevices: (state, action) => {
      const payload = action.payload || {}
      const rawDevices = payload.devices || payload
      const newDevices = {}

      Object.entries(rawDevices).forEach(([did, dev]) => {
        if (!dev || typeof dev !== "object") return
        newDevices[did] = {
          id: dev.id || did,
          device_id: dev.device_id || `DEV-${did.slice(0, 8)}`,
          type: dev.type || "survivor",
          status: dev.status || "online",
          battery: {
            percentage: dev.battery?.percentage ?? 100,
            charging: dev.battery?.charging ?? false,
            low_power_mode: dev.battery?.low_power_mode ?? false,
          },
          position: {
            x: dev.position?.x ?? 0,
            y: dev.position?.y ?? 0,
            z: dev.position?.z ?? 0,
          },
          is_sending_sos: dev.is_sending_sos ?? false,
          gps_fix: dev.gps_fix
            ? {
                latitude: dev.gps_fix.latitude ?? 0,
                longitude: dev.gps_fix.longitude ?? 0,
                accuracy: dev.gps_fix.accuracy ?? 10,
                status: dev.gps_fix.status ?? "ACQUIRING",
              }
            : {
                latitude: 0,
                longitude: 0,
                accuracy: 10,
                status: "ACQUIRING",
              },
          last_sos_time: dev.last_sos_time ?? null,
          sos_queue_length: dev.sos_queue_length ?? 0,
        }
      })

      state.devices = newDevices
      if (payload.base_station) {
        state.base_station = { ...state.base_station, ...payload.base_station }
      }
    },

    setBaseStation: (state, action) => {
      state.base_station = {
        ...state.base_station,
        ...action.payload,
      }
    },

    updateDevicePosition: (state, action) => {
      const { deviceId, x, y, z } = action.payload
      const target = Object.values(state.devices).find(
        (d) => d.id === deviceId || d.device_id === deviceId
      )
      if (target) {
        target.position = { x, y, z: z ?? 0 }
      }
    },

    setDeviceSOS: (state, action) => {
      const { deviceId, isSOS } = action.payload
      const target = Object.values(state.devices).find(
        (d) => d.id === deviceId || d.device_id === deviceId
      )
      if (target) {
        target.is_sending_sos = isSOS
      }
    },
  },
})

export const {
  setDevices,
  setBaseStation,
  updateDevicePosition,
  setDeviceSOS,
} = deviceSlice.actions

export default deviceSlice.reducer
