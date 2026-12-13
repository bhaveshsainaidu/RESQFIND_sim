/* simulationService.jsx - Backend Communication Service (REST + WebSocket) */
import { useEffect, useState } from "react"
import { useDispatch } from "react-redux"
import { setDevices } from "../store/slices/deviceSlice"
import { setLinks } from "../store/slices/linksSlice"
import { setIncidents } from "../store/slices/incidentsSlice"
import {
  setBackendConnected,
  setClock,
  setCommunicationRadius,
  setMessages,
  setScenarioId,
  setSecurityEvents,
} from "../store/slices/simulationSlice"

const API_BASE = import.meta.env.VITE_API_BASE || "/api"
const WS_URL =
  import.meta.env.VITE_WS_URL ||
  `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`

export async function syncSimulationState(dispatch) {
  try {
    const healthResp = await fetch(`${API_BASE}/health`)
    if (!healthResp.ok) {
      dispatch(setBackendConnected(false))
      return false
    }
    const health = await healthResp.json()
    dispatch(setBackendConnected(true))
    dispatch(setClock(health.simulation_clock ?? 0))
    if (health.communication_radius) {
      dispatch(setCommunicationRadius(health.communication_radius))
    }
    if (health.scenario_id) {
      dispatch(setScenarioId(health.scenario_id))
    }

    const [devResp, linksResp, incResp, msgResp, secResp] = await Promise.all([
      fetch(`${API_BASE}/devices`),
      fetch(`${API_BASE}/network/links`),
      fetch(`${API_BASE}/incidents`),
      fetch(`${API_BASE}/messages`),
      fetch(`${API_BASE}/security-events`),
    ])

    if (devResp.ok) {
      dispatch(setDevices(await devResp.json()))
    }
    if (linksResp.ok) {
      dispatch(setLinks(await linksResp.json()))
    }
    if (incResp.ok) {
      dispatch(setIncidents(await incResp.json()))
    }
    if (msgResp.ok) {
      const mData = await msgResp.json()
      dispatch(setMessages(mData.messages || []))
    }
    if (secResp.ok) {
      const sData = await secResp.json()
      dispatch(setSecurityEvents(sData.events || []))
    }
    return true
  } catch (error) {
    dispatch(setBackendConnected(false))
    return false
  }
}

export const useSimulationUpdates = () => {
  const dispatch = useDispatch()
  const [lastUpdate, setLastUpdate] = useState(Date.now())

  useEffect(() => {
    let active = true
    let ws = null
    let reconnectTimer = null
    let inFlight = false
    let wsDisabled = false

    const refresh = async () => {
      if (!active || inFlight) return
      inFlight = true
      try {
        const ok = await syncSimulationState(dispatch)
        if (ok && active) setLastUpdate(Date.now())
      } finally {
        inFlight = false
      }
    }

    const connectWs = () => {
      if (!active || wsDisabled) return
      try {
        ws = new WebSocket(WS_URL)
        ws.onmessage = () => {
          refresh()
        }
        ws.onerror = () => {
          wsDisabled = true // Serverless hosts without WS rely cleanly on fast REST polling
          ws?.close()
        }
        ws.onclose = () => {
          if (active && !wsDisabled) {
            reconnectTimer = setTimeout(connectWs, 2500)
          }
        }
      } catch {
        wsDisabled = true
      }
    }

    refresh()
    connectWs()
    const interval = setInterval(refresh, 500)

    return () => {
      active = false
      clearInterval(interval)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      if (ws) ws.close()
    }
  }, [dispatch])

  return lastUpdate
}

export const activateSOS = async (deviceId, options = {}, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/sos/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        device_id: deviceId,
        force_immediate: options.forceImmediate ?? true,
        simulate_tamper: Boolean(options.simulateTamper),
      }),
    })
    const data = await response.json()
    if (dispatch) await syncSimulationState(dispatch)
    if (response.ok) {
      return { success: true, data }
    }
    return { success: false, error: data.detail || "Failed to activate SOS" }
  } catch (error) {
    return { success: false, error: "Backend connection error" }
  }
}

export const activateMultiSOS = async (deviceIds = [], dispatch = null) => {
  const results = await Promise.all(
    deviceIds.map((id) => activateSOS(id, { forceImmediate: true }))
  )
  if (dispatch) await syncSimulationState(dispatch)
  return results
}

export const updateDevicePosition = async (deviceId, x, y, z = 0, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/devices/${encodeURIComponent(deviceId)}/position`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x, y, z }),
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const updateCommunicationRadius = async (radius, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/network/radius`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ radius_metres: Number(radius) }),
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const setNodePower = async (nodeId, isPoweredOn, isSleeping = false, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/network/node-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        node_id: nodeId,
        is_powered_on: isPoweredOn,
        is_sleeping: isSleeping,
      }),
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const setBaseStationOnline = async (isOnline, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/network/base-station-control`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_online: Boolean(isOnline) }),
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const loadPresetScenario = async (scenarioName, dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/scenarios/load?scenario_name=${encodeURIComponent(scenarioName)}`,
      { method: "POST" }
    )
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const resetSimulationBackend = async (scenarioName = "kerry_flood", dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/simulation/reset?scenario_name=${encodeURIComponent(scenarioName)}`,
      { method: "POST" }
    )
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const acknowledgeIncident = async (incidentId, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/incidents/${encodeURIComponent(incidentId)}/acknowledge`, {
      method: "POST",
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const assignIncidentTeam = async (incidentId, teamId = "RESCUE-ALPHA", dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/incidents/${encodeURIComponent(incidentId)}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rescue_team_id: teamId }),
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const resolveIncident = async (incidentId, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/incidents/${encodeURIComponent(incidentId)}/resolve`, {
      method: "POST",
    })
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const testReplayProtection = async (packetId, dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/security/verify-replay-test?packet_id=${encodeURIComponent(packetId)}`,
      { method: "POST" }
    )
    const data = await response.json()
    if (dispatch) await syncSimulationState(dispatch)
    return { success: response.ok, data }
  } catch {
    return { success: false }
  }
}

export const getAvailableScenarios = async () => {
  try {
    const response = await fetch(`${API_BASE}/scenarios/available`)
    if (response.ok) {
      return { success: true, data: await response.json() }
    }
    return { success: false }
  } catch {
    return { success: false }
  }
}
