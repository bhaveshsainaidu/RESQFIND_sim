/* simulationService.jsx - Single-Snapshot REST + Event-Driven WebSocket Service */
import { useEffect, useState } from "react"
import { useDispatch } from "react-redux"
import { setDevices } from "../store/slices/deviceSlice"
import { setLinks } from "../store/slices/linksSlice"
import { setIncidents } from "../store/slices/incidentsSlice"
import {
  setBackendConnected,
  setBackendError,
  setClock,
  setCommunicationRadius,
  setMessages,
  setScenarioId,
  setSecurityEvents,
} from "../store/slices/simulationSlice"
import { shouldApplySnapshot } from "../utils/simulationHelpers"

const API_BASE = import.meta.env.VITE_API_BASE || "/api"
const API_KEY = import.meta.env.VITE_API_KEY || ""
const WS_URL =
  import.meta.env.VITE_WS_URL ||
  `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`

let lastSyncedVersion = null

function authHeaders(extra = {}) {
  return API_KEY ? { ...extra, "X-API-Key": API_KEY } : extra
}

export async function syncSimulationState(dispatch, force = false) {
  try {
    const snapResp = await fetch(`${API_BASE}/simulation/snapshot`)
    if (!snapResp.ok) {
      let detail = `HTTP ${snapResp.status}`
      try {
        const errBody = await snapResp.json()
        if (errBody?.detail) detail = `${detail}: ${errBody.detail}`
      } catch {
        // Ignore non-JSON error bodies (e.g. HTML 404/502)
      }
      dispatch(setBackendError(detail))
      dispatch(setBackendConnected(false))
      return false
    }
    const snap = await snapResp.json()
    dispatch(setBackendConnected(true))

    if (!shouldApplySnapshot(lastSyncedVersion, snap.version, force)) {
      return true
    }
    lastSyncedVersion = snap.version ?? Date.now()

    dispatch(setClock(snap.simulation_clock ?? 0))
    if (snap.communication_radius) {
      dispatch(setCommunicationRadius(snap.communication_radius))
    }
    if (snap.scenario_id) {
      dispatch(setScenarioId(snap.scenario_id))
    }

    dispatch(setDevices({ devices: snap.devices || {}, base_station: snap.base_station }))
    dispatch(setLinks({ links: snap.links || {} }))
    dispatch(setIncidents({ incidents: snap.incidents || {} }))
    dispatch(setMessages(snap.messages || []))
    dispatch(setSecurityEvents(snap.security_events || []))
    return true
  } catch (err) {
    dispatch(setBackendError(err?.message || "Network error reaching /api/simulation/snapshot"))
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
    let pollTimer = null
    let inFlight = false
    let wsDisabled = false
    let wsOpen = false

    const refresh = async (force = false) => {
      if (!active || inFlight) return
      if (!force && typeof document !== "undefined" && document.visibilityState === "hidden") {
        return
      }
      inFlight = true
      try {
        const ok = await syncSimulationState(dispatch, force)
        if (ok && active) setLastUpdate(Date.now())
      } finally {
        inFlight = false
      }
    }

    const schedulePoll = () => {
      if (pollTimer) clearInterval(pollTimer)
      // Use slow 5s heartbeat when WebSocket pushes are live; 2s fallback otherwise
      const delayMs = wsOpen ? 5000 : 2000
      pollTimer = setInterval(() => refresh(false), delayMs)
    }

    const connectWs = () => {
      if (!active || wsDisabled) return
      try {
        ws = new WebSocket(WS_URL)
        ws.onopen = () => {
          wsOpen = true
          schedulePoll()
        }
        ws.onmessage = () => {
          refresh(false)
        }
        ws.onerror = () => {
          wsOpen = false
          wsDisabled = true // Serverless hosts without WS fall back to single-snapshot polling
          schedulePoll()
          ws?.close()
        }
        ws.onclose = () => {
          wsOpen = false
          schedulePoll()
          if (active && !wsDisabled) {
            reconnectTimer = setTimeout(connectWs, 3500)
          }
        }
      } catch {
        wsDisabled = true
        wsOpen = false
        schedulePoll()
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh(true)
      }
    }

    refresh(true)
    schedulePoll()
    connectWs()
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility)
    }

    return () => {
      active = false
      if (pollTimer) clearInterval(pollTimer)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility)
      }
      if (ws) ws.close()
    }
  }, [dispatch])

  return lastUpdate
}

export const activateSOS = async (deviceId, options = {}, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/sos/activate`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        device_id: deviceId,
        force_immediate: options.forceImmediate ?? true,
        simulate_tamper: Boolean(options.simulateTamper),
      }),
    })
    const data = await response.json()
    if (dispatch) await syncSimulationState(dispatch, true)
    if (response.ok) {
      return { success: true, data }
    }
    return { success: false, error: data.detail || "Failed to activate SOS" }
  } catch {
    return { success: false, error: "Backend connection error" }
  }
}

export const activateMultiSOS = async (deviceIds = [], dispatch = null) => {
  const results = await Promise.all(
    deviceIds.map((id) => activateSOS(id, { forceImmediate: true }))
  )
  if (dispatch) await syncSimulationState(dispatch, true)
  return results
}

export const updateDevicePosition = async (deviceId, x, y, z = 0, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/devices/${encodeURIComponent(deviceId)}/position`, {
      method: "PUT",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ x, y, z }),
    })
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const updateCommunicationRadius = async (radius, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/network/radius`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ radius_metres: Number(radius) }),
    })
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const setNodePower = async (nodeId, isPoweredOn, isSleeping = false, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/network/node-control`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        node_id: nodeId,
        is_powered_on: isPoweredOn,
        is_sleeping: isSleeping,
      }),
    })
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const setBaseStationOnline = async (isOnline, dispatch = null) => {
  try {
    const response = await fetch(`${API_BASE}/network/base-station-control`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ is_online: Boolean(isOnline) }),
    })
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const loadPresetScenario = async (scenarioName, dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/scenarios/load?scenario_name=${encodeURIComponent(scenarioName)}`,
      { method: "POST", headers: authHeaders() }
    )
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const resetSimulationBackend = async (scenarioName = "kerry_flood", dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/simulation/reset?scenario_name=${encodeURIComponent(scenarioName)}`,
      { method: "POST", headers: authHeaders() }
    )
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const acknowledgeIncident = async (incidentId, dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/incidents/${encodeURIComponent(incidentId)}/acknowledge`,
      { method: "POST", headers: authHeaders() }
    )
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const assignIncidentTeam = async (incidentId, teamId = "RESCUE-ALPHA", dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/incidents/${encodeURIComponent(incidentId)}/assign`,
      {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ rescue_team_id: teamId }),
      }
    )
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const resolveIncident = async (incidentId, dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/incidents/${encodeURIComponent(incidentId)}/resolve`,
      { method: "POST", headers: authHeaders() }
    )
    if (dispatch) await syncSimulationState(dispatch, true)
    return { success: response.ok }
  } catch {
    return { success: false }
  }
}

export const testReplayProtection = async (packetId, dispatch = null) => {
  try {
    const response = await fetch(
      `${API_BASE}/security/verify-replay-test?packet_id=${encodeURIComponent(packetId)}`,
      { method: "POST", headers: authHeaders() }
    )
    const data = await response.json()
    if (dispatch) await syncSimulationState(dispatch, true)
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
